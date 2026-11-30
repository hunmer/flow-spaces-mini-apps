#!/usr/bin/env node
/**
 * flow-spaces-mini-apps — 商店索引与文件级 md5 清单生成。
 *
 * 源目录即商店内容（manifest.json + src/** + 图标 + README.md），无 zip 打包环节：
 * 客户端按各 app 的 files.json 清单增量安装（server 对比本地文件 md5 按需下载）。
 *
 * 每个条目：
 *   id / name / type / version / description / tags / icon（来自 manifest.json）
 *   hasDevelopment            — 是否支持开发版；files 清单独立写入各 app/files.json
 *   md5:                        — 所有文件 md5 的聚合值（整体变更检测）
 *   iconUrl: mini-app/{id}/xx   — 直指源目录图标文件（存在 icon.png/avatar.png 时）
 *   hasIntro: README.md 存在    — 详情页直接读 mini-app/{id}/README.md
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const repoDir = fileURLToPath(new URL('.', import.meta.url));

const SKIP_FILES = new Set(['.DS_Store', 'node_modules', '.git', 'files.json']);
// app 内不入清单的目录（运行时数据）
const SKIP_DIRS = new Set(['data', 'configs', 'tmp', 'chat', 'node_modules', '.git']);
// 仓库根下非 app 的目录
const ROOT_SKIP = new Set(['.git']);

function md5Of(buf) {
  return createHash('md5').update(buf).digest('hex');
}

function fileMD5(filePath) {
  return md5Of(readFileSync(filePath));
}

function walkFiles(root) {
  const out = [];
  (function walk(dir, prefix) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_FILES.has(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full, rel);
      } else {
        out.push({ rel, full });
      }
    }
  })(root, '');
  return out;
}

function folderMD5(md5s) {
  return md5Of(Buffer.from(md5s.slice().sort().join('')));
}

function loadExistingIndex(indexPath) {
  if (!existsSync(indexPath)) return new Map();
  try {
    const items = JSON.parse(readFileSync(indexPath, 'utf-8'));
    return new Map((Array.isArray(items) ? items : []).map(item => [item.id, item]));
  } catch {
    return new Map();
  }
}

function getLatestMtime(dir) {
  let latest = 0;
  for (const { full } of walkFiles(dir)) {
    const m = statSync(full).mtimeMs;
    if (m > latest) latest = m;
  }
  return latest > 0 ? new Date(latest).toISOString() : undefined;
}

// ---- main ----
const indexPath = join(repoDir, 'index.json');
const existing = loadExistingIndex(indexPath);
const index = [];
let fileCount = 0;

for (const entry of readdirSync(repoDir, { withFileTypes: true })) {
  if (!entry.isDirectory() || ROOT_SKIP.has(entry.name)) continue;
  const appDir = join(repoDir, entry.name);
  const id = entry.name;

  let manifest = {};
  const manifestPath = join(appDir, 'manifest.json');
  if (!existsSync(manifestPath)) continue;
  if (existsSync(manifestPath)) {
    try { manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')); } catch { /* ignore */ }
  }

  const allFiles = walkFiles(appDir).map(({ rel, full }) => ({ path: rel, md5: fileMD5(full) }));
  const developmentRoots = allFiles
    .filter(file => /^src\/vendor\/[^/]+\/vite\.config\.(?:[cm]?[jt]s)$/.test(file.path))
    .map(file => file.path.slice(0, file.path.lastIndexOf('/') + 1));
  const development = allFiles.filter(file => developmentRoots.some(root =>
    file.path.startsWith(root) && !file.path.startsWith(`${root}dist/`)));
  const developmentPaths = new Set(development.map(file => file.path));
  const files = allFiles.filter(file => !developmentPaths.has(file.path));
  // 包含开发源码与路径，版本号不变、文件改名时同样能检查到更新。
  const md5 = md5Of(Buffer.from(JSON.stringify([...files, ...development].sort((a, b) => a.path.localeCompare(b.path)))));
  const prev = existing.get(id);
  const updatedAt = (!prev || prev.md5 !== md5) ? getLatestMtime(appDir) : prev.updatedAt;

  // 图标：源目录的 icon.png / avatar.png 直指（emoji 图标走 manifest.icon）
  let iconUrl;
  for (const candidate of ['icon.png', 'avatar.png', 'icon.svg']) {
    if (files.some(f => f.path === candidate)) {
      iconUrl = `mini-app/${id}/${candidate}`;
      break;
    }
  }

  // 封面：源目录的 cover.png / cover.jpg 直指（商店卡片背景图）
  let coverUrl;
  for (const candidate of ['cover.png', 'cover.jpg', 'cover.jpeg', 'cover.webp']) {
    if (files.some(f => f.path === candidate)) {
      coverUrl = `mini-app/${id}/${candidate}`;
      break;
    }
  }

  fileCount += files.length;
  const metadata = {
    id,
    name: manifest.name || id,
    type: manifest.type,
    icon: manifest.icon,
    iconUrl,
    ...(coverUrl ? { coverUrl } : {}),
    description: manifest.description,
    version: manifest.version,
    tags: Array.isArray(manifest.tags) ? manifest.tags : [],
    hasIntro: files.some(f => f.path === 'README.md'),
    hasDevelopment: development.length > 0,
    md5,
    updatedAt,
  };
  writeFileSync(join(appDir, 'files.json'), JSON.stringify({ ...metadata, files, ...(development.length ? { development } : {}) }, null, 2), 'utf-8');
  index.push(metadata);
}

index.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(indexPath, JSON.stringify(index, null, 2), 'utf-8');
writeFileSync(join(repoDir, 'checksums.json'), JSON.stringify(Object.fromEntries(index.map(app => [app.id, app.md5])), null, 2) + '\n', 'utf-8');

// 退役的 zip 打包产物目录（上一版构建机制遗留）
for (const stale of ['icons', 'intro']) {
  const dir = join(repoDir, stale);
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}

console.log(`[mini-app] ${index.length} apps, ${fileCount} files listed`);
