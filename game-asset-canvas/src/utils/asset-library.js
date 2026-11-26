// 扩展名用于兼容浏览器对 md/txt 返回空 MIME 或 application/octet-stream。
export const ASSET_UPLOAD_ACCEPT = {
  'image/*': [],
  'text/plain': ['.txt'],
  'text/markdown': ['.md'],
};

export function getAssetType(asset) {
  if (asset?.type === 'text' || asset?.type === 'image') return asset.type;
  if ([asset?.name, asset?.url].some((value) => /\.(md|txt)(?:[?#]|$)/i.test(value || ''))) return 'text';
  if (/^text\/(plain|markdown)(?:;|$)/i.test(asset?.mimeType || '')) return 'text';
  return 'image';
}

export function getAssetText(asset) {
  if (typeof asset?.text === 'string') return asset.text;
  return typeof asset?.content === 'string' ? asset.content : '';
}
