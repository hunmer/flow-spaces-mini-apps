import StoryEditor from './StoryEditor.jsx';
import { generatedBoardClips, completedGrids, applyStoryJob, storyVideoDraft, storyVideoJob, withStory } from './story.js';
import { finishRepair, prepareBoardImage } from './storyCanvas.js';
import ShotBoard from './ShotBoard.jsx';
import { bindShots, videoBoardDraft } from './shotBoard.js';
import { runTool } from './agent.js';
import { openMediaGallery } from '@flow-spaces/ui';
import { edit, historyFor } from './history.js';
import { projectJobs, protectedClipIds, queueSummary, videoDialogJob } from './queueView.js';
import { useState, useEffect, useLayoutEffect, useEffectEvent, useMemo, useRef, useReducer, useSyncExternalStore } from 'react';
import { normalize, configureGeneration, generationDuration, generationOptions, appendReferences, applyShotImage, canvasAspects, exportSize, assetGeneration, assignVoice, clipIndexAt, editVideoForm, end, libraryByType, regenerateVideo, regenerationTarget, round, number, removeAssets, setCurrentVersion, timecode, uid, videoModels } from './model.js';
import { presetJob, presetKey } from './batch.js';
import { archiveAssets, download, downloadAsset, downloadAssets, exportMovie, mergeClipVideo, prepareEditVideo, importLocalAssets, prepareImage, prepareVideo, preview, previewSize, upload } from './media.js';
import { completedSince, notifyCompletion } from './notifications.js';
import { useExports } from './Exports.jsx';
import { source } from './sample.js';
import { unbindLibTVCanvas } from './libtv.js';
import { blank, projectShareUrl, projectStore, syncProjectUrl } from './storage.js';
import { syncOptions, selectionAfterChange } from './collaboration.js';
import ProjectHistory from './ProjectHistory.jsx';
import AssetLibrary from './AssetLibrary.jsx';
import { ProjectActions, ProjectTabs, ProjectEditor } from './ProjectTabs.jsx';
import { Button, Loader, Modal, StoryboardTheme, ThumbnailBoard } from './ui.jsx';
import { Inspector, Library, VideoInfo } from './Panels.jsx';
import { QueueDialog, QueueSettings } from './QueueDialog.jsx';
import BatchDialog, { PresetBatchDialog } from './BatchDialog.jsx';
import { PresetLibrary, ProjectCover } from './Cover.jsx';
import ImageDialog from './ImageDialog.jsx';
import { VideoDialog } from './Prompt.jsx';
import { imageTitle } from './images.js';
import AudioDialog, { AudioPreview } from './AudioDialog.jsx';
import { audioInput, voicePreset } from './audio.js';
import { retimePrompts, shotPosition } from './shotTimes.js';
import { playbackClock } from './timelineScroll.js';
import { MarkDialog, VideoEditDialog, EditQueue } from './ClipEdit.jsx';
import { editRequest, editSegments } from './clipEdit.js';
import Timeline, { VideoStrip } from './Timeline.jsx';
import { filmstripStore } from './filmstrip.js';
import ReferenceVideo, { PlaybackContext } from './ReferenceVideo.jsx';
import Workspace, { layoutFile } from './Workspace.jsx';
import { AccountButton, Stats } from './Stats.jsx';
import styles from './styles.js';

const tabsFile = 'project-tabs.json';
export default function App({ getSharedStats, hostConfig } = {}) {
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const account = await window.AgentSpacesAPI.getCurrentUser();
        if (!account?.id || account.role === 'guest') throw Error('请先登录后使用视频分镜');
        const options = getSharedStats ? null : await window.AgentSpaces.invokeService('generationOptions');
        if (active) {
          if (options) configureGeneration(options);
          setUser(account);
        }
      } catch (e) { if (active) setError(e.message || '无法读取登录账号'); }
    }
    load();
    return () => { active = false; };
  }, []);
  if (!user) return <p role="status">{error || '正在读取登录账号…'}</p>;
  if (getSharedStats) return <div className="vs-app"><style>{styles}</style><Stats {...{ user, getSharedStats }}/></div>;
  return <StoryboardTheme.Provider value={hostConfig?.colorMode}><Editor user={user}/></StoryboardTheme.Provider>;
}

function Editor({ user }) {
  const histories = useRef(new Map());
  const [, setOptions] = useState(generationOptions);
  const [tabs, setTabs] = useState([]);
  const [switching, setSwitching] = useState(false);
  const exports = useExports();
  const [queue, setQueue] = useState({ revision: -1, jobs: [] });
  function receive(snapshot) {
    if (snapshot) setQueue(prev => snapshot.revision > prev.revision ? snapshot : prev);
  }
  useEffect(() => {
    if (!window.AgentSpaces.shared) return;
    const refresh = () => window.AgentSpaces.invokeService('generationOptions').then(options => {
      configureGeneration(options);
      setOptions(options);
    }).catch(e => console.warn('刷新生成选项失败', e));
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  const [grids, setGrids] = useState([]);
  const [review, setReview] = useState(null);
  function dismissGrid(id) {
    setGrids(list => list.filter(entry => entry.image.id !== id));
  }
  const grid = { entry: grids[0], dismiss: dismissGrid, review, setReview };
  const previous = useRef({});
  useEffect(() => window.AgentSpaces?.onConfigChanged?.((path, snapshot) => {
    if (path === 'generation-queue.json') receive(snapshot);
    if (path === 'generation-options.json') {
      configureGeneration(snapshot);
      setOptions(snapshot);
    }
  }), []);
  useEffect(() => {
    if (queue.revision < 0) return;
    const ready = completedGrids(previous.current.video, queue.jobs);
    if (ready.length) setGrids(list => [...list, ...ready]);
    if (queue.notifications?.grid !== false) {
      for (const entry of ready) {
        const { job, image } = entry;
        const title = job.title || tabs.find(tab => tab.id === job.boardId)?.title;
        const description = [title || job.boardTitle, job.name, job.story.autoSplit ? '点击查看拆分' : '点击确认拆分'].filter(Boolean).join(' · ');
        void notifyCompletion('grid', description, window.AgentSpaces, {
          tag: ['storyboard', job.boardId, job.id, image.id].join(':'),
          onClick: () => setReview(entry),
        });
      }
    }
    for (const [kind, jobs] of [['video', queue.jobs], ['export', exports.ready !== null && exports.jobs]]) {
      if (!jobs || previous.current[kind] === jobs) continue;
      if (queue.notifications?.[kind] !== false) {
        for (const job of completedSince(previous.current[kind], jobs)) {
          const title = tabs.find(tab => tab.id === job.boardId)?.title;
          const options = kind === 'video' && job.video ? {
            tag: ['video', job.boardId, job.id].join(':'),
            onClick: () => setReview({ job, video: job.video }),
          } : undefined;
          void notifyCompletion(kind, job.title || [title || job.boardTitle, job.name].filter(Boolean).join(' · '), window.AgentSpaces, options);
        }
      }
      previous.current[kind] = jobs;
    }
  }, [queue, exports.ready, exports.jobs, tabs]);
  const [initial, setInitial] = useState(null);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const store = projectStore(window.AgentSpaces, user.id);
        const [layout, ids, lastActive] = await Promise.all([
          Promise.resolve(window.AgentSpaces?.readConfigJson(layoutFile)).catch(() => null),
          window.AgentSpaces.readConfigJson(tabsFile),
          window.AgentSpaces.readConfigJson('active-board.json'),
        ]);
        const requested = new URLSearchParams(window.location.search).get('boardId');
        const previous = Array.isArray(ids) && ids.length && !ids.includes(lastActive) ? ids[0] : lastActive;
        const project = await store.start(!Array.isArray(ids) || ids.length > 0, requested, previous);
        if (!project) window.AgentSpaces.invokeService('videoQueue').then(receive).catch(() => {});
        const opened = Array.isArray(ids) ? await store.tabs(ids) : [];
        if (project && !opened.some(tab => tab.id === project.boardId)) opened.push({ id: project.boardId, title: project.title });
        if (live && project && !store.drafts.has(project.boardId) && !ids?.includes(project.boardId)) {
          await window.AgentSpaces.writeConfigJson(tabsFile, opened.map(tab => tab.id));
        }
        if (live) {
          setTabs(opened);
          setInitial({ project, layout, store });
        }
      } catch (e) { if (live) setFailure(e.message); }
    }
    load();
    return () => { live = false; };
  }, []);
  const activeId = initial?.project?.boardId;
  const savedId = initial?.store.drafts.has(activeId) ? null : activeId;
  useEffect(() => {
    if (initial) syncProjectUrl(savedId);
    if (savedId) window.AgentSpaces.writeConfigJson('active-board.json', savedId)
      .catch(e => console.warn('记录当前分镜失败', e));
  }, [initial, savedId]);
  if (!initial) return failure ? <p role="alert">无法读取项目 · {failure}
    <button onClick={() => { syncProjectUrl(null); window.location.reload(); }}>返回分镜</button></p> :
    <div className="vs-app startup" role="status"><style>{styles}</style><Loader/>正在载入分镜…</div>;
  async function changeTabs(next, force = false) {
    const savedIds = list => list.map(tab => tab.id).filter(id => !initial.store.drafts.has(id));
    const ids = savedIds(next);
    if (force || JSON.stringify(ids) !== JSON.stringify(savedIds(tabs))) {
      await window.AgentSpaces.writeConfigJson(tabsFile, ids);
    }
    setTabs(next);
  }
  async function switchTo(project, history, closing) {
    const layout = await window.AgentSpaces.readConfigJson(layoutFile).catch(() => initial.layout);
    const ids = new Set(tabs.map(t => t.id));
    ids.delete(closing);
    if (project) ids.add(project.boardId);
    const next = await initial.store.tabs([...ids]);
    await changeTabs(next, !project);
    if (closing) { histories.current.delete(closing); initial.store.drafts.delete(closing); }
    else if (history) histories.current.set(history.project.boardId, history);
    setInitial({ ...initial, project, layout });
  }
  if (!initial.project) return <EmptyProjects grid={grid} exports={exports} covers={queue.covers} user={user} store={initial.store} switchTo={switchTo}
    defaultModel={queue.defaultModels?.video} lastGeneratedAt={queue.lastGeneratedAt}/>;
  return <Studio {...{ grid, user, queue, receive, exports, tabs, switching, setSwitching, changeTabs, switchTo }} histories={histories.current}
    key={initial.project.boardId} initial={initial.project} layout={initial.layout} store={initial.store} />;
}

