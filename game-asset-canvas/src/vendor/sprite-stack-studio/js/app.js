/**
 * 精灵堆叠工作台主逻辑（sprite-stack-studio）。
 *
 * 独立网页应用（无构建步骤，原生 ESM）：载入四视图 → 经宿主桥请求
 * 本地 Python 切片（sprite_stack_carve）→ canvas 转台预览（渲染数学与
 * views_to_slices.render_stack_image 对齐：translate(cx, baseY-lift) →
 * scale(s, s*squash) → rotate(rad) → drawImage(切片, -w/2, -h/2)）→
 * 导出参数经宿主桥渲染透明 WebM（sprite_stack_render）并回传节点。
 *
 * 非嵌入（独立打开）时仅可载入与预览，无法调用本地服务。
 */
import { initHostBridge } from './host-bridge.js';

const $ = (id) => document.getElementById(id);
const PREVIEW_SCALE = 4; // 预览内部放大倍数（CSS pixelated 配合）
const OUTLINE_RGBA = [24, 28, 36, 255]; // 与 Python render_stack_image outline 色一致

const state = {
  source: null,      // { dataUrl, img, fileName }
  stack: null,       // { slicesDataUrl, checkDataUrl, stripImg, count, planeW, planeH, warnings }
  angle: 0,
  lastTime: 0,
  carving: false,
  exporting: false,
};

function status(text, kind) {
  const el = $('status');
  el.textContent = text;
  el.className = kind || '';
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function num(id, fallback, low, high) {
  const value = parseFloat($(id).value);
  const out = Number.isFinite(value) ? value : fallback;
  return clamp(out, low, high);
}

// ---------- 载入四视图 ----------

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl, fileName) {
  return new Promise((resolve) => {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      status('载入的不是图片 data URL', 'err');
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      state.source = { dataUrl, img, fileName: fileName || '输入四视图.png' };
      state.stack = null;
      state.angle = 0;
      updateUI();
      drawFrame();
      status(`已载入四视图（${img.width}×${img.height}）`);
      autoCarveOnce();
      resolve({ width: img.width, height: img.height });
    };
    img.onerror = () => {
      status('图片解码失败', 'err');
      resolve(null);
    };
    img.src = dataUrl;
  });
}

