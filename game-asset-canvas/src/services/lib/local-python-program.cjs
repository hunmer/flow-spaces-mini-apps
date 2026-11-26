const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

const KEY = Symbol.for('game-asset-canvas.local-python-program.runtime.v1');
const runtime = globalThis[KEY] || (globalThis[KEY] = new Map());
const INITIAL = { status: 'unconfigured', stage: 'unconfigured', message: '请先选择安装目录', progress: 0, installDir: '' };

function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, windowsHide: true, cwd: options.cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } });
    const decoder = new StringDecoder('utf8');
    let stdout = '', stderr = '', pending = '', finished = false;
    const timer = setTimeout(() => { child.kill(); finish(new Error('Python 执行超时，请重试')); }, options.timeout || 120000);
    function finish(error) { if (finished) return; finished = true; clearTimeout(timer); error ? reject(error) : resolve(stdout); }
    function consume(text, final = false) {
      stdout += text;
      if (stdout.length > 4 * 1024 * 1024) { child.kill(); finish(new Error('Python 输出超过限制')); return; }
      if (!options.onEvent) return;
      pending += text;
      const lines = pending.split('\n');
      pending = lines.pop();
      if (final && pending) { lines.push(pending); pending = ''; }
      for (const line of lines) {
        if (!line.trim()) continue;
        try { options.onEvent(JSON.parse(line)); } catch (error) { child.kill(); finish(error); return; }
      }
    }
    child.on('error', error => finish(new Error(`无法启动 Python：${error.message}`)));
    child.stdout.on('data', chunk => consume(decoder.write(chunk)));
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString('utf8')).slice(-6000); });
    child.on('close', code => { consume(decoder.end(), true); finish(code === 0 ? null : new Error(stderr.trim() || `Python 退出码 ${code}`)); });
    child.stdin.on('error', () => {});
    child.stdin.end(options.input === undefined ? '' : JSON.stringify(options.input));
  });
}
function parseResult(text) {
  const events = text.trim().split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
  const value = events.findLast(event => event.result !== undefined)?.result;
  if (!value || typeof value !== 'object') throw new Error('Python 未返回有效结果');
  return value;
}
function relativeFile(value) {
  if (typeof value !== 'string' || !value || path.isAbsolute(value) || value.split(/[\\/]/).includes('..')) throw new Error('程序文件必须是安全的相对路径');
  return value;
}

