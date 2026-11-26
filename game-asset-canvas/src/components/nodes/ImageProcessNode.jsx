import UploadSection from './UploadSection';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, FileUpload, ImageOff,
  Loader, Pencil, SlidersHorizontal, Tabs, TabsContent, TabsList, TabsTrigger,
} from '@flow-spaces/ui';
import ImageComparePreview from './ImageComparePreview';
import NodeShell from './NodeShell';
import UpstreamImageList, { orderUpstream } from './UpstreamImageList';
import ParamField from './ParamField';
import GridStitchDialog from '../GridStitchDialog';
import {
  IMAGE_PROCESSORS,
  NODE_TYPES,
  NODE_TYPE_TO_PROCESSOR,
} from '../../utils/constants';
import { dedupeUrls } from '../../utils/workflow';
import {
  gridStitchProcessorParams, normalizeGridStitchData, orderGridStitchInputs,
} from '../../utils/grid-stitch';

/**
 * 图像处理节点：固定处理器 + 调参 + 执行 → 产出图（本地算法/云端工作流）。
 * 参数表单不在节点本体展示：节点底部「打开编辑器」按钮弹出对话框，左侧原图/结果对比、右侧调参。
 *
 * 拆分后每种处理器对应一个独立节点类型（ipPixelDownscale / ipCompress …），processorId 由
 * nodeType 经 NODE_TYPE_TO_PROCESSOR 反查固定，UI 不再有下拉切换。
 * 旧 imageProcess 单节点（兼容已有 canvas.json）仍从 data.params.processor 读取。
 *
 * 输入来源（两种合并，去重）：
 * 1. FileUpload 组件用户自行上传的图（data.uploadedImages: string[]，持久化）
 * 2. 上游连线推入的图（data.images: string[]，由 computeInputImages 派生）
 *
 * data.params: { processor: string, processorParams: {...} }
 * data.uploadedImages: string[] 用户上传的图 http URL
 * data.output: { images: string[] } 处理后的产出
 *
 * 执行流程：data.onProcessLocal(id, processor, processorParams, inputImages) → Canvas.handleProcessLocal：
 *   输入 URL → io.urlToImageData → PROCESSORS[processor].run → imageDataToUrl → 回填 data.output.images
 *
 * CDN 加载：底层算法库（image-q/gifenc/gifuct）首次执行时从 CDN 动态加载，结果缓存。
 * 断网或 CDN 不可达时执行报错，不影响其他节点。
 */