function NewProject({ store, apply, close, imported, beforeCreate }) {
  const pending = useRef(null);
  async function save(info, members) {
    try {
      await beforeCreate?.();
      const project = await store.createBlank(info, members, pending.current, imported?.raw);
      pending.current = project;
      await apply(project);
    } catch (e) {
      if (e.pending) pending.current = e.pending;
      throw e;
    }
  }
  return <ProjectEditor creating project={imported?.preview} save={save} close={close}/>;
}

function useAgentRequests(editor, agentContext) {
  const agentBusy = useRef(false);
  const historyRef = useRef(null);
  useEffect(() => {
    const host = window.AgentSpaces;
    return host.onTaskEvent?.(async (event, data) => {
      if (event !== 'miniApp.clientRequest' || data?.type !== 'video_storyboard') return;
      const { name, input } = data.payload;
      const ui = agentContext.current;
      if (name === 'get_storyboard' ? input.boardId && input.boardId !== ui.project?.boardId : input.editor !== editor) return;
      const respond = (result, message) => host.respondClientRequest(data.requestId, result, !message, message);
      if (agentBusy.current) return respond(null, '上一个分镜操作尚未结束');
      agentBusy.current = true;
      try { respond(await runTool(name, input, ui)); }
      catch (e) { respond(null, e.message || String(e)); }
      finally { agentBusy.current = false; }
    });
  }, [editor, agentContext]);
  return historyRef;
}

// 系统和应用内通知共用跳转流程。切换项目后由新挂载的编辑器打开目标片段。
function useGridNotice(grid, activeId, choose, blocked, openReview) {
  const [failure, setFailure] = useState('');
  const navigate = useEffectEvent(async entry => {
    setFailure('');
    try {
      if (activeId !== entry.job.boardId) return await choose(entry.job.boardId);
      grid.setReview(null);
      if (entry.image) grid.dismiss(entry.image.id);
      openReview(entry);
    } catch (e) {
      grid.setReview(null);
      setFailure(e.message);
    }
  });
  useEffect(() => {
    if (grid.review && !blocked) void navigate(grid.review);
  }, [grid.review, activeId, blocked]);
  if (!grid.entry) return null;
  const { job, image } = grid.entry;
  const busy = !!grid.review;
  const open = () => grid.setReview(grid.entry);
  return <div className="generation-toast grid-notice" role="status">
    <button disabled={blocked || busy} onClick={open}>
      {failure || [job.title, job.name, job.story.autoSplit ? '故事板生成完成，查看拆分' : '故事板生成完成，点击拆分'].filter(Boolean).join(' · ')}
    </button>
    <Button icon="close" title="关闭故事板通知" disabled={busy} onClick={() => grid.dismiss(image.id)}/>
  </div>;
}

function EmptyProjects({ grid, exports, covers, user, store, switchTo, defaultModel, lastGeneratedAt }) {
  const [modal, open] = useState(null);
  const close = () => open(null);
  const choose = async id => id ? switchTo(await store.open(id)) : open('new');
  const gridNotice = useGridNotice(grid, null, choose, !!modal);
  const [editor] = useState(uid);
  const agentContext = useRef(null);
  async function importProject(raw) {
    const created = await store.create(raw, defaultModel);
    await switchTo(created);
    return created.boardId;
  }
  useEffect(() => {
    agentContext.current = { editor, store, modal, get runInHistory() { return historyRef.current; }, listProjects: store.list, chooseProject: choose, importProject };
  });
  const historyRef = useAgentRequests(editor, agentContext);
  return <div className="vs-app">
    <style>{styles}</style>
    {!modal && gridNotice}
    <section className="empty-projects">
      <AccountButton {...{ user, open }}/>
      <div>
        <ProjectActions navigate={choose} open={open}/>
        <Button icon="folder" onClick={() => open('assets')}>资产库</Button>
      </div>
    </section>
    {modal === 'stats' && <Stats user={user} close={close}/>}
    {modal === 'new' && <NewProject store={store} apply={switchTo} close={close}/>}
    {modal === 'history' && <ProjectHistory historyRef={historyRef} covers={covers} list={store.list} remove={store.deleteProject} restore={store.restoreProject} purge={store.purgeProject} emptyTrash={store.emptyTrash} choose={choose} close={close}/>}
    {modal === 'assets' && <AssetLibrary user={user} lastGeneratedAt={lastGeneratedAt} store={store} exports={exports} covers={covers} close={close}/>}
    {modal === 'import' && <ImportDialog store={store} close={close} apply={switchTo}/>}
  </div>;
}

function Counter({ clock, total }) {
  const time = useSyncExternalStore(clock.subscribe, clock.getTime);
  return <div className="counter" data-cursor-anchor="time">{timecode(time)}<small> / {timecode(total)}</small></div>;
}

function Stage({ clock, clips, byId, tracks, total, canApply, w, h, playing, mainMuted, frameFit, togglePlay, pause, error }) {
  const screen = useRef(null);
  const cache = useRef({ ticket: 0 });
  const time = useSyncExternalStore(clock.subscribe, clock.getTime);
  const index = clipIndexAt(clips, time);
  const current = clips[index] || (time >= total ? clips.at(-1) : null);
  const asset = tracks.video && byId.get(current?.sourceId);
  const next = playing && tracks.video && index >= 0 && byId.get(clips[index + 1]?.sourceId);
  // 静帧与空档只在画面、字幕或尺寸变化时重绘。
  const offset = asset?.type === 'video' ? time - current.start : 0;
  const subtitle = tracks.subtitles && current?.subtitle;
  useEffect(() => {
    preview(screen.current, asset, offset, subtitle, playing, cache.current, next, mainMuted, frameFit)
      .catch(e => { pause(); error(e.message); });
  }, [offset, playing, asset, next, w, h, subtitle, mainMuted, frameFit]);
  useEffect(() => () => { cache.current.ticket++; cache.current.media?.pause?.(); }, []);
  return <button type="button" className="stage" data-cursor-anchor="stage" aria-label={playing ? '暂停预览' : '播放预览'}
    disabled={!total} onClick={togglePlay}>
    <canvas ref={screen} data-cursor-anchor="frame" width={w} height={h} style={{ aspectRatio: w + '/' + h }} />
    {tracks.video && !asset && <span>{current && canApply ? '从素材菜单设置画面，或生成视频' : '暂无画面'}</span>}
  </button>;
}

