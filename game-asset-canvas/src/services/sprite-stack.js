// 宿主剥离静态 import；公共模块通过应用绝对路径加载。
// sprite-stack：四视图 → sprite-stacking 切片 → 透明旋转 WebM（本地 Python + ffmpeg）。
// 上游源码 src/vendor/sprite-stacking（GitHub danielwh2/sprite-stacking）。
let programPromise;

// carve 结果 LRU 缓存（同图同参重复打开工作台/重复点按钮时秒回）。
const CARVE_CACHE_LIMIT = 6;
const carveCache = new Map();
async function program(ctx) {
  if (!programPromise) programPromise = (async () => {
    const [{ pathToFileURL }, path] = await Promise.all([import('node:url'), import('node:path')]);
    const { default: library } = await import(pathToFileURL(path.join(ctx.projectDir, 'src/services/lib/local-python-program.cjs')).href);
    return library.createLocalPythonProgram({
      id: 'sprite-stack', configPath: 'sprite-stack.json', sourceDir: 'src/vendor/sprite-stacking',
      files: ['skills/sprite-stacking/scripts/views_to_slices.py', 'server/sprite_stack_server.py', 'server/requirements.txt'],
      script: 'server/sprite_stack_server.py', requirements: 'server/requirements.txt',
      dependenciesMessage: '正在安装 NumPy、Pillow 与 ffmpeg',
      notReadyMessage: '精灵堆叠程序尚未就绪，请先完成安装',
      installArgs: config => ['install', '--directory', config.installDir],
      validateArgs: config => ['validate', '--directory', config.installDir],
      installResult: value => {
        if (value?.ok !== true || typeof value.ffmpeg !== 'string' || !value.ffmpeg) throw new Error('安装校验结果不完整');
        return { ffmpeg: value.ffmpeg };
      },
      validateResult: value => { if (value?.ok !== true) throw new Error('程序校验失败，请重新安装'); },
      readyMessage: value => `精灵堆叠渲染器已就绪（${value.ffmpeg || 'ffmpeg'}）`,
    });
  })().catch(error => { programPromise = null; throw error; });
  return programPromise;
}

async function requireReady(ctx) {
  const instance = await program(ctx);
  if ((await instance.status({}, ctx)).status !== 'ready') throw new Error('精灵堆叠程序尚未就绪，请先完成安装');
  return instance;
}

async function readFileAsDataUrl(filePath, mime) {
  const fs = await import('node:fs/promises');
  const bytes = await fs.readFile(filePath);
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

function intOr(value, fallback, low, high) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(high, Math.max(low, Math.round(number)));
}

function floatOr(value, fallback, low, high) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(high, Math.max(low, number));
}

function normalizeCarveParams(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  // slices：null=自动（高图 36 / 原生像素画保持），0=原生，4-200=指定
  const slicesRaw = Number(p.slices);
  const slices = Number.isFinite(slicesRaw) && slicesRaw !== 0 ? Math.min(200, Math.max(2, Math.round(slicesRaw)))
    : (slicesRaw === 0 ? 0 : null);
  const topNose = ['auto', 'up', 'down'].includes(p.topNose) ? p.topNose : 'auto';
  const sideNose = ['left', 'right'].includes(p.sideNose) ? p.sideNose : 'left';
  const order = ['auto', 'reading'].includes(p.order) ? p.order : 'auto';
  return {
    slices,
    topNose,
    sideNose,
    order,
    colours: intOr(p.colours, 24, 0, 256),
    shade: floatOr(p.shade, 0.2, 0, 1),
    darkThresh: intOr(p.darkThresh, 70, 0, 255),
    bgTol: intOr(p.bgTol, 28, 0, 255),
    round: p.round === true,
    normals: p.normals === true,
    emissive: p.emissive === true,
  };
}

function normalizeRenderParams(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  return {
    count: intOr(p.count, 0, 2, 512),
    frames: intOr(p.frames, 48, 1, 240),
    fps: intOr(p.fps, 24, 1, 60),
    scale: intOr(p.scale, 2, 1, 8),
    squash: floatOr(p.squash, 0.75, 0.2, 1),
    spacing: floatOr(p.spacing, 1, 0.25, 4),
    shadow: p.shadow === true,
    outline: p.outline !== false,
    turnStart: floatOr(p.turnStart, 0, -360, 360),
    turnSpan: floatOr(p.turnSpan, 360, 15, 360),
    crf: intOr(p.crf, 20, 10, 40),
    output: p.output === 'sheet' ? 'sheet' : 'video',
  };
}

async function status(input, ctx) { return (await program(ctx)).status(input, ctx); }
async function install(input, ctx) { return (await program(ctx)).install(input, ctx); }

