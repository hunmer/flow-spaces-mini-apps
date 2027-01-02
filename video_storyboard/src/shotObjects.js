// 对象行属于分镜编辑信息。保留正文原有的首次提及，避免重复占用模型的 Mixed 编号。
const objectLine = /^[ \t]*对象[ \t]*[：:]([^\r\n]*)(?:\r?\n|$)/m;
export const withoutShotObjects = text => text.replace(new RegExp(objectLine, 'gm'), '');

export function shotObjects(clip, body, assets, inlineFallback = false) {
  const line = objectLine.exec(body);
  if (!line && !inlineFallback) return;
  const objectPromptIds = new Set(), objectImageIds = new Set();
  for (const [, n, id] of (line?.[1] ?? body).matchAll(/\{\{\s*Mixed(\d+)\s*\}\}|@\[([^\]]+)\]/g)) {
    const promptId = n && clip.promptIds?.[n - 1];
    let image;
    if (promptId) {
      objectPromptIds.add(promptId);
      const options = assets.filter(a => a.promptId === promptId && a.type === 'image');
      image = (clip.videoPrompt.assetIds || []).map(key => options.find(a => a.id === key)).find(Boolean)
        || options.find(a => a.currentVersion) || options[0];
    } else if (id) {
      image = assets.find(a => a.id === id && a.type === 'image');
      if (image?.promptId) objectPromptIds.add(image.promptId);
    }
    if (image) objectImageIds.add(image.id);
  }
  return { objectPromptIds: [...objectPromptIds], objectImageIds: [...objectImageIds] };
}

// 按网格裁剪标注多边形。自由圈选的外接矩形可能覆盖没有被圈到的镜头。
export function markedCells(layout, marks) {
  return layout.rects.filter(({ rect: [x, y, w, h] }) => marks.some(({ points }) => {
    let polygon = points;
    for (const [axis, edge, sign] of [[0, x, 1], [0, x + w, -1], [1, y, 1], [1, y + h, -1]]) {
      const clipped = [];
      let a = polygon.at(-1);
      for (const b of polygon) {
        const start = (a[axis] - edge) * sign;
        const end = (b[axis] - edge) * sign;
        if ((start > 0) !== (end > 0)) {
          clipped.push(a.map((v, i) => v + (b[i] - v) * start / (start - end)));
        }
        if (end > 0) clipped.push(b);
        a = b;
      }
      if (clipped.length < 3) return false;
      polygon = clipped;
    }
    return true;
  })).map(r => r.id);
}
