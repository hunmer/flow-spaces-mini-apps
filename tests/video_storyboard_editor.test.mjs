import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { generation, normalize, mergeGenerated } from '../video_storyboard/src/model.js';
import {
  applyStoryJob,
  fixedStory,
  gridHistory,
  completedGrids,
  initialStory,
  layoutFor,
  planImages,
  storyVideoDraft,
  storyText,
  editStoryText,
  storyVideoJob,
  rowCounts,
  switchMovie,
  timed,
  withStory,
} from '../video_storyboard/src/story.js';
import { fillBoardInput, markedBoardInput, pointInImage, validRegion } from '../video_storyboard/src/storyCanvas.js';
import { boardSlots, videoBoardDraft } from '../video_storyboard/src/shotBoard.js';
import { projectStore } from '../video_storyboard/src/storage.js';
import service from '../video_storyboard/src/services/queue.js';

const image = (id) => ({ id, name: id, type: 'image', url: 'https://example.org/' + id + '.png' });
function demo() {
  const prompt = Array.from(
    { length: 6 },
    (_, i) =>
      '镜头 ' +
      (i + 1) +
      '｜段内 ' +
      i +
      '–' +
      (i + 1) +
      ' 秒｜原片 ' +
      (i + 10) +
      '–' +
      (i + 11) +
      ' 秒\n画面：动作' +
      (i + 1) +
      (i === 1 ? '，老班长说：{台词}' : '')
  ).join('\n');
  const assets = ['a', 'b', 'c', 'd', 'e', 'f', 'person', 'grid'].map(image);
  assets.push(
    { ...image('old'), type: 'video', url: 'https://example.org/old.mp4' },
    { ...image('voice'), type: 'audio', url: 'https://example.org/voice.wav', speakerName: '老班长', promptId: 'voice' }
  );
  const project = {
    ...normalize({
      assets,
      clips: [
        {
          id: 'c',
          duration: 14.5,
          sourceId: 'old',
          videoPrompt: { prompt, model: 'happywan', assetIds: ['voice', 'person'], quality: '480', aspect: '16:9' },
          shotImages: assets.slice(0, 6).map((a, time) => ({ time, outputIds: [a.id] })),
        },
        { duration: 3, id: 'other' },
      ],
    }),
    boardId: 'p',
  };
  const clip = project.clips[0],
    board = initialStory(clip, project);
  clip.storyboard = board;
  const job = {
    id: 'job',
    boardId: 'p',
    kind: 'video',
    clip: 'c',
    sourceId: 'old',
    video: { id: 'v', type: 'video', generated: true, url: 'https://example.org/v.mp4' },
    status: 'completed',
    media: { valid: true },
    story: {
      clipId: 'c',
      type: 'video',
      targets: [],
      revision: 0,
      cells: structuredClone(board.cells),
      gridId: 'grid',
      duration: 23,
    },
  };
  return { project, clip, board, job };
}

test('A01 A02 · 不连续镜头按段内时间显示已有图片，缺图占位，空提示没有格子', () => {
  const { project, clip } = demo();
  delete clip.storyboard;
  clip.videoPrompt.prompt = '镜头 17｜段内 8.8–11 秒｜原片 34.8–37 秒\n镜头 14｜段内 1.2–3.8 秒｜原片 27.2–29.8 秒';
  clip.shotImages = [
    { ...clip.shotImages[0], time: 1.2 },
    { ...clip.shotImages[1], time: 3.8 },
  ];
  const board = fixedStory(clip, project);
  assert.deepEqual(
    board.cells.map((c) => c.sources[0]),
    [
      { label: '镜头 14', time: 1.2, end: 3.8 },
      { label: '镜头 17', time: 8.8, end: 11 },
    ]
  );
  assert.deepEqual(
    board.cells.map((c) => c.selected),
    ['a', '']
  );
  clip.storyboard = board;
  clip.shotImages.push({ ...clip.shotImages[1], time: 8.8 });
  const added = fixedStory(clip, project);
  assert.deepEqual(
    added.cells.map((c) => c.selected),
    ['a', 'b']
  );
  assert.equal(added.cells[1].id, board.cells[1].id);
  board.cells[1].review = 'b';
  assert.equal(fixedStory(clip, project).cells[1].selected, '');
  board.cells[1].review = '';
  assert.equal(fixedStory(clip, project).cells[1].selected, '');
  clip.videoPrompt.prompt = '普通提示词';
  const empty = fixedStory(clip, project);
  assert.equal(empty.cells.length, 0);
  assert.throws(() => videoBoardDraft(clip, [], [], 1, 'grid'), /至少选择/);
});

