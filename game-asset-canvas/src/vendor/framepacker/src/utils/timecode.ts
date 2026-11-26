export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00';
  const totalCentis = Math.round(seconds * 100);
  const mins = Math.floor(totalCentis / 6000);
  const secs = Math.floor((totalCentis % 6000) / 100);
  const centis = totalCentis % 100;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function formatTimecodeMs(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.000';
  const totalMs = Math.round(seconds * 1000);
  const mins = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function parseTimecode(input: string): number | null {
  const trimmed = input.trim();
  const match = trimmed.match(/^(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!match) {
    const asNumber = Number(trimmed);
    if (Number.isFinite(asNumber) && asNumber >= 0) return asNumber;
    return null;
  }
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (secs >= 60) return null;
  const fracStr = match[3] ?? '0';
  const frac = Number(fracStr) / Math.pow(10, fracStr.length);
  return mins * 60 + secs + frac;
}

export function clampRange(
  start: number,
  end: number,
  duration: number
): { start: number; end: number } {
  const safeDuration = Math.max(0, Number.isFinite(duration) ? duration : 0);
  const s = Math.max(0, Math.min(start, safeDuration));
  const e = Math.max(s, Math.min(end, safeDuration));
  return { start: s, end: e };
}

export function estimateFrameCount(start: number, end: number, fps: number): number {
  const span = Math.max(0, end - start);
  const clampedFps = Math.max(1, Math.min(60, Math.round(fps)));
  if (span <= 0) return 0;
  return Math.max(1, Math.ceil(span * clampedFps));
}

export function buildTargetTimestamps(start: number, end: number, fps: number): number[] {
  const count = estimateFrameCount(start, end, fps);
  if (count <= 0) return [];
  const step = 1 / Math.max(1, Math.min(60, Math.round(fps)));
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = Math.min(end, start + i * step);
    result.push(Number(t.toFixed(4)));
  }
  return result;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function padFrameNumber(index: number, digits = 4): string {
  return String(index).padStart(digits, '0');
}
