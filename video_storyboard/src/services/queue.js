const workflowId = '5130958f-a78e-4c36-8f03-1f2f733b87d7';
const audioWorkflowId = '820bf3b7-9d50-4f6d-966d-8e442960a233';
// 服务端独立加载此脚本，工作流只从固定列表选取。
const imageWorkflows = {
  text_to_image: 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6',
  image_to_image: '19f5f8a9-305d-43a6-9b05-584597213a8f',
};
const file = 'generation-queue.json';
const libtvMillsPerCredit = 12;

function accountId(ctx) {
  if (!ctx.user?.id || ctx.user.role === 'guest') throw Error('请登录并确认已更新 Flow Spaces 服务端');
  return ctx.user.id;
}

const optionsFile = 'generation-options.json';
const defaults = {
  videoModels: ['happywan', 'wanx3.0'], qualities: ['480'],
  imageModels: ['imgapi+gpt-image-2.6', 'imgapi+nano-banana-3', 'imgapi+seedream-5.5'], imageSizes: ['1k'],
};

function generationOptions(_, ctx) {
  return ctx.readConfig(optionsFile) ?? defaults;
}

function generationSettings(_, ctx) {
  if (!['admin', 'root'].includes(ctx.user?.role)) throw Error('需要管理员权限');
  const available = Object.values(imageWorkflows).flatMap(id => ctx.getWorkflowParameterOptions(id, 'model'));
  const choices = {
    videoModels: [...defaults.videoModels, 'wanx3.0-prime', 'star-video2.5', 'star-video2.5-draft',
      'star-video2.5-flash', 'star-video2', 'star-video2-fast', 'star-video2-mini', 'kling-v4-5',
      'kling-v4', 'kling-v4-flash', 'kling-v3-omni', 'kling-video-o3', 'magi-2', 'MiniMax-Hailuo-H3',
      'MiniMax-Hailuo-H3-Max', 'minimax-h3-hs', 'vidu-q4'],
    qualities: ['480', '720', '1080', '512', '768'],
    imageModels: [...new Set([...defaults.imageModels, ...available.filter(v => /^[^+]+\+.+$/.test(v))])],
    imageSizes: ['1k', '1.5k', '2k', '4k'],
  };
  return { choices, defaults, selected: generationOptions(null, ctx) };
}

function sizesFor(model) {
  if (model === 'imgapi+gpt-image-2.6') return ['1k'];
  if (model === 'imgapi+seedream-5.5') return ['1k', '1.5k', '2k'];
  return model === 'imgapi+seedream-5.0-pro' ? ['1k', '2k'] : ['1k', '2k', '4k'];
}

function saveGenerationSettings(input, ctx) {
  const { choices } = generationSettings(null, ctx);
  const selected = {};
  for (const [key, values] of Object.entries(choices)) {
    const list = input?.[key];
    if (!Array.isArray(list) || !list.length || list.some(v => !values.includes(v))) throw Error('每组至少选择一项有效选项');
    selected[key] = values.filter(v => list.includes(v));
  }
  for (const model of selected.imageModels) {
    if (!sizesFor(model).some(size => selected.imageSizes.includes(size))) throw Error(model + ' 没有可用的分辨率');
  }
  ctx.writeConfig(optionsFile, selected);
  return selected;
}

// 入队时校验，执行前再次检查，防止旧队列和重试沿用已关闭的模型。
function checkGeneration(job, options) {
  if (job.kind === 'audio') return;
  const video = job.kind === 'video';
  const models = video ? options.videoModels : options.imageModels;
  const input = job.input;
  if (video && input.plugin && input.plugin !== 'libtv') throw Error('管理员未开放该视频服务');
  input.model ||= models[0];
  if (!models.includes(input.model)) throw Error('管理员未开放该模型：' + input.model);
  const key = video ? 'quality' : 'size';
  const sizes = video ? options.qualities : options.imageSizes.filter(s => sizesFor(input.model).includes(s));
  input[key] ||= sizes[0];
  if (!sizes.length || !sizes.includes(input[key])) throw Error('管理员未开放该分辨率：' + input[key]);
}

function usageFor(job, generatedAt) {
  const { model = '', duration, quality, size } = job.input;
  return { generatedAt, model, duration, quality: quality || size };
}

// 按厘汇总，避免逐笔舍入到分。旧任务在读取时折算。
const imageRates = new Map([
  ['gpt-image-2.6', 30], ['nano-banana-3', 80], ['seedream-5.5', 180], ['seedream5.5', 180],
]);
const videoCreditsPerSecond = new Map([
  ['happywan', 9], ['wanx3.0', 4], ['kling-v4-5', 12],
]);

function getSharedStats({ start, end, byProject = false }, ctx) {
  const owner = accountId(ctx);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= end) throw Error('请选择有效的起止日期');
  const rows = [];
  const projects = new Map();
  const counts = { image: 0, video: 0, audio: 0 };
  let total = 0, unknown = 0;
  for (const job of read(ctx).jobs) {
    const usage = job.usage;
    if (job.owner !== owner || job.status !== 'completed' || !usage
      || usage.generatedAt < start || usage.generatedAt >= end) continue;
    const assets = job.kind === 'image' ? job.images : [job[job.kind]];
    const { generatedAt, model, quality } = usage;
    const key = String(model).toLowerCase().split('+').at(-1);
    const duration = usage.duration ?? job.input?.duration ?? job.video?.duration;
    let mills = null, missing = 0;
    if (job.kind === 'image' && imageRates.has(key)) {
      mills = imageRates.get(key) * assets.length;
    } else if (job.kind === 'video' && videoCreditsPerSecond.has(key)) {
      const seconds = Number(duration);
      if (Number.isFinite(seconds) && seconds > 0) {
        mills = Math.round(seconds * videoCreditsPerSecond.get(key) * libtvMillsPerCredit);
      } else missing = 1;
    }
    // 资产库只需要按项目汇总的金额，不传输全量生成明细。
    if (byProject) {
      const summary = projects.get(job.boardId) || { mills: 0, unknown: 0 };
      summary.mills += mills ?? 0;
      summary.unknown += missing;
      projects.set(job.boardId, summary);
      continue;
    }
    counts[job.kind] += assets.length;
    unknown += missing;
    total += mills ?? 0;
    rows.push({ id: job.id, boardId: job.boardId, title: job.boardTitle, kind: job.kind,
      assets: assets.map(({ id, name }) => ({ id, name })),
      generatedAt, model, quality, duration, cost: mills == null ? null : mills / 1000 });
  }
  if (byProject) return { owner, projects: Array.from(projects, ([boardId, { mills, unknown }]) =>
    ({ boardId, cost: mills / 1000, unknown })) };
  rows.sort((a, b) => b.generatedAt - a.generatedAt);
  return { owner, rows, counts, cost: total / 1000, unknown };
}

function videoNodePrefix(title, owner) {
  if (typeof title !== 'string' || !owner) return '';
  title = title.replace(/[\x00-\x1f\x7f]/g, ' ').trim().replace(/^-+/, '').trim();
  if (!title) return '';
  // 20 字符扣除两个连字符和 8 位执行编号。两侧各留 5 位，短的一侧让出余量。
  const shorten = (text, size) => text.slice(0, size).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  const project = shorten(title, 10 - Math.min(5, owner.length));
  return project + '-' + shorten(owner, 10 - project.length);
}