test('A02 A17 · 旧稿自动恢复一镜一格，保留同镜头的采用、锁定、描述和历史', () => {
  const { project, clip, board } = demo();
  const [a, b, c, d, e, f] = board.cells;
  a.description = '已编辑';
  a.locked = true;
  a.history = [{ results: ['a'] }];
  board.cells = [
    f,
    a,
    { ...b, id: 'extra', sources: [] },
    { ...e, sources: [...e.sources, ...d.sources] },
    c,
    { ...c, id: 'copy' },
  ];
  board.unassigned = [b.dialogue];
  const next = fixedStory(clip, project);
  assert.deepEqual(
    next.cells.map((c) => c.selected),
    ['a', 'b', 'c', 'd', 'e', 'f']
  );
  assert.equal(next.cells[0], a);
  assert.equal(next.cells[1].dialogue, b.dialogue);
  assert.equal(next.archived.length, 3);
  assert.equal(next.unassigned.length, 0);
  assert.equal(new Set(next.cells.map((c) => c.id)).size, 6);
  const result = withStory(clip, next, project.assets);
  const reopened = normalize({ ...project, clips: [result, project.clips[1]] }).clips[0];
  assert.deepEqual(fixedStory(reopened, project), next);
  assert.equal(reopened.videoPrompt.prompt, clip.videoPrompt.prompt);
  assert.equal(reopened.duration, 14.5);
  assert.deepEqual(
    boardSlots(reopened, project.assets)[1].items.map((i) => i.asset.id),
    ['b']
  );
});

function omitSecond(clip) {
  clip.videoPrompt.prompt = clip.videoPrompt.prompt.replace(/镜头 2｜[\s\S]*?(?=镜头 3｜)/, '');
}

test('A03 A04 · 提示词决定格数，恢复镜头找回原稿，输出时间权重独立', () => {
  const { board, clip, project } = demo();
  const prompt = clip.videoPrompt.prompt;
  board.cells[1].locked = true;
  omitSecond(clip);
  const next = fixedStory(clip, project);
  assert.deepEqual(
    next.cells.map((c) => c.selected),
    ['a', 'c', 'd', 'e', 'f']
  );
  clip.storyboard = next;
  clip.videoPrompt.prompt = prompt;
  assert.deepEqual(fixedStory(clip, project).cells, board.cells);
  const times = timed(next.cells, 23);
  assert.equal(times[0].start, 0);
  assert.equal(times.at(-1).end, 23);
  times.slice(1).forEach((c, i) => assert.equal(c.start, times[i].end));
});

test('A05 A07 · 缺图、锁定、已有候选、任务与指定格校验', () => {
  const { board, project } = demo();
  for (const c of board.cells.slice(1, 5)) {
    c.selected = '';
    c.candidates = [];
  }
  board.cells[0].locked = board.cells[5].locked = true;
  const run = (ids = null, jobs = []) => planImages(board, jobs, ids, project.assets).filter((p) => !p.skip);
  assert.deepEqual(
    run().map((p) => p.i),
    [1, 2, 3, 4]
  );
  board.cells[1].candidates = ['a'];
  board.cells[2].refs = [];
  board.cells[3].description = '';
  const plan = run(null, [{ status: 'queued', story: { targets: [board.cells[4].id] } }]);
  assert.deepEqual(
    plan.map((p) => p.i),
    [2, 3]
  );
  assert.deepEqual(plan[0].refs, []);
  assert.equal(plan[1].prompt, '');
  assert.match(plan[0].prompt, /动作3/);
  assert.equal(run([board.cells[1].id]).length, 1);
});

