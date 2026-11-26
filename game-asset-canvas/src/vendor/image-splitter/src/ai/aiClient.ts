import { DEFAULT_AI_PROMPT } from './parseAiWidgets';

const AI_PROMPT_STORAGE_KEY = 'image_splitter_ai_prompt_v1';

export const DEFAULT_AI_TIMEOUT_MS = 180_000;
export const HOST_STATUS_TIMEOUT_MS = 5_000;

const MSG_REQUEST_STATUS = 'image-splitter:request-ai-status';
const MSG_STATUS = 'image-splitter:ai-status';
const MSG_REQUEST_ANALYZE = 'image-splitter:request-ui-analyze';
const MSG_ANALYZE = 'image-splitter:ui-analysis';
const MSG_REQUEST_CUTOUT = 'image-splitter:request-cutout';
const MSG_CUTOUT_RESULT = 'image-splitter:cutout-result';

export const CUTOUT_TIMEOUT_MS = 300_000;

const NOT_EMBEDDED_MESSAGE = 'AI 识别需嵌入 game-asset-canvas 画布运行（宿主桥不可用）';
const CUTOUT_NOT_EMBEDDED_MESSAGE = '工作流抠图需嵌入 game-asset-canvas 画布运行（宿主桥不可用）';
const AGENT_NOT_CONFIGURED_MESSAGE =
  '尚未配置 BBox 检测 Agent，请在 game-asset-canvas 设置 → BBox 检测器 中配置 AI 模型后重试';

interface HostReplyPayload {
  requestId: string;
  ok: boolean;
  code?: string;
  rawText?: string;
  dataUrl?: string;
  error?: string;
}

function genRequestId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function postToHost(type: string, payload: Record<string, unknown>): boolean {
  if (window.parent === window) return false;
  try {
    window.parent.postMessage({ type, payload }, window.location.origin);
    return true;
  } catch {
    return false;
  }
}

function waitForHostReply(
  replyType: string,
  requestId: string,
  timeoutMs: number,
  userSignal: AbortSignal | undefined,
): Promise<HostReplyPayload | null> {
  return new Promise((resolve) => {
    let settled = false;
    let timer = 0;

    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      userSignal?.removeEventListener('abort', onAbort);
    };
    const finish = (reply: HostReplyPayload | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(reply);
    };
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const data = ev.data as { type?: string; payload?: HostReplyPayload } | null;
      if (!data || data.type !== replyType) return;
      const reply = data.payload;
      if (!reply || reply.requestId !== requestId) return;
      finish(reply);
    };
    const onAbort = () => finish(null);

    window.addEventListener('message', onMessage);
    userSignal?.addEventListener('abort', onAbort, { once: true });
    timer = window.setTimeout(() => finish(null), timeoutMs);
  });
}

export function loadSavedAiPrompt(): string {
  try {
    const val = localStorage.getItem(AI_PROMPT_STORAGE_KEY);
    if (val && val.trim().length > 0) return val;
  } catch {
    // Use default template
  }
  return DEFAULT_AI_PROMPT;
}

export function encodeImageToDataUrl(img: HTMLImageElement, maxSide = 1600): string {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(nw, nh));
  const w = Math.max(1, Math.round(nw * scale));
  const h = Math.max(1, Math.round(nh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法读取当前图片像素数据');
  }
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

export async function fetchHostAiStatus(): Promise<{ ok: boolean; message?: string }> {
  const requestId = genRequestId();
  const posted = postToHost(MSG_REQUEST_STATUS, { requestId });
  if (!posted) {
    return { ok: false, message: NOT_EMBEDDED_MESSAGE };
  }
  const reply = await waitForHostReply(MSG_STATUS, requestId, HOST_STATUS_TIMEOUT_MS, undefined);
  if (!reply) {
    return { ok: false, message: '宿主画布未响应 AI 状态查询，请确认在 game-asset-canvas 中打开本工具' };
  }
  if (!reply.ok) {
    return { ok: false, message: reply.error ?? AGENT_NOT_CONFIGURED_MESSAGE };
  }
  return { ok: true };
}

export type AiRequestOutcome =
  | { kind: 'ok'; rawText: string }
  | { kind: 'cancelled' }
  | { kind: 'timeout'; message: string }
  | { kind: 'missing_key'; message: string }
  | { kind: 'error'; message: string };

export async function requestAiUiDetection(params: {
  img: HTMLImageElement;
  prompt: string;
  userSignal: AbortSignal;
  timeoutMs?: number;
}): Promise<AiRequestOutcome> {
  const { img, prompt, userSignal, timeoutMs = DEFAULT_AI_TIMEOUT_MS } = params;
  if (userSignal.aborted) {
    return { kind: 'cancelled' };
  }
  if (window.parent === window) {
    return { kind: 'error', message: NOT_EMBEDDED_MESSAGE };
  }

  let dataUrl: string;
  try {
    dataUrl = encodeImageToDataUrl(img);
  } catch (err) {
    return {
      kind: 'error',
      message: err instanceof Error ? err.message : '无法读取当前图片像素数据',
    };
  }

  const requestId = genRequestId();
  const posted = postToHost(MSG_REQUEST_ANALYZE, { requestId, prompt, dataUrl });
  if (!posted) {
    return { kind: 'error', message: NOT_EMBEDDED_MESSAGE };
  }

  const reply = await waitForHostReply(MSG_ANALYZE, requestId, timeoutMs, userSignal);
  if (!reply) {
    if (userSignal.aborted) {
      return { kind: 'cancelled' };
    }
    return {
      kind: 'timeout',
      message: `AI 识别超时（超过 ${Math.round(timeoutMs / 1000)} 秒自动中断），请重试`,
    };
  }
  if (!reply.ok) {
    if (reply.code === 'AGENT_NOT_CONFIGURED') {
      return { kind: 'missing_key', message: reply.error ?? AGENT_NOT_CONFIGURED_MESSAGE };
    }
    return { kind: 'error', message: reply.error ?? 'AI 识别请求失败' };
  }
  return { kind: 'ok', rawText: reply.rawText ?? '' };
}

export type CutoutOutcome =
  | { kind: 'ok'; dataUrl: string }
  | { kind: 'timeout'; message: string }
  | { kind: 'error'; message: string };

export async function requestHostCutout(params: {
  dataUrl: string;
  timeoutMs?: number;
}): Promise<CutoutOutcome> {
  const { dataUrl, timeoutMs = CUTOUT_TIMEOUT_MS } = params;
  if (window.parent === window) {
    return { kind: 'error', message: CUTOUT_NOT_EMBEDDED_MESSAGE };
  }
  const requestId = genRequestId();
  const posted = postToHost(MSG_REQUEST_CUTOUT, { requestId, dataUrl });
  if (!posted) {
    return { kind: 'error', message: CUTOUT_NOT_EMBEDDED_MESSAGE };
  }
  const reply = await waitForHostReply(MSG_CUTOUT_RESULT, requestId, timeoutMs, undefined);
  if (!reply) {
    return {
      kind: 'timeout',
      message: `工作流抠图超时（超过 ${Math.round(timeoutMs / 1000)} 秒），请重试`,
    };
  }
  if (!reply.ok || !reply.dataUrl) {
    return { kind: 'error', message: reply.error ?? '工作流抠图未返回图片' };
  }
  return { kind: 'ok', dataUrl: reply.dataUrl };
}
