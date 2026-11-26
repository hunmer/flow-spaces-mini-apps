import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(new URL('../../../../../../../../apps/web/package.json', import.meta.url));
const babel = require('@babel/standalone');
function mount(file, props) {
  const slots = [];
  let cursor = 0;
  const jsx = (type, props) => ({ type, props });
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => { slots[index] = value; }];
    },
    useCallback: callback => callback,
  };
  const code = babel.transform(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    filename: file, presets: [['react', { runtime: 'automatic' }]], plugins: ['transform-modules-commonjs'],
  }).code;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
    if (name === '@flow-spaces/ui') return new Proxy({}, { get: (_, key) => key });
    if (name.includes('utils/constants')) return { NODE_TYPES: { imageEditor: 'imageEditor' } };
    return { __esModule: true, default: name.split('/').at(-1) };
  }, module, module.exports);
  return { render() { cursor = 0; return module.exports.default(props); } };
}
function all(tree, predicate) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(item => all(item, predicate));
  return [...(predicate(tree) ? [tree] : []), ...all(tree.props?.children, predicate)];
}

test('来自连线位于图片编辑节点表单最前，保留上传优先规则', () => {
  const view = mount('./ImageEditorNode.jsx', { id: 'editor', data: { images: ['upstream.png'] } });
  const children = view.render().props.children.filter(Boolean);
  assert.equal(all(children[0], el => el.props?.children === '🔗 来自连线').length, 1);
  assert.equal(children[1].type, 'UploadSection');
  const uploaded = mount('./ImageEditorNode.jsx', {
    id: 'editor', data: { images: ['upstream.png'], uploadedImages: ['upload.png'] },
  }).render();
  assert.equal(all(uploaded, el => el.props?.children === '🔗 来自连线').length, 0);
});

test('全屏查看为可选功能，默认不显示按钮和弹窗', () => {
  const tree = mount('./ImageComparePreview.jsx', { before: 'before.png', after: 'after.png' }).render();
  assert.equal(all(tree, el => el.type === 'button').length, 0);
  assert.equal(all(tree, el => el.type === 'Dialog').length, 0);
});

test('右上角图标打开80vw对比弹窗，保留两张图并支持关闭', () => {
  const view = mount('./ImageComparePreview.jsx', { before: 'before.png', after: 'after.png', allowFullscreen: true });
  let tree = view.render();
  const button = all(tree, el => el.type === 'button')[0];
  assert.equal(button.props.style.right, 8);
  assert.equal(button.props.style.top, 8);
  assert.equal(button.props['aria-label'], '全屏查看图片对比');
  let stopped = false;
  button.props.onClick({ stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  tree = view.render();
  const dialog = all(tree, el => el.type === 'Dialog')[0];
  assert.equal(dialog.props.open, true);
  const content = all(dialog, el => el.type === 'DialogContent')[0];
  assert.equal(content.props.style.width, '80vw');
  assert.equal(content.props.style.maxWidth, '80vw');
  const slider = all(content, el => el.type === 'ReactCompareSlider')[0];
  assert.equal(slider.props.itemOne.props.src, 'before.png');
  assert.equal(slider.props.itemTwo.props.src, 'after.png');
  assert.equal(slider.props.style.height, '70vh');
  dialog.props.onOpenChange(false);
  assert.equal(all(view.render(), el => el.type === 'Dialog')[0].props.open, false);
});

test('没有完整输入输出图时不展示图片对比', () => {
  assert.equal(mount('./ImageComparePreview.jsx', { before: 'before.png', allowFullscreen: true }).render(), null);
});
