import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './'：dist 由宿主经 /api/mini-apps/game-asset-canvas/src/file/vendor/camp-builder/dist/ 服务，
// 资源必须是相对路径（与 director-desk-web 构建产物同形式）。
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 5180,
  },
});
