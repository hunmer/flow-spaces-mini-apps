// 顶层画布保持当前页镜像，兼容已有 Agent、版本与导入导出入口。
export function normalizeCanvasPages(state) {
  const source = state || {};
  const pages = Array.isArray(source.pages) && source.pages.length
    ? source.pages
    : [{ id: 'page-default', name: '页面 1', description: '', createdAt: Date.now(), ...canvasFields(source) }];
  const activePageId = pages.some((page) => page.id === source.activePageId)
    ? source.activePageId : pages[0].id;
  const active = pages.find((page) => page.id === activePageId);
  // 旧入口和后台任务仍可直接更新顶层画布。
  const current = Array.isArray(source.nodes) ? canvasFields(source) : canvasFields(active);
  return { ...source, ...current, activePageId,
    pages: pages.map((page) => page.id === activePageId ? { ...page, ...current } : page) };
}

export function canvasFields(state = {}) {
  return { nodes: state.nodes || [], edges: state.edges || [], groups: state.groups || [],
    ...(state.viewport ? { viewport: state.viewport } : {}) };
}

export function captureCanvasPage(document, state) {
  const fields = canvasFields(state);
  return { ...document, ...fields, pages: document.pages.map((page) => (
    page.id === document.activePageId ? { ...page, ...fields } : page
  )) };
}

export function selectCanvasPage(document, id) {
  const page = document.pages.find((item) => item.id === id);
  return page ? { ...document, ...canvasFields(page), viewport: page.viewport, activePageId: id } : document;
}