export default function ImageProcessNode({ id, type, data, selected }) {
  const [gridDialogOpen, setGridDialogOpen] = useState(false);
  // 参数编辑器对话框（左侧对比预览 + 右侧参数表单）；节点本体不再内嵌设置表单
  const [editorOpen, setEditorOpen] = useState(false);
  const params = data?.params || {};
  // 拆分后节点：nodeType 反查固定 processorId；旧 imageProcess 单节点：从 data.params.processor 读
  const processorId = NODE_TYPE_TO_PROCESSOR[type] || params.processor || 'pixel-downscale';
  const processorParams = params.processorParams || {};
  const uploadedImages = Array.isArray(data?.uploadedImages) ? data.uploadedImages : [];
  const rawUpstream = Array.isArray(data?.images) ? data.images : [];
  // 上游连线图的排序顺序（url 子集，持久化）。data.images 由 computeInputImages 派生会覆盖，
  // 所以顺序单独存在 upstreamOrder，order 里有的按 order 排，没有的（新连入）追加到末尾。
  const upstreamOrder = Array.isArray(data?.upstreamOrder) ? data.upstreamOrder : [];
  const upstreamImages = orderUpstream(rawUpstream, upstreamOrder);
  // 合并输入：上传图在前 + 上游连线图（已排序）在后，去重保序
  const mergedInputImages = dedupeUrls([...uploadedImages, ...upstreamImages]);
  const isGridStitch = processorId === 'sprite-merge';
  const gridStitchData = normalizeGridStitchData(data?.gridStitchData, mergedInputImages, processorParams);
  const inputImages = isGridStitch
    ? orderGridStitchInputs(mergedInputImages, gridStitchData.order)
    : mergedInputImages;
  const status = data?.status || 'idle';
  const error = data?.error;
  const running = status === 'running';
  const cancelled = status === 'cancelled';
  const onUpdate = data?.onUpdate;
  const onProcessLocal = data?.onProcessLocal;
  const onCancelProcess = data?.onCancelProcess;
  const uploading = data?.uploading;

  const processor = IMAGE_PROCESSORS.find((p) => p.id === processorId) || IMAGE_PROCESSORS[0];
  const multipleIn = processor?.multipleIn;
  // multipleIn 处理器的最少输入数：合成类（sprite-merge/compose-overlay）需 ≥2，
  // enhance/compress 支持批量但单张也可。未显式声明时 multipleIn 默认 minInputs=2。
  const minInputs = multipleIn ? (processor?.minInputs ?? 2) : 1;

  const setParam = useCallback((key, value) => {
    onUpdate?.({ params: { ...params, processorParams: { ...processorParams, [key]: value } } });
  }, [onUpdate, params, processorParams]);

  // FileUpload onChange：用户增删文件 / 拖拽排序时触发。
  // value 是 FileUploadFile[]，对每个新文件（无 uploadedUrl 的 File）调 uploadFile 拿 http URL 持久化。
  // 已上传过的（带 uploadedUrl/httpPath 的合成对象）直接复用 URL，排序时不会重传。
  const handleFilesChange = useCallback(async (files) => {
    const AS = window.AgentSpaces;
    if (!AS?.uploadFile) {
      console.warn('AgentSpaces.uploadFile 不可用');
      return;
    }
    // 先扫一遍：区分已上传（直接收 URL）和新文件（需上传）。若全是已上传（如纯排序），跳过 uploading 标记，避免「上传中」闪烁。
    const urls = [];
    const pending = []; // 待上传的新 File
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
        console.error('ImageProcess upload failed:', err);
        onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
        return;
      }
    }
    onUpdate?.({ uploadedImages: urls, uploading: false });
  }, [onUpdate]);

  const handleRun = useCallback(() => {
    if (!inputImages.length) return;
    const executionParams = isGridStitch
      ? { ...processorParams, ...gridStitchProcessorParams(gridStitchData) }
      : processorParams;
    // 传 type（节点类型）供 Canvas 记录到生成历史的 nodeType（区分 11 个处理器节点）
    onProcessLocal?.(id, processorId, executionParams, inputImages, type);
  }, [onProcessLocal, id, processorId, processorParams, inputImages, type, isGridStitch, gridStitchData]);

  // autoRun 处理器（constants.js IMAGE_PROCESSORS 里 autoRun:true，如像素画降采样）：
  // 表单/输入变化自动执行，无需点击
  const isAutoRun = Boolean(processor?.autoRun);
  const autoRunReady = isAutoRun && !running && !uploading && inputImages.length >= 1
    && !(multipleIn && inputImages.length < minInputs);
  const autoRunRef = useRef(null);
  const autoRunKey = JSON.stringify(processorParams) + '|' + inputImages.join(',');
  useEffect(() => {
    if (!isAutoRun) return;
    // 跳过首帧（加载已有画布不重跑），参数或输入变化后防抖 300ms 自动执行
    if (autoRunRef.current === null) { autoRunRef.current = autoRunKey; return; }
    if (autoRunRef.current === autoRunKey) return;
    if (!autoRunReady) return; // running 中参数又变：不记 key，跑完后 effect 重触发会用新参数重跑
    const timer = setTimeout(() => {
      // 只有真正执行才记 key，避免重渲染清除定时器后误判为已处理而漏跑。
      autoRunRef.current = autoRunKey;
      handleRun();
    }, 300);
    return () => clearTimeout(timer);
  }, [autoRunKey, autoRunReady, handleRun, isAutoRun]);

  const handleGridDataChange = useCallback((next) => {
    onUpdate?.({
      gridStitchData: next,
      params: { ...params, processorParams: { ...processorParams, ...gridStitchProcessorParams(next) } },
    });
  }, [onUpdate, params, processorParams]);

  const handleGridConfirm = useCallback((next) => {
    const orderedImages = orderGridStitchInputs(mergedInputImages, next.order);
    const nextParams = { ...processorParams, ...gridStitchProcessorParams(next) };
    onUpdate?.({
      gridStitchData: next,
      params: { ...params, processorParams: nextParams },
    });
    onProcessLocal?.(id, processorId, nextParams, orderedImages, type);
  }, [id, mergedInputImages, onProcessLocal, onUpdate, params, processorId, processorParams, type]);

  // FileUpload value：把持久化的 uploadedImages URL 转回 FileUploadFile 格式（带预览）
  const fileUploadValue = uploadedImages.map((url, i) => ({
    id: `up-${i}-${url.slice(-12)}`,
    file: { name: `upload-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
    preview: url,
  }));

  // 输入来源描述
  const upCount = uploadedImages.length;
  const usCount = upstreamImages.length;
  // 对比视图：首张输入图 vs 首张产出图
  const outputImages = Array.isArray(data?.output?.images) ? data.output.images : [];
  const compareBefore = inputImages[0] || '';
  const compareAfter = outputImages[0] || '';

  // 上传输入块（无连线时的独立展示 / 有连线时「上传」页签内容复用）
  // multipleIn（合成类）开启拖拽排序：帧序/图层序对产出敏感
  const uploadBlock = (
    <>
      <UploadSection>
        <FileUpload
        value={fileUploadValue}
        onChange={handleFilesChange}
        accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'] }}
        maxFiles={multipleIn ? 0 : 1}
        sortable={multipleIn}
        placeholder={multipleIn ? '点击或拖入多张图（可拖拽排序）' : '点击或拖入图片'}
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
    <NodeShell id={id} nodeType={type || NODE_TYPES.imageProcess} data={data} selected={selected} targetHandle sourceHandle onRun={handleRun}>
      {processor?.desc && (
        <p className="text-[10px] leading-snug text-muted-foreground">{processor.desc}</p>
      )}

      {/* 参数表单已移至「打开编辑器」对话框（ProcessEditorDialog），节点本体只保留输入与执行 */}

      {/* 输入图：有连线输入时用 Tabs（上传/连线二选一）；无连线时无意义，直接单独显示上传。
          nodrag：防止点 tab 触发画布节点拖拽 */}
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
              sortable={multipleIn}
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
        {multipleIn && inputImages.length < minInputs && ` · 需 ≥${minInputs} 张`}
      </div>

      {/* 图片对比：像素画降采样自动执行后，原图 vs 结果滑块对比（同 ImageCompareNode 的本地组件） */}
      {isAutoRun && compareBefore && compareAfter && (
        <ImageComparePreview before={compareBefore} after={compareAfter} allowFullscreen />
      )}

      {/* 执行按钮 + 取消按钮（处理中时显示）。data-fixed-footer：整块固定在节点底部 footer，不进入滚动区 */}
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
        ) : !isAutoRun ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRun}
              disabled={uploading || !inputImages.length || (multipleIn && inputImages.length < minInputs)}
              className="flex-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              ⚡ 执行
            </button>
            {isGridStitch && (
              <button
                type="button"
                onClick={() => setGridDialogOpen(true)}
                disabled={uploading || inputImages.length < minInputs}
                title="打开网格拼接编辑器"
                aria-label="打开网格拼接编辑器"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-background text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : null}

        {/* 打开编辑器：左侧原图/结果对比，右侧参数表单（表单改动实时写回节点，autoRun 处理器自动重跑） */}
        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          title="打开编辑器：对比预览 + 调整参数"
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

      {isGridStitch && (
        <GridStitchDialog
          open={gridDialogOpen}
          inputImages={mergedInputImages}
          initialData={gridStitchData}
          processorParams={processorParams}
          onDataChange={handleGridDataChange}
          onConfirm={handleGridConfirm}
          onClose={() => setGridDialogOpen(false)}
        />
      )}

      <ProcessEditorDialog
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        processor={processor}
        processorParams={processorParams}
        onChange={setParam}
        before={compareBefore}
        after={compareAfter}
        onRun={handleRun}
        runDisabled={uploading || !inputImages.length || (multipleIn && inputImages.length < minInputs)}
        running={running}
        statusMsg={data?.statusMsg}
      />

    </NodeShell>
  );
}

/**
 * 参数编辑器对话框：左侧原图/结果滑块对比（ImageComparePreview），右侧参数表单（ParamField）。
 * - 表单改动经 onChange(key, value) 实时写回节点 data.params.processorParams；
 *   autoRun 处理器（如像素画降采样）会随之自动重跑并刷新左侧对比图，其余处理器点「应用」执行并写回节点输出。
 * - 对比图取首张输入 vs 首张产出；尚无产出时左侧显示占位提示。
 */
function ProcessEditorDialog({
  open, onClose, processor, processorParams, onChange, before, after, onRun, runDisabled, running, statusMsg,
}) {
  const params = processor?.params || [];
  const hasCompare = Boolean(before && after);
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose?.(); }}>
      <style>{`
        .game-asset-process-editor-dialog {
          width: 80vw !important;
          max-width: 80vw !important;
          height: 80vh !important;
          max-height: 80vh !important;
        }
      `}</style>
      <DialogContent className="game-asset-process-editor-dialog nodrag nopan nowheel flex flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <SlidersHorizontal className="h-4 w-4" />
            {processor?.label || '图像处理'} · 编辑器
          </DialogTitle>
          <DialogDescription className="text-xs">
            {processor?.desc || '调整参数并对比原图与结果'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1">
          {/* 左：原图 / 结果对比 */}
          <section className="flex min-w-0 flex-1 flex-col bg-muted/20 p-4">
            <div className="mb-2 flex h-5 items-center text-[11px] text-muted-foreground">
              原图 / 结果对比
              {running && <span className="ml-2 text-primary">{statusMsg || '处理中…'}</span>}
            </div>
            <div className="flex min-h-0 flex-1 items-stretch justify-stretch overflow-hidden rounded-md border border-border bg-background p-2">
              {hasCompare ? (
                <div className="h-full w-full">
                  <ImageComparePreview before={before} after={after} fill />
                </div>
              ) : (
                <Empty className="justify-center gap-3 py-6 md:py-6">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      {running
                        ? <Loader className="h-4.5 w-4.5 animate-spin" />
                        : <ImageOff className="h-4.5 w-4.5" />}
                    </EmptyMedia>
                    <EmptyTitle className="text-xs">
                      {running ? (statusMsg || '处理中…') : (before ? '暂无结果图' : '暂无输入图')}
                    </EmptyTitle>
                    <EmptyDescription className="text-[11px]">
                      {running ? '执行完成后在此展示对比' : before ? '调整参数后点击「执行」' : '请先上传或连线输入'}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
          </section>

          {/* 右：参数表单（动态渲染，支持 showWhen 条件显隐） */}
          <aside className="w-72 shrink-0 overflow-y-auto border-l border-border bg-background p-4">
            <h3 className="mb-3 text-xs font-semibold text-foreground">参数</h3>
            <div className="flex flex-col gap-3">
              {params.map((param) => (
                <ParamField
                  key={param.key}
                  param={param}
                  value={processorParams[param.key] ?? param.default}
                  allParams={processorParams}
                  onChange={(v) => onChange?.(param.key, v)}
                />
              ))}
              {!params.length && (
                <p className="text-xs text-muted-foreground">该处理器无可调参数</p>
              )}
            </div>
          </aside>
        </div>

        {/* variant="bare"：默认 footer 自带 -mx-6 -mb-6 负外边距（配合 DialogContent 的 p-6），
            本对话框 DialogContent 是 p-0，负边距会把按钮顶出底边并被 overflow-hidden 裁掉 */}
        <DialogFooter variant="bare" className="shrink-0 border-t border-border px-5 py-3 pb-6">
          {/* 应用：先关对话框（执行在后台继续），再触发执行把结果写入节点输出。
              参数已通过表单实时写回 data.params.processorParams；autoRun 处理器即便不点应用也已自动执行。 */}
          <Button
            size="sm"
            disabled={running || runDisabled}
            onClick={() => { onClose?.(); onRun?.(); }}
          >
            应用
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 切换处理器时重置参数为默认值 */
function defaultParamsFor(processorId) {
  const p = IMAGE_PROCESSORS.find((x) => x.id === processorId);
  if (!p) return {};
  const out = {};
  for (const param of p.params || []) out[param.key] = param.default;
  return out;
}
