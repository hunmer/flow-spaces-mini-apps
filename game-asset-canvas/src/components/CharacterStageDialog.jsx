import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';

/**
 * 角色舞台对话框：预设角色移动 + 动作播放预览。
 *
 * 预设来源：
 * - 免费角色合集（剑与魔法角色包，src/assets/character-presets/free-character-pack）：
 *   20 张精灵表 PNG，规格 64×64 帧、6 列 × 13 行（同目录免费包说明.txt / README-Godot示例.md）。
 * - 节点输入图片（data.images，上游精灵表按 6×13 网格自适应切帧）。
 *
 * 动画规格（对齐包内 Godot 示例 character.tscn / player.gd）：
 * - 0-based 移动行：7=跑·向下(y=448) 8=跑·向左(y=512) 9=跑·向上(y=576)；向右 = 向左镜像
 * - 帧率 8fps（SpriteFrames speed 8.0）；停止时停在当前方向行第 0 帧（pause + frame=0）
 * - 移动速度 180px/s（move_speed 180）
 *
 * 交互：
 * - 舞台：点击/按住拖动设定目标点，角色走过去；WASD/方向键直接驱动
 * - 右侧动作列表：点击某行原地循环播放该行动画，再次点击或移动取消
 */

// ===== 精灵表规格（免费角色合集）=====
const SHEET_COLS = 6;
const SHEET_ROWS = 13;
const WALK_FPS = 8;
const MOVE_SPEED = 180;
const CHAR_SCALE = 2;
const CHAR_SIZE = 64 * CHAR_SCALE;

// 0-based 移动行（README：第 8 行向下 / 第 9 行向左 / 第 10 行向上；向右 = 向左镜像）
const FACING_ROW = { down: 7, left: 8, up: 9, right: 8 };

const PACK_DIR = 'assets/character-presets/free-character-pack';
const PACK_FILES = [
  '002-1787672205983-frames64.png',
  '003-1787672287986-frames64.png',
  '004-1787672375727-frames64.png',
  '005-1787672452862-frames64.png',
  '006-1787672535551-frames64.png',
  '007-1787672619449-frames64.png',
  '008-1787672703578-frames64.png',
  '009-1787672780572-frames64.png',
  '010-1787672861551-frames64.png',
  '011-1787672949440-frames64.png',
  '012-1787673021553-frames64.png',
  '013-1787673104598-frames64.png',
  '014-1787673211741-frames64.png',
  '015-1787673275621-frames64.png',
  '016-1787673359677-frames64.png',
  '017-1787673701973-frames64.png',
  '018-1787673865116-frames64.png',
  '019-1787673946547-frames64.png',
  '020-1787674028085-frames64.png',
  '021-1787674109386-frames64.png',
];

// 动作清单：动作 = 帧序列，可跨行（按观察：第 4+5 行、第 6+7 行各为一个 9 帧连续动画，
// 第一行 6 帧 + 第二行 3 帧；移动三行有包内官方语义，其余按行号命名）
const buildActionFrames = (segments) => segments.flatMap(({ row, count }) =>
  Array.from({ length: count }, (_, col) => ({ row, col })));

const ACTIONS = [
  { label: '动作 1', isMove: false, frames: buildActionFrames([{ row: 0, count: SHEET_COLS }]), thumbRow: 0 },
  { label: '动作 2', isMove: false, frames: buildActionFrames([{ row: 1, count: SHEET_COLS }]), thumbRow: 1 },
  { label: '动作 3', isMove: false, frames: buildActionFrames([{ row: 2, count: SHEET_COLS }]), thumbRow: 2 },
  { label: '动作 4', isMove: false, frames: buildActionFrames([{ row: 3, count: SHEET_COLS }, { row: 4, count: 3 }]), thumbRow: 3 },
  { label: '动作 6', isMove: false, frames: buildActionFrames([{ row: 5, count: SHEET_COLS }, { row: 6, count: 3 }]), thumbRow: 5 },
  { label: '跑 · 向下', isMove: true, frames: buildActionFrames([{ row: 7, count: SHEET_COLS }]), thumbRow: 7 },
  { label: '跑 · 向左', isMove: true, frames: buildActionFrames([{ row: 8, count: SHEET_COLS }]), thumbRow: 8 },
  { label: '跑 · 向上', isMove: true, frames: buildActionFrames([{ row: 9, count: SHEET_COLS }]), thumbRow: 9 },
  { label: '动作 10', isMove: false, frames: buildActionFrames([{ row: 10, count: SHEET_COLS }]), thumbRow: 10 },
  { label: '动作 11', isMove: false, frames: buildActionFrames([{ row: 11, count: SHEET_COLS }]), thumbRow: 11 },
  { label: '动作 12', isMove: false, frames: buildActionFrames([{ row: 12, count: SHEET_COLS }]), thumbRow: 12 },
];

