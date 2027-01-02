import { editVideoForm, round, uid, normalizeShotImages } from './model.js';
import { shotObjects } from './shotObjects.js';
import { boardSlots, cellRect } from './shotBoard.js';
import { shotImageDraft, shotScript, dialogueSpans, shotTimes } from './shotTimes.js';

export const distinct = (ids) => [...new Set(ids.filter(Boolean))];
export const sourceOf = (s) => ({ label: s.label, time: s.start, end: s.end });
export const sameSource = (s, link) => s.start === link.time && s.label === link.label && s.end === link.end;
export const pending = (j) =>
  ['preparing', 'queued', 'running', 'pausing', 'paused'].includes(j.status) || j.uncertain || !!j.pendingSave;

function shotDialogue(text) {
  return dialogueSpans(text)
    .map(({ from, to }) => {
      const cue = text
        .slice(0, from)
        .split(/[，。！？\n]/)
        .at(-1)
        .replace(/^(画面|对白|台词)[：:]/, '')
        .trim();
      return (cue || '对白：') + text.slice(from + 1, to - 1);
    })
    .join('\n');
}

// 只编辑当前镜头正文。素材编号在单镜草稿内独立，合回视频时再映射到片段。
export function storyText(clip, slot, cell) {
  const prompt = cell.script?.prompt ?? slot.body;
  const promptIds = cell.script?.promptIds ?? (prompt.includes('{{') ? clip.promptIds : []);
  return { ...clip, promptIds, videoPrompt: { ...clip.videoPrompt, prompt } };
}

export function editStoryText({ videoPrompt, promptIds = [] }, project) {
  const { prompt } = videoPrompt;
  if (shotTimes(prompt).length) throw Error('请在片段视频提示词中调整镜头标题和时间');
  const text = shotScript({ videoPrompt, promptIds }, { body: prompt }, project.assets, project.assetPrompts);
  return { script: { prompt, promptIds }, dialogue: shotDialogue(text) };
}

export function initialStory(clip, project, slots = boardSlots(clip, project.assets)) {
  const { assets, assetPrompts } = project;
  const form = clip.videoPrompt;
  const refs = form.assetIds.filter((id) => assets.some((a) => a.id === id && !a.shotGrid && !a.storyGrid && a.type !== 'video'));
  const cells = slots.map((s) => {
    const text = shotScript(clip, s, assets, assetPrompts);
    const candidates = distinct(s.items.map((i) => i.asset.id));
    const visual = text
      .split('\n')
      .filter((line) => /^(场景|画面|景别)[：:]/.test(line.trim()))
      .join('\n');
    const description = (visual || text)
      .replace(/([\u4e00-\u9fff]{4,})\1/g, '$1')
      .replace(/(?:，|^)[^，。！？\n：:]*[：:]\s*\{[^{}]+\}|\{[^{}]+\}/gm, '')
      .trim();
    return {
      id: uid(),
      sources: [sourceOf(s)],
      description: s.row?.form.prompt && s.row.form.prompt !== text ? s.row.form.prompt : description,
      dialogue: shotDialogue(text),
      seconds: round(s.end - s.start),
      refs:
        shotObjects(clip, s.body, assets)?.objectImageIds ??
        (s.row?.form.assetIds.length
          ? s.row.form.assetIds
          : refs.filter((id) => assets.some((a) => a.id === id && a.type === 'image'))),
      candidates,
      selected: candidates[0] || '',
      locked: false,
    };
  });
  return {
    schema: 1,
    revision: 0,
    cells,
    unassigned: [],
    ratio: '4:3',
    versions: [],
    processed: [],
  };
}

// 结构只读视频提示词。旧稿中的合并格、独立格和已移除镜头留档，不参与预览及生成。
export function fixedStory(clip, project, slots = boardSlots(clip, project.assets)) {
  const board = clip.storyboard;
  if (!board) return initialStory(clip, project, slots);
  let seed;
  const unused = [...board.cells, ...(board.archived || [])];
  const images = new Set(project.assets.filter((a) => a.type === 'image').map((a) => a.id));
  const cells = slots.map((slot, i) => {
    const index = unused.findIndex((c) => c.sources.length === 1 && sameSource(slot, c.sources[0]));
    if (index < 0) {
      seed ??= initialStory(clip, project, slots);
      return seed.cells[i];
    }
    const [old] = unused.splice(index, 1);
    const incoming = slot.items.map((item) => item.asset.id);
    const candidates = distinct([...old.candidates.filter((id) => images.has(id)), ...incoming]);
    // 生成结果写回镜头后仍需审核，放弃的版本也不能自动采用。
    const awaitingChoice = !old.selected && old.review != null;
    const selected = images.has(old.selected) ? old.selected : awaitingChoice ? '' : incoming[0] || '';
    if (
      selected === old.selected &&
      candidates.length === old.candidates.length &&
      candidates.every((id, k) => id === old.candidates[k])
    )
      return old;
    return { ...old, candidates, selected };
  });
  if (!board.unassigned?.length && cells.length === board.cells.length && cells.every((c, i) => c === board.cells[i]))
    return board;
  return {
    ...board,
    cells,
    archived: unused,
    grid: undefined,
    ...(board.unassigned?.length && { archivedDialogue: board.unassigned, unassigned: [] }),
  };
}