async function handleFiles(files) {
  const file = Array.from(files || []).find((f) => /^image\//.test(f.type));
  if (!file) return;
  try {
    const dataUrl = await fileToDataUrl(file);
    await loadImage(dataUrl, file.name);
  } catch (err) {
    status(err?.message || '载入失败', 'err');
  }
}

// ---------- 切片（经宿主调用本地 Python）----------

function carveParams() {
  const slicesText = String($('slices').value || '').trim();
  let slices = null; // null=自动，0=原生
  if (slicesText !== '') {
    const parsed = parseInt(slicesText, 10);
    slices = Number.isFinite(parsed) ? parsed : null;
  }
  return {
    slices,
    topNose: $('topNose').value,
    sideNose: $('sideNose').value,
    order: $('order').value,
    colours: num('colours', 24, 0, 256),
    shade: num('shade', 0.2, 0, 1),
    bgTol: num('bgTol', 28, 0, 255),
    darkThresh: num('darkThresh', 70, 0, 255),
    round: $('round').checked,
    normals: $('normals').checked,
    emissive: $('emissive').checked,
  };
}

function autoCarveOnce() {
  if (state.source && !state.stack && !state.carving) doCarve();
}

function doCarve() {
  if (!state.source) { status('请先载入四视图', 'err'); return; }
  if (state.carving) return;
  if (!bridge.embedded) {
    status('独立模式：请从游戏资产画布的「精灵堆叠」节点打开工作台', 'err');
    return;
  }
  state.carving = true;
  updateUI();
  status('正在切片（本地 Python）…');
  bridge.postToParent('sst:carve', { image: state.source.dataUrl, params: carveParams() });
}

function onCarved(payload) {
  state.carving = false;
  if (!payload || payload.ok === false) {
    updateUI();
    status(payload?.error || '切片失败', 'err');
    return;
  }
  const { slices, check, meta } = payload;
  if (typeof slices !== 'string' || !slices.startsWith('data:image/')) {
    updateUI();
    status('切片返回数据异常', 'err');
    return;
  }
  const img = new Image();
  img.onload = () => {
    const count = Number(meta?.count) || 0;
    let planeW = Number(meta?.width) || 0;
    let planeH = Number(meta?.height) || 0;
    if (!count || !planeW || img.width !== count * planeW || img.height !== planeH) {
      // 服务端字段与图不符时按图反推（防错位）
      planeW = Math.floor(img.width / (count || 4));
      planeH = img.height;
    }
    state.stack = {
      slicesDataUrl: slices,
      checkDataUrl: typeof check === 'string' ? check : '',
      normalsDataUrl: typeof payload.normals === 'string' ? payload.normals : '',
      emissiveDataUrl: typeof payload.emissive === 'string' ? payload.emissive : '',
      stripImg: img,
      count,
      planeW,
      planeH,
      warnings: Array.isArray(meta?.warnings) ? meta.warnings : [],
    };
    if (state.stack.checkDataUrl) {
      $('checkImg').src = state.stack.checkDataUrl;
      $('checkImg').style.display = 'block';
    }
    $('normalsImg').src = state.stack.normalsDataUrl || '';
    $('normalsImg').style.display = state.stack.normalsDataUrl ? 'block' : 'none';
    $('emissiveImg').src = state.stack.emissiveDataUrl || '';
    $('emissiveImg').style.display = state.stack.emissiveDataUrl ? 'block' : 'none';
    state.angle = 0;
    updateUI();
    drawFrame();
    status(`切片完成：${count} 层（单层 ${planeW}×${planeH}）`);
  };
  img.onerror = () => {
    updateUI();
    status('切片条图片解码失败', 'err');
  };
  img.src = slices;
}

// ---------- 导出（经宿主渲染透明 WebM）----------

function artCanvasSize() {
  const stack = state.stack;
  if (!stack) return { cw: 0, ch: 0 };
  const squash = clamp(parseFloat($('squash').value) || 0.75, 0.2, 1);
  const spacing = clamp(parseFloat($('spacing').value) || 1, 0.25, 4);
  const diag = Math.ceil(Math.hypot(stack.planeW, stack.planeH)) + 8;
  const liftMax = Math.ceil((stack.count - 1) * spacing);
  return { cw: diag + 12, ch: Math.ceil(diag * squash) + liftMax + 16 };
}

function exportScale() {
  const value = $('scale').value;
  if (value !== 'auto') return clamp(parseInt(value, 10) || 2, 1, 8);
  const { cw } = artCanvasSize();
  if (!cw) return 2;
  return clamp(Math.round(480 / Math.max(1, cw)), 1, 8);
}

function renderParams() {
  return {
    count: state.stack?.count || 0,
    frames: Math.round(num('frames', 48, 1, 240)),
    fps: Math.round(num('fps', 24, 1, 60)),
    scale: exportScale(),
    squash: clamp(parseFloat($('squash').value) || 0.75, 0.2, 1),
    spacing: clamp(parseFloat($('spacing').value) || 1, 0.25, 4),
    outline: $('previewOutline').checked, // 所见即所得：底部控制条的轮廓即导出轮廓
    shadow: $('shadow').checked,
    turnStart: num('turnStart', 0, -360, 360),
    turnSpan: num('turnSpan', 360, 15, 360),
    output: $('outputMode').value === 'sheet' ? 'sheet' : 'video',
  };
}

function doExport() {
  if (!state.stack) { status('请先生成切片', 'err'); return; }
  if (state.exporting) return;
  if (!bridge.embedded) {
    status('独立模式：请从游戏资产画布的「精灵堆叠」节点打开工作台', 'err');
    return;
  }
  state.exporting = true;
  updateUI();
  status($('outputMode').value === 'sheet' ? '正在渲染序列图…' : '正在渲染透明旋转视频…');
  bridge.postToParent('sst:export', {
    slices: state.stack.slicesDataUrl,
    check: state.stack.checkDataUrl,
    normals: state.stack.normalsDataUrl || null,
    emissive: state.stack.emissiveDataUrl || null,
    params: renderParams(),
  });
}

function onExported(payload) {
  state.exporting = false;
  updateUI();
  if (!payload || payload.ok === false) {
    status(payload?.error || '导出失败', 'err');
    return;
  }
  status($('outputMode').value === 'sheet' ? '旋转序列图已导出到节点 ✓' : '透明旋转视频已导出到节点 ✓', 'ok');
}

function onProgress(payload) {
  if (typeof payload?.message === 'string') status(payload.message);
}

// ---------- 转台渲染（对齐 render_stack_image 的正映射）----------

function drawFrame() {
  const stack = state.stack;
  if (!stack) return;
  const { stripImg, count, planeW, planeH } = stack;
  const squash = clamp(parseFloat($('squash').value) || 0.75, 0.2, 1);
  const spacing = clamp(parseFloat($('spacing').value) || 1, 0.25, 4);
  const scale = PREVIEW_SCALE;
  const diag = Math.ceil(Math.hypot(planeW, planeH)) + 8;
  const liftMax = Math.ceil((count - 1) * spacing);
  const cw = diag + 12;
  const ch = Math.ceil(diag * squash) + liftMax + 16;
  const canvas = $('preview');
  canvas.width = cw * scale;
  canvas.height = ch * scale;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  const cx = (cw / 2) * scale;
  const baseY = (ch - Math.ceil((diag * squash) / 2) - 6) * scale;
  const rad = (state.angle * Math.PI) / 180;
  for (let z = 0; z < count; z++) {
    const lift = Math.round(z * spacing);
    ctx.save();
    ctx.translate(cx, baseY - lift * scale);
    ctx.scale(scale, scale * squash);
    ctx.rotate(rad);
    ctx.drawImage(stripImg, z * planeW, 0, planeW, planeH, -planeW / 2, -planeH / 2, planeW, planeH);
    ctx.restore();
  }
  if ($('previewOutline').checked) applyOutline(ctx, canvas);
}

function applyOutline(ctx, canvas) {
  const { width, height } = canvas;
  if (!width || !height) return;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const solid = new Uint8Array(width * height);
  for (let i = 0; i < solid.length; i++) solid[i] = data[i * 4 + 3] > 0 ? 1 : 0;
  let touched = false;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (solid[i]) continue;
      const up = y > 0 ? solid[i - width] : 0;
      const down = y < height - 1 ? solid[i + width] : 0;
      const left = x > 0 ? solid[i - 1] : 0;
      const right = x < width - 1 ? solid[i + 1] : 0;
      if (up | down | left | right) {
        const o = i * 4;
        data[o] = OUTLINE_RGBA[0];
        data[o + 1] = OUTLINE_RGBA[1];
        data[o + 2] = OUTLINE_RGBA[2];
        data[o + 3] = OUTLINE_RGBA[3];
        touched = true;
      }
    }
  }
  if (touched) ctx.putImageData(image, 0, 0);
}