/** 构建预设清单：20 个免费合集角色 + 节点输入图片（精灵表）。 */
export function buildStagePresets(inputImages = []) {
  const AS = typeof window !== 'undefined' ? window.AgentSpaces : null;
  const list = PACK_FILES.map((file, index) => ({
    id: `pack:${index}`,
    name: `角色 ${file.slice(0, 3)}`,
    url: AS?.srcFileUrl ? AS.srcFileUrl(`${PACK_DIR}/${file}`) : '',
    kind: 'pack',
  }));
  inputImages.filter(Boolean).forEach((url, index) => {
    list.push({ id: `input:${index}`, name: `输入图 ${index + 1}`, url, kind: 'input' });
  });
  return list;
}

/** 解析当前生效预设：sheetId 失效时回落到第一个可用项。 */
export function resolveStagePreset(presets, sheetId) {
  const found = presets.find((p) => p.id === sheetId && p.url);
  return found || presets.find((p) => p.url) || null;
}

/** 精灵表某行首帧的 CSS 缩略样式（background 定位切帧，pixelated）。 */
function rowThumbStyle(url, row, size = 36) {
  return {
    backgroundImage: `url("${url}")`,
    backgroundSize: `${size * SHEET_COLS}px ${size * SHEET_ROWS}px`,
    backgroundPosition: `0 ${-row * size}px`,
    imageRendering: 'pixelated',
  };
}

