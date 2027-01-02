import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { normalize, mergeGenerated } from '../video_storyboard/src/model.js';
import {
  arrange,
  initialStory,
  layoutFor,
  planImages,
  prepareStoryVideo,
  refreshCandidates,
  rowCounts,
  switchMovie,
  timed,
  withStory,
} from '../video_storyboard/src/story.js';
import { pointInImage, validRegion } from '../video_storyboard/src/storyCanvas.js';
import { boardSlots } from '../video_storyboard/src/shotBoard.js';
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
  board.video.duration = 23;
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

test('A01 A02 A17 · 重读候选、同源多格及无源格，旧镜头位按格序去重', () => {
  const { project, clip, board } = demo();
  const slots = boardSlots(clip, project.assets);
  assert.deepEqual(refreshCandidates(board, slots).cells, board.cells);
  let next = arrange(board, 'insert', 1, 2);
  next = arrange(next, 'insert', 2, 3);
  next = arrange(next, 'insert', 3, 4);
  next.cells[2].selected = 'f';
  next.cells[3].selected = 'c';
  next.cells[4].sources = [];
  const result = withStory(clip, next, project.assets);
  const reopened = normalize({ ...project, clips: [result, project.clips[1]] }).clips[0];
  assert.equal(new Set(reopened.storyboard.cells.map((c) => c.id)).size, 9);
  assert.deepEqual(reopened.storyboard, next);
  assert.equal(reopened.videoPrompt.prompt, clip.videoPrompt.prompt);
  assert.equal(reopened.duration, 14.5);
  assert.deepEqual(
    boardSlots(reopened, project.assets)[1].items.map((i) => i.asset.id),
    ['b', 'f', 'c']
  );
  const empty = initialStory(project.clips[1], project);
  assert.equal(arrange(empty, 'insert', 0, 0).cells[0].sources.length, 0);
});

test('A03 A04 · 移动、锁定、删除后待分配台词与时间边界', () => {
  const { board, clip, project } = demo();
  board.cells[0].locked = board.cells[5].locked = true;
  assert.equal(arrange(board, 'delete', 0), board);
  assert.equal(arrange(board, 'move', 3, 0), board);
  assert.equal(arrange(board, 'insert', 2, 6), board);
  assert.equal(arrange(board, 'move', 3, 1).cells[1].selected, 'd');
  const next = arrange(board, 'delete', 1);
  assert.deepEqual(
    next.cells.map((c) => c.selected),
    ['a', 'c', 'd', 'e', 'f']
  );
  assert.deepEqual(next.unassigned, ['老班长说：台词']);
  assert.throws(() => prepareStoryVideo(clip, next, project.assets, 'grid'), /待分配/);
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
  const run = (ids = null, jobs = []) =>
    planImages(board, jobs, ids, project.assets, 'image_to_image', ['m'], { model: 'm' }).filter((p) => !p.skip);
  assert.deepEqual(
    run().map((p) => p.i),
    [1, 2, 3, 4]
  );
  board.cells[1].candidates = ['a'];
  board.cells[2].refs = [];
  board.cells[3].description = '';
  const plan = run(null, [{ status: 'queued', story: { targets: [board.cells[4].id] } }]);
  assert.deepEqual(
    plan.map((p) => p.error),
    ['请选择参考图', '请填写描述']
  );
  assert.equal(run([board.cells[1].id]).length, 1);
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

test('A09 A10 A12 · 修改仅追加原格，校验父图，迟到和删格不覆盖', () => {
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
  project.clips[0].storyboard = arrange(board, 'delete', 1);
  const stale = mergeGenerated(project, [job]);
  assert.equal(stale.clips[0].storyboard.cells.length, 5);
  assert.equal(stale.assets[0].id, 'v2');
});

test('A12 A13 · 版本变化与跨项目回调、引用重排、超限与缺图拦截', () => {
  const { board, project, clip, job } = demo();
  const next = arrange(board, 'delete', 1);
  next.unassigned = [];
  const submit = () => prepareStoryVideo(clip, next, project.assets, 'grid');
  const { input, refs } = submit();
  assert.deepEqual(
    refs.map((a) => a.id),
    ['grid', 'person', 'voice']
  );
  assert.match(input.prompt, /Mixed 3/);
  assert.doesNotMatch(input.prompt, /动作2|老班长说：台词/);
  next.video.duration = 46;
  assert.throws(submit, /拆段/);
  next.video.duration = 23;
  next.cells[0].selected = '';
  assert.throws(submit, /第 1 格/);
  assert.equal(mergeGenerated(project, [job]).clips[0].sourceId, 'old');
  assert.equal(mergeGenerated({ ...project, boardId: 'elsewhere' }, [job]).assets.length, project.assets.length);
  board.revision++;
  assert.equal(mergeGenerated(project, [job]).clips[1].start, 14.5);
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
