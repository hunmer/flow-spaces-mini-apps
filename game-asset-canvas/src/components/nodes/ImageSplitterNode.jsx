import { useCallback, useState } from 'react';
import { FileUpload } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UpstreamImageList from './UpstreamImageList';
import ImageSplitterDialog from '../ImageSplitterDialog';
import { NODE_TYPES } from '../../utils/constants';
import { dedupeUrls } from '../../utils/workflow';
import UploadSection from './UploadSection';

/**
 * 图片拆分器节点：多图输入（上传 + 连线），弹出 vendored image-splitter 编辑器
 * （iframe 桥接），支持框选/自动检测/网格/裁切切片与 AI 识别（宿主 BBox Agent），
 * 导出切片写回 output.images 供下游连线消费。
 *
 * 输入来源（两种合并去重，多图）：
 * 1. FileUpload 用户上传的图（data.uploadedImages: string[]，持久化）
 * 2. 上游连线推入的图（data.images: string[]，由 computeInputImages 派生）
 *
 * 拆分模式（data.splitterMode: 'ui' | 'sprite'，默认 'ui'）：
 * 决定打开编辑器时新标签页的默认素材类型——精灵图模式预置网格切分与帧动画预览
 * （等价旧 Sheet 拆分节点场景），UI 图模式只保留框选/检测/裁切。
 */
export default function ImageSplitterNode({ id, data, selected }) {
  const uploadedImages = Array.isArray(data?.uploadedImages) ? data.uploadedImages : [];
  const upstreamImages = Array.isArray(data?.images) ? data.images : [];
  const inputImages = dedupeUrls([...uploadedImages, ...upstreamImages]);
  const status = data?.status || 'idle';
  const error = data?.error;
  const onUpdate = data?.onUpdate;
  const uploading = data?.uploading;
  const agentConfig = data?.agentConfig;
  const cutoutWorkflowId = data?.cutoutWorkflowId;
  const splitterMode = data?.splitterMode === 'sprite' ? 'sprite' : 'ui';
  const [dialogOpen, setDialogOpen] = useState(false);

  const handleFilesChange = useCallback(async (files) => {
    const AS = window.AgentSpaces;
    if (!AS?.uploadFile) {
      console.warn('AgentSpaces.uploadFile 不可用');
      return;
    }
    const urls = [];
    const pending = [];
    for (const item of files || []) {
      const f = item?.file;
      if (!f) continue;
      const existing = f.uploadedUrl || f.uploadedHttpPath || f.url || f.httpPath;
      if (existing) { urls.push(existing); continue; }
      if (f instanceof File) pending.push(f);
    }
    if (pending.length) {
      onUpdate?.({ uploading: true, uploadError: undefined });
      try {
        for (const f of pending) {
          const uploaded = await AS.uploadFile(f);
          const httpUrl = uploaded?.url || uploaded?.httpPath;
          if (httpUrl) urls.push(httpUrl);
        }
      } catch (err) {
        console.error('ImageSplitter upload failed:', err);
        onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
        return;
      }
    }
    onUpdate?.({ uploadedImages: urls, uploading: false, error: undefined });
  }, [onUpdate]);

  // items = [{url, fileName?, box?, imageWidth?, imageHeight?}]（ImageSplitterDialog onSave 的新签名，box = 切片原位）
  const handleSave = useCallback((items) => {
    const urls = (Array.isArray(items) ? items : []).map((it) =>
      typeof it === 'string' ? it : it?.url,
    ).filter(Boolean);
    onUpdate?.({ status: 'done', output: { images: urls }, error: undefined });
  }, [onUpdate]);

  const fileUploadValue = uploadedImages.map((url, i) => ({
    id: `up-${i}-${url.slice(-12)}`,
    file: { name: `input-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
    preview: url,
  }));

  return (
    <NodeShell id={id} nodeType={NODE_TYPES.imageSplitter} data={data} selected={selected} targetHandle sourceHandle>
      <UploadSection>
        <FileUpload
        value={fileUploadValue}
        onChange={handleFilesChange}
        accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'] }}
        maxFiles={0}
        sortable
        placeholder="点击或拖入图片（可多张）"
        />
      </UploadSection>
      {uploading && <p className="text-[10px] text-primary">上传中…</p>}
      {data?.uploadError && (
        <p className="text-[10px] text-red-500">上传失败：{data.uploadError}</p>
      )}

      {upstreamImages.length > 0 && (
        <UpstreamImageList nodeId={id} urls={upstreamImages} resources={data?.imageResources} sortable onChangeOrder={(next) => onUpdate?.({ upstreamOrder: next })} onDelete={data?.onDeleteUpstreamImage} nonDeletableUrls={data?.protectedUpstreamImageUrls} />
      )}

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-muted-foreground">拆分模式</span>
        <select
          className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
          value={splitterMode}
          onChange={(e) => onUpdate?.({ splitterMode: e.target.value })}
        >
          <option value="ui">UI图</option>
          <option value="sprite">精灵图</option>
        </select>
      </label>

      <div className="text-[11px] text-muted-foreground">
        {inputImages.length > 0
          ? `输入 ${inputImages.length} 张${uploadedImages.length ? `（上传 ${uploadedImages.length}` : ''}${uploadedImages.length && upstreamImages.length ? ' + ' : ''}${upstreamImages.length ? `连线 ${upstreamImages.length}` : ''}${uploadedImages.length || upstreamImages.length ? '）' : ''}`
          : '输入：无（上传或连线）'}
      </div>

      <button
        type="button"
        onClick={() => setDialogOpen(true)}
        disabled={uploading || !inputImages.length}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        打开图片拆分器
      </button>

      {status === 'running' && (
        <p className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">处理中…</p>
      )}
      {error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{error}</p>
      )}

      <ImageSplitterDialog
        open={dialogOpen}
        inputImages={inputImages}
        defaultAssetMode={splitterMode}
        onSave={handleSave}
        onClose={() => setDialogOpen(false)}
        agentConfig={agentConfig}
        cutoutWorkflowId={cutoutWorkflowId}
      />
    </NodeShell>
  );
}