export function timed(cells, duration) {
  const weights = cells.map((c) => (Number.isFinite(c.seconds) && c.seconds > 0 ? c.seconds : 0));
  const total = weights.reduce((a, b) => a + b, 0);
  let start = 0,
    elapsed = 0;
  return cells.map((c, i) => {
    elapsed += weights[i];
    const end = i === cells.length - 1 ? duration : round(duration * (total ? elapsed / total : (i + 1) / cells.length));
    const result = { ...c, start, end };
    start = end;
    return result;
  });
}

// 当前镜头的采用图排在历史候选前，其余镜头的图片保留在原位置。
export function withStory(clip, storyboard, assets) {
  const rows = [...(clip.shotImages || [])];
  const byId = new Map(assets.map((a) => [a.id, a]));
  for (const s of boardSlots(clip, assets)) {
    const cells = storyboard.cells.filter((c) => c.sources.some((link) => sameSource(s, link)));
    const ids = distinct([...cells.map((c) => c.selected), ...cells.flatMap((c) => c.candidates)]).filter(
      (id) => byId.get(id)?.type === 'image'
    );
    if (!ids.length) continue;
    const draft = shotImageDraft(clip, s, assets);
    const [row] = normalizeShotImages([{ ...draft, ...s.row, outputIds: distinct([...ids, ...(s.row?.outputIds || [])]) }], byId);
    if (s.row) rows[rows.indexOf(s.row)] = row;
    else rows.push(row);
  }
  return { ...clip, storyboard, shotImages: rows.sort((a, b) => a.time - b.time) };
}

export function rowCounts(n) {
  if (n === 4) return [2, 2];
  if (n === 5) return [2, 3];
  return Array.from({ length: Math.ceil(n / 3) }, (_, i) => Math.min(3, n - i * 3));
}

export function layoutFor(cells, ratio, width, height, cuts = {}, rows = rowCounts(cells.length)) {
  const [w, h] = ratio.split(':').map(Number);
  // 以格数最多的一行确定统一行高，末行不足时从左依次排入标准列。
  const columns = Math.max(...rows);
  const total = (rows.length * h) / (columns * w);
  width ||= Math.floor(Math.min(4096, 4096 / total, columns * 1280));
  height ||= Math.round(width * total);
  const rects = [];
  let y = 0;
  for (const [r, n] of rows.entries()) {
    const rowColumns = r === rows.length - 1 && columns === 3 ? columns : n;
    const bottom = Math.round(height * (cuts['y' + r] ?? (r + 1) / rows.length));
    let x = 0;
    for (let col = 0; col < n; col++) {
      const right = Math.round(width * (cuts[r + 'x' + col] ?? (col + 1) / rowColumns));
      if (right <= x || bottom <= y || bottom > height || right > width) throw Error('分割线交叉或越界');
      const cell = cells[rects.length];
      rects.push({ id: cell.id, assetId: cell.selected, rect: [x, y, right - x, bottom - y], row: r, col });
      x = right;
    }
    y = bottom;
  }
  return { width, height, rows, rects };
}

// 按片段展示整板任务。进行中每个任务占一格，完成后按实际返回的图片展开。
export function gridHistory(jobs, byId) {
  const waiting = [];
  const ready = [];
  for (const job of jobs) {
    if (job.story?.type !== 'grid') continue;
    if (job.status === 'completed') {
      if (!job.story.cells?.length || !job.story.layout?.rows) continue;
      for (const { id } of job.images || []) {
        const image = byId.get(id);
        if (image?.type === 'image' && image.url) ready.push({ job, image });
      }
    } else if (job.status !== 'failed' && pending(job)) {
      waiting.push({ job });
    }
  }
  ready.sort((a, b) => b.image.generatedAt - a.image.generatedAt);
  return [...waiting.reverse(), ...ready];
}