function manualVideoTask(job, source) {
  const id = String(source?.queryTask || '').trim();
  let projectUuid = String(source?.projectUuid || '').trim();
  if (/^https?:\/\//i.test(projectUuid)) {
    projectUuid = new URL(projectUuid).searchParams.get('projectId') || '';
    if (!projectUuid) throw Error('画布链接缺少 projectId');
  }
  if (projectUuid && !/^[a-z0-9][\w-]*$/i.test(projectUuid)) throw Error('画布 ID 格式错误');
  const task = { manual: id, projectUuid };
  if (/^v-[\w-]+$/.test(id)) return { ...task, nodeKey: id };
  const match = /^(工作流生成视频-)?([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i.exec(id);
  if (!match) throw Error('请输入原工作流执行 ID 或 v- 开头的 LibTV 视频节点 ID');
  return { ...task, executionId: match[2].toLowerCase(),
    videoNodePrefix: match[1] ? '' : videoNodePrefix(job.boardTitle, job.owner) };
}

function videoWorkflowInput(job) {
  if (job.queryOnly) {
    const { executionId, nodeKey, projectUuid, videoNodePrefix } = job.videoTask;
    const queryTask = executionId || nodeKey;
    if (!queryTask) throw Error('缺少原视频任务标识');
    return { queryTask, projectUuid: projectUuid || '', ...(videoNodePrefix && { videoNodePrefix }) };
  }
  if (job.input.plugin !== 'libtv') return job.input;
  // 宿主的账号 ID 即登录用户名。排队后可能由其他会话推进，使用提交时的归属。
  return { ...job.input, videoNodePrefix: videoNodePrefix(job.boardTitle, job.owner) };
}

function queriedVideo(result, original) {
  const step = result?.steps?.find(s => s.nodeType === 'libtv_query_video' && s.status !== 'skipped');
  const output = step?.output;
  if (!output) throw Error(step?.error || '未收到回查结果，请检查视频工作流和 LibTV 插件版本');
  const task = output.task;
  if (!output.success || !['running', 'failed', 'completed'].includes(task?.status)) {
    throw Error(output.message || '没有可取回的视频');
  }
  const expected = original.videoNodePrefix ? original.videoNodePrefix + '-' + original.executionId.slice(0, 8)
    : '工作流生成视频-' + original.executionId;
  if ((original.executionId && task.nodeName !== expected) || (original.nodeName && task.nodeName !== original.nodeName) ||
    (original.projectUuid && task.projectUuid !== original.projectUuid) ||
    (original.nodeKey && task.nodeKey !== original.nodeKey) ||
    (original.taskId && String(task.taskId) !== String(original.taskId))) throw Error('回查结果与原视频任务不符');
  if (task.status !== 'completed') {
    const progress = Number.isFinite(task.progressPercent) ? '（' + task.progressPercent + '%）' : '';
    return { task, message: (output.message || (task.status === 'running' ? '仍在生成' : '远端任务失败')) + progress };
  }
  const url = output.urls?.[0];
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw Error('回查未返回有效视频地址');
  return { url, task };
}

function resultUrl(response) {
  const run = response?.data ?? response?.result ?? response;
  const steps = (run?.steps || []).filter(s => s.status !== 'skipped');
  const last = steps.find(s => s.nodeId === 'node_1782272191524_rvv1lk' && s.status !== 'skipped');
  const result = last?.output?.result ?? steps.find(s => s.nodeId === 'node_1794936170449_a961b1')?.output?.urls;
  let video = result?.video ?? result;
  if (typeof video === 'string' && video.trim().startsWith('[')) {
    try { video = JSON.parse(video); } catch { video = null; }
  }
  const url = Array.isArray(video) ? video[0] : video;
  if (typeof url === 'string' && /^(https?:\/\/|\/static\/uploads\/|data:video\/)/i.test(url)) return url;
  const failure = steps.find(s => s.error || s.output?.error || s.output?.success === false);
  const error = response?.error || run?.error || failure?.error || failure?.output?.error || failure?.output?.message;
  throw Error(error?.message || error || (run?.timedOut ? '工作流等待超时' : '工作流未返回视频，请检查 LibTV 配置或执行记录'));
}

function audioResult(response, job) {
  const run = response?.data ?? response?.result ?? response;
  const steps = (run?.steps || []).filter(s => s.status !== 'skipped');
  const failure = steps.find(s => s.error || s.output?.error || s.output?.success === false);
  const error = response?.error || run?.error || failure?.error || failure?.output?.error || failure?.output?.message;
  if (run?.timedOut) throw Error('语音工作流等待超时，请核对执行记录');
  if (error || failure || (run?.status && !['completed', 'success'].includes(run.status))) {
    throw Error(error?.message || error || '语音生成失败');
  }
  // 成功分支聚合 LibTV 的 urls 或其他语音服务的 data，不能误取上传步骤的参考音频。
  const result = steps.find(s => s.nodeId === 'node_1782272191524_rvv1lk')?.output?.result;
  let data = result?.audio ?? result;
  if (typeof data === 'string' && data.trim().startsWith('[')) {
    try { data = JSON.parse(data); } catch { data = null; }
  }
  const item = Array.isArray(data) ? data[0] : data;
  const url = typeof item === 'string' ? item : item?.audioUrl || item?.httpPath || item?.fileUrl || item?.url;
  if (typeof url !== 'string' || !/^(https?:\/\/|\/static\/uploads\/|data:audio\/)/i.test(url)) throw Error('工作流未返回有效音频');
  return { id: 'audio-' + job.id, name: job.name, type: 'audio', url, generated: true, duration: 0, resolution: '',
    audioPrompt: job.input.prompt, voicePrompt: job.input.voicePrompt || '',
    ...(job.promptId && { promptId: job.promptId, speakerName: job.speakerName }) };
}

function imageResults(run, job) {
  const steps = (run?.steps || []).filter(s => s.status !== 'skipped');
  const failure = steps.find(s => s.error || s.output?.success === false);
  if (run?.timedOut) throw Error('工作流仍在运行，请先核对执行记录');
  if (run?.error || failure || (run?.status && !['completed', 'success'].includes(run.status))) {
    const error = run?.error || failure?.error || failure?.output?.message;
    throw Error(error?.message || error || '图片生成失败');
  }
  // 不采集上传节点中的参考图。
  const end = steps.findLast(s => s.nodeType === 'end' || s.nodeId === 'node_1782272191524_rvv1lk'
    || s.nodeId?.endsWith('_end') || s.nodeLabel?.includes('结束'));
  if (end?.output?.error) throw Error(end.output.error);
  const result = end?.output?.result ?? run?.images;
  const urls = (Array.isArray(result) ? result : [result])
    .map(item => typeof item === 'string' ? item : item?.url || item?.imageUrl)
    .filter(url => typeof url === 'string' && /^(https?:\/\/|\/static\/uploads\/|data:image\/)/i.test(url));
  if (!urls.length) throw Error('工作流未返回图片');
  return urls.map((url, i) => ({
    id: 'image-' + job.id + '-' + i, name: job.name + (urls.length > 1 ? ' · ' + (i + 1) : ''),
    type: 'image', url, generated: true, duration: 0, resolution: '', imagePrompt: job.input.prompt,
    ...(job.promptId && { promptId: job.promptId }),
    ...(job.promptName && { promptName: job.promptName }),
  }));
}

// 工作流结束后宿主会移除运行标记。服务热重载时，旧实例的下载仍在进行。
const saving = globalThis[Symbol.for('video_storyboard.saving')] ??= new Set();
const saveKey = (ctx, job) => JSON.stringify([ctx.projectDir, job.boardId, job.id]);

async function saveAsset(projectDir, boardId, asset, recover = false) {
  if (!/^[\w-]{1,80}$/.test(boardId) || !/^[\w-]{1,160}$/.test(asset.id)) throw Error('无效的项目或素材 ID');
  const { join } = await import('node:path');
  const { mkdir, rename, rm, stat } = await import('node:fs/promises');
  const { createWriteStream } = await import('node:fs');
  const { pipeline } = await import('node:stream/promises');
  const folder = join(projectDir, 'data', 'storyboards', boardId, 'assets');
  await mkdir(folder, { recursive: true });
  let url = asset.url;
  if (url.startsWith('/static/uploads/')) {
    url = (process.env.HTTPS ? 'https' : 'http') + '://localhost:' + (process.env.PORT || 3100) + url;
  }
  const extensions = {
    image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'],
    video: ['mp4', 'webm', 'mov', 'm4v'],
    audio: ['mp3', 'wav', 'ogg', 'aac', 'flac', 'm4a', 'opus'],
  }[asset.type];
  // 只有完整文件才会从 .part 原子改名。重启时远端签名可能已过期，优先复用已落盘的原件。
  if (recover) {
    for (const ext of extensions) {
      const path = join(folder, asset.id + '.' + ext);
      const saved = await stat(path).catch(e => { if (e.code !== 'ENOENT') throw e; });
      if (saved?.isFile() && saved.size > 0) {
        asset.url = path;
        return;
      }
    }
  }
  const aliases = { 'image/jpeg': 'jpg', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/x-wav': 'wav', 'audio/wave': 'wav' };
  const temp = join(folder, crypto.randomUUID() + '.part');
  for (let attempt = 0; ; attempt++) {
    // 限制无进展时间，持续传输的大文件不受总时长限制。
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    let retryAfter = 0;
    try {
      const { signal } = controller;
      const response = await fetch(url, { signal });
      const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!response.ok || response.status === 206 || !response.body ||
          (mime && mime !== 'application/octet-stream' && !mime.startsWith(asset.type + '/'))) {
        const delay = response.headers.get('retry-after');
        if (delay) retryAfter = /^\d+$/.test(delay) ? Number(delay) * 1000 : Date.parse(delay) - Date.now() || 0;
        await response.body?.cancel();
        throw Error('HTTP ' + response.status + ' ' + mime);
      }
      const suffix = response.url.split(/[?#]/)[0].split('.').pop().toLowerCase();
      const format = aliases[mime] || mime.split('/')[1];
      const ext = [format, suffix].find(value => extensions.includes(value)) || extensions[0];
      const path = join(folder, asset.id + '.' + ext);
      await pipeline(response.body, async function* (chunks) {
        for await (const chunk of chunks) {
          timeout.refresh();
          yield chunk;
        }
      }, createWriteStream(temp, { flags: 'wx' }), { signal });
      const { size } = await stat(temp);
      const expected = Number(response.headers.get('content-length'));
      if (!size || (!response.headers.has('content-encoding') && expected > 0 && expected !== size))
        throw Error('下载文件不完整');
      await rename(temp, path);
      asset.url = path;
      return;
    } catch (error) {
      await rm(temp, { force: true });
      const transient = controller.signal.aborted || ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name)
        || ['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE', 'UND_ERR_SOCKET'].includes(error.code)
        || /^HTTP (206|408|425|429|5\d\d)\b/.test(error.message) || error.message === '下载文件不完整';
      if (!transient || attempt >= 4 || !/^https?:/i.test(url)) throw error;
      const wait = Math.min(30_000, Math.max(retryAfter, 500 * 2 ** attempt));
      await new Promise(resolve => setTimeout(resolve, wait));
    } finally {
      clearTimeout(timeout);
    }
  }
}

// 故事板成片只有通过本地原件全片解码与音轨核验，才允许自动上时间线。
async function inspectMovie(asset, input) {
  try {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const { dirname,join } = await import('node:path');
    const run = promisify(execFile);
    const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
    const ffprobe = process.env.FFPROBE_PATH || join(dirname(ffmpeg),'ffprobe');
    const args = ['-v','error','-protocol_whitelist','file','-format_whitelist','mov,matroska,webm','-i',asset.url];
    const options = { timeout:120000,windowsHide:true };
    const { stdout } = await run(ffprobe,[...args,'-show_entries','stream=codec_type,width,height,avg_frame_rate,duration:format=duration','-of','json'],options);
    const {streams,format} = JSON.parse(stdout);
    const video = streams.find(s => s.codec_type === 'video');
    if (!video) throw Error('缺少视频流');
    const { width,height } = video;
    const duration = Number(video.duration) || Number(format.duration);
    const [n,d] = video.avg_frame_rate.split('/').map(Number);
    const fps = n/d;
    const [w,h] = input.aspect.split(':').map(Number);
    const audio = streams.some(s => s.codec_type === 'audio');
    const info = {width,height,fps,duration,audio};
    if (!width || !height || !(duration>0 && fps>0 && isFinite(fps))) throw Error('无法读取尺寸、时长或帧率');
    asset.duration = +duration.toFixed(3);
    asset.resolution = width+'x'+height;
    if (Math.abs(width/height/(w/h)-1) > .015) return {...info,error:'画幅不匹配'};
    if (input.enableSound === 'on' && !audio) return {...info,error:'缺少音轨'};
    await run(ffmpeg,['-nostdin','-xerror',...args,'-map','0:v:0','-map','0:a:0?','-f','null','-'],options);
    return {...info,valid:true,confirm:Math.abs(duration-Number(input.duration))>1/fps+.00001};
  } catch (e) {
    return {error:'解码检查失败 · '+(e.code === 'ENOENT' ? '请安装 FFmpeg 与 ffprobe' : '请检查成片文件')};
  }
}

// 按提交时的整板边界等比切分。只处理第一张，其他产出保留在整板历史。
async function splitGeneratedGrid(ctx, job, original) {
  const { default: sharp } = await import('sharp');
  const { readFile } = await import('node:fs/promises');
  const { layout, targets } = job.story;
  const image = sharp(await readFile(original.url), { limitInputPixels: 64 * 1024 * 1024 }).rotate();
  const meta = await image.metadata();
  const { width, height } = meta.autoOrient || meta;
  const tiles = [];
  for (const [i, cell] of layout.rects.entries()) {
    if (!targets.includes(cell.id)) continue;
    const [x, y, w, h] = cell.rect;
    const left = Math.round(x * width / layout.width), top = Math.round(y * height / layout.height);
    const box = { left, top, width: Math.round((x + w) * width / layout.width) - left,
      height: Math.round((y + h) * height / layout.height) - top };
    const bytes = await image.clone().extract(box).png().toBuffer();
    const tile = { id: original.id + '-shot-' + i, type: 'image', name: job.name + ' · 镜头 ' + (i + 1),
      imageCategory: 'shot', cellId: cell.id, resolution: box.width + 'x' + box.height,
      url: 'data:image/png;base64,' + bytes.toString('base64') };
    await saveAsset(ctx.projectDir, job.boardId, tile);
    await saveThumbnail(ctx.projectDir, job.boardId, tile).catch(e => console.warn('分镜缩略图保存失败', tile.id, e.message));
    tiles.push(tile);
  }
  return tiles;
}

async function videoThumbnail(asset, temp) {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { dirname, join } = await import('node:path');
  const run = promisify(execFile);
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  const ffprobe = process.env.FFPROBE_PATH || join(dirname(ffmpeg), 'ffprobe');
  const options = { windowsHide: true, timeout: 15000 };
  const input = ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm', '-i', asset.url];
  await run(ffmpeg, ['-nostdin', '-threads', '1', ...input, '-map', '0:v:0', '-frames:v', '1',
    '-vf', "scale='min(iw,480)':'min(ih,480)':force_original_aspect_ratio=decrease",
    '-c:v', 'libwebp', '-quality', '80', '-threads', '1', '-f', 'webp', temp], options);
  // 缩略图不能提供原始分辨率和时长。缺少 ffprobe 时仍保留抽帧结果。
  try {
    const { stdout } = await run(ffprobe, [...input, '-select_streams', 'v:0', '-show_entries',
      'stream=width,height,duration:stream_side_data=rotation:format=duration', '-of', 'json'], options);
    const { streams: [video], format } = JSON.parse(stdout);
    const rotated = video.side_data_list?.some(s => Math.abs(s.rotation) % 180 === 90);
    const { width, height } = video;
    if (width && height && Math.max(width, height) <= 8192) asset.resolution = rotated ? height + 'x' + width : width + 'x' + height;
    const duration = Number(video.duration) || Number(format?.duration);
    if (duration > 0 && Number.isFinite(duration)) asset.duration = +duration.toFixed(2);
  } catch (error) {
    console.warn('[video_storyboard] 读取视频信息失败', asset.id, error.stderr?.trim() || error.message);
  }
}

// 缩略图从本地原件派生，不保存访问地址。先写临时文件，完整编码后再发布。
async function saveThumbnail(projectDir, boardId, asset) {
  const { join } = await import('node:path');
  const { mkdir, readFile, rename, rm, stat } = await import('node:fs/promises');
  const folder = join(projectDir, 'data', 'storyboards', boardId, 'thumbnails');
  const temp = join(folder, crypto.randomUUID() + '.part');
  await mkdir(folder, { recursive: true });
  try {
    if (asset.type === 'video') await videoThumbnail(asset, temp);
    else {
      const { default: sharp } = await import('sharp');
      const image = sharp(await readFile(asset.url), { limitInputPixels: 64 * 1024 * 1024 });
      const meta = await image.metadata();
      const { width, height } = meta.autoOrient || meta;
      if (width && height && Math.max(width, height) <= 8192) asset.resolution = width + 'x' + height;
      await image.rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toFile(temp);
    }
    if (!(await stat(temp)).size) throw Error('缩略图为空');
    await rename(temp, join(folder, asset.id + '.webp'));
  } finally {
    await rm(temp, { force: true });
  }
}

// 手动上传和后台生成共用同一个文件。转码完成后原子替换，旧封面在失败时仍可用。
async function saveCover(ctx, boardId, input) {
  if (typeof boardId !== 'string' || !/^[\w-]{1,80}$/.test(boardId)) throw Error('无效的封面项目 ID');
  const { join } = await import('node:path');
  const { mkdir, readFile, rename, rm, writeFile } = await import('node:fs/promises');
  const { default: sharp } = await import('sharp');
  const folder = join(ctx.projectDir, 'data', 'storyboards', boardId);
  const temp = join(folder, crypto.randomUUID() + '.part');
  // Windows 下用内存输入，避免图片处理库长期持有原图的文件句柄。
  const image = sharp(typeof input === 'string' ? await readFile(input) : input, { limitInputPixels: 64 * 1024 * 1024 });
  const { format } = await image.metadata().catch(() => { throw Error('无法读取封面，请检查图片格式或尺寸'); });
  if (!['jpeg', 'png', 'webp', 'avif', 'heif'].includes(format)) throw Error('请使用 JPG、PNG、WebP 或 AVIF 图片');
  const data = await image.rotate().webp({ quality: 92 }).toBuffer();
  await mkdir(folder, { recursive: true });
  try {
    await writeFile(temp, data, { flag: 'wx' });
    await rename(temp, join(folder, 'cover.webp'));
  } finally {
    await rm(temp, { force: true });
  }
}

function coverBusy(state, boardId) {
  return state.jobs.some(j => j.boardId === boardId && j.cover && pending(j));
}

function refreshCover(state, boardId, version = 'upload:' + crypto.randomUUID()) {
  state.covers = { ...state.covers, [boardId]: version };
}

async function uploadCover({ boardId, data }, ctx) {
  accountId(ctx);
  if (typeof data !== 'string' || !data) throw Error('请选择封面图片');
  if (coverBusy(read(ctx), boardId)) throw Error('封面正在生成，请稍后上传');
  await saveCover(ctx, boardId, Buffer.from(data, 'base64'));
  const state = read(ctx);
  refreshCover(state, boardId);
  write(ctx, state);
  return state;
}

// 只从本项目已完成的封面任务取原图，不接受客户端传来的文件路径。
async function selectCover({ boardId, imageId }, ctx) {
  accountId(ctx);
  const snapshot = read(ctx);
  if (coverBusy(snapshot, boardId)) throw Error('封面正在生成，请稍后切换');
  const job = snapshot.jobs.find(j => j.boardId === boardId && j.cover && j.status === 'completed'
    && j.images?.some(a => a.id === imageId));
  const image = job?.images.find(a => a.id === imageId);
  if (!image || !/^image-[\w-]+$/.test(imageId)) throw Error('未找到该项目的封面版本');
  const { join, parse } = await import('node:path');
  const { dir, name } = parse(image.url);
  if (dir !== join(ctx.projectDir, 'data', 'storyboards', boardId, 'assets') || name !== imageId) {
    throw Error('封面原图不在当前项目素材目录');
  }
  await saveCover(ctx, boardId, image.url);
  const state = read(ctx);
  refreshCover(state, boardId, 'image:' + imageId);
  write(ctx, state);
  return state;
}

function read(ctx) {
  const state = ctx.readConfig(file) || { revision: 0, jobs: [] };
  // 老队列可能没有并发配置，显式的 null 表示用户选择了串行执行。
  if (state.concurrency === undefined) state.concurrency = { image: 5, video: 3 };
  state.requireStoryboard ??= true;
  state.notifications = { export: state.notifications?.export !== false, video: state.notifications?.video !== false, grid: state.notifications?.grid !== false };
  return state;
}
function write(ctx, state) {
  state.revision++;
  ctx.writeConfig(file, state);
}

// 新图排在原参考图之后，参考视频和音频的 Mixed 序号一起顺延。
function attachImages(job, images) {
  const input = job.input;
  const count = input.images.length;
  input.prompt = input.prompt.replace(/\{\{Mixed (\d+)\}\}/g, (token, n) =>
    Number(n) > count ? '{{Mixed ' + (Number(n) + images.length) + '}}' : token);
  input.images.push(...images.map(a => a.url));
  input.mode = 'mixed2video';
  job.refs.push(...images.map(a => a.id));
}

const pending = job => ['running', 'queued', 'pausing', 'paused'].includes(job.status);
const shotBusy = (jobs, job) => jobs.some(j => pending(j) && j.boardId === job.boardId &&
  j.shot?.clipId === job.shot.clipId && j.shot.time === job.shot.time);
const executing = job => job.suspended || ['running', 'pausing'].includes(job.status);

function fail(state, job, error) {
  job.status = 'failed';
  job.failedAt = Date.now();
  job.error = error;
  delete job.suspended;
  const child = state.jobs.find(j => j.dependsOn === job.id && pending(j));
  if (child) {
    child.status = 'skipped';
    job.error += '，已跳过该片段的视频';
  }
}

// 语音工作流使用固定节点名，跨项目串行，避免并发重名。
function advance(ctx, state, recover = true) {
  const live = recover && new Set(ctx.listRunningTasks().map(t => t.taskId));
  const active = { image: 0, video: 0, audio: 0 };
  const kind = job => job.kind || 'video';
  const start = [];
  let changed = false;
  for (const job of state.jobs) {
    const interrupted = executing(job) || (job.pendingSave && job.status === 'failed' &&
      job.error?.startsWith('保存中断，重试仅下载'));
    if (live && interrupted && !live.has(job.id) && !saving.has(saveKey(ctx, job))) {
      delete job.queryOnly;
      if (job.pendingSave && ctx.projectDir) {
        // 仅恢复已拿到结果的保存步骤，沿用并发限制，绝不重发工作流。
        job.status = 'queued';
        delete job.suspended;
        delete job.failedAt;
        delete job.error;
      } else {
        const query = job.kind === 'video' && job.input?.plugin === 'libtv';
        fail(state, job, query ? '服务已重启，请先回查视频，避免重复生成' : '服务已重启，请核对工作流记录后再重试');
      }
      changed = true;
    } else if (job.status === 'running' || job.status === 'pausing') {
      active[kind(job)]++;
    }
  }
  for (const job of state.jobs) {
    if (job.status !== 'queued') continue;
    const type = kind(job);
    if (!state.concurrency && active.image + active.video + active.audio) break;
    if (state.concurrency && active[type] >= (type === 'audio' ? 1 : state.concurrency[type])) continue;
    if (!job.pendingSave && job.dependsOn && !job.attached) {
      const parent = state.jobs.find(j => j.id === job.dependsOn);
      if (parent && pending(parent)) continue;
      if (parent?.status !== 'completed' || !parent.images?.length) {
        job.status = 'skipped';
        changed = true;
        continue;
      }
      // 入参和引用一起保存，失败重试时直接复用，避免再次顺延 Mixed 序号。
      attachImages(job, parent.images);
      job.attached = true;
    }
    changed = true;
    job.status = 'running';
    if (job.suspended) {
      delete job.suspended;
      if (!ctx.controlWorkflow?.(job.id, 'resume')) {
        fail(state, job, '无法继续原执行，请核对工作流记录后再重试');
        continue;
      }
    } else start.push(job);
    active[type]++;
  }
  if (changed) write(ctx, state);
  for (const job of start) {
    void run(ctx, job).catch(error => console.error('[video_storyboard] 保存任务结果失败', job.id, error));
  }
}

function saveSettings({ requireStoryboard, concurrency, defaultModels, notifications }, ctx) {
  const valid = value => Number.isSafeInteger(value) && value >= 1;
  if (concurrency !== null && (!valid(concurrency?.image) || !valid(concurrency?.video))) {
    throw Error('图片和视频并发数必须是正整数');
  }
  const state = read(ctx);
  if (typeof requireStoryboard === 'boolean') state.requireStoryboard = requireStoryboard;
  if (notifications) {
    for (const key of ['export', 'video', 'grid']) {
      if (typeof notifications[key] === 'boolean') state.notifications[key] = notifications[key];
    }
  }
  if (defaultModels) {
    const { image, video } = defaultModels;
    if (typeof image !== 'string' || typeof video !== 'string' || !video.trim()) throw Error('无效的默认模型');
    const options = generationOptions(null, ctx);
    if ((image && !options.imageModels.includes(image)) || !options.videoModels.includes(video)) throw Error('管理员未开放该模型');
    state.defaultModels = { image, video };
  }
  state.concurrency = concurrency && { image: concurrency.image, video: concurrency.video };
  write(ctx, state);
  advance(ctx, state);
  return state;
}

function onPaused(ctx, id) {
  const state = read(ctx);
  const job = state.jobs.find(j => j.id === id);
  if (job?.status !== 'pausing') return;
  job.status = 'paused';
  job.suspended = true;
  write(ctx, state);
  advance(ctx, state, false);
}

async function run(ctx, job) {
  const paused = () => onPaused(ctx, job.id);
  const progress = value => {
    const state = read(ctx);
    const current = state.jobs.find(j => j.id === job.id);
    if (!current || !['running', 'pausing'].includes(current.status)) return;
    current.progress = value;
    write(ctx, state);
  };
  let outcome, result, partial, videoTask;
  try {
    if (!job.pendingSave && !job.queryOnly) checkGeneration(job, generationOptions(null, ctx));
    if (job.pendingSave) outcome = job.pendingSave;
    else if (job.kind === 'audio') {
      // text_to_voice 只有一个 prompt。保留队列原文，重试时不会重复拼接。
      const { voicePrompt, ...input } = job.input;
      if (input.plugin === 'libtv') {
        input.audioPurpose = job.promptId ? 'voiceSample' : 'speech';
        const style = voicePrompt?.replace(/[，。,.]+$/, '');
        if (job.promptId && input.model.startsWith('seed-audio-')) {
          input.prompt = (style ? style + '，' : '') + '单人干声，无配乐、无音效，只说：“' + input.prompt + '”';
        } else if (style) input.prompt = style + '，说：“' + input.prompt + '”';
      }
      result = await ctx.runWorkflow(job.id, audioWorkflowId, input, paused, progress);
      outcome = { status: 'completed', audio: audioResult(result, job) };
    } else if (job.kind === 'image') {
      const accepted = job.story ? event => {
        if (event.type !== 'workflow:accepted' || !event.executionId) return;
        const state = read(ctx);
        const current = state.jobs.find(j => j.id === job.id);
        if (!current || !executing(current)) return;
        current.executionId = event.executionId;
        write(ctx,state);
      } : undefined;
      result = await ctx.runWorkflow(job.id, imageWorkflows[job.mode], job.input, paused, progress, accepted);
      if (job.story && (result?.executionId || result?.timedOut)) {
        const state = read(ctx);
        const current = state.jobs.find(j => j.id === job.id);
        if (current) {
          current.executionId = result.executionId || current.executionId;
          current.uncertain = !!result.timedOut;
          write(ctx,state);
        }
      }
      outcome = { status: 'completed', images: imageResults(result, job) };
    } else {
      // 旧队列可能仍保存整片引用，禁止后台恢复时直接提交。
      if (job.edit && !job.queryOnly && (!job.edit.cropped || job.input?.videos?.length !== 1)) {
        throw Error('修改任务缺少裁剪后的选区视频，请重试');
      }
      const input = videoWorkflowInput(job);
      // 工作流受理时就落盘。回查本身也有执行 ID，不能覆盖原生成记录。
      const onEvent = !job.queryOnly && input.plugin === 'libtv' ? event => {
        if (event.type !== 'workflow:accepted' || !event.executionId) return;
        const state = read(ctx);
        const current = state.jobs.find(j => j.id === job.id);
        if (!current || !executing(current) || current.queryOnly) return;
        current.videoTask = { executionId: event.executionId, videoNodePrefix: input.videoNodePrefix,
          ...(input.projectUuid && { projectUuid: input.projectUuid }) };
        write(ctx, state);
      } : undefined;
      result = await ctx.runWorkflow(job.id, workflowId, input, paused, progress, onEvent);
      if (!job.queryOnly && input.plugin === 'libtv' && result?.executionId) {
        const step = result.steps?.find(s => s.nodeType === 'libtv_generate_video' && s.status !== 'skipped');
        videoTask = { ...step?.output?.task, executionId: result.executionId };
        // 旧版插件只返回 urls，仍可用实际执行入参补齐画布与节点名。
        if (!videoTask.projectUuid && step?.input?.projectUuid) videoTask.projectUuid = step.input.projectUuid;
        // 有前缀时插件会改写默认节点名，回查保留首次提交的前缀。
        if (!videoTask.nodeName && !step?.input?.videoNodePrefix && step?.input?.nodeName) videoTask.nodeName = step.input.nodeName;
        if (input.videoNodePrefix && videoTask.nodeName !== '工作流生成视频-' + result.executionId) {
          videoTask.videoNodePrefix = input.videoNodePrefix;
        }
      }
      const query = job.queryOnly ? queriedVideo(result, job.videoTask) : null;
      if (query) {
        videoTask = { ...job.videoTask, ...query.task, executionId: job.videoTask.executionId };
        if (query.message) throw Error(query.message);
        delete videoTask.progressPercent;
      }
      const url = query?.url ?? resultUrl(result);
      // 在下载替换 url 前记录生成来源。回查属于原生成执行，不使用查询工作流的执行 ID。
      const origin = { plugin: job.input.plugin, workflowId, executionId: videoTask ? videoTask.executionId : result?.executionId };
      for (const key of ['projectUuid', 'taskId', 'nodeKey', 'nodeName']) {
        if (videoTask?.[key] != null) origin[key] = String(videoTask[key]);
      }
      if (/^https?:\/\//i.test(url)) {
        const remote = new URL(url);
        if (!remote.username && !remote.password) origin.remoteUrl = remote.origin + remote.pathname;
      }
      // 工作流文本已包含 Mixed 编号和音色声明。素材保留可编辑原文和最终参考列表。
      const { aspect, duration, quality, model, enableSound } = job.input;
      const prompt = job.videoPrompt?.prompt ?? (!job.input.prompt.includes('{{Mixed ') ? job.input.prompt : '');
      const video = { id: 'video-' + job.id, name: job.name + ' · ' + new Date().toTimeString().slice(0, 8),
        url, generated: true, type: 'video', videoTask: origin, duration: +duration, resolution: '',
        ...(prompt && { videoPrompt: { prompt, assetIds: job.refs || [], aspect, duration, quality, model, enableSound,
          ...(job.videoPrompt?.mode === 'frames2video' && { mode: 'frames2video' }) } }) };
      outcome = { status: 'completed', video };
    }
    if (ctx.projectDir) {
      const state = read(ctx);
      const current = state.jobs.find(j => j.id === job.id);
      if (!current || !['running', 'pausing'].includes(current.status)) return;
      // 保存付费结果，重试下载或服务重启时不再调用生成工作流。
      partial = outcome;
      current.pendingSave = outcome;
      if (videoTask) current.videoTask = videoTask;
      current.status = 'running';
      current.usage ??= usageFor(job, Date.now());
      saving.add(saveKey(ctx, job));
      write(ctx, state);
      for (const asset of outcome.images || [outcome.audio || outcome.video]) {
        await saveAsset(ctx.projectDir, job.boardId, asset, !!job.pendingSave);
        if (asset.type !== 'audio') {
          await saveThumbnail(ctx.projectDir, job.boardId, asset).catch(error => {
            console.warn('[video_storyboard] 缩略图生成失败，保留原件', asset.id, error.stderr?.trim() || error.message);
          });
        }
      }
      if (job.story?.type === 'grid' && job.story.autoSplit) {
        outcome.tiles = await splitGeneratedGrid(ctx, job, outcome.images[0]);
      }
      if (job.story?.type === 'video') outcome.media = await inspectMovie(outcome.video,job.input);
      if (job.cover) await saveCover(ctx, job.boardId, outcome.images[0].url);
    }
  } catch (error) {
    const detail = error.cause?.message || error.message || String(error);
    outcome = { status: 'failed', error: partial ? '素材已生成，保存失败，重试仅下载：' + detail : detail };
  } finally {
    saving.delete(saveKey(ctx, job));
  }
  // 等待期间可能又入队了其他片段，不能写回早先的整个快照。
  const state = read(ctx);
  const current = state.jobs.find(j => j.id === job.id);
  if (!current || !['running', 'pausing'].includes(current.status)) return;
  if (videoTask) current.videoTask = videoTask;
  delete current.queryOnly;
  if (outcome.status === 'failed') {
    if (partial) current.pendingSave = partial;
    fail(state, current, outcome.error);
  } else {
    delete current.progress;
    const generatedAt = Math.max(Date.now(), (state.lastGeneratedAt || 0) + 1);
    state.lastGeneratedAt = generatedAt;
    for (const asset of outcome.images || [outcome.audio || outcome.video]) asset.generatedAt = generatedAt;
    for (const tile of outcome.tiles || []) tile.generatedAt = generatedAt;
    current.usage ??= usageFor(job, generatedAt);
    delete current.pendingSave;
    // 仅保留重新生成需要的选项，上传地址和完整输入仍随任务完成清除。
    if (job.kind === 'audio') current.settings = { plugin: job.input.plugin, voiceId: job.input.voiceId };
    if (job.kind === 'image') current.settings = { aspect: job.input.aspect };
    delete current.input;
    delete current.videoPrompt;
    Object.assign(current, outcome);
    if (current.cover) refreshCover(state, current.boardId, 'job:' + current.id);
  }
  write(ctx, state);
  // 同时完成的其他任务可能已从宿主移除，但回调尚未落盘。
  advance(ctx, state, false);
}

// 只挪动排队中的任务。即使出图已成功，也要保持它和视频在同一行。
function reorderQueue({ boardId, id, targetId, after }, ctx) {
  const state = read(ctx);
  const groups = new Map();
  for (const job of state.jobs) {
    if (job.boardId !== boardId) continue;
    const key = job.dependsOn || job.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(job);
  }
  const waiting = [...groups.values()].filter(group => group.find(pending)?.status === 'queued');
  const source = groups.get(id);
  const target = targetId ? groups.get(targetId) : waiting[0];
  if (!waiting.includes(source) || !waiting.includes(target)) throw Error('排队状态已变化，请刷新后重试');
  if (source === target) return state;
  const rest = state.jobs.filter(job => !source.includes(job));
  const index = after && targetId ? rest.indexOf(target.at(-1)) + 1 : rest.indexOf(target[0]);
  rest.splice(index, 0, ...source);
  state.jobs = rest;
  write(ctx, state);
  advance(ctx, state);
  return state;
}

// 按生成链处理，选中出图或视频都能控制同批次的关联步骤，不影响独立任务。
function controlQueue({ boardId, ids, action, replacement }, ctx) {
  if (!boardId || !Array.isArray(ids) || !ids.length || !['pause', 'resume', 'cancel', 'retry', 'query', 'deleteEdit'].includes(action)) {
    throw Error('无效的队列操作');
  }
  const state = read(ctx);
  const jobs = state.jobs.filter(j => j.boardId === boardId);
  const selected = jobs.filter(j => ids.includes(j.id));
  const chains = new Set(selected.map(j => j.dependsOn || j.id));
  if (action === 'deleteEdit') {
    for (const job of selected) {
      if (!job.edit || pending(job)) throw Error('请先取消修改任务');
      // 保留计费记录，已应用的成片独立存储。
      job.editDeleted = true;
      delete job.input;
      delete job.pendingSave;
    }
  } else if (action === 'query') {
    accountId(ctx);
    const [job] = selected;
    if (ids.length !== 1 || job?.kind !== 'video' || job.status !== 'failed' || job.pendingSave ||
      job.input?.plugin !== 'libtv' || job.videoTask?.status === 'not_submitted') {
      throw Error('该任务没有可回查的 LibTV 视频记录');
    }
    if (replacement && (!job.videoTask || job.videoTask.manual)) job.videoTask = manualVideoTask(job, replacement);
    if (!job.videoTask?.executionId && !job.videoTask?.nodeKey) throw Error('该任务没有可回查的 LibTV 视频记录');
    if (job.clip && jobs.some(j => pending(j) && j.clip === job.clip)) throw Error('该片段已在队列中');
    // 查询失败或结果错配时，旧的远端失败状态不能作为允许再次提交的依据。
    job.videoTask.status = 'unknown';
    delete job.videoTask.progressPercent;
    job.queryOnly = true;
    job.status = 'queued';
    delete job.progress;
    delete job.error;
  } else if (action === 'retry') {
    const busy = new Set(jobs.filter(pending).map(j => j.clip));
    for (const job of selected.filter(j => j.status === 'failed')) {
      if (job.uncertain) throw Error('工作流仍在运行，请先核对原任务');
      if (job.cover && coverBusy(state, job.boardId)) throw Error('该项目已有封面生成任务');
      if (job.shot && shotBusy(jobs, job)) throw Error('该分镜图已在队列中');
      const child = jobs.find(j => j.dependsOn === job.id && j.status === 'skipped');
      if (!job.input && job.kind !== 'image' && ids.length === 1 && replacement?.input?.prompt?.trim()) {
        job.input = replacement.input;
        job.videoPrompt = replacement.videoPrompt;
        job.refs = replacement.refs;
        job.sourceId = replacement.sourceId;
        job.attached = true;
      }
      if (!job.input || (child && !child.input)) throw Error('旧任务缺少生成参数，请从片段重新提交');
      if (job.clip && busy.has(job.clip)) {
        if (ids.length === 1) throw Error(job.name + ' 已在队列中');
        continue;
      }
      const options = generationOptions(null, ctx);
      if (!job.pendingSave) checkGeneration(job, options);
      if (child) checkGeneration(child, options);
      delete job.error;
      delete job.progress;
      const owner = accountId(ctx);
      delete job.queryOnly;
      if (!job.pendingSave) {
        job.owner = owner;
        delete job.videoTask;
      }
      job.status = 'queued';
      if (child) {
        child.owner = owner;
        child.status = 'queued';
      }
    }
  } else {
    const targets = jobs.filter(j => pending(j) && chains.has(j.dependsOn || j.id));
    for (const job of targets) {
      if (job.pendingSave && job.status === 'running') continue;
      if (action === 'pause' && job.status === 'running') {
        if (!ctx.controlWorkflow?.(job.id, 'pause')) throw Error('请更新并重启服务端以暂停执行中的任务');
        job.status = 'pausing';
      } else if (action === 'pause' && job.status === 'queued') {
        job.status = 'paused';
      } else if (action === 'resume' && job.status === 'pausing') {
        ctx.controlWorkflow(job.id, 'resume');
        job.status = 'running';
      } else if (action === 'resume' && job.status === 'paused') {
        job.status = 'queued';
      } else if (action === 'cancel') {
        if (executing(job)) ctx.controlWorkflow?.(job.id, 'cancel');
        job.status = 'cancelled';
        delete job.suspended;
        delete job.pendingSave;
        delete job.input;
      }
    }
  }
  write(ctx, state);
  advance(ctx, state);
  return state;
}

function audioParams(input) {
  const { plugin, model, prompt, voiceId, voicePrompt } = input || {};
  if (!['libtv', 'minimax', 'qianyin', 'fish-audio'].includes(plugin) || (plugin !== 'qianyin' && !model?.trim())) throw Error('请选择语音服务与模型');
  if (!prompt?.trim()) throw Error('请输入语音文本');
  const style = plugin === 'libtv' && model.startsWith('seed-audio-') && voicePrompt?.trim();
  return { plugin, model, prompt, voiceId, ...(style && { voicePrompt: style }) };
}

// 整批校验后一次落盘。共享设定按 promptId 排重，独立片段按 clip 排重。
function enqueueBatch({ batchId, boardId, boardTitle, items }, ctx) {
  const owner = accountId(ctx);
  if (!ctx.runWorkflow) throw Error('请更新并重启 Flow Spaces 服务端以启用后台生成');
  if (!batchId || !boardId || !Array.isArray(items) || !items.length) throw Error('请选择片段');
  const state = read(ctx);
  if (state.jobs.some(j => j.batchId === batchId && j.boardId === boardId)) return state;
  const active = state.jobs.filter(j => j.boardId === boardId && pending(j));
  const busy = new Set(active.map(j => j.clip));
  const presets = new Set(active.map(j => j.promptId));
  const jobs = [];
  for (const [i, item] of items.entries()) {
    const { clip, name, sourceId, image, video, promptId, audio } = item;
    const key = batchId + '-' + i;
    if (promptId) {
      if (typeof promptId !== 'string' || !name?.trim() || clip || video || !!audio === !!image) throw Error('设定生成参数无效');
      if (presets.has(promptId)) throw Error(name + ' 已在队列中，请取消勾选');
      presets.add(promptId);
      const base = { batchId, boardId, promptId, refs: [], status: 'queued' };
      if (audio) {
        jobs.push({ ...base, id: key + '-audio', kind: 'audio', name: '音色基准 · ' + name,
          speakerName: name, input: audioParams(audio) });
      } else {
        if (image.mode !== 'text_to_image' || !image.input?.prompt?.trim() || !image.input.model?.trim()) throw Error(name + ' 缺少生图参数');
        jobs.push({ ...base, id: key + '-image', kind: 'image', name, promptName: name, mode: image.mode, input: image.input });
      }
      continue;
    }
    if (audio) throw Error('缺少发音人设定');
    if (!clip || (!image && !video)) throw Error('缺少片段生成参数');
    if (busy.has(clip)) throw Error(name + ' 已在队列中，请取消勾选');
    busy.add(clip);
    const base = { batchId, boardId, clip, status: 'queued' };
    if (image?.story) {
      const { story, mode, input, refs } = image;
      if (video || mode !== 'image_to_image' || !input?.prompt?.trim() || !input.images?.length ||
          story.type !== 'grid' || story.clipId !== clip || !story.autoSplit || !story.targets?.length ||
          !story.cells?.length || story.layout?.rects?.length !== story.cells.length ||
          !(story.layout.width > 0 && story.layout.height > 0)) throw Error(name + ' 故事板参数不完整');
      if (state.jobs.some(j => j.boardId === boardId && (pending(j) || j.uncertain || j.pendingSave) &&
          (j.story?.clipId === clip || j.shot?.clipId === clip))) throw Error(name + ' 分镜已有任务');
      jobs.push({ batchId, boardId, id: key + '-image', name: name + ' · 故事板', kind: 'image',
        status: 'queued', mode, input, refs, story });
      continue;
    }
    if (image) {
      if (!Object.hasOwn(imageWorkflows, image.mode) || !image.input?.prompt?.trim()) throw Error(name + ' 缺少生图参数');
      jobs.push({ ...base, id: key + '-image', name: name + ' · 参考图', kind: 'image',
        mode: image.mode, input: image.input, refs: image.refs || [] });
    }
    if (video) {
      if (!video.input?.prompt?.trim() || !Array.isArray(video.input.images)) throw Error(name + ' 缺少视频参数');
      jobs.push({ ...base, id: key + '-video', name: name + ' · 视频', kind: 'video', sourceId,
        input: video.input, videoPrompt: video.videoPrompt, refs: video.refs || [], dependsOn: image ? key + '-image' : undefined });
    }
  }
  const options = generationOptions(null, ctx);
  for (const job of jobs) {
    checkGeneration(job, options);
    Object.assign(job, { owner, boardTitle });
  }
  state.jobs.push(...jobs);
  write(ctx, state);
  advance(ctx, state);
  return state;
}

function enqueue(job, ctx) {
  const owner = accountId(ctx);
  if (!ctx.runWorkflow) throw Error('请更新并重启 Flow Spaces 服务端以启用后台生成');
  if (!job?.id || !job.boardId || !job.input?.prompt?.trim()) throw Error('缺少生成参数');
  const video = job.kind === 'video';
  if (job.kind === 'image' && !Object.hasOwn(imageWorkflows, job.mode)) throw Error('无效的图片生成模式');
  if (video && !job.clip && !job.regenerateId) throw Error('请选择片段');
  const state = read(ctx);
  if (state.jobs.some(j => j.id === job.id)) return state;
  if (job.story && (!job.story.clipId || !Array.isArray(job.story.targets) ||
      (video ? job.story.type !== 'video' || job.story.clipId !== job.clip || !Array.isArray(job.story.cells)
        : !job.story.targets.length || !['grid','repair','cell'].includes(job.story.type)))) throw Error('故事板任务参数不完整');
  if (job.story && !video && state.jobs.some(j => j.boardId === job.boardId && j.story?.clipId === job.story.clipId &&
      (pending(j) || j.uncertain || j.pendingSave) && j.kind === 'image' && j.story.targets.some(id => job.story.targets.includes(id)))) {
    throw Error('分镜格已有任务，请先查询原任务');
  }
  if (job.shot) {
    const { clipId, time, form } = job.shot;
    if (job.kind !== 'image' || job.mode !== 'image_to_image' || job.clip || job.cover || job.replace ||
        !clipId || !Number.isFinite(time) || time < 0 || !Array.isArray(form?.assetIds)) throw Error('无效的分镜图任务');
    if (shotBusy(state.jobs, job)) throw Error('该分镜图已在队列中');
  }
  if (job.cover && (job.kind !== 'image' || job.clip || job.replace)) throw Error('无效的封面任务');
  if (job.cover && coverBusy(state, job.boardId)) throw Error('该项目已有封面生成任务');
  if (video && job.clip && state.jobs.some(j => j.kind !== 'image' && j.boardId === job.boardId && j.clip === job.clip && pending(j))) {
    throw Error('该片段已在生成队列中');
  }
  checkGeneration(job, generationOptions(null, ctx));
  if (video && job.clip) state.jobs = state.jobs.filter(j => j.story || !(!!j.edit === !!job.edit && j.kind !== 'image' && j.status === 'failed' && j.clip === job.clip && j.boardId === job.boardId));
  state.jobs.push({ ...job, owner, usage: undefined, pendingSave: undefined, queryOnly: undefined, videoTask: undefined, status: 'queued' });
  write(ctx, state);
  advance(ctx, state);
  return state;
}

export default {
  generationOptions, generationSettings, saveGenerationSettings,
  async ensureStoryboardDirectory({ directory }, ctx) {
    accountId(ctx);
    if (typeof directory !== 'string' || !/^storyboards\/[\w-]{1,80}$/.test(directory)) throw Error('无效的分镜目录');
    const { mkdir } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const folder = join(ctx.projectDir, 'data', directory);
    await mkdir(folder, { recursive: true });
    return folder;
  },
  uploadCover,
  selectCover,
  getSharedStats,
  saveSettings,
  setQueueConcurrency: saveSettings,
  enqueueBatch,
  reorderQueue,
  controlQueue,
  videoQueue(_, ctx) {
    const state = read(ctx);
    if (ctx.runWorkflow) advance(ctx, state);
    return state;
  },
  enqueueVideo: (job, ctx) => enqueue({ ...job, kind: 'video' }, ctx),
  enqueueImage: (job, ctx) => enqueue({ ...job, kind: 'image' }, ctx),
  enqueueAudio({ id, boardId, boardTitle, name, input, promptId, speakerName, referenceTarget }, ctx) {
    return enqueue({ id, boardId, boardTitle, name, promptId, speakerName, referenceTarget, kind: 'audio', refs: [], input: audioParams(input) }, ctx);
  },
  dismissVideoError({ id }, ctx) {
    const state = read(ctx);
    state.jobs = state.jobs.filter(j => !(j.status === 'failed' && j.id === id)
      && !(j.status === 'skipped' && j.dependsOn === id));
    write(ctx, state);
    return state;
  },
};
