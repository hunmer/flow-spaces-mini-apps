import { boardClient } from './boardClient.js';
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
  if (current.pathname.startsWith('/share/')) {
    current.searchParams.set('boardId', boardId);
    return current.href;
  }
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
  const request = boardClient(api, creatorId);
  const drafts = new Map();
  const stamps = new Map();
  const decode = row => {
    stamps.set(row.id,row.updatedAt);
    return { ...normalize(JSON.parse(row.body)), boardId: row.id };
  };
  async function verify(id) {
    const row = await request('read',{ id });
    if (!row) throw Error('未找到已保存的项目');
    return JSON.parse(row.body);
  }

  async function copyProjectInfo({ boardId, title, resolution, clips, assets }) {
    // 从当前 SQLite 连接定位宿主数据，兼容安装目录和关联的本地目录。
    const { file } = api.shared ? {} : await api.db('storyboards').get('PRAGMA database_list');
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
    const expected = stamps.get(boardId);
    const now = Math.max(Date.now(),(expected || 0)+1);
    const result = await request('save', { expected, boardId, title, resolution, clips: clips.length, assets: assets.length, duration: end(clips.at(-1)), body: JSON.stringify(project), now, legacy });
    stamps.set(boardId, result?.updatedAt ?? now);
    drafts.delete(boardId);
  }

  async function start(restore = true, boardId, previous) {
    await request('init');
    if (boardId) return open(boardId);
    // 标签可能为空或停在普通项目。只从当前账号的协同名单中挑选仍在项目库的分镜。
    if (api.collaboration?.projects) {
      const ids = await api.collaboration.projects().catch(e => {
        console.warn('查询协同项目失败，按原标签恢复', e);
        return [];
      });
      const available = await tabs(ids);
      const target = available.find(tab => tab.id === previous) || available[0];
      if (target) return open(target.id);
    }
    if (!restore) return null;
    if (previous && (await tabs([previous])).length) return open(previous);
    const row = await request('latest');
    if (row) return decode(row);
    const old = api.shared ? null : await api.readConfigJson('storyboard.json');
    if (!old) return create(blank);
    const migrated = { ...normalize(old), boardId: old.boardId || 'original' };
    if (await request('hasProjects')) return create(blank);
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

  // 协同项目先入库再发通知，确保收件人可立即按链接打开空项目。
  async function createBlank(info, members = [], pending, raw = blank) {
    const project = pending ? { ...pending, ...info } : await create({ ...raw, ...info });
    if (pending || members.length) await save(project, false, true);
    if (members.length) await invite(project, members);
    return project;
  }

  async function collaborationState(id) {
    if (!api.collaboration) return 'unavailable';
    if (drafts.has(id)) return 'owner';
    if (api.collaboration.project) {
      const { owner, member, userIds } = await api.collaboration.project(id);
      if (owner) return { userIds };
      if (member) return 'member';
    } else if (await api.collaboration.isMember(id)) return 'member';
    return await request('isCreator', { id }) ? 'owner' : 'other';
  }

  async function invite(project, members) {
    try {
      await api.collaboration.create({ projectId: project.boardId, title: project.title, userIds: members });
    } catch (cause) {
      throw Object.assign(Error('项目已保存，协同邀请未确认，可重试 · ' + cause.message), { pending: project });
    }
  }

  async function read(id) {
    if (drafts.has(id)) return drafts.get(id);
    const row = await request('read', { id });
    if (!row) throw Error('未找到该项目，请刷新历史列表');
    return decode(row);
  }

  async function open(id) {
    const project = await read(id);
    if (drafts.has(id)) return project;
    await request('open', { id });
    return project;
  }

  async function tabs(ids) {
    if (!ids?.length) return [];
    const rows = await request('tabs', { ids });
    const byId = new Map(rows.map(row => [row.id, row]));
    return ids.map(id => drafts.has(id) ? { id, title: drafts.get(id).title } : byId.get(id)).filter(Boolean);
  }

  const deleteProject = id => request('delete', { id });
  const emptyTrash = summary => request('emptyTrash', summary);
  const purgeProject = (id, deletedAt) => request('purge', { id, deletedAt });
  const restoreProject = id => request('restore', { id });
  const list = query => request('list', { query });
  // 当前项目取打开弹窗时的快照，只传排序、分类字段，避免回传内嵌媒体或尚未保存的正文。
  async function assetPage(project, { all = true, type = 'all', oldest, creator = '', offset = 0 } = {}) {
    const { boardId = null, title, assets, assetPrompts, clips } = project || blank;
    const current = JSON.stringify({
      assets: assets.map(({ id, type, promptId, versionRootId, generatedAt }) => ({ id, type, promptId, versionRootId, generatedAt })),
      assetPrompts: assetPrompts?.map(({ id, type }) => ({ id, type })),
      clips: clips.map(({ sourceId }) => ({ sourceId })),
    });
    const owner = drafts.has(boardId) ? creatorId : null;
    const page = await request('assets', { owner, boardId, title, current, all, creator, type, oldest, offset });
    return { ...page, rows: page.rows.map(row => row.boardId === boardId ? { ...row, ...assets[row.position] } : row) };
  }
  return { verify, start, create, createBlank, collaborationState, invite, read, open, save, list, deleteProject, restoreProject, purgeProject, emptyTrash, tabs, drafts, copyProjectInfo, saveClipVideo, uploadCover, assetPage };
}