// 整板生成完成即满足条件，不要求拆分，也不把单镜图片当成整板。
export function generatedBoardClips(project, records) {
  const ids = new Set(records.filter(j => j.boardId === project.boardId && j.story?.type === 'grid' &&
    j.status === 'completed' && j.images?.length).map(j => j.story.clipId));
  for (const clip of project.clips) {
    if (Object.keys(clip.storyboard?.gridSplits || {}).length) ids.add(clip.id);
  }
  return ids;
}

// 首次加载忽略历史结果，同一任务返回多张图片时逐张通知。
export function completedGrids(previous, jobs) {
  if (!previous) return [];
  const done = new Set(previous.filter(j => j.status === 'completed').map(j => j.id));
  const grids = jobs.filter(j => j.story?.type === 'grid' && j.status === 'completed' && !done.has(j.id));
  return gridHistory(grids, new Map(grids.flatMap(j => (j.images || []).map(image => [image.id, image]))));
}

function hasImage(cell, assets) {
  return cell.selected || cell.candidates.some((id) => assets.some((a) => a.type === 'image' && a.id === id));
}

export function frameSummary(text) {
  return text.replace(/@\[[^\]]+\]|\{\{ Mixed\d+ \}\}/g, '').replace(/^对象[：:] *\n/m, '').trim();
}

export function planImages(story, jobs, selected, assets) {
  return story.cells.map((cell, i) => {
    const busy = jobs.some((j) => pending(j) && j.story?.targets.includes(cell.id));
    const skip = cell.locked
      ? '已锁定'
      : busy
        ? '任务未结束'
        : selected
          ? !selected.includes(cell.id) && '未选中'
          : hasImage(cell, assets)
            ? '已有图片'
            : '';
    const refs = cell.refs.filter((id) => assets.some((a) => a.type === 'image' && a.id === id));
    const previous = i && frameSummary(story.cells[i - 1].description);
    const prompt = [
      cell.description,
      previous && '保持前镜人物、服饰与光线连续，前镜为' + previous,
      '只呈现当前镜头，禁止拼图、编号、文字和水印。',
    ]
      .filter(Boolean)
      .join('\n');
    return { cell, i, skip, refs, prompt: cell.description.trim() ? prompt : '' };
  });
}

// 只给现有视频对话框准备临时剧本。保留标题供 useVideoBoard 解析，未编辑的镜头沿用原文。
export function storyVideoDraft(clip, story, project) {
  const slots = boardSlots(clip, project.assets);
  const promptIds = [...(clip.promptIds || [])];
  const form = clip.videoPrompt;
  let prompt = form.prompt;
  const edits = [];
  slots.forEach((slot, i) => {
    const script = story.cells[i].script;
    if (!script) return;
    const start = prompt.indexOf(slot.body, slot.to);
    if (start < 0) throw Error(slot.label + ' 的内容已变，请重新打开故事板');
    const text = script.prompt.replace(/\{\{\s*Mixed(\d+)\s*\}\}/g, (token, n) => {
      const id = script.promptIds[n - 1];
      if (!id) return token;
      if (!promptIds.includes(id)) promptIds.push(id);
      return '{{ Mixed' + (promptIds.indexOf(id) + 1) + ' }}';
    });
    edits.push({ start, end: start + slot.body.length, text: slot.body ? text : '\n' + text + '\n' });
  });
  for (const e of edits.sort((a, b) => b.start - a.start)) prompt = prompt.slice(0, e.start) + e.text + prompt.slice(e.end);
  const videoPrompt = edits.length ? editVideoForm(form, { prompt }, project.assets) : form;
  const assetIds = videoPrompt.assetIds.filter(
    (id) => !project.assets.some((a) => a.id === id && a.storyGrid?.clipId === clip.id && !prompt.includes('@[' + id + ']'))
  );
  return { ...clip, promptIds, videoPrompt: { ...videoPrompt, assetIds } };
}

// 与普通生成共用视频参数和入队流程，仅为故事板成片保留回填及版本校验数据。
export function storyVideoJob(clip, board, grid, assets, duration, width, height) {
  const { story, picked, columns, times } = board;
  const rows = Math.ceil(times.length / columns);
  const cells = timed(story.cells, duration).map((cell, i) => ({
    ...cell,
    used: picked[i],
    imageVersion: assets.find((a) => a.id === picked[i])?.imageVersion,
  }));
  const rects = cells
    .filter((c) => c.used)
    .map((c, i) => ({
      id: c.id,
      assetId: c.used,
      sources: c.sources,
      rect: cellRect(width, height, columns, rows, i),
    }));
  grid.storyGrid = { clipId: clip.id, width, height, rects };
  return {
    type: 'video',
    targets: [],
    clipId: clip.id,
    revision: story.revision,
    token: story.token,
    script: clip.videoPrompt.prompt,
    beforeDuration: clip.duration,
    gridId: grid.id,
    duration,
    cells,
  };
}