test('整板完成通知只包含新完成且可拆分的图片，不重复通知历史或单镜', () => {
  const { board } = demo();
  const story = { type: 'grid', cells: board.cells, layout: layoutFor(board.cells, board.ratio) };
  const job = { id: 'grid', story, status: 'completed', images: [image('one'), image('two')] };
  const previous = [{ ...job, id: 'old' }, { ...job, status: 'running' }];
  const jobs = [previous[0], job, { ...job, id: 'cell', story: { ...story, type: 'cell' } },
    { ...job, id: 'failed', status: 'failed' }];
  assert.deepEqual(completedGrids(undefined, jobs), []);
  assert.deepEqual(completedGrids(previous, jobs).map(entry => entry.image.id), ['one', 'two']);
  assert.deepEqual(completedGrids(jobs, jobs), []);
});

test('整板历史按生成时间排列，保留多图，排除已删除、单镜和失败结果', () => {
  const { board } = demo();
  const story = { type: 'grid', cells: board.cells, layout: layoutFor(board.cells, board.ratio) };
  const assets = new Map(['old', 'new', 'other'].map((id, generatedAt) => [id, { ...image(id), generatedAt }]));
  const job = { status: 'completed', story, images: [image('old'), image('removed'), image('new')] };
  const other = { ...job, images: [image('other')] };
  const entries = gridHistory([
    job,
    { ...other, story: { ...story, type: 'repair' } },
    { ...other, status: 'failed' },
    { ...other, status: 'cancelled' },
  ], assets);
  assert.deepEqual(entries.map(({ image }) => image.id), ['new', 'old']);
  assert.ok(entries.every((entry) => entry.job === job));
});

test('整板补图和重生成各占一格，完成后替换为实际返回图，取消和失败后清除占位', () => {
  const { board } = demo();
  const story = { type: 'grid', cells: board.cells, layout: layoutFor(board.cells, board.ratio) };
  const assets = new Map(['old', 'new', 'more'].map((id, generatedAt) => [id, { ...image(id), generatedAt }]));
  const done = { id: 'done', status: 'completed', story, images: [image('old')] };
  const fill = { id: 'fill', status: 'queued', story };
  const regen = { id: 'regen', status: 'running', story: { ...story, regenerate: true } };
  const jobs = [done, fill, regen, { ...regen, story: { type: 'cell' } }];
  const keys = () => gridHistory(jobs, assets).map(({ image, job }) => image?.id || job.id);
  assert.deepEqual(keys(), ['regen', 'fill', 'old']);
  regen.status = 'paused';
  assert.deepEqual(keys(), ['regen', 'fill', 'old']);
  Object.assign(regen, { status: 'completed', images: [image('new'), image('more')] });
  assert.deepEqual(keys(), ['fill', 'more', 'new', 'old']);
  for (const status of ['cancelled', 'failed']) {
    Object.assign(fill, { status, pendingSave: status === 'failed' });
    assert.deepEqual(keys(), ['more', 'new', 'old']);
  }
});

test('五格整板重拆按实际行列定位并记住校正结果', () => {
  const { project, board, clip } = demo();
  const cells = board.cells.slice(0, 5);
  const cuts = { y0: 0.32, y1: 0.66 };
  const layout = layoutFor(cells, board.ratio, 600, 300, cuts, [2, 2, 1]);
  assert.deepEqual(layout.rects[4].rect, [0, 198, 600, 102]);
  const story = { type: 'split', token: board.token, revision: board.revision, gridImageId: 'grid', clipId: clip.id, targets: [cells[4].id], layout, cuts, originalJobId: 'first' };
  const tile = { ...image('new'), cellId: cells[4].id };
  const clips = applyStoryJob(project.clips, [tile, ...project.assets], { id: 'again', story }, [tile]);
  const next = clips[0].storyboard;
  assert.deepEqual(next.gridSplits.grid, { rows: [2, 2, 1], cuts });
  assert.equal(next.cells[4].selected, tile.id);
  assert.equal(next.cells[4].review, '');
  assert.deepEqual(next.cells[4].candidates, [...cells[4].candidates, tile.id]);
  assert.equal(next.cells[4].history.at(-1).jobId, 'first');
});

