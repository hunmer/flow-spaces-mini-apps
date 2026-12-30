// 分块接收成片，写完才发布到项目素材目录。文件名由服务端分配。
const extensions = {
  video: ['mp4', 'mov', 'm4v', 'webm'],
  audio: ['mp3', 'wav', 'ogg', 'aac', 'flac', 'm4a', 'opus'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'],
};

export default {
  uploadAssetChunk(params, ctx) {
    const kind = Object.keys(extensions).find(key => extensions[key].includes(params.ext));
    if (!kind) throw Error('不支持的媒体格式');
    return saveChunk({ ...params, directory: 'storyboards/shared-uploads/assets' }, ctx, kind);
  },
  saveClipVideoChunk: (params, ctx) => saveChunk(params, ctx, 'video'),
};

async function saveChunk({ directory, uploadId, offset, size, ext, data }, ctx, kind) {
  if (!ctx.user?.id || ctx.user.role === 'guest') throw Error('请先登录');
  if (typeof directory !== 'string' || typeof uploadId !== 'string'
    || !/^storyboards\/[\w-]{1,80}\/assets$/.test(directory) || !/^[\w-]{1,80}$/.test(uploadId)
    || !extensions[kind].includes(ext) || !Number.isSafeInteger(offset) || offset < 0
    || !Number.isSafeInteger(size) || typeof data !== 'string') throw Error('无效的成片参数');
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || offset + bytes.length > size) throw Error('成片大小不符');
  const { join } = await import('node:path');
  const { constants, mkdir, open, rename } = await import('node:fs/promises');
  const folder = join(ctx.projectDir, 'data', directory);
  if (!offset) await mkdir(folder, { recursive: true });
  const temp = join(folder, uploadId + '.part');
  const handle = await open(temp, offset ? constants.O_APPEND | constants.O_WRONLY : 'wx');
  try {
    if ((await handle.stat()).size !== offset) throw Error('上传顺序错误，请重新上传');
    await handle.writeFile(bytes);
  } finally {
    await handle.close();
  }
  if (offset + bytes.length < size) return null;
  const id = kind + '-' + crypto.randomUUID();
  const url = join(folder, id + '.' + ext);
  await rename(temp, url);
  return { id, url, generatedAt: Date.now() };
}
