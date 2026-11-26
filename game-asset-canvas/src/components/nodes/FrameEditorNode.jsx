import { useCallback, useState } from 'react';
import { Film } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UpstreamImageList from './UpstreamImageList';
import FrameEditorDialog from '../FrameEditorDialog';
import { NODE_TYPES } from '../../utils/constants';

/**
 * 帧编辑器（FrameStudio）节点：iframe 加载本地 framepacker 构建产物
 * （vendor/framepacker/dist），在浏览器内完成「视频 → 提取帧 → 整理序列 → 导出」。
 *
 * 入口 + 产出节点：导出对话框点【导出到节点】后，产物上传并写入
 * data.output（图片 → output.images，视频 → output.videos，由 NodeShell
 * 自动渲染缩略图），归档等其它文件记入 data.exportFiles（名字/大小/下载
 * 链接）。output.images 可连线给下游图片节点消费。
 *
 * 输入（data.images 由 computeInputImages 派生，data.videos 由 computeInputVideos 派生）：
 * 上游图片/视频连线进本节点后，打开帧编辑器时会自动导入为编辑素材
 * （父→iframe `framestudio:import-from-node` 注入，见 FrameEditorDialog）。
 */
export default function FrameEditorNode({ id, data, selected }) {
  const [editorOpen, setEditorOpen] = useState(false);
  const onUpdate = data?.onUpdate;

  // 上游连线输入（图片 + 视频）：打开对话框时注入 iframe
  const upstreamImages = Array.isArray(data?.images) ? data.images : [];
  const upstreamVideos = Array.isArray(data?.videos) ? data.videos : [];
  const upstreamTotal = upstreamImages.length + upstreamVideos.length;

  // FrameEditorDialog 回传：替换 output（images/videos 供 NodeShell 渲染与下游连线）
  const handleExport = useCallback(
    ({ images = [], videos = [], files = [] }) => {
      onUpdate?.({
        status: 'done',
        output: { images, videos },
        exportFiles: files,
        error: undefined,
      });
    },
    [onUpdate]
  );

  const exportFiles = data?.exportFiles || [];
  const hasOutput = (data?.output?.images?.length || 0) + (data?.output?.videos?.length || 0) > 0;

  return (
    <NodeShell
      id={id}
      nodeType={NODE_TYPES.frameEditor}
      data={data}
      selected={selected}
      targetHandle
      sourceHandle
      toolbarActions={[
        { label: '帧编辑器', icon: <Film className="h-3.5 w-3.5" />, title: '打开帧编辑器', onClick: () => setEditorOpen(true) },
      ]}
    >
      <div className="text-[11px] text-muted-foreground">
        浏览器本地视频转序列帧（提取 / 去重 / 整理 / 导出）
      </div>

      {/* 上游连线输入列表：图片缩略图（视频计数合并提示），打开编辑器时自动导入 */}
      {upstreamTotal > 0 && (
        <div className="nodrag nopan">
          <UpstreamImageList
            nodeId={id}
            urls={upstreamImages}
            resources={data?.imageResources}
            itemLabel=""
            onDelete={data?.onDeleteUpstreamImage}
            nonDeletableUrls={data?.protectedUpstreamImageUrls}
          />
          {upstreamVideos.length > 0 && (
            <div className="mt-1 text-[10px] text-muted-foreground">
              另有 {upstreamVideos.length} 个上游视频输入
            </div>
          )}
          <div className="mt-1 text-[10px] text-muted-foreground">
        打开帧编辑器时自动导入 {upstreamTotal} 个上游输入
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setEditorOpen(true)}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
      >
        🎬 打开帧编辑器
      </button>

      {hasOutput && exportFiles.length > 0 && (
        <div className="rounded-md bg-muted/60 px-2 py-1.5 text-[11px] text-muted-foreground">
          <div className="mb-1 font-medium text-foreground">导出文件</div>
          <ul className="space-y-0.5">
            {exportFiles.map((f, i) => (
              <li key={`${f.url}-${i}`} className="flex items-center justify-between gap-2">
                <a
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-sky-600 underline-offset-2 hover:underline"
                  title={f.name}
                  nodrag="true"
                >
                  {f.name}
                </a>
                <span className="shrink-0">{(f.size / 1024).toFixed(0)} KB</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <FrameEditorDialog
        open={editorOpen}
        onExport={handleExport}
        onClose={() => setEditorOpen(false)}
        inputImages={upstreamImages}
        inputVideos={upstreamVideos}
      />
    </NodeShell>
  );
}