test('七格整板按 3+3+1 等高合并，末格左对齐，按返回图片尺寸拆回且不含空白', () => {
  const cells = Array.from({ length: 7 }, (_, id) => ({ id }));
  const layout = layoutFor(cells, '4:3');
  assert.deepEqual(layout.rects.map(({ rect }) => rect[3]), Array(7).fill(960));
  assert.deepEqual(layout.rects[6].rect, [0, 1920, 1280, 960]);
  const eight = layoutFor([...cells, { id: 7 }], '4:3');
  assert.deepEqual(eight.rects[7].rect, [1280, 1920, 1280, 960]);
  const split = layoutFor(cells, '4:3', 1200, 901);
  assert.deepEqual(split.rects[6].rect, [0, 601, 400, 300]);
  assert.deepEqual(split.rects.filter(c => !c.col).map(c => c.rect[3]), [300, 301, 300]);
});

test('A06 · 每像素恰好一次，五格异列与六格 2:1，错线不可切', () => {
  assert.deepEqual(rowCounts(5), [2, 3]);
  assert.deepEqual(rowCounts(7), [3, 3, 1]);
  const { board } = demo(),
    { width, height } = layoutFor(board.cells, '4:3');
  assert.equal(width, 2 * height);
  const pixels = new Uint8Array(307 * 177);
  const layout = layoutFor(board.cells.slice(1), '4:3', 307, 177, { y0: 0.52, '0x0': 0.42 });
  for (const {
    rect: [x, y, w, h],
  } of layout.rects)
    for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) pixels[j * 307 + i]++;
  assert.ok(pixels.every((x) => x === 1));
  assert.throws(() => layoutFor(board.cells, '4:3', 310, 180, { '0x0': 0.8 }), /交叉/);
});

