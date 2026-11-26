/**
 * Pixellab 动作模板预览（Template Motion 复刻）加载器。
 *
 * vendor/pixellab-anim/ 复刻了 pixellab.ai "Template Motion" 区域：
 * 49 个 mannequin 骨骼动作 × 8 朝向（392 份骨架数据，2400+ 帧），
 * 8fps 循环播放 + 帧滑块 + 分类筛选，three.js 渲染紫色 stand-in 身体。
 *
 * template.html 是带 /*__DATA__*​/ 等占位符的源码模板（直接打开白屏），
 * build.js 将 data/*.json、mannequin.fbx、vendor/three.min.js 等注入后
 * 产出单文件 pixellab-anim-preview.html（零依赖、无需联网），因此 Dialog
 * 直接 iframe 加载构建产物（同源路径段形式，同 lpc-workshop 的加载方式）：
 *
 *   {origin}/api/mini-apps/{projectId}/src/file/vendor/pixellab-anim/pixellab-anim-preview.html
 */

export const PIXELLAB_ANIM_REL = 'vendor/pixellab-anim/pixellab-anim-preview.html';

/**
 * 构建预览页面的同源 URL。
 * 从 AS.srcFileUrl() 的返回值里提取 projectId（复用 buildLpcWorkshopUrl 的推导方式），
 * 再拼路径段形式路由。
 * @returns {string} iframe 可直接加载的同源绝对 URL
 */
export function buildPixellabAnimUrl() {
  const AS = window.AgentSpaces;
  const origin = window.location.origin;
  const sample = AS?.srcFileUrl ? AS.srcFileUrl('x') : '';
  const m = /\/api\/mini-apps\/([^/]+)\/src\/file/.exec(sample);
  const projectId = m ? m[1] : '';
  if (!projectId) {
    throw new Error('无法从宿主 srcFileUrl 推导 mini-app projectId');
  }
  return `${origin}/api/mini-apps/${projectId}/src/file/${PIXELLAB_ANIM_REL}`;
}
