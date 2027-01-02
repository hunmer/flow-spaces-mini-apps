import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Icon, Modal } from './ui.jsx';
import { generationDuration, number, uid } from './model.js';
import Prompt from './Prompt.jsx';
import ImageDialog from './ImageDialog.jsx';
import { ClipVideoHistory, VideoInfo } from './Panels.jsx';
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
  frameSummary,
  gridHistory,
  pending,
  planImages,
  rowCounts,
  storyText,
  withStory,
} from './story.js';
import { editNote, noteReferences, boardImageReferences, storyImageReferences, fillBoardInput, markedBoardInput, regenerateBoardInput, repairInput, storyFile } from './storyCanvas.js';
import { GridReview, RegionControls, useFile } from './StoryTools.jsx';

const titles = {
  edit: '编辑故事板',
  repair: '放大圈选',
  grid: '整板预览',
  split: '检查切分',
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
  openVideo,
  generationToast,
  gridNotice,
  dismissGrid,
  entry,
  notifyImage,
  update,
  uploadClipVideo,
  uploading,
  onSwitch,
  onMention,
  initialCell,
  submitImage,
  defaultModel,
  refreshQueue,
  close,
}) {
  const { assets } = project;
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
  const [view, page] = useState('edit'),
    [collapsed, collapse] = useState(false);
  const boardMode = view === 'grid' || view === 'repair';
  const [notice, tell] = useState(''),
    [busy, wait] = useState(false),
    guard = useRef(false);
  const exportBoard = useRef(null);
  const [reviewId, setReviewId] = useState();
  const [marks, setMarks] = useState([]),
    [split, setSplit] = useState();
  const [noteObject, setNoteObject] = useState();
  const noteRefs = useMemo(() => noteReferences(marks, assets), [marks, assets]);
  function openImageMention(item) {
    if (item.preset && records.some(j => j.promptId === item.preset.id && pending(j))) return tell('该参考图正在生成中');
    setNoteObject(item);
  }
  function renderNote(index) {
    const { prompts, promptIds } = noteReferences([marks[index]], assets);
    const videoPrompt = { prompt: prompts[0], assetIds: noteRefs.objectImageIds, promptIds: noteRefs.promptIds };
    return <Prompt image dialog noteLabel={'区域 ' + (index + 1) + ' 修改意见'}
      clip={{ id: marks[index].id, videoPrompt, promptIds }}
      assets={assets.filter(a => a.type === 'image')} presets={project.assetPrompts}
      change={patch => setMarks(editNote(marks, index, patch, clip, assets, project.assetPrompts))}
      onError={tell} onMention={openImageMention} />;
  }
  const [videoInfo, setVideoInfo] = useState();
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
  useEffect(() => {
    select([]);
  }, [clip.id, prompt]);
  const jobs = records.filter((j) => j.story?.clipId === clip.id);
  const jobFor = (c) => jobs.findLast((j) => j.story.targets?.includes(c.id) && j.kind === 'image');
  const byId = new Map(assets.map((a) => [a.id, a]));
  const history = gridHistory(jobs, byId);
  // 整板任务在整板生成历史中展示，拆分前没有单镜候选。
  const waiting = records.filter((job) => {
    if (!cell || job.kind !== 'image' || !['preparing', 'queued', 'running', 'pausing', 'paused'].includes(job.status)) return false;
    if (job.shot) return job.shot.clipId === clip.id && job.shot.time >= slots[i].start &&
      job.shot.time < slots[i].end && !clip.detachedShotJobs?.includes(job.id);
    return job.story?.clipId === clip.id && ['cell', 'repair'].includes(job.story.type) && job.story.targets.includes(cell.id);
  });
  const current = byId.get(cell?.selected);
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
    if (view !== 'edit' || imageDraft || busy || !review?.images?.length || review.status !== 'completed' || outdated(review)) return;
    dismissGrid(review.images[0].id);
    setSplit(review);
    go('split');
  }, [view, imageDraft, busy, review, versionKey, story.token]);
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
  useEffect(() => {
    if (entry) openHistory(entry);
  }, [entry]);
  function openHistory({ job, image }) {
    dismissGrid(image.id);
    const original = job.story;
    const matches = original.cells.length === cells.length && original.cells.every((c, i) => c.id === cells[i].id);
    const targets = matches
      ? planImages(story, jobs, original.regenerate ? original.targets : null, assets)
          .filter((p) => !p.skip && original.targets.includes(p.cell.id))
          .map((p) => p.cell.id)
      : [];
    // 历史重拆是一次新的手动操作。保留原任务的防重和过期保护，仅采用本次勾选的切片。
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
  function patch(change, group) {
    const next = { ...story, ...change };
    tell('');
    const changed =
      story.ratio !== next.ratio ||
      cells.length !== next.cells.length ||
      next.cells.some((c, i) => c.id !== cells[i].id || c.selected !== cells[i].selected || c.sources !== cells[i].sources);
    const draft = { ...next, revision: story.revision + 1, token: uid(), grid: changed ? undefined : story.grid };
    const clips = project.clips.map((c) => (c === clip ? withStory(c, draft, assets) : c));
    commit({ ...project, clips }, !group);
  }
  function edit(change, key) {
    patch({ cells: cells.map((c) => (c === cell ? { ...c, ...change } : c)) }, key && cell.id + key);
  }
  function adopt(id) {
    if (cell.locked || (id && !byId.has(id))) return;
    if (cell.selected !== id || cell.review) edit({ selected: id, review: '' });
  }
  const missing = planImages(story, jobs, null, assets).filter((p) => !p.skip);
  function markedFile() {
    if (!exportBoard.current || stale) throw Error('正在加载故事板，请稍后重试');
    return exportBoard.current();
  }
  function frameDraft(cell, script) {
    return storyImageReferences([{ text: cell.description, descriptionPromptIds: cell.descriptionPromptIds, script }],
      assets, project.assetPrompts, 4);
  }
  function frameEditor() {
    const script = storyText(clip, slots[i], cell);
    const { prompts, promptIds, objectImageIds } = frameDraft(cell, script);
    const videoPrompt = { prompt: prompts[0], promptIds, assetIds: objectImageIds };
    return <Prompt image dialog singleShot key={'frame-' + cell.id}
      clip={{ id: cell.id, videoPrompt, promptIds }}
      assets={assets.filter(a => a.type === 'image')} presets={project.assetPrompts}
      change={patch => {
        const [frame] = editNote([{ instruction: videoPrompt.prompt }], 0, patch, script, assets, project.assetPrompts, 4);
        edit({ description: frame.instruction, descriptionPromptIds: frame.promptIds }, 'description');
      }}
      onError={tell} onMention={openImageMention} />;
  }
  function openImages(kind) {
    run(async () => {
      const regenerate = kind === 'regenerate' || kind === 'whole';
      if (!cell) throw Error('请先在视频提示词中添加镜头');
      if (kind === 'single' && cell.locked) throw Error('当前镜头已锁定，请先解锁');
      const ids = regenerate ? cells.map((c) => c.id) : kind === 'selected' ? selected : [cell.id];
      const work = kind === 'grid' || kind === 'missing' ? missing : planImages(story, jobs, ids, assets).filter((p) => !p.skip);
      if (!work.length) throw Error('没有可生成的镜头，请检查锁定和任务状态');
      const targets = work.map((p) => p.cell.id);
      let input;
      let title;
      const annotated = list => list.map((m, index) => ({ ...m, instruction: noteRefs.prompts[index] }));
      if (kind === 'whole') {
        title = '重生整版';
        input = regenerateBoardInput(await storyFile(story, assets, ids), cells, targets, clip, slots, assets, project.assetPrompts);
      } else if (regenerate) {
        title = '重新生成整张分镜';
        input = markedBoardInput(await markedFile(), preview.layout, annotated(marks));
      } else if (kind === 'grid') {
        title = '整板补图';
        const refs = boardImageReferences(cells, targets, clip, slots, assets, project.assetPrompts);
        input = { ...fillBoardInput(await storyFile(story, assets, targets), refs.cells, targets),
          objectImageIds: refs.objectImageIds, promptIds: refs.promptIds };
      } else if (kind === 'repair') {
        title = '局部返修 · ' + number(i);
        input = await repairInput(current, annotated(regions), story.ratio);
      }
      const baseId = input && uid();
      let objectImageIds = [],
        references = [];
      if (input?.objectImageIds) {
        objectImageIds = input.objectImageIds;
        references = kind === 'grid' && !objectImageIds.length && !input.promptIds.length
          ? distinct(work.flatMap(p => p.refs)) : objectImageIds;
      } else if (input) {
        const affected = kind === 'regenerate' ? markedCells(input.layout, marks) : targets;
        const groups = [];
        for (const [k, target] of cells.entries()) {
          if (!affected.includes(target.id)) continue;
          const script = storyText(clip, slots[k], target);
          const objects = shotObjects(script, script.videoPrompt.prompt, assets);
          if (objects) groups.push(objects.objectImageIds);
        }
        // 跨镜头时，各镜主体先占一个位置，其余对象仍能在参考图列表中切换。
        objectImageIds = distinct([...noteRefs.objectImageIds, ...groups.map((ids) => ids[0]), ...groups.flat()]);
        input.promptIds = noteRefs.promptIds;
        references = distinct([...objectImageIds, ...(groups.length || regenerate ? [] : work.flatMap(p => p.refs))]);
      }
      const shots = input
        ? [
            {
              objectImageIds,
              name: kind === 'repair' ? slots[i].label + ' · 局部返修' : title,
              form: {
                title,
                prompt: input.prompt,
                promptIds: input.promptIds,
                ratio: input.ratio || story.ratio,
                assetIds: [baseId, ...references.slice(0, 3 - input.promptIds.length)],
              },
            },
          ]
        : work.map(({ cell, i, prompt, refs }) => {
            const script = storyText(clip, slots[i], cell);
            const draft = shotImageDraft(script, { ...slots[i], body: script.videoPrompt.prompt }, assets, project.assetPrompts);
            const tagged = frameDraft(cell, script);
            let assetIds = draft.form.assetIds;
            if (cell.script && draft.objectImageIds) assetIds = draft.objectImageIds;
            if (!assetIds.length && !draft.objectImageIds) assetIds = refs;
            if (!assetIds.length && cell.selected) assetIds = [cell.selected];
            // 编辑过的静帧以正文引用为准，避免重新附上已删除的对象。
            if (cell.descriptionPromptIds) assetIds = [];
            return {
              ...draft,
              objectImageIds: tagged.objectImageIds,
              name: slots[i].label,
              form: {
                ...draft.form,
                prompt: tagged.prompts[0] + prompt.slice(cell.description.length),
                promptIds: tagged.promptIds,
                ratio: draft.form.ratio || story.ratio,
                assetIds: distinct([...tagged.objectImageIds, ...assetIds]).slice(0, 4 - tagged.promptIds.length),
              },
            };
          });
      setImageDraft({ kind, work, targets, shots, input, baseId, versionKey, token: story.token });
    });
  }
  async function submitImages(forms) {
    const { kind, work, targets, input, baseId } = imageDraft;
    const regenerate = kind === 'regenerate' || kind === 'whole';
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
        ...(regenerate && { regenerate, marks: kind === 'whole' ? [] : marks }),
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
    go('edit', pendingReview);
    notifyImage();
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
  const stale = preview?.versionKey !== versionKey;
  if (noteObject?.preset) return <ImageDialog project={project} preset={noteObject.preset}
    initialPrompt={noteObject.preset.prompt} defaultModel={defaultModel} jobs={records.filter(pending)}
    submit={submitImage} close={() => setNoteObject(null)} />;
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
  const feedback = (notice || busy || saveStatus === 'failed') && (
    <div className="sb-alert" role="alert">
      {notice || (busy ? '处理中，请稍候…' : '写入失败，请检查网络或外部改稿冲突。')}
      {saveStatus === 'failed' && <button onClick={() => run(flush)}>仅重试保存与绑定</button>}
    </div>
  );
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
      {noteObject?.asset && <Modal title={noteObject.asset.name} close={() => setNoteObject(null)}>
        <img src={source(noteObject.asset.url)} alt={noteObject.asset.name} style={{ maxHeight: '70vh', objectFit: 'contain' }} />
      </Modal>}
      {videoInfo && <VideoInfo {...videoInfo} close={() => setVideoInfo(null)} />}
      {view === 'edit' && !busy && gridNotice ? gridNotice : generationToast}
      {feedback}
      {(view === 'edit' || boardMode) && (
        <>
          <div className="bar sb-actions">
            <button onClick={() => openImages(missing.length ? 'missing' : 'single')}>
              {missing.length ? '生成缺图 ' + missing.length : '单独生成'}
            </button>
            <button onClick={() => openImages(missing.length ? 'grid' : 'whole')}>
              {missing.length ? '整板补图' : '重生整版'}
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
                    img = byId.get(c.selected || (c.review ?? c.candidates[0])),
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
                      <div className="sb-summary">{frameSummary(c.description) || '待填写描述'}</div>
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
                                    ? (c.review === '' ? '不采用' : '待选')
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
                {stale || !url ? (
                  <div className="sb-canvas-tools">
                    <Button icon="exit" title="退出编辑" onClick={() => go('edit')} />
                    <small>合成故事板…</small>
                  </div>
                ) : (
                  <BoardCanvas key={url} {...{ url, preview, marks, setMarks, exportBoard, renderNote }} onError={tell} onExit={() => go('edit')}>
                    <small>整板 {preview.layout.width} × {preview.layout.height} · 每行 {rows.join(' / ')} 格</small>
                    <Button icon="download" title="导出整板 PNG" disabled={busy}
                      onClick={() => run(async () => download(await markedFile(), preview.file.name))} />
                    <Button icon="spark" className="primary" title="重新生成整张分镜"
                      disabled={busy || !marks.length || marks.some((m) => !m.instruction.trim())}
                      onClick={() => openImages('regenerate')} />
                  </BoardCanvas>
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
                    <div className="sb-frame-prompt">{frameEditor()}</div>
                    <div className="bar">
                      <b>候选版本 · {cell.candidates.length}</b>
                      <button onClick={refreshQueue}>刷新候选</button>
                    </div>
                    <div className="sb-thumbs">
                      <button aria-pressed={!cell.selected && !cell.review} disabled={cell.locked} onClick={() => adopt('')}>
                        <span className="sb-no-image"><Icon name="minus" size={22} /></span>
                        不采用
                      </button>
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
                      {waiting.map((job) => (
                        <button key={job.id} className="sb-candidate-waiting" disabled>
                          <span className="sb-waiting">
                            <Icon name="image" size={20} />
                            {job.status === 'running' && (
                              <progress value={job.progress?.total ? job.progress.done : undefined} max={job.progress?.total || 1} />
                            )}
                          </span>
                          <span role="status">{job.pendingSave ? '保存中' : queueLabels[job.status]}</span>
                        </button>
                      ))}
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
                    <ClipVideoHistory
                      {...{ project, clip, update, uploading }}
                      uploadClipVideo={(id, file) => uploadClipVideo(id, file, tell)}
                      showVideoInfo={(asset, label) => setVideoInfo({ asset, label })}
                    />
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
            commit({ ...project, assets: next, clips }, true);
            go('edit');
          }}
        />
      )}
    </Modal>
  );
}