test('A08 · 等比留白、缩放和平移后反算，拒绝无效圈选', () => {
  for (const [x, y, b] of [
    [300, 150, { left: 100, top: 0, width: 800, height: 600 }],
    [340, 260, { left: -60, top: -40, width: 1600, height: 1200 }],
  ]) {
    const p = pointInImage(x, y, b);
    assert.deepEqual(p, [0.25, 0.25]);
    assert.deepEqual([p[0] * 1600, p[1] * 1200], [400, 300]);
  }
  assert.equal(pointInImage(1, 1, { left: 100, top: 0, width: 800, height: 600 }), null);
  for (const points of [
    [],
    [
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    [
      [1, 0],
      [0, 0],
      [0, 2],
    ],
  ])
    assert.ok(!validRegion({ points, instruction: '改' }));
  assert.ok(
    !validRegion({
      points: [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
      instruction: ' ',
    })
  );
});

test('A09 A10 A12 · 修改仅追加原格，校验父图，提示词移除镜头后不回填', () => {
  const { project, board } = demo(),
    cell = board.cells[1];
  const job = {
    id: 'r',
    boardId: 'p',
    status: 'completed',
    composited: true,
    images: [image('v2')],
    story: { type: 'repair', base: 'b', clipId: 'c', targets: [cell.id] },
  };
  const merged = mergeGenerated(project, [job]);
  assert.equal(merged.clips[0].storyboard.cells[1].selected, 'b');
  assert.equal(merged.clips[0].storyboard.cells[1].review, 'v2');
  assert.equal(merged.clips[0].storyboard.cells[0], board.cells[0]);
  cell.selected = 'd';
  assert.equal(mergeGenerated(project, [job]).clips, project.clips);
  cell.selected = 'b';
  omitSecond(project.clips[0]);
  const stale = mergeGenerated(project, [job]);
  assert.equal(stale.clips, project.clips);
  assert.equal(fixedStory(stale.clips[0], stale).cells.length, 5);
  assert.equal(stale.assets[0].id, 'v2');
});

test('分镜文本保留视频原文及引用，画面分镜提示词独立用于生图', () => {
  const { clip, project } = demo();
  const body = '场景：{{ Mixed2 }}\n画面：动作1\n音效：<脚步声>\n转场：硬切。';
  clip.promptIds = ['voice', 'scene'];
  clip.videoPrompt.prompt = clip.videoPrompt.prompt.replace('画面：动作1', body);
  clip.shotImages[0].form.prompt = '单独的画面提示词';
  const board = initialStory(clip, project);
  const slot = boardSlots(clip, project.assets)[0];
  const cell = board.cells[0];
  const shot = storyText(clip, slot, cell);
  assert.equal(shot.videoPrompt.prompt, body);
  assert.equal(cell.description, '单独的画面提示词');
  const original = clip.videoPrompt.prompt;
  const updated = body.replace('动作1', '@[b]转身').replace('Mixed2', 'Mixed1');
  Object.assign(cell, editStoryText({ videoPrompt: { ...shot.videoPrompt, prompt: updated }, promptIds: ['scene'] }, project));
  const draft = storyVideoDraft(clip, board, project);
  assert.equal(draft.videoPrompt.prompt, original.replace('动作1', '@[b]转身'));
  assert.ok(draft.videoPrompt.assetIds.includes('b'));
  assert.equal(clip.videoPrompt.prompt, original);
  assert.equal(storyText(clip, slot, cell).videoPrompt.prompt, updated);
  assert.doesNotMatch(planImages(board, [], [cell.id], project.assets)[0].prompt, /转身/);
  assert.throws(() => editStoryText(clip, project), /镜头标题/);
});

test('A12 A13 · 使用原视频草稿和生成参数，编辑只应用到对应镜头，引用正确重排', () => {
  const { board, project, clip, job } = demo();
  job.story.script = clip.videoPrompt.prompt;
  omitSecond(clip);
  const next = fixedStory(clip, project);
  const original = clip.videoPrompt.prompt;
  next.cells[0].description = '单图提示词';
  assert.equal(storyVideoDraft(clip, next, project).videoPrompt.prompt, original);
  const shot = storyText(clip, boardSlots(clip, project.assets)[0], next.cells[0]);
  shot.videoPrompt.prompt = '画面：举起茶杯\n老班长说：{你好}';
  Object.assign(next.cells[0], editStoryText(shot, project));
  assert.equal(next.cells[0].dialogue, '老班长说：你好');
  assert.equal(next.cells[0].description, '单图提示词');
  const draft = storyVideoDraft(clip, next, project);
  assert.equal(clip.videoPrompt.prompt, original);
  assert.equal(draft.videoPrompt.model, clip.videoPrompt.model);
  assert.equal(draft.videoPrompt.duration, clip.videoPrompt.duration);
  const slots = boardSlots(draft, project.assets);
  assert.equal(slots.length, 5);
  assert.equal(slots[0].body, shot.videoPrompt.prompt);
  assert.equal(slots[1].body, boardSlots(clip, project.assets)[1].body);
  const video = videoBoardDraft(
    draft,
    slots,
    slots.map((s) => s.start),
    3,
    'grid'
  );
  const { input, refs } = generation(video, project.assets);
  assert.deepEqual(
    refs.map((a) => a.id),
    ['grid', 'person', 'voice']
  );
  assert.match(input.prompt, /Mixed 3/);
  assert.doesNotMatch(input.prompt, /动作2|老班长说：台词|动作1/);
  assert.equal(mergeGenerated(project, [job]).clips[0].sourceId, 'old');
  assert.equal(mergeGenerated({ ...project, boardId: 'elsewhere' }, [job]).assets.length, project.assets.length);
  board.revision++;
  assert.equal(mergeGenerated(project, [job]).clips[1].start, 14.5);
});

test('原视频弹窗临时换图及仅文字镜头不改已采用图，回填按实际拼板校验', () => {
  const { project, clip, board, job } = demo();
  const picked = ['f', '', 'c', 'd', 'e', 'f'];
  const grid = project.assets.find((a) => a.id === 'grid');
  job.story = storyVideoJob(
    clip,
    { story: board, picked, columns: 3, times: [0, 2, 3, 4, 5] },
    grid,
    project.assets,
    23,
    1200,
    600
  );
  assert.deepEqual(
    grid.storyGrid.rects.map((r) => r.assetId),
    ['f', 'c', 'd', 'e', 'f']
  );
  assert.deepEqual(grid.storyGrid.rects[4].rect, [400, 300, 400, 300]);
  assert.equal(board.cells[0].selected, 'a');
  assert.equal(mergeGenerated(project, [job]).clips[0].sourceId, 'v');
  project.assets.find((a) => a.id === 'f').imageVersion = 'changed';
  assert.equal(mergeGenerated(project, [job]).clips[0].sourceId, 'old');
});

test('A14 A15 A18 · 仅应用有效版本，重放回调和旧版切换不漂移', () => {
  const { project, job } = demo();
  for (const media of [{ valid: false }, { valid: true, confirm: true }])
    assert.equal(mergeGenerated(project, [{ ...job, media }]).clips, project.clips);
  const next = mergeGenerated(project, [job, job]);
  assert.equal(next.clips[0].sourceId, 'v');
  assert.equal(next.clips[1].start, 23);
  assert.deepEqual(next.clips[0].videoPrompt.assetIds, ['voice', 'person', 'grid']);
  const loaded = { ...normalize(JSON.parse(JSON.stringify(next))), boardId: 'p' };
  assert.equal(mergeGenerated(loaded, [job]), loaded);
  let clips = loaded.clips;
  for (let i = 0; i < 4; i++) {
    clips = switchMovie(clips, 'c', 'old', 14.5);
    assert.equal(clips[1].start, 14.5);
    clips = switchMovie(clips, 'c', 'v', 23, 'grid');
    assert.equal(clips[1].start, 23);
  }
  assert.equal(clips[1].duration, 3);
});

test('A11 · 双击、失败重试、超时回查与重开复用原任务', async () => {
  let state;
  const calls = [];
  const ctx = {
    user: { id: 'test' },
    readConfig: (key) => (key === 'generation-queue.json' ? structuredClone(state) : null),
    writeConfig: (_, v) => {
      state = structuredClone(v);
    },
    listRunningTasks: () => [],
    runWorkflow: async (id) => {
      calls.push(id);
      return id === 't'
        ? { timedOut: true, executionId: 'original' }
        : id === 'f' && calls.filter((c) => c === 'f').length === 1
          ? { error: 'failed' }
          : { images: ['https://example.org/ok.png'] };
    },
  };
  const submit = (id) =>
    service.enqueueImage(
      {
        boardId: 'p',
        id,
        name: id,
        story: { type: 'cell', clipId: 'c', targets: [id] },
        mode: 'text_to_image',
        input: { prompt: '图' },
      },
      ctx
    );
  for (const id of ['f', 't', 'ok', 'ok']) {
    submit(id);
    await sleep(1);
  }
  const retry = (id) => service.controlQueue({ action: 'retry', boardId: 'p', ids: [id] }, ctx);
  assert.throws(() => retry('t'), /原任务/);
  retry('f');
  await sleep(5);
  const jobs = service.videoQueue({}, ctx).jobs;
  assert.equal(jobs[1].executionId, 'original');
  assert.equal(jobs[0].status, 'completed');
  assert.deepEqual(calls, ['f', 't', 'ok', 'f']);
});

test('A16 · 损坏文件与无声 MP4 不得替换有声成片', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-media-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'silent.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=320x180:d=2', '-an', file]);
  for (const buffer of [readFileSync(file), Buffer.from('broken')]) {
    let state;
    const ctx = {
      projectDir: dir,
      user: { id: 'test' },
      readConfig: (k) => (k === 'generation-queue.json' ? structuredClone(state) : null),
      writeConfig: (_, v) => {
        state = structuredClone(v);
      },
      listRunningTasks: () => [],
      runWorkflow: async () => ({
        steps: [
          { nodeId: 'node_1782272191524_rvv1lk', output: { result: 'data:video/mp4;base64,' + buffer.toString('base64') } },
        ],
      }),
    };
    const { project, job } = demo();
    service.enqueueVideo(
      {
        ...job,
        media: undefined,
        video: undefined,
        input: { prompt: '视频', model: 'happywan', aspect: '16:9', duration: '2', enableSound: 'on' },
      },
      ctx
    );
    for (let i = 0; i < 400 && state.jobs[0].status === 'running'; i++) await sleep(10);
    const result = state.jobs[0];
    assert.match(result.media.error, buffer.length === 6 ? /解码/ : /音轨/);
    assert.equal(mergeGenerated(project, [result]).clips[0].sourceId, 'old');
  }
});