// 轮询镜像进度：Python emit() 同步写 installDir/output/progress.json。
// 纯文件读取，不进 runReady 队列 —— 渲染占队列时轮询仍实时。
async function progress(input, ctx) {
  const config = ctx.readConfig ? ctx.readConfig('sprite-stack.json') : null;
  const installDir = typeof config?.installDir === 'string' ? config.installDir : '';
  if (!installDir) return { active: false };
  const fs = await import('node:fs/promises');
  try {
    const text = await fs.readFile(`${installDir}/output/progress.json`, 'utf8');
    const data = JSON.parse(text);
    return { active: true, ...data };
  } catch {
    return { active: false };
  }
}

async function carve(input, ctx) {
  const instance = await requireReady(ctx);
  const image = typeof input?.image === 'string' ? input.image : '';
  if (!image.startsWith('data:image/')) throw new Error('image 必须是图片 data URL');
  if (image.length > 40 * 1024 * 1024) throw new Error('四视图图片过大（约 >30MB），请先压缩');
  const params = normalizeCarveParams(input?.params);
  // LRU 命中：同图同参直接返回（免 Python 冷启动与重复切片计算）
  const { createHash } = await import('node:crypto');
  const cacheKey = createHash('sha1').update(`${image}\n${JSON.stringify(params)}`).digest('hex');
  if (carveCache.has(cacheKey)) {
    const cached = carveCache.get(cacheKey);
    carveCache.delete(cacheKey);
    carveCache.set(cacheKey, cached); // touch
    return cached;
  }
  const result = await instance.runReady(ctx, async ({ config, paths, run, parseResult }) => {
    const value = parseResult(await run(paths.python, [paths.script, 'carve'], {
      input: { directory: config.installDir, image, params }, timeout: 300000,
    }));
    if (value?.ok !== true || typeof value.slicesPath !== 'string') throw new Error('切片失败：未返回切片条文件');
    const reads = [
      readFileAsDataUrl(value.slicesPath, 'image/png'),
      readFileAsDataUrl(value.checkPath, 'image/png'),
    ];
    if (typeof value.normalsPath === 'string') reads.push(readFileAsDataUrl(value.normalsPath, 'image/png'));
    if (typeof value.emissivePath === 'string') reads.push(readFileAsDataUrl(value.emissivePath, 'image/png'));
    const [slices, check, normals, emissive] = await Promise.all(reads);
    return {
      slices, check,
      normals: normals || null,
      emissive: emissive || null,
      meta: {
        count: Number(value.count) || 0,
        width: Number(value.width) || 0,
        height: Number(value.height) || 0,
        warnings: Array.isArray(value.warnings) ? value.warnings : [],
      },
    };
  });
  carveCache.set(cacheKey, result);
  while (carveCache.size > CARVE_CACHE_LIMIT) carveCache.delete(carveCache.keys().next().value);
  return result;
}

async function render(input, ctx) {
  const instance = await requireReady(ctx);
  const slices = typeof input?.slices === 'string' ? input.slices : '';
  if (!slices.startsWith('data:image/')) throw new Error('slices 必须是切片条 data URL');
  if (slices.length > 40 * 1024 * 1024) throw new Error('切片条数据过大');
  const params = normalizeRenderParams(input?.params);
  if (params.count < 2) throw new Error('count 必须是 ≥2 的整数（切片数）');
  return instance.runReady(ctx, async ({ config, paths, run, parseResult }) => {
    const value = parseResult(await run(paths.python, [paths.script, 'render'], {
      input: { directory: config.installDir, slices, params }, timeout: 900000,
    }));
    if (value?.ok !== true) throw new Error('渲染失败：未返回产物文件');
    const bytes = Number(value.bytes) || 0;
    if (bytes > 60 * 1024 * 1024) throw new Error('产物过大（>60MB），请降低放大倍数或帧数后重试');
    if (params.output === 'sheet') {
      if (typeof value.sheetPath !== 'string') throw new Error('序列图渲染失败：未返回 sprite sheet 文件');
      const sheet = await readFileAsDataUrl(value.sheetPath, 'image/png');
      return {
        sheet,
        frameW: Number(value.frameW) || 0,
        frameH: Number(value.frameH) || 0,
        width: Number(value.width) || 0,
        height: Number(value.height) || 0,
        frames: Number(value.frames) || 0,
        bytes,
      };
    }
    if (typeof value.videoPath !== 'string') throw new Error('视频渲染失败：未返回视频文件');
    const video = await readFileAsDataUrl(value.videoPath, 'video/webm');
    return {
      video,
      width: Number(value.width) || 0,
      height: Number(value.height) || 0,
      frames: Number(value.frames) || 0,
      fps: Number(value.fps) || 0,
      bytes,
    };
  });
}

export default {
  sprite_stack_status: status,
  sprite_stack_install: install,
  sprite_stack_carve: carve,
  sprite_stack_render: render,
  sprite_stack_progress: progress,
};
