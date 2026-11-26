import { useCallback, useState } from 'react';
import { Crop, FileUpload, Tabs, TabsContent, TabsList, TabsTrigger } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UploadSection from './UploadSection';
import UpstreamImageList, { orderUpstream } from './UpstreamImageList';
import CropDialog from '../CropDialog';
import { NODE_TYPES, NODE_TYPE_TO_PROCESSOR } from '../../utils/constants';
import { dedupeUrls } from '../../utils/workflow';

/**
 * 裁切图片节点（ipCrop）：按钮式节点 —— 不在节点面板上摆参数表，
 * 点「打开裁切对话框」进可视化选区（拖动 / 画框 / 四角拉伸 / 比例锁定），
 * 确认后才执行。输入（上传 + 上游连线）与执行链路复用 ImageProcessNode 的模式：
 *
 *   data.onProcessLocal(id, 'crop', { mode:'custom', x, y, w, h }, inputImages, nodeType)
 *
 * 产出图由 NodeShell 统一渲染（data.output.images）。
 */
export default function CropNode({ id, type, data, selected }) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const processorId = NODE_TYPE_TO_PROCESSOR[type] || 'crop';

  const uploadedImages = Array.isArray(data?.uploadedImages) ? data.uploadedImages : [];
  const rawUpstream = Array.isArray(data?.images) ? data.images : [];
  const upstreamOrder = Array.isArray(data?.upstreamOrder) ? data.upstreamOrder : [];
  const upstreamImages = orderUpstream(rawUpstream, upstreamOrder);
  // 合并输入：上传图在前 + 上游连线图（已排序）在后，去重保序
  const inputImages = dedupeUrls([...uploadedImages, ...upstreamImages]);

  const status = data?.status || 'idle';
  const running = status === 'running';
  const cancelled = status === 'cancelled';
  const error = data?.error;
  const uploading = data?.uploading;
  const onUpdate = data?.onUpdate;
  const onProcessLocal = data?.onProcessLocal;
  const onCancelProcess = data?.onCancelProcess;

  // FileUpload onChange：新文件经 window.AgentSpaces.uploadFile 上传拿 http URL 持久化（与 ImageProcessNode 一致）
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
        console.error('CropNode upload failed:', err);
        onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
        return;
      }
    }
    onUpdate?.({ uploadedImages: urls, uploading: false });
  }, [onUpdate]);

  // 对话框确认：CropDialog 回传 { mode:'custom', x, y, w, h }（百分比），await 让对话框拿到 running/error
  const handleDialogRun = useCallback(async (params, images) => {
    await onProcessLocal?.(id, processorId, params, images, type || NODE_TYPES.ipCrop);
  }, [onProcessLocal, id, processorId, type]);

  // FileUpload value：把持久化 URL 转回 FileUploadFile 格式（带预览）
  const fileUploadValue = uploadedImages.map((url, i) => ({
    id: `up-${i}-${url.slice(-12)}`,
    file: { name: `upload-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
    preview: url,
  }));

  const upCount = uploadedImages.length;
  const usCount = upstreamImages.length;

  const uploadBlock = (
    <>
      <UploadSection>
        <FileUpload
          value={fileUploadValue}
          onChange={handleFilesChange}
          accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'] }}
          maxFiles={0}
          sortable
          placeholder="点击或拖入多张图（可拖拽排序）"
        />
      </UploadSection>
      {uploading && (
        <p className="text-[10px] text-primary">上传中…</p>
      )}
      {data?.uploadError && (
        <p className="text-[10px] text-red-500">上传失败：{data.uploadError}</p>
      )}
    </>
  );

  return (
    <NodeShell
      id={id}
      nodeType={type || NODE_TYPES.ipCrop}
      data={data}
      selected={selected}
      targetHandle
      sourceHandle
      onRun={() => { if (inputImages.length && !uploading) setDialogOpen(true); }}
    >
      <p className="text-[10px] leading-snug text-muted-foreground">
        打开裁切对话框，在图上拖出选区后确认执行；多张图应用同一选区。
      </p>

      {/* 输入图：有连线输入时用 Tabs（上传/连线二选一）；nodrag 防止点 tab 拖动节点 */}
      {usCount > 0 ? (
        <Tabs defaultValue={upCount ? 'upload' : 'upstream'} className="nodrag nopan">
          <TabsList className="w-full">
            <TabsTrigger value="upload" className="flex-1 gap-1 text-xs">
              上传{upCount > 0 && <span className="text-muted-foreground">({upCount})</span>}
            </TabsTrigger>
            <TabsTrigger value="upstream" className="flex-1 gap-1 text-xs">
              连线{usCount > 0 && <span className="text-muted-foreground">({usCount})</span>}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="upload" className="mt-2">
            {uploadBlock}
          </TabsContent>
          <TabsContent value="upstream" className="mt-2">
            <UpstreamImageList
              nodeId={id}
              urls={upstreamImages}
              resources={data?.imageResources}
              sortable
              onChangeOrder={(next) => onUpdate?.({ upstreamOrder: next })}
              onDelete={data?.onDeleteUpstreamImage}
              nonDeletableUrls={data?.protectedUpstreamImageUrls}
            />
          </TabsContent>
        </Tabs>
      ) : (
        uploadBlock
      )}

      {/* 输入来源统计 */}
      <div className="text-[11px] text-muted-foreground">
        {inputImages.length > 0
          ? `输入 ${inputImages.length} 张${upCount ? `（上传 ${upCount}` : ''}${upCount && usCount ? ' + ' : ''}${usCount ? `连线 ${usCount}` : ''}${upCount || usCount ? '）' : ''}`
          : '输入：无（上传或连线）'}
      </div>

      {/* 执行按钮 + 取消按钮。data-fixed-footer：固定在节点底部 footer，不进入滚动区 */}
      <div data-fixed-footer className="flex flex-col gap-2">
        {running ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled
              className="flex-1 cursor-not-allowed rounded-md bg-primary/70 px-3 py-1.5 text-xs font-medium text-primary-foreground opacity-80"
            >
              {data?.statusMsg || '处理中…'}
            </button>
            <button
              type="button"
              onClick={() => onCancelProcess?.(id)}
              title="取消生成"
              className="shrink-0 rounded-md border border-destructive bg-background px-3 py-1.5 text-xs font-medium text-destructive transition hover:bg-destructive hover:text-destructive-foreground"
            >
              取消生成
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setDialogOpen(true)}
            disabled={uploading || !inputImages.length}
            className="flex w-full items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Crop className="h-3.5 w-3.5" />
            打开裁切对话框
          </button>
        )}

        {cancelled && (
          <p className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">已取消</p>
        )}

        {error && (
          <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{error}</p>
        )}
      </div>

      <CropDialog
        open={dialogOpen}
        images={inputImages}
        onClose={() => setDialogOpen(false)}
        onRun={handleDialogRun}
      />
    </NodeShell>
  );
}
