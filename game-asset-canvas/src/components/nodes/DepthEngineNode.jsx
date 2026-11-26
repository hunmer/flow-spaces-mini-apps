import UploadSection from './UploadSection';
import { useCallback, useMemo, useState } from 'react';
import { FileUpload, SlidersHorizontal } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UpstreamImageList, { orderUpstream } from './UpstreamImageList';
import ParamField from './ParamField';
import DepthEngineDialog from '../DepthEngineDialog';
import {
  NODE_TYPES,
  DEPTH_TASK_BY_TYPE,
  DEPTH_ENGINE_PARAMS,
  defaultDepthEngineParams,
  migrateLegacyDepthParams,
} from '../../utils/constants';
import { dedupeUrls } from '../../utils/workflow';

/** 任务 → 节点文案（按钮/说明） */
const TASK_LABEL = { depth: '提取深度图', upscale: '图片放大', compress: '图片压缩' };
const TASK_DESC = {
  depth: 'Depth Anything V2 本地推理（浏览器离线）',
  upscale: 'swin2SR 本地放大（可选云端 image_enchanter 工作流）',
  compress: 'jsquash 本地压缩（JPEG / WebP / PNG）',
};

/**
 * Depth Anything Web 引擎节点：三个独立节点（ipEnhance 图片放大 / ipCompress 图片压缩 /
 * depthExtract 提取深度图）共用本组件，任务由节点类型固定（DEPTH_TASK_BY_TYPE），
 * 全部经 vendor/depth-anything-web iframe 在浏览器内离线推理。
 *
 * data.params: 平铺键（按 DEPTH_ENGINE_PARAMS[task] 定义，无 mode 字段）
 * data.uploadedImages: string[] 用户上传的 http URL
 * data.output: { images: string[] } 产出
 *
 * 执行流程：data.onDepthEngine(id, task, params, inputImages, nodeType)
 *   → Canvas.handleScopedDepthEngine → useNodeExecutions.handleDepthEngine：
 *   upscale+engine=cloud → handleProcessLocal('enhance')（复用 image_enchanter 工作流）；
 *   其余 → utils/depth-anything-bridge.js runDepthAnythingTask（iframe 推理）。
 *
 * 编辑器：节点底部「打开编辑器」按钮 → DepthEngineDialog（iframe 完整应用，
 *   注入输入图 + 手动调参处理 + 导出结果回写节点 output）。
 *
 * 旧节点数据兼容：旧 ipEnhance/ipCompress 的 params={processor, processorParams} 与
 * 旧 depthExtract 的 params={grayscale, predOnly} 在读取时一次性迁移成新平铺结构。
 */
