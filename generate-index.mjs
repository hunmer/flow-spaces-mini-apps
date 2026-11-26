#!/usr/bin/env node
/**
 * flow-spaces-mini-apps — 商店索引生成。
 * 扫描仓库根下的 *.zip（pack-mini-apps.mjs 的产物），提取 manifest 与图标，生成 index.json。
 * NOTE: 需先跑 pack-mini-apps.mjs —— intro/{id}.md 与 manifest.hasIntro 由 pack 写入；
 * 只跑本脚本而 zip 过旧时，下方的 intro 清理会误删 intro 目录。
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, unlinkSync, mkdirSync, statSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

const repoDir = fileURLToPath(new URL('.', import.meta.url));

function fileMD5(filePath) {
  return createHash('md5').update(readFileSync(filePath)).digest('hex');
}

function fileMtime(filePath) {
  return statSync(filePath).mtime.toISOString();
}

// ---- Minimal ZIP reader ----
function readZipEntry(buf, entry) {
  const sig = buf.readUInt32LE(entry.headerOffset);
  if (sig !== 0x04034b50) return null;
  const compressedSize = buf.readUInt32LE(entry.headerOffset + 18);
  const nameLen = buf.readUInt16LE(entry.headerOffset + 26);
  const extraLen = buf.readUInt16LE(entry.headerOffset + 28);
  const dataStart = entry.headerOffset + 30 + nameLen + extraLen;
  const data = buf.subarray(dataStart, dataStart + compressedSize);
  const method = buf.readUInt16LE(entry.headerOffset + 8);
  if (method === 0) return Buffer.from(data);
  if (method === 8) {
    try { return inflateRawSync(data); } catch { return null; }
  }
  return null;
}

function readZip(zipPath) {
  const buf = readFileSync(zipPath);
  const entries = [];
  const ICON_RE = /(^|\/)(icon|avatar|logo|cover)\.(png|jpe?g|webp|svg)$/i;
  // Locate central directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) return { entries, findIcon: () => null };
  const cdCount = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < cdCount; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const headerOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    entries.push({ name, headerOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return {
    entries,
    read: (name) => {
      const e = entries.find((e) => e.name === name);
      return e ? readZipEntry(buf, e) : null;
    },
    findIcon: () =>
      entries.find((e) => e.name === 'icon.png') ||
      entries.find((e) => e.name === 'avatar.png') ||
      entries.find((e) => ICON_RE.test(e.name)) ||
      null,
  };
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

// ---- main ----
const indexPath = join(repoDir, 'index.json');
const iconsDir = join(repoDir, 'icons');
mkdirSync(iconsDir, { recursive: true });
const existing = loadExistingIndex(indexPath);
const index = [];
const seenIds = new Set();
for (const entry of readdirSync(repoDir, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.zip')) continue;
  const id = basename(entry.name, '.zip');
  seenIds.add(id);
  const zipPath = join(repoDir, entry.name);
  const zip = readZip(zipPath);

  let name = id.replace(/[-_]/g, ' ');
  let icon;
  let iconUrl;
  let description;
  let type;
  const manifestBuf = zip.read('manifest.json');
  let version;
  let tags;
  let hasIntro = false;
  if (manifestBuf) {
    try {
      const manifest = JSON.parse(manifestBuf.toString('utf-8'));
      name = manifest.name || name;
      icon = manifest.icon;
      description = manifest.description;
      type = manifest.type;
      version = manifest.version;
      tags = Array.isArray(manifest.tags) ? manifest.tags : [];
      hasIntro = manifest.hasIntro === true;
    } catch { /* ignore */ }
  }

  // Extract icon.png (fallback: avatar.png) to icons/{id}.{ext}
  const iconEntry = zip.findIcon();
  if (iconEntry) {
    const iconData = readZipEntry(readFileSync(zipPath), iconEntry);
    if (iconData) {
      const ext = (extname(iconEntry.name) || '.png').slice(1).toLowerCase() || 'png';
      writeFileSync(join(iconsDir, `${id}.${ext}`), iconData);
      iconUrl = `mini-app/icons/${id}.${ext}`;
    }
  }

  const md5 = fileMD5(zipPath);
  const prev = existing.get(id);
  const updatedAt = (!prev || prev.md5 !== md5) ? fileMtime(zipPath) : prev.updatedAt;
  index.push({
    id, name, type, icon, iconUrl, description,
    hasIntro, version, tags,
    zipUrl: `mini-app/${entry.name}`, md5, updatedAt,
  });
}

// Clean stale icons whose template zip no longer exists
for (const f of readdirSync(iconsDir)) {
  if (!seenIds.has(f.replace(/\.[^.]+$/, ''))) unlinkSync(join(iconsDir, f));
}

// Clean stale intro files whose template no longer ships an intro
const introDir = join(repoDir, 'intro');
if (existsSync(introDir)) {
  const introIds = new Set(index.filter((i) => i.hasIntro).map((i) => i.id));
  for (const f of readdirSync(introDir)) {
    if (!f.endsWith('.md')) continue;
    const id = basename(f, '.md');
    if (!introIds.has(id)) unlinkSync(join(introDir, f));
  }
}

writeFileSync(indexPath, JSON.stringify(index, null, 2), 'utf-8');
console.log(`[mini-app] ${index.length} templates`);
