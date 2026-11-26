import type { PolyPoint } from '../types/editor';

/**
 * 描边框选的轮廓提取算法（纯函数，图像自然像素坐标）。
 *
 * 流程：二值 mask（前景连通域）→（可选）chamfer 距离变换按 pad 膨胀 →
 * 格点边界跟踪提取外轮廓环 → Douglas-Peucker 简化锯齿。
 *
 * 顶点语义：格点（像素角）坐标，闭合环顺时针（图像 y 向下），沿轮廓外扩
 * pad 后的边界——因此按该多边形裁剪会完整保留边界像素（与矩形切片
 * rectCorners 的角点语义一致）。8 连通对角接触按「交叉连接」处理成单个
 * 8 字形环（与 detectBoundingBoxes 的 8 邻域 BFS 连通语义一致）。
 */

// 方向编码：0=E(+x) 1=S(+y) 2=W(-x) 3=N(-y)。
const DIR_DX = [1, 0, -1, 0];
const DIR_DY = [0, 1, 0, -1];
// 逆时针旋转 90°（图像 y 向下）：E→N、S→E、W→S、N→W。
// 歧义格点（两条相反出边）时按该表选择，等价于 8 连通前景的交叉连接。
const DIR_CCW90 = [3, 0, 1, 2];

/** 格点出边表：每个格点最多 2 条出边（2 条时方向必然相反）。 */
interface BoundaryEdgeTable {
  first: Int8Array;
  second: Int8Array;
  gridW: number;
}

function collectBoundaryEdges(mask: Uint8Array, w: number, h: number): BoundaryEdgeTable {
  const gridW = w + 1;
  const gridH = h + 1;
  const first = new Int8Array(gridW * gridH).fill(-1);
  const second = new Int8Array(gridW * gridH).fill(-1);

  const at = (x: number, y: number): number =>
    x >= 0 && x < w && y >= 0 && y < h ? mask[y * w + x] : 0;

  const push = (gx: number, gy: number, dir: number) => {
    const key = gy * gridW + gx;
    if (first[key] === -1) {
      first[key] = dir;
    } else if (second[key] === -1) {
      second[key] = dir;
    }
  };

  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      if (mask[row + x] === 0) continue;
      // 每个前景像素最多贡献 4 条边界边（四邻为背景时）。
      if (at(x, y - 1) === 0) push(x, y, 0); // 上边界：E (x,y)→(x+1,y)
      if (at(x + 1, y) === 0) push(x + 1, y, 1); // 右边界：S (x+1,y)→(x+1,y+1)
      if (at(x, y + 1) === 0) push(x + 1, y + 1, 2); // 下边界：W (x+1,y+1)→(x,y+1)
      if (at(x - 1, y) === 0) push(x, y + 1, 3); // 左边界：N (x,y+1)→(x,y)
    }
  }
  return { first, second, gridW };
}

/**
 * Moore 风格格点边界跟踪：提取 8 连通前景的外轮廓环（顺时针闭合）。
 * 只跟踪外环（洞的内环方向相反，天然不会被扫到）。空 mask 返回 []。
 */
export function traceOuterBoundary(mask: Uint8Array, w: number, h: number): PolyPoint[] {
  if (w <= 0 || h <= 0) return [];

  // 起点像素 = 扫描序第一个前景像素：其所在行上方整行无前景 → 上邻必为
  // 背景 → 该格点必有 E 出边，且该格点不存在其他出边（左/上均无前景）。
  let startX = -1;
  let startY = -1;
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      if (mask[row + x] === 1) {
        startX = x;
        startY = y;
        break;
      }
    }
    if (startX >= 0) break;
  }
  if (startX < 0) return [];

  const { first, second, gridW } = collectBoundaryEdges(mask, w, h);
  const points: PolyPoint[] = [];
  let gx = startX;
  let gy = startY;
  let dir = 0; // 起始边：E (startX,startY)→(startX+1,startY)。

  // 起点格点只有一条出边（E），回到它即闭环；8 字形环只重复经过歧义格点，
  // 起点不是歧义格点，因此「回到起点格点」是可靠的终止条件。
  do {
    points.push({ x: gx, y: gy });
    gx += DIR_DX[dir];
    gy += DIR_DY[dir];
    const key = gy * gridW + gx;
    const f = first[key];
    if (f === -1) {
      // 防御：理论上边界边总是成环，不会断链；断链时返回已收集部分。
      return points;
    }
    if (second[key] === -1) {
      dir = f;
    } else {
      const picked = DIR_CCW90[dir];
      dir = picked === f || picked === second[key] ? picked : f;
    }
  } while (gx !== startX || gy !== startY);

  return points;
}

