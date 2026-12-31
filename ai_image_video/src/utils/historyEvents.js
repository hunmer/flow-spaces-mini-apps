const changes = new EventTarget();

export function onHistoryChanged(listener) {
  if (!window.AgentSpaces.shared) return window.AgentSpaces.onConfigChanged(listener);
  const refresh = () => listener('generation-history.json');
  changes.addEventListener('change', refresh);
  return () => changes.removeEventListener('change', refresh);
}

export function refreshSharedHistory() {
  if (window.AgentSpaces?.shared) changes.dispatchEvent(new Event('change'));
}
