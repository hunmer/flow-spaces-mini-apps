// 隔离验收。真实应用、队列、项目存储，模型与宿主外围接口使用固定样例。
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import queue from '../video_storyboard/src/services/queue.js';
import boards from '../video_storyboard/src/services/boards.js';
import { normalize } from '../video_storyboard/src/model.js';

const repo = resolve(import.meta.dirname, '..'),
  host = resolve(repo, '../flow_spaces'),
  root = resolve(repo, '../duanju/projects');
const output = process.env.STORYBOARD_EVIDENCE || join(import.meta.dirname, 'storyboard-fixed', 'inline');
mkdirSync(output, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require(join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'playwright'));
const { build } = require(join(host, 'node_modules/esbuild'));
const app = join(repo, 'video_storyboard');
const web = join(host, 'apps/web/node_modules');
// 让宿主按源码逐个解析模块，避免 esbuild 直接解析 npm 包而掩盖缺失依赖。
const src = join(app, 'src');
const files = Object.fromEntries(
  readdirSync(src, { recursive: true })
    .filter((f) => /\.jsx?$/.test(f))
    .map((f) => [f.replaceAll('\\', '/'), readFileSync(join(src, f), 'utf8')])
);
const compiled = await build({
  define: { 'import.meta.env.DEV': 'true' },
  loader: { '.css': 'empty' },
  stdin: {
    resolveDir: app,
    loader: 'jsx',
    contents: `
import {useRef} from 'react';
import {useMiniAppReactRenderer} from '@/components/mini-apps/react-renderer';
const files = ${JSON.stringify(files)};
function App() {
  const containerRef = useRef(null);
  useMiniAppReactRenderer({
    projectId:'video_storyboard', enabled:true, containerRef, files,
    sourceCode:files['index.jsx'], mainFile:'index.jsx',
    onError:message => { if(message) console.error(message); }
  });
  return <div style={{height:'100%'}} ref={containerRef}/>;
}
import {createRoot} from 'react-dom/client';
import * as canvas from './src/storyCanvas.js';
window.testCanvas=canvas;
createRoot(document.getElementById('app')).render(<App/>);`,
  },
  jsx: 'automatic',
  bundle: true,
  alias: { '@': join(host, 'apps/web/src'), react: join(web, 'react'), 'react-dom': join(web, 'react-dom') },
  nodePaths: [web],
  write: false,
  plugins: [
    {
      name: 'host',
      setup(b) {
        b.onResolve({ filter: /^next-intl$/ }, () => ({ path: 'intl', namespace: 'intl' }));
        b.onLoad({ filter: /.*/, namespace: 'intl' }, () => ({
          contents: 'export const useTranslations=()=>k=>k, getTranslator=()=>k=>k',
        }));
        b.onResolve({ filter: /^@\/lib\/utils$/ }, () => ({ path: join(host, 'apps/web/src/lib/utils.ts') }));
        b.onResolve({ filter: /^@\/components\/layout\/locale-provider$/ }, () => ({ path: 'locale', namespace: 'locale' }));
        b.onLoad({ filter: /.*/, namespace: 'locale' }, () => ({
          contents: "export const useLocale=()=>({locale:'zh'}), LocaleIntlProvider=({children})=>children;",
        }));
        b.onResolve({ filter: /^@\/lib\/ui-exports$/ }, () => ({ path: 'ui', namespace: 'mock' }));
        b.onResolve({ filter: /^@flow-spaces\/ui$/ }, () => ({ path: 'ui', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
          resolveDir: app,
          contents: `
    export {EditorContent,useEditor} from '@tiptap/react';
    export {default as StarterKit} from '@tiptap/starter-kit';
    export {default as Placeholder} from '@tiptap/extension-placeholder';
    export {default as Mention} from '@tiptap/extension-mention';
    export { Masonry } from '${host}/apps/web/src/components/ui/masonry.tsx';
    export { HoverCard, HoverCardContent, HoverCardTrigger } from '${host}/apps/web/src/components/ui/hover-card.tsx';
    export { Dialog, DialogContent, DialogTitle } from '${host}/apps/web/src/components/ui/dialog.tsx';
    export { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '${host}/apps/web/src/components/ui/select.tsx';
    const blank=()=>null;
    export {blank as Checkbox,blank as openMediaGallery};`,
        }));
      },
    },
  ],
});
const dir = mkdtempSync(join(tmpdir(), 'story-check-'));
const db = new DatabaseSync(':memory:');
const storage = {
  exec: (sql) => db.exec(sql),
  ...Object.fromEntries(['get', 'run', 'all'].map((op) => [op, (sql, args = []) => db.prepare(sql)[op](...args)])),
};
const user = { id: 'tester', role: 'root', name: '测试' };
const query = (op, args) => boards.boardQuery({ op, args }, { user, db: () => storage });
const origin = 'http://localhost:15933';
const fixtures = new Map();
function asset(file) {
  const id = String(fixtures.size);
  fixtures.set('/media/' + id, file);
  return origin + '/media/' + id;
}
const videoDir = join(root, 'storyboard/07/video-16x9');
const six = join(root, 'storyboard/07/six');
const raw = JSON.parse(readFileSync(join(root, 'story.json')));
raw.title = '战友聚会 · 验收副本';
raw.assetPrompts = [...(raw.assetPrompts || []), { id: 'test-prop', type: 'prop', name: '测试怀表', prompt: '黄铜怀表白底图' }];
raw.clips = raw.clips.slice(0, 8);
const clip = raw.clips[6];
clip.sourceId = 'old';
clip.mark = { color: '#009988', note: '老班长质问' };
raw.assets = [
  { id: 'old', type: 'video', name: '原成片', url: asset(join(videoDir, 'clip07.mp4')) },
  {
    id: 'voice',
    name: 'S3-3',
    speakerName: '老班长',
    promptId: 'S3',
    type: 'audio',
    url: asset(join(root, 'voices/S3-3/S3-3 老班长.wav')),
  },
];
Object.assign(clip.videoPrompt, { assetIds: ['voice'], model: 'happywan', quality: '480', aspect: '16:9' });
const boardId = 'acceptance';
const project = { ...normalize(raw), boardId };
await query('init');
await query('save', {
  boardId,
  title: raw.title,
  clips: 8,
  assets: 2,
  resolution: project.resolution,
  body: JSON.stringify(project),
  duration: 94.5,
  now: 1,
});
const read = async () => JSON.parse((await query('read', { id: boardId })).body);
const config = {},
  running = new Set(),
  calls = [];
let gridFile = 'storyboard.png',
  failSave = false,
  hold;
