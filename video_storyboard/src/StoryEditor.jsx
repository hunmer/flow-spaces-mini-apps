import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Modal } from './ui.jsx';
import { generationDuration, number, round, uid } from './model.js';
import Prompt from './Prompt.jsx';
import ImageDialog from './ImageDialog.jsx';
import { markedCells, shotObjects } from './shotObjects.js';
import { shotImageDraft } from './shotTimes.js';
import { download, upload } from './media.js';
import BoardCanvas from './BoardCanvas.jsx';
import { source } from './sample.js';
import { queueLabels } from './queueView.js';
import { boardSlots } from './shotBoard.js';
import {
  applyStoryJob,
  distinct,
  editStoryText,
  fixedStory,
  gridHistory,
  pending,
  planImages,
  rowCounts,
  storyText,
  switchMovie,
  timed,
  withStory,
} from './story.js';
import { fillBoardInput, markedBoardInput, repairInput, storyFile } from './storyCanvas.js';
import { GridReview, RegionControls, useFile } from './StoryTools.jsx';

const titles = {
  edit: '编辑故事板',
  repair: '放大圈选',
  grid: '整板预览',
  split: '检查切分',
  jobs: '任务与成片',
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
  openVideo,
  onSwitch,
  onMention,
  initialView = 'edit',
  initialCell,
  submitImage,
  defaultModel,
  control,
  refreshQueue,
  close,
  repairErrors,
  retryRepair,
}) {
  const { assets, boardId } = project;
  const prompt = clip.videoPrompt.prompt;
  const slots = useMemo(() => boardSlots(clip, assets), [prompt, clip.shotImages, assets]);
  const story = useMemo(() => fixedStory(clip, project, slots), [clip.storyboard, slots]);
  const { cells } = story;
  const [active, setActive] = useState(initialCell || cells[0]?.id),
    [selected, select] = useState([]);
  const i = Math.max(
      0,
      cells.findIndex((c) => c.id === active)
    ),
    cell = cells[i];
  const [view, page] = useState(initialView),
    [collapsed, collapse] = useState(false);
  const boardMode = view === 'grid' || view === 'repair';
  const [notice, tell] = useState(''),
    [busy, wait] = useState(false),
    guard = useRef(false);
  const exportBoard = useRef(null);
  const [reviewId, setReviewId] = useState();
  const [marks, setMarks] = useState([]),
    [split, setSplit] = useState();
  const [imageDraft, setImageDraft] = useState();
  const baseUrl = useFile(imageDraft?.input?.file);
  const [preview, show] = useState(),
    url = useFile(preview?.file);
  // 标注属于整板。只有提交单镜返修时才换算为该镜头原图的坐标。
  const imageRect = preview?.imageRects[i];
  const regions = imageRect
    ? marks.map(({ points, instruction }) => ({
        instruction,
        points: points.map(([x, y]) => [(x - imageRect[0]) / imageRect[2], (y - imageRect[1]) / imageRect[3]]),
      }))
    : [];
  const [receipt, setReceipt] = useState('');
  const undo = useRef([]),
    redo = useRef([]),
    typing = useRef();
  useEffect(() => {
    undo.current = [];
    redo.current = [];
    select([]);
  }, [clip.id, prompt]);
  const jobs = records.filter((j) => j.story?.clipId === clip.id);
  const jobFor = (c) => jobs.findLast((j) => j.story.targets?.includes(c.id) && j.kind === 'image');
  const byId = new Map(assets.map((a) => [a.id, a]));
  const history = gridHistory(jobs, byId);
  const current = byId.get(cell?.selected);
  const activeJobs = jobs.filter(pending);
  const reviewCount = cells.filter((c) => c.review).length;
  const duration = Number(generationDuration(clip));
  const rows = rowCounts(cells.length);
  const versionKey = JSON.stringify(cells.map((c) => [c.id, c.selected, byId.get(c.selected)?.imageVersion])) + story.ratio;
  const review = jobs.find((j) => j.id === reviewId);
  function outdated(j) {
    return (
      j.story.revision !== story.revision ||
      (j.story.token && j.story.token !== story.token) ||
      (j.story.versionKey && j.story.versionKey !== versionKey) ||
      (j.story.script != null && j.story.script !== clip.videoPrompt.prompt)
    );
  }
  useEffect(() => {
    if (view !== 'jobs' || !review?.images?.length || review.status !== 'completed' || outdated(review)) return;
    setSplit(review);
    go('split');
  }, [view, review, versionKey, story.token]);
  useEffect(() => {
    if (!boardMode || !cells.length) return;
    let live = true;
    storyFile(
      story,
      assets,
      cells.map((c) => c.id)
    ).then(
      (result) => {
        if (live) show({ ...result, versionKey });
      },
      (error) => {
        if (!live) return;
        go('edit');
        tell(error.message);
      }
    );
    return () => {
      live = false;
    };
  }, [boardMode, versionKey]);
  useEffect(() => {
    setMarks([]);
  }, [versionKey]);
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
  function go(next, pendingReview) {
    setReviewId(pendingReview);
    tell('');
    page(next);
    if (next !== 'grid' && next !== 'repair') {
      setMarks([]);
      show(null);
    }
  }
  function openHistory({ job, image }) {
    const original = job.story;
    const matches = original.cells.length === cells.length && original.cells.every((c, i) => c.id === cells[i].id);
    const targets = matches
      ? planImages(story, jobs, original.regenerate ? original.targets : null, assets)
          .filter((p) => !p.skip && original.targets.includes(p.cell.id))
          .map((p) => p.cell.id)
      : [];
    // 历史重拆是一次新的手动操作。保留原任务的防重和过期保护，只追加候选。
    const replay = !matches || story.processed.includes(job.id) || outdated(job);
    setSplit({
      ...job,
      id: replay ? uid() : job.id,
      images: [image],
      story: {
        ...original,
        targets,
        fillOnly: !original.regenerate,
        ...(replay && { originalJobId: job.id, regenerate: false, revision: story.revision, token: story.token, versionKey }),
      },
    });
    go('split');
  }
  function choose(id) {
    setActive(id);
    collapse(false);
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
    const restored = { ...previous };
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
  function adopt(id, target = cell) {
    if (!target || target.locked || !byId.has(id)) return;
    if (target.selected !== id || target.review) {
      patch({
        cells: cells.map((c) =>
          c === target ? { ...c, selected: id, review: '', candidates: distinct([...c.candidates, id]) } : c
        ),
      });
    }
    if (view === 'jobs') focus(target.id);
  }
  function focus(id) {
    choose(id);
    go('edit');
  }
  const missing = planImages(story, jobs, null, assets).filter((p) => !p.skip);
  function markedFile() {
    if (!exportBoard.current || stale) throw Error('正在加载故事板，请稍后重试');
    return exportBoard.current();
  }
  function openImages(kind) {
    run(async () => {
      const regenerate = kind === 'regenerate';
      const ids = regenerate ? cells.map((c) => c.id) : kind === 'selected' ? selected : [cell.id];
      const work = kind === 'grid' || kind === 'missing' ? missing : planImages(story, jobs, ids, assets).filter((p) => !p.skip);
      if (!work.length) throw Error('没有可生成的镜头，请检查锁定和任务状态');
      const targets = work.map((p) => p.cell.id);
      let input;
      let title;
      if (regenerate) {
        title = '重新生成整张分镜';
        input = markedBoardInput(await markedFile(), preview.layout, marks);
      } else if (kind === 'grid') {
        title = '整板补图';
        input = fillBoardInput(await storyFile(story, assets, targets), cells, targets);
      } else if (kind === 'repair') {
        title = '局部返修 · ' + number(i);
        input = await repairInput(current, regions, story.ratio);
      }
      const baseId = input && uid();
      let objectImageIds = [],
        references = [];
      if (input) {
        const affected = regenerate ? markedCells(input.layout, marks) : targets;
        const groups = [];
        for (const [k, target] of cells.entries()) {
          if (!affected.includes(target.id)) continue;
          const script = storyText(clip, slots[k], target);
          const objects = shotObjects(script, script.videoPrompt.prompt, assets);
          if (objects) groups.push(objects.objectImageIds);
        }
        // 跨镜头时，各镜主体先占一个位置，其余对象仍能在参考图列表中切换。
        objectImageIds = distinct([...groups.map((ids) => ids[0]), ...groups.flat()]);
        references = groups.length || regenerate ? objectImageIds : distinct(work.flatMap((p) => p.refs));
      }
      const shots = input
        ? [
            {
              objectImageIds,
              name: kind === 'repair' ? slots[i].label + ' · 局部返修' : title,
              form: {
                title,
                prompt: input.prompt,
                ratio: input.ratio || story.ratio,
                assetIds: [baseId, ...references.slice(0, 3)],
              },
            },
          ]
        : work.map(({ cell, i, prompt, refs }) => {
            const script = storyText(clip, slots[i], cell);
            const draft = shotImageDraft(script, { ...slots[i], body: script.videoPrompt.prompt }, assets, project.assetPrompts);
            let assetIds = draft.form.assetIds;
            if (cell.script && draft.objectImageIds) assetIds = draft.objectImageIds;
            if (!assetIds.length && !draft.objectImageIds) assetIds = refs;
            if (!assetIds.length && cell.selected) assetIds = [cell.selected];
            return {
              ...draft,
              name: slots[i].label,
              form: {
                ...draft.form,
                prompt,
                ratio: draft.form.ratio || story.ratio,
                assetIds: assetIds.slice(0, 4),
              },
            };
          });
      setImageDraft({ kind, work, targets, shots, input, baseId, versionKey, token: story.token });
    });
  }
  async function submitImages(forms) {
    const { kind, work, targets, input, baseId } = imageDraft;
    const regenerate = kind === 'regenerate';
    const grid = kind === 'grid' || regenerate;
    if (
      versionKey !== imageDraft.versionKey ||
      story.token !== imageDraft.token ||
      (kind === 'grid' && targets.some((id) => !missing.some((p) => p.cell.id === id))) ||
      jobs.some((j) => pending(j) && j.story.targets.some((id) => targets.includes(id)))
    )
      throw Error('分镜或任务已变化，请关闭后重新打开');
    const base = input && (await upload(input.file));
    const snapshot =
      clip.storyboard === story
        ? project
        : { ...project, clips: project.clips.map((c) => (c === clip ? withStory(c, story, assets) : c)) };
    if (snapshot !== project) commit(snapshot, true);
    const failures = [];
    let pendingReview;
    for (const [k, form] of forms.entries()) {
      const { cell, i } = work[k];
      const { prompt, model, ratio, resolution, negativePrompt } = form;
      const refs = form.assetIds.filter((id) => id !== baseId);
      const data = {
        type: grid ? 'grid' : kind === 'repair' ? 'repair' : 'cell',
        clipId: clip.id,
        revision: story.revision,
        token: story.token,
        targets: grid ? targets : [cell.id],
        prompt,
        refs,
        options: { model, ratio, resolution, negativePrompt },
        ratio: story.ratio,
        ...(grid ? { cells, layout: input.layout, versionKey } : { source: cell.sources }),
        ...(regenerate && { regenerate, marks }),
        ...(kind === 'repair' && {
          base: current.id,
          imageVersion: current.imageVersion,
          regions,
          crop: input.crop,
          originalSize: input.originalSize,
        }),
      };
      try {
        const jobId = await submitImage({ ...form, assetIds: base ? [base.id, ...refs] : refs }, clip, undefined, undefined, {
          story: data,
          input: base,
          snapshot,
        });
        if (regenerate) pendingReview = jobId;
      } catch (e) {
        failures.push((grid ? '整板' : slots[i].label) + ' · ' + e.message);
      }
    }
    if (failures.length === forms.length) throw Error(failures.join(' / '));
    go('jobs', pendingReview);
    tell(failures.join(' / '));
  }
  function switchClip(step) {
    const next = project.clips[index + step];
    if (!next) return;
    run(async () => {
      await flush();
      onSwitch(next.id);
      choose();
      go('edit');
      setSplit(null);
    });
  }
  function generateVideo() {
    run(async () => {
      await flush();
      openVideo(clip, story, cell?.id);
    });
  }
  const visible = cells.filter((c) => byId.has(c.selected)).length;
  const lines = timed(cells, duration).filter((c) => c.dialogue.trim());
  const stale = preview?.versionKey !== versionKey;
  if (imageDraft && (!imageDraft.input || baseUrl)) {
    const fixedImage = imageDraft.input && {
      id: imageDraft.baseId,
      url: baseUrl,
      name: imageDraft.input.file.name,
      type: 'image',
      crop: imageDraft.input.crop,
    };
    return (
      <ImageDialog
        {...{ project, clip, defaultModel, fixedImage }}
        storyShots={imageDraft.shots}
        jobs={records.filter(pending)}
        submitReference={submitImage}
        submit={submitImages}
        close={() => setImageDraft(null)}
      />
    );
  }
  return (
    <Modal
      className="sb-editor"
      actions={
        <div className="prompt-nav" role="group" aria-label="切换片段">
          <Button icon="back" title="上一片段" disabled={busy || index === 0} onClick={() => switchClip(-1)}>
            上一片段
          </Button>
          <Button
            icon="next"
            title="下一片段"
            disabled={busy || index === project.clips.length - 1}
            onClick={() => switchClip(1)}
          >
            下一片段
          </Button>
        </div>
      }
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
          {view !== 'edit' && !boardMode && <button onClick={() => go('edit')}>返回编辑</button>}
        </>
      }
      close={() =>
        boardMode
          ? go('edit')
          : run(async () => {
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
      {(view === 'edit' || boardMode) && (
        <>
          <div className="bar sb-actions">
            <button disabled={!undo.current.length} onClick={() => back(undo, redo)}>
              撤销
            </button>
            <button disabled={!redo.current.length} onClick={() => back(redo, undo)}>
              重做
            </button>
            <button disabled={!missing.length || busy} onClick={() => openImages('missing')}>
              生成缺图 {missing.length}
            </button>
            <button disabled={!missing.length || busy} onClick={() => openImages('grid')}>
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
            <button disabled={!cell || busy} aria-pressed={view === 'grid'} onClick={() => go(view === 'grid' ? 'edit' : 'grid')}>
              整板预览
            </button>
            <span className="spacer" />
            <button disabled={!cell || busy} className="primary" onClick={generateVideo}>
              用故事板生成视频
            </button>
          </div>
          <div key={clip.id} className={'sb-columns' + (collapsed ? ' sb-full' : '')}>
            <div className="sb-scroll" hidden={boardMode}>
              <div className="bar">
                <strong>
                  {cells.length} 格 · 已选 {visible} · 待审 {reviewCount}
                </strong>
                <small>按视频提示词排列　{duration} 秒</small>
                {!!selected.length && (
                  <button disabled={busy} onClick={() => openImages('selected')}>
                    生成勾选的 {selected.length} 格
                  </button>
                )}
                <button onClick={() => collapse(!collapsed)}>{collapsed ? '显示' : '收起'}属性</button>
              </div>
              {!cell && <p>请先在视频提示词中填写镜头标题，例如「镜头 14｜段内 1.2–3.8 秒｜原片 27.2–29.8 秒」。</p>}
              <div className="sb-cards" style={{ '--columns': cells.length === 4 ? 2 : 3 }}>
                {cells.map((c, k) => {
                  const slot = slots[k],
                    img = byId.get(c.selected || c.review || c.candidates[0]),
                    job = jobFor(c);
                  return (
                    <div
                      key={c.id}
                      className={'sb-card' + (c.id === cell.id ? ' sb-current' : '')}
                      title={prompt.slice(slot.from, slot.to)}
                      onClick={() => choose(c.id)}
                    >
                      <div className="bar">
                        <input
                          type="checkbox"
                          aria-label={'多选 ' + number(k)}
                          checked={selected.includes(c.id)}
                          onChange={() => select(toggle(selected, c.id))}
                        />
                        <b className="sb-name">
                          {slot.label} {c.locked ? '🔒' : ''}
                        </b>
                        <small>{c.candidates.length} 候选</small>
                      </div>
                      <button
                        className="sb-image"
                        aria-label={'分镜 ' + number(k)}
                        style={{ aspectRatio: story.ratio.replace(':', '/') }}
                        onDoubleClick={() => c.selected && go('repair')}
                      >
                        {img ? <img src={source(img.url)} draggable={false} /> : slot.label}
                      </button>
                      <div className="sb-summary">{c.description || '待填写描述'}</div>
                      <div className="bar">
                        <small>
                          段内 {slot.start}–{slot.end} 秒
                        </small>
                        <b>
                          {job && pending(job)
                            ? queueLabels[job.status]
                            : job?.status === 'failed'
                              ? '失败'
                              : c.review
                                ? '待审'
                                : c.selected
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
            </div>
            {boardMode && (
              <div className="sb-stack sb-board">
                <div className="bar">
                  <button onClick={() => go('edit')}>退出编辑</button>
                  {preview && !stale && (
                    <>
                      <small>
                        整板 {preview.layout.width} × {preview.layout.height} · 每行 {rows.join(' / ')} 格
                      </small>
                      <button disabled={busy} onClick={() => run(async () => download(await markedFile(), preview.file.name))}>
                        导出整板 PNG
                      </button>
                      <button
                        className="primary"
                        disabled={busy || !marks.length || marks.some((m) => !m.instruction.trim())}
                        title="请圈选并为每个区域填写修改意见"
                        onClick={() => openImages('regenerate')}
                      >
                        重新生成整张分镜
                      </button>
                    </>
                  )}
                </div>
                {stale || !url ? (
                  <small>合成故事板…</small>
                ) : (
                  <BoardCanvas key={url} {...{ url, preview, marks, setMarks, exportBoard }} onError={tell} />
                )}
              </div>
            )}
            {!collapsed && (
              <aside className="sb-stack">
                {cell && (
                  <>
                    <div className="bar">
                      <strong>{slots[i].label}</strong>
                      <button aria-pressed={cell.locked} onClick={() => edit({ locked: !cell.locked })}>
                        {cell.locked ? '解锁' : '锁定'}
                      </button>
                      <button
                        disabled={!current}
                        aria-pressed={view === 'repair'}
                        onClick={() => go(view === 'repair' ? 'edit' : 'repair')}
                      >
                        放大圈选
                      </button>
                    </div>
                    <small>{prompt.slice(slots[i].from, slots[i].to)}</small>
                    {view === 'repair' && (
                      <RegionControls locked={cell.locked} regions={regions} proceed={() => openImages('repair')} />
                    )}
                    <Prompt
                      key={cell.id}
                      dialog
                      singleShot
                      clip={storyText(clip, slots[i], cell)}
                      assets={assets}
                      presets={project.assetPrompts}
                      change={(patch) => edit(editStoryText(patch, project), 'script')}
                      onError={tell}
                      onMention={(action) => onMention(action, cell.id)}
                    />
                    <b>画面分镜提示词</b>
                    <textarea
                      rows="4"
                      aria-label="画面分镜提示词"
                      value={cell.description}
                      onChange={(e) => edit({ description: e.target.value }, 'description')}
                    />
                    <div className="bar">
                      <b>候选版本 · {cell.candidates.length}</b>
                      <button onClick={refreshQueue}>刷新候选</button>
                    </div>
                    <div className="sb-thumbs">
                      {cell.candidates.map(
                        (id, k) =>
                          byId.has(id) && (
                            <button
                              key={id}
                              aria-label={'候选 ' + (k + 1)}
                              aria-pressed={id === cell.selected}
                              disabled={cell.locked}
                              onClick={() => adopt(id)}
                            >
                              <img src={source(byId.get(id).url)} />
                              {id === cell.selected ? '已采用' : id === cell.review ? '待审' : 'v' + (k + 1)}
                            </button>
                          )
                      )}
                    </div>
                    {history.length > 0 && (
                      <>
                        <div className="bar">
                          <b>整板生成历史 · {history.length}</b>
                          <small>{history.some((entry) => entry.image) ? '点击图片拆分' : '生成后可点击拆分'}</small>
                        </div>
                        <div className="sb-thumbs sb-history">
                          {history.map(({ job, image }, k) => (
                            <button
                              key={image?.id || job.id}
                              disabled={busy || !image}
                              aria-label={image ? '拆分历史整板 ' + (history.length - k) : undefined}
                              title={image ? new Date(image.generatedAt).toLocaleString() : undefined}
                              onClick={image ? () => openHistory({ job, image }) : undefined}
                            >
                              {image ? (
                                <img loading="lazy" src={source(image.url)} alt="" />
                              ) : (
                                <span className="sb-waiting" role="status">
                                  {job.pendingSave ? '保存中' : queueLabels[job.status]}
                                  {job.status === 'running' && (
                                    <progress
                                      value={job.progress?.total ? job.progress.done : undefined}
                                      max={job.progress?.total || 1}
                                    />
                                  )}
                                </span>
                              )}
                              {job.story.regenerate ? '重新生成' : '整板补图'} · {history.length - k}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    <div className="sb-single">
                      <button className="primary" disabled={cell.locked || busy} onClick={() => openImages('single')}>
                        单独生成分镜图
                      </button>
                    </div>
                  </>
                )}
              </aside>
            )}
          </div>
        </>
      )}
      {view === 'split' && (
        <GridReview
          job={split}
          saved={story.gridSplits?.[split.images[0].id]}
          revise={() => {
            if (outdated(split)) return tell('版本已变化，请在最新故事板上重新标注');
            setMarks(split.story.marks);
            go('grid');
          }}
          {...{ run, busy }}
          apply={(job) => {
            if (outdated(job)) throw Error('版本已变化，请重新打开故事板');
            const next = [...job.images, ...assets];
            const clips = applyStoryJob(project.clips, next, job, job.images);
            if (clips === project.clips) throw Error('没有可应用的分镜，请检查版本及锁定状态');
            if (job.story.regenerate) {
              undo.current = [...undo.current.slice(-49), story];
              redo.current = [];
              typing.current = null;
            }
            commit({ ...project, assets: next, clips }, true);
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
                const stale = outdated(j);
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
                      <button disabled={stale} onClick={() => openHistory({ job: j, image: j.images[0] })}>
                        {j.story.regenerate ? '查看整张分镜并确认' : '预览并校正切分'}
                      </button>
                    )}
                    {repairErrors[j.id] && <button onClick={() => retryRepair(j)}>{repairErrors[j.id]} · 重试合成</button>}
                    {j.images && j.story.type !== 'grid' && (
                      <div className="sb-thumbs">
                        {j.images.map((a) => {
                          const id = j.story.type === 'repair' ? 'repair-' + a.id : a.id;
                          const c = cells.find((c) => j.story.targets.includes(c.id) && c.candidates.includes(id));
                          return (
                            <button key={id} disabled={!c || c.locked} onClick={() => adopt(id, c)}>
                              <img src={source(byId.get(id)?.url || a.url)} />
                              {!c ? '历史' : c.locked ? '已锁定' : c.selected === id ? '已采用' : '采用此图'}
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
            <button disabled={!cell || busy} onClick={generateVideo}>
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
