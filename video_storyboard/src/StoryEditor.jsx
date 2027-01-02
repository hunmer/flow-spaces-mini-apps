import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './ui.jsx';
import { aspects, number, qualities, round, uid, videoModels } from './model.js';
import { imageModels, imageRatios, imageSizes } from './images.js';
import { download, openMedia, prepareImage, prepareVideo, upload } from './media.js';
import { source } from './sample.js';
import { queueLabels } from './queueView.js';
import { boardSlots } from './shotBoard.js';
import {
  applyStoryJob,
  arrange,
  distinct,
  initialStory,
  pending,
  planImages,
  prepareStoryVideo,
  refreshCandidates,
  rowCounts,
  sameSource,
  sourceOf,
  switchMovie,
  timed,
  withStory,
} from './story.js';
import { repairInput, storyFile } from './storyCanvas.js';
import { Choice, GridReview, References, RegionEditor, useFile } from './StoryTools.jsx';

const modes = ['text_to_image', 'image_to_image'];
const titles = {
  edit: '编辑故事板',
  images: '生图预检',
  repair: '放大圈选',
  grid: '整板预览',
  video: '视频提交预览',
  split: '检查切分',
  jobs: '任务与成片',
  compare: '版本对比',
};
const toggle = (ids, id) => (ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id]);

