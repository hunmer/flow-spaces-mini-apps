// 历史正文只在服务端读取，客户端收到变更标记后重新查询。
const HISTORY_PATH = 'generation-history.json';
const KEYS = ['creatorName', 'ratio', 'model', 'date'];

function readHistory(ctx) {
  const rows = ctx.readConfig(HISTORY_PATH);
  return Array.isArray(rows) ? rows : [];
}

function field(item, key, ratios) {
  if (key === 'ratio') return item.ratio || ratios?.[item.id] || '';
  if (key !== 'date') return item[key] || '';
  const parts = String(item.createdAt || '').match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  return parts ? [parts[1], parts[2].padStart(2, '0'), parts[3].padStart(2, '0')].join('-') : '';
}

function matches(item, { filters, ratios }) {
  return KEYS.every(key => filters?.[key] == null || field(item, key, ratios) === filters[key]);
}

export default {
  list_results: (query = {}, ctx) => {
    const rows = readHistory(ctx);
    const offset = Math.max(0, Math.trunc(query.offset) || 0);
    const limit = Math.max(1, Math.min(50, Math.trunc(query.limit) || 24));
    const filtered = rows.filter(item => matches(item, query))
      .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
    const items = filtered.slice(offset, offset + limit).map(item => ({ ...item, date: field(item, 'date') }));
    const options = {};
    if (!offset) {
      for (const key of KEYS) {
        const values = [...new Set(rows.map(item => field(item, key, query.ratios)))].sort();
        options[key] = key === 'date' ? values.reverse() : values;
      }
    }
    return { items, total: rows.length, matched: filtered.length, options };
  },

  // 全选仅返回 ID，冻结选择范围，避免误删稍后生成的图片。
  select_images: (query, ctx) => readHistory(ctx)
    .filter(item => item.type !== 'video' && matches(item, query))
    .map(item => item.id),

  download_images: ({ ids }, ctx) => {
    const selected = new Set(ids.slice(0, 50));
    return readHistory(ctx)
      .filter(item => selected.has(item.id) && item.type !== 'video')
      .map(({ id, title, url, batchSize, batchIndex }) => ({ id, title, url, batchSize, batchIndex }));
  },

  remove_images: ({ ids, ...query }, ctx) => {
    const selected = new Set(ids);
    ctx.updateConfig(HISTORY_PATH, prev => (Array.isArray(prev) ? prev : []).filter(item =>
      item.type === 'video' || !selected.has(item.id) || !matches(item, query)
    ));
    return { ok: true };
  },

  // 追加生成结果（按 url 去重）
  // payload: { items: [{type, url}], mode, provider, prompt, title, creatorName, model, ratio, batchId, submittedAt }
  add_results: ({ items, mode, provider, prompt, title, creatorName, model, ratio, batchId, submittedAt, imageIndex, imageCount }, ctx) => {
    ctx.updateConfig(HISTORY_PATH, (prev) => {
      const list = Array.isArray(prev) ? prev : [];
      const existing = new Set(list.map((r) => r.url));
      const timestamp = Date.now();
      const fresh = (items || [])
        .filter((item) => item && item.url && !existing.has(item.url))
        .map((item, i, batch) => ({
          id: (batchId || timestamp) + '-' + i,
          batchId,
          submittedAt,
          batchIndex: imageCount > 1 ? imageIndex : i,
          batchSize: imageCount > 1 ? imageCount : batch.length,
          type: item.type,
          url: item.url,
          mode,
          provider,
          creatorName,
          model,
          ratio,
          prompt,
          ...(title && { title }),
          createdAt: new Date().toLocaleString('zh-CN'),
        }));
      return fresh.length ? [...fresh, ...list] : list;
    });
    return { ok: true };
  },

  // 清空全部历史
  clear_results: (_payload, ctx) => {
    ctx.writeConfig(HISTORY_PATH, []);
    return { ok: true };
  },

  // 删除单条结果。payload: { id }
  remove_result: ({ id }, ctx) => {
    ctx.updateConfig(HISTORY_PATH, (prev) =>
      (Array.isArray(prev) ? prev : []).filter((r) => r.id !== id),
    );
    return { ok: true };
  },
};