// ---------- 播放循环 ----------

function loop(time) {
  requestAnimationFrame(loop);
  const dt = state.lastTime ? (time - state.lastTime) / 1000 : 0;
  state.lastTime = time;
  if (!state.stack || !$('play').checked) return;
  const fps = Math.round(num('fps', 24, 1, 60));
  const frames = Math.round(num('frames', 48, 1, 240));
  const span = num('turnSpan', 360, 15, 360);
  const speed = (span * fps) / Math.max(1, frames); // 度每秒，与导出节奏一致
  state.angle = (state.angle + speed * dt) % 360;
  $('angle').value = Math.round(state.angle);
  $('angleVal').textContent = `${Math.round(state.angle)}°`;
  drawFrame();
}

// ---------- UI 状态同步 ----------

function updateUI() {
  const hasSource = !!state.source;
  $('carveBtn').disabled = !hasSource || state.carving;
  $('carveBtn').textContent = state.carving ? '切片中…' : '生成切片';
  $('exportBtn').disabled = !state.stack || state.exporting;
  $('exportBtn').textContent = state.exporting
    ? '渲染中…'
    : ($('outputMode').value === 'sheet' ? '导出序列图到节点' : '导出旋转视频到节点');
  $('canvasWrap').querySelector('.empty').style.display = state.stack ? 'none' : '';
  $('preview').style.display = state.stack ? 'block' : 'none';
  if (state.source) {
    const thumb = state.source.img;
    const dz = $('dropzone');
    dz.innerHTML = '';
    const clone = thumb.cloneNode();
    clone.removeAttribute('width');
    clone.removeAttribute('height');
    dz.appendChild(clone);
    const tip = document.createElement('small');
    tip.textContent = `${state.source.fileName}（${thumb.width}×${thumb.height}）点击更换`;
    dz.appendChild(tip);
  }
  if (state.stack) {
    const warnings = state.stack.warnings.filter(Boolean);
    $('carveWarn').textContent = warnings.length ? warnings.join('\n') : '';
    $('stackMeta').textContent = `${state.stack.count} 层 · ${state.stack.planeW}×${state.stack.planeH}`;
  } else {
    $('carveWarn').textContent = '';
    $('stackMeta').textContent = '';
    $('checkImg').style.display = 'none';
  }
}

