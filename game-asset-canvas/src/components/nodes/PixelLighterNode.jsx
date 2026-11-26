import { useCallback, useState } from 'react';
import { FileUpload, Sun } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UpstreamImageList, { orderUpstream } from './UpstreamImageList';
import PixelLighterDialog from '../PixelLighterDialog';
import { NODE_TYPES } from '../../utils/constants';
import { dedupeUrls } from '../../utils/workflow';
import UploadSection from './UploadSection';

/**
 * 像素打光节点（Pixel Art Lighter）：iframe 嵌入本地拆分版
 * vendor/pixel-art-lighter（MIT, (c) 2026 Red Hat Sprite），
 * 像素画法线贴图 / Light Mask 生成 + 实时光照预览，全部本地处理。
 *
 * 输入（可选，打开时第一张注入为 albedo；工具是单图管线）：
 * 1. FileUpload 用户上传的图（data.uploadedImages: string[]，持久化）
 * 2. 上游连线推入的图（data.images: string[]，由 computeInputImages 派生）
 *
 * 导出：对话框「导出法线+遮罩」→ iframe 按视图渲染（缺失先自动生成）
 *      → postMessage 回传 dataUrl 列表 → Dialog 逐张 uploadFile 拿 http URL
 *      → 写 data.output.images（多图输出，下游可用）。
 */
export default function PixelLighterNode({ id, data, selected }) {
  const uploadedImages = Array.isArray(data?.uploadedImages) ? data.uploadedImages : [];
  const rawUpstream = Array.isArray(data?.images) ? data.images : [];
  const upstreamOrder = Array.isArray(data?.upstreamOrder) ? data.upstreamOrder : [];
  const upstreamImages = orderUpstream(rawUpstream, upstreamOrder);
  const allInputs = dedupeUrls([...uploadedImages, ...upstreamImages]);
  const uploading = data?.uploading;
  const onUpdate = data?.onUpdate;
  const [editorOpen, setEditorOpen] = useState(false);

  const handleFilesChange = useCallback(async (files) => {
    const AS = window.AgentSpaces;
    if (!AS?.uploadFile) {
      console.warn('AgentSpaces.uploadFile 不可用');
      return;
    }
    const list = files || [];
    if (!list.length) {
      onUpdate?.({ uploadedImages: [] });
      return;
    }
    const collected = [];
    const pending = [];
    for (const it of list) {
      const f = it?.file;
      if (!f) continue;
      const existing = f.uploadedUrl || f.uploadedHttpPath || f.url || f.httpPath;
      if (existing) { collected.push(existing); continue; }
      if (f instanceof File) pending.push(f);
    }
    onUpdate?.({ uploading: true, uploadError: undefined });
    try {
      for (const f of pending) {
        const uploaded = await AS.uploadFile(f);
        const httpUrl = uploaded?.url || uploaded?.httpPath;
        if (httpUrl) collected.push(httpUrl);
      }
      onUpdate?.({ uploadedImages: collected, uploading: false, error: undefined });
    } catch (err) {
      console.error('PixelLighter upload failed:', err);
      onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
    }
  }, [onUpdate]);

  const handleSave = useCallback((urls) => {
    onUpdate?.({ status: 'done', output: { images: urls }, error: undefined });
    setEditorOpen(false);
  }, [onUpdate]);

  const fileUploadValue = uploadedImages.map((url, i) => ({
    id: `up-${i}-${url.slice(-12)}`,
    file: { name: `pal-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
    preview: url,
  }));

  return (
    <NodeShell
      id={id}
      nodeType={NODE_TYPES.pixelLighter}
      data={data}
      selected={selected}
      targetHandle
      sourceHandle
      toolbarActions={[
        { label: '像素打光', icon: <Sun className="h-3.5 w-3.5" />, title: '打开像素打光编辑器', onClick: () => setEditorOpen(true), disabled: uploading },
      ]}
    >
      <UploadSection>
        <FileUpload
        value={fileUploadValue}
        onChange={handleFilesChange}
        accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'] }}
        maxFiles={1}
        sortable
        placeholder="可选：上传像素图作为 albedo"
        />
      </UploadSection>
      {uploading && <p className="text-[10px] text-primary">上传中…</p>}
      {data?.uploadError && (
        <p className="text-[10px] text-red-500">上传失败：{data.uploadError}</p>
      )}

      {upstreamImages.length > 0 && (
        <UpstreamImageList
          nodeId={id}
          urls={upstreamImages}
          resources={data?.imageResources}
          sortable
          onChangeOrder={(next) => onUpdate?.({ upstreamOrder: next })}
          itemLabel={(i) => `图 ${i + 1}`}
          onDelete={data?.onDeleteUpstreamImage}
          nonDeletableUrls={data?.protectedUpstreamImageUrls}
        />
      )}

      <div className="text-[11px] text-muted-foreground">
        {allInputs.length
          ? `输入图：${allInputs.length} 张（第一张载入为 albedo）`
          : '无输入图（工具内也可直接载入 PNG）'}
      </div>

      <button
        type="button"
        onClick={() => setEditorOpen(true)}
        disabled={uploading}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        💡 打开像素打光
      </button>

      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <PixelLighterDialog
        open={editorOpen}
        inputImages={allInputs}
        onSave={handleSave}
        onClose={() => setEditorOpen(false)}
      />
    </NodeShell>
  );
}
