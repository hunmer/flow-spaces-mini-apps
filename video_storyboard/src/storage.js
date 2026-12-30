import { end, normalize, uid } from './model.js';
import { fillEmptySubtitles } from './shotTimes.js';
import { videoFileInfo } from './media.js';
import { boardDirectory, previewDirectory } from './filmstrip.js';

export const blank = { title: '新项目', resolution: '1920x1080', assets: [], clips: [] };

export function syncProjectUrl(boardId, host = window) {
  const url = new URL(host.location.href);
  if (boardId) url.searchParams.set('boardId', boardId);
  else url.searchParams.delete('boardId');
  if (url.href !== host.location.href) host.history.replaceState(host.history.state, '', url.href);
}

export function projectShareUrl(boardId, href = window.location.href) {
  const current = new URL(href);
  const pathId = current.pathname.match(/^\/mini-apps(?:-preview)?\/([^/]+)/)?.[1];
  const url = new URL('/mini-apps-preview', current);
  url.searchParams.set('id', current.searchParams.get('id') || (pathId && decodeURIComponent(pathId)) || 'video_storyboard');
  url.searchParams.set('boardId', boardId);
  return url.href;
}

export async function openProjectFolder(boardId, host = window) {
  const api = host.AgentSpaces;
  if (!host.electronAPI?.isElectron || !api?.revealAbsolutePath) throw Error('请使用支持打开文件夹的桌面端');
  const folder = await api.invokeService('ensureStoryboardDirectory', { directory: boardDirectory(boardId) });
  await api.revealAbsolutePath(folder);
}