export default function StoryEditor({
  project,
  clip,
  index,
  records,
  saveStatus,
  commit,
  flush,
  verify,
  enqueue,
  control,
  refreshQueue,
  close,
  repairErrors,
  retryRepair,
}) {
  const { assets, boardId } = project;
  const slots = useMemo(() => boardSlots(clip, assets), [clip, assets]);
  const [seed] = useState(() => clip.storyboard || initialStory(clip, project));
  const story = clip.storyboard || seed;
  const { cells, video, unassigned } = story;
  const [active, setActive] = useState(cells[0]?.id),
    [selected, select] = useState([]);
  const i = Math.max(
      0,
      cells.findIndex((c) => c.id === active)
    ),
    cell = cells[i];
  const [view, page] = useState('edit'),
    [collapsed, collapse] = useState(false);
  const [notice, tell] = useState(''),
    [busy, wait] = useState(false),
    guard = useRef(false);
  const [compare, look] = useState(''),
    [regions, setRegions] = useState([]),
    [split, setSplit] = useState();
  const [batch, plan] = useState('missing'),
    [models, setModels] = useState({}),
    [mode, setMode] = useState('image_to_image');
  const [preview, show] = useState(),
    url = useFile(preview?.file);
  const [receipt, setReceipt] = useState('');
  const [repairPreview, previewRepair] = useState();
  const repairUrl = useFile(repairPreview?.file);
  const [zoom, setZoom] = useState(1);
  const undo = useRef([]),
    redo = useRef([]),
    drag = useRef(),
    typing = useRef();
  const jobs = records.filter((j) => j.story?.clipId === clip.id);
  const jobFor = (c) => jobs.findLast((j) => j.story.targets?.includes(c.id) && j.kind === 'image');
  const byId = new Map(assets.map((a) => [a.id, a]));
  const images = assets.filter((a) => a.type === 'image');
  const current = byId.get(cell?.selected);
  const candidate = byId.get(compare);
  const activeJobs = jobs.filter(pending);
  const missing = cells.filter(
    (c) =>
      !c.locked &&
      !c.selected &&
      !c.candidates.some((id) => byId.has(id)) &&
      !activeJobs.some((j) => j.story.targets.includes(c.id))
  );
  const previousVideo = jobs.findLast((j) => j.kind === 'video');
  const reviewCount = cells.filter((c) => c.review).length;
  const mismatch = cells.find((c) => c.sources.some((link) => !slots.some((s) => sameSource(s, link))));
  const ordered = timed(cells, video.duration);
  const rows = rowCounts(cells.length);
  const imageMode = batch === 'repair' || batch === 'grid' ? 'image_to_image' : mode;
  const available = models[imageMode] || [];
  const model = story.image?.model ?? available[0] ?? '';
  const sizes = imageSizes(model),
    ratios = imageRatios(imageMode, model);
  const options = { model, resolution: story.image?.resolution ?? sizes[0], ratio: story.image?.ratio || story.ratio };
  const needsQuery =
    previousVideo?.status === 'failed' &&
    !previousVideo.pendingSave &&
    previousVideo.videoTask?.status !== 'failed' &&
    previousVideo.videoTask?.status !== 'not_submitted';
  const videoBusy = needsQuery || records.some((j) => j.clip === clip.id && j.kind === 'video' && pending(j));
  const versionKey = JSON.stringify(cells.map((c) => [c.id, c.selected, byId.get(c.selected)?.imageVersion])) + story.ratio;
  useEffect(() => {
    for (const m of modes)
      imageModels(m).then(
        (list) => setModels((prev) => ({ ...prev, [m]: list })),
        (e) => tell(e.message)
      );
  }, []);
  useEffect(() => {
    setRegions([]);
  }, [cell?.id, current?.id, current?.imageVersion]);
  useEffect(() => {
    if (view !== 'jobs' || saveStatus === 'saving') return;
    let live = true;
    setReceipt('');
    verify(boardId)
      .then((p) => {
        if (!live) return;
        const saved = p.clips.find((c) => c.id === clip.id);
        const version = saved?.storyboard?.versions.find((v) => v.id === saved.sourceId);
        if (!version?.gridId) return;
        const present = (id) => p.assets.some((a) => a.id === id);
        const grid = p.assets.find((a) => a.id === version.gridId);
        const bound =
          grid?.storyGrid?.rects.filter(
            (r) =>
              present(r.assetId) &&
              r.sources?.every((link) =>
                saved.shotImages?.some((row) => row.time >= link.time && row.time < link.end && row.outputIds.includes(r.assetId))
              )
          ).length || 0;
        const ok =
          grid &&
          saved.videoPrompt.assetIds.filter((id) => id === grid.id).length === 1 &&
          present(saved.sourceId) &&
          saved.sourceId === clip.sourceId &&
          saved.duration === version.duration;
        if (saved.sourceId !== clip.sourceId) {
          setReceipt('回读的成片与当前绑定不一致，请重试保存');
          return;
        }
        setReceipt(
          (ok ? '整板已关联' : '绑定未完成') +
            ' · 已绑定 ' +
            bound +
            ' 格 · 成片 ' +
            saved.duration +
            ' 秒 · 未解决 ' +
            ((grid?.storyGrid?.rects.length || 0) - bound + Number(!ok)) +
            ' 项'
        );
      })
      .catch((e) => {
        if (live) setReceipt('回读失败 · ' + e.message);
      });
    return () => {
      live = false;
    };
  }, [view, saveStatus, clip.sourceId]);
  async function run(action) {
    if (guard.current) return;
    guard.current = true;
    wait(true);
    tell('');
    try {
      await action();
    } catch (e) {
      tell(e.message);
    } finally {
      guard.current = false;
      wait(false);
    }
  }
  function go(next) {
    tell('');
    page(next);
    if (next === 'edit') show(null);
  }
  function choose(id) {
    setActive(id);
    collapse(false);
    look('');
  }
  function save(next, group, history = true) {
    if (next === story) return;
    tell('');
    if (history) {
      if (!group || typing.current?.key !== group || Date.now() - typing.current.time > 700)
        undo.current = [...undo.current.slice(-49), story];
      typing.current = { key: group, time: Date.now() };
      redo.current = [];
    }
    const changed =
      story.ratio !== next.ratio ||
      cells.length !== next.cells.length ||
      next.cells.some((c, i) => c.id !== cells[i].id || c.selected !== cells[i].selected || c.sources !== cells[i].sources);
    const draft = { ...next, revision: story.revision + 1, token: uid(), grid: changed ? undefined : story.grid };
    const clips = project.clips.map((c) => (c === clip ? withStory(c, draft, assets) : c));
    commit({ ...project, clips }, !group);
  }
  function back(from, to) {
    if (!from.current.length) return;
    const previous = from.current.pop();
    to.current.push(story);
    typing.current = null;
    const restored = refreshCandidates(previous, slots);
    restored.cells = restored.cells.map((c) => {
      const live = cells.find((v) => v.id === c.id);
      return live ? { ...c, candidates: distinct([...c.candidates, ...live.candidates]), history: live.history || c.history } : c;
    });
    save({ ...restored, versions: story.versions, processed: story.processed }, null, false);
  }
  function patch(change, key) {
    save({ ...story, ...change }, key);
  }
  function edit(change, key) {
    patch({ cells: cells.map((c) => (c === cell ? { ...c, ...change } : c)) }, key && cell.id + key);
  }
  function videoChange(change, key) {
    patch({ video: { ...video, ...change } }, key);
  }
  function change(action, to, from = i) {
    const next = arrange(story, action, from, to);
    if (next === story) return tell('请先解锁固定的首尾帧，或调整插入位置');
    if (action === 'delete') select(selected.filter((id) => id !== cell.id));
    if (action === 'insert') {
      if (!cell) next.cells[to].refs = video.refs.filter((id) => byId.get(id)?.type === 'image');
      choose(next.cells[to].id);
    }
    if (action === 'merge') choose(next.cells[from - 1].id);
    save(next);
  }
  function adopt(id) {
    if (cell.locked) return;
    edit({ selected: id, review: '', candidates: distinct([...cell.candidates, id]) });
    look('');
    go('edit');
  }
  function compareWith(id) {
    look(id);
    setZoom(1);
    go('compare');
  }
  function focus(id) {
    choose(id);
    go('edit');
  }
  const targets = batch === 'repair' ? [cell?.id] : batch === 'selected' ? (selected.length ? selected : [cell?.id]) : null;
  const plans = planImages(story, jobs, targets, assets, imageMode, available, options, batch === 'repair');
  const work = plans.filter((p) => !p.skip && !p.error);
  const gridRefs = distinct(plans.flatMap((p) => p.refs));
  const gridPrompt = [
    '按第一张参考的行列、格线和构图补齐编号处，保留已有画面。所有格子必须独立、完整，不得残留数字、文字或水印。',
    story.style,
    ...cells.map((c, k) => k + 1 + ' · ' + c.description),
  ].join('\n');
  const invalidImage = !available.includes(model)
    ? '请选择可用模型'
    : !sizes.includes(options.resolution) || !ratios.includes(options.ratio)
      ? '请选择可用的比例和清晰度'
      : batch === 'grid' &&
          (gridRefs.length > 3 ||
            gridRefs.some((id) => !images.some((a) => a.id === id)) ||
            plans.some((p) => !p.skip && p.error && p.error !== '请选择参考图'))
        ? '整板最多另加 3 张参考，请检查目标格描述及参考'
        : '';
  const gridWork = plans.filter((p) => !p.skip);
  const count = batch === 'grid' ? Number(gridWork.length > 0) : work.length;
  async function previewBoard(kind) {
    const targets =
      kind === 'fill'
        ? planImages(story, jobs, null, assets, 'image_to_image', available, options, false)
            .filter((p) => !p.skip)
            .map((p) => p.cell.id)
        : [];
    show(null);
    const result = await storyFile(story, assets, targets);
    show({ ...result, versionKey, targets });
  }
  function openImages(kind) {
    plan(kind);
    go('images');
    if (kind === 'grid') run(() => previewBoard('fill'));
  }
  useEffect(() => {
    if (view !== 'images' || batch !== 'repair' || !current) return;
    let live = true;
    previewRepair(null);
    repairInput(current, regions, options.ratio).then(
      (area) => {
        if (live) previewRepair(area);
      },
      (e) => {
        if (live) tell(e.message);
      }
    );
    return () => {
      live = false;
    };
  }, [view, batch, current?.id, current?.imageVersion, regions, options.ratio]);
  async function submitImages() {
    if (!count || invalidImage) return;
    const grid = batch === 'grid',
      repair = batch === 'repair';
    const snapshot = clip.storyboard
      ? project
      : { ...project, clips: project.clips.map((c) => (c === clip ? withStory(c, story, assets) : c)) };
    if (!clip.storyboard) commit(snapshot, true);
    const tasks = grid ? [{ refs: gridRefs, prompt: gridPrompt }] : work;
    const failures = [];
    for (const task of tasks) {
      try {
        const ids = grid ? gridWork.map((p) => p.cell.id) : [task.cell.id];
        let input,
          prompt = task.prompt;
        const data = {
          type: grid ? 'grid' : repair ? 'repair' : 'cell',
          clipId: clip.id,
          revision: story.revision,
          token: story.token,
          targets: ids,
          options,
          ratio: story.ratio,
          source: task.cell?.sources,
        };
        if (grid) {
          if (preview?.versionKey !== versionKey || JSON.stringify(ids) !== JSON.stringify(preview.targets))
            throw Error('目标已变，请重新预览');
          data.cells = cells;
          data.layout = preview.layout;
          input = await upload(preview.file);
        } else if (repair) {
          const area = repairPreview;
          Object.assign(data, {
            base: current.id,
            imageVersion: current.imageVersion,
            regions,
            crop: area.crop,
            originalSize: area.originalSize,
          });
          input = await upload(area.file);
          prompt = area.prompt;
        }
        const refs = input ? [input.id, ...task.refs] : task.refs;
        const form = { ...options, mode: imageMode, prompt, assetIds: refs };
        const job = {
          id: uid(),
          boardId,
          story: { ...data, prompt, refs: task.refs },
          kind: 'image',
          mode: imageMode,
          refs,
          name: grid ? '整板补图' : (repair ? '局部返修' : '分镜图') + ' · ' + number(task.i),
          status: 'preparing',
        };
        const prepared = await prepareImage(form, input ? [input, ...assets] : assets);
        await enqueue(job, prepared, snapshot);
      } catch (e) {
        failures.push((grid ? '整板' : number(task.i)) + ' · ' + e.message);
      }
    }
    go('jobs');
    show(null);
    tell(failures.join(' / '));
  }
  let request, problem;
  try {
    if (mismatch) throw Object.assign(Error('源镜头已变化，请重新绑定或改为独立分镜'), { cell: mismatch.id });
    request = prepareStoryVideo(clip, story, assets, 'story-preview');
  } catch (e) {
    problem = e;
  }
  async function submitVideo() {
    if (problem || videoBusy || preview?.versionKey !== versionKey) throw Error('请刷新整板预览并检查当前任务');
    const previous = byId.get(story.grid?.id);
    const grid =
      previous && story.grid.versionKey === versionKey
        ? previous
        : {
            ...(await upload(preview.file)),
            storyGrid: {
              ...preview.layout,
              clipId: clip.id,
              rects: preview.layout.rects.map((r, k) => ({ ...r, sources: cells[k].sources })),
            },
          };
    const items = grid === previous ? assets : [grid, ...assets];
    const { draft, input } = prepareStoryVideo(clip, story, items, grid.id);
    if (input.prompt !== request.input.prompt) throw Error('引用变化，请重新核对提示');
    const board = { ...story, grid: { id: grid.id, versionKey } };
    const snapshot = {
      ...project,
      assets: items,
      clips: project.clips.map((c) => (c === clip ? withStory(c, board, items) : c)),
    };
    const refs = draft.videoPrompt.assetIds;
    for (const id of refs.slice(1)) {
      const a = byId.get(id);
      if (a.type === 'audio') {
        const response = await fetch(source(a.url));
        if (!response.ok || !(await response.blob()).size) throw Error('音色不可读 · ' + a.name);
      } else await openMedia(a);
    }
    const prepared = await prepareVideo(draft, items);
    const job = {
      id: uid(),
      boardId,
      clip: clip.id,
      sourceId: clip.sourceId,
      name: '故事板视频 · ' + number(index),
      kind: 'video',
      refs,
      status: 'preparing',
      videoPrompt: draft.videoPrompt,
      story: {
        type: 'video',
        targets: [],
        clipId: clip.id,
        revision: story.revision,
        gridId: grid.id,
        script: clip.videoPrompt.prompt,
        beforeDuration: clip.duration,
        token: story.token,
        cells: ordered.map((c) => ({ ...c, imageVersion: byId.get(c.selected)?.imageVersion })),
        duration: video.duration,
        video,
        prompt: prepared.prompt,
        refs,
      },
    };
    commit(snapshot, true);
    await enqueue(job, prepared, snapshot);
    go('jobs');
    show(null);
  }
  const refs = <References assets={images} ids={cell?.refs || []} change={(refs) => edit({ refs })} />;
  const visible = cells.filter((c) => byId.has(c.selected)).length;
  const lines = ordered.filter((c) => c.dialogue.trim());
  const suggestion = Math.ceil(lines.reduce((s, c) => s + c.dialogue.replace(/^.*?[：:]/gm, '').length / 4.8 + 0.35, 1.5));
  const stale = preview?.versionKey !== versionKey;
  const gridView = preview && url && !stale && (
    <div className="sb-sheet">
      <img src={url} alt="整板预览" />
      {preview.layout.rects.map(({ id, rect: [x, y, w, h] }) => (
        <button
          key={id}
          aria-label={'查看第 ' + (cells.findIndex((c) => c.id === id) + 1) + ' 格'}
          style={{
            left: (x / preview.layout.width) * 100 + '%',
            top: (y / preview.layout.height) * 100 + '%',
            width: (w / preview.layout.width) * 100 + '%',
            height: (h / preview.layout.height) * 100 + '%',
          }}
          onClick={() => {
            choose(id);
            go(byId.has(cells.find((c) => c.id === id)?.selected) ? 'repair' : 'edit');
          }}
        />
      ))}
    </div>
  );
  return (
    <Modal
      className="sb-editor"
      title={
        <>
          片段 {number(index)} · {clip.mark?.note || clip.videoPrompt.title || project.title}
          <small>
            {titles[view]}　{saveStatus === 'saving' ? '保存中…' : saveStatus === 'failed' ? '保存失败' : '已保存'} · v
            {story.revision}
          </small>
          <button onClick={() => go('jobs')}>
            任务 {activeJobs.length} / {jobs.length}
          </button>
          {view !== 'edit' && <button onClick={() => go('edit')}>返回编辑</button>}
        </>
      }
      close={() =>
        run(async () => {
          await flush();
          close();
        })
      }
    >
      {(notice || busy || saveStatus === 'failed') && (
        <div className="sb-alert" role="alert">
          {notice || (busy ? '处理中，请稍候…' : '写入失败，请检查网络或外部改稿冲突。')}
          {saveStatus === 'failed' && <button onClick={() => run(flush)}>仅重试保存与绑定</button>}
        </div>
      )}
      {view === 'edit' && (
        <>
          <div className="bar sb-actions">
            <button onClick={() => change('insert', i + (cell ? 1 : 0))}>＋ 插入分镜</button>
            <button disabled={!undo.current.length} onClick={() => back(undo, redo)}>
              撤销
            </button>
            <button disabled={!redo.current.length} onClick={() => back(redo, undo)}>
              重做
            </button>
            <button onClick={() => openImages('missing')}>
              生成缺图{' '}
              {
                plans.filter(
                  (p) => !p.cell.locked && !p.cell.selected && !p.cell.candidates.length && !pending(jobFor(p.cell) || {})
                ).length
              }
            </button>
            <button disabled={!cell} onClick={() => openImages('selected')}>
              生成选中格 {selected.length || ''}
            </button>
            <button disabled={!cell} onClick={() => openImages('grid')}>
              整板补图
            </button>
            {reviewCount > 0 && (
              <button
                onClick={() =>
                  patch({
                    cells: cells.map((c) =>
                      c.review && !c.locked && !c.selected ? { ...c, selected: c.review, review: '' } : c
                    ),
                  })
                }
              >
                采用缺图结果
              </button>
            )}
            <button
              disabled={!cell}
              onClick={() =>
                run(async () => {
                  await previewBoard('grid');
                  go('grid');
                })
              }
            >
              整板预览
            </button>
            <span className="spacer" />
            <button
              disabled={!cell}
              className="primary"
              onClick={() => {
                go('video');
                if (visible === cells.length) run(() => previewBoard('video'));
              }}
            >
              用故事板生成视频
            </button>
          </div>
          <div className={'sb-columns' + (collapsed ? ' sb-full' : '')}>
            <div className="sb-scroll">
              <div className="bar">
                <strong>
                  {cells.length} 格 · 已选 {visible} · 待审 {reviewCount}
                </strong>
                <small>
                  {slots.length} 个剧本镜头　{video.aspect} / {video.quality}P / {video.duration} 秒
                </small>
                <button onClick={() => collapse(!collapsed)}>{collapsed ? '显示' : '收起'}属性</button>
              </div>
              {!cell && <p>空故事板，请先插入分镜再生成视频。</p>}
              {mismatch && (
                <button className="sb-alert" onClick={() => choose(mismatch.id)}>
                  源镜头已变化 · 定位并重新匹配
                </button>
              )}
              {unassigned.map((line, k) => (
                <div key={k} className="sb-alert">
                  待分配台词 · {line}
                  <button
                    disabled={!cell}
                    onClick={() =>
                      patch({
                        unassigned: unassigned.filter((_, n) => n !== k),
                        cells: cells.map((c) =>
                          c === cell ? { ...c, dialogue: [c.dialogue, line].filter(Boolean).join('\n') } : c
                        ),
                      })
                    }
                  >
                    移到当前格
                  </button>
                  <button onClick={() => patch({ unassigned: unassigned.filter((_, n) => n !== k) })}>本次排除</button>
                </div>
              ))}
              {rows.map((n, r) => (
                <div className="sb-row" key={r}>
                  {Array.from({ length: n }, (_, col) => {
                    const k = rows.slice(0, r).reduce((a, b) => a + b, 0) + col,
                      c = ordered[k],
                      img = byId.get(c.selected),
                      job = jobFor(c);
                    return (
                      <div
                        key={c.id}
                        className={'sb-card' + (c.id === cell.id ? ' sb-current' : '')}
                        draggable
                        onDragStart={(e) => {
                          drag.current = k;
                          e.dataTransfer.setData('text/plain', c.id);
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (drag.current != null) change('move', k, drag.current);
                          drag.current = null;
                        }}
                        onDragEnd={() => {
                          drag.current = null;
                        }}
                        onClick={() => choose(c.id)}
                      >
                        <div className="bar">
                          <input
                            type="checkbox"
                            aria-label={'多选 ' + number(k)}
                            checked={selected.includes(c.id)}
                            onChange={() => select(toggle(selected, c.id))}
                          />
                          <b>
                            {number(k)} {c.locked ? '🔒' : ''}
                          </b>
                          <span className="sb-name">{c.sources.map((s) => s.label).join(' / ') || '独立'}</span>
                          <small>{c.candidates.length} 候选</small>
                        </div>
                        <button
                          className="sb-image"
                          aria-label={'分镜 ' + number(k)}
                          style={{ aspectRatio: story.ratio.replace(':', '/') }}
                          onDoubleClick={() => img && go('repair')}
                        >
                          {img ? <img src={source(img.url)} draggable={false} /> : number(k)}
                        </button>
                        <div className="sb-summary">{c.description || '待填写描述'}</div>
                        <div className="bar">
                          <small>
                            {c.start}–{c.end} 秒
                          </small>
                          <b>
                            {job && pending(job)
                              ? queueLabels[job.status]
                              : job?.status === 'failed'
                                ? '失败'
                                : c.review
                                  ? '待审'
                                  : img
                                    ? '已采用'
                                    : c.candidates.length
                                      ? '待选'
                                      : '缺图'}
                          </b>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            {!collapsed && (
              <aside className="sb-stack">
                {cell && (
                  <>
                    <div className="bar">
                      <strong>当前格 {number(i)}</strong>
                      <button aria-pressed={cell.locked} onClick={() => edit({ locked: !cell.locked })}>
                        {cell.locked ? '解锁' : '锁定'}
                      </button>
                      <button disabled={!current} onClick={() => go('repair')}>
                        放大圈选
                      </button>
                    </div>
                    <div className="bar">
                      <button disabled={!i} onClick={() => change('move', i - 1)}>
                        前移
                      </button>
                      <button disabled={i === cells.length - 1} onClick={() => change('move', i + 1)}>
                        后移
                      </button>
                      <button onClick={() => change('insert', i)}>前插</button>
                      <button onClick={() => change('insert', cells.length)}>追加</button>
                      <button disabled={cell.locked || !i || cells[i - 1].locked} onClick={() => change('merge')}>
                        并入前格
                      </button>
                      <button disabled={cell.locked} onClick={() => change('delete')}>
                        删除
                      </button>
                    </div>
                    <label>
                      来源
                      <select
                        aria-label="来源"
                        value={
                          cell.sources.length > 1
                            ? 'merged'
                            : slots.findIndex((s) => cell.sources.some((link) => sameSource(s, link)))
                        }
                        onChange={(e) => {
                          const slot = slots[+e.target.value];
                          edit({
                            sources: slot ? [sourceOf(slot)] : [],
                            candidates: distinct([...cell.candidates, ...(slot?.items.map((v) => v.asset.id) || [])]),
                          });
                        }}
                      >
                        <option value="-1">独立分镜</option>
                        {cell.sources.length > 1 && (
                          <option value="merged" disabled>
                            {cell.sources.map((s) => s.label + ' · ' + s.time + 's').join(' / ')}
                          </option>
                        )}
                        {slots.map((s, k) => (
                          <option key={k} value={k}>
                            {s.label} · {s.start}–{s.end} 秒
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      时长权重
                      <input
                        type="number"
                        value={cell.seconds}
                        min="0"
                        step=".1"
                        onChange={(e) => edit({ seconds: +e.target.value }, 'seconds')}
                      />
                      秒
                      <button
                        onClick={() =>
                          patch({ cells: ordered.map(({ start, end, ...c }) => ({ ...c, seconds: round(end - start) })) })
                        }
                      >
                        按总时长重排
                      </button>
                    </label>
                    <b>画面描述</b>
                    <textarea
                      rows="4"
                      aria-label="画面描述"
                      value={cell.description}
                      onChange={(e) => edit({ description: e.target.value }, 'description')}
                    />
                    <b>说话人、完整台词与画外音</b>
                    <textarea
                      rows="2"
                      aria-label="台词"
                      value={cell.dialogue}
                      placeholder="留空表示沉默"
                      onChange={(e) => edit({ dialogue: e.target.value }, 'dialogue')}
                    />
                    <div className="bar">
                      <b>候选版本 · {cell.candidates.length}</b>
                      <button
                        onClick={() => {
                          const next = refreshCandidates(story, slots);
                          if (next.cells.some((c, k) => c.candidates.length !== cells[k].candidates.length)) patch(next);
                          refreshQueue();
                        }}
                      >
                        刷新候选
                      </button>
                      <button disabled={!cell.selected || cell.locked} onClick={() => adopt('')}>
                        撤下
                      </button>
                    </div>
                    <div className="sb-thumbs">
                      {cell.candidates.map(
                        (id, k) =>
                          byId.has(id) && (
                            <button
                              key={id}
                              aria-label={'候选 ' + (k + 1)}
                              aria-pressed={id === cell.selected}
                              onClick={() => compareWith(id)}
                            >
                              <img src={source(byId.get(id).url)} />
                              {id === cell.selected ? '已采用' : id === cell.review ? '待审' : 'v' + (k + 1)}
                            </button>
                          )
                      )}
                    </div>
                    <select aria-label="素材库选图" disabled={cell.locked} value="" onChange={(e) => compareWith(e.target.value)}>
                      <option value="" disabled>
                        从项目素材库选图…
                      </option>
                      {images.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                    <b>人物与场景参考</b>
                    {refs}
                  </>
                )}
                <Choice label="单格画幅" values={aspects} value={story.ratio} change={(ratio) => patch({ ratio })} />
                <textarea
                  rows="2"
                  placeholder="全局生图风格"
                  value={story.style}
                  onChange={(e) => patch({ style: e.target.value }, 'style')}
                />
              </aside>
            )}
          </div>
        </>
      )}
      {view === 'repair' && current && (
        <RegionEditor
          key={current.id}
          asset={current}
          locked={cell.locked}
          {...{ regions, setRegions }}
          proceed={() => openImages('repair')}
        >
          {refs}
        </RegionEditor>
      )}
      {view === 'compare' && candidate && (
        <>
          <div className="bar">
            左 · 当前采用　/　右 · {candidate.name}
            <input
              aria-label="对比缩放"
              type="range"
              min="1"
              max="5"
              step=".25"
              value={zoom}
              onChange={(e) => setZoom(+e.target.value)}
            />
            <button
              onClick={() => {
                if (cell.review === compare) edit({ review: '' });
                go('edit');
              }}
            >
              放弃
            </button>
            <button disabled={cell.locked} className="primary" onClick={() => adopt(compare)}>
              采用此版
            </button>
            <button
              disabled={cell.locked}
              onClick={() => {
                adopt(compare);
                go('repair');
              }}
            >
              采用并继续圈选
            </button>
          </div>
          <div className="sb-row sb-scroll">
            {[current, candidate].map((a, k) => (
              <div key={k} style={{ overflow: 'auto' }}>
                {a && <img width={zoom * 100 + '%'} src={source(a.url)} />}
              </div>
            ))}
          </div>
          {cell.history
            ?.find((h) => h.results.includes(compare))
            ?.regions?.map((r, k) => (
              <div key={k}>
                区域 {k + 1} · {r.instruction}
              </div>
            ))}
        </>
      )}
      {view === 'images' && (
        <div className="sb-columns">
          <div className="sb-scroll sb-stack">
            <strong>
              {batch === 'grid' ? '整板补图' : batch === 'repair' ? '局部返修' : '逐格生成'} · 预计 {count} 个任务 · 费用暂不可估
            </strong>
            {batch === 'grid' && (
              <>
                {gridView}
                <p>参考 1 · 布局底图　{gridRefs.map((id, k) => k + 2 + ' · ' + byId.get(id)?.name).join('　')}</p>
                <pre>{gridPrompt}</pre>
              </>
            )}
            {batch === 'repair' && (
              <>
                {repairUrl && <img src={repairUrl} style={{ maxWidth: '100%', maxHeight: '40vh', objectFit: 'contain' }} />}
                <pre>{repairPreview?.prompt}</pre>
                <small>参考 1 · 选区上下文，后续为人物与场景参考</small>
                {regions.map((r, k) => (
                  <p key={k}>
                    区域 {k + 1} · {r.instruction}
                  </p>
                ))}
              </>
            )}
            {plans.map((p) => (
              <div className="sb-task" key={p.cell.id}>
                <div className="bar">
                  <b>第 {number(p.i)} 格</b>
                  {p.skip ? (
                    '跳过 · ' + p.skip
                  ) : p.error && !(batch === 'grid' && p.error === '请选择参考图') ? (
                    <button className="sb-alert" onClick={() => focus(p.cell.id)}>
                      {p.error} · 定位
                    </button>
                  ) : (
                    '待提交'
                  )}
                </div>
                {!p.skip && batch !== 'grid' && (
                  <>
                    <small>
                      {p.refs.map((id, k) => k + (batch === 'repair' ? 2 : 1) + ' · ' + byId.get(id)?.name).join('　') ||
                        '无附加参考'}
                    </small>
                    {batch !== 'repair' && <pre>{p.prompt}</pre>}
                  </>
                )}
              </div>
            ))}
          </div>
          <aside className="sb-stack">
            {batch !== 'repair' && batch !== 'grid' && (
              <div className="bar">
                {modes.map((v, k) => (
                  <button key={v} aria-pressed={mode === v} onClick={() => setMode(v)}>
                    {k ? '图生图' : '文生图'}
                  </button>
                ))}
              </div>
            )}
            <Choice
              label="图片模型"
              values={available}
              value={model}
              change={(model) => patch({ image: { ...options, model } })}
            />
            <Choice
              label="生成画幅"
              values={ratios}
              value={options.ratio}
              change={(ratio) => patch({ image: { ...options, ratio } })}
            />
            <Choice
              label="清晰度"
              values={sizes}
              value={options.resolution}
              change={(resolution) => patch({ image: { ...options, resolution } })}
            />
            <small>工作流单次请求，返回的全部图片保留为候选。图生图限 1–4 张参考。</small>
            {invalidImage && <div className="sb-alert">{invalidImage}</div>}
            <button
              className="primary"
              disabled={
                busy ||
                !count ||
                !available.includes(model) ||
                !!invalidImage ||
                (batch === 'grid' && stale) ||
                (batch === 'repair' && !repairPreview)
              }
              onClick={() => run(submitImages)}
            >
              确认提交 {count} 个任务
            </button>
          </aside>
        </div>
      )}
      {(view === 'grid' || view === 'video') && (
        <div className="sb-columns">
          <div className="sb-scroll sb-stack">
            {gridView}
            {preview && !stale && (
              <div className="bar">
                <small>
                  整板 {preview.layout.width} × {preview.layout.height} · 每行 {rows.join(' / ')} 格
                </small>
                <button onClick={() => download(preview.file, preview.file.name)}>导出整板 PNG</button>
              </div>
            )}
            {problem && (
              <button className="sb-alert" onClick={() => focus(problem.cell || cell?.id)}>
                {problem.message} · 返回定位
              </button>
            )}
            {request && view === 'video' && (
              <>
                <b>实际引用顺序 · 整板作为首图</b>
                <span>{request.refs.map((a, k) => k + 1 + ' · ' + (a.speakerName || '') + a.name).join('　')}</span>
                <b>最终提示词</b>
                <pre>{request.input.prompt}</pre>
              </>
            )}
            {ordered.map((c, k) => (
              <div key={c.id} className="sb-task">
                <b>
                  第 {k + 1} 格 · {c.start}–{c.end} 秒
                </b>
                <p>{c.dialogue || '人物沉默'}</p>
              </div>
            ))}
          </div>
          {view === 'grid' ? (
            <aside className="sb-stack">
              <strong>整板预览 · {cells.length} 格</strong>
              <small>点击画面进入单格圈选</small>
              <button className="primary" onClick={() => go('video')}>
                用故事板生成视频
              </button>
            </aside>
          ) : (
            <aside className="sb-stack">
              <Choice label="视频模型" values={videoModels} value={video.model} change={(model) => videoChange({ model })} />
              <Choice label="视频画幅" values={aspects} value={video.aspect} change={(aspect) => videoChange({ aspect })} />
              <Choice label="分辨率 P" values={qualities} value={video.quality} change={(quality) => videoChange({ quality })} />
              <label>
                目标秒数
                <input
                  aria-label="目标秒数"
                  type="number"
                  value={video.duration}
                  onChange={(e) => videoChange({ duration: +e.target.value }, 'duration')}
                />
                <input
                  type="checkbox"
                  checked={video.enableSound === 'on'}
                  onChange={(e) => videoChange({ enableSound: e.target.checked ? 'on' : 'off' })}
                />
                有声
              </label>
              <small>
                按每秒约 4.8 字、句间停顿和收尾建议 {suggestion} 秒。当前 {clip.duration} 秒，应用后后续片段移动{' '}
                {round(video.duration - clip.duration)} 秒。
              </small>
              <b>人物、场景与音色 · 关闭声音时跳过音色</b>
              <References
                assets={assets.filter((a) => !a.storyGrid && !a.shotGrid)}
                ids={video.refs}
                audio
                change={(refs) => videoChange({ refs })}
              />
              <textarea
                rows="2"
                aria-label="导演要求"
                value={video.direction}
                placeholder="说话人、沉默角色和导演要求"
                onChange={(e) => videoChange({ direction: e.target.value }, 'direction')}
              />
              <div className="bar">
                <b>编辑提示词</b>
                <button onClick={() => videoChange({ custom: undefined, reviewed: undefined })}>重置自动提示</button>
              </div>
              <textarea
                rows="5"
                aria-label="编辑提示词"
                value={video.custom ?? request?.auto ?? ''}
                onChange={(e) => videoChange({ custom: e.target.value, reviewed: request?.auto || video.reviewed }, 'prompt')}
              />
              {video.custom != null && problem && (
                <button
                  onClick={() =>
                    run(() => {
                      const auto = prepareStoryVideo(
                        clip,
                        { ...story, video: { ...video, custom: undefined } },
                        assets,
                        'story-preview'
                      ).auto;
                      videoChange({ reviewed: auto });
                    })
                  }
                >
                  已核对新格序与台词
                </button>
              )}
              <small>
                {needsQuery ? '请先在任务中回查上次视频' : videoBusy ? '片段已有视频任务' : '1 个视频任务 · 费用暂不可估'}
              </small>
              <button
                className="primary"
                disabled={busy || !!problem || stale || videoBusy || saveStatus === 'failed'}
                onClick={() => run(submitVideo)}
              >
                {previousVideo ? '确认重新生成视频' : '确认提交视频'}
              </button>
            </aside>
          )}
        </div>
      )}
      {view === 'split' && (
        <GridReview
          job={split}
          {...{ run, busy }}
          apply={(job) => {
            if (story.revision !== job.story.revision || story.token !== job.story.token)
              throw Error('版本已变化，请重新打开故事板');
            const next = [...job.images, ...assets];
            commit({ ...project, assets: next, clips: applyStoryJob(project.clips, next, job, job.images) }, true);
            go('edit');
          }}
        />
      )}
      {view === 'jobs' && (
        <div className="sb-columns">
          <div className="sb-scroll sb-stack">
            <div className="bar">
              <strong>任务记录 · {jobs.length}</strong>
              <button onClick={refreshQueue}>查询原任务</button>
            </div>
            {receipt && <b>{receipt}</b>}
            {jobs
              .slice()
              .reverse()
              .map((j) => {
                const done = story.processed.includes(j.id);
                const stale =
                  j.story.revision !== story.revision ||
                  (j.story.token && j.story.token !== story.token) ||
                  (j.story.script != null && j.story.script !== clip.videoPrompt.prompt);
                const video = j.story.type === 'video';
                const query = video && !j.pendingSave && !['failed', 'not_submitted'].includes(j.videoTask?.status);
                return (
                  <div key={j.id} className="sb-task sb-stack">
                    <div className="bar">
                      <b>{j.name}</b>
                      <span>
                        {queueLabels[j.status]} {j.pendingSave ? ' · 仅需重试下载' : ''}
                      </span>
                    </div>
                    <small>任务 {j.videoTask?.taskId || j.executionId || j.id}</small>
                    {j.progress?.total > 0 && <progress value={j.progress.done} max={j.progress.total} />}
                    {j.error && <span className="sb-alert">{j.error}</span>}
                    {j.status === 'failed' && (
                      <button
                        onClick={() => run(() => (j.uncertain ? refreshQueue() : control(query ? 'query' : 'retry', [j.id])))}
                      >
                        {j.pendingSave ? '重试下载' : j.uncertain || query ? '回查原任务' : video ? '重新生成视频' : '重试此格'}
                      </button>
                    )}
                    {j.status === 'completed' && !done && stale && <small>版本已变化，结果仅保留在历史或候选中</small>}
                    {j.media && (
                      <span>
                        {j.media.width} × {j.media.height} · {j.media.duration} 秒 · {j.media.audio ? '有音轨' : '无音轨'}{' '}
                        {j.media.error}
                      </span>
                    )}
                    {j.media?.valid && j.media.confirm && !done && !stale && clip.sourceId === j.sourceId && (
                      <button
                        onClick={() => {
                          const confirmed = {
                            ...j,
                            media: { ...j.media, confirm: false },
                            story: { ...j.story, duration: round(j.media.duration) },
                          };
                          commit({ ...project, clips: applyStoryJob(project.clips, assets, confirmed, [j.video]) }, true);
                        }}
                      >
                        按实际时长应用 · 后续移动 {round(j.media.duration - clip.duration)} 秒
                      </button>
                    )}
                    {j.images && j.story.type === 'grid' && !done && (
                      <button
                        disabled={stale}
                        onClick={() => {
                          setSplit(j);
                          go('split');
                        }}
                      >
                        预览并校正切分
                      </button>
                    )}
                    {repairErrors[j.id] && <button onClick={() => retryRepair(j)}>{repairErrors[j.id]} · 重试合成</button>}
                    {j.images && j.story.type !== 'grid' && (
                      <div className="sb-thumbs">
                        {j.images.map((a) => {
                          const id = j.story.type === 'repair' ? 'repair-' + a.id : a.id;
                          const c = cells.find((c) => j.story.targets.includes(c.id) && c.candidates.includes(id));
                          return (
                            <button
                              key={id}
                              disabled={!c}
                              onClick={() => {
                                choose(c.id);
                                compareWith(id);
                              }}
                            >
                              <img src={source(byId.get(id)?.url || a.url)} />
                              {c ? '对比与采用' : '历史'}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
          <aside className="sb-stack">
            <strong>片段成片 · {clip.duration} 秒</strong>
            {byId.get(clip.sourceId)?.type === 'video' && (
              <Movie
                asset={byId.get(clip.sourceId)}
                lines={jobs.find((j) => j.video?.id === clip.sourceId)?.story.cells || lines}
                key={clip.sourceId}
              />
            )}
            {story.versions.map(
              (v, k) =>
                byId.has(v.id) && (
                  <button
                    key={v.id}
                    disabled={clip.sourceId === v.id}
                    onClick={() =>
                      commit({ ...project, clips: switchMovie(project.clips, clip.id, v.id, v.duration, v.gridId) }, true)
                    }
                  >
                    切换成片 v{k + 1} · {v.duration} 秒
                  </button>
                )
            )}
            <button
              onClick={() => {
                go('video');
                run(() => previewBoard('video'));
              }}
            >
              调整秒数并重新生成
            </button>
          </aside>
        </div>
      )}
    </Modal>
  );
}

function Movie({ asset, lines }) {
  const player = useRef();
  function play(start) {
    player.current.currentTime = start;
    player.current.play();
  }
  return (
    <>
      <video ref={player} src={source(asset.url)} controls playsInline width="100%" />
      <button onClick={() => play(Math.max(0, player.current.duration - 5))}>末段回放</button>
      <b>逐句核对 · 请人工听验</b>
      {lines.map((c) => (
        <label key={c.id}>
          <input type="checkbox" />
          <button onClick={() => play(c.start)}>{c.start}s</button>
          {c.dialogue || '沉默'}
        </label>
      ))}
    </>
  );
}
