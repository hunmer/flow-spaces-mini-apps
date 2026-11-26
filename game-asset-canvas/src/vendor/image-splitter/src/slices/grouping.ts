import type { Rect, Slice } from '../types/editor';

export const OVERLAP_GROUP_COLORS = ['#ef4444', '#f59e0b', '#10b981', '#0ea5e9', '#8b5cf6', '#ec4899', '#84cc16', '#f97316'];

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export interface OverlapInfo {
  groups: string[][];
  groupIndexOf: Map<string, number>;
  groupColorOf: Map<string, string>;
}

export function computeOverlapInfo(slices: Slice[]): OverlapInfo {
  const parent = slices.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (i: number, j: number) => {
    const ri = find(i);
    const rj = find(j);
    if (ri !== rj) parent[rj] = ri;
  };

  for (let i = 0; i < slices.length; i += 1) {
    for (let j = i + 1; j < slices.length; j += 1) {
      if (rectsOverlap(slices[i], slices[j])) union(i, j);
    }
  }

  const membersByRoot = new Map<number, number[]>();
  slices.forEach((_, i) => {
    const root = find(i);
    const list = membersByRoot.get(root) || [];
    list.push(i);
    membersByRoot.set(root, list);
  });

  const groups: string[][] = [];
  const groupIndexOf = new Map<string, number>();
  const groupColorOf = new Map<string, string>();
  slices.forEach((_, i) => {
    const list = membersByRoot.get(i);
    if (!list || list.length < 2) return;
    const groupIndex = groups.length;
    const ids = list.map((idx) => slices[idx].id);
    groups.push(ids);
    const color = OVERLAP_GROUP_COLORS[groupIndex % OVERLAP_GROUP_COLORS.length];
    ids.forEach((id) => {
      groupIndexOf.set(id, groupIndex);
      groupColorOf.set(id, color);
    });
  });

  return { groups, groupIndexOf, groupColorOf };
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function clusterByOverlap<T extends { id: string }>(
  items: T[],
  groupIndexOf: Map<string, number>
): T[] {
  const result: T[] = [];
  const emitted = new Set<string>();
  for (const item of items) {
    if (emitted.has(item.id)) continue;
    result.push(item);
    emitted.add(item.id);
    const g = groupIndexOf.get(item.id);
    if (g === undefined) continue;
    for (const other of items) {
      if (!emitted.has(other.id) && groupIndexOf.get(other.id) === g) {
        result.push(other);
        emitted.add(other.id);
      }
    }
  }
  return result;
}
