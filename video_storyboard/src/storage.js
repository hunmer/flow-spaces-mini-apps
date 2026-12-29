import { end, normalize, uid } from './model.js';
import { fillEmptySubtitles } from './shotTimes.js';
import { videoFileInfo } from './media.js';
import { boardDirectory, previewDirectory } from './filmstrip.js';

export const blank = { title: '新项目', resolution: '1920x1080', assets: [], clips: [] };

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

  async function start(restore = true) {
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
  return { start, create, read, open, save, list, tabs, drafts, copyProjectInfo, saveClipVideo, uploadCover };
}
