import { useEffect, useRef, useState } from 'react';
import { Download, Loader } from '@flow-spaces/ui';

const fieldClass = 'w-full rounded border border-border bg-background px-2 py-1.5 text-xs';
const buttonClass = 'inline-flex items-center justify-center gap-1 rounded border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50';

async function invoke(name, payload = {}) {
  if (!window.AgentSpaces?.invokeService) throw new Error('服务调用能力不可用');
  return window.AgentSpaces.invokeService(name, payload);
}

/** 各节点只提供服务名称与文案，安装状态由服务端统一管理。 */
export default function LocalProgramSetup({
  statusService, installService, title = '本地程序', description,
  directoryPlaceholder = '例如 D:/LocalPrograms/MyProgram',
  readyLabel = '本地程序已就绪', installLabel = '安装并准备环境',
  disabled = false, onStatusChange,
}) {
  const [setup, setSetup] = useState({ status: 'checking' });
  const [installDir, setInstallDir] = useState('');
  const [pythonCommand, setPythonCommand] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const notify = useRef(onStatusChange);
  notify.current = onStatusChange;
  const lifecycle = useRef(null);
  const ready = setup.status === 'ready';
  const busy = submitting || setup.status === 'installing';

  useEffect(() => {
    const scope = { active: true, revision: 0 };
    lifecycle.current = scope;
    let timer;
    setSetup({ status: 'checking' });
    setInstallDir('');
    setPythonCommand('');
    setError('');
    setSubmitting(false);
    notify.current?.({ status: 'checking' });
    const refresh = async () => {
      const revision = scope.revision;
      let delay = 2000;
      try {
        if (scope.pending) return;
        const state = await invoke(statusService);
        if (!scope.active || revision !== scope.revision) return;
        setSetup(state);
        setInstallDir((value) => value || state.installDir || '');
        setError('');
        notify.current?.(state);
        if (state.status !== 'installing') delay = 15000;
      } catch (err) {
        if (!scope.active || revision !== scope.revision) return;
        const state = { status: 'error' };
        setSetup(state);
        setError(err?.message || '读取安装状态失败');
        notify.current?.(state);
      } finally {
        if (scope.active) timer = setTimeout(refresh, delay);
      }
    };
    refresh();
    return () => { scope.active = false; clearTimeout(timer); };
  }, [statusService, installService]);

  const install = async () => {
    if (!installDir.trim() || busy || disabled) return;
    const scope = lifecycle.current;
    if (!scope?.active) return;
    scope.revision += 1;
    scope.pending = true;
    setSubmitting(true);
    setError('');
    // 请求发出立即关闭业务入口，防止 ready 状态与重装请求竞争。
    const pending = { ...setup, status: 'installing', message: '正在启动安装…', progress: 0 };
    setSetup(pending);
    notify.current?.(pending);
    try {
      const state = await invoke(installService, { installDir: installDir.trim(), pythonCommand: pythonCommand.trim() || undefined });
      if (!scope.active) return;
      setSetup(state);
      notify.current?.(state);
    } catch (err) {
      if (!scope.active) return;
      const state = { ...setup, status: 'error' };
      setSetup(state);
      setError(err?.message || '安装失败');
      notify.current?.(state);
    } finally {
      scope.pending = false;
      if (scope.active) setSubmitting(false);
    }
  };

  return (
    <div className="nodrag nopan nowheel space-y-2 text-xs" aria-label={`${title}安装设置`}>
      <div className="flex items-center justify-between gap-2">
        <span className={ready ? 'text-emerald-500' : 'text-muted-foreground'}>
          {ready ? readyLabel : busy ? '正在准备本地环境…' : setup.status === 'checking' ? '正在检查安装状态…' : '首次使用需要安装'}
        </span>
        <button type="button" className="text-muted-foreground underline" onClick={() => setExpanded(!expanded)}>{expanded ? '收起设置' : '安装设置'}</button>
      </div>
      {(!ready || expanded) && (
        <div className="space-y-2 rounded border border-border p-2">
          {description && <p className="text-muted-foreground">{description}</p>}
          <label className="block space-y-1"><span>安装目录（绝对路径）</span>
            <input className={fieldClass} value={installDir} disabled={busy || disabled || setup.status === 'checking'} onChange={(event) => setInstallDir(event.target.value)} placeholder={directoryPlaceholder} />
          </label>
          <label className="block space-y-1"><span>Python 3 命令或可执行文件路径（可选）</span>
            <input className={fieldClass} value={pythonCommand} disabled={busy || disabled} onChange={(event) => setPythonCommand(event.target.value)} placeholder="留空：Windows 用 python，其他系统用 python3" />
          </label>
          <button type="button" className={buttonClass} disabled={busy || disabled || !installDir.trim() || setup.status === 'checking'} onClick={install}>
            {busy ? <Loader className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
            {busy ? '准备中' : setup.status === 'error' ? '重试安装' : ready ? '检查 / 安装到此目录' : installLabel}
          </button>
          {(busy || setup.message) && <p role="status" className="break-words text-muted-foreground">{setup.message || '正在启动安装…'}</p>}
          {busy && <progress className="h-2 w-full" aria-label="安装进度" max={100} value={setup.progress || 0} />}
          {setup.error && <p role="alert" className="break-words text-destructive">{setup.error}</p>}
          {ready && <p className="break-all text-muted-foreground">当前目录：{setup.installDir}</p>}
        </div>
      )}
      {error && <p role="alert" className="break-words text-destructive">{error}</p>}
    </div>
  );
}
