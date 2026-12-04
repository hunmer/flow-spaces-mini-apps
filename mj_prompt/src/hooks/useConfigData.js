// configs 内存快照与变更订阅：历史（含收藏）+ 设置
import { DEFAULT_SETTINGS } from '../utils/params';

const HISTORY_PATH = 'history.json';
const SETTINGS_PATH = 'settings.json';

function mergeSettings(value) {
  if (!value || typeof value !== 'object') return { ...DEFAULT_SETTINGS };
  return { ...DEFAULT_SETTINGS, ...value };
}

export function useConfigData() {
  const AS = window.AgentSpaces;

  const [history, setHistory] = React.useState([]);
  const [settings, setSettings] = React.useState(() => ({ ...DEFAULT_SETTINGS }));

  React.useEffect(() => {
    const initHistory = AS.getConfig?.(HISTORY_PATH);
    if (Array.isArray(initHistory)) setHistory(initHistory);
    setSettings(mergeSettings(AS.getConfig?.(SETTINGS_PATH)));

    const off = AS.onConfigChanged?.((path, value) => {
      if (path === HISTORY_PATH) setHistory(Array.isArray(value) ? value : []);
      if (path === SETTINGS_PATH) setSettings(mergeSettings(value));
    });
    return () => off?.();
  }, []);

  // 写入走服务端 service，onConfigChanged 自动回灌
  const saveSettings = React.useCallback((patch) => {
    AS.invokeService('save_settings', { settings: patch });
  }, [AS]);

  return { history, settings, saveSettings };
}