/** 点到直线 ab 的距离（Douglas-Peucker 标准）。 */
function perpendicularDistance(p: PolyPoint, a: PolyPoint, b: PolyPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  const cx = a.x + dx * t;
  const cy = a.y + dy * t;
  return Math.hypot(p.x - cx, p.y - cy);
}

/** 开路径 Douglas-Peucker 简化（迭代栈实现）。 */
function simplifyOpen(pts: PolyPoint[], epsilon: number): PolyPoint[] {
  const n = pts.length;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [s, e] = stack.pop() as [number, number];
    let maxDist = -1;
    let maxIdx = -1;
    for (let i = s + 1; i < e; i += 1) {
      const d = perpendicularDistance(pts[i], pts[s], pts[e]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > epsilon && maxIdx > s && maxIdx < e) {
      keep[maxIdx] = 1;
      stack.push([s, maxIdx], [maxIdx, e]);
    }
  }
  return pts.filter((_, i) => keep[i] === 1);
}

/**
 * 闭合环简化：以「距首点最远的顶点」把环切成两条开路径分别 DP 后拼回。
 * 环 ≤4 点直接原样返回（矩形环已是 4 角）。
 */
export function simplifyClosedPolygon(points: PolyPoint[], epsilon: number): PolyPoint[] {
  const n = points.length;
  if (n <= 4) return points.map((p) => ({ x: p.x, y: p.y }));
  let farIdx = 1;
  let farDist = -1;
  for (let i = 1; i < n; i += 1) {
    const d = Math.hypot(points[i].x - points[0].x, points[i].y - points[0].y);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const merged =
    farIdx <= 1 || farIdx >= n - 1
      ? simplifyOpen([...points, points[0]], epsilon).slice(0, -1)
      : simplifyOpen(points.slice(0, farIdx + 1), epsilon)
          .slice(0, -1)
          .concat(simplifyOpen(points.slice(farIdx).concat([points[0]]), epsilon).slice(0, -1));
  return merged.length >= 3 ? merged : points.map((p) => ({ x: p.x, y: p.y }));
}

/**
 * 两遍扫描 chamfer 距离变换（正交 1 / 对角 √2，近似欧氏）后按 pad 阈值膨胀。
 * 阈值 pad + 0.45：pad=0 时仅保留原像素（最近背景像素距离 1 > 0.45），
 * pad≥1 时对角邻居（√2 ≈ 1.414）也参与膨胀，得到近似圆形外扩。
 */
export function dilateByDistance(
  mask: Uint8Array,
  w: number,
  h: number,
  pad: number
): Uint8Array {
  const total = w * h;
  const INF = 1e9;
  const diag = Math.SQRT2;
  const dist = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    dist[i] = mask[i] === 1 ? 0 : INF;
  }
  // 前向扫描（左上 → 右下）。
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const i = row + x;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + 1);
      if (y > 0) {
        d = Math.min(d, dist[i - w] + 1);
        if (x > 0) d = Math.min(d, dist[i - w - 1] + diag);
        if (x < w - 1) d = Math.min(d, dist[i - w + 1] + diag);
      }
      dist[i] = d;
    }
  }
  // 后向扫描（右下 → 左上）。
  for (let y = h - 1; y >= 0; y -= 1) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x -= 1) {
      const i = row + x;
      let d = dist[i];
      if (x < w - 1) d = Math.min(d, dist[i + 1] + 1);
      if (y < h - 1) {
        d = Math.min(d, dist[i + w] + 1);
        if (x < w - 1) d = Math.min(d, dist[i + w + 1] + diag);
        if (x > 0) d = Math.min(d, dist[i + w - 1] + diag);
      }
      dist[i] = d;
    }
  }
  const threshold = pad + 0.45;
  const out = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    out[i] = dist[i] <= threshold ? 1 : 0;
  }
  return out;
}

/**
 * 描边框选主入口：mask →（pad>0 时膨胀）→ 外轮廓环 → DP 简化。
 * 返回顶点为格点坐标的闭合多边形（≥3 点；空 mask 返回 []）。
 */
export function extractDilatedOutline(
  mask: Uint8Array,
  w: number,
  h: number,
  pad: number,
  epsilon = 0.75
): PolyPoint[] {
  if (w <= 0 || h <= 0) return [];
  const effective = pad > 0 ? dilateByDistance(mask, w, h, pad) : mask;
  const ring = traceOuterBoundary(effective, w, h);
  if (ring.length < 4) return ring;
  return simplifyClosedPolygon(ring, epsilon);
}
