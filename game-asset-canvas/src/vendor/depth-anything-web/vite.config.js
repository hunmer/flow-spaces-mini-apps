import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ORT_DIST_DIR = path.resolve(__dirname, 'node_modules/@huggingface/transformers/dist');
const ORT_ASSETS = [
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
];

const CODEC_ASSETS = {
  'mozjpeg_enc.wasm': path.resolve(__dirname, 'node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'),
  'webp_enc_simd.wasm': path.resolve(__dirname, 'node_modules/@jsquash/webp/codec/enc/webp_enc_simd.wasm'),
  'webp_enc.wasm': path.resolve(__dirname, 'node_modules/@jsquash/webp/codec/enc/webp_enc.wasm'),
  'squoosh_oxipng_bg.wasm': path.resolve(__dirname, 'node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm'),
};

function ortAssetsPlugin() {
  let outDir = 'dist';

  return {
    name: 'ort-assets-plugin',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        const match = ORT_ASSETS.find((name) => cleanUrl.endsWith(`/ort/${name}`));
        if (!match) {
          next();
          return;
        }
        const filePath = path.join(ORT_DIST_DIR, match);
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        res.setHeader(
          'Content-Type',
          match.endsWith('.wasm') ? 'application/wasm' : 'application/javascript; charset=utf-8',
        );
        fs.createReadStream(filePath).pipe(res);
      });
    },
    writeBundle() {
      const targetDir = path.resolve(__dirname, outDir, 'ort');
      fs.mkdirSync(targetDir, { recursive: true });
      for (const name of ORT_ASSETS) {
        const src = path.join(ORT_DIST_DIR, name);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(targetDir, name));
        }
      }
    },
  };
}

function codecAssetsPlugin() {
  let outDir = 'dist';
  const codecNames = Object.keys(CODEC_ASSETS);

  return {
    name: 'codec-assets-plugin',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        const match = codecNames.find((name) => cleanUrl.endsWith(`/codecs/${name}`));
        if (!match) {
          next();
          return;
        }
        const filePath = CODEC_ASSETS[match];
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/wasm');
        fs.createReadStream(filePath).pipe(res);
      });
    },
    writeBundle() {
      const targetDir = path.resolve(__dirname, outDir, 'codecs');
      fs.mkdirSync(targetDir, { recursive: true });
      for (const [name, src] of Object.entries(CODEC_ASSETS)) {
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(targetDir, name));
        }
      }
    },
  };
}

export default defineConfig({
  // 子路径部署（作为 mini-app vendor iframe 加载），全部资源相对引用
  base: './',
  plugins: [ortAssetsPlugin(), codecAssetsPlugin()],
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: [
      '@huggingface/transformers',
      'onnxruntime-web',
      '@jsquash/jpeg',
      '@jsquash/webp',
      '@jsquash/oxipng',
    ],
  },
  build: {
    target: 'esnext',
  },
});
