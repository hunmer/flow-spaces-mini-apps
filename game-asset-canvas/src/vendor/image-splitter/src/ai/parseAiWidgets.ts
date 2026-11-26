import type { Slice } from '../types/editor';
import { clampRectToBounds, sanitizeFileName } from '../slices/sliceOps';

export const DEFAULT_AI_PROMPT = `请识别图片中的所有独立 UI 控件（按钮、图标、文本标签、输入框、开关、徽章或独立卡片），仅输出 JSON 数组，不要包含 Markdown 说明或多余文本。
每项格式严格为：
{"id": "ui_1", "label": "button_start", "type": "button", "bbox": [x1, y1, x2, y2]}
规则：
1. bbox 采用 0–1000 归一化整数坐标，顺序严格为 [x1, y1, x2, y2]（x1=左边界, y1=上边界, x2=右边界, y2=下边界；x 为横向 0–1000，y 为纵向 0–1000，且 x1 < x2、y1 < y2）。
2. type 取值示例：button、icon、text、input、card、ui。
3. 紧贴每个独立控件边缘框选，不要将整张画布背景识别为一个框。`;

export type AiParseResult =
  | { ok: true; slices: Slice[] }
  | { ok: false; rawPreview: string; error: string };

function findBalancedJson(text: string): string | null {
  let startIdx = -1;
  let openChar = '';
  let closeChar = '';

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '[' || ch === '{') {
      startIdx = i;
      openChar = ch;
      closeChar = ch === '[' ? ']' : '}';
      break;
    }
  }
  if (startIdx === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return text.slice(startIdx, i + 1);
      }
    }
  }
  return null;
}

export function extractJsonCandidate(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]?.trim()) {
    const inner = fenceMatch[1].trim();
    return findBalancedJson(inner) ?? inner;
  }

  return findBalancedJson(trimmed);
}

interface RawAiWidget {
  id?: unknown;
  label?: unknown;
  name?: unknown;
  type?: unknown;
  bbox?: unknown;
}

function extractWidgetArray(parsed: unknown): RawAiWidget[] | null {
  if (Array.isArray(parsed)) return parsed as RawAiWidget[];
  if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    for (const key of ['controls', 'widgets', 'items', 'data']) {
      if (Array.isArray(record[key])) {
        return record[key] as RawAiWidget[];
      }
    }
    for (const val of Object.values(record)) {
      if (Array.isArray(val)) return val as RawAiWidget[];
    }
  }
  return null;
}

function parseNormalizedBbox(
  rawBbox: unknown,
  imgW: number,
  imgH: number
): { x: number; y: number; w: number; h: number } | null {
  if (!Array.isArray(rawBbox) || rawBbox.length !== 4) return null;
  const nums = rawBbox.map((n) => Number(n));
  if (nums.some((n) => !Number.isFinite(n))) return null;

  const clamp1000 = (v: number) => Math.max(0, Math.min(1000, v));
  const nx1 = clamp1000(Math.min(nums[0], nums[2]));
  const nx2 = clamp1000(Math.max(nums[0], nums[2]));
  const ny1 = clamp1000(Math.min(nums[1], nums[3]));
  const ny2 = clamp1000(Math.max(nums[1], nums[3]));

  if (nx2 - nx1 <= 0 || ny2 - ny1 <= 0) return null;

  const px = Math.round((nx1 / 1000) * imgW);
  const py = Math.round((ny1 / 1000) * imgH);
  const pw = Math.round(((nx2 - nx1) / 1000) * imgW);
  const ph = Math.round(((ny2 - ny1) / 1000) * imgH);

  if (pw < 2 || ph < 2) return null;
  return clampRectToBounds({ x: px, y: py, w: pw, h: ph }, imgW, imgH);
}

export function parseAiWidgetsResponse(
  rawText: string,
  imgWidth: number,
  imgHeight: number
): AiParseResult {
  const rawPreview = rawText.trim().slice(0, 200);
  const candidate = extractJsonCandidate(rawText);
  if (!candidate) {
    return {
      ok: false,
      rawPreview: rawPreview || '（空响应）',
      error: '模型返回内容不包含有效 JSON 结构',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return {
      ok: false,
      rawPreview: rawPreview || candidate.slice(0, 200),
      error: '模型返回内容 JSON 解析失败',
    };
  }

  const list = extractWidgetArray(parsed);
  if (!list) {
    return {
      ok: false,
      rawPreview,
      error: 'JSON 中未找到控件列表数组',
    };
  }

  if (list.length === 0) {
    return { ok: true, slices: [] };
  }

  const slices: Slice[] = [];
  let validStructureCount = 0;

  list.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const rect = parseNormalizedBbox(item.bbox, imgWidth, imgHeight);
    if (!rect) return;
    validStructureCount++;

    const rawName =
      typeof item.label === 'string' && item.label.trim()
        ? item.label.trim()
        : typeof item.name === 'string' && item.name.trim()
        ? item.name.trim()
        : typeof item.id === 'string' && item.id.trim()
        ? item.id.trim()
        : `ui_${String(index + 1).padStart(2, '0')}`;

    const rawType =
      typeof item.type === 'string' && item.type.trim() ? item.type.trim() : 'ui';

    slices.push({
      id: `ai_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 6)}`,
      name: sanitizeFileName(rawName, `ui_${index + 1}`),
      type: rawType,
      ...rect,
      included: true,
    });
  });

  if (list.length > 0 && validStructureCount === 0) {
    return {
      ok: false,
      rawPreview,
      error: 'JSON 字段缺少有效的 bbox:[x1,y1,x2,y2] 坐标',
    };
  }

  return { ok: true, slices };
}
