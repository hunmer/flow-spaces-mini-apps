import { normalizeShotImages, uid } from './model.js';
import { shotImageDraft, shotPreviews } from './shotTimes.js';

export function boardSlots(clip, assets) {
  return shotPreviews(clip.videoPrompt.prompt, clip.shotImages, assets).sort((a, b) => a.start - b.start);
}

// 导入、切图共用段内秒数，新增候选排在前面，不丢失已有表单和产出。
export function bindShots(project, entries, jobs = []) {
  if (!Array.isArray(entries) || !entries.length) throw Error('请选择要回填的镜头');
  const byId = new Map(project.assets.map(a => [a.id, a]));
  const edits = new Map();
  const slices = new Map();
  for (const { clipId, time, outputIds, adoptCell } of entries) {
    const clip = project.clips.find(c => c.id === clipId);
    if (!clip) throw Error('找不到片段');
    const slots = boardSlots(clip, project.assets);
    const matches = slots.filter(s => s.start === time);
    if (matches.length !== 1 || slots.some(s => s !== matches[0] && s.start < matches[0].end && s.end > time))
      throw Error('请按 shotSlots 指定无重叠的镜头起始秒数');
    const slot = matches[0];
    if (jobs.some(j => j.shot?.clipId === clipId && j.shot.time >= time && j.shot.time < slot.end))
      throw Error(slot.label + ' 正在生成，请稍后重试');
    const rows = edits.get(clipId) || new Map();
    if (rows.has(time)) throw Error('同一镜头的候选图请合并传入');
    const draft = shotImageDraft(clip, slot, project.assets, project.assetPrompts);
    const [row] = normalizeShotImages([{ ...draft, ...slot.row,
      outputIds: [...outputIds, ...(slot.row?.outputIds || [])] }], byId);
    if (adoptCell) {
      if (!slices.has(clipId)) slices.set(clipId, new Map());
      slices.get(clipId).set(adoptCell, outputIds[0]);
    }
    rows.set(time, row);
    edits.set(clipId, rows);
  }
  return project.clips.map(clip => {
    const rows = edits.get(clip.id);
    if (!rows) return clip;
    const changed = new Set([...rows.values()].map(r => r.time));
    const selected = slices.get(clip.id);
    if (selected && clip.storyboard) {
      const board = clip.storyboard;
      const cells = board.cells.map(cell => {
        const id = selected.get(cell.id);
        if (!id || cell.locked) return cell;
        return { ...cell, selected: id, review: '', candidates: [...new Set([...cell.candidates, id])] };
      });
      clip = { ...clip, storyboard: { ...board, cells, grid: undefined, token: uid(), revision: board.revision + 1 } };
    }
    return { ...clip, shotImages: [...(clip.shotImages || []).filter(r => !changed.has(r.time)), ...rows.values()]
      .sort((a, b) => a.time - b.time) };
  });
}

export function boardDescription(slots, selected, columns) {
  const chosen = slots.filter(s => selected.includes(s.start));
  if (!chosen.length) return '';
  const map = chosen.map((s, i) => '第' + (i + 1) + '格对应' + s.label).join('，');
  const missing = slots.filter(s => !selected.includes(s.start)).map(s => s.label);
  return '第一张参考图是' + columns + '列' + Math.ceil(chosen.length / columns) + '行的故事板，按从左到右、从上到下读图。'
    + map + '。忽略末尾空格。按剧本时间顺序拍摄全部' + slots.length + '个全屏动态镜头，不展示拼图、分屏或编号。'
    + (missing.length ? missing.join('、') + '没有参考图，按下方文字补全动作并衔接前后镜头。' : '');
}

export function videoBoardDraft(clip, slots, selected, columns, boardId, description) {
  const chosen = slots.filter(s => selected.includes(s.start));
  if (!chosen.length) throw Error('至少选择一张分镜图');
  const form = clip.videoPrompt;
  // 用户可能已经在视频编辑器中保存过一次拼板提示，重做时只替换自动写入的首行。
  const previous = /^@\[([^\]]+)\] 是\d+列\d+行的故事板，按从左到右、从上到下读图。[^\n]*?不展示拼图、分屏或编号。(?:[^\n]*?没有参考图，按下方文字补全动作并衔接前后镜头。)?\n/.exec(form.prompt);
  const script = previous ? form.prompt.slice(previous[0].length) : form.prompt;
  const refs = form.assetIds.filter(id => id !== previous?.[1] || script.includes('@[' + id + ']'));
  const note = description?.trim() || boardDescription(slots, selected, columns);
  const header = '@[' + boardId + '] ' + note.replace(/^第一张参考图(?=是)/, '');
  return { ...clip, videoPrompt: { ...form, mode: undefined, tailOnly: undefined,
    assetIds: [boardId, ...refs], prompt: header + '\n' + script } };
}

// 按边界取整，非整除尺寸也不会漏列、重叠。
export function cellRect(width, height, columns, rows, index) {
  const x = index % columns, y = Math.floor(index / columns);
  const left = Math.round(width * x / columns), top = Math.round(height * y / rows);
  return [left, top, Math.round(width * (x + 1) / columns) - left, Math.round(height * (y + 1) / rows) - top];
}

export function png(canvas, name) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob
    ? resolve(new File([blob], name + '.png', { type: 'image/png' }))
    : reject(Error('无法编码故事板，请降低图片尺寸')), 'image/png'));
}

export async function composeBoard(cells, columns, aspect, name, load, layout) {
  const canvas = document.createElement('canvas');
  const rows = Math.ceil(cells.length / columns);
  const width = Math.floor(Math.min(1536, 4096 / columns, 4096 * aspect / rows));
  const height = Math.floor(width / aspect);
  canvas.width = layout?.width ?? width * columns;
  canvas.height = layout?.height ?? height * rows;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#23262b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const [i, cell] of cells.entries()) {
    const [x, y, width, height] = layout?.rects[i].rect ?? cellRect(canvas.width, canvas.height, columns, rows, i);
    if (cell.asset) {
      const img = await load(cell.asset);
      const scale = Math.min(width / img.naturalWidth, height / img.naturalHeight);
      const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
      const rect = [layout ? x : x + (width - w) / 2, y + (height - h) / 2, w, h];
      ctx.drawImage(img, ...rect);
      cell.onDraw?.(rect);
    } else {
      ctx.fillStyle = '#454952';
      ctx.fillRect(x + 1, y + 1, width - 2, height - 2);
      ctx.fillStyle = 'white';
      ctx.font = 'bold ' + Math.round(Math.min(width, height) / 4) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cell.label.replace(/\D/g, ''), x + width / 2, y + height / 2);
    }
  }
  return png(canvas, name);
}

export async function splitBoard(image, cells, columns, rows, name, layout) {
  const canvas = document.createElement('canvas');
  const files = [];
  for (const [i, cell] of cells.entries()) {
    if (!cell) { files.push(null); continue; }
    const [x, y, w, h] = layout?.rects[i].rect ?? cellRect(image.naturalWidth, image.naturalHeight, columns, rows, i);
    if (!w || !h || (!layout && i >= rows * columns)) throw Error('网格与图片尺寸不匹配');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h);
    files.push(await png(canvas, name + '-' + cell.label));
  }
  return files;
}
