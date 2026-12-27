import { useState, useEffect, useRef } from 'react';
import { end, mergeVideos, normalize, number, timecode, uid } from './model.js';
import { download, exportMovie, prepareVideo, preview, upload } from './media.js';
import { sample, source } from './sample.js';
import { Button, Icon, Modal } from './ui.jsx';
import { Inspector, Library } from './Panels.jsx';
import Timeline from './Timeline.jsx';
import styles from './styles.js';

const config = 'storyboard.json';
export default function App() {
  const [initial, setInitial] = useState(null);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const saved = await window.AgentSpaces?.readConfigJson(config);
        if (live) setInitial({ ...normalize(saved || sample), boardId: saved?.boardId || 'original' });
      } catch (e) { if (live) setFailure(e.message); }
    }
    load();
    return () => { live = false; };
  }, []);
  if (!initial) return <p>{failure ? '无法读取项目，请刷新后重试 · ' + failure : '正在载入分镜…'}</p>;
  return <Studio initial={initial} />;
}

function Studio({ initial }) {
  const [project, setProject] = useState(initial);
  const [saved, setSaved] = useState('');
  const [selectedId, setSelected] = useState(initial.clips[0]?.id);
  const [tab, setTab] = useState(initial.clips.length ? 1 : 0);
  const [time, setTime] = useState(initial.clips[0]?.start || 0);
  const [playing, setPlaying] = useState(false);
  const [queue, setQueue] = useState({ revision: -1, jobs: [] });
  const [preparing, setPreparing] = useState([]);
  const records = queue.jobs.filter(job => job.boardId === project.boardId);
  const failures = records.filter(job => job.status === 'failed');
  const jobs = [...records.filter(job => ['running', 'queued'].includes(job.status)),
    ...preparing.filter(job => !records.some(j => j.id === job.id))];
  const [message, error] = useState('');
  const [modal, setModal] = useState(null);
  const [uploading, setUploading] = useState(false);
  const saveQueue = useRef(Promise.resolve());
  const input = useRef(null), audio = useRef(null), screen = useRef(null);
  const cache = useRef({ ticket: 0 });
  const { assets, clips } = project;
  const total = end(clips.at(-1));
  const selected = clips.find(c => c.id === selectedId);
  const current = clips.find(c => time >= c.start && time < end(c)) || (time >= total ? clips.at(-1) : null);
  const asset = assets.find(a => a.id === current?.sourceId);
  const [w, h] = project.resolution.split('x').map(Number);
  const update = patch => setProject(prev => ({ ...prev, ...patch }));
  const pause = () => setPlaying(false);
  function seek(t) { pause(); setTime(t); }
  function select(clip) {
    setSelected(clip?.id);
    if (clip) { setTab(1); seek(clip.start); }
  }
  function open(value) { pause(); setModal(value); }
  function importProject(raw) {
    const next = { ...normalize(raw), boardId: uid() };
    setProject(next);
    select(next.clips[0]);
    if (!next.clips.length) { setTab(0); seek(0); }
    setModal(null);
    error('');
  }

  function receive(snapshot) {
    if (snapshot) setQueue(prev => snapshot.revision > prev.revision ? snapshot : prev);
  }
  async function refreshQueue() {
    try { receive(await window.AgentSpaces.invokeService('videoQueue')); }
    catch (e) { error('读取后台队列失败 · ' + e.message); }
  }
  useEffect(() => {
    const off = window.AgentSpaces?.onConfigChanged?.((path, snapshot) => {
      if (path === 'generation-queue.json') receive(snapshot);
    });
    refreshQueue();
    window.addEventListener('focus', refreshQueue);
    return () => { off?.(); window.removeEventListener('focus', refreshQueue); };
  }, []);
  useEffect(() => {
    if (!jobs.length) return;
    const timer = setInterval(refreshQueue, 5000);
    return () => clearInterval(timer);
  }, [jobs.length]);
  useEffect(() => {
    setProject(p => mergeVideos(p, queue.jobs));
  }, [queue]);

  function persist(snapshot) {
    const write = saveQueue.current.then(() => window.AgentSpaces.writeConfigJson(config, snapshot));
    saveQueue.current = write.catch(() => {});
    return write;
  }
  useEffect(() => {
    if (project === initial || !window.AgentSpaces) return;
    setSaved('保存中');
    let active = true;
    const timer = setTimeout(() => {
      persist(project)
        .then(() => { if (active) setSaved('已保存'); })
        .catch(e => { if (active) { setSaved('保存失败'); error(e.message); } });
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [project]);

  useEffect(() => {
    if (time > total) seek(total);
    if (!playing) return;
    const start = performance.now() - time * 1000;
    const timer = setInterval(() => {
      const t = (performance.now() - start) / 1000;
      if (t >= total) seek(total);
      else setTime(t);
    }, 1000 / 30);
    return () => clearInterval(timer);
  }, [playing, total]);
  useEffect(() => {
    const state = cache.current;
    if (!asset) {
      state.ticket++;
      state.media?.pause?.();
      state.url = null;
    }
    preview(screen.current, asset, time - (current?.start || 0), current?.subtitle, playing, state)
      .catch(e => { pause(); error(e.message); });
  }, [time, playing, asset, current, w, h]);
  useEffect(() => () => { cache.current.ticket++; cache.current.media?.pause?.(); }, []);
  useEffect(() => {
    const bg = audio.current;
    if (!bg) return;
    if (playing) {
      bg.currentTime = time;
      bg.play().catch(e => { pause(); error(e.message); });
    } else bg.pause();
    return () => bg.pause();
  }, [playing, project.music]);

  function addFiles(music) {
    input.current.accept = music ? 'audio/*' : 'image/*,video/*';
    input.current.multiple = !music;
    input.current.click();
  }
  async function handleFiles(event) {
    const files = Array.from(event.target.files);
    const music = !event.target.multiple;
    event.target.value = '';
    if (!files.length) return;
    setUploading(true);
    try {
      const items = await Promise.all(files.map(upload));
      if (music) update({ music: { name: items[0].name, url: items[0].url } });
      else setProject(p => ({ ...p, assets: [...items, ...p.assets] }));
    } catch (e) { error(e.message); }
    finally { setUploading(false); }
  }
  function onInfo(id, info) {
    setProject(p => {
      const match = p.assets.find(a => a.id === id);
      if (!match || !info.resolution || (info.resolution === match.resolution && info.duration === match.duration)) return p;
      return { ...p, assets: p.assets.map(a => a.id === id ? { ...a, ...info } : a) };
    });
  }
  async function submit(clip, i) {
    const job = { id: uid(), boardId: project.boardId, clip: clip.id, sourceId: clip.sourceId,
      name: '片段 ' + number(i), refs: clip.assetIds, status: 'preparing' };
    setPreparing(prev => [...prev, job]);
    try {
      // 入队前写入当前分镜并上传本地素材。服务端确认后不再依赖页面。
      const [input] = await Promise.all([prepareVideo(clip, assets), persist(project)]);
      receive(await window.AgentSpaces.invokeService('enqueueVideo', { ...job, input }));
    } catch (e) {
      error(job.name + ' · ' + e.message);
      refreshQueue();
    } finally {
      setPreparing(prev => prev.filter(j => j.id !== job.id));
    }
  }
  async function dismiss(id) {
    try { receive(await window.AgentSpaces.invokeService('dismissVideoError', { id })); }
    catch (e) { error(e.message); }
  }
  const json = () => download(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), project.title + '.json');
  return <div className="vs-app">
    <style>{styles}</style>
    <input hidden ref={input} type="file" onChange={handleFiles} />
    {project.music && <audio ref={audio} src={project.music.url} preload="auto" />}
    <header>
      <div className="brand"><Icon name="board" size={21}/></div><strong>视频分镜</strong>
      <span className="title">{project.title}</span>
      <small>{uploading ? '正在上传…' : saved}</small>
      <div className="spacer" />
      <Button title="下载项目 JSON" icon="download" onClick={json} />
      <Button className="secondary" disabled={!!jobs.length || uploading || queue.revision < 0} icon="import" onClick={() => open('import')}>导入 JSON</Button>
      <Button className="primary" disabled={!clips.length} icon="export" onClick={() => open('export')}>导出</Button>
    </header>
    <main>
      <Library {...{ project, selected, jobs, failures, dismiss, onInfo, select }} upload={() => addFiles(false)}
        useAsset={a => selected ? update({ clips: clips.map(c => c === selected ? { ...c, sourceId: a.id } : c) }) : open(a)} />
      <section className="middle">
        <div className="viewer">
          <div className="stage">
            <canvas ref={screen} width={w} height={h} style={{ aspectRatio: w + '/' + h }} />
            {!asset && <span>{current ? '点击左侧素材设置画面，或生成视频' : '暂无画面'}</span>}
          </div>
          <div className="controls">
            <div className="counter">{timecode(time)}<small> / {timecode(total)}</small></div>
            <Button title="上一片段" icon="back" onClick={() => seek(clips.findLast(c => c.start < time - .05)?.start || 0)} />
            <Button className="play" title={playing ? '暂停' : '播放'} icon={playing ? 'pause' : 'play'} disabled={!total}
              onClick={() => { if (time >= total) setTime(0); setPlaying(!playing); }} />
            <Button title="下一片段" icon="next" onClick={() => seek(clips.find(c => c.start > time + .01)?.start ?? total)} />
            <div className="expand"><small>{w} × {h}</small><Button title="全屏" icon="expand" onClick={e => {
              if (document.fullscreenElement) document.exitFullscreen();
              else e.currentTarget.closest('.viewer').requestFullscreen();
            }} /></div>
          </div>
        </div>
        <Timeline {...{ project, update, time, seek, select, pause }} selected={selectedId} music={() => addFiles(true)} />
      </section>
      <Inspector {...{ project, selected, tab, setTab, update, error, submit, select }} busy={queue.revision < 0 || jobs.some(j => j.clip === selectedId)} />
    </main>
    {message && <div role="alert" className="notice">{message}<Button title="关闭" icon="close" onClick={() => error('')} /></div>}
    {modal === 'import' && <ImportDialog close={() => setModal(null)} apply={importProject} />}
    {modal === 'export' && <ExportDialog project={project} close={() => setModal(null)} />}
    {modal?.url && <Modal title={modal.name} close={() => setModal(null)}>
      {modal.type === 'image' ? <img src={source(modal.url)} alt={modal.name}/> : <video src={modal.url} controls/>}
    </Modal>}
  </div>;
}

function ImportDialog({ close, apply }) {
  const [text, setText] = useState('');
  const [failure, setFailure] = useState('');
  return <Modal title="导入分镜 JSON" close={close}>
    <div className="bar">
      <label className="file">选择文件<input hidden type="file" accept=".json,application/json" onChange={async e => {
        const file = e.target.files[0];
        if (file) setText(await file.text());
      }} /></label>
      <button onClick={() => setText(JSON.stringify(sample, null, 2))}>填入示例</button>
      <button onClick={() => setText(JSON.stringify({ title:'新项目', resolution:'1920x1080', assets:[], clips:[] }, null, 2))}>空白项目</button>
    </div>
    <textarea rows="12" placeholder="在这里粘贴 JSON…" value={text} onChange={e => setText(e.target.value)} />
    <small>导入会替换当前项目及素材历史，可先下载项目 JSON 备份。</small>
    {failure && <p className="danger">{failure}</p>}
    <div className="bar"><div className="spacer"/><button onClick={close}>取消</button>
      <button className="primary" disabled={!text.trim()} onClick={() => {
        try { apply(JSON.parse(text)); } catch (e) { setFailure(e.message); }
      }}>导入项目</button></div>
  </Modal>;
}

function ExportDialog({ project, close }) {
  const [subtitles, burn] = useState(true);
  const [music, mix] = useState(!!project.music);
  const [progress, setProgress] = useState(null);
  const [failure, setFailure] = useState('');
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function start() {
    controller.current = new AbortController();
    setProgress(0);
    setFailure('');
    try {
      await exportMovie(project, { subtitles, music }, setProgress, controller.current.signal);
      close();
    } catch (e) { setFailure(e.message); setProgress(null); }
  }
  return <Modal title="导出视频" close={close}>
    <strong>{project.title}</strong>
    <small>{project.resolution}　·　{timecode(end(project.clips.at(-1)))}　·　MP4 / WebM</small>
    {progress === null ? <>
      <label><input type="checkbox" checked={subtitles} onChange={e => burn(e.target.checked)} />烧录字幕</label>
      <label><input type="checkbox" disabled={!project.music} checked={music} onChange={e => mix(e.target.checked)} />包含音乐{!project.music && '（未上传）'}</label>
      {failure && <p className="danger">{failure}</p>}
      <Button className="primary" icon="export" onClick={start}>开始导出</Button>
    </> : <><progress value={progress} max="100"/><small>正在实时合成 {progress}% · 请保持页面在前台</small><button onClick={close}>取消导出</button></>}
  </Modal>;
}
