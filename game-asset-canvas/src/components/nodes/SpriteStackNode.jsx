import { useCallback, useState } from 'react';
import { FileUpload, Layers } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UpstreamImageList, { orderUpstream } from './UpstreamImageList';
import LocalProgramSetup from '../LocalProgramSetup';
import SpriteStackDialog from '../SpriteStackDialog';
import { NODE_TYPES } from '../../utils/constants';
import { dedupeUrls } from '../../utils/workflow';
import UploadSection from './UploadSection';

/**
 * 精灵堆叠节点（spriteStack）：四视图 → 假 3D 精灵。
 *
 * 本地 Python（vendor/sprite-stacking，GitHub danielwh2/sprite-stacking）
 * 切片 + ffmpeg 编码带 Alpha 的旋转 WebM；工作台为 iframe 嵌入本地拆分版
 * vendor/sprite-stack-studio。
 *
 * 输入（可选，打开时第一张注入为四视图；单图管线）：
 * 1. FileUpload 用户上传的四视图（data.uploadedImages: string[]，持久化）
 * 2. 上游连线推入的图（data.images: string[]，由 computeInputImages 派生）
 *
 * 输出：data.output.videos（透明旋转 WebM，可连线视频展示节点）+
 *      data.output.images（切片条 / 检查图）。
 */
export default function SpriteStackNode({ id, data, selected }) {
  const uploadedImages = Array.isArray(data?.uploadedImages) ? data.uploadedImages : [];
  const rawUpstream = Array.isArray(data?.images) ? data.images : [];
  const upstreamOrder = Array.isArray(data?.upstreamOrder) ? data.upstreamOrder : [];
  const upstreamImages = orderUpstream(rawUpstream, upstreamOrder);
  const allInputs = dedupeUrls([...uploadedImages, ...upstreamImages]);
  const uploading = data?.uploading;
  const onUpdate = data?.onUpdate;
  const [editorOpen, setEditorOpen] = useState(false);
  const [setup, setSetup] = useState({ status: 'checking' });

  const ready = setup.status === 'ready';
  const installing = setup.status === 'installing';
  const outputVideos = Array.isArray(data?.output?.videos) ? data.output.videos : [];
  const outputImages = Array.isArray(data?.output?.images) ? data.output.images : [];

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
      console.error('SpriteStack upload failed:', err);
      onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
    }
  }, [onUpdate]);

  const handleSave = useCallback((payload) => {
    onUpdate?.({
      status: 'done',
      output: { videos: payload?.videos || [], images: payload?.images || [] },
      error: undefined,
    });
    setEditorOpen(false);
  }, [onUpdate]);

  const fileUploadValue = uploadedImages.map((url, i) => ({
    id: `up-${i}-${url.slice(-12)}`,
    file: { name: `sst-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
    preview: url,
  }));

  return (
    <NodeShell
      id={id}
      nodeType={NODE_TYPES.spriteStack}
      data={data}
      selected={selected}
      targetHandle
      sourceHandle
      toolbarActions={[
        { label: '精灵堆叠', icon: <Layers className="h-3.5 w-3.5" />, title: '打开精灵堆叠工作台', onClick: () => setEditorOpen(true), disabled: uploading || installing },
      ]}
    >
      <div className="nodrag nopan nowheel space-y-3 text-xs">
        <LocalProgramSetup
          statusService="sprite_stack_status" installService="sprite_stack_install"
          title="精灵堆叠渲染器" readyLabel="本地切片+渲染已就绪"
          installLabel="安装 Python 环境与依赖" directoryPlaceholder="例如 D:/SpriteStack"
          description="选择服务器本机的安装目录。首次将部署独立 Python 环境（NumPy / Pillow / ffmpeg 编码器，约 100MB），用于四视图切片与透明旋转视频渲染；所有精灵堆叠节点共用此安装。"
          disabled={uploading} onStatusChange={setSetup}
        />

        <UploadSection>
          <FileUpload
            value={fileUploadValue}
            onChange={handleFilesChange}
            accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'] }}
            maxFiles={1}
            sortable
            placeholder="可选：上传四视图 PNG（俯/侧/正/背）"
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
            ? `输入四视图：${allInputs.length} 张（第一张载入工作台）`
            : '无输入图（工作台内也可直接载入 / 粘贴）'}
        </div>

        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          disabled={uploading || installing}
          className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {installing ? '安装中…' : ready ? '📦 打开精灵堆叠工作台' : '📦 打开工作台（需先完成安装）'}
        </button>

        {outputVideos.length > 0 && (
          <div className="space-y-1">
            <div
              className="overflow-hidden rounded-md border border-border"
              style={{ backgroundImage: 'repeating-conic-gradient(#3a3a41 0% 25%, #26262b 0% 50%)', backgroundSize: '14px 14px' }}
            >
              <video
                src={outputVideos[0]}
                className="block h-auto w-full"
                style={{ imageRendering: 'pixelated' }}
                loop
                muted
                autoPlay
                playsInline
              />
            </div>
            {data?.onExportVideos && (
              <button
                type="button"
                className="w-full rounded-md border border-border px-3 py-1.5 text-xs hover:bg-muted"
                onClick={() => data.onExportVideos(outputVideos)}
              >
                导出视频到画布
              </button>
            )}
          </div>
        )}

        {outputImages.length > 0 && (
          <div className="flex gap-1 overflow-x-auto pb-1">
            {outputImages.map((url) => (
              <img
                key={url}
                src={url}
                alt="切片产物"
                title="切片条 / 检查图（可拖拽到画布）"
                className="h-12 w-12 shrink-0 rounded border border-border bg-white object-contain"
                style={{ imageRendering: 'pixelated' }}
              />
            ))}
          </div>
        )}

        {data?.error && (
          <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
        )}
      </div>

      <SpriteStackDialog
        open={editorOpen}
        inputImages={allInputs}
        onSave={handleSave}
        onClose={() => setEditorOpen(false)}
      />
    </NodeShell>
  );
}