test('保存 · 两个窗口对同一项目写入时拒绝旧快照', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const api = {
    db: () => ({
      exec: (sql) => db.exec(sql),
      ...Object.fromEntries(['get', 'all', 'run'].map((op) => [op, (sql, args = []) => db.prepare(sql)[op](...args)])),
    }),
  };
  const a = projectStore(api, 'a'),
    b = projectStore(api, 'b');
  await a.start(false);
  const p = await a.create(demo().project),
    q = await b.open(p.boardId);
  await a.save({ ...p, title: '新版' });
  await assert.rejects(b.save(q), /冲突/);
  assert.equal((await b.verify(q.boardId)).title, '新版');
});

test('A01 · 同一源镜头可同时接收 A/B 四选一，重复任务不上传', async () => {
  const { runTool } = await import('../video_storyboard/src/agent.js');
  const { bindShots } = await import('../video_storyboard/src/shotBoard.js');
  const { project } = demo();
  const shots = ['A', 'B'].map((group) => ({
    clipId: 'c',
    time: 0,
    taskId: 'mj',
    group,
    paths: [1, 2, 3, 4].map((i) => '/tmp/' + group + i + '.png'),
  }));
  let uploads = 0;
  const ui = {
    project,
    editor: 'test',
    importAssets: async (paths, bindings) => {
      uploads++;
      const items = paths.map((_, i) => image('new' + i));
      const next = { ...ui.project, assets: [...items, ...ui.project.assets] };
      ui.project = { ...next, clips: bindShots(next, bindings(items)) };
      return items;
    },
  };
  const importBatch = () => runTool('import_shot_images', { editor: 'test', shots }, ui);
  await importBatch();
  ui.project = { ...normalize(ui.project), boardId: 'p' };
  const result = await importBatch();
  assert.equal(result.shots[0].outputIds.length, 8);
  assert.equal(uploads, 1);
});

