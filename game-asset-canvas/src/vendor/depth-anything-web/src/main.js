import './styles/main.css';
import './host-bridge.js';
import { mountApp } from './ui/app.js';

// mountApp 返回 UI 编辑器桥 API（setActiveTab/loadFile/exportBlob），
// host-bridge.js 的 daw:load-images / daw:export-request 通过该全局对象消费。
const app = mountApp(document.getElementById('app'));
window.__DAW_APP__ = app;
