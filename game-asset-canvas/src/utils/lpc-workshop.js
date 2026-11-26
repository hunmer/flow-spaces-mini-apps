/**
 * LPC 角色工坊（Universal LPC Spritesheet Character Generator）加载器。
 *
 * vendor/Universal-LPC-Spritesheet-Character-Generator/ 是上游的 Vite 构建产物
 * （见其 BUILD-NOTES.md），页面内资源全部相对路径（./assets/*、spritesheets/*）。
 * 因此不走 srcdoc 重写（建筑工坊那套），而是直接用宿主静态路由的
 * 「路径段形式」同源加载 iframe，相对路径在服务端路由下自然解析：
 *
 *   {origin}/api/mini-apps/{projectId}/src/file/vendor/Universal-LPC-Spritesheet-Character-Generator/index.html
 *
 * 页面由根目录 lpc-bridge.js（index.html 已注入）在 #download-buttons 里加
 * 「 导出到画布」按钮，点击后 postMessage：
 *   - lpc-workshop:ready  { width, height }          UI 挂载完成
 *   - lpc-workshop:export { dataUrl, width, height } 完整 spritesheet PNG
 */

export const LPC_WORKSHOP_REL = 'vendor/Universal-LPC-Spritesheet-Character-Generator/index.html';

/**
 * 构建工坊页面的同源 URL。
 * 从 AS.srcFileUrl() 的返回值里提取 projectId（复用 DirectorDeskDialog 的推导方式），
 * 再拼路径段形式路由。
 * @returns {string} iframe 可直接加载的同源绝对 URL
 */
export function buildLpcWorkshopUrl() {
  const AS = window.AgentSpaces;
  const origin = window.location.origin;
  const sample = AS?.srcFileUrl ? AS.srcFileUrl('x') : '';
  const m = /\/api\/mini-apps\/([^/]+)\/src\/file/.exec(sample);
  const projectId = m ? m[1] : '';
  if (!projectId) {
    throw new Error('无法从宿主 srcFileUrl 推导 mini-app projectId');
  }
  return `${origin}/api/mini-apps/${projectId}/src/file/${LPC_WORKSHOP_REL}`;
}