test('整板补图和圈选重生成共享实际画幅、行高与列界，只有空格携带描述', () => {
  const { board } = demo();
  const cells = board.cells.slice(0, 5);
  const targets = cells.slice(1, 4).map((c) => c.id);
  const layout = layoutFor(cells, '4:3');
  const fill = fillBoardInput({ layout }, cells, targets);
  const regen = markedBoardInput({}, layout, [{ points: [[0, 0], [100, 0], [100, 100]], instruction: '左上角补光' }]);
  for (const input of [fill, regen]) {
    assert.equal(input.ratio, '16:9');
    assert.match(input.prompt, /3840×1920（2:1）。输出画幅 16:9/);
    assert.match(input.prompt, /固定 2 行，共 5 格，从上到下每行格数为 2、3/);
    assert.match(input.prompt, /第 1 行（从上 0%–50%）.*第 2 格 50%–100%/);
    assert.match(input.prompt, /第 2 行（从上 50%–100%）.*第 4 格 33.33%–66.67%/);
  }
  assert.match(fill.prompt, /只填充第 2、3、4 格/);
  assert.match(fill.prompt, /第 1、5 格为已有画面/);
  assert.doesNotMatch(fill.prompt, /动作[15]/);
  for (const n of [2, 3, 4]) assert.ok(fill.prompt.includes('动作' + n));
  assert.match(regen.prompt, /左上角补光/);
  assert.doesNotMatch(regen.prompt, /灰色编号/);
  const portrait = layoutFor(cells, '3:4', 900, 1000, { y0: 0.51, '0x0': 0.45 });
  const all = fillBoardInput({ layout: portrait }, cells, cells.map((c) => c.id));
  assert.equal(all.ratio, '1:1');
  assert.match(all.prompt, /0%–51%.*第 1 格 0%–45%/);
  assert.doesNotMatch(all.prompt, /已有画面|^0$/m);
});