function Studio({ grid, user, queue, receive, exports, initial, layout, store, switchTo, tabs, changeTabs, histories, switching, setSwitching }) {
  const [history, dispatch] = useReducer(edit, initial, p => {
    const cached = histories.get(p.boardId);
    if (!cached) return historyFor(p);
    const rebase = window.AgentSpaces.collaboration?.rebase;
    if (rebase) return edit(cached, { type: 'sync', apply: rebase(syncOptions(p.boardId), cached.project, p) });
    const { title, notes, resolution } = p;
    return edit({ ...cached, project: p }, { type: 'edit', patch: { title, notes, resolution } });
  });
  const { project, past, future } = history;
  const loadStrip = useMemo(() => filmstripStore(window.AgentSpaces), []);
  const root = useRef(null);
  const sync = apply => dispatch({ type: 'sync', apply });
  const [saveStatus, setSaveStatus] = useState('');
  const [picked, setPicked] = useState(() => initial.clips.slice(0, 1).map(c => c.id));
  const [tab, setTab] = useState(initial.clips.length ? 1 : 0);
  const [subtitleFocus, requestSubtitleFocus] = useReducer(n => n + 1, 0);
  const [clock] = useState(() => playbackClock(initial.clips[0]?.start || 0));
  const { getTime, setTime } = clock;
  const [playing, setPlaying] = useState(false);
  const [followPrompt, setFollowPrompt] = useState(false);
  const [playbackRevision, restartClock] = useReducer(n => n + 1, 0);
  const [referenceOffset, setReferenceOffset] = useState(0);
  const [mainMuted, setMainMuted] = useState(false);
  const referenceLayer = useRef(null);
  const [reference, setReference] = useState(null);
  const referenceFile = reference?.enabled ? reference.file : null;
  const referenceInput = useRef(null);
  const globalModels = { image: generationOptions.imageModels.includes(queue.defaultModels?.image) ? queue.defaultModels.image : '',
    video: videoModels.includes(queue.defaultModels?.video) ? queue.defaultModels.video : videoModels[0] };
  const defaultModels = videoModels.includes(project.defaultVideoModel)
    ? { ...globalModels, video: project.defaultVideoModel } : globalModels;
  const [preparing, setPreparing] = useState([]);
  const clipIndices = useMemo(() => new Map(project.clips.map((clip, i) => [clip.id, i])), [project.clips]);
  const records = useMemo(() => projectJobs(queue.jobs, project).map(job => {
    // 时间线排序后按片段 ID 更新显示编号，后台任务仍绑定原片段。
    if (!job.clip || (job.kind === 'image' && !job.batchId) || !job.name.startsWith('片段 ')) return job;
    const index = clipIndices.get(job.clip);
    return index == null ? job : { ...job, name: job.name.replace(/^片段 \d+/, '片段 ' + number(index)) };
  }), [queue.jobs, project.boardId, clipIndices, project.assets]);
  const boardClips = useMemo(() => queue.requireStoryboard === false ? null : generatedBoardClips(project, records),
    [queue.requireStoryboard, records, project.clips]);
  const summary = useMemo(() => queueSummary(records), [records]);
  const failures = records.filter(job => job.status === 'failed');
  const jobs = [...records.filter(job => ['running', 'queued', 'paused', 'pausing'].includes(job.status)),
    ...preparing.filter(job => !records.some(j => j.id === job.id))];
  const coverBusy = jobs.some(job => job.cover);
  const [message, error] = useState('');
  const [submitted, setSubmitted] = useState(null);
  useEffect(() => {
    if (!submitted) return;
    const timer = setTimeout(() => setSubmitted(null), 3000);
    return () => clearTimeout(timer);
  }, [submitted]);
  const notifyImage = () => setSubmitted({ type: '分镜图' });
  const generationToast = submitted && <div className="generation-toast" role="status">{submitted.type}任务正在生成中，可在队列管理查看进度</div>;
  const [modal, setModal] = useState(null);
  const [syncBase, setSyncBase] = useState(initial);
  const connection = useRef(null);
  const [channel, setChannel] = useState(null);
  useEffect(() => {
    const api = window.AgentSpaces.collaboration;
    const id = initial.boardId;
    if (!api || store.drafts.has(id)) return;
    let live = true;
    const session = connection.current = { api };
    session.connect = () => api.isMember(id).then(member => {
      if (!member) return;
      if (!live) {
        session.detached = true;
        return;
      }
      const room = session.room = api.join(id, 'editor');
      setChannel(room);
      session.disconnect = () => {
        if (!live || session.room !== room) return;
        room.leave();
        session.doc = session.room = null;
        setChannel(null);
        // 退出时不把本地快照整份写回，避免覆盖其他成员刚保存的修改。
        savedProject.current = latest.current;
        const pending = session.status === 'saving' || session.status === 'failed';
        setSaveStatus(pending ? 'failed' : 'saved');
        if (pending) error('协同已结束，有改动尚未确认保存，请先导出 JSON 备份');
        else if (!session.closing) error('协同已结束，已退出实时同步');
      };
      room.onRevoked?.(session.disconnect);
      if (!room.sync) return; // 兼容仅提供鼠标频道的宿主
      const doc = session.doc = room.sync({
        ...syncOptions(id), initial: syncBase,
        onChange(next, { rebase }) {
          if (!live) return;
          const before = latest.current;
          latest.current = next;
          // 同样变换本地撤销栈，避免撤销自己的操作时恢复旧的远端字段。
          dispatch({ type: 'sync', apply: rebase });
          setPicked(ids => selectionAfterChange(ids, before.clips, next.clips));
        },
        onError(e) { if (live) error('协同同步失败 · ' + e.message); },
        onStatus(status) { session.status = status; if (live) setSaveStatus(status); },
      });
      if (latest.current !== syncBase) doc.update(latest.current);
    });
    session.pending = session.connect();
    session.pending.catch(e => { if (live) error('协同连接失败 · ' + e.message); });
    return () => {
      live = false;
      if (session.doc) session.doc.flush().catch(e => console.error('协同保存失败', e)).finally(session.room.leave);
      else session.room?.leave();
    };
  }, [initial, store, syncBase]);
  useEffect(() => {
    if (!channel || modal) return;
    channel.setCursors(root.current);
    return () => channel.setCursors(null);
  }, [channel, !!modal]);
  const [uploading, setUploading] = useState(false);
  const latest = useRef(initial);
  const savedProject = useRef(initial);
  const saveQueue = useRef(Promise.resolve());
  const input = useRef(null), audio = useRef(null);
  const locateRef = useRef(null);
  const byId = useMemo(() => new Map(project.assets.map(a => [a.id, a])), [project.assets]);
  const { assets, clips, tracks } = project;
  const [referenceDuration, setReferenceDuration] = useState(0);
  const duration = end(clips.at(-1));
  const total = duration || (referenceFile ? referenceDuration : 0);
  function changeReference(file) {
    setReference(file ? { file, enabled: true } : null);
    setReferenceDuration(0);
    setReferenceOffset(0);
  }
  const [marks, setMarks] = useState({});
  const start = marks.start ?? 0;
  const stop = Math.min(marks.stop ?? duration, duration);
  const range = start < stop && (marks.start != null || marks.stop != null) ? { start, stop } : null;
  useEffect(() => {
    if (!duration || marks.start >= duration) setMarks({});
    else if (marks.stop > duration) setMarks({ ...marks, stop: duration });
  }, [duration]);
  function mark(key) {
    if (!duration) return;
    const t = round(getTime());
    if (key === 'i' && t < total) setMarks({ start: t, stop: t < stop ? marks.stop : undefined });
    if (key === 'o' && t > 0) setMarks({ start: t > start ? marks.start : undefined, stop: t });
  }
  function togglePlay() {
    if (!total) return;
    if (getTime() >= total) { setTime(0); setReferenceOffset(0); }
    setPlaying(value => !value);
  }
  function jump(t, play, offset = referenceOffset) {
    const target = Math.max(0, Math.min(t, total));
    clock.timeline.resume();
    setTime(target);
    setPlaying(play && target < total);
    setReferenceOffset(offset);
    restartClock();
  }
  // 正文实时保存，时间线只在显式保存时重排。翻页、切换面板时保留首次编辑前的文本。
  const promptEdits = useRef(new Map());
  function savePrompts(drafts) {
    const before = new Map(promptEdits.current);
    const source = drafts ? clips.map(c => {
      const draft = drafts.find(d => d.id === c.id);
      if (!draft || draft.videoPrompt.prompt === c.videoPrompt.prompt) return c;
      if (!before.has(c.id)) before.set(c.id, c.videoPrompt.prompt);
      const { prompt, assetIds } = draft.videoPrompt;
      const videoPrompt = editVideoForm(c.videoPrompt, { prompt, assetIds,
        ...(c.videoPrompt.mode === 'frames2video' && draft.videoPrompt.mode !== 'frames2video' && { mode: undefined }) }, assets);
      return { ...c, promptIds: draft.promptIds, videoPrompt };
    }) : clips;
    const next = retimePrompts(source, before);
    if (next.some((c, i) => c !== clips[i])) update({ clips: next });
    promptEdits.current.clear();
    return next;
  }
  function playShot(clip, shot) {
    const target = shotPosition(clip.start ?? selected?.start ?? 0, shot, !!referenceFile);
    jump(target.time, true, target.offset);
    return { index: clipIndexAt(clips, target.time), start: target.time - shot.local };
  }
  const selection = useMemo(() => picked.filter(id => clipIndices.has(id)), [picked, clipIndices]);
  const selectedId = selection.at(-1);
  const selected = clips[clipIndices.get(selectedId)];
  const videoBusy = queue.revision < 0 || jobs.some(j => j.kind !== 'image' && j.clip === selectedId);
  const lockedClips = protectedClipIds(project, jobs, records);
  const canApply = !!selected && !lockedClips.has(selectedId);
  const [playbackAspect, setPlaybackAspect] = useState('');
  const [w, h] = previewSize(project.resolution, playbackAspect);
  const update = (patch, group) => dispatch({ type: 'edit', patch, group, time: Date.now() });
  function replace(clip, item) {
    if (!lockedClips.has(clip.id) && clip.sourceId !== item.id) update({ clips: clips.map(c => c.id === clip.id ? { ...c, sourceId: item.id } : c) });
  }
  function dropReference(clip, item, slot) {
    const next = appendReferences(clips, clip.id, [item], slot);
    if (next === clips) return false;
    update({ clips: next });
    return true;
  }
  function move(type) {
    pause();
    dispatch({ type });
  }
  const playbackKey = useEffectEvent(event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { target, key } = event;
    if (!modal && !event.repeat && key.toLowerCase() === 'm' &&
        (target === document.body || root.current?.contains(target)) &&
        !target.isContentEditable && !target.closest('input,textarea,select,[role=textbox],[role=combobox],.shot-menu,dialog')) {
      const clip = selected || clips[clipIndexAt(clips, getTime())];
      if (clip) {
        event.preventDefault();
        editClip(clip, 'mark');
      }
      return;
    }
    if (target.closest('.clip-editor,.asset-library')) return;
    if (![' ', 'ArrowLeft', 'ArrowRight'].includes(key) || !total) return;
    if (target !== document.body && !root.current?.contains(target) && !target.closest('.prompt-dialog')) return;
    if (target.isContentEditable || target.closest('.video-info,.version-info,input,textarea,select,.reference-clear,[role=textbox],[role=combobox],.shot-menu')) return;
    if (key !== ' ' && target.closest('.handle,[role=separator]')) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === ' ') {
      if (!event.repeat) togglePlay();
    } else jump(getTime() + (key === 'ArrowLeft' ? -1 : 1), playing);
  });
  useEffect(() => {
    function onKey(event) { playbackKey(event); }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  useEffect(() => {
    function keydown(event) {
      if (modal || event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.target !== document.body && !root.current?.contains(event.target)) return;
      if (event.target.closest('input,textarea,[contenteditable=true]')) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      event.stopPropagation();
      move(key === 'y' || event.shiftKey ? 'redo' : 'undo');
    }
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  }, [modal]);
  const pause = () => setPlaying(false);
  function seek(t, resumeFollow = true) {
    if (resumeFollow) clock.timeline.resume();
    pause();
    setTime(t);
    setReferenceOffset(0);
  }
  function select(clip, event, field) {
    let ids = clip ? [clip.id] : [];
    if (clip && event?.shiftKey && selected) {
      const a = clips.indexOf(selected), b = clips.indexOf(clip);
      ids = clips.slice(Math.min(a,b), Math.max(a,b) + 1).map(c => c.id);
      if (b < a) ids.reverse();
    } else if (clip && (event?.metaKey || event?.ctrlKey)) {
      ids = selection.includes(clip.id) ? selection.filter(id => id !== clip.id) : [...selection, clip.id];
    } else if (field === 'subtitle') {
      requestSubtitleFocus();
    }
    setPicked(ids);
    if (clip) {
      setTab(1);
      if (field !== 'follow') seek(clip.start);
    }
  }
  function previewMedia(list, asset) {
    if (asset.type === 'audio') return open(asset);
    pause();
    const media = list.filter(a => a.type !== 'audio');
    openMediaGallery(media.map(a => ({ src: source(a.url), type: a.type, fileName: a.name })),
      media.findIndex(a => a.id === asset.id));
  }
  function open(value) { pause(); setModal(value); }
  // 跨项目首次渲染时队列结果还未合并，等成片绑定到片段后再启动播放器。
  const targetVideo = grid.review?.video;
  const awaitingVideo = targetVideo && grid.review.job.boardId === project.boardId && !byId.has(targetVideo.id) &&
    !project.deletedAssetIds?.includes(targetVideo.id) && !grid.review.job.edit &&
    records.some(j => j.status === 'completed' && j.video?.id === targetVideo.id);
  const gridBlocked = !!awaitingVideo || switching || uploading || !!preparing.length ||
    (!!modal && modal !== 'queue' && !(modal.type === 'shotBoard' && modal.mode === 'edit'));
  const gridNotice = useGridNotice(grid, project.boardId, chooseProject, gridBlocked, entry => {
    if (entry.video) {
      const { job, video } = entry;
      const id = job.clip || job.referenceTarget?.clipId || byId.get(job.regenerateId)?.generatedClipId;
      const clip = clips.find(c => c.id === id || (!id && c.sourceId === video.id));
      if (project.deletedAssetIds?.includes(video.id)) return error('该视频已移除');
      if (clip) select(clip);
      // 通知可能晚于版本切换，播放原任务的产出，不改写时间线。
      if (clip?.sourceId === video.id && tracks.video) {
        setModal(null);
        jump(clip.start, true);
      } else open({ type: 'preview', asset: video, autoplay: true });
      return;
    }
    const clip = clips.find(c => c.id === entry.job.story.clipId);
    if (!clip || project.deletedAssetIds?.includes(entry.image.id)) return error('对应片段或故事板图片已移除');
    select(clip);
    open({ type: 'shotBoard', mode: 'edit', clip, entry });
  });
  // 保持视频弹窗的草稿状态，子弹窗单独管理焦点和关闭操作。
  const videoDialog = modal?.type === 'createVideo' ? modal : modal?.parentVideo;
  const detail = modal?.mention || modal;
  function openMention(action) {
    if (action.shot && jobs.some(j => j.shot?.clipId === action.clip.id && j.shot.time === action.shot.time)) {
      error('该分镜图已在队列中');
      return;
    }
    if (videoDialog) return open({ parentVideo: videoDialog, mention: action });
    if (action.type === 'preview') return previewMedia([action.asset], action.asset);
    open(action);
  }
  function closeDetail() { setModal(modal?.parentVideo || modal?.parentStory || null); }
  async function importProject(raw) {
    await persist(latest.current);
    const created = await store.create(raw, globalModels.video);
    await switchTo(created, history);
    return created.boardId;
  }
  async function listProjects(query) {
    await persist(latest.current);
    return store.list(query);
  }
  async function deleteProject(id) {
    const current = id === project.boardId;
    if (current) {
      pause();
      await persist(latest.current);
    }
    await store.deleteProject(id);
    histories.delete(id);
    if (current) {
      const [next] = await store.tabs(tabs.map(tab => tab.id));
      await switchTo(next ? await store.open(next.id) : null, null, id);
    } else if (tabs.some(tab => tab.id === id)) {
      await changeTabs(tabs.filter(tab => tab.id !== id));
    }
  }
  async function shareProject() {
    await persist(latest.current, true);
    await window.AgentSpaces.copyText(projectShareUrl(project.boardId));
  }
  async function chooseProject(id, closing) {
    pause();
    await persist(latest.current);
    if (!id && !closing) return open('new');
    const next = id ? await store.open(id) : null;
    await switchTo(next, history, closing);
  }
  async function navigate(id, action) {
    if (switching) return;
    setSwitching(true);
    try {
      if (action === 'edit' || action === 'json') {
        const target = id === project.boardId ? project : await store.read(id);
        if (action === 'edit') open({ type: 'project-edit', project: target,
          collaborationState: await store.collaborationState(id).catch(() => 'unavailable') });
        else download(new Blob([JSON.stringify(target, null, 2)], { type: 'application/json' }), (target.title || '未命名项目') + '.json');
      } else if (action === 'close') {
        const rest = tabs.filter(t => t.id !== id);
        if (id === project.boardId) {
          const neighbor = rest[Math.min(rest.length - 1, tabs.findIndex(t => t.id === id))];
          await chooseProject(neighbor?.id, id);
        } else {
          await changeTabs(rest);
          histories.delete(id);
          store.drafts.delete(id);
        }
      } else await chooseProject(id);
    } catch (e) { error(e.message); }
    finally { setSwitching(false); }
  }
  async function editInfo(patch, members) {
    const target = modal.project;
    const active = target.boardId === project.boardId;
    const previous = modal.collaborationState?.userIds;
    const api = window.AgentSpaces.collaboration;
    const before = active && modal.collaborationState === 'owner' ? latest.current : target;
    const changes = Object.fromEntries(Object.entries(patch).filter(([key, value]) => before[key] !== value));
    const snapshot = { ...(active ? latest.current : target), ...changes };
    if (active) {
      update(changes);
      if (previous || members.length) {
        connection.current?.doc?.update(snapshot);
        await persist(snapshot, true);
      }
    } else {
      if (api?.commit && !store.drafts.has(target.boardId) && await api.isMember(target.boardId)) {
        await api.commit(target.boardId, syncOptions(target.boardId), target, snapshot);
      } else await store.save(snapshot, false, !!members.length);
      await changeTabs(tabs.map(t => t.id === target.boardId ? { ...t, title: patch.title } : t), !!members.length);
    }
    if (previous) {
      if (!members.length) {
        const session = active && connection.current;
        if (session) session.closing = true;
        try {
          await api.close(target.boardId);
          if (session) session.disconnect?.();
        } finally {
          if (session) session.closing = false;
        }
      } else if (previous.length !== members.length || members.some(id => !previous.includes(id))) {
        await api.updateMembers(target.boardId, snapshot.title, members);
      }
    } else if (members.length) {
      await store.invite(snapshot, members);
      if (active) setSyncBase(snapshot);
    }
  }

  const hasActiveJobs = queue.jobs.some(j => ['running', 'queued', 'pausing'].includes(j.status));
  const revision = useRef(queue.revision);
  revision.current = queue.revision;
  async function refreshQueue() {
    try { receive(await window.AgentSpaces.invokeService('videoQueue', { revision: revision.current })); }
    catch (e) { error('读取后台队列失败 · ' + e.message); }
  }
  useEffect(() => {
    refreshQueue();
    window.addEventListener('focus', refreshQueue);
    return () => window.removeEventListener('focus', refreshQueue);
  }, []);
  useEffect(() => {
    if (!hasActiveJobs && !window.AgentSpaces.shared && !channel) return;
    const timer = setInterval(refreshQueue, 5000);
    return () => clearInterval(timer);
  }, [hasActiveJobs, channel]);
  useEffect(() => {
    if (!channel) return;
    const unsubscribe = channel.onMessage(({ payload }) => { if (payload?.type === 'cover') refreshQueue(); });
    return () => unsubscribe();
  }, [channel]);
  useEffect(() => {
    dispatch({ type: 'generated', jobs: queue.jobs });
  }, [queue]);

  const finishing = useRef(new Set());
  const [repairErrors, setRepairErrors] = useState({});
  async function retryRepair(job) {
    if (finishing.current.has(job.id)) return;
    finishing.current.add(job.id);
    try {
      const result = await finishRepair(job,latest.current.assets);
      dispatch({type:'generated',jobs:[result]});
      setRepairErrors(prev=>({...prev,[job.id]:''}));
    } catch (e) {
      setRepairErrors(prev=>({...prev,[job.id]:e.message}));
    } finally { finishing.current.delete(job.id); }
  }
  useEffect(()=>{
    for (const job of records) {
      if (job.story?.type !== 'repair' || job.status !== 'completed' || repairErrors[job.id]) continue;
      if (job.images.some(a=>assets.some(v=>v.id==='repair-'+a.id) || project.deletedAssetIds?.includes('repair-'+a.id))) continue;
      void retryRepair(job);
    }
  },[records,assets]);

  function commitStory(snapshot,immediate) {
    if (latest.current !== project || !root.current) throw Error('项目已变化，请重新检查分镜');
    if (snapshot.assets !== assets) {
      const added = snapshot.assets.filter(a=>!assets.some(v=>a.id===v.id));
      sync(p=>({...p,assets:[...added,...p.assets]}));
    }
    update({clips:snapshot.clips},'story-'+modal.clip.id);
    if (immediate && !connection.current?.doc) persist(snapshot).catch(e=>error(e.message));
  }
  async function flushStory() {
    await persist(latest.current);
    setSaveStatus('saved');
  }

  // 对同一个分镜串行写入，切换项目或入队前等待最新快照保存完成。
  function persist(snapshot, includeDraft = false) {
    const write = saveQueue.current.then(async () => {
      const session = connection.current;
      if (session) {
        try { await session.pending; }
        catch { await (session.pending = session.connect()); }
        if (session.detached && session.api.commit) {
          return session.api.commit(snapshot.boardId, syncOptions(snapshot.boardId), syncBase, snapshot);
        }
      }
      if (session?.doc) return session.doc.flush();
      const firstSave = (includeDraft || snapshot.clips.length) && store.drafts.has(snapshot.boardId);
      if (snapshot === savedProject.current && !firstSave) return;
      await store.save(snapshot, false, includeDraft);
      if (firstSave) await changeTabs([...tabs], true);
      savedProject.current = snapshot;
    });
    saveQueue.current = write.catch(() => {});
    return write;
  }
  useLayoutEffect(() => {
    if (project === latest.current) return;
    latest.current = project;
    if (connection.current?.doc) {
      connection.current.doc.update(project);
      return;
    }
    setSaveStatus('saving');
    let active = true;
    const timer = setTimeout(() => {
      persist(project)
        .then(() => { if (active) setSaveStatus('saved'); })
        .catch(e => { if (active) { setSaveStatus('failed'); error(e.message); } });
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [project]);
  useEffect(() => {
    const flush = () => persist(latest.current).catch(e => console.error('分镜保存失败', e));
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); if (!connection.current?.doc) flush(); };
  }, []);

  useEffect(() => {
    const time = getTime();
    if (time > total) { seek(total, false); return; }
    if (!playing) return;
    const start = performance.now() - time * 1000;
    const timer = setInterval(() => {
      const t = (performance.now() - start) / 1000;
      if (t >= total) { pause(); setTime(total); }
      else setTime(t);
    }, 1000 / 30);
    return () => clearInterval(timer);
  }, [playing, total, playbackRevision]);
  useEffect(() => {
    const bg = audio.current;
    if (!bg) return;
    if (playing) {
      bg.currentTime = getTime();
      bg.play().catch(e => { pause(); error(e.message); });
    } else bg.pause();
    return () => bg.pause();
  }, [playing, project.music, tracks.music, playbackRevision]);

  function addFiles(music, clipId = '', replaceId = '', slot) {
    input.current.dataset.slot = slot ?? '';
    input.current.dataset.replaceId = replaceId;
    input.current.dataset.clipId = clipId;
    input.current.accept = replaceId || slot != null ? 'image/*' : music ? 'audio/*' : 'image/*,video/*,audio/*';
    input.current.multiple = !music && !replaceId && slot == null;
    input.current.click();
  }
  function handleFiles({ target }) {
    const { clipId, replaceId, slot } = target.dataset;
    uploadFiles(Array.from(target.files), clipId, target.accept === 'audio/*', replaceId, slot === '' ? undefined : Number(slot));
    target.value = '';
  }
  async function uploadFiles(files, clipId, music = false, replaceId, slot) {
    if (!files.length) return;
    if (uploading || switching) return error('请稍后再上传');
    const form = clips.find(c => c.id === clipId)?.videoPrompt;
    if (form?.mode === 'frames2video' && slot == null) {
      if (files.some(file => !file.type.startsWith('image/')) || files.length + form.assetIds.length > 2) return error('首尾帧仅支持最多两张图片');
    }
    if ((replaceId || slot != null) && (files.length !== 1 || !files[0].type.startsWith('image/'))) return error('请选择一张图片');
    const allowed = music ? ['audio'] : ['image', 'video', 'audio'];
    if (files.some(file => !allowed.includes(file.type.split('/')[0]))) {
      return error(music ? '请选择音频' : '仅支持图片、视频或音频');
    }
    setUploading(true);
    try {
      const items = await Promise.all(files.map(upload));
      if (replaceId) return dispatch({ type: 'replaceImage', id: replaceId, image: items[0] });
      if (music) items[0].type = 'audio';
      sync(p => ({ ...p, assets: [...items, ...p.assets],
        clips: clipId ? appendReferences(p.clips, clipId, items, slot) : p.clips }));
      if (music) update({ music: items[0] });
    } catch (e) { error(e.message); }
    finally { setUploading(false); }
  }
  async function saveCover({ file, imageId }) {
    if (uploading || switching || coverBusy) throw Error('请稍后再更换封面');
    setUploading('cover');
    try {
      const state = file ? await store.uploadCover(project.boardId, file)
        : await window.AgentSpaces.invokeService('selectCover', { boardId: project.boardId, imageId });
      receive(state);
      channel?.send({ type: 'cover' });
      await persist(latest.current, true);
    } finally { setUploading(false); }
  }
  function changeCover(options) {
    return saveCover(options).catch(e => error('保存封面失败 · ' + e.message));
  }
  async function uploadClipVideo(clipId, file, report = error) {
    if (uploading || switching) return report('请稍后再上传');
    setUploading(clipId);
    try {
      const asset = await store.saveClipVideo(project.boardId, clipId, file);
      dispatch({ type: 'uploadClipVideo', asset });
    } catch (e) { report('上传成片失败 · ' + e.message); }
    finally { setUploading(false); }
  }
  function saveBoardItems(items, entries = []) {
    const current = latest.current;
    if (!root.current || current.boardId !== project.boardId || current.clips !== project.clips)
      throw Error('分镜已变化，请重新打开故事板');
    const clips = entries.length && bindShots({ ...current, assets: [...items, ...current.assets] }, entries, agentContext.current?.jobs || jobs);
    sync(p => ({ ...p, assets: [...items, ...p.assets] }));
    if (clips) update({ clips });
  }
  async function importAssets(paths, bindings) {
    setUploading(true);
    try {
      const items = await importLocalAssets(paths);
      if (!root.current) throw Error('编辑器已关闭，请重新读取分镜');
      if (bindings) saveBoardItems(items, bindings(items));
      else sync(p => ({ ...p, assets: [...items, ...p.assets] }));
      return items;
    } finally { setUploading(false); }
  }
  function onInfo({ id, url, resolution, duration }, info) {
    if (info.resolution === resolution && info.duration === duration) return;
    sync(p => {
      const match = p.assets.find(a => a.id === id);
      if (!match || match.url !== url || (!info.resolution && match.type !== 'audio') || (info.resolution === match.resolution && info.duration === match.duration)) return p;
      return { ...p, assets: p.assets.map(a => a.id === id ? { ...a, ...info } : a) };
    });
  }
  function createImage(options = {}) { open({ type: 'createImage', ...options }); }
  function createVideo(clip, story, cell) {
    const index = clips.indexOf(clip);
    if (!story) return open({ type: 'createVideo', clip, index });
    if (latest.current.clips[index] !== clip) throw Error('片段已更新，请重新检查故事板');
    open({ type: 'createVideo', clip: storyVideoDraft(clip, story, project), index,
      story, returnTo: { ...modal, initialCell: cell } });
  }
  function createAudio(voice) {
    open({ type: 'createAudio', initialPrompt: voice?.prompt, voice });
  }
  function regenerateAsset(asset, targetClip = selected) {
    const { initialPrompt, preset } = assetGeneration(asset, project.assetPrompts);
    const referenceTarget = regenerationTarget(asset, targetClip, assets);
    if (asset.type === 'video') {
      const clip = regenerateVideo(asset, project);
      open({ type: 'createVideo', clip, referenceTarget });
    } else if (asset.type === 'audio') {
      open({ type: 'createAudio', initialPrompt, initialVoicePrompt: asset.voicePrompt, voice: preset, referenceTarget });
    } else createImage({ initialPrompt, preset, referenceTarget });
  }
  function submitAudio(form, referenceTarget) {
    const input = audioInput(form);
    const voice = voicePreset(project, form.speakerId);
    return enqueue({ id: uid(), boardId: project.boardId, kind: 'audio', refs: [], status: 'preparing',
      promptId: voice?.id, speakerName: voice?.name, referenceTarget,
      name: voice ? '音色基准 · ' + voice.name : form.name || '语音 · ' + input.prompt.slice(0, 18) }, input);
  }
  function submitImage(form, clip, referenceTarget, shot, { story, input, snapshot = project } = {}) {
    const preset = !form.replace && project.assetPrompts?.find(p => p.id === form.promptId && p.type !== 'voice');
    // 分镜图独立入队，不占用片段视频和参考图任务的 clip 键。
    const job = { id: uid(), boardId: project.boardId, kind: 'image', mode: form.mode, cover: form.cover, clip: preset || shot || story ? undefined : clip?.id,
      ...(story && { story }),
      editId: form.editId, replace: form.replace, imageVersion: assets.find(a => a.id === form.editId)?.imageVersion, referenceTarget,
      promptId: preset?.id, promptName: preset?.name, name: imageTitle(form, preset, assets), refs: form.assetIds, status: 'preparing' };
    if (shot) {
      const { title, prompt, negativePrompt, ratio, model, resolution, assetIds, mode } = form;
      job.shot = { clipId: clip.id, time: shot.time, name: shot.name || title.trim(),
        form: { title, prompt, negativePrompt, ratio, model, resolution, assetIds, mode } };
    }
    if (form.cover) {
      const { title, prompt, negativePrompt, ratio } = form;
      job.coverForm = { title, prompt, negativePrompt, ratio };
    }
    return enqueue(job, input ? prepareBoardImage(form, input, assets) : prepareImage(form, assets), snapshot);
  }
  function editClip(clip, type) {
    select(clip, null, 'follow');
    open({ type, clip });
  }
  function submitEdit(clip, edit) {
    if (!exports.ready && !window.AgentSpaces.shared) throw Error('视频编辑需要 FFmpeg 裁剪选区，请启用插件并等待初始化完成');
    const original = byId.get(clip.sourceId);
    if (original?.type !== 'video') throw Error('找不到原视频');
    const request = editRequest(clip, edit);
    return enqueue({ id: uid(), boardId: project.boardId, kind: 'video', clip: clip.id, sourceId: clip.sourceId,
      name: '片段 ' + number(clipIndices.get(clip.id)) + ' · 视频编辑', edit: { ...edit, cropped: true }, status: 'preparing',
      refs: [clip.sourceId], videoPrompt: request.videoPrompt }, prepareEditVideo(project.boardId, request, original, edit.start));
  }
  const [mergeProgress, setMergeProgress] = useState(0);
  async function mergeEdit(job, clip) {
    const controller = new AbortController();
    setMergeProgress(0);
    open({ type: 'merging', controller });
    setUploading(job.clip);
    try {
      const segments = editSegments(clip, byId.get(job.sourceId), job);
      const file = await mergeClipVideo({ ...project, title: job.name, resolution: clip.resolution,
        tracks: { video: true } }, segments, exports.ready, setMergeProgress, controller.signal);
      setMergeProgress(100);
      const asset = await store.saveClipVideo(project.boardId, job.clip, file);
      asset.editSourceId = job.sourceId;
      dispatch({ type: 'uploadClipVideo', asset });
      return asset.id;
    } finally { setUploading(false); setModal(null); }
  }
  function applyEdit(job) {
    return mergeEdit(job, selected).catch(e => { if (e.name !== 'AbortError') error('应用失败 · ' + e.message); });
  }
  async function submitVideo(clip, i, referenceTarget, board) {
    const clipId = clip.id || referenceTarget?.clipId || byId.get(clip.regenerateId)?.generatedClipId;
    if (clipId && boardClips && !boardClips.has(clipId)) throw Error('该片段尚未生成故事板，已跳过视频生成');
    let snapshot = project, story;
    if (board) {
      const item = await upload(board.file);
      item.shotGrid = { clipId: clip.id, columns: board.columns, times: board.times };
      clip = videoBoardDraft(clip, board.slots, board.times, board.columns, item.id, board.description);
      if (board.story) {
        const current = clips.find(c => c.id === clip.id);
        if (!current || current.storyboard !== clip.storyboard || current.sourceId !== clip.sourceId)
          throw Error('片段已变化，请重新打开故事板');
        const image = await createImageBitmap(board.file);
        try {
          story = storyVideoJob(current, board, item, assets, Number(generationDuration(clip)), image.width, image.height);
        } finally { image.close(); }
        const saved = withStory(current, { ...board.story, grid: { id: item.id } }, assets);
        snapshot = { ...project, assets: [item, ...assets], clips: clips.map(c => c === current ? saved : c) };
        commitStory(snapshot, false);
      } else {
        saveBoardItems([item]);
        snapshot = { ...latest.current, assets: [item, ...latest.current.assets] };
      }
    }
    const job = { id: uid(), boardId: project.boardId, videoPrompt: clip.videoPrompt, referenceTarget,
      ...(story && { story, kind: 'video' }),
      ...(clip.regenerateId ? { regenerateId: clip.regenerateId, name: '重新生成视频' }
        : { clip: clip.id, sourceId: clip.sourceId, name: '片段 ' + number(i) }),
      refs: clip.videoPrompt.assetIds, status: 'preparing' };
    return enqueue(job, prepareVideo(clip, snapshot.assets), snapshot);
  }
  async function enqueue(job, preparation, snapshot = project) {
    setPreparing(prev => [...prev, job]);
    try {
      // 入队前写入当前分镜并上传本地素材。服务端确认后不再依赖页面。
      const toSave = job.story && job.kind === 'image' && latest.current.clips.some(c=>c.id===job.story.clipId && c.storyboard)
        ? latest.current : snapshot;
      const [input] = await Promise.all([preparation, persist(toSave, !!(job.cover || job.promptId))]);
      const service = job.kind === 'image' ? 'enqueueImage' : job.kind === 'audio' ? 'enqueueAudio' : 'enqueueVideo';
      receive(await window.AgentSpaces.invokeService(service, { ...job, boardTitle: project.title, input }));
      if (job.shot) sync(p => ({ ...p, clips: applyShotImage(p.clips, job.shot, p.assets, [], job.id) }));
      return job.id;
    } catch (e) {
      refreshQueue();
      throw e;
    } finally {
      setPreparing(prev => prev.filter(j => j.id !== job.id));
    }
  }
  async function submitBatch(batchId, items, selectClips = true, plans) {
    let snapshot = latest.current;
    if (plans) {
      const ids = new Set(items.map(item => item.clip));
      const next = snapshot.clips.map(c => {
        if (!ids.has(c.id)) return c;
        if (!clips.includes(c)) throw Error('片段已变化，请重新检查故事板');
        return withStory(c, plans.get(c.id).board, snapshot.assets);
      });
      if (next.filter(c => ids.has(c.id)).length !== ids.size) throw Error('片段已移除');
      snapshot = { ...snapshot, clips: next };
      update({ clips: next });
      connection.current?.doc?.update(snapshot);
    }
    await persist(snapshot, items.some(item => item.promptId));
    try {
      receive(await window.AgentSpaces.invokeService('enqueueBatch', { batchId, boardId: project.boardId, boardTitle: project.title, items }));
      if (selectClips) setPicked(items.map(item => item.clip));
    } catch (e) {
      refreshQueue();
      throw e;
    }
  }
  async function control(action, ids, replacement) {
    const state = await window.AgentSpaces.invokeService('controlQueue', { boardId: project.boardId, action, ids, replacement });
    receive(state);
    return state;
  }
  async function reorder(id, targetId, after) {
    try {
      receive(await window.AgentSpaces.invokeService('reorderQueue', { boardId: project.boardId, id, targetId, after }));
    } catch (e) { refreshQueue(); throw e; }
  }
  function needsCrop(job) {
    return job.edit && !job.pendingSave && (job.status !== 'failed' || !job.edit.cropped || !job.input);
  }
  function missingRetryBoard(job) {
    const id = job.clip || job.referenceTarget?.clipId || byId.get(job.regenerateId)?.generatedClipId;
    return boardClips && id && !boardClips.has(id) && !job.edit && !job.pendingSave &&
      job.kind !== 'image' && job.kind !== 'audio';
  }
  async function retry(job) {
    if (missingRetryBoard(job)) throw Error('该片段尚未生成故事板，已跳过视频生成');
    if (needsCrop(job)) {
      const clip = clips.find(c => c.id === job.clip);
      if (!clip) throw Error('找不到原片段');
      return submitEdit({ ...clip, sourceId: job.sourceId, duration: job.edit.duration }, job.edit);
    }
    // 旧版没有保存失败请求，视频可由当前片段表单和已回填的参考图恢复。
    if (job.input) return control('retry', [job.id]);
    const clip = clips.find(c => c.id === job.clip);
    if (!clip || job.kind === 'image') throw Error('旧任务缺少生成参数，请重新提交');
    const images = (records.find(j => j.id === job.dependsOn)?.images || []).filter(image => assets.some(a => a.id === image.id));
    const refs = [...new Set([...clip.videoPrompt.assetIds, ...images.map(a => a.id)])];
    const input = await prepareVideo({ ...clip, videoPrompt: { ...clip.videoPrompt, assetIds: refs } }, assets);
    return control('retry', [job.id], { input, refs, videoPrompt: clip.videoPrompt, sourceId: clip.sourceId });
  }
  async function retryAll() {
    const candidates = failures.filter(j => j.clip);
    const failed = candidates.filter(j => !missingRetryBoard(j));
    const ids = failed.filter(j => j.input && !needsCrop(j)).map(j => j.id);
    let skipped = candidates.length - failed.length;
    if (ids.length) {
      const state = await control('retry', ids);
      skipped += state.jobs.filter(j => ids.includes(j.id) && j.status === 'failed').length;
    }
    for (const job of failed.filter(j => !j.input || needsCrop(j))) {
      try { await retry(job); }
      catch { skipped++; }
    }
    return skipped;
  }
  async function dismiss(id) {
    receive(await window.AgentSpaces.invokeService('dismissVideoError', { id }));
  }
  async function saveSettings(settings) {
    receive(await window.AgentSpaces.invokeService('saveSettings', settings));
    setModal(null);
  }
  async function onDownload(asset, name) {
    try { await downloadAsset(asset, name); }
    catch (e) { error('下载失败 · ' + asset.name + ' · ' + e.message); }
  }
  const [editor] = useState(uid);
  const agentContext = useRef(null);
  useEffect(() => {
    const submitCurrent = submit => (...args) => {
      if (!root.current || latest.current !== project) throw Error('项目已变化，请重新读取分镜');
      return submit(...args);
    };
    agentContext.current = { editor, exports, project, store, records, jobs, boardClips, defaultModels, selection, get time() { return getTime(); }, range,
      listProjects, importProject, importAssets, chooseProject, update, pause, select, seek, setMarks, move, control,
      playing, play: () => { if (!playing) togglePlay(); },
      selectMany: ids => { setPicked(ids); setTab(1); seek(clips[clipIndices.get(ids.at(-1))].start); },
      coverVersion: queue.covers?.[project.boardId], saveCover, reorder, retry: submitCurrent(retry),
      getStats: range => window.AgentSpaces.invokeService('getSharedStats', range),
      submitEdit: submitCurrent(submitEdit), mergeEdit, submitVideo: submitCurrent(submitVideo),
      submitAudio: submitCurrent(submitAudio), submitImage: submitCurrent(submitImage), submitBatch: submitCurrent(submitBatch),
      modal, get runInHistory() { return historyRef.current; }, blocked: switching || uploading || preparing.length > 0 || queue.revision < 0 };
  });
  const historyRef = useAgentRequests(editor, agentContext);
  function renderQueue(props) {
    function result(job) {
      if (repairErrors[job.id]) return <button onClick={() => retryRepair(job)}>{repairErrors[job.id]} · 重试合成</button>;
      if (job.story?.type !== 'video' || job.status !== 'completed' || !job.media) return null;
      const { story, media } = job;
      const clip = clips.find(c => c.id === story.clipId);
      const board = clip?.storyboard;
      const done = board?.processed.includes(job.id);
      const stale = !done && (!board || board.revision !== story.revision || (story.token && board.token !== story.token)
        || clip.sourceId !== job.sourceId || (story.script != null && story.script !== clip.videoPrompt.prompt));
      function confirmDuration() {
        const confirmed = { ...job, media: { ...media, confirm: false }, story: { ...story, duration: round(media.duration) } };
        const next = applyStoryJob(clips, assets, confirmed, [job.video]);
        if (next !== clips) update({ clips: next }, 'story-' + clip.id);
      }
      return <div className="queue-result">
        {stale && <small>版本已变化，结果仅保留在历史或候选中</small>}
        <span>{media.width} × {media.height} · {media.duration} 秒 · {media.audio ? '有音轨' : '无音轨'} {media.error}</span>
        {media.valid && media.confirm && !done && !stale && <button onClick={confirmDuration}>
          按实际时长应用 · 后续移动 {round(media.duration - clip.duration)} 秒
        </button>}
      </div>;
    }
    return <QueueDialog {...{ summary, control, retry, retryAll, reorder, dismiss, refreshQueue }} {...props} renderResult={result}/>;
  }
  return <ThumbnailBoard.Provider value={project.boardId}>
    <PlaybackContext.Provider value={{ layer: referenceLayer, togglePlay, playShot, promptEdits, savePrompts,
    followPrompt, setFollowPrompt, clock, playing }}><div ref={root} className="vs-app">
    <style>{styles}</style>
    <input hidden ref={input} type="file" onChange={handleFiles} />
    <input hidden ref={referenceInput} type="file" accept="video/*" onChange={e => {
      const file = e.target.files[0];
      if (file) changeReference(file);
      e.target.value = '';
    }}/>
    {tracks.music && project.music && <audio ref={audio} muted={mainMuted} src={source(project.music.url)} preload="auto" />}
    <header data-cursor-anchor="projects">
      <ProjectTabs {...{ project, tabs, navigate, open }} disabled={switching || uploading || !!preparing.length} />
      <AccountButton {...{ user, open }}/>
      <Button className="secondary" icon="folder" onClick={() => open({ type: 'assets', project })}>资产库</Button>
      <Button className="secondary" icon="grid" onClick={() => open('presets')}>预设库</Button>
      <Button className="secondary" icon="clock" onClick={() => open('queue')}
        title={summary.active ? '队列管理 · 生成中 ' + summary.counts.running + '，排队中 ' + summary.counts.queued : '队列管理'}>
        队列管理{summary.active > 0 && <span className="queue-badge">{summary.active}</span>}
      </Button>
      <Button className="secondary" icon="settings" disabled={queue.revision < 0} onClick={() => open('settings')}>设置</Button>
      <Button className="primary" disabled={!clips.length && !assets.length} icon="export" onClick={() => open('export')}>导出</Button>
    </header>
    <Workspace initial={layout} error={error}>
      <Library replaceImage={id => addFiles(false, '', id)} busy={videoBusy} {...{ locateRef, project, selected, canApply, jobs, previewMedia, onInfo, select, createImage, createAudio, createVideo, regenerateAsset, onDownload, error }}
        records={records} openQueue={() => open('queue')}
        generatePresets={(presets, done) => open({ type: 'preset-batch', presets, done })}
        confirmDelete={(ids, done) => open({ type: 'deleteAssets', ids, done })}
        applyVersion={asset => update(setCurrentVersion(project, asset, selected))}
        upload={files => files ? uploadFiles(files) : addFiles(false)}
        useAsset={a => a.type === 'audio' ? open(a) : replace(selected, a)} />
      <div className="viewer" data-cursor-anchor="viewer">
        <Stage frameFit={project.frameFit} togglePlay={togglePlay} {...{ clock, clips, byId, tracks, total, canApply, w, h, playing, mainMuted, pause, error }}/>
        <div className="controls" data-cursor-anchor="playback">
          <Counter clock={clock} total={total}/>
          <Button title="上一片段" data-cursor-anchor="previous" icon="back" onClick={() => seek(clips.findLast(c => c.start < getTime() - .05)?.start || 0)} />
          <Button className="play" data-cursor-anchor="play" title={playing ? '暂停' : '播放'} icon={playing ? 'pause' : 'play'} disabled={!total}
            onClick={togglePlay} />
          <Button title="下一片段" data-cursor-anchor="next" icon="next" onClick={() => seek(clips.find(c => c.start > getTime() + .01)?.start ?? total)} />
          <div className="expand">
            <small title="项目分辨率">{project.resolution.replace('x', ' × ')}</small>
            <Button icon={mainMuted ? 'muted' : 'volume'} data-cursor-anchor="mute" title={mainMuted ? '主播放器取消静音' : '主播放器静音'}
              onClick={() => setMainMuted(!mainMuted)}/>
            <select aria-label="播放比例" data-cursor-anchor="aspect" title="播放比例 · 自动跟随项目分辨率" value={playbackAspect}
              onChange={e => { setPlaybackAspect(e.target.value); open('syncAspect'); }}>
              <option value="">自动</option>
              {canvasAspects.map(ratio => <option key={ratio}>{ratio}</option>)}
            </select>
            <Button title="全屏" data-cursor-anchor="fullscreen" icon="expand" onClick={e => {
              if (document.fullscreenElement) document.exitFullscreen();
              else e.currentTarget.closest('.viewer').requestFullscreen();
            }} />
          </div>
        </div>
        {referenceFile && <ReferenceVideo file={referenceFile} clock={clock} offset={referenceOffset} playing={playing} onDuration={setReferenceDuration} close={() => changeReference(null)}/>}
      </div>
      <Timeline {...{ loadStrip, editClip, mark, range, total }} clearRange={() => setMarks({})}
        chooseReference={() => referenceInput.current.click()} reference={reference}
        toggleReference={() => setReference({ ...reference, enabled: !reference.enabled })} clearReference={() => changeReference(null)}
        status={preparing.length ? 'submitting' : uploading ? 'uploading' : !clips.length && store.drafts.has(project.boardId) ? 'draft' : saveStatus}
        move={move} canUndo={!!past.length} canRedo={!!future.length} defaultModel={defaultModels.video} {...{ project, byId, update, clock, seek, select, pause, dropReference, selection, records, preparing, onDownload }} batch={open} selected={selectedId} music={() => addFiles(true)} />
      <Inspector openBoard={(clip, mode) => open({ type: 'shotBoard', clip, mode })} editQueue={selected && <EditQueue key={'queue-'+selected.id} records={records.filter(j => j.edit && j.clip === selected.id).reverse()}
        busy={videoBusy || !!uploading} control={control} apply={applyEdit} preview={previewMedia} error={error}
        retry={retry}/>}
        showVideoInfo={(asset, label) => open({ type: 'videoInfo', asset, label })}
        cover={<ProjectCover project={project} records={records} version={queue.covers?.[project.boardId]}
          changeCover={changeCover} onDownload={onDownload}
          onEdit={coverPreset => createImage({ coverPreset })}
          generate={() => open('presets')} generating={coverBusy} uploading={uploading}/>}
        uploadClipVideo={uploadClipVideo} uploading={uploading} copyProjectInfo={store.copyProjectInfo} shareProject={shareProject} unbindCanvas={() => open('unbindCanvas')} subtitleFocus={subtitleFocus} locateImage={id => locateRef.current(id)} dropReference={dropReference} onMention={openMention}
        upload={(files, slot) => files ? uploadFiles(files, selected.id, false, '', slot) : addFiles(false, selected.id, '', slot)}
        {...{ project, exports, sync, previewMedia, selected, tab, setTab, update, error, createVideo, select, createImage, createAudio, regenerateAsset, jobs }} busy={videoBusy} />
    </Workspace>
    {!modal && (gridNotice || generationToast)}
    {message && <div role="alert" className="notice">{message}<Button title="关闭" icon="close" onClick={() => error('')} /></div>}
    {modal?.type === 'mark' && <MarkDialog clip={modal.clip} close={() => setModal(null)} save={mark => {
      update({ clips: clips.map(c => c.id === modal.clip.id ? { ...c, mark: mark || undefined } : c) });
      setModal(null);
    }}/>}
    {modal?.type === 'videoEdit' && <VideoEditDialog clip={modal.clip} asset={byId.get(modal.clip.sourceId)}
      filmstrip={<VideoStrip boardId={project.boardId} asset={byId.get(modal.clip.sourceId)} duration={modal.clip.duration} load={loadStrip}/>}
      busy={videoBusy} submit={edit => submitEdit(modal.clip, edit)} close={() => setModal(null)}/>}
    {modal?.type === 'merging' && <Modal title={mergeProgress === 100 ? '正在保存成片' : '正在合并视频 · ' + mergeProgress + '%'}
      close={() => { if (mergeProgress < 100) modal.controller.abort(); }}>
      <progress style={{ width: '100%' }} value={mergeProgress} max="100"/>
      <small>请保持窗口在前台。合并后将切换到新成片，原版本仍可在历史版本中查看。</small>
    </Modal>}
    {modal?.type === 'videoInfo' && <VideoInfo asset={modal.asset} label={modal.label} close={() => setModal(null)}/>}
    {modal === 'presets' && <PresetLibrary onUse={coverPreset => createImage({ coverPreset })}
      busy={coverBusy || !!uploading} close={() => setModal(null)}/>}
    {modal === 'unbindCanvas' && <UnbindCanvasDialog close={() => setModal(null)}/>}
    {modal === 'stats' && <Stats user={user} lastGeneratedAt={queue.lastGeneratedAt} close={() => setModal(null)}/>}
    {modal === 'settings' && <QueueSettings requireStoryboard={queue.requireStoryboard} notifications={queue.notifications} concurrency={queue.concurrency} defaultModels={globalModels} save={saveSettings} close={() => setModal(null)} />}
    {modal === 'queue' && renderQueue({ children: gridNotice, close: () => setModal(null) })}
    {(modal === 'batch' || modal === 'batch-grid') && <BatchDialog {...{ project, selection, jobs, records, boardClips }}
      grid={modal === 'batch-grid'} defaultModel={defaultModels.image} ready={queue.revision >= 0}
      submit={submitBatch} close={() => setModal(null)} />}
    {modal?.type === 'preset-batch' && <PresetBatchDialog presets={modal.presets} defaultModel={defaultModels.image}
      ready={queue.revision >= 0} close={() => setModal(null)} submit={async (id, items) => {
        const remaining = new Set(libraryByType(project, '', { status: 'pending' }).pending.map(presetKey));
        if (modal.presets.some(p => !remaining.has(presetKey(p)) || presetJob(p, jobs))) {
          throw Error('部分素材已生成或已入队，请关闭后重新选择');
        }
        await submitBatch(id, items, false);
        modal.done();
      }}/>}
    {modal === 'new' && <NewProject store={store} apply={created => switchTo(created, history)} close={() => setModal(null)}/>}
    {modal?.type === 'project-edit' && <ProjectEditor project={modal.project} collaborationState={modal.collaborationState} save={editInfo} close={() => setModal(null)} />}
    {modal === 'history' && <ProjectHistory historyRef={historyRef} covers={queue.covers} current={project.boardId} list={listProjects} remove={deleteProject} restore={store.restoreProject} purge={store.purgeProject} emptyTrash={store.emptyTrash} choose={chooseProject} close={() => setModal(null)} />}
    {modal?.type === 'assets' && <AssetLibrary user={user} lastGeneratedAt={queue.lastGeneratedAt}
      project={modal.project} store={store} exports={exports} covers={queue.covers} close={() => setModal(null)}/>}
    {modal === 'import' && <ImportDialog store={store} close={() => setModal(null)} beforeCreate={() => persist(latest.current)} apply={created => switchTo(created, history)} />}
    {detail?.type === 'createAudio' && <AudioDialog initialPrompt={detail.initialPrompt} initialVoicePrompt={detail.initialVoicePrompt} voice={detail.voice}
      referenceTarget={detail.referenceTarget} submit={submitAudio} close={closeDetail}/>}
    {detail?.type === 'createImage' && <ImageDialog jobs={jobs} shot={detail.shot} coverPreset={detail.coverPreset} imageId={detail.imageId} preset={detail.preset} initialPrompt={detail.initialPrompt}
      defaultModel={defaultModels.image} project={project} clip={detail.clip} referenceTarget={detail.referenceTarget} submit={submitImage} close={submitted => {
        if (submitted === true && detail.shot) notifyImage();
        closeDetail();
      }}/>}
    {modal?.type === 'shotBoard' && modal.mode==='edit' && (clips.some(c=>c.id===modal.clip.id)
      ? <StoryEditor key={modal.entry?.image.id} entry={modal.entry} gridNotice={gridNotice} dismissGrid={grid.dismiss} clip={clips.find(c=>c.id===modal.clip.id)} index={clipIndices.get(modal.clip.id)}
        defaultModel={defaultModels.image} {...{project,records,saveStatus,submitImage,refreshQueue,update,uploadClipVideo,uploading}}
        onSwitch={id => {
          const clip = latest.current.clips.find(c => c.id === id);
          if (!clip) throw Error('目标片段已被移除');
          select(clip);
          setModal({ type: 'shotBoard', mode: 'edit', clip });
        }}
        onMention={(mention, initialCell) => open({ parentStory: { ...modal, initialCell }, mention })}
        openVideo={createVideo} generationToast={generationToast} notifyImage={notifyImage} initialCell={modal.initialCell}
        commit={commitStory} flush={flushStory} close={()=>setModal(null)}/>
      : <Modal title="片段已被移除" close={()=>setModal(null)}>任务保留在原项目历史中。</Modal>)}
    {modal?.type === 'shotBoard' && modal.mode!=='edit' && <ShotBoard mode={modal.mode} clip={modal.clip} index={clipIndices.get(modal.clip.id)} project={project}
      close={() => setModal(null)} finish={(items, entries) => {
        if (!clips.includes(modal.clip)) throw Error('分镜已变化，请重新打开故事板');
        saveBoardItems(items, entries);
        setModal(null);
      }}/>}
    {videoDialog && <VideoDialog boardClips={boardClips} clip={videoDialog.clip} initialStory={videoDialog.story} index={videoDialog.index} assets={assets} presets={project.assetPrompts}
      clips={clips} job={videoDialogJob(records, videoDialog.clip)} control={control}
      busy={queue.revision < 0 || jobs.some(j => j.kind !== 'image' && (videoDialog.clip.regenerateId
        ? j.regenerateId === videoDialog.clip.regenerateId : j.clip === videoDialog.clip.id))}
      select={(clip, event, field) => {
        select(clip, event, field);
        setModal({ ...videoDialog, clip, index: clips.indexOf(clip) });
      }}
      hidden={!!modal.parentVideo} generationToast={generationToast} onMention={openMention}
      referenceTarget={videoDialog.referenceTarget} submit={submitVideo}
      close={submitted => {
        setModal(videoDialog.returnTo?.clip.id === videoDialog.clip.id ? videoDialog.returnTo : null);
        if (submitted) setSubmitted({ type: '视频' });
      }}/>}
    {detail?.type === 'preview' && <Modal title={detail.asset.name} close={closeDetail} className="mention-preview">
      {detail.asset.type === 'video' ? <video key={detail.asset.id} src={source(detail.asset.url)} autoPlay={detail.autoplay} controls playsInline/> : <img src={source(detail.asset.url)} alt={detail.asset.name}/>}
    </Modal>}
    {modal === 'export' && <ExportDialog notify={queue.notifications?.export !== false} range={range} project={project} exports={exports} close={() => setModal(null)}
      queued={jobs => {
        exports.receive(jobs);
        setModal(null);
        setTab(0);
        requestAnimationFrame(() => root.current?.querySelector('.export-history')?.scrollIntoView({ block: 'start' }));
      }} />}
    {modal === 'syncAspect' && <Modal title="同步导出比例？" close={() => setModal(null)}>
      <div>预览已切换为{playbackAspect || '自动（跟随项目分辨率）'}。同步后，成片尺寸将为 {w} × {h}。</div>
      <div className="bar">
        <Button className="secondary" onClick={() => setModal(null)}>仅更改预览</Button>
        <Button onClick={() => {
          if ((project.exportAspect || '') !== playbackAspect) update({ exportAspect: playbackAspect });
          setModal(null);
        }}>同步到导出</Button>
      </div>
    </Modal>}
    {modal?.type === 'deleteAssets' && <Modal title={'删除 ' + modal.ids.length + ' 项素材？'} close={() => setModal(null)}>
      <div>将从当前项目移除所选素材，同时清除对应的片段画面、提示词引用和音乐轨配乐。片段和时长会保留。时间线撤销无法恢复已删除的素材。</div>
      <div className="bar"><Button className="secondary" onClick={() => setModal(null)}>取消</Button>
        <Button className="danger" onClick={() => {
          sync(p => ({ ...p, ...removeAssets(p, modal.ids) }));
          modal.done();
          setModal(null);
        }}>确认删除</Button>
      </div>
    </Modal>}
    {detail?.type === 'audio' && <AudioPreview asset={detail} project={project} close={closeDetail} apply={id => {
      update(id ? assignVoice(project, detail.id, id) : { music: detail });
      closeDetail();
    }}/>}
  </div></PlaybackContext.Provider></ThumbnailBoard.Provider>;
}

function UnbindCanvasDialog({ close }) {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [failure, setFailure] = useState('');
  async function unbind() {
    setPending(true);
    setFailure('');
    try { await unbindLibTVCanvas(); setDone(true); }
    catch (e) { setFailure(e.message); }
    finally { setPending(false); }
  }
  return <Modal title="解除 LibTV 画布绑定" close={() => { if (!pending) close(); }}>
    {done ? <div role="status">已解除绑定。下次生成时，LibTV 会用当前账号新建画布。可以手动重试失败的片段。</div>
      : <>
        <div>共用此插件工作目录的所有项目都会解除本地画布、工作区和分组绑定。云端画布和已生成的素材会保留。</div>
        <small>下次生成将使用当前 LibTV 账号新建画布。解绑不会自动重试或扣费。</small>
        {failure && <div className="danger" role="alert">{failure}</div>}
      </>}
    <div className="bar">
      <Button className="secondary" disabled={pending} onClick={close}>{done ? '完成' : '取消'}</Button>
      {!done && <Button className="primary" disabled={pending} onClick={unbind}>{pending ? '解绑中…' : '确认解绑'}</Button>}
    </div>
  </Modal>;
}

function ImportDialog({ close, ...props }) {
  const [imported, setImported] = useState(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  if (imported) return <NewProject {...props} imported={imported} close={close}/>;
  return <Modal title="导入分镜 JSON" close={() => { if (!pending) close(); }}>
    <div className="bar">
      <label className="file">选择文件<input hidden type="file" accept=".json,application/json" onChange={e => {
        if (e.target.files[0]) { setFile(e.target.files[0]); setFailure(''); }
        e.target.value = '';
      }} /></label>
      <button onClick={() => { setFile(null); setFailure(''); setText(JSON.stringify(blank, null, 2)); }}>空白项目</button>
    </div>
    {file ? <div className="bar"><strong>{file.name}</strong><Button icon="close" title="移除文件" onClick={() => setFile(null)}/></div>
      : <textarea rows="12" placeholder="在这里粘贴 JSON…" value={text} onChange={e => setText(e.target.value)} />}
    <small>导入会创建独立项目。当前分镜会保留在「历史项目」中。</small>
    {failure && <p className="danger">{failure}</p>}
    <div className="bar"><div className="spacer"/><button disabled={pending} onClick={close}>取消</button>
      <button className="primary" disabled={pending || (!file && !text.trim())} onClick={async () => {
        setPending(true);
        try {
          const raw = JSON.parse((file ? await file.text() : text).trim());
          setImported({ raw, preview: normalize(raw) });
        }
        catch (e) { setFailure(e.message); setPending(false); }
      }}>{pending ? '读取中…' : '下一步'}</button></div>
  </Modal>;
}

function ExportDialog({ notify, range, project, exports, queued, close }) {
  const [archive, setArchive] = useState(!project.clips.length);
  const [referencedOnly, setReferencedOnly] = useState(false);
  const [packing, setPacking] = useState('');
  const items = archiveAssets(project, referencedOnly);
  const [selectedOnly, setSelectedOnly] = useState(!!range);
  const duration = selectedOnly ? range.stop - range.start : end(project.clips.at(-1));
  const [subtitles, burn] = useState(project.tracks.subtitles);
  const [music, mix] = useState(project.tracks.music && !!project.music);
  const [progress, setProgress] = useState(null);
  const [browser, setBrowser] = useState(false);
  const ffmpeg = !browser && exports.ready;
  const [stage, setStage] = useState('');
  const [failure, setFailure] = useState('');
  const controller = useRef(null);
  const submitting = progress !== null && stage === '正在加入导出队列';
  useEffect(() => () => controller.current?.abort(), []);
  async function start() {
    controller.current = new AbortController();
    setProgress(0);
    setFailure('');
    setStage('');
    try {
      const jobs = await exportMovie(project, { subtitles, music, ffmpeg, range: selectedOnly ? range : null }, setProgress, controller.current.signal, setStage);
      if (jobs) queued(jobs);
      else {
        if (notify) void notifyCompletion('export', project.title);
        close();
      }
    } catch (e) { setFailure(e.message); setProgress(null); }
  }
  async function saveArchive() {
    setFailure('');
    try {
      await downloadAssets(items, setPacking, project.title, project);
      close();
    } catch (e) {
      setFailure('导出压缩包失败 · ' + e.message);
      setPacking('');
    }
  }
  return <Modal title="导出" close={() => { if (!submitting && !packing) close(); }}>
    <div className="tabs" role="tablist" aria-label="导出方式">
      {['导出视频', '导出压缩包'].map((label, i) =>
        <button key={label} role="tab" aria-selected={archive === !!i} className={archive === !!i ? 'active' : ''}
          disabled={progress !== null || !!packing || (!i && !project.clips.length)}
          onClick={() => { setArchive(!!i); setFailure(''); }}>{label}</button>)}
    </div>
    <strong>{project.title}</strong>
    {archive ? <>
      <small>完整项目 JSON · {project.clips.length} 个片段 · {items.length} 份素材</small>
      <label><input type="checkbox" disabled={!!packing} checked={referencedOnly}
        onChange={e => { setReferencedOnly(e.target.checked); setFailure(''); }} />只导出引用的素材</label>
      <small>引用包括全部片段的画面、参考素材和配乐。项目 JSON 保留原素材地址和包内路径。</small>
      {failure && <p className="danger">{failure}</p>}
      {packing && <Loader/>}
      <Button className="primary" icon="download" disabled={!!packing} onClick={saveArchive}>{packing || '下载压缩包'}</Button>
    </> : <>
    <small>{project.exportAspect || '自动'}　·　{exportSize(project).join(' × ')}　·　{timecode(duration)}　·　{ffmpeg === null ? '检测导出方式…' : ffmpeg ? 'FFmpeg 后台导出 · MP4' : '浏览器录制 · MP4 / WebM'}</small>
    {exports.error && <small className="danger">后台导出不可用 · {exports.error}</small>}
    {!project.tracks.video && <small>视频轨已隐藏，导出画面为黑底。</small>}
    {progress === null ? <>
      {range && <label><input type="checkbox" checked={selectedOnly} onChange={e => setSelectedOnly(e.target.checked)} />仅导出选区 {timecode(range.start)} – {timecode(range.stop)}</label>}
      {exports.ready && <label><input type="checkbox" checked={browser} onChange={e => setBrowser(e.target.checked)}/>使用浏览器实时录制</label>}
      <label><input type="checkbox" checked={subtitles} onChange={e => burn(e.target.checked)} />烧录字幕</label>
      <label><input type="checkbox" disabled={!project.music} checked={music} onChange={e => mix(e.target.checked)} />包含音乐{!project.music && '（未上传）'}</label>
      {failure && <p className="danger">{failure}</p>}
      <Button className="primary" icon="export" disabled={ffmpeg === null} onClick={start}>{ffmpeg ? '加入导出队列' : '开始导出'}</Button>
    </> : <>
      {ffmpeg ? <Loader/> : <progress value={progress} max="100"/>}
      <small>{ffmpeg ? stage || '准备导出…' : '正在实时合成 ' + progress + '% · 请保持页面在前台'}</small>
      {ffmpeg && <small>请等待入队完成后再关闭应用。</small>}
      <button disabled={submitting} onClick={close}>取消导出</button>
    </>}
    </>}
  </Modal>;
}
