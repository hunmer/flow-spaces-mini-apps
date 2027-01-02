import { generation, round, uid, videoModels, qualities, durationRanges, normalizeShotImages } from './model.js';
import { boardSlots } from './shotBoard.js';
import { shotImageDraft, shotScript, dialogueSpans } from './shotTimes.js';

export const distinct = (ids) => [...new Set(ids.filter(Boolean))];
export const sourceOf = (s) => ({ label: s.label, time: s.start, end: s.end });
export const sameSource = (s, link) => s.start === link.time && s.label === link.label && s.end === link.end;
export const pending = (j) =>
  ['preparing', 'queued', 'running', 'pausing', 'paused'].includes(j.status) || j.uncertain || !!j.pendingSave;

export function initialStory(clip, project) {
  const { assets, assetPrompts } = project;
  const form = clip.videoPrompt;
  const refs = form.assetIds.filter((id) => assets.some((a) => a.id === id && !a.shotGrid && !a.storyGrid && a.type !== 'video'));
  const cells = boardSlots(clip, assets).map((s) => {
    const text = shotScript(clip, s, assets, assetPrompts);
    const candidates = distinct(s.items.map((i) => i.asset.id));
    const dialogue = dialogueSpans(text)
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
    const visual = text
      .split('\n')
      .filter((line) => /^(场景|画面|景别|运镜)[：:]/.test(line.trim()))
      .join('\n');
    const description = (visual || text)
      .replace(/([\u4e00-\u9fff]{4,})\1/g, '$1')
      .replace(/(?:，|^)[^，。！？\n：:]*[：:]\s*\{[^{}]+\}|\{[^{}]+\}/gm, '')
      .trim();
    return {
      id: uid(),
      sources: [sourceOf(s)],
      description,
      dialogue,
      seconds: round(s.end - s.start),
      refs: s.row?.form.assetIds.length
        ? s.row.form.assetIds
        : refs.filter((id) => assets.some((a) => a.id === id && a.type === 'image')),
      candidates,
      selected: candidates[0] || '',
      locked: false,
    };
  });
  const voice = assets.filter((a) => refs.includes(a.id) && a.type === 'audio').map((a) => a.speakerName || a.name);
  return {
    schema: 1,
    revision: 0,
    cells,
    unassigned: [],
    style: '',
    ratio: '4:3',
    versions: [],
    processed: [],
    video: {
      model: form.model,
      aspect: form.aspect || '16:9',
      quality: form.quality || qualities[0],
      duration: Math.ceil(clip.duration),
      enableSound: form.enableSound,
      refs,
      direction: voice.length ? '仅' + voice.join('、') + '发声，其他角色保持沉默。' : '',
    },
  };
}

