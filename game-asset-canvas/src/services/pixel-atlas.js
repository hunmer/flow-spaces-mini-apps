// 宿主剥离静态 import；公共模块通过应用绝对路径加载。
let programPromise;
async function program(ctx) {
  if (!programPromise) programPromise = (async () => {
    const [{ pathToFileURL }, path] = await Promise.all([import('node:url'), import('node:path')]);
    const { default: library } = await import(pathToFileURL(path.join(ctx.projectDir, 'src/services/lib/local-python-program.cjs')).href);
    return library.createLocalPythonProgram({
      id: 'pixel-atlas', configPath: 'pixel-atlas.json', sourceDir: 'src/python',
      files: ['pixel_atlas.py', 'requirements.txt'], script: 'pixel_atlas.py',
      dependenciesMessage: '正在安装 NumPy 和 Pillow',
      notReadyMessage: '像素图标数据尚未就绪，请先完成安装',
      installArgs: config => ['install', '--directory', config.installDir],
      validateArgs: config => {
        if (!config.dataDir) throw new Error('安装记录缺少数据目录，请重新安装');
        return ['validate', '--directory', config.dataDir];
      },
      installResult: value => {
        if (typeof value.dataDir !== 'string' || !path.isAbsolute(value.dataDir) || !Number.isInteger(value.count) || value.count < 1) throw new Error('安装校验结果不完整');
        return { dataDir: value.dataDir, count: value.count };
      },
      validateResult: value => { if (!Number.isInteger(value.count) || value.count < 1) throw new Error('数据校验结果不完整'); },
      readyMessage: value => `数据已就绪，共 ${value.count} 张图标`,
    });
  })().catch(error => { programPromise = null; throw error; });
  return programPromise;
}
async function status(input, ctx) { return (await program(ctx)).status(input, ctx); }
async function install(input, ctx) { return (await program(ctx)).install(input, ctx); }
async function search(input, ctx) {
  const instance = await program(ctx);
  if ((await instance.status({}, ctx)).status !== 'ready') throw new Error('像素图标数据尚未就绪，请先完成安装');
  const keyword = typeof input?.keyword === 'string' ? input.keyword.trim() : '';
  const searchIn = input?.searchIn || 'both';
  if (!keyword || keyword.length > 500) throw new Error('关键词不能为空且不能超过 500 字符');
  if (!['both', 'caption', 'subject'].includes(searchIn)) throw new Error('searchIn 必须为 both/caption/subject');
  const requested = input?.maxResults ?? 50;
  if (!Number.isInteger(requested) || requested < 1) throw new Error('maxResults 必须是正整数');
  return instance.runReady(ctx, async ({ config, paths, run, parseResult }) => parseResult(await run(paths.python,
    [paths.script, 'search', '--directory', config.dataDir], { input: { keyword, searchIn, maxResults: Math.min(100, requested) } })));
}
export default { pixel_atlas_status: status, pixel_atlas_install: install, pixel_atlas_search: search };