test('整板补图在写入时跳过已有图、待审候选、后来导入的图和锁定格', () => {
  const { project, clip, board } = demo();
  const cells = board.cells;
  for (const c of cells.slice(1)) Object.assign(c, { selected: '', candidates: [] });
  clip.shotImages = clip.shotImages.filter((row) => [0, 3].includes(row.time));
  Object.assign(cells[2], { candidates: ['c'], review: 'c' });
  cells[4].locked = true;
  const fresh = cells.map((c) => ({ ...image('fill-' + c.id), cellId: c.id }));
  const job = { id: 'fill', story: { clipId: clip.id, type: 'split', revision: board.revision, token: board.token, targets: cells.map((c) => c.id) } };
  const assets = [...project.assets, ...fresh];
  const [result] = applyStoryJob(project.clips, assets, job, fresh);
  for (const i of [0, 2, 3, 4]) assert.equal(result.storyboard.cells[i], cells[i]);
  for (const i of [1, 5]) {
    assert.deepEqual(result.storyboard.cells[i].candidates, [fresh[i].id]);
    assert.equal(result.storyboard.cells[i].selected, fresh[i].id);
    assert.equal(result.storyboard.cells[i].review, '');
  }
  const replay = { id: 'replay', story: { ...job.story, revision: result.storyboard.revision, token: result.storyboard.token, originalJobId: job.id, fillOnly: true } };
  const clips = [result];
  assert.equal(applyStoryJob(clips, assets, replay, fresh), clips);
});

test('整板图生图使用原始标注文件和整板坐标，拒绝无意见或越界的标注', () => {
  const file = { name: '标注故事板.png' };
  const layout = layoutFor(demo().board.cells.slice(0, 4), '4:3', 2560, 1920);
  const mark = {
    points: [
      [640, 480],
      [1920, 480],
      [1920, 960],
    ],
    instruction: '  调暗窗户  ',
  };
  const input = markedBoardInput(file, layout, [mark, { ...mark, instruction: '蓝色帽子' }]);
  assert.equal(input.file, file);
  assert.equal(input.ratio, '4:3');
  assert.match(input.prompt, /每行格数为 2、2/);
  assert.match(input.prompt, /区域 1（左起 25%–75%，上起 25%–50%）调暗窗户/);
  assert.match(input.prompt, /区域 2.*蓝色帽子/);
  assert.throws(() => markedBoardInput(file, layout, []));
  assert.throws(() => markedBoardInput(file, layout, [{ ...mark, instruction: '  ' }]));
  assert.throws(() =>
    markedBoardInput(file, layout, [
      {
        ...mark,
        points: [
          [-1, 1],
          [70, 60],
          [200, 40],
        ],
      },
    ])
  );
});

test('整板重生成确认后仅采用所选切片，保留旧版，拒绝过期或重复应用', () => {
  const { project, board } = demo();
  board.grid = { id: 'grid' };
  board.cells[0].locked = true;
  const images = board.cells.slice(0, 2).map(({ id }) => ({ ...image('new-' + id), cellId: id }));
  const assets = [...project.assets, ...images];
  const job = {
    id: 'regen',
    story: {
      type: 'grid',
      regenerate: true,
      clipId: 'c',
      targets: board.cells.map((c) => c.id),
      revision: board.revision,
      layout: layoutFor(board.cells, board.ratio),
    },
  };
  const apply = (clips) => applyStoryJob(clips, assets, job, images);
  assert.equal(apply(project.clips), project.clips);
  job.story.type = 'split';
  job.story.token = 'stale';
  assert.equal(apply(project.clips), project.clips);
  job.story.token = board.token;
  const clips = apply(project.clips);
  const result = clips[0].storyboard;
  assert.equal(result.grid, undefined);
  assert.equal(result.revision, board.revision + 1);
  assert.equal(result.cells[0], board.cells[0]);
  assert.deepEqual(result.cells[1].candidates, ['b', images[1].id]);
  assert.equal(result.cells[1].selected, images[1].id);
  assert.equal(result.cells[2], board.cells[2]);
  assert.deepEqual(clips[0].shotImages[1].outputIds, [images[1].id, 'b']);
  assert.equal(apply(clips), clips);
});
