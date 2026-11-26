import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // 相对 base：dist 会以 iframe 子路径
  // （/api/mini-apps/<id>/src/file/vendor/gridstitch-studio/dist/）
  // 被 flow-spaces 宿主加载，资源引用必须相对解析（与 vendor/litecanvas 同策略）
  base: './',
  plugins: [react()],
  worker: {
    format: 'es',
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
