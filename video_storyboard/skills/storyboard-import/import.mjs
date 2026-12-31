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

async function main([mode, target]) {
  if (!['list', 'shots', 'assets'].includes(mode) || (mode !== 'list' && !target))
    throw Error('用法: node import.mjs list [boardId] | shots 清单.json | assets 清单.json');
  if (!token) throw Error('请在运行环境注入 FLOW_SPACES_TOKEN');
  const input = mode === 'list' ? { boardId: target } : JSON.parse((await readFile(target, 'utf8')).replace(/^\uFEFF/, ''));
  if (mode !== 'list' && !input.boardId) throw Error('写入前请用 list 获取 boardId');
  const tool = { list: 'get_storyboard', shots: 'import_shot_images', assets: 'import_assets' }[mode];
  const { tools } = await request('mini-apps/' + app + '/tools');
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
