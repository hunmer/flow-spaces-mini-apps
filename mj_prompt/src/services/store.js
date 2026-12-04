// 服务端 configs 单一写入方：历史（含收藏标记）与设置。
// 客户端只读 getConfig + onConfigChanged，写操作全部走 invokeService。

const HISTORY_PATH = 'history.json';
const SETTINGS_PATH = 'settings.json';
const MAX_HISTORY = 300;

function asArray(v) {
  return Array.isArray(v) ? v : [];
}

export default {
  // 复制成功后落历史：按完整提示词去重（顶到最前），收藏标记在重复复制时保留
  add_history: ({ item }, ctx) => {
    if (!item || !item.prompt) return { ok: false, message: 'item.prompt is required' };
    ctx.updateConfig(HISTORY_PATH, (prev) => {
      const list = asArray(prev);
      const old = list.find((x) => x && x.prompt === item.prompt);
      const favorite = item.favorite === true || old?.favorite === true;
      const rest = list.filter((x) => x && x.prompt !== item.prompt);
      return [{ ...item, favorite }, ...rest].slice(0, MAX_HISTORY);
    });
    return { ok: true };
  },

  // 收藏 / 取消收藏
  toggle_favorite: ({ id }, ctx) => {
    ctx.updateConfig(HISTORY_PATH, (prev) => asArray(prev).map((x) => (
      x && x.id === id ? { ...x, favorite: !x.favorite } : x
    )));
    return { ok: true };
  },

  remove_history: ({ id }, ctx) => {
    ctx.updateConfig(HISTORY_PATH, (prev) => asArray(prev).filter((x) => x && x.id !== id));
    return { ok: true };
  },

  clear_history: (_payload, ctx) => {
    ctx.writeConfig(HISTORY_PATH, []);
    return { ok: true };
  },

  // 设置增量合并
  save_settings: ({ settings }, ctx) => {
    ctx.updateConfig(SETTINGS_PATH, (prev) => ({ ...(prev && typeof prev === 'object' ? prev : {}), ...(settings || {}) }));
    return { ok: true };
  },

  // 当前表单快照（供 agent get_form_state 读取）。整表覆盖，不含 references 大对象
  save_current_form: ({ form }, ctx) => {
    ctx.writeConfig('current-form.json', {
      form: form && typeof form === 'object' ? form : {},
      updatedAt: new Date().toISOString(),
    });
    return { ok: true };
  },
};
