// 原工作区和分享页共用查询。分享请求只传操作及绑定参数，SQL 在服务端构建。
async function boardQuery({ op, args = {} }, ctx) {
  const creatorId = ctx.user.id;
  const admin = !!creatorId && ['admin', 'root'].includes(ctx.user.role);
  const db = ctx.db('storyboards');
  if (op === 'init') {
    await db.exec(`CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, resolution TEXT NOT NULL, clipCount INTEGER NOT NULL,
      assetCount INTEGER NOT NULL, duration REAL NOT NULL, updatedAt INTEGER NOT NULL,
      body TEXT NOT NULL, opened INTEGER NOT NULL, createdBy TEXT, createdAt INTEGER, deletedAt INTEGER
    )`);
    const columns = await db.all('PRAGMA table_info(projects)');
    for (const [name, type] of [['createdBy', 'TEXT'], ['createdAt', 'INTEGER'], ['deletedAt', 'INTEGER']]) {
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
      CREATE INDEX IF NOT EXISTS projects_created ON projects(createdAt);
      CREATE TABLE IF NOT EXISTS purgedProjects (id TEXT PRIMARY KEY);
      CREATE TRIGGER IF NOT EXISTS remember_project_purge AFTER DELETE ON projects
        WHEN OLD.deletedAt IS NOT NULL BEGIN
          INSERT INTO purgedProjects (id) VALUES (OLD.id);
        END;
      CREATE TRIGGER IF NOT EXISTS prevent_project_recreation BEFORE INSERT ON projects
        WHEN EXISTS (SELECT 1 FROM purgedProjects WHERE id = NEW.id) BEGIN
          SELECT RAISE(ABORT, '项目已永久删除，无法保存');
        END;`);
    return;
  }
  if (op === 'emptyTrash') {
    if (!admin) throw Error('仅管理员可清空回收站');
    const { total, latest } = args;
    if (!Number.isSafeInteger(total) || total < 1 || !Number.isSafeInteger(latest)) throw Error('请重新确认清空回收站');
    // 在同一条语句中校验全库统计，避免确认期间新移入的项目被一并清除。
    const result = await db.run(`DELETE FROM projects WHERE deletedAt IS NOT NULL AND
      (SELECT COUNT(*) = ? AND MAX(deletedAt) = ? FROM projects WHERE deletedAt IS NOT NULL)`, [total, latest]);
    if (!result.changes) throw Error('回收站已变更，请刷新后重新确认');
    return;
  }
  if (op === 'purge') {
    if (!admin) throw Error('仅管理员可永久删除项目');
    if (!Number.isSafeInteger(args.deletedAt)) throw Error('请从回收站确认永久删除');
    const result = await db.run('DELETE FROM projects WHERE id = ? AND deletedAt = ?', [args.id, args.deletedAt]);
    if (!result.changes) throw Error('项目状态已变更，请刷新回收站');
    return;
  }
  if (op === 'delete' || op === 'restore') {
    const restore = op === 'restore';
    if (!creatorId || ctx.user.role === 'guest' || (restore && !admin)) throw Error('无权操作该项目');
    const result = await db.run(`UPDATE projects SET deletedAt = ? WHERE id = ?
      AND deletedAt IS ${restore ? 'NOT NULL' : 'NULL'} AND (? OR createdBy = ?)`,
      [restore ? null : Date.now(), args.id, admin ? 1 : 0, creatorId]);
    if (!result.changes) throw Error('项目状态已变更或无权操作');
    return;
  }
  if (op === 'save') {
    const { boardId, title, resolution, clips, assets, duration, body, legacy, now } = args;
    const result = await db.run(`INSERT INTO projects (id, title, resolution, clipCount, assetCount, duration, updatedAt, body, createdBy, createdAt, opened)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(opened), 0) + 1 FROM projects))
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, resolution=excluded.resolution,
        clipCount=excluded.clipCount, assetCount=excluded.assetCount, duration=excluded.duration,
        updatedAt=excluded.updatedAt, body=excluded.body WHERE projects.deletedAt IS NULL
        AND (? IS NULL OR projects.updatedAt = ?)`,
      [boardId, title, resolution, clips, assets, duration, now, body,
        legacy ? null : creatorId || null, legacy ? null : now, args.expected ?? null, args.expected ?? null]);
    if (!result.changes) throw Error('项目已删除或外部改稿冲突，无法保存，请重新打开项目');
    return { ...result, updatedAt: now };
  }
  if (op === 'hasProjects') return !!await db.get('SELECT 1 FROM projects UNION ALL SELECT 1 FROM purgedProjects LIMIT 1');
  if (op === 'latest') return db.get('SELECT id, body, updatedAt FROM projects WHERE deletedAt IS NULL ORDER BY opened DESC LIMIT 1');
  if (op === 'isCreator') return !!creatorId && !!await db.get('SELECT 1 FROM projects WHERE deletedAt IS NULL AND id = ? AND createdBy = ?', [args.id, creatorId]);
  if (op === 'read') return db.get('SELECT id, body, updatedAt FROM projects WHERE deletedAt IS NULL AND id = ?', [args.id]);
  if (op === 'open') return db.run('UPDATE projects SET opened = (SELECT MAX(opened) + 1 FROM projects) WHERE deletedAt IS NULL AND id = ?', [args.id]);
  if (op === 'tabs') {
    const { ids } = args;
    if (!Array.isArray(ids)) throw Error('无效的标签页');
    return db.all(`SELECT id, title FROM projects WHERE deletedAt IS NULL AND id IN (${ids.map(() => '?').join(',')})`, ids);
  }
  if (op === 'initStrip') return db.exec('CREATE TABLE IF NOT EXISTS filmstrips (path TEXT PRIMARY KEY, frames INTEGER, width INTEGER)');
  if (op === 'strip') return db.get('SELECT frames, width FROM filmstrips WHERE path = ?', [args.path]);
  if (op === 'saveStrip') {
    const { path, frames, width } = args;
    if (!Number.isSafeInteger(frames) || frames < 1 || frames > 172800 || !Number.isInteger(width) || width < 1 || width > 192) throw Error('无效预览尺寸');
    return db.run('INSERT OR REPLACE INTO filmstrips (path, frames, width) VALUES (?, ?, ?)', [path, frames, width]);
  }
  // 助手沿用完整摘要。历史窗口按页读取，不传输含内嵌素材的正文。
  if (op === 'list') {
    const { query } = args;
    const trash = !!query?.trash;
    if (trash && !admin) throw Error('仅管理员可查看回收站');
    const visibility = trash ? 'deletedAt IS NOT NULL' : 'deletedAt IS NULL';
    const fields = 'id, title, resolution, clipCount, assetCount, duration, updatedAt, createdBy, createdAt' + (trash ? ', deletedAt' : '');
    const order = trash ? 'ORDER BY deletedAt DESC, id' : 'ORDER BY updatedAt DESC, opened DESC, id';
    if (!query) return db.all(`SELECT ${fields} FROM projects WHERE ${visibility} ${order}`);
    const { creator = ':me', title = '', from, to, modified, page = 1 } = query;
    const conditions = [visibility], params = [];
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
    const where = 'WHERE ' + conditions.join(' AND ');
    const size = 10;
    const [rows, count, creators, trashSummary] = await Promise.all([
      db.all(`SELECT ${fields} FROM projects ${where} ${order} LIMIT ? OFFSET ?`, [...params, size, (page - 1) * size]),
      db.get(`SELECT COUNT(*) AS total FROM projects ${where}`, params),
      query.loadCreators ? db.all(`SELECT DISTINCT createdBy FROM projects WHERE ${visibility} ORDER BY createdBy`) : undefined,
      trash ? db.get('SELECT COUNT(*) AS total, MAX(deletedAt) AS latest FROM projects WHERE deletedAt IS NOT NULL') : undefined,
    ]);
    return { rows, creatorId, admin, trashSummary, total: count.total, pages: Math.ceil(count.total / size),
      creators: creators?.map(row => row.createdBy ?? ':unknown') };
  }
  if (op === 'assets') {
    const { owner, boardId, title, current, all, creator, type, oldest, offset } = args;
    const params = [owner, boardId, title, current, all ? 1 : 0, boardId, creator, creator];
    const catalog = `WITH boards AS (
        SELECT active.*, COALESCE(p.createdBy, ?) AS owner, p.createdAt
        FROM (SELECT ? AS id, ? AS title, ? AS body) active LEFT JOIN projects p ON p.id = active.id WHERE p.deletedAt IS NULL
        UNION ALL SELECT id, title, body, createdBy, createdAt FROM projects WHERE deletedAt IS NULL AND ? AND id IS NOT ?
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
      if (all) creators = (await db.all('SELECT DISTINCT createdBy FROM projects WHERE deletedAt IS NULL AND createdBy IS NOT NULL ORDER BY createdBy')).map(r => r.createdBy);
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
        json_extract(p.body, '$.assets[' || page.position || '].generated') AS generated,
        json_extract(p.body, '$.assets[' || page.position || '].duration') AS duration
      FROM page JOIN selected p ON p.id = page.boardId
      JOIN assetStats USING (boardId) LEFT JOIN clipStats USING (boardId)
      ORDER BY page.${order}`, [...params, type, type, type, offset]);
    return { counts, creators, rows };
  }
  throw Error('未知分镜操作');
}

async function collaborationProject({ projectId, title }, ctx) {
  const row = await ctx.db('storyboards').get('SELECT title, createdBy FROM projects WHERE deletedAt IS NULL AND id = ?', [projectId]);
  return !!ctx.user?.id && row?.createdBy === ctx.user.id && row.title === title;
}

const schema = {
  collections: { clips: 'id', assets: 'id', assetPrompts: 'id' },
  fields: ['title', 'notes', 'resolution', 'defaultVideoModel', 'frameFit', 'exportAspect', 'tracks', 'music', 'deletedAssetIds'],
};

// 宿主在同一 SQLite 事务中读取最新正文、合并增量、更新摘要和版本。
function collaborationAdapter({ projectId, documentId }, ctx) {
  if (documentId !== projectId) throw Error('无效的分镜文档');
  const db = ctx.db('storyboards');
  function read() {
    const row = db.get('SELECT body FROM projects WHERE deletedAt IS NULL AND id=?', [projectId]);
    if (!row) throw Error('分镜项目不存在');
    return JSON.parse(row.body);
  }
  function write(data) {
    const { title, resolution, clips, assets, assetPrompts = [], tracks } = data;
    if (typeof title !== 'string' || !/^\d+x\d+$/.test(resolution) || !tracks ||
        !Array.isArray(data.deletedAssetIds)) throw Error('无效的分镜项目');
    const media = new Map(assets.map(a => [a.id, a]));
    const prompts = new Set(assetPrompts.map(p => p.id));
    if (assets.some(a => !a.url || typeof a.id !== 'string' || !['audio', 'video', 'image'].includes(a.type)) ||
        assetPrompts.some(p => typeof p.id !== 'string' || !p.name || !p.prompt)) throw Error('无效的分镜素材');
    // 两端同时插入或调整时长时，保留顺序与已有空档，向后推开重叠片段。
    let duration = 0;
    for (const clip of clips) {
      if (typeof clip.id !== 'string' || !Number.isFinite(clip.start) || !Number.isFinite(clip.duration) ||
          clip.duration < 0.1 || !Array.isArray(clip.videoPrompt?.assetIds)) throw Error('无效的分镜片段');
      clip.start = Math.max(duration, clip.start);
      duration = Math.round((clip.start + clip.duration) * 1000) / 1000;
      if (!media.has(clip.sourceId)) clip.sourceId = '';
      clip.videoPrompt.assetIds = clip.videoPrompt.assetIds.filter(id => media.has(id));
      for (const row of clip.shotImages ?? []) {
        const isImage = id => media.get(id)?.type === 'image';
        row.form.assetIds = row.form.assetIds.filter(isImage);
        row.outputIds = row.outputIds.filter(isImage);
      }
      if (clip.promptIds) clip.promptIds = clip.promptIds.filter(id => prompts.has(id));
    }
    if (data.music && !media.has(data.music.id)) data.music = null;
    const project = { ...data, boardId: projectId };
    db.run(`UPDATE projects SET body=?,title=?,resolution=?,clipCount=?,assetCount=?,duration=?,updatedAt=? WHERE deletedAt IS NULL AND id=?`,
      [JSON.stringify(project), title, resolution, clips.length, assets.length, duration, Date.now(), projectId]);
  }
  return { database: 'storyboards', schema, read, write };
}

export default { boardQuery, collaborationProject, collaborationAdapter, schema };