const ctx = {
  user,
  projectDir: dir,
  readConfig: (k) => structuredClone(config[k]),
  writeConfig: (k, v) => {
    config[k] = structuredClone(v);
  },
  listRunningTasks: () => Array.from(running, (taskId) => ({ taskId })),
  runWorkflow: async (id, workflow, input) => {
    running.add(id);
    const job = config['generation-queue.json'].jobs.find((j) => j.id === id);
    calls.push({
      id,
      type: job.story?.type,
      model: input.model,
      aspect: input.aspect,
      duration: input.duration,
      quality: input.quality,
      sound: input.enableSound,
      refs: job.refs.length,
      targets: job.story?.targets.length,
      prompt: job.story ? input.prompt : undefined,
      images: input.images?.length,
    });
    if (job.story?.regenerate)
      writeFileSync(join(output, 'sent.png'), readFileSync(fixtures.get(new URL(input.images[0]).pathname)));
    if (hold) await hold.promise;
    await sleep(80);
    const movie = job.story?.type === 'video',
      grid = job.story?.type === 'grid';
    const file = job.shot || job.promptId
      ? join(six, 'shot-2.png')
      : job.story?.type === 'repair'
        ? fixtures.get(new URL(input.images[0]).pathname)
        : movie
          ? join(videoDir, 'clip07-16x9.mp4')
          : join(six, grid ? gridFile : 'shot-' + (Number(job.story.source[0].label.replace(/\D/g, '')) - 32) + '.png');
    const url = 'data:' + (movie ? 'video/mp4' : 'image/png') + ';base64,' + readFileSync(file).toString('base64');
    running.delete(id);
    return movie
      ? { executionId: 'sim-video', steps: [{ nodeId: 'node_1782272191524_rvv1lk', output: { result: url } }] }
      : { executionId: 'sim-' + calls.length, images: [url] };
  },
};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1536, height: 1000 }, colorScheme: 'dark' });
page.setDefaultTimeout(6500);
page.on('pageerror', (e) => console.error('页面异常', e.message, e.stack?.slice(0, 350)));
page.on('console', (m) => {
  if (m.type() === 'error') console.error(m.text().slice(0, 320));
});
const shots = ['A', 'B'].map((group, i) => ({
  clipId: clip.id,
  time: i ? 12.1 : 0,
  taskId: 'MJ-07' + group,
  group,
  paths: [1, 2, 3, 4].map((n) =>
    group === 'A' && n === 1 ? join(six, '07A-1 补齐后景战友.png') : join(root, 'mj/frames/07' + group + '-' + n + '.png')
  ),
}));
const allowed = new Set(shots.flatMap((s) => s.paths));
await page.route('**/*', (route) => {
  const req = route.request(),
    u = new URL(req.url()),
    path = decodeURIComponent(u.pathname);

  if (u.origin !== origin) return route.abort();
  if (path === '/')
    return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="zh"><meta charset="utf-8"><style>body{margin:0;background:#111;color:white;color-scheme:dark}#app{height:100vh}.fixed{position:fixed}.inset-0{inset:0}.z-100{z-index:100}.contents{display:contents}[data-slot=dialog-viewport]{inset:0;display:grid;place-items:center}[data-slot=dialog-popup]{box-sizing:border-box}.grouped-select svg{width:16px;height:16px}.fixed:has([data-slot=dialog-popup]){background:#0008}.relative{position:relative}.w-full{width:100%}</style><div id="app"></div><script src="/app.js"></script></html>',
    });
  if (path === '/app.js')
    return route.fulfill({ contentType: 'application/javascript', body: compiled.outputFiles[0].text });
  if (path === '/upload') {
    const file = join(dir, crypto.randomUUID() + '.png');
    writeFileSync(file, req.postDataBuffer());
    return route.fulfill({ body: asset(file) });
  }
  const file = fixtures.get(path) || path.slice(1);
  if (!(fixtures.has(path) || file.startsWith(dir + '/') || allowed.has(file)) || !existsSync(file)) {
    if (file.includes('thumbnails/repair-')) return route.fulfill({ status: 204 });
    console.warn('未匹配资源', path.slice(-85));
    return route.abort();
  }
  if (file.endsWith('.mp4')) {
    const data = readFileSync(file),
      range = req.headers().range?.match(/bytes=(\d+)-(\d*)/);
    const from = Number(range?.[1] || 0),
      to = Number(range?.[2] || data.length - 1);
    return route.fulfill({
      status: range ? 206 : 200,
      contentType: 'video/mp4',
      body: data.subarray(from, to + 1),
      headers: {
        'accept-ranges': 'bytes',
        'access-control-allow-origin': '*',
        ...(range && { 'content-range': 'bytes ' + from + '-' + to + '/' + data.length }),
      },
    });
  }
  return route.fulfill({ path: file, headers: { 'access-control-allow-origin': '*' } });
});
await page.exposeFunction('rpc', async (name, input) => {
  if (name === 'db') {
    if (failSave && input.op === 'run' && input.args[0].includes('INSERT INTO projects')) throw Error('模拟绑定断网');
    return storage[input.op](...input.args);
  }
  if (name === 'saveClipVideoChunk') return { id: 'uploaded-test', url: raw.assets[0].url };
  if (name === 'boardQuery') return query(input.op, input.args);
  if (!queue[name]) throw Error('验收宿主不提供 ' + name);
  return queue[name](input, ctx);
});
await page.addInitScript(
  ({ user, dir }) => {
    window.AgentSpacesAPI = { getCurrentUser: async () => user };
    let listener, answer;
    window.tool = async (name, input = {}) => {
      if (name !== 'get_storyboard') input.editor = (await window.tool('get_storyboard')).editor;
      await listener('miniApp.clientRequest', { type: 'video_storyboard', payload: { name, input } });
      if (answer.error) throw Error(answer.error);
      return answer.result;
    };
    window.gridNotifications = [];
    window.AgentSpaces = {
      sendNotifiction: async (title, body, options) => {
        if (title === '视频生成完毕') window.videoNotice = options;
        if (title === '故事板图片生成完毕') window.gridNotifications.push({ body, ...options });
        return { ok: true };
      },
      readConfigJson: async () => null,
      writeConfigJson: async () => {},
      invokeService: window.rpc,
      db: () =>
        new Proxy(
          {},
          {
            get:
              (_, op) =>
              (...args) =>
                window.rpc('db', { op, args }),
          }
        ),
      onTaskEvent: (f) => {
        listener = f;
      },
      respondClientRequest: (_, result, ok, error) => {
        answer = { result, error };
      },
      localFileUrl: (path) => location.origin + '/' + path,
      dataFileUrl: (path) => location.origin + '/' + dir + '/data/' + path,
      getWorkflowParameterOptions: async () => ['imgapi+nano-banana-3', 'imgapi+gpt-image-2.6'],
      uploadFile: async (file) => {
        const url = await (await fetch('/upload', { method: 'POST', body: file })).text();
        return { url, path: url };
      },
      uploadFilesToPublic: async (paths) => paths,
    };
  },
  { user, dir }
);
const tool = (name, input) => page.evaluate(([name, input]) => window.tool(name, input), [name, input]);
const state = () => tool('get_storyboard');
const select = async (clipId) => {
  await tool('timeline_control', { action: 'select', clipId });
  await sleep(120);
};
const panel = page.locator('dialog.sb-editor, dialog.queue-manager');
const imageDialog = page.locator('.vs-select-dialog:has(.image-settings)');
const submitPicture = imageDialog.getByRole('button', { name: '生成分镜图', exact: true });
const closePicture = () => imageDialog.getByTitle('关闭', { exact: true }).click();
const imagePrompt = imageDialog.getByRole('textbox', { name: '图片提示词' });
const readImagePrompt = () => imagePrompt.locator('p').allTextContents().then(lines => lines.join('\n'));
const pictureRefs = imageDialog.locator('.image-options button');
const pendingTags = imagePrompt.locator('[data-type=mention][data-pending=true]');
// 模拟未配置人物图的项目：检查自动引用后，移除待生成标签，继续用固定样例生图。
async function removePendingTags() {
  await pendingTags.first().waitFor();
  const text = await imagePrompt.evaluate(el => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('[data-pending=true]').forEach(node => node.remove());
    return [...copy.querySelectorAll('p')].map(p => p.textContent).join('\n');
  });
  await imagePrompt.fill(text);
  await pendingTags.first().waitFor({ state: 'hidden' });
}
const waitImage = async () => {
  await imageDialog.waitFor({ timeout: 15000 });
  assert.equal(await panel.count(), 0);
  assert.equal(await page.getByText('生图预检', { exact: true }).count(), 0);
  assert.match(await imageDialog.innerText(), /图生图/);
};
const video = page.locator('.vs-select-dialog:has(.video-board)');
const toggleBoard = video.getByRole('checkbox', { name: /使用故事板/ });
const closeVideo = () => video.getByTitle('关闭', { exact: true }).click();
const btn = (name) => panel.getByRole('button', { name, exact: typeof name === 'string' });
const click = (name) => btn(name).first().click();
const open = async () => {
  await page.getByRole('button', { name: '编辑故事板', exact: true }).click();
  await panel.waitFor();
  assert.equal(await btn(/队列管理|查看成片/).count(), 0);
};
const close = async () => {
  await click('关闭');
  await panel.waitFor({ state: 'hidden' });
};
const card = (n) => btn('分镜 ' + String(n).padStart(2, '0'));
const capture = async (name) => {
  await sleep(380);
  await page.screenshot({ path: join(output, name + '.jpg'), quality: 87 });
  console.log(name);
};
const reload = async () => {
  await page.goto(origin + '/?boardId=' + boardId);
  await page.waitForFunction(() => !!document.querySelector('.shot-images'));
  await sleep(200);
  await select('clip_7');
};
try {
  await reload();
  const pixelCheck = await page.evaluate(async () => {
    const { pointInImage, compositeRepair } = window.testCanvas;
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1200;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    async function paint(color) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1600, 1200);
      const img = new Image();
      img.src = canvas.toDataURL();
      await img.decode();
      return img;
    }
    const base = await paint('rgb(15,30,45)'),
      patch = await paint('rgb(51,99,150)');
    const regions = [
      {
        points: [
          [0.25, 0.25],
          [0.5, 0.25],
          [0.5, 0.5],
          [0.25, 0.5],
        ],
        instruction: '脸',
      },
      {
        points: [
          [0.6, 0.6],
          [0.8, 0.6],
          [0.8, 0.8],
          [0.6, 0.8],
        ],
        instruction: '道具',
      },
    ];
    const file = await compositeRepair(base, patch, { originalSize: [1600, 1200], regions, crop: [0, 0, 1600, 1200] });
    const img = await createImageBitmap(file);
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, 1600, 1200);
    let outside = 0,
      inside = 0;
    for (let y = 0; y < 1200; y++)
      for (let x = 0; x < 1600; x++) {
        const i = (y * 1600 + x) * 4;
        if ((x >= 400 && x < 800 && y >= 300 && y < 600) || (x >= 960 && x < 1280 && y >= 720 && y < 960)) {
          if (data[i] === 51 && data[i + 1] === 99 && data[i + 2] === 150) inside++;
        } else if (data[i] !== 15 || data[i + 1] !== 30 || data[i + 2] !== 45) outside++;
      }
    return {
      width: img.width,
      height: img.height,
      changedInside: inside,
      changedOutside: outside,
      point: pointInImage(300, 150, { left: 100, top: 0, width: 800, height: 600 }),
      zoomPoint: pointInImage(340, 260, { left: -60, top: -40, width: 1600, height: 1200 }),
    };
  });
  assert.deepEqual(pixelCheck, {
    width: 1600,
    height: 1200,
    changedInside: 196800,
    changedOutside: 0,
    point: [0.25, 0.25],
    zoomPoint: [0.25, 0.25],
  });
  console.log('遮罩', pixelCheck);
  await tool('import_shot_images', { shots });
  await sleep(250);
  const setPrompt = (clipId, prompt, shotImages) =>
    tool('edit_timeline', {
      edits: [{ action: 'update', clipId, videoPrompt: { prompt }, shotImages }],
    });
  const sourceSlots = (await state()).shotSlots.filter((s) => s.clipId === clip.id);
  const example = ['镜头 14｜段内 1.2–3.8 秒｜原片 27.2–29.8 秒', '镜头 17｜段内 8.8–11 秒｜原片 34.8–37 秒'];
  await setPrompt('clip_8', example[0] + '\n画面：老班长抬头。\n' + example[1] + '\n画面：老班长追问。', [
    { name: '镜头 14', time: 1.2, outputIds: sourceSlots[0].outputIds },
    { name: '镜头 17', time: 8.8, outputIds: sourceSlots[6].outputIds },
  ]);
  await select('clip_8');
  const side = page.locator('.shot-image-list');
  await side.scrollIntoViewIfNeeded();
  assert.equal(await side.locator('button').count(), 2);
  assert.equal(await side.locator('img').count(), 2);
  assert.equal(await page.locator('.shot-add,.shot-remove').count(), 0);
  assert.equal(await page.locator('.shot-images > .bar > button svg').count(), 2);
  await capture('00-panel');
  await side.locator('button').first().click();
  await waitImage();
  assert.match(await readImagePrompt(), /老班长抬头/);
  await closePicture();
  await open();
  const cards = panel.locator('.sb-card');
  assert.deepEqual(await cards.evaluateAll((els) => els.map((el) => el.title)), example);
  assert.equal(await cards.locator('img').count(), 2);
  assert.equal(await panel.locator('[draggable=true],select[aria-label="来源"]').count(), 0);
  assert.equal(await btn(/插入分镜|并入前格|追加|前插|删除|前移|后移|撤下/).count(), 0);
  await card(2).click();
  await capture('00-example');
  await click('整板预览');
  const sheet = panel.locator('.sb-frame[data-ready] .upper-canvas');
  await sheet.waitFor({ timeout: 20000 });
  const tools = panel.locator('.sb-canvas-tools button');
  assert.equal(await tools.locator('svg').count(), 9);
  assert.equal(await tools.evaluateAll(buttons => new Set(buttons.map(b => b.offsetTop)).size), 1);
  assert.ok(await panel.locator('.sb-columns > aside').evaluate(el => parseFloat(getComputedStyle(el).paddingLeft) >= 12));
  assert.equal(await panel.locator('.sb-frame').getAttribute('data-mini-app-source-file'), 'BoardCanvas.jsx');
  assert.equal(await panel.locator('.sb-board .sb-task, .sb-frame button').count(), 0);
  await sheet.click({ position: { x: 100, y: 100 } });
  assert.match(await panel.getByLabel('分镜文本').innerText(), /追问/);
  const drag = async (box, x, y, dx, dy) => {
    await page.mouse.move(box.x + x * box.width, box.y + y * box.height);
    await page.mouse.down();
    await page.mouse.move(box.x + (x + dx) * box.width, box.y + (y + dy) * box.height, { steps: 8 });
    await page.mouse.up();
  };
  const whole = await sheet.boundingBox();
  await drag(whole, 0.34, 0.23, 0.24, 0.32);
  const note = (n) => panel.getByLabel('区域 ' + n + ' 修改意见', { exact: true });
  assert.equal(await panel.locator('.sb-board input[type=range]').count(), 0);
  assert.equal(await btn(/平移|复位/).count(), 0);
  assert.ok(await btn('重新生成整张分镜').isDisabled());
  await note(1).fill('改成孙志强');
  const inlineTag = note(1).locator('[data-type=mention]');
  await inlineTag.waitFor();
  await page.keyboard.insertText('回头');
  assert.match(await note(1).innerText(), /改成孙志强@孙志强.*回头$/);
  await note(1).press('End');
  for (let i = 0; i < 3; i++) await note(1).press('Backspace');
  await inlineTag.waitFor({ state: 'detached' });
  await note(1).fill('@');
  const notePicker = panel.locator('.sb-note .picker');
  await notePicker.locator('.picker-filters [aria-pressed=true]').filter({ hasText: '人物' }).waitFor();
  await notePicker.getByRole('button', { name: '场景', exact: true }).click();
  await page.keyboard.insertText('酒店');
  await notePicker.locator('.picker-items button').filter({ hasText: '酒店' }).first().waitFor();
  await page.keyboard.press('Enter');
  await note(1).locator('[data-kind=scene]').waitFor();
  await note(1).fill('@孙志强');
  await notePicker.locator('.picker-filters [aria-pressed=true]').filter({ hasText: '人物' }).waitFor();
  await panel.locator('.sb-note .picker button').filter({ hasText: '孙志强' }).first().click();
  await note(1).locator('[data-type=mention]').waitFor();
  await note(1).fill('人物视线向右。');
  await capture('00-draw');
  await click('完成');
  await drag(whole, 0.46, 0.39, 0.08, 0.1);
  await capture('00-move');
  await drag(whole, 0.66, 0.65, 0.08, 0.12);
  await capture('00-resize');
  assert.match(await panel.getByLabel('分镜文本').innerText(), /追问/);
  const full = panel.locator('.sb-frame .lower-canvas');
  const getRedBox = () =>
    full.evaluate((c) => {
      const { width: w, height: h } = c;
      const data = c.getContext('2d').getImageData(0, 0, w, h).data;
      let x0 = w,
        y0 = h,
        x1 = 0,
        y1 = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (data[i] === 255 && data[i + 1] === 56 && data[i + 2] === 56) {
            x0 = Math.min(x, x0);
            y0 = Math.min(y, y0);
            x1 = Math.max(x, x1);
            y1 = Math.max(y, y1);
          }
        }
      return [x0 / w, y0 / h, x1 / w, y1 / h];
    });
  await sheet.click({ position: { x: 30, y: 40 } });
  await sleep(120);
  const redBox = await getRedBox();
  console.log('移动和缩放后的框', redBox);
  for (const [k, v] of [0.42, 0.33, 0.74, 0.77].entries()) assert.ok(Math.abs(redBox[k] - v) < 0.015);
  await sheet.click({ position: { x: whole.width * 0.5, y: whole.height * 0.5 } });
  assert.equal(await note(1).innerText(), '人物视线向右。');
  await note(1).fill('人物视线向左。');
  await capture('00-reopen');
  const exportFile = join(output, 'marked.png');
  const downloading = page.waitForEvent('download');
  await click('导出整板 PNG');
  await (await downloading).saveAs(exportFile);
  await sheet.click({ position: { x: 30, y: 40 } });
  await sleep(150);
  const diff = await full.evaluate(async (c, data) => {
    const blob = await (await fetch('data:image/png;base64,' + data)).blob();
    const bitmap = await createImageBitmap(blob);
    const w = bitmap.width,
      h = bitmap.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const a = c.getContext('2d').getImageData(0, 0, w, h).data;
    const b = ctx.getImageData(0, 0, w, h).data;
    let different = 0;
    for (let i = 0; i < a.length; i += 4)
      if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) different++;
    return [w, h, different];
  }, readFileSync(exportFile).toString('base64'));
  console.log('导出 PNG 宽、高、与整板标注不同的像素数', diff);
  assert.deepEqual(diff, [2560, 960, 0]);
  await click('重新生成整张分镜');
  await waitImage();
  assert.match(await readImagePrompt(), /人物视线向左/);
  await closePicture();
  await sheet.waitFor({ timeout: 20000 });
  await click('清空');
  assert.ok(await btn('清空').isDisabled());
  await click('退出编辑');
  console.log('整板单一 Fabric 画布，空白单击不切镜，跨镜标注、拖动、缩放、导出通过');
  const boardDialog = await panel.elementHandle();
  const prev = btn('上一片段'),
    next = btn('下一片段');
  const heading = panel.locator(':scope > .bar > strong');
  const moveClip = async (button, index) => {
    await button.click();
    await heading.filter({ hasText: '片段 ' + String(index).padStart(2, '0') + ' ·' }).waitFor();
    assert.ok(await boardDialog.evaluate((el) => el.open));
  };
  assert.ok(await next.isDisabled());
  const navPrompt = panel.getByLabel('画面分镜提示词');
  const frameText = field => field.evaluate(el => [...el.querySelectorAll('p')].map(p => {
      const line = p.cloneNode(true);
      line.querySelectorAll('[data-type=mention]').forEach(tag => tag.remove());
      return line.textContent;
    }).join('\n').replace(/^对象： *\n/, ''));
  const priorText = await frameText(navPrompt);
  failSave = true;
  await navPrompt.fill('切段保存检查');
  await prev.click();
  await panel
    .getByRole('alert')
    .filter({ hasText: /模拟绑定断网|写入失败/ })
    .waitFor();
  assert.match(await heading.innerText(), /片段 08/);
  assert.equal(await navPrompt.innerText(), '切段保存检查');
  failSave = false;
  await moveClip(prev, 7);
  assert.equal((await read()).clips[7].storyboard.cells[1].description, '切段保存检查');
  assert.equal(await cards.count(), 7);
  assert.equal(await btn(/^(撤销|重做)$/).count(), 0);
  assert.match(await panel.getByLabel('分镜文本').innerText(), /猛地拍案/);
  assert.ok((await prev.isEnabled()) && (await next.isEnabled()));
  await capture('00-nav-middle');
  for (let k = 6; k >= 1; k--) await moveClip(prev, k);
  assert.ok(await prev.isDisabled());
  await capture('00-nav-first');
  for (let k = 2; k <= 8; k++) await moveClip(next, k);
  assert.ok(await next.isDisabled());
  assert.equal(await cards.count(), 2);
  await card(2).click();
  assert.equal(await navPrompt.innerText(), '切段保存检查');
  await navPrompt.fill(priorText);
  await capture('00-nav-last');
  console.log('故事板原窗连续切换 8 个片段，首尾禁用、保存失败留在当前片段、重试回读通过');
  await click('用故事板生成视频');
  await video.locator('.board-zoom img').waitFor({ timeout: 15000 });
  assert.ok(await toggleBoard.isChecked());
  const promptBox = () => video.locator('.tiptap').boundingBox();
  const videoBoardBox = () => video.locator('.video-board').boundingBox();
  assert.ok((await videoBoardBox()).x > (await promptBox()).x + (await promptBox()).width);
  await page.setViewportSize({ width: 720, height: 900 });
  assert.ok((await videoBoardBox()).y > (await promptBox()).y + (await promptBox()).height);
  await page.setViewportSize({ width: 1536, height: 1000 });
  await toggleBoard.uncheck();
  assert.equal(await video.locator('.board-content').count(), 0);
  await closeVideo();
  await panel.waitFor();
  await close();
  await page.getByRole('button', { name: '生成视频', exact: true }).click();
  assert.equal(await toggleBoard.isChecked(), false);
  await closeVideo();
  assert.equal(calls.length, 0);
  console.log('复用生成视频，默认勾选、取消勾选、关闭返回和普通入口通过');
  await select('clip_7');
  assert.equal(await side.locator('button').count(), 7);
  await open();
  assert.equal(await cards.count(), 7);
  assert.equal(await cards.locator('img').count(), 2);
  await capture('01-candidates');
  const sevenList = panel.locator('.sb-columns > .sb-scroll');
  await panel.getByLabel('多选 07').check();
  await card(1).click();
  await click('单独生成分镜图');
  await waitImage();
  assert.match(await readImagePrompt(), /猛地拍案/);
  await pendingTags.first().waitFor();
  assert.equal(await imageDialog.getByLabel('当前镜头', { exact: true }).count(), 0);
  await closePicture();
  await panel.getByLabel('多选 07').uncheck();
  await card(1).click();
  const savedScroll = await sevenList.evaluate((el) => {
    el.scrollTop = 140;
    return el.scrollTop;
  });
  assert.ok(savedScroll > 0);
  await click('整板预览');
  await sheet.waitFor({ timeout: 20000 });
  await capture('01-placeholders');
  await page.keyboard.press('Escape');
  await sevenList.waitFor();
  assert.equal(await sevenList.evaluate((el) => el.scrollTop), savedScroll);
  console.log('单独生成忽略其他勾选镜头，缺图占位，Esc 恢复列表滚动位置', savedScroll);
  await tool('import_shot_images', { shots });
  await click('刷新候选');
  assert.equal((await state()).assets.length, 10);
  const firstImage = await card(1).locator('img').getAttribute('src');
  await click('候选 2');
  assert.equal(await btn('候选 2').getAttribute('aria-pressed'), 'true');
  assert.notEqual(await card(1).locator('img').getAttribute('src'), firstImage);
  assert.equal(await btn('采用此版').count(), 0);
  await capture('01-switch');
  await click('候选 1');
  assert.equal(await card(1).locator('img').getAttribute('src'), firstImage);
  const noImage = btn('不采用');
  assert.equal(await panel.locator('.sb-thumbs button').first().innerText(), '不采用');
  const count = await btn(/^候选 [0-9]+$/).count();
  await noImage.click();
  assert.equal(await card(1).locator('img').count(), 0);
  await close();
  await open();
  await card(1).click();
  assert.equal(await noImage.getAttribute('aria-pressed'), 'true');
  assert.equal(await card(1).locator('img').count(), 0);
  assert.equal(await btn(/^候选 [0-9]+$/).count(), count);
  await capture('01-no-image');
  await click('候选 1');
  assert.equal(await card(1).locator('img').getAttribute('src'), firstImage);
  await card(7).click();
  await click('候选 4');
  await close();
  const sixPrompt = clip.videoPrompt.prompt.replace(/镜头 38｜[\s\S]*?(?=镜头 39｜)/, '');
  await setPrompt('clip_7', sixPrompt);
  await select('clip_8');
  await select('clip_7');
  await reload();
  await open();
  assert.equal(await cards.count(), 6);
  assert.equal(await side.locator('button').count(), 6);
  await card(6).click();
  assert.equal(await btn('候选 4').getAttribute('aria-pressed'), 'true');
  await capture('02-prompt');
  await click('用故事板生成视频');
  await video.locator('.board-zoom img').waitFor({ timeout: 15000 });
  assert.match(await video.locator('.board-toggle').innerText(), /2 图 \/ 6 镜/);
  await video.locator('.board-options summary').click();
  assert.equal(await video.locator('.board-cards select').last().inputValue(), sourceSlots[6].outputIds[3]);
  await capture('02-picked');
  await closeVideo();
  await panel.waitFor();
  await card(1).click();
  await click('锁定');
  assert.ok(await btn('候选 2').isDisabled());
  assert.ok(await noImage.isDisabled());
  await card(6).click();
  await click('锁定');
  await card(3).dragTo(card(4));
  await sleep(180);
  const saved = (await state()).clips[6].storyboard;
  assert.deepEqual(
    saved.cells.map((c) => c.sources[0].label),
    [33, 34, 35, 36, 37, 39].map((n) => '镜头 ' + n)
  );
  assert.equal(new Set(saved.cells.map((c) => c.id)).size, 6);
  assert.ok(saved.cells[0].locked && saved.cells[5].locked);
  await card(2).click();
  const description = panel.getByLabel('画面分镜提示词'),
    text = await frameText(description),
    script = panel.getByRole('textbox', { name: '分镜文本' }),
    original = await script.innerText();
  assert.equal(await panel.getByLabel('时长权重').count(), 0);
  assert.equal(await panel.getByText('按总时长重排').count(), 0);
  assert.equal(await panel.getByLabel('台词').count(), 0);
  assert.match(original, /三十年前冬天拉练/);
  assert.match(original, /音效：.*甩动声/);
  assert.match(original, /转场：硬切/);
  assert.doesNotMatch(original, /还有没有良心|是建国！/);
  await panel.getByTitle('全屏编辑').first().click();
  const expanded = page.locator('dialog.prompt-dialog');
  assert.equal(await expanded.locator('.tiptap').innerText(), original);
  await expanded.getByRole('button', { name: '完成' }).click();
  assert.equal(await panel.getByLabel('素材库选图').count(), 0);
  assert.equal(await panel.getByLabel('添加参考').count(), 0);
  assert.equal(await panel.getByPlaceholder('全局生图风格').count(), 0);
  assert.equal(
    await panel
      .locator('.sb-actions')
      .getByText(/生成选中格|单独生成分镜图/)
      .count(),
    0
  );
  const singleButton = btn('单独生成分镜图');
  const right = await panel.locator('aside').boundingBox();
  const singleBox = await singleButton.boundingBox();
  assert.ok(Math.abs(right.x + right.width - singleBox.x - singleBox.width) < 28);
  assert.ok(Math.abs(right.y + right.height - singleBox.y - singleBox.height) < 28);
  await capture('03-editor');
  await description.locator('[data-type=mention]').first().waitFor();
  await panel.locator('.sb-frame-prompt').getByTitle('全屏编辑').click();
  await expanded.getByLabel('画面分镜提示词').locator('[data-type=mention]').first().waitFor();
  await expanded.getByRole('button', { name: '完成' }).click();
  await description.fill('孙志强，手扶桌沿。');
  const actorTag = description.locator('[data-type=mention]').filter({ hasText: '孙志强' });
  await actorTag.click();
  await imageDialog.getByRole('button', { name: '生成图片', exact: true }).waitFor();
  await closePicture();
  await actorTag.waitFor();
  await description.fill('');
  await click('单独生成分镜图');
  await waitImage();
  assert.equal((await readImagePrompt()).trim(), '');
  assert.ok(await submitPicture.isDisabled());
  await imagePrompt.fill('镜头 34，老班长伸手');
  assert.ok(await submitPicture.isDisabled());
  await page.keyboard.insertText('@');
  await imageDialog.locator('.picker-filters').getByText('图片', { exact: true }).click();
  await imageDialog.locator('.picker button:has(img)').first().click();
  assert.equal(await imagePrompt.locator('[data-type=mention]').count(), 1);
  assert.equal(await pictureRefs.first().getAttribute('aria-pressed'), 'true');
  await pictureRefs.first().click();
  assert.equal(await imagePrompt.locator('[data-type=mention]').count(), 0);
  await pictureRefs.first().click();
  await capture('03-image');
  assert.ok(await submitPicture.isEnabled());
  await closePicture();
  await panel.waitFor();
  assert.equal(calls.length, 0);
  console.log('编辑器无重复表单，原图生图弹窗校验提示词和参考图，关闭未提交');
  await description.fill(text + '\n单图只保留手部特写。');
  assert.equal(await script.innerText(), original);
  await script.focus();
  await script
    .locator('p')
    .last()
    .evaluate((p) => window.getSelection().collapse(p, p.childNodes.length));
  await sleep(100);
  await page.keyboard.insertText('保持手势连贯。');
  await card(1).click();
  assert.doesNotMatch(await script.innerText(), /保持手势连贯/);
  await card(2).click();
  assert.match(await script.innerText(), /保持手势连贯/);
  await sleep(720);
  const edited = (await read()).clips[6];
  assert.equal(edited.videoPrompt.prompt, sixPrompt);
  assert.match(edited.storyboard.cells[1].script.prompt, /手势连贯/);
  assert.match(edited.storyboard.cells[1].description, /单图只保留手部特写/);
  await close();
  await reload();
  await open();
  await card(2).click();
  assert.match(await description.innerText(), /单图只保留手部特写/);
  await actorTag.waitFor();
  assert.equal(await script.innerText(), original + '保持手势连贯。');
  console.log('TipTap 原文、全屏、切镜、重开和独立画面分镜提示词通过');
  const versions = panel.locator('.clip-history');
  await versions.getByText('此片段暂无成片').waitFor();
  assert.ok(await versions.getByRole('button', { name: '上传成片' }).isEnabled());
  await capture('03-locked');
  async function imageSubmitted() {
    await panel.getByText(/分镜图任务正在生成中/).waitFor({ timeout: 45000 });
    assert.equal(await page.locator('dialog.queue-manager').count(), 0);
  }
  async function complete(image = true) {
    if (image) await imageSubmitted();
    for (let i = 0; i < 200; i++) {
      if (config['generation-queue.json']?.jobs.every((j) => !['running', 'queued'].includes(j.status))) break;
      await sleep(100);
    }
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await sleep(420);
    for (const j of config['generation-queue.json'].jobs) assert.equal(j.status, 'completed', j.error);
  }
  const backup = await read();
  gridFile = 'placeholder.png';
  await click('整板补图');
  await waitImage();
  assert.ok(await pictureRefs.first().isDisabled());
  assert.equal(await pictureRefs.first().getAttribute('aria-pressed'), 'true');
  assert.match(await readImagePrompt(), /只填充第 2、3、4、5 格/);
  assert.match(await readImagePrompt(), /第 1、6 格为已有画面/);
  assert.match(await readImagePrompt(), /输出画幅 16:9.*\n.*每行格数为 3、3/);
  await capture('04-grid-dialog');
  await removePendingTags();
  hold = Promise.withResolvers();
  await submitPicture.click();
  await imageSubmitted();
  const waiting = panel.locator('.sb-history .sb-waiting');
  await waiting.waitFor();
  await close();
  await open();
  await waiting.waitFor();
  const newest = panel.locator('.sb-history button').first();
  assert.ok(await newest.isDisabled());
  assert.match(await newest.innerText(), /排队中|生成中/);
  await panel.locator('aside').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await capture('04-history-waiting');
  hold.resolve();
  hold = null;
  await newest.locator('img').waitFor({ timeout: 20000 });
  assert.equal(await waiting.count(), 0);
  assert.ok(await newest.isEnabled());
  await complete(false);
  assert.equal(calls.at(-1).aspect, '16:9');
  assert.match(calls.at(-1).prompt, /只填充第 2、3、4、5 格/);
  await close();
  await page.getByTitle('关闭故事板通知').click();
  await page.waitForFunction(() => window.gridNotifications.length > 0);
  await page.evaluate(() => window.gridNotifications.at(-1).onClick());
  const splitImage = panel.locator('.sb-cut-image');
  await splitImage.waitFor();
  assert.equal(await panel.locator('aside, .sb-tiles, input[type=range]').count(), 0);
  const lineAt = (name) => panel.getByRole('separator', { name, exact: true });
  const pixelAt = async (line) => Number(await line.getAttribute('aria-valuenow'));
  const rowCut = lineAt('横线 1');
  const column = lineAt('第 2 行 · 竖线 1');
  const topColumn = lineAt('第 1 行 · 竖线 1');
  const initialRow = await pixelAt(rowCut);
  const initialColumn = await pixelAt(column);
  const frame = await splitImage.boundingBox();
  await drag(frame, 0.5, 0.5, 0, -0.04);
  assert.ok(await pixelAt(rowCut) < initialRow);
  await drag(frame, 1 / 3, 0.75, 0.5, 0);
  assert.ok(await pixelAt(column) > initialColumn);
  assert.ok(await pixelAt(column) < await pixelAt(lineAt('第 2 行 · 竖线 2')));
  assert.equal(await pixelAt(topColumn), initialColumn);
  await click('重置分割线');
  assert.equal(await pixelAt(column), initialColumn);
  await rowCut.press('ArrowUp');
  assert.equal(await pixelAt(rowCut), initialRow - 1);
  assert.ok(await btn(/拆分并采用/).isDisabled());
  await capture('04-split');
  await click('返回编辑');
  await click(/生成缺图/);
  await waitImage();
  const shotSelect = imageDialog.getByLabel('当前镜头', { exact: true });
  assert.equal(await shotSelect.locator('option').count(), 4);
  const firstPrompt = await readImagePrompt();
  assert.match(firstPrompt, /单图只保留手部特写/);
  assert.doesNotMatch(firstPrompt, /保持手势连贯/);
  await imagePrompt.fill(firstPrompt + ' 保留手势。');
  await shotSelect.selectOption('1');
  assert.notEqual(await readImagePrompt(), firstPrompt);
  await shotSelect.selectOption('0');
  assert.match(await readImagePrompt(), /保留手势/);
  for (let i = 0; i < 4; i++) {
    await shotSelect.selectOption(String(i));
    if (i) await removePendingTags();
    assert.equal(await pictureRefs.locator('b').count(), 0);
    await pictureRefs.nth(i).click();
  }
  await shotSelect.selectOption('0');
  assert.equal(await pictureRefs.first().getAttribute('aria-pressed'), 'true');
  await capture('05-batch');
  const candidateWaiting = panel.locator('.sb-candidate-waiting');
  hold = Promise.withResolvers();
  await imageDialog.getByRole('button', { name: '生成 4 个镜头' }).click();
  await imageSubmitted();
  await card(2).click();
  await candidateWaiting.waitFor();
  assert.ok(await candidateWaiting.isDisabled());
  assert.match(await candidateWaiting.innerText(), /排队中|生成中/);
  await card(1).click();
  assert.equal(await candidateWaiting.count(), 0);
  await card(3).click();
  await candidateWaiting.waitFor();
  hold.resolve();
  hold = null;
  await complete(false);
  await candidateWaiting.waitFor({ state: 'hidden' });
  await btn('候选 1').waitFor();
  const generated = config['generation-queue.json'].jobs.filter((j) => j.story?.type === 'cell');
  assert.equal(generated.length, 4);
  assert.ok(generated.every((j) => j.refs.length === 1 && j.mode === 'image_to_image'));
  assert.equal(new Set(generated.map((j) => j.refs[0])).size, 4);
  assert.ok(calls.some((c) => c.type === 'cell' && c.prompt.endsWith('保留手势。')));
  console.log('四个镜头分别提交独立参考图，弹窗内修改的提示词已送达');
  await click('采用缺图结果');
  await card(3).click();
  await capture('06-six');
  await click('单独生成');
  await waitImage();
  assert.equal(await imageDialog.getByLabel('当前镜头', { exact: true }).count(), 0);
  await closePicture();
  await click('重生整版');
  await waitImage();
  assert.ok(await pictureRefs.first().isDisabled());
  assert.match(await readImagePrompt(), /重新生成完整故事板/);
  const wholeTag = imagePrompt.locator('[data-type=mention][data-pending=true]').first();
  await wholeTag.waitFor();
  assert.equal(await imagePrompt.locator('[data-kind=voice]').count(), 0);
  assert.doesNotMatch(await readImagePrompt(), /\{\{\s*Mixed/);
  await wholeTag.click();
  await imageDialog.getByRole('button', { name: '生成图片', exact: true }).waitFor();
  await closePicture();
  await submitPicture.waitFor();
  assert.match(await readImagePrompt(), /第 3 格 ·/);
  assert.doesNotMatch(await readImagePrompt(), /第 [16] 格 ·|红色标注/);
  await closePicture();
  await card(3).waitFor();
  console.log('无缺图时单独生成与重生整版直接打开表单通过');
  const ids = async () => (await state()).clips[6].storyboard.cells.map((c) => c.selected);
  const before = await ids();
  assert.ok(before.every(Boolean));
  const list = panel.locator('.sb-columns > .sb-scroll');
  const leftScroll = await list.evaluate((el) => ((el.scrollTop = 140), el.scrollTop));
  const dialogNode = await panel.elementHandle();
  const scriptNode = await script.elementHandle();
  const checkInline = async () => {
    assert.equal(await page.locator('dialog[open]').count(), 1);
    assert.ok(await dialogNode.evaluate((el) => el.open));
    assert.ok(await scriptNode.evaluate((el) => el.isConnected));
    assert.ok(await list.isHidden());
    assert.ok(await description.isVisible());
  };
  await click('整板预览');
  await sheet.waitFor({ timeout: 20000 });
  await checkInline();
  await sheet.click({ position: { x: 60, y: 60 } });
  assert.ok(await sheet.isVisible());
  await click('放大圈选');
  await sheet.waitFor({ timeout: 20000 });
  await checkInline();
  await click('退出编辑');
  assert.ok(await list.isVisible());
  assert.equal(await list.evaluate((el) => el.scrollTop), leftScroll);
  assert.match(await script.innerText(), /是建国！/);
  await capture('06-restored');
  console.log('同一对话框原位预览、圈选，退出后恢复镜头列表、选中镜头及滚动位置');
  for (let pass = 1; pass <= 2; pass++) {
    await click('放大圈选');
    const image = sheet;
    await sheet.waitFor({ timeout: 20000 });
    const frame = await image.boundingBox();
    const b = { x: frame.x + (frame.width * 2) / 3, y: frame.y, width: frame.width / 3, height: frame.height / 2 };
    assert.ok(b.width < frame.width * 0.34 && b.x >= frame.x + frame.width * 0.66);
    const draw = async (x, y, w, h) => {
      await page.mouse.move(b.x + b.width * x, b.y + b.height * y);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * (x + w), b.y + b.height * (y + h), { steps: 8 });
      await page.mouse.up();
    };
    console.log('圈选', b);
    await draw(0.44, 0.37, 0.27, 0.28);
    await note(1).fill('孙志强收住笑容，垂眼回避。保持脸型、发型与肤色。');
    await note(1).locator('[data-type=mention]').filter({ hasText: '孙志强' }).waitFor();
    await click('自由圈选');
    for (const [k, [x, y]] of [
      [0.78, 0.7],
      [0.85, 0.69],
      [0.79, 0.95],
      [0.73, 0.95],
      [0.76, 0.82],
    ].entries()) {
      await page.mouse.move(b.x + b.width * x, b.y + b.height * y);
      if (!k) await page.mouse.down();
    }
    await page.mouse.up();
    assert.ok(await btn('生成修改版').isDisabled());
    await note(2).fill('压低金项链的高光，保留原来形状。');
    await capture(pass === 1 ? '07-regions' : '07-repeat');
    await click('生成修改版');
    await waitImage();
    assert.ok(await pictureRefs.first().isDisabled());
    assert.match(await readImagePrompt(), /金项链/);
    if (pass === 1) await capture('07-repair-dialog');
    await pendingTags.filter({ hasText: '孙志强' }).waitFor();
    await removePendingTags();
    await submitPicture.click();
    await complete();
    await panel.locator('.sb-thumbs button').filter({ hasText: '待审' }).last().click({ timeout: 15000 });
    if (pass === 1) await capture('08-adopt');
  }
  const repaired = await ids();
  const revisions = (await state()).clips[6].storyboard.cells[2].history.filter((h) => h.type === 'repair');
  assert.equal(revisions[1].base, revisions[0].results[0]);
  assert.equal(revisions[0].regions.length, 2);
  const [u, v] = revisions[0].regions[0].points[0];
  assert.ok(Math.abs(u - 0.44) < 0.01 && Math.abs(v - 0.37) < 0.01);
  const [zoomU, zoomV] = revisions[1].regions[0].points[0];
  assert.ok(Math.abs(zoomU - u) < 0.002 && Math.abs(zoomV - v) < 0.002);
  console.log('连续两轮局部返修的圈选坐标', [u, v], [zoomU, zoomV]);
  assert.notEqual(repaired[2], before[2]);
  assert.deepEqual(
    repaired.filter((_, k) => k !== 2),
    before.filter((_, k) => k !== 2)
  );
  await click('候选 1');
  assert.deepEqual(await ids(), before);
  await click('整板预览');
  await btn('导出整板 PNG').waitFor({ timeout: 20000 });
  await sheet.waitFor({ timeout: 20000 });
  await capture('09-board');
  await click('用故事板生成视频');
  await video.locator('.board-zoom img').waitFor({ timeout: 15000 });
  assert.ok(await toggleBoard.isChecked());
  assert.equal(await panel.count(), 0);
  assert.match(await video.locator('.tiptap').innerText(), /保持手势连贯/);
  assert.doesNotMatch(await video.locator('.tiptap').innerText(), /单图只保留手部特写/);
  await video.locator('.video-settings summary').click();
  await video.getByLabel('生成时长（秒）').fill('23');
  await video.locator('.video-settings summary').click();
  await capture('10-preview');
  await video.evaluate((el) => (el.scrollTop = 0));
  await capture('10-dialog');
  await video.getByRole('button', { name: /生成视频 · 23 秒/ }).evaluate((b) => {
    b.click();
    b.click();
  });
  await panel.getByText(/视频任务正在生成中/).waitFor({ timeout: 20000 });
  assert.equal(await page.locator('dialog.queue-manager').count(), 0);
  failSave = true;
  await complete(false);
  await btn('仅重试保存与绑定').waitFor();
  await capture('16-retry');
  assert.equal((await read()).clips[6].sourceId, 'old');
  failSave = false;
  await click('仅重试保存与绑定');
  await btn('仅重试保存与绑定').waitFor({ state: 'hidden' });
  const currentMovie = versions.locator('.clip-version [aria-pressed=true]');
  await currentMovie.waitFor();
  await versions.getByText('生成信息', { exact: true }).click();
  await page.locator('dialog.video-info').getByTitle('关闭').click();
  await versions.locator('input[type=file]').setInputFiles(join(videoDir, 'clip07.mp4'));
  await currentMovie.filter({ hasText: '上传' }).waitFor({ timeout: 15000 });
  await versions.getByText('文件信息', { exact: true }).click();
  await page.locator('dialog.video-info').getByTitle('关闭').click();
  await versions.locator('.clip-version button[aria-pressed=false]').click();
  await currentMovie.filter({ hasText: '版本' }).waitFor();
  await capture('11-clip-history');
  assert.equal(await page.locator('.inspector .clip-version').count(), 2);
  console.log('故事板与片段信息共用成片列表，上传、查看信息和切换版本通过');
  assert.equal(await btn(/队列管理|查看成片/).count(), 0);
  await close();
  await select('clip_8');
  await page.evaluate(() => window.videoNotice.onClick());
  await page.locator('.stage[aria-label="暂停预览"]').waitFor();
  assert.match(await page.locator('.shot-body[aria-pressed=true]').getAttribute('aria-label'), /片段 07/);
  await tool('timeline_control', { action: 'pause' });
  await reload();
  const result = await state(),
    c = result.clips[6];
  assert.equal(c.duration, 23);
  assert.equal(result.clips[7].start, 92.5);
  assert.equal(c.videoPrompt.assetIds.filter((id) => id === c.storyboard.grid.id).length, 1);
  assert.equal(calls.filter((c) => c.type === 'video').length, 1);
  assert.equal(c.videoPrompt.prompt, sixPrompt);
  assert.match(calls.find((c) => c.type === 'video').prompt, /保持手势连贯/);
  assert.equal(c.storyboard.cells.length, 6);
  await tool('timeline_control', { action: 'play' });
  await sleep(750);
  assert.ok((await state()).playing);
  await capture('13-timeline');
  await tool('timeline_control', { action: 'pause' });
  writeFileSync(
    join(output, 'request.json'),
    JSON.stringify(
      {
        mode: '固定文件模拟回调',
        pixelCheck,
        revisions,
        calls,
        readback: {
          clip: c.id,
          duration: c.duration,
          sourceId: c.sourceId,
          grid: c.storyboard.grid.id,
          nextStart: result.clips[7].start,
          shots: result.shotSlots.filter((s) => s.clipId === c.id),
          media: config['generation-queue.json'].jobs.at(-1).media,
        },
      },
      null,
      2
    )
  );
  gridFile = 'storyboard.png';
  await query('save', {
    boardId: 'splitcheck',
    title: backup.title,
    clips: 8,
    assets: backup.assets.length,
    resolution: backup.resolution,
    body: JSON.stringify({ ...backup, boardId: 'splitcheck' }),
    duration: 94.5,
    now: 1,
  });
  await page.goto(origin + '/?boardId=splitcheck');
  await page.waitForFunction(() => !!document.querySelector('.shot-images'));
  await sleep(200);
  await select('clip_7');
  await open();
  await click('整板补图');
  await waitImage();
  assert.ok(await pictureRefs.first().isDisabled());
  assert.equal(await pictureRefs.first().getAttribute('aria-pressed'), 'true');
  assert.match(await readImagePrompt(), /只填充第 2、3、4、5 格/);
  assert.match(await readImagePrompt(), /第 1、6 格为已有画面/);
  assert.match(await readImagePrompt(), /输出画幅 16:9.*\n.*每行格数为 3、3/);
  await capture('04-grid-dialog');
  await removePendingTags();
  await submitPicture.click();
  await complete();
  assert.equal(calls.at(-1).aspect, '16:9');
  assert.match(calls.at(-1).prompt, /只填充第 2、3、4、5 格/);
  await newest.click();
  await panel.locator('.sb-pick input').first().waitFor();
  await click('全选');
  assert.equal(await panel.locator('.sb-pick input:checked').count(), 4);
  await click('取消全选');
  assert.ok(await btn(/拆分并采用/).isDisabled());
  await click('全选');
  await capture('14-split-good');
  await click('拆分并采用 4 格');
  await card(2).waitFor({ timeout: 30000 });
  assert.equal(await btn('采用缺图结果').count(), 0);
  const splitIds = await ids();
  assert.equal(splitIds[0], before[0]);
  assert.equal(splitIds[5], before[5]);
  assert.equal(new Set(splitIds).size, 6);
  await card(2).click();
  await click('单独生成分镜图');
  await waitImage();
  assert.match(await readImagePrompt(), /手势连贯|保持前镜/);
  await imagePrompt.fill('只重做当前镜头，保留动作。');
  if (!(await pictureRefs.locator('b').count())) await pictureRefs.first().click();
  hold = Promise.withResolvers();
  await submitPicture.click();
  await imageSubmitted();
  await candidateWaiting.waitFor();
  assert.equal(await btn('候选 1').getAttribute('aria-pressed'), 'true');
  await candidateWaiting.scrollIntoViewIfNeeded();
  await capture('14-candidate-waiting');
  hold.resolve();
  hold = null;
  await complete(false);
  assert.equal(await candidateWaiting.count(), 0);
  await btn('候选 2').waitFor();
  assert.deepEqual(await ids(), splitIds);
  assert.equal(config['generation-queue.json'].jobs.at(-1).mode, 'image_to_image');
  assert.equal(calls.at(-1).prompt, '只重做当前镜头，保留动作。');
  assert.equal((await state()).clips[6].storyboard.cells[1].candidates.length, 2);
  await card(2).waitFor();
  assert.equal(await page.locator('dialog.queue-manager').count(), 0);
  console.log('整板与逐格重做、提示生成中并留在故事板通过');
  await close();
  const legacy = page.locator('dialog.shot-board');
  await page.getByRole('button', { name: '故事板更多操作' }).click();
  await page.locator('.shot-images .shot-menu').getByRole('button', { name: '导出', exact: true }).click();
  await legacy.locator('.primary').click();
  await legacy.waitFor({ state: 'hidden', timeout: 20000 });
  await page.getByRole('button', { name: '故事板更多操作' }).click();
  await page.locator('.shot-images .shot-menu').getByRole('button', { name: '导入', exact: true }).click();
  await capture('15-legacy');
  await legacy.locator('.primary').click();
  await legacy.waitFor({ state: 'hidden', timeout: 20000 });
  const slots = (await state()).shotSlots.filter((s) => s.clipId === 'clip_7');
  assert.equal(slots.length, 6);
  assert.ok(slots[1].outputIds.includes(splitIds[1]));
  assert.equal((await ids())[1], slots[1].outputIds[0]);
  assert.notEqual((await ids())[1], splitIds[1]);
  await tool('generate_shot_image', {
    clipId: 'clip_7',
    time: 2.3,
    form: { assetIds: [splitIds[0]], prompt: '伸手指责', ratio: '4:3', resolution: '1k', model: 'imgapi+gpt-image-2.6' },
  });
  await sleep(1400);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await sleep(500);
  assert.equal(config['generation-queue.json'].jobs.at(-1).status, 'completed');
  assert.equal(
    (await state()).shotSlots.find((s) => s.clipId === 'clip_7' && s.time === 2.3).outputIds.length,
    slots[1].outputIds.length + 1
  );
  const libraryCount = async () => Number(await page.locator('.library > .bar small').first().innerText());
  const totalAssets = await libraryCount();
  await page.getByTitle('筛选素材', { exact: true }).click();
  const types = page.getByRole('group', { name: '素材类型' });
  const checkType = (name) => types.getByRole('checkbox', { name, exact: true });
  await checkType('分镜图片').check();
  const shotCount = await libraryCount();
  assert.ok(shotCount > 0);
  await checkType('故事板').check();
  const both = await libraryCount();
  assert.ok(both > shotCount);
  await checkType('分镜图片').uncheck();
  assert.equal(await libraryCount(), both - shotCount);
  await checkType('全部类型').check();
  assert.equal(await libraryCount(), totalAssets);
  await checkType('视频').check();
  await page.getByRole('button', { name: '清空筛选' }).click();
  assert.ok(await checkType('全部类型').isChecked());
  await page.keyboard.press('Escape');
  console.log('分镜图片与故事板类型多选、取消和清空通过');
  console.log('旧入口导入、导出、单镜生图及回读通过');
  await open();
  await card(2).click();
  hold = Promise.withResolvers();
  await click('用故事板生成视频');
  await video.getByRole('button', { name: /生成视频 · / }).click({ timeout: 16000 });
  await panel.getByText(/视频任务正在生成中/).waitFor({ timeout: 20000 });
  assert.equal(await page.locator('dialog.queue-manager').count(), 0);
  await card(2).click();
  await click('候选 2');
  const chosen = (await ids())[1];
  assert.notEqual(chosen, splitIds[1]);
  await close();
  await select('clip_8');
  hold.resolve();
  hold = null;
  await sleep(2600);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await sleep(550);
  const staleResult = await state();
  assert.equal(staleResult.clips[6].sourceId, 'old');
  assert.equal(staleResult.clips[7].start, 84);
  assert.equal(staleResult.clips[6].storyboard.cells[1].selected, chosen);
  assert.equal(config['generation-queue.json'].jobs.at(-1).status, 'completed');
  assert.ok(staleResult.assets.some((a) => a.id === config['generation-queue.json'].jobs.at(-1).video.id));
  await select('clip_7');
  await page.getByRole('button', { name: /^队列管理/ }).click();
  await panel
    .getByText(/版本已变化/)
    .first()
    .waitFor();
  await capture('17-stale');
  await close();
  await open();
  await card(3).click();
  hold = Promise.withResolvers();
  await click('单独生成分镜图');
  await waitImage();
  assert.match(await readImagePrompt(), /手势连贯|保持前镜/);
  await imagePrompt.fill('只重做当前镜头，保留动作。');
  if (!(await pictureRefs.locator('b').count())) await pictureRefs.first().click();
  await submitPicture.click();
  await imageSubmitted();
  await card(3).click();
  await click('锁定');
  await close();
  await open();
  hold.resolve();
  hold = null;
  await sleep(1000);
  await complete(false);
  const finalBoard = (await state()).clips[6].storyboard;
  assert.equal(finalBoard.cells.length, 6);
  assert.ok(finalBoard.cells[2].locked);
  assert.ok(!finalBoard.cells[2].candidates.includes(config['generation-queue.json'].jobs.at(-1).images[0].id));
  await capture('18-late-image');
  console.log('等待期间改图、锁定、切段及关窗重开通过');
  await click('整板预览');
  await sheet.waitFor({ timeout: 20000 });
  const boardBox = await sheet.boundingBox();
  await drag(boardBox, 0.43, 0.18, 0.13, 0.2);
  await note(1).fill('降低脸部亮度。');
  await click('完成');
  await drag(boardBox, 0.08, 0.84, 0.12, 0.12);
  await note(2).fill('减弱衣服反光。');
  await capture('19-note');
  const regenFile = join(output, 'regen.png');
  // 六格整板原图为 3840 × 1920，PNG 编码与原图上传可能超过默认操作超时。
  const saveBoard = page.waitForEvent('download', { timeout: 45000 });
  await click('导出整板 PNG');
  await (await saveBoard).saveAs(regenFile);
  const apply = btn(/满意，拆分并应用/);
  async function regenerate() {
    await click('重新生成整张分镜');
    await imageDialog.waitFor({ timeout: 45000 });
    await waitImage();
    assert.ok(await pictureRefs.first().isDisabled());
    assert.equal(await pictureRefs.locator('b').count(), 1);
    assert.match(await readImagePrompt(), /降低脸部亮度/);
    assert.match(await readImagePrompt(), /减弱衣服反光/);
    assert.match(await readImagePrompt(), /输出画幅 16:9.*\n.*每行格数为 3、3/);
    await capture('20-image-dialog');
    await submitPicture.click();
    await complete();
    await click(/故事板生成完成，点击拆分/);
    await apply.waitFor({ timeout: 20000 });
    assert.equal(calls.at(-1).aspect, '16:9');
    assert.match(calls.at(-1).prompt, /第 2 行（从上 50%–100%）/);
    assert.ok(readFileSync(regenFile).equals(readFileSync(join(output, 'sent.png'))));
    assert.deepEqual(
      await ids(),
      finalBoard.cells.map((c) => c.selected)
    );
  }
  await regenerate();
  await capture('21-confirm');
  await click('不满意，返回标注');
  await sheet.waitFor({ timeout: 20000 });
  await sheet.click({ position: { x: boardBox.width * 0.5, y: boardBox.height * 0.25 } });
  assert.equal(await note(1).innerText(), '降低脸部亮度。');
  await click('完成');
  await regenerate();
  const boxes = panel.locator('.sb-pick input');
  const unlocked = finalBoard.cells.filter((c) => !c.locked);
  assert.equal(await boxes.count(), unlocked.length);
  await boxes.last().uncheck();
  await apply.click();
  await card(2).waitFor({ timeout: 20000 });
  await card(2).click();
  const after = (await state()).clips[6].storyboard;
  for (const [i, c] of after.cells.entries()) {
    const old = finalBoard.cells[i];
    if (old.locked || old.id === unlocked.at(-1).id) {
      assert.equal(c.selected, old.selected);
      assert.deepEqual(c.candidates, old.candidates);
    } else {
      assert.notEqual(c.selected, old.selected);
      assert.deepEqual(c.candidates, [...old.candidates, c.selected]);
    }
  }
  await capture('22-versions');
  await close();
  await open();
  assert.deepEqual(
    await ids(),
    after.cells.map((c) => c.selected)
  );
  console.log('意见回显、标注 PNG 原样传入图生图、不满意返回、确认切分新增版本、锁定与取消勾选和重开通过');
  const historyButtons = panel.locator('.sb-history button');
  const requests = calls.length;
  assert.ok((await historyButtons.count()) >= 2);
  await panel.locator('aside').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await capture('23-history');
  for (const index of [1, 0]) {
    const entry = historyButtons.nth(index);
    const url = await entry.locator('img').getAttribute('src');
    await entry.click();
    await boxes.first().waitFor();
    assert.equal(await panel.locator('.sb-cut-image img').getAttribute('src'), url);
    assert.equal(await boxes.count(), unlocked.length);
    assert.equal(await panel.locator('.sb-pick input:checked').count(), 0);
    if (index) await click('返回编辑');
  }
  await boxes.first().check();
  await capture('24-history-split');
  await click('拆分并采用 1 格');
  await card(2).waitFor({ timeout: 30000 });
  const replayed = (await state()).clips[6].storyboard.cells;
  for (const [i, c] of replayed.entries()) {
    const changed = c.id === unlocked[0].id;
    assert.equal(c.selected, changed ? c.candidates.at(-1) : after.cells[i].selected);
    assert.equal(c.candidates.length, after.cells[i].candidates.length + Number(changed));
  }
  assert.equal(calls.length, requests);
  console.log('历史原图逐张打开、保留原图、仅自动采用勾选格、不重复生图通过');
  await card(2).click();
  await click('单独生成分镜图');
  await waitImage();
  for (const ref of await pictureRefs.all()) {
    if (await ref.getAttribute('aria-pressed') === 'true') await ref.click();
  }
  await imagePrompt.fill('镜头内出现');
  await page.keyboard.insertText('@测试怀表');
  await imageDialog.locator('.picker-filters').getByText('道具', { exact: true }).click();
  await imageDialog.locator('.picker button').filter({ hasText: '待生成' }).click();
  const tag = imagePrompt.locator('[data-type=mention][data-kind=prop]');
  assert.equal(await tag.getAttribute('data-pending'), 'true');
  assert.ok(await submitPicture.isDisabled());
  await tag.click();
  const generateRef = imageDialog.getByRole('button', { name: '生成图片', exact: true });
  await generateRef.waitFor();
  assert.equal(await readImagePrompt(), '黄铜怀表白底图');
  await closePicture();
  await tag.click();
  await generateRef.click();
  await submitPicture.waitFor();
  await imagePrompt.locator('[data-kind=prop][data-pending=false]').waitFor({ timeout: 20000 });
  assert.match(await readImagePrompt(), /镜头内出现.*测试怀表/);
  assert.ok(await submitPicture.isEnabled());
  assert.equal(await pictureRefs.locator('b').count(), 1);
  assert.equal(config['generation-queue.json'].jobs.at(-1).promptId, 'test-prop');
  await closePicture();
  console.log('图片待生成对象点击、取消返回、生成后自动回填通过');
} catch (e) {
  console.error(e);
  console.error((await page.locator('body').innerText()).slice(-1100));
  await page.screenshot({ path: join(tmpdir(), 'story-debug.jpg') });
  throw e;
} finally {
  await page.close();
  await browser.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