// ---------- 事件绑定 ----------

$('fileInput').addEventListener('change', (e) => { handleFiles(e.target.files); e.target.value = ''; });
$('dropzone').addEventListener('click', () => $('fileInput').click());
$('dropzone').addEventListener('dragover', (e) => { e.preventDefault(); $('dropzone').classList.add('over'); });
$('dropzone').addEventListener('dragleave', () => $('dropzone').classList.remove('over'));
$('dropzone').addEventListener('drop', (e) => {
  e.preventDefault();
  $('dropzone').classList.remove('over');
  handleFiles(e.dataTransfer.files);
});
document.addEventListener('paste', (e) => {
  const files = e.clipboardData?.files;
  if (files && files.length) handleFiles(files);
});

$('carveBtn').addEventListener('click', doCarve);
$('exportBtn').addEventListener('click', doExport);
$('outputMode').addEventListener('change', () => {
  updateUI();
  if ($('outputMode').value === 'sheet') status('序列图模式：导出横排 sprite sheet PNG（透明底）');
});

for (const id of ['squash', 'spacing']) {
  $(id).addEventListener('input', () => {
    $(`${id}Val`).textContent = clamp(parseFloat($(id).value) || 0, 0).toFixed(2);
    drawFrame();
  });
}
$('shade').addEventListener('input', () => {
  $('shadeVal').textContent = clamp(parseFloat($('shade').value) || 0, 0).toFixed(2);
});
$('angle').addEventListener('input', () => {
  state.angle = clamp(parseInt($('angle').value, 10) || 0, 0, 360);
  $('angleVal').textContent = `${Math.round(state.angle)}°`;
  drawFrame();
});
$('previewOutline').addEventListener('change', drawFrame);
$('play').addEventListener('change', () => { if (!$('play').checked) drawFrame(); });

// ---------- 宿主桥 ----------

const bridge = initHostBridge({
  loadImage: (dataUrl, fileName) => loadImage(dataUrl, fileName),
  onCarved,
  onExported,
  onProgress,
});

if (!bridge.embedded) {
  status('独立模式：请从游戏资产画布的「精灵堆叠」节点打开以使用本地切片/渲染', '');
}

requestAnimationFrame(loop);
