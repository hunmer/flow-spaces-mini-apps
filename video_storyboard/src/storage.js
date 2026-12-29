import { end, normalize, uid } from './model.js';

export const blank = { title: '新项目', resolution: '1920x1080', assets: [], clips: [] };

// 宿主数据库 API 只访问当前 miniapp 的 data/db/storyboards.sqlite。
// boardId 也是生成队列的关联键，切换或重新打开项目时不能重新分配。
export function projectStore(api) {
  const db = api.db('storyboards');
  const drafts = new Map();
  const decode = row => ({ ...normalize(JSON.parse(row.body)), boardId: row.id });

  async function save(project) {
    const { boardId, title, clips, assets, resolution } = project;
    if (!boardId) throw Error('缺少分镜项目 ID');
    if (!clips.length && drafts.has(boardId)) {
      drafts.set(boardId, project);
      return;
    }
    // opened 是打开顺序。后台保存不会抢走用户最近打开的项目。
    await db.run(`INSERT INTO projects (id, title, resolution, clipCount, assetCount, duration, updatedAt, body, opened)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(opened), 0) + 1 FROM projects))
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, resolution=excluded.resolution,
        clipCount=excluded.clipCount, assetCount=excluded.assetCount, duration=excluded.duration,
        updatedAt=excluded.updatedAt, body=excluded.body`,
      [boardId, title, resolution, clips.length, assets.length, end(clips.at(-1)), Date.now(), JSON.stringify(project)]);
    drafts.delete(boardId);
  }

  async function start(restore = true) {
    await db.exec(`CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, resolution TEXT NOT NULL, clipCount INTEGER NOT NULL,
      assetCount INTEGER NOT NULL, duration REAL NOT NULL, updatedAt INTEGER NOT NULL,
      body TEXT NOT NULL, opened INTEGER NOT NULL
    )`);
    if (!restore) return null;
    const row = await db.get('SELECT id, body FROM projects ORDER BY opened DESC LIMIT 1');
    if (row) return decode(row);
    const old = await api.readConfigJson('storyboard.json');
    if (!old) return create(blank);
    const migrated = { ...normalize(old), boardId: old.boardId || 'original' };
    await save(migrated);
    return migrated;
  }

  async function create(raw, defaultModel) {
    const project = { ...normalize(raw, defaultModel), boardId: uid() };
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

  // 列表不传输可能含有多张内嵌图片的分镜正文。
  async function list() {
    return db.all(`SELECT id, title, resolution, clipCount, assetCount, duration, updatedAt
      FROM projects ORDER BY updatedAt DESC, opened DESC`);
  }
  return { start, create, read, open, save, list, drafts };
}
