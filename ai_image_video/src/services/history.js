// 历史正文只在服务端读取，客户端收到变更标记后重新查询。
const HISTORY_PATH = 'generation-history.json';
const KEYS = ['creatorName', 'group', 'ratio', 'model', 'date'];

function readHistory(ctx) {
  const rows = ctx.readConfig(HISTORY_PATH);
  if (!Array.isArray(rows)) return [];
  return ctx.sharedOwner ? rows.filter(item => item.creatorName === ctx.sharedOwner) : rows;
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

// ImgAPI 参考价（人民币分/张），https://www.imgapi.vip/pricing
const PRICES = new Map(Object.entries({
  'gpt-image-2.6': { '1k': 3 },
  'gpt-image-2.6-flare': { '1k': 10, '2k': 12, '4k': 15 },
  'gpt-image-2.6-sunburst': { '1k': 12, '2k': 15, '4k': 18 },
  'gpt-image-2.5': { '1k': 3, '2k': 8, '4k': 12 },
  'gpt-image-2.5-flare': { '1k': 10, '2k': 15, '4k': 17 },
  'gpt-image-2.5-sunburst': { '1k': 12, '2k': 16, '4k': 18 },
  'gpt-image-2': { '1k': 6, '2k': 10, '4k': 12 },
  'nano-banana-3': { '1k': 8, '2k': 10, '4k': 12 },
  'nano-banana-2.1': { '1k': 8, '2k': 10, '4k': 12 },
  'nano-banana-2': { '1k': 6, '2k': 8, '4k': 10 },
  'nano-banana-pro': { '1k': 12, '2k': 16, '4k': 20 },
  'seedream-5.5': { '1k': 18, '2k': 25, '1.5k': 20 },
  'seedream-5.0-pro': { '1k': 10, '2k': 12 },
}));

const referencePrices = Array.from(PRICES, ([model, rates]) => ({
  model,
  rates: Object.fromEntries(Object.entries(rates).map(([size, cents]) => [size, (cents / 100).toFixed(2)])),
}));

function price(model, resolution) {
  const rates = PRICES.get(String(model).split('+').pop());
  if (!rates) return null;
  // 旧记录缺少分辨率，使用默认 2K，只有一档的模型使用 1K。
  const size = resolution || (rates['2k'] ? '2k' : '1k');
  const cents = rates[String(size).toLowerCase()];
  return Number.isInteger(cents) ? cents : null;
}

const ARCHIVE_PATH = 'billing-archive.json';
function counters() {
  return { images: 0, costCents: 0, unpriced: 0, defaultSize: 0 };
}

function countImage(stats, item) {
  const cents = item.costCents === undefined ? price(item.model, item.resolution) : item.costCents;
  stats.images++;
  if (cents == null) stats.unpriced++;
  else {
    stats.costCents += cents;
    if (!item.resolution) stats.defaultSize++;
  }
}

// 删除作品不冲销消费，仅保留每天各创作者的合计。
function removeResults(ctx, remove) {
  const archive = ctx.readConfig(ARCHIVE_PATH) || {};
  const kept = (ctx.readConfig(HISTORY_PATH) || []).filter(item => {
    if (ctx.sharedOwner && item.creatorName !== ctx.sharedOwner) return true;
    if (!remove(item)) return true;
    const name = item.creatorName?.trim();
    if (name && item.type !== 'video') {
      const key = JSON.stringify([name, field(item, 'date')]);
      countImage(archive[key] ??= counters(), item);
    }
    return false;
  });
  ctx.writeConfig(ARCHIVE_PATH, archive);
  ctx.writeConfig(HISTORY_PATH, kept);
  return { ok: true };
}

const history = {
  get_billing_stats: ({ creatorName }, ctx) => {
    const name = creatorName?.trim();
    if (!name) throw new Error('缺少创作者账号 ID');
    const now = new Date();
    const date = field({ createdAt: now.toLocaleString('zh-CN') }, 'date');
    const today = counters();
    const total = counters();
    for (const [key, counts] of Object.entries(ctx.readConfig(ARCHIVE_PATH) || {})) {
      const [creator, day] = JSON.parse(key);
      if (creator !== name) continue;
      for (const metric of Object.keys(total)) {
        total[metric] += counts[metric];
        if (day === date) today[metric] += counts[metric];
      }
    }
    for (const item of readHistory(ctx)) {
      if (item.type === 'video' || item.creatorName?.trim() !== name) continue;
      countImage(total, item);
      if (field(item, 'date') === date) countImage(today, item);
    }
    for (const stats of [today, total]) stats.amount = '¥' + (stats.costCents / 100).toFixed(2);
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return { today, total, date, referencePrices, refreshAfterMs: midnight - now };
  },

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
    return removeResults(ctx, item =>
      item.type !== 'video' && selected.has(item.id) && matches(item, query));
  },

  // 追加生成结果（按 url 去重）
  // payload: { items: [{type, url}], mode, provider, prompt, title, group, creatorName, model, ratio, resolution, batchId, submittedAt }
  add_results: ({ items, mode, provider, prompt, title, group, creatorName, model, ratio, resolution, batchId, submittedAt, imageIndex, imageCount }, ctx) => {
    ctx.updateConfig(HISTORY_PATH, (prev) => {
      const list = Array.isArray(prev) ? prev : [];
      const existing = new Set(list.filter(r => r.creatorName === creatorName).map(r => r.url));
      const timestamp = Date.now();
      const fresh = (items || [])
        .filter((item) => {
          if (!item?.url || existing.has(item.url)) return false;
          existing.add(item.url);
          return true;
        })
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
          ...(item.type !== 'video' && { resolution, costCents: price(model, resolution) }),
          prompt,
          ...(title && { title }),
          group: typeof group === 'string' ? group.trim() : '',
          createdAt: new Date().toLocaleString('zh-CN'),
        }));
      return fresh.length ? [...fresh, ...list] : list;
    });
    return { ok: true };
  },

  // 清空全部历史
  clear_results: (_payload, ctx) => removeResults(ctx, () => true),

  remove_result: ({ id }, ctx) => removeResults(ctx, item => item.id === id),
};

export default {
  ...history,
  sharedHistory({ action, params }, ctx) {
    if (!ctx.user?.id || ctx.user.role === 'guest') throw Error('请先登录');
    if (!['list_results', 'select_images', 'download_images', 'remove_images', 'remove_result',
      'clear_results', 'get_billing_stats'].includes(action)) throw Error('不支持该操作');
    return history[action]({ ...params, creatorName: ctx.user.id }, { ...ctx, sharedOwner: ctx.user.id });
  },
};