/** 每个定义对应独立程序；仅服务端代码可注册定义，客户端不能指定任意脚本。 */
function createLocalPythonProgram(definition, options = {}) {
  const { id, configPath = `local-programs/${id}.json`, sourceDir, files, script, requirements = 'requirements.txt' } = definition;
  if (!/^[a-z][a-z0-9-]*$/.test(id || '')) throw new Error('程序 id 必须是小写字母、数字或连字符');
  relativeFile(sourceDir); relativeFile(script);
  files.forEach(relativeFile);
  if (!files.includes(script) || (requirements && !files.includes(requirements))) throw new Error('files 必须包含脚本和依赖清单');
  if (typeof definition.installArgs !== 'function' || typeof definition.validateArgs !== 'function' || typeof definition.installResult !== 'function') throw new Error('程序定义缺少安装或校验回调');
  const run = options.run || runProcess;
  const ownerName = '.local-python-program.json';
  function state(ctx) {
    const key = `${path.resolve(ctx.projectDir)}|${ctx.projectId}|${id}`;
    if (!runtime.has(key)) runtime.set(key, { active: null, validation: null, validated: '', queue: Promise.resolve() });
    return runtime.get(key);
  }
  function read(ctx) { return ctx.readConfig(configPath) || { ...INITIAL }; }
  function publish(ctx, patch) { return ctx.updateConfig(configPath, previous => ({ ...(previous || INITIAL), ...patch, updatedAt: Date.now() })); }
  function publicStatus(config) { return { status: config.status, stage: config.stage, message: config.message, progress: config.progress, installDir: config.installDir || '', ...(config.error ? { error: config.error } : {}) }; }
  function layout(installDir) {
    return { python: path.join(installDir, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'), script: path.join(installDir, script), requirements: requirements ? path.join(installDir, requirements) : null };
  }
  function version(config) { return `${config.installDir}|${config.installationId || config.dataDir || ''}`; }
  async function validate(ctx, config) {
    const entry = state(ctx), key = version(config);
    if (entry.validated === key) return config;
    if (!entry.validation) {
      // 先保存 Promise，再执行定义回调，避免同步抛错使 finally 清理早于赋值。
      entry.validation = Promise.resolve().then(async () => {
        try {
          const paths = layout(config.installDir);
          const value = parseResult(await run(paths.python, [paths.script, ...definition.validateArgs(config)], { timeout: definition.validateTimeout || 120000 }));
          if (definition.validateResult) definition.validateResult(value, config);
          if (read(ctx).status === 'ready' && version(read(ctx)) === key) entry.validated = key;
          return read(ctx);
        } catch (error) {
          const latest = read(ctx);
          if (latest.status !== 'ready' || version(latest) !== key) return latest;
          return publish(ctx, { status: 'error', stage: 'validate', message: '数据或 Python 环境失效，请重新安装', error: error.message, progress: 0 });
        } finally { entry.validation = null; }
      });
    }
    return entry.validation;
  }
  async function status(_input, ctx) {
    const entry = state(ctx);
    let config = read(ctx);
    if (config.status === 'installing' && !entry.active) config = publish(ctx, { status: 'error', stage: 'interrupted', message: '上次安装被服务重启中断，请重试', error: '安装进程已中断', progress: 0 });
    if (config.status === 'ready') config = await validate(ctx, config);
    return publicStatus(config);
  }
  async function claimDirectory(directory, ctx) {
    const ownership = { programId: id, projectId: ctx.projectId, projectDir: path.resolve(ctx.projectDir) };
    const target = path.join(directory, ownerName);
    try { await fs.writeFile(target, JSON.stringify(ownership), { flag: 'wx' }); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = JSON.parse(await fs.readFile(target, 'utf8'));
      if (owner.programId !== id || owner.projectId !== ownership.projectId || owner.projectDir !== ownership.projectDir) throw new Error('安装目录已由其他程序占用，请为每套程序选择独立目录');
    }
  }
  async function install(input, ctx) {
    const entry = state(ctx);
    if (entry.active) return publicStatus(read(ctx));
    if (typeof input?.installDir !== 'string' || !path.isAbsolute(input.installDir.trim())) throw new Error('安装目录必须是服务器本机绝对路径');
    if (!ctx.projectDir || !path.isAbsolute(ctx.projectDir)) throw new Error('宿主需要提供 ctx.projectDir 才能定位 Python 源文件');
    const installDir = path.resolve(input.installDir.trim());
    if (installDir === path.parse(installDir).root) throw new Error('请选择独立的安装子目录');
    const pythonCommand = input.pythonCommand === undefined || input.pythonCommand === '' ? (process.platform === 'win32' ? 'python' : 'python3') : input.pythonCommand;
    if (typeof pythonCommand !== 'string' || !pythonCommand.trim() || /[\r\n\0]/.test(pythonCommand)) throw new Error('Python 命令必须是可执行文件路径或命令名，不含参数');
    const source = path.join(ctx.projectDir, sourceDir);
    await Promise.all(files.map(name => fs.access(path.join(source, name))));
    if (entry.active) return publicStatus(read(ctx));
    const snapshot = publish(ctx, { status: 'installing', stage: 'prepare', message: '正在准备独立 Python 环境', progress: 1, installDir, pythonCommand, error: null });
    entry.validated = '';
    entry.active = Promise.resolve().then(async () => {
      let lock;
      const lockPath = path.join(installDir, '.local-python-install.lock');
      try {
        await fs.mkdir(installDir, { recursive: true });
        await claimDirectory(installDir, ctx);
        try { lock = await fs.open(lockPath, 'wx'); }
        catch (error) {
          if (error.code !== 'EEXIST') throw error;
          const owner = Number(await fs.readFile(lockPath, 'utf8'));
          let alive = true;
          if (owner > 0) { try { process.kill(owner, 0); } catch (failure) { alive = failure.code !== 'ESRCH'; } }
          if (!owner || alive) throw new Error('此目录已有安装任务或遗留锁，请确认无安装进程后重试');
          await fs.unlink(lockPath); lock = await fs.open(lockPath, 'wx');
        }
        await lock.writeFile(String(process.pid));
        // 已开始的业务调用先执行完，避免覆盖其脚本和环境。
        await entry.queue.catch(() => {});
        for (const name of files) { const destination = path.join(installDir, name); await fs.mkdir(path.dirname(destination), { recursive: true }); await fs.copyFile(path.join(source, name), destination); }
        const paths = layout(installDir);
        publish(ctx, { stage: 'venv', message: '正在创建独立虚拟环境', progress: 5 });
        await run(pythonCommand.trim(), ['-m', 'venv', path.join(installDir, 'venv')], { timeout: 180000 });
        if (requirements) {
          publish(ctx, { stage: 'dependencies', message: definition.dependenciesMessage || '正在安装 Python 依赖', progress: 15 });
          await run(paths.python, ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '-r', paths.requirements], { timeout: 600000 });
        }
        const installed = parseResult(await run(paths.python, [paths.script, ...definition.installArgs({ installDir })], {
          timeout: definition.installTimeout || 2100000,
          onEvent: event => { if (typeof event.stage === 'string') publish(ctx, { stage: event.stage, message: event.message || '正在安装', progress: Math.min(99, Math.max(0, Number(event.progress) || 0)) }); },
        }));
        const patch = definition.installResult(installed);
        const candidate = { ...read(ctx), ...patch };
        const verified = parseResult(await run(paths.python, [paths.script, ...definition.validateArgs(candidate)], { timeout: definition.validateTimeout || 120000 }));
        if (definition.validateResult) definition.validateResult(verified, candidate);
        const ready = publish(ctx, { ...patch, status: 'ready', stage: 'ready', message: definition.readyMessage ? definition.readyMessage(installed) : '程序已就绪', progress: 100, installationId: `${Date.now()}-${Math.random()}`, error: null });
        entry.validated = version(ready);
      } catch (error) { publish(ctx, { status: 'error', stage: read(ctx).stage, message: '安装失败，可重试', error: error.message, progress: read(ctx).progress || 0 }); }
      finally { if (lock) { await lock.close().catch(() => {}); await fs.unlink(lockPath).catch(() => {}); } entry.active = null; }
    });
    entry.active.catch(error => { console.error(`[local-python-program:${id}] 后台安装状态写入失败`, error); entry.active = null; });
    return publicStatus(snapshot);
  }
  async function runReady(ctx, action) {
    if ((await status({}, ctx)).status !== 'ready') throw new Error(definition.notReadyMessage || '本地程序尚未就绪，请先完成安装');
    const entry = state(ctx), config = read(ctx), key = version(config);
    const task = entry.queue.catch(() => {}).then(async () => {
      if (entry.active || read(ctx).status !== 'ready' || version(read(ctx)) !== key) throw new Error('安装状态已变化，请等待程序就绪后重试');
      try { return await action({ config, paths: layout(config.installDir), run, parseResult }); }
      catch (error) { entry.validated = ''; throw error; }
    });
    entry.queue = task;
    return task;
  }
  return { status, install, runReady, whenIdle: ctx => state(ctx).active || Promise.resolve() };
}
module.exports = { createLocalPythonProgram, runProcess, parseResult };
