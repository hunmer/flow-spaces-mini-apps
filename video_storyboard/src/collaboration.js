import boards from './services/boards.js';

export function syncOptions(boardId) {
  return { documentId: boardId, mode: 'adapter', ...boards.schema };
}

export function selectionAfterChange(ids, before, next) {
  if (!ids.length || before === next) return ids;
  const available = new Set(next.map(c => c.id));
  const remaining = ids.filter(id => available.has(id));
  if (remaining.length === ids.length) return ids;
  if (remaining.length || !next.length) return remaining;
  const index = before.findIndex(c => c.id === ids.at(-1));
  return [next[Math.max(0, Math.min(index, next.length - 1))].id];
}
