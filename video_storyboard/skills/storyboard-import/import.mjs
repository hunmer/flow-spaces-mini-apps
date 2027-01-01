import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

const app = 'video_storyboard';
const token = process.env.FLOW_SPACES_TOKEN;

async function request(path, body) {
  const response = await fetch('http://127.0.0.1:3110/api/' + path, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(125000),
    headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.success === false)
    throw Error(payload?.error || 'Flow Spaces HTTP ' + response.status);
  return payload;
}

async function call(toolName, params) {
  const { result } = await request('plugins/%40flow-spaces%2Fbuiltin/tools/execute', {
    name: 'execute_miniapp_tool', args: { miniapp_id: app, toolName, params },
  });
  if (!result) throw Error('未收到工具结果，请重新读取项目状态');
  return result;
}

function legacyProject({ title, notes, resolution, assetPrompts, assets, clips }) {
  if (assets?.length) throw Error('旧版创建接口无法导入内嵌素材，请升级视频分镜');
  let time = 0;
  const rows = clips.map(({ id, start, sourceId, ...clip }, i) => {
    if (start != null && Math.abs(start - time) > 0.0001)
      throw Error(`旧版创建接口要求片段连续，请检查第 ${i + 1} 段起点`);
    time += clip.duration ?? 5;
    return sourceId ? { ...clip, sourceId } : clip;
  });
  return { title, notes, resolution, ...(assetPrompts?.length && { assetPrompts }), clips: rows };
}

async function createProject(story, tools) {
  if (!story?.title?.trim() || !Array.isArray(story.clips) || !story.clips.length)
    throw Error('剧本需要 title 和非空 clips 数组');
  const has = name => tools.some(t => t.name === name);
  const native = has('create_project_from_json');
  const tool = native ? 'create_project_from_json' : 'create_project';
  if (!has(tool)) throw Error('当前视频分镜不支持新建项目');
  const params = native ? { json: story } : legacyProject(story);
  const current = await call('get_storyboard', {});
  if (!current.editor) throw Error('请先打开 Flow Spaces 视频分镜');
  const tracks = Object.entries(story.tracks || {});
  const tracksMatch = state => tracks.every(([k, v]) => state.tracks?.[k] === v);
  let boardId;
  try {
    ({ boardId } = await call(tool, { editor: current.editor, ...params }));
    if (!boardId || boardId === current.boardId) throw Error('未取得新项目 ID');
    // 创建会切换编辑器。只重试读取，写操作最多各执行一次。
    let updated = false;
    let failure = '未切换到新项目';
    for (const wait of [150, 500, 1200, 2000]) {
      await new Promise(resolve => setTimeout(resolve, wait));
      const state = await call('get_storyboard', { boardId });
      if (state.boardId !== boardId || !state.editor) continue;
      if (!tracksMatch(state)) {
        failure = '轨道设置未同步';
        if (!updated && has('update_project')) {
          await call('update_project', { editor: state.editor, tracks: story.tracks });
          updated = true;
        }
        continue;
      }
      const { title, resolution, clips, assetPrompts, shotSlots, total } = state;
      failure = '项目标题、分辨率、片段或素材设定与剧本不一致';
      if (title !== story.title.trim() || (story.resolution && resolution !== story.resolution)
        || clips?.length !== story.clips.length || (assetPrompts?.length ?? 0) !== (story.assetPrompts?.length ?? 0)) continue;
      const mismatch = story.clips.findIndex((c, i) => {
        const row = clips[i];
        const prompt = c.videoPrompt?.prompt ?? c.prompt;
        return ['start', 'duration', 'subtitle', 'imagePrompt'].some(k => c[k] != null && c[k] !== row[k])
          || (prompt != null && prompt !== row.videoPrompt?.prompt)
          || (c.promptIds && JSON.stringify(c.promptIds) !== JSON.stringify(row.promptIds));
      });
      if (mismatch >= 0) {
        failure = `第 ${mismatch + 1} 段的时间、字幕、提示词或设定绑定不一致`;
        continue;
      }
      return { boardId, title, resolution, total, clips: clips.length, shotSlots: shotSlots?.length,
        assetPrompts: assetPrompts?.length ?? 0, tracks: state.tracks };
    }
    throw Error(failure);
  } catch (error) {
    throw Error(`${error.message}。请先执行 node import.mjs list${boardId ? ' ' + boardId : ''} 核对，勿重复创建`);
  }
}

async function main([mode, target]) {
  if (!['create', 'list', 'shots', 'assets'].includes(mode) || (mode !== 'list' && !target))
    throw Error('用法: node import.mjs create story.json | list [boardId] | shots 清单.json | assets 清单.json');
  if (!token) throw Error('请在运行环境注入 FLOW_SPACES_TOKEN');
  const input = mode === 'list' ? { boardId: target } : JSON.parse((await readFile(target, 'utf8')).replace(/^\uFEFF/, ''));
  if (mode !== 'list' && mode !== 'create' && !input.boardId) throw Error('写入前请用 list 获取 boardId');
  const tool = { list: 'get_storyboard', shots: 'import_shot_images', assets: 'import_assets' }[mode];
  const { tools } = await request('mini-apps/' + app + '/tools');
  if (mode === 'create') return createProject(input, tools);
  if (!tools.some(t => t.name === tool)) throw Error('宿主缺少 ' + tool + '，请更新并重新打开视频分镜');
  const { boardId, title, editor, shotSlots, assets } = await call('get_storyboard', { boardId: input.boardId });
  if (mode === 'list') return { boardId, title, shotSlots, assets };
  if (!editor || boardId !== input.boardId) throw Error('目标项目未打开或已切换');
  const paths = mode === 'assets' ? input.paths : input.shots?.flatMap(s => s.paths);
  if (!Array.isArray(paths) || !paths.length || !paths.every(p => typeof p === 'string' && isAbsolute(p)))
    throw Error('清单需要本机文件绝对路径');
  const spec = mode === 'assets' ? { paths } : { shots: input.shots };
  const result = await call(tool, { editor, ...spec });
  // 宿主异步刷新。只重读，不重发写请求。
  for (const wait of [150, 500, 1200]) {
    await new Promise(resolve => setTimeout(resolve, wait));
    const state = await call('get_storyboard', { boardId });
    const ids = new Set(state.assets.map(a => a.id));
    const ok = mode === 'assets' ? result.assets.every(a => ids.has(a.assetId))
      : result.shots.every(s => s.outputIds.every(id => ids.has(id) && state.shotSlots.some(slot =>
        slot.clipId === s.clipId && slot.time === s.time && slot.outputIds.includes(id))));
    if (ok) return result;
  }
  throw Error('写入后未能验证素材，请先用 list 核对，不要重复导入');
}

main(process.argv.slice(2)).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
