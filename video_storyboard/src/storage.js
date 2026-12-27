import { normalize } from './model.js';

export const blank = { title: '新项目', resolution: '1920x1080', assets: [], clips: [] };
export const config = 'storyboard.json';

// 只使用宿主的应用路径区分安装实例，地址中的临时访问参数不写入浏览器缓存。
export function storageKey(api) {
  const scope = api?.dataFileUrl?.(config)?.split('?')[0] || 'default';
  return 'video_storyboard:' + scope + ':' + config;
}

function restore(raw) {
  return { ...normalize(raw), boardId: raw.boardId || 'original' };
}

export async function loadProject(api, key) {
  try {
    const json = window.localStorage.getItem(key);
    if (json) return restore(JSON.parse(json));
  } catch {
    // 损坏的缓存或禁用本地存储时，仍可打开宿主保存的项目。
  }
  return restore(await api?.readConfigJson(config) || blank);
}

export function cacheProject(key, project) {
  try {
    window.localStorage.setItem(key, JSON.stringify(project));
    return true;
  } catch {
    // 写入超额时避免旧缓存遮住宿主保存的新项目。
    try { window.localStorage.removeItem(key); } catch {}
    return false;
  }
}