export function refreshCandidates(story, slots) {
  return {
    ...story,
    cells: story.cells.map((c) => {
      const incoming = slots
        .filter((s) => c.sources.some((link) => sameSource(s, link)))
        .flatMap((s) => s.items.map((i) => i.asset.id));
      const siblingIds = new Set(story.cells.filter((other) => other.id !== c.id).flatMap((other) => other.candidates));
      return { ...c, candidates: distinct([...c.candidates, ...incoming.filter((id) => !siblingIds.has(id))]) };
    }),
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

export function arrange(story, action, index, to) {
  const cells = [...story.cells],
    current = cells[index];
  const unassigned = [...story.unassigned];
  if (action === 'insert') {
    cells.splice(to, 0, {
      id: uid(),
      sources: current?.sources || [],
      seconds: 1,
      description: '',
      dialogue: '',
      refs: current?.refs || [],
      locked: false,
      selected: '',
      candidates: [],
    });
  } else if (action === 'move' && current && to >= 0 && to < cells.length) {
    cells.splice(to, 0, ...cells.splice(index, 1));
  } else if (action === 'merge' && index > 0 && !current.locked && !cells[index - 1].locked) {
    const prev = cells[index - 1];
    cells[index - 1] = {
      ...prev,
      sources: [...prev.sources, ...current.sources],
      seconds: round(prev.seconds + current.seconds),
      description: [prev.description, current.description].join('\n'),
      dialogue: [prev.dialogue, current.dialogue].filter(Boolean).join('\n'),
      selected: current.selected || prev.selected,
      candidates: distinct([...prev.candidates, ...current.candidates]),
      refs: distinct([...prev.refs, ...current.refs]),
    };
    cells.splice(index, 1);
  } else if (action === 'delete' && !current?.locked && current) {
    if (current.dialogue.trim()) unassigned.push(current.dialogue);
    cells.splice(index, 1);
  } else return story;
  if (
    (story.cells[0]?.locked && cells[0] !== story.cells[0]) ||
    (story.cells.length > 1 && story.cells.at(-1).locked && cells.at(-1) !== story.cells.at(-1))
  )
    return story;
  return { ...story, cells, unassigned };
}

// 只投影到仍精确匹配的原镜头。一个源镜头的所有采用图按当前格序排在历史候选前。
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

export function layoutFor(cells, ratio, width, height, cuts = {}) {
  const rows = rowCounts(cells.length);
  const [w, h] = ratio.split(':').map(Number);
  const heights = rows.map((n) => h / w / n);
  const total = heights.reduce((a, b) => a + b, 0);
  width ||= Math.floor(Math.min(4096, 4096 / total, Math.max(...rows) * 1280));
  height ||= Math.round(width * total);
  const rects = [];
  let y = 0,
    sum = 0;
  for (const [r, n] of rows.entries()) {
    sum += heights[r];
    const bottom = Math.round(height * (cuts['y' + r] ?? sum / total));
    let x = 0;
    for (let col = 0; col < n; col++) {
      const right = Math.round(width * (cuts[r + 'x' + col] ?? (col + 1) / n));
      if (right <= x || bottom <= y || bottom > height || right > width) throw Error('分割线交叉或越界');
      const cell = cells[rects.length];
      rects.push({ id: cell.id, assetId: cell.selected, rect: [x, y, right - x, bottom - y], row: r, col });
      x = right;
    }
    y = bottom;
  }
  return { width, height, rows, rects };
}

export function planImages(story, jobs, selected, assets, mode, models, options, repair) {
  return story.cells.map((cell, i) => {
    const busy = jobs.some((j) => pending(j) && j.story?.targets.includes(cell.id));
    const skip = cell.locked
      ? '已锁定'
      : busy
        ? '任务未结束'
        : selected
          ? !selected.includes(cell.id) && '未选中'
          : cell.selected || cell.candidates.some((id) => assets.some((a) => a.id === id))
            ? '已有图片'
            : '';
    const refs = cell.refs;
    const error = !models.includes(options.model)
      ? '请选择可用模型'
      : !repair && !cell.description.trim()
        ? '请填写描述'
        : mode === 'image_to_image' && !refs.length && !repair
          ? '请选择参考图'
          : mode === 'text_to_image' && refs.length
            ? '请移除参考或选择图生图'
            : refs.length + (repair ? 1 : 0) > 4
              ? '最多 4 张参考（含底图）'
              : refs.some((id) => !assets.some((a) => a.id === id && a.type === 'image'))
                ? '请重新选择失效参考'
                : '';
    const prompt = [
      story.style,
      cell.description,
      story.cells[i - 1]?.description && '保持前镜人物、服饰与光线连续，前镜为' + story.cells[i - 1].description,
      '只呈现当前镜头，禁止拼图、编号、文字和水印。',
    ]
      .filter(Boolean)
      .join('\n');
    return { cell, i, skip, error, refs, prompt };
  });
}

export function prepareStoryVideo(clip, story, assets, gridId) {
  const { cells, video, unassigned } = story;
  if (!cells.length) throw Error('空故事板，请插入分镜');
  if (unassigned.length) throw Error('请先处理待分配台词');
  const [min, max] = durationRanges[video.model] || [2, 45];
  if (!videoModels.includes(video.model) || !qualities.includes(video.quality)) throw Error('请重新选择已开放的视频模型和清晰度');
  if (!Number.isInteger(video.duration) || video.duration < min || video.duration > max)
    throw Error('请调整为 ' + min + '–' + max + ' 整秒或拆段');
  const ordered = timed(cells, video.duration);
  const lines = ordered.map((c, i) => {
    const check = (msg) => {
      throw Object.assign(Error('第 ' + (i + 1) + ' 格 · ' + msg), { cell: c.id });
    };
    if (!assets.some((a) => a.type === 'image' && a.id === c.selected)) check('缺少有效采用图');
    if (!c.description.trim()) check('请填写描述');
    if (c.end <= c.start) check('请调整时长');
    return i + 1 + ' · ' + c.start + '–' + c.end + ' 秒 ' + c.description + '\n' + (c.dialogue.trim() || '人物沉默');
  });
  if (video.refs.some((id) => !assets.some((a) => a.id === id && ['image', 'audio'].includes(a.type))))
    throw Error('请重新选择失效的人物或音色参考');
  const refs = video.refs.filter((id) => video.enableSound === 'on' || !assets.some((a) => a.id === id && a.type === 'audio'));
  const header =
    '第一张参考图为故事板，每行依次 ' +
    rowCounts(cells.length).join('、') +
    ' 格。自左向右、从上到下逐镜全屏动态拍摄，禁止展示拼图、黑边、分屏、数字、字幕、标注和水印。';
  const auto = [header, video.direction, ...lines].filter(Boolean).join('\n');
  if (video.custom != null && video.reviewed !== auto) throw Error('画面或台词已变，请重新核对手写提示或重置');
  if (!(video.custom ?? auto).trim()) throw Error('请填写视频提示');
  const videoPrompt = {
    model: video.model,
    quality: video.quality,
    aspect: video.aspect,
    enableSound: video.enableSound,
    duration: String(video.duration),
    manualDuration: true,
    assetIds: distinct([gridId, ...refs]),
    prompt: '@[' + gridId + '] ' + (video.custom ?? auto),
  };
  const draft = { ...clip, videoPrompt };
  const request = generation(draft, [{ id: gridId, type: 'image', name: '整板参考' }, ...assets]);
  return { ...request, draft, ordered, auto };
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
          !assets.some((a) => a.id === c.selected && a.imageVersion === c.imageVersion)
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
  const updated = board.cells.map((c) => {
    if (
      !s.targets.includes(c.id) ||
      c.locked ||
      (s.base && (c.selected !== s.base || !assets.some((a) => a.id === s.base && a.imageVersion === s.imageVersion)))
    )
      return c;
    const ids = fresh.filter((a) => !a.cellId || a.cellId === c.id).map((a) => a.id);
    if (!ids.length) return c;
    return {
      ...c,
      candidates: distinct([...c.candidates, ...ids]),
      review: ids[0],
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
          jobId: job.id,
          results: ids,
          createdAt: fresh[0].generatedAt,
        },
      ],
    };
  });
  if (updated.every((c, i) => c === board.cells[i])) return clips;
  return clips.map((c) =>
    c === clip ? withStory(c, { ...board, cells: updated, processed: [...board.processed, job.id] }, assets) : c
  );
}