export function switchMovie(clips, clipId, sourceId, duration, gridId) {
  const index = clips.findIndex((c) => c.id === clipId);
  if (index < 0 || !(duration >= 0.1)) return clips;
  const delta = round(duration - clips[index].duration);
  return clips.map((c, i) => {
    if (i < index) return c;
    if (i > index) return delta ? { ...c, start: round(c.start + delta) } : c;
    const videoPrompt = { ...c.videoPrompt, assetIds: distinct([...c.videoPrompt.assetIds, gridId]) };
    if (gridId) {
      delete videoPrompt.mode;
      delete videoPrompt.tailOnly;
    }
    return { ...c, sourceId, duration, videoPrompt };
  });
}

export function applyStoryJob(clips, assets, job, fresh) {
  const { story: s } = job;
  const clip = clips.find((c) => c.id === s.clipId);
  const board = clip?.storyboard;
  if (!board || board.processed.includes(job.id) || s.type === 'grid') return clips;
  if (s.type === 'video') {
    if (
      (s.script != null && clip.videoPrompt.prompt !== s.script) ||
      (s.beforeDuration && clip.duration !== s.beforeDuration) ||
      (s.token && s.token !== board.token) ||
      board.revision !== s.revision ||
      clip.sourceId !== job.sourceId ||
      !job.media?.valid ||
      job.media.confirm ||
      !assets.some((a) => a.id === s.gridId) ||
      s.cells.some(
        (c, i) =>
          c.id !== board.cells[i]?.id ||
          c.selected !== board.cells[i]?.selected ||
          ((c.used ?? c.selected) && !assets.some((a) => a.id === (c.used ?? c.selected) && a.imageVersion === c.imageVersion))
      )
    )
      return clips;
    const versions = [...board.versions];
    if (assets.some((a) => a.id === clip.sourceId && a.type === 'video') && !versions.some((v) => v.id === clip.sourceId))
      versions.push({ id: clip.sourceId, duration: clip.duration });
    versions.push({ id: job.video.id, duration: s.duration, gridId: s.gridId });
    const next = { ...board, versions, processed: [...board.processed, job.id] };
    return switchMovie(
      clips.map((c) => (c === clip ? { ...c, storyboard: next } : c)),
      clip.id,
      job.video.id,
      s.duration,
      s.gridId
    );
  }
  const adopt = s.type === 'split';
  // 任务发出后可能已导入图片或收到其他候选，补图不得写入这些格子。
  const fillOnly = s.type === 'split' && (s.fillOnly ?? (!s.regenerate && !s.originalJobId));
  if (adopt && (s.token !== board.token || s.revision !== board.revision ||
      (s.autoSplit && s.script !== clip.videoPrompt.prompt))) return clips;
  const slots = boardSlots(clip, assets);
  const updated = board.cells.map((c) => {
    if (c.locked || !s.targets.includes(c.id)) return c;
    const sources = slots.filter((slot) => c.sources.some((link) => sameSource(slot, link)));
    if (
      !sources.length ||
      (fillOnly && (hasImage(c, assets) || sources.some((slot) => slot.items.length))) ||
      (s.base && (c.selected !== s.base || !assets.some((a) => a.id === s.base && a.imageVersion === s.imageVersion)))
    )
      return c;
    const ids = fresh.filter((a) => !a.cellId || a.cellId === c.id).map((a) => a.id);
    if (!ids.length) return c;
    return {
      ...c,
      candidates: distinct([...c.candidates, ...ids]),
      review: adopt ? '' : ids[0],
      ...(adopt && { selected: ids[0] }),
      history: [
        ...(c.history || []),
        {
          type: s.type,
          base: s.base,
          regions: s.regions,
          originalSize: s.originalSize,
          refs: s.refs,
          options: s.options,
          rect: s.layout?.rects.find((r) => r.id === c.id)?.rect,
          jobId: s.originalJobId || job.id,
          results: ids,
          createdAt: fresh[0].generatedAt,
        },
      ],
    };
  });
  if (updated.every((c, i) => c === board.cells[i])) return clips;
  const next = { ...board, cells: updated, processed: [...board.processed, job.id] };
  if (s.type === 'split' && s.gridImageId) {
    next.gridSplits = { ...board.gridSplits, [s.gridImageId]: { rows: s.layout.rows, cuts: s.cuts } };
  }
  if (adopt) {
    next.grid = undefined;
    next.revision++;
    next.token = uid();
  }
  return clips.map((c) => (c === clip ? withStory(c, next, assets) : c));
}
