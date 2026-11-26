import { useCallback, useState } from 'react';
import { FileUpload, LayoutGrid } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UpstreamImageList, { orderUpstream } from './UpstreamImageList';
import GridStitchStudioDialog from '../GridStitchStudioDialog';
import { NODE_TYPES } from '../../utils/constants';
import { dedupeUrls } from '../../utils/workflow';
import UploadSection from './UploadSection';

/**
 * 网格拼接工作台节点（GridStitchStudio）：iframe 嵌入本地
 * vendor/gridstitch-studio/dist 构建产物，浏览器内多图网格拼接
 * （拖拽排序/裁剪/翻转/抠图/合并单元格/网格布局），全部本地处理无外部服务。
 *
 * 输入（可选，打开时整批注入为拼接帧）：
 * 1. FileUpload 用户上传的图（data.uploadedImages: string[]，持久化）
 * 2. 上游连线推入的图（data.images: string[]，由 computeInputImages 派生）
 *
 * 导出：工作台「导出拼接图到画布」→ iframe postMessage 回传 dataUrl
 *      → Dialog 经 uploadFile 拿 http URL → 写 data.output.images，下游可用。
 */
export default function GridStitchStudioNode({ id, data, selected }) {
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
      console.error('GridStitchStudio upload failed:', err);
      onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
    }
  }, [onUpdate]);

  const handleSave = useCallback((urls) => {
    onUpdate?.({ status: 'done', output: { images: urls }, error: undefined });
    setEditorOpen(false);
  }, [onUpdate]);

  const fileUploadValue = uploadedImages.map((url, i) => ({
    id: `up-${i}-${url.slice(-12)}`,
    file: { name: `gs-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
    preview: url,
  }));

  return (
    <NodeShell
      id={id}
      nodeType={NODE_TYPES.gridStitchStudio}
      data={data}
      selected={selected}
      targetHandle
      sourceHandle
      toolbarActions={[
        { label: '网格拼接', icon: <LayoutGrid className="h-3.5 w-3.5" />, title: '打开网格拼接工作台', onClick: () => setEditorOpen(true), disabled: uploading },
      ]}
    >
      <UploadSection>
        <FileUpload
        value={fileUploadValue}
        onChange={handleFilesChange}
        accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'] }}
        maxFiles={0}
        sortable
        placeholder="可选：上传图片，打开后载入拼接工作台"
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
          ? `输入图：${allInputs.length} 张（打开后整批载入为拼接帧）`
          : '无输入图（工作台内也可直接导入）'}
      </div>

      <button
        type="button"
        onClick={() => setEditorOpen(true)}
        disabled={uploading}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        ▦ 打开网格拼接工作台
      </button>

      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <GridStitchStudioDialog
        open={editorOpen}
        inputImages={allInputs}
        onSave={handleSave}
        onClose={() => setEditorOpen(false)}
      />
    </NodeShell>
  );
}