function base64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// 宿主数据库 API 只访问当前 miniapp 的 data/db/storyboards.sqlite。
// boardId 也是生成队列的关联键，切换或重新打开项目时不能重新分配。
export function projectStore(api, creatorId) {
  const db = api.db('storyboards');
  const drafts = new Map();
  const decode = row => ({ ...normalize(JSON.parse(row.body)), boardId: row.id });

  async function copyProjectInfo({ boardId, title, resolution, clips, assets }) {
    // 从当前 SQLite 连接定位宿主数据，兼容安装目录和关联的本地目录。
    const { file } = await db.get('PRAGMA database_list');
    const root = file?.match(/^(.*[\\/])data[\\/]db[\\/]storyboards\.sqlite$/i)?.[1] || '';
    const path = relative => root + relative.replaceAll('/', root.endsWith('\\') ? '\\' : '/');
    const lines = [
      '项目标题：' + (title || '未命名项目'),
      '项目 ID（boardId）：' + boardId,
      '分辨率：' + resolution + '，总时长：' + end(clips.at(-1)) + ' 秒',
      '片段：' + clips.length + '，素材：' + assets.length,
      '本地数据库：' + (file || 'data/db/storyboards.sqlite'),
      drafts.has(boardId) ? '保存状态：临时草稿，尚未入库' : '数据表：projects（id 为项目 ID，body 为分镜 JSON）',
      '视频封面：' + path('data/' + boardDirectory(boardId) + '/cover.webp'),
      '生成素材目录：' + path('data/' + boardDirectory(boardId) + '/assets'),
      '预览缓存目录：' + path('data/' + previewDirectory(boardId)),
      '生成队列：' + path('configs/generation-queue.json'),
    ];
    await api.copyText(lines.join('\n'));
  }

  async function uploadCover(boardId, file) {
    if (!file.size || file.size > 36 * 1024 * 1024) throw Error('请选择不超过 36 MB 的非空图片');
    return api.invokeService('uploadCover', { boardId, data: await base64(file) });
  }

  async function saveClipVideo(boardId, clipId, file) {
    const ext = file.name.match(/\.(mp4|webm|mov|m4v)$/i)?.[1].toLowerCase();
    if (!ext || !file.size) throw Error('请选择非空的 MP4、WebM、MOV 或 M4V 视频');
    const info = await videoFileInfo(file);
    const directory = boardDirectory(boardId) + '/assets';
    const uploadId = uid();
    // 宿主 JSON 请求限制 50 MB，逐块编码以限制内存占用。
    const chunk = 8 * 1024 * 1024;
    let saved;
    try {
      for (let offset = 0; offset < file.size; offset += chunk) {
        const data = await base64(file.slice(offset, offset + chunk));
        saved = await api.invokeService('saveClipVideoChunk', { directory, uploadId, offset, size: file.size, ext, data });
      }
      if (!saved?.url || !saved.id) throw Error('未收到成片保存结果');
    } catch (e) {
      await api.deleteDataFile(directory + '/' + uploadId + '.part').catch(() => {});
      throw e;
    }
    return { ...saved, ...info, type: 'video', name: file.name, uploadedClipId: clipId, generatedAt: saved.generatedAt ?? Date.now(), generated: false };
  }

  async function save(project, legacy = false, includeDraft = false) {
    const { boardId, title, clips, assets, resolution } = project;
    if (!boardId) throw Error('缺少分镜项目 ID');
    if (!includeDraft && !clips.length && drafts.has(boardId)) {
      drafts.set(boardId, project);
      return;
    }
    // opened 是打开顺序。后台保存不会抢走用户最近打开的项目。
    // 仅首次入库记录归属，修改和重新打开不会改变创建人，旧配置迁移不推断归属。
    const now = Date.now();
    await db.run(`INSERT INTO projects (id, title, resolution, clipCount, assetCount, duration, updatedAt, body, createdBy, createdAt, opened)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(opened), 0) + 1 FROM projects))
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, resolution=excluded.resolution,
        clipCount=excluded.clipCount, assetCount=excluded.assetCount, duration=excluded.duration,
        updatedAt=excluded.updatedAt, body=excluded.body`,
      [boardId, title, resolution, clips.length, assets.length, end(clips.at(-1)), now, JSON.stringify(project),
        legacy ? null : creatorId || null, legacy ? null : now]);
    drafts.delete(boardId);
  }

  async function start(restore = true, boardId) {
    await db.exec(`CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, resolution TEXT NOT NULL, clipCount INTEGER NOT NULL,
      assetCount INTEGER NOT NULL, duration REAL NOT NULL, updatedAt INTEGER NOT NULL,
      body TEXT NOT NULL, opened INTEGER NOT NULL, createdBy TEXT, createdAt INTEGER
    )`);
    const columns = await db.all('PRAGMA table_info(projects)');
    for (const [name, type] of [['createdBy', 'TEXT'], ['createdAt', 'INTEGER']]) {
      if (columns.some(column => column.name === name)) continue;
      try { await db.exec(`ALTER TABLE projects ADD COLUMN ${name} ${type}`); }
      catch (e) {
        // 多窗口同时首次打开时，另一个窗口可能已完成升级。
        if (!(await db.all('PRAGMA table_info(projects)')).some(column => column.name === name)) throw e;
      }
    }
    await db.exec(`CREATE INDEX IF NOT EXISTS projects_recent ON projects(updatedAt DESC, opened DESC, id);
      CREATE INDEX IF NOT EXISTS projects_opened ON projects(opened);
      CREATE INDEX IF NOT EXISTS projects_creator ON projects(createdBy, createdAt);
      CREATE INDEX IF NOT EXISTS projects_created ON projects(createdAt)`);
    if (boardId) return open(boardId);
    if (!restore) return null;
    const row = await db.get('SELECT id, body FROM projects ORDER BY opened DESC LIMIT 1');
    if (row) return decode(row);
    const old = await api.readConfigJson('storyboard.json');
    if (!old) return create(blank);
    const migrated = { ...normalize(old), boardId: old.boardId || 'original' };
    await save(migrated, true);
    return migrated;
  }

  async function create(raw, defaultModel) {
    const project = { ...normalize(raw, defaultModel), boardId: uid() };
    // 仅在导入时补齐，重开项目时保留用户手动清空的字幕。
    project.clips = fillEmptySubtitles(project.clips);
    if (project.clips.length) await save(project);
    else drafts.set(project.boardId, project);
    return project;
  }

  async function read(id) {
    if (drafts.has(id)) return drafts.get(id);
    const row = await db.get('SELECT id, body FROM projects WHERE id = ?', [id]);
    if (!row) throw Error('未找到该项目，请刷新历史列表');
    return decode(row);
  }

  async function open(id) {
    const project = await read(id);
    if (drafts.has(id)) return project;
    await db.run('UPDATE projects SET opened = (SELECT MAX(opened) + 1 FROM projects) WHERE id = ?', [id]);
    return project;
  }

  async function tabs(ids) {
    if (!ids?.length) return [];
    const rows = await db.all(`SELECT id, title FROM projects WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    const byId = new Map(rows.map(row => [row.id, row]));
    return ids.map(id => drafts.has(id) ? { id, title: drafts.get(id).title } : byId.get(id)).filter(Boolean);
  }

  // 助手沿用完整摘要。历史窗口按页读取，不传输含内嵌素材的正文。
  async function list(query) {
    const fields = 'id, title, resolution, clipCount, assetCount, duration, updatedAt, createdBy, createdAt';
    const order = 'ORDER BY updatedAt DESC, opened DESC, id';
    if (!query) return db.all(`SELECT ${fields} FROM projects ${order}`);
    const { creator = ':me', title = '', from, to, modified, page = 1 } = query;
    const conditions = [], params = [];
    if (creator === ':unknown') conditions.push('createdBy IS NULL');
    else if (creator && creator !== ':all') {
      conditions.push('createdBy = ?');
      params.push(creator === ':me' ? creatorId || null : creator);
    }
    if (title.trim()) {
      conditions.push('instr(lower(title), lower(?)) > 0');
      params.push(title.trim());
    }
    const date = modified ? 'updatedAt' : 'createdAt';
    if (from && to && from > to) throw Error('开始日期不能晚于结束日期');
    if (from) {
      conditions.push(date + ' >= ?');
      params.push(new Date(from + 'T00:00:00').getTime());
    }
    if (to) {
      const after = new Date(to + 'T00:00:00');
      conditions.push(date + ' < ?');
      params.push(after.setDate(after.getDate() + 1));
    }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const size = 10;
    const [rows, count, creators] = await Promise.all([
      db.all(`SELECT ${fields} FROM projects ${where} ${order} LIMIT ? OFFSET ?`, [...params, size, (page - 1) * size]),
      db.get(`SELECT COUNT(*) AS total FROM projects ${where}`, params),
      query.loadCreators ? db.all('SELECT DISTINCT createdBy FROM projects ORDER BY createdBy') : undefined,
    ]);
    return { rows, creatorId, total: count.total, pages: Math.ceil(count.total / size),
      creators: creators?.map(row => row.createdBy ?? ':unknown') };
  }
  // 当前项目取打开弹窗时的快照，只传排序、分类字段，避免回传内嵌媒体或尚未保存的正文。
  async function assetPage(project, { all = true, type = 'all', oldest, creator = '', offset = 0 } = {}) {
    const { boardId = null, title, assets, assetPrompts, clips } = project || blank;
    const current = JSON.stringify({
      assets: assets.map(({ id, type, promptId, versionRootId, generatedAt }) => ({ id, type, promptId, versionRootId, generatedAt })),
      assetPrompts: assetPrompts?.map(({ id, type }) => ({ id, type })),
      clips: clips.map(({ sourceId }) => ({ sourceId })),
    });
    const owner = drafts.has(boardId) ? creatorId : null;
    const params = [owner, boardId, title, current, all ? 1 : 0, boardId, creator, creator];
    const catalog = `WITH boards AS (
        SELECT active.*, COALESCE(p.createdBy, ?) AS owner, p.createdAt
        FROM (SELECT ? AS id, ? AS title, ? AS body) active LEFT JOIN projects p ON p.id = active.id
        UNION ALL SELECT id, title, body, createdBy, createdAt FROM projects WHERE ? AND id IS NOT ?
      ), selected AS (
        SELECT * FROM boards WHERE ? = '' OR owner = ?
      ), presets AS MATERIALIZED (
        SELECT b.id AS boardId, p.value->>'id' AS promptId, p.value->>'type' AS kind
        FROM selected b, json_each(b.body, '$.assetPrompts') p
      ), media AS MATERIALIZED (
        SELECT b.id AS boardId, b.title, a.key AS position, a.value->>'id' AS id,
          a.value->>'type' AS type, a.value->>'promptId' AS promptId, a.value->>'versionRootId' AS root,
          a.value->>'generatedAt' AS stamp
        FROM selected b, json_each(b.body, '$.assets') a
      ), tagged AS (
        SELECT m.*, p.kind FROM media m
        LEFT JOIN media original ON original.boardId = m.boardId AND original.id = m.root AND original.type = m.type
        LEFT JOIN presets p ON p.boardId = m.boardId AND p.promptId = COALESCE(m.promptId, original.promptId)
          AND m.type = CASE WHEN p.kind = 'voice' THEN 'audio' ELSE 'image' END
      )`;
    const counts = { all: 0 };
    let creators;
    if (!offset) {
      const groups = await db.all(catalog + ' SELECT type, kind, COUNT(*) AS n FROM tagged GROUP BY type, kind', params);
      for (const { type, kind, n } of groups) {
        counts.all += n;
        counts[type] = (counts[type] || 0) + n;
        if (kind) counts[kind] = (counts[kind] || 0) + n;
      }
      if (all) creators = (await db.all('SELECT DISTINCT createdBy FROM projects WHERE createdBy IS NOT NULL ORDER BY createdBy')).map(r => r.createdBy);
    }
    // 分页前按项目聚拢，同名项目用 ID 区分。时间排序只影响项目内的资产。
    const order = `title COLLATE NOCASE, boardId, stamp ${oldest ? 'ASC' : 'DESC'} NULLS LAST, position`;
    // 只为本页出现的项目统计完整分布，类型筛选和翻页不改变项目总数。
    const rows = await db.all(catalog + `, page AS MATERIALIZED (
        SELECT * FROM tagged WHERE ? = 'all' OR type = ? OR kind = ?
        ORDER BY ${order} LIMIT 48 OFFSET ?
      ), assetStats AS (
        SELECT boardId, COUNT(*) AS assetCount, SUM(type = 'image') AS images,
          SUM(type = 'video') AS videos, SUM(type = 'audio') AS audios
        FROM media WHERE boardId IN (SELECT boardId FROM page) GROUP BY boardId
      ), clipStats AS (
        SELECT b.id AS boardId, COUNT(*) AS clipCount,
          COUNT(*) FILTER (WHERE m.type = 'video') AS videoClips,
          COUNT(*) FILTER (WHERE m.type = 'image') AS imageClips
        FROM selected b JOIN json_each(b.body, '$.clips') c
        LEFT JOIN media m ON m.boardId = b.id AND m.id = c.value->>'sourceId'
        WHERE b.id IN (SELECT boardId FROM page) GROUP BY b.id
      )
      SELECT page.*, p.owner AS createdBy, p.createdAt, assetCount, images, videos, audios,
        COALESCE(clipCount, 0) AS clipCount, COALESCE(videoClips, 0) AS videoClips, COALESCE(imageClips, 0) AS imageClips,
        json_extract(p.body, '$.assets[' || page.position || '].url') AS url,
        json_extract(p.body, '$.assets[' || page.position || '].name') AS name,
        json_extract(p.body, '$.assets[' || page.position || '].resolution') AS resolution,
        json_extract(p.body, '$.assets[' || page.position || '].uploadedClipId') AS uploadedClipId,
        json_extract(p.body, '$.assets[' || page.position || '].duration') AS duration
      FROM page JOIN selected p ON p.id = page.boardId
      JOIN assetStats USING (boardId) LEFT JOIN clipStats USING (boardId)
      ORDER BY page.${order}`, [...params, type, type, type, offset]);
    return { counts, creators, rows: rows.map(row => row.boardId === boardId ? { ...row, ...assets[row.position] } : row) };
  }
  return { start, create, read, open, save, list, tabs, drafts, copyProjectInfo, saveClipVideo, uploadCover, assetPage };
}
