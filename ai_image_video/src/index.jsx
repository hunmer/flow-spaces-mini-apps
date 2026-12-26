import { useState, useCallback, useEffect, useRef } from 'react';
import { loadWorkflowModels, readVisibleModels } from './utils/providers';
import LeftPanel from './components/LeftPanel';
import RightPanel from './components/RightPanel';
import useGeneration from './hooks/useGeneration';
import useUI from './hooks/useUI';

export default function App() {
  const [account, setAccount] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const user = await window.AgentSpacesAPI.getCurrentUser();
        if (!active) return;
        if (!user?.id || user.role === 'guest') return setError('请先登录后使用 AI 创作');
        if (!window.AgentSpaces?.invokeService) return setError('请在工作区打开 AI 创作，分享页不支持生成任务');
        setAccount(user);
      } catch {
        if (active) setError('无法读取登录账号，请检查连接或更新宿主');
      }
    }
    load();
    return () => { active = false; };
  }, [attempt]);
  if (error) return <p role="alert">{error} <button onClick={() => { setError(''); setAttempt(n => n + 1); }}>重试</button></p>;
  if (!account) return <p>正在读取登录账号…</p>;
  return <Studio creatorName={account.id} />;
}

// 沿用历史数据中的 creatorName 字段，新任务始终写入账号 ID。
function Studio({ creatorName }) {
  const UI = useUI();

  const [modelsByMode, setModelsByMode] = useState(null);
  const [visibleModels, setVisibleModels] = useState([]);
  const [modelError, setModelError] = useState('');
  const requestId = useRef(0);
  const refreshModels = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const modes = await loadWorkflowModels();
      if (id !== requestId.current) return;
      setModelsByMode(modes);
      setVisibleModels(readVisibleModels(modes));
      setModelError('');
    } catch (err) {
      if (id === requestId.current) setModelError(err.message);
    }
  }, []);
  useEffect(() => { if (UI) refreshModels(); }, [UI, refreshModels]);

  const { error, taskQueue, generate, retryTask, dismissTask, clearResults, removeResult } =
    useGeneration(creatorName, modelsByMode);
  const [preset, setPreset] = useState(null);
  const leftPanelApiRef = useRef(null);

  // 右侧卡片"二次创作"菜单 → 切换左侧模式并把当前媒体预填为输入源
  const handleUseAsSource = useCallback((item, mode) => {
    setPreset({ seq: Date.now(), item, mode });
  }, []);

  const handleLeftPanelReady = useCallback((api) => {
    leftPanelApiRef.current = api;
  }, []);

  // ====== Agent 广播事件监听 ======
  // api.js 中的 switch_mode / set_form / trigger_generate / use_as_source /
  // delete_result / clear_history 通过 broadcast 通知前端，这里转发到 LeftPanel 的
  // imperative API 或 useGeneration 的对应方法。
  useEffect(() => {
    const AS = window.AgentSpaces;
    if (!AS?.onTaskEvent) return;

    const unsubscribe = AS.onTaskEvent((event, data) => {
      const api = leftPanelApiRef.current;
      switch (event) {
        case 'miniApp.switchMode': {
          api?.switchMode?.(data?.mode);
          break;
        }
        case 'miniApp.setForm': {
          api?.applyFormPatch?.(data || {});
          break;
        }
        case 'miniApp.triggerGenerate': {
          // 等下一帧确保 setForm 的 setState 已应用
          setTimeout(() => leftPanelApiRef.current?.submit?.(), 0);
          break;
        }
        case 'miniApp.useAsSource': {
          if (data?.mode && data?.source) {
            setPreset({
              seq: Date.now(),
              kind: 'useAsSource',
              mode: data.mode,
              item: {
                type: data.source.type,
                url: data.source.url,
                title: data.source.title,
                group: data.source.group,
                prompt: data.source.prompt || '',
                provider: data.source.provider,
                model: data.source.model,
                ratio: data.source.ratio,
              },
            });
          }
          break;
        }
        case 'miniApp.deleteResult': {
          if (data?.id) removeResult?.(data.id);
          break;
        }
        case 'miniApp.clearHistory': {
          clearResults?.();
          break;
        }
        case 'miniApp.clientRequest': {
          // 服务端 toolcall 通过 ctx.requestClient 读取客户端状态
          if (data?.type === 'workflowModels') {
            const models = Object.fromEntries(Object.entries(modelsByMode || {}).map(([mode, ids]) =>
              [mode, ids.filter(id => visibleModels.includes(id))]));
            AS.respondClientRequest(data.requestId, { models, mode: api?.getMode() });
          } else if (data?.type === 'history') {
            const respond = AS.respondClientRequest;
            if (!respond) return;
            AS.invokeService('list_results', { offset: data.offset, limit: data.limit })
              .then(page => respond(data.requestId, {
                updatedAt: new Date().toISOString(), count: page.total, items: page.items,
              }))
              .catch(err => respond(data.requestId, null, false, err?.message || String(err)));
          }
          break;
        }
        default:
          break;
      }
    });

    return () => {
      try { unsubscribe(); } catch {}
    };
  }, [removeResult, clearResults, modelsByMode, visibleModels]);

  if (!UI) return null;

  const {
    ResizablePanelGroup, ResizablePanel, ResizableHandle,
    Card, CardContent,
  } = UI;

  return (
    <div style={styles.root}>
      <ResizablePanelGroup direction="horizontal" style={styles.panelGroup}>
        {/* ====== 左侧表单面板 ====== */}
        <ResizablePanel id="left-form" defaultSize="32%" minSize="25%" maxSize="45%">
          <Card style={styles.leftCard}>
            <CardContent style={styles.leftContent}>
              {modelsByMode ? <LeftPanel
                modelsByMode={modelsByMode}
                visibleModels={visibleModels}
                onGenerate={generate}
                taskQueue={taskQueue}
                error={error}
                preset={preset}
                onReady={handleLeftPanelReady}
              /> : modelError ? <div role="alert">{modelError} <button onClick={refreshModels}>重试</button></div> : <p>正在读取工作流模型…</p>}
            </CardContent>
          </Card>
        </ResizablePanel>

        {/* ====== 分割线 ====== */}
        <ResizableHandle style={styles.handle} />

        {/* ====== 右侧结果面板 ====== */}
        <ResizablePanel id="right-results" defaultSize="50%" minSize="40%">
          <Card style={styles.rightCard}>
            <CardContent style={styles.rightContent}>
              <RightPanel
                modelsByMode={modelsByMode}
                refreshModels={refreshModels}
                modelError={modelError}
                creatorName={creatorName}
                visibleModels={visibleModels}
                onModelsChange={setVisibleModels}
                retryTask={retryTask}
                dismissTask={dismissTask}
                taskQueue={taskQueue}
                onClear={clearResults}
                onDelete={removeResult}
                onUseAsSource={handleUseAsSource}
              />
            </CardContent>
          </Card>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

const styles = {
  root: {
    width: '100%',
    height: '100%',
    backgroundColor: '#f0f2f5',
    boxSizing: 'border-box',
    overflow: 'hidden',
  },
  panelGroup: {
    height: '100%',
    borderRadius: '12px',
    overflow: 'hidden',
  },
  leftCard: {
    height: '100%',
    borderRadius: '12px 0 0 12px',
    borderRight: 'none',
    overflow: 'hidden',
  },
  leftContent: {
    padding: '16px',
    height: '100%',
    boxSizing: 'border-box',
    overflow: 'hidden',
  },
  handle: {
    width: '2px',
    backgroundColor: '#e2e8f0',
  },
  rightCard: {
    height: '100%',
    borderRadius: '0 12px 12px 0',
    borderLeft: 'none',
    overflow: 'hidden',
  },
  rightContent: {
    padding: '16px',
    height: '100%',
    boxSizing: 'border-box',
    overflow: 'hidden',
  },
};