export default function DepthEngineNode({ id, type, data, selected }) {
  const task = DEPTH_TASK_BY_TYPE[type] || 'depth';
  const params = data?.params || {};
  const uploadedImages = Array.isArray(data?.uploadedImages) ? data.uploadedImages : [];
  const rawUpstream = Array.isArray(data?.images) ? data.images : [];
  const upstreamOrder = Array.isArray(data?.upstreamOrder) ? data.upstreamOrder : [];
  const upstreamImages = orderUpstream(rawUpstream, upstreamOrder);
  const inputImages = dedupeUrls([...uploadedImages, ...upstreamImages]);
  const status = data?.status || 'idle';
  const error = data?.error;
  const running = status === 'running';
  const cancelled = status === 'cancelled';
  const onUpdate = data?.onUpdate;
  const onDepthEngine = data?.onDepthEngine;
  const onCancelProcess = data?.onCancelProcess;
  const uploading = data?.uploading;
  // 编辑器弹窗（节点底部「打开编辑器」入口，完整 iframe 应用）
  const [editorOpen, setEditorOpen] = useState(false);

  // 任务参数（读取时补全默认值 + 旧节点数据一次性迁移）
  const taskParams = useMemo(() => {
    const defs = defaultDepthEngineParams(task);
    const merged = { ...defs, ...params };
    if (task === 'depth' && (params.grayscale !== undefined || params.predOnly !== undefined)) {
      // 旧 depthExtract params { grayscale, predOnly, ... } → 新深度任务参数
      Object.assign(merged, migrateLegacyDepthParams(params));
    }
    if (task === 'upscale' && params.processorParams) {
      // 旧 ipEnhance processorParams { engine: 'cloud'|'lumimatte', scale }
      merged.engine = params.processorParams.engine === 'cloud' ? 'cloud' : 'local';
      if (params.processorParams.scale) merged.scale = String(params.processorParams.scale);
    }
    if (task === 'compress' && params.processorParams) {
      // 旧 ipCompress processorParams { format, quality(0-1), maxWidthOrHeight }
      const pp = params.processorParams;
      if (pp.format) merged.format = pp.format;
      if (typeof pp.quality === 'number') merged.quality = Math.round(pp.quality * 100);
      if (typeof pp.maxWidthOrHeight === 'number' && pp.maxWidthOrHeight > 0) {
        merged.maxDimension = pp.maxWidthOrHeight;
      }
    }
    return merged;
  }, [task, params]);

  const setParam = useCallback(
    (key, value) => {
      onUpdate?.({ params: { ...taskParams, [key]: value } });
    },
    [onUpdate, taskParams],
  );

  const handleFilesChange = useCallback(
    async (files) => {
      const AS = window.AgentSpaces;
      if (!AS?.uploadFile) {
        console.warn('AgentSpaces.uploadFile 不可用');
        return;
      }
      const imageUrls = [];
      const pending = [];
      for (const item of files || []) {
        const f = item?.file;
        if (!f) continue;
        const existing = f.uploadedUrl || f.uploadedHttpPath || f.url || f.httpPath;
        if (existing) {
          imageUrls.push(existing);
          continue;
        }
        if (f instanceof File) pending.push(f);
      }
      if (pending.length) {
        onUpdate?.({ uploading: true, uploadError: undefined });
        try {
          for (const f of pending) {
            const uploaded = await AS.uploadFile(f);
            const httpUrl = uploaded?.url || uploaded?.httpPath;
            if (httpUrl) imageUrls.push(httpUrl);
          }
        } catch (err) {
          console.error('DepthEngine upload failed:', err);
          onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
          return;
        }
      }
      onUpdate?.({ uploadedImages: imageUrls, uploading: false });
    },
    [onUpdate],
  );

  const handleRun = useCallback(() => {
    if (!inputImages.length) return;
    onDepthEngine?.(id, task, taskParams, inputImages, type);
  }, [onDepthEngine, id, task, taskParams, inputImages, type]);

  const fileUploadValue = uploadedImages.map((url, i) => ({
    id: `up-img-${i}-${url.slice(-12)}`,
    file: { name: `upload-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
    preview: url,
  }));

  // 放大·云端引擎时隐藏本地专属参数（模型/锐化）；param.showWhen 兼容旧机制
  const paramList = (DEPTH_ENGINE_PARAMS[task] || []).filter((p) => {
    if (task === 'upscale' && taskParams.engine === 'cloud') {
      return p.key === 'engine' || p.key === 'scale';
    }
    return true;
  });

  const taskLabel = TASK_LABEL[task] || task;
  const upCount = uploadedImages.length;
  const usCount = upstreamImages.length;

  return (
    <NodeShell id={id} nodeType={type || NODE_TYPES.depthExtract} data={data} selected={selected} targetHandle sourceHandle onRun={handleRun}>
      <p className="text-[10px] leading-snug text-muted-foreground">
        {TASK_DESC[task] || ''}——输入图片后自动离线处理
      </p>

      {/* 任务参数表（任务由节点类型固定，无模式切换） */}
      {paramList.map((param) => (
        <ParamField
          key={param.key}
          param={param}
          value={taskParams[param.key] ?? param.default}
          onChange={(v) => setParam(param.key, v)}
          allParams={taskParams}
        />
      ))}

      {/* 输入：FileUpload 图片上传 */}
      <UploadSection>
        <FileUpload
          value={fileUploadValue}
          onChange={handleFilesChange}
          accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] }}
          maxFiles={0}
          sortable
          placeholder="点击或拖入图片（可拖拽排序）"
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
          onDelete={data?.onDeleteUpstreamImage}
          nonDeletableUrls={data?.protectedUpstreamImageUrls}
        />
      )}

      <div className="text-[11px] text-muted-foreground">
        {inputImages.length
          ? `输入 ${inputImages.length} 张图${upCount || usCount ? `（上传 ${upCount} + 连线 ${usCount}）` : ''}`
          : '输入：无（上传或连线图片）'}
      </div>

      {/* data-fixed-footer：整块固定在节点底部 footer，不进入滚动区 */}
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
              取消
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleRun}
            disabled={uploading || !inputImages.length}
            className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            ⚡ {taskLabel}
            {task === 'upscale' && taskParams.engine === 'cloud' ? '（云端）' : ''}
          </button>
        )}

        {/* 打开编辑器：iframe 完整应用（手动调参处理 + 导出回节点） */}
        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          title={`打开编辑器：完整 ${taskLabel} 工作台`}
          aria-label="打开编辑器"
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          打开编辑器
        </button>

        {cancelled && (
          <p className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">已取消</p>
        )}
        {error && (
          <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{error}</p>
        )}
      </div>

      {/* 编辑器弹窗：完整引擎应用（手动处理 + 导出结果回写节点输出） */}
      <DepthEngineDialog
        open={editorOpen}
        task={task}
        inputImages={inputImages}
        onSave={(urls) => onUpdate?.({ status: 'done', statusMsg: '', output: { images: urls } })}
        onClose={() => setEditorOpen(false)}
      />

    </NodeShell>
  );
}
