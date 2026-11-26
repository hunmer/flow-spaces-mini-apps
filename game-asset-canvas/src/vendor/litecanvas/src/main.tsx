import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {MaskPaintApp} from './components/MaskPaintApp.tsx';
import {CropApp} from './components/CropApp.tsx';
import {isMaskMode} from './services/maskBridge.ts';
import {isCropMode} from './services/cropBridge.ts';
import './index.css';

// 蒙版绘制模式：URL 带 mode=mask 时只挂载蒙版应用（隐藏编辑器全部工具栏）；
// 裁切选区模式：URL 带 mode=crop 时只挂载裁切应用（同样隐藏编辑器全部工具栏）；
// 其余情况挂载完整图片编辑器。
createRoot(document.getElementById('root')!).render(
  isMaskMode() ? <MaskPaintApp /> : isCropMode() ? <CropApp /> : <App />
);
