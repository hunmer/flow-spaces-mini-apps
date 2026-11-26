import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

for (const type of ['gesturestart', 'gesturechange', 'gestureend'] as const) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

createRoot(document.getElementById('root')!).render(<App />);