export default function CharacterStageDialog({ open, onClose, inputImages = [], sheetId, onSheetIdChange }) {
  const imagesKey = inputImages.filter(Boolean).join('\n');
  const presets = useMemo(() => buildStagePresets(inputImages), [imagesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const preset = resolveStagePreset(presets, sheetId);

  const canvasRef = useRef(null);
  const stageWrapRef = useRef(null);
  // 游戏状态（rAF 内高频读写，放 ref 避免 React 重渲染）
  const gameRef = useRef({
    x: 0, y: 0, init: false,
    target: null, cursorDown: false,
    facing: 'down', keys: new Set(),
    actionIdx: null, frame: 0, frameAcc: 0,
  });
  const sheetRef = useRef(null);
  const [sheetState, setSheetState] = useState(null); // { img, fw, fh } | { error: true }
  const [activeActionIdx, setActiveActionIdx] = useState(null);

  // 打开时重置瞬时状态（保留预设选择）
  useEffect(() => {
    if (!open) return;
    const g = gameRef.current;
    g.init = false; g.target = null; g.cursorDown = false;
    g.keys.clear(); g.facing = 'down'; g.actionIdx = null;
    g.frame = 0; g.frameAcc = 0;
    setActiveActionIdx(null);
  }, [open]);

  // 加载当前预设精灵表（按 6×13 网格自适应帧宽高，兼容任意等比 sheet）
  useEffect(() => {
    if (!open || !preset?.url) { sheetRef.current = null; setSheetState(null); return; }
    let cancelled = false;
    sheetRef.current = null;
    setSheetState(null);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const spec = { img, fw: img.naturalWidth / SHEET_COLS, fh: img.naturalHeight / SHEET_ROWS };
      sheetRef.current = spec;
      setSheetState(spec);
    };
    img.onerror = () => {
      if (!cancelled) setSheetState({ error: true });
    };
    img.src = preset.url;
    return () => { cancelled = true; };
  }, [open, preset?.url]);

  // 物理更新：键盘/光标目标 → 移动 + 朝向 + 帧推进（移动打断动作播放）
  const update = useCallback((dt) => {
    const g = gameRef.current;
    const cv = canvasRef.current;
    const W = cv?.width || 0;
    const H = cv?.height || 0;
    if (!W || !H) return;
    let dx = 0;
    let dy = 0;
    if (g.keys.size) {
      if (g.keys.has('left')) dx -= 1;
      if (g.keys.has('right')) dx += 1;
      if (g.keys.has('up')) dy -= 1;
      if (g.keys.has('down')) dy += 1;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
    } else if (g.target) {
      const tx = g.target.x - g.x;
      const ty = g.target.y - g.y;
      const dist = Math.hypot(tx, ty);
      if (dist <= 4) {
        g.target = null;
      } else {
        dx = tx / dist; dy = ty / dist;
      }
    }
    const moving = dx !== 0 || dy !== 0;
    if (moving) {
      const half = CHAR_SIZE / 2;
      g.x = Math.min(W - half, Math.max(half, g.x + dx * MOVE_SPEED * dt));
      g.y = Math.min(H - 4, Math.max(half, g.y + dy * MOVE_SPEED * dt));
      if (Math.abs(dx) > Math.abs(dy)) g.facing = dx > 0 ? 'right' : 'left';
      else g.facing = dy > 0 ? 'down' : 'up';
      if (g.actionIdx != null) {
        g.actionIdx = null;
        setActiveActionIdx(null);
      }
    }
    if (moving || g.actionIdx != null) {
      const action = g.actionIdx != null ? ACTIONS[g.actionIdx] : null;
      const total = action ? action.frames.length : SHEET_COLS;
      g.frameAcc += dt * WALK_FPS;
      while (g.frameAcc >= 1) {
        g.frameAcc -= 1;
        g.frame = (g.frame + 1) % total;
      }
    } else {
      g.frame = 0; // idle：停在当前方向行第 0 帧（对齐 player.gd pause + frame = 0）
      g.frameAcc = 0;
    }
  }, []);

  // 渲染一帧：网格舞台（Godot main.gd 配色）+ 目标点标记 + 角色（向右镜像）
  const render = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width;
    const H = cv.height;
    ctx.fillStyle = '#182536';
    ctx.fillRect(0, 0, W, H);
    // 64px 网格
    ctx.strokeStyle = '#23364a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 64; x < W; x += 64) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
    for (let y = 64; y < H; y += 64) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
    ctx.stroke();
    // 边框
    ctx.strokeStyle = '#5b7896';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);
    const g = gameRef.current;
    // 光标目标点标记
    if (g.target) {
      ctx.fillStyle = 'rgba(91,120,150,0.95)';
      ctx.beginPath();
      ctx.arc(g.target.x, g.target.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148,163,184,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(g.target.x - 9, g.target.y); ctx.lineTo(g.target.x + 9, g.target.y);
      ctx.moveTo(g.target.x, g.target.y - 9); ctx.lineTo(g.target.x, g.target.y + 9);
      ctx.stroke();
    }
    // 角色（像素风：关闭平滑，向右 = 向左镜像）
    const s = sheetRef.current;
    if (s?.img) {
      const action = g.actionIdx != null ? ACTIONS[g.actionIdx] : null;
      // 动作播放：按帧序列取格（可跨行）；移动/idle：当前朝向行
      const cell = action ? action.frames[g.frame % action.frames.length] : { row: FACING_ROW[g.facing], col: g.frame };
      const mirror = g.facing === 'right' && action == null;
      const sx = cell.col * s.fw;
      const sy = cell.row * s.fh;
      ctx.imageSmoothingEnabled = false;
      const px = Math.round(g.x - CHAR_SIZE / 2);
      const py = Math.round(g.y - CHAR_SIZE);
      if (mirror) {
        ctx.save();
        ctx.translate(px + CHAR_SIZE, py);
        ctx.scale(-1, 1);
        ctx.drawImage(s.img, sx, sy, s.fw, s.fh, 0, 0, CHAR_SIZE, CHAR_SIZE);
        ctx.restore();
      } else {
        ctx.drawImage(s.img, sx, sy, s.fw, s.fh, px, py, CHAR_SIZE, CHAR_SIZE);
      }
    }
  }, []);

  // 主循环
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      update(dt);
      render();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, update, render]);

  // 舞台尺寸自适应（宽高随容器铺满）；首帧把角色放到中心
  useEffect(() => {
    if (!open) return;
    const wrap = stageWrapRef.current;
    const cv = canvasRef.current;
    if (!wrap || !cv) return;
    const apply = () => {
      const w = Math.max(320, Math.floor(wrap.clientWidth));
      const h = Math.max(240, Math.floor(wrap.clientHeight));
      if (cv.width !== w) cv.width = w;
      if (cv.height !== h) cv.height = h;
      const g = gameRef.current;
      if (!g.init && cv.width > 0) {
        g.x = cv.width / 2;
        g.y = cv.height * 0.6;
        g.init = true;
      }
      const half = CHAR_SIZE / 2;
      g.x = Math.min(cv.width - half, Math.max(half, g.x));
      g.y = Math.min(cv.height - 4, Math.max(half, g.y));
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [open]);

  // WASD / 方向键移动（对话框打开期间挂 window）
  useEffect(() => {
    if (!open) return;
    const KEYMAP = {
      KeyW: 'up', ArrowUp: 'up',
      KeyS: 'down', ArrowDown: 'down',
      KeyA: 'left', ArrowLeft: 'left',
      KeyD: 'right', ArrowRight: 'right',
    };
    const down = (e) => {
      const k = KEYMAP[e.code];
      if (!k) return;
      // 模态期间吞掉方向键：阻止页面滚动 / ReactFlow 方向键处理等继续传递
      e.preventDefault();
      e.stopPropagation();
      gameRef.current.keys.add(k);
      gameRef.current.target = null;
    };
    const up = (e) => {
      const k = KEYMAP[e.code];
      if (!k) return;
      e.preventDefault();
      e.stopPropagation();
      gameRef.current.keys.delete(k);
    };
    // capture 阶段先于 document/window 上的其他监听器收到，stopPropagation 才能真正拦住
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, [open]);

  // 光标 → 世界坐标
  const toWorld = (e) => {
    const cv = canvasRef.current;
    if (!cv) return { x: 0, y: 0 };
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const handlePointerDown = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation(); // 阻止冒泡到 ReactFlow 画布（拖拽/框选）
    const g = gameRef.current;
    g.cursorDown = true;
    g.target = toWorld(e);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const handlePointerMove = (e) => {
    e.stopPropagation();
    const g = gameRef.current;
    if (g.cursorDown) g.target = toWorld(e);
  };
  const handlePointerUp = (e) => {
    e.stopPropagation();
    gameRef.current.cursorDown = false;
  };

  // 动作列表：点击原地循环播放该动作（可跨行 9 帧），再次点击取消
  const toggleAction = (idx) => {
    const g = gameRef.current;
    const next = g.actionIdx === idx ? null : idx;
    g.actionIdx = next;
    g.frame = 0;
    g.frameAcc = 0;
    g.target = null;
    setActiveActionIdx(next);
  };

  const sheetUrl = preset?.url || '';
  const loading = open && !sheetState;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="!w-[80vw] !max-w-[80vw] !h-[86vh] max-h-[86vh] flex flex-col gap-0 p-0 overflow-hidden nodrag nopan nowheel">
        <DialogHeader className="border-b px-4 py-3">
          <DialogTitle className="text-sm">🎭 角色舞台 · {preset ? preset.name : '无可用预设'}</DialogTitle>
        </DialogHeader>

        {/* 预设选择条：免费合集 20 角色 + 输入图 */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b px-3 py-2">
          <span className="shrink-0 pr-1 text-xs text-muted-foreground">预设</span>
          {presets.map((p) => {
            const active = p.id === preset?.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSheetIdChange?.(p.id)}
                title={p.kind === 'input' ? '来自节点输入图片（按 6×13 网格切帧）' : '剑与魔法角色包 · 免费合集'}
                className={`flex shrink-0 flex-col items-center gap-0.5 rounded-md border px-1.5 py-1 transition ${
                  active ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-muted'
                }`}
              >
                <span className="h-9 w-9" style={p.url ? rowThumbStyle(p.url, FACING_ROW.down) : undefined} />
                <span className={`text-[10px] leading-none ${active ? 'text-primary font-medium' : 'text-muted-foreground'}`}>
                  {p.kind === 'input' ? '📥 ' : ''}{p.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* 主体：左侧舞台 + 右侧动作列表 */}
        <div className="flex min-h-0 flex-1">
          <div ref={stageWrapRef} className="relative min-w-0 flex-1 bg-[#182536]">
            <canvas
              ref={canvasRef}
              className="absolute inset-0 h-full w-full cursor-crosshair select-none nodrag nopan nowheel"
              style={{ touchAction: 'none' }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />
            <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/40 px-1.5 py-0.5 text-[10px] text-slate-300">
              点击 / 按住拖动舞台移动角色 · 也支持 WASD / 方向键
            </div>
            {sheetState?.error && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-red-400">
                精灵表加载失败：{sheetUrl}
              </div>
            )}
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs text-slate-300">
                正在加载精灵表…
              </div>
            )}
          </div>

          {/* 动作列表 */}
          <div className="flex w-56 shrink-0 flex-col gap-1 overflow-y-auto border-l p-2">
            <p className="px-1 py-1 text-xs font-medium text-muted-foreground">动作列表 · 点击播放</p>
            {ACTIONS.map((action, idx) => {
              const active = activeActionIdx === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => toggleAction(idx)}
                  disabled={!sheetState?.img}
                  className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-left transition disabled:opacity-40 ${
                    active ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-muted'
                  }`}
                >
                  <span
                    className="h-9 w-9 shrink-0"
                    style={sheetUrl ? rowThumbStyle(sheetUrl, action.thumbRow) : undefined}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className={`text-xs leading-tight ${active ? 'text-primary font-medium' : ''}`}>
                      {action.isMove ? '🏃 ' : '✨ '}{action.label}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {action.frames.length} 帧{action.frames[0].row !== action.frames[action.frames.length - 1].row ? `（第 ${action.frames[0].row + 1}–${action.frames[action.frames.length - 1].row + 1} 行）` : ` · 第 ${action.frames[0].row + 1} 行`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
