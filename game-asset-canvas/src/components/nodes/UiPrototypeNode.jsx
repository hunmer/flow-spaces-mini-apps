import { useCallback, useEffect, useRef, useState } from 'react';
import { Palette, Wand2 } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UiPrototypeDialog from '../UiPrototypeDialog';
import { NODE_TYPES, WORKFLOWS } from '../../utils/constants';

/**
 * UI 原型绘制节点：iframe 加载本地拆分版 ProtoCraft（vendor/protocraft-ui），
 * 在浏览器内画 UI 原型线框图（多页面 / 组件库 / 形状工具 / 合并组）。
 *
 * 数据：
 *   - data.protoData：v2 多页面工程 JSON（编辑器每次改动防抖上报，自动持久化）
 *   - data.output.images：编辑器「导出到节点」回传的每页 PNG（http URL）
 *   - data.output.resources：缩略图/分组标签
 *   - data.uiImages：AI 生成的 UI 图列表 [{ id, url, label }]
 *   - data.uiGenPending：AI 生成任务进行中标记（{ prompt, startedAt }）
 *
 * 导出：编辑器工具栏「导出到节点」→ postMessage（protocraft:exports）→
 *      Dialog 把每页 dataUrl 经 uploadFile 转 http URL → 写 data.output.images，下游可用。
 *
 * AI UI 图：编辑器底部工具栏「AI 生成 → 图生 UI」→ 上传当前页原型图 → 弹出图片编辑表单
 *      （NodeFormDialog/editImage）→ 提交后经 onGenerate 走本节点的生成执行
 *      （生成在后台进行，对话框可随时关闭）→ 完成后 effect 把产出追加进
 *      data.uiImages，缩略图条展示，点击可切换画布查看大图。
 *      缩略图角标「刷新」= 用该图上次参数重开同一表单（可修改后确认再生成）。
 */
export default function UiPrototypeNode({ id, data, selected }) {
  const onUpdate = data?.onUpdate;
  // 注：onGenerate/getLastParams/onCancelProcess 由 useDecoratedNodes 注入到 data（同 EditImageNode）
  const onGenerate = data?.onGenerate;
  const getLastParams = data?.getLastParams;
  const onCancelProcess = data?.onCancelProcess;
  const [editorOpen, setEditorOpen] = useState(false);

  const protoData = data?.protoData || null;
  const pages = Array.isArray(protoData?.pages) ? protoData.pages : [];
  const outputImages = Array.isArray(data?.output?.images) ? data.output.images : [];
  const uiImages = Array.isArray(data?.uiImages) ? data.uiImages : [];
  const uiGenPending = data?.uiGenPending || null;
  const lastAppendRef = useRef(null); // 上次已追加的 pending startedAt，防重复

  // 编辑器工程变化（防抖上报）→ 持久化到节点数据
  const handleProjectChange = useCallback((project) => {
    onUpdate?.({ protoData: project });
  }, [onUpdate]);

  // 导出页面图片完成 → 写节点输出
  const handleSave = useCallback((urls, resources) => {
    onUpdate?.({ status: 'done', output: { images: urls, resources }, error: undefined });
  }, [onUpdate]);

  // 图片编辑表单提交 → 走本节点的生成执行（状态/队列/历史均归节点）
  const handleGenerateImage = useCallback((task) => {
    console.log('[ui-proto] 生成任务提交', { pageId: task?.pageId, images: task?.input?.images?.length, promptLen: String(task?.input?.prompt || '').length });
    lastAppendRef.current = null;
    // 记录源原型图（表单预填的第一张），供 AI 图「渲染前后对比」用
    const sourceUrl = Array.isArray(task?.input?.images) ? (task.input.images[0] || null) : null;
    onUpdate?.({
      uiGenPending: {
        prompt: task?.input?.prompt || '',
        startedAt: Date.now(),
        sourceUrl,
        // 完整表单输入图组（含用户上传的参考图）：失败重试 / 重开表单时原样恢复
        images: Array.isArray(task?.input?.images) ? task.input.images.filter(Boolean) : null,
        model: task?.input?.model || null,
        plugin: task?.input?.plugin || null,
        pageId: task?.pageId || null, // 子页面归属：结果挂到发起生成的页面
      },
      status: 'running',
      error: undefined,
    });
    onGenerate?.(id, NODE_TYPES.editImage, {
      workflowId: WORKFLOWS.edit_image,
      input: task?.input || {},
    });
  }, [id, onGenerate, onUpdate]);

  // 删除一张 AI UI 图（iframe 侧已乐观移除，这里正式更新数据）
  const handleDeleteUiImage = useCallback((delId) => {
    onUpdate?.({ uiImages: uiImages.filter((m) => m.id !== delId) });
  }, [onUpdate, uiImages]);

  // 取消生成：走画布统一取消链路（中断工作流/abort，节点状态置 cancelled，
  // 由下方 effect 清 uiGenPending，iframe 生成中占位随之消失）
  const handleCancelGenerate = useCallback(() => {
    onCancelProcess?.(id);
  }, [id, onCancelProcess]);

  // 生成完成/失败 → 追加 UI 图或清理进行中标记（对话框关闭时也能推进）
  useEffect(() => {
    if (!uiGenPending) return;
    if (uiGenPending.startedAt === lastAppendRef.current) return;
    if (data?.status === 'done') {
      const urls = Array.isArray(data?.output?.images) ? data.output.images : [];
      const stamp = Date.now();
      const additions = urls.map((url, i) => ({
        id: `uiimg-${stamp}-${i}`,
        url,
        label: String(uiGenPending.prompt || 'UI 图').slice(0, 24) || `UI 图 ${uiImages.length + i + 1}`,
        sourceUrl: uiGenPending.sourceUrl || null,
        // 保留完整 prompt/model，供缩略图角标「刷新」重开表单时预填
        prompt: uiGenPending.prompt || '',
        model: uiGenPending.model || null,
        plugin: uiGenPending.plugin || null,
        pageId: uiGenPending.pageId || null, // 作为该页面的子页面展示
        // 本次的完整表单输入图组：刷新直接重跑 / 重开表单时恢复用户上传的参考图
        formImages: Array.isArray(uiGenPending.images) && uiGenPending.images.length ? uiGenPending.images : null,
      }));
      lastAppendRef.current = uiGenPending.startedAt;
      if (additions.length) {
        console.log('[ui-proto] 生成完成，追加', additions.length, '张');
        onUpdate?.({ uiImages: [...uiImages, ...additions], uiGenPending: null });
      } else {
        // 完成但没返回图片：保留占位并标记失败，iframe 侧显示「点击重试」
        console.warn('[ui-proto] 生成完成但未返回图片，保留失败占位');
        onUpdate?.({ uiGenPending: { ...uiGenPending, error: '未返回图片' } });
      }
    } else if (data?.status === 'error') {
      console.warn('[ui-proto] 生成失败：', data?.error);
      lastAppendRef.current = uiGenPending.startedAt;
      onUpdate?.({ uiGenPending: { ...uiGenPending, error: data?.error || '生成失败' } });
    } else if (data?.status === 'cancelled') {
      console.log('[ui-proto] 生成已取消，清空占位');
      lastAppendRef.current = uiGenPending.startedAt;
      onUpdate?.({ uiGenPending: null });
    }
  }, [uiGenPending, data?.status, data?.output?.images, uiImages, onUpdate]);

  return (
    <NodeShell
      id={id}
      nodeType={NODE_TYPES.uiPrototype}
      data={data}
      selected={selected}
      sourceHandle
      toolbarActions={[
        { label: '原型绘制', icon: <Palette className="h-3.5 w-3.5" />, title: '打开 UI 原型绘制', onClick: () => setEditorOpen(true) },
      ]}
    >
      <div className="text-[11px] text-muted-foreground">
        {pages.length
          ? `工程草稿：${pages.length} 个页面`
          : '空白原型（打开编辑器开始绘制）'}
        {uiImages.length > 0 && ` · ${uiImages.length} 张 AI UI 图`}
      </div>

      {outputImages.length > 0 && (
        <div className="nodrag nopan nowheel grid grid-cols-3 gap-1">
          {outputImages.slice(0, 6).map((url, i) => (
            <img
              key={`${i}-${url.slice(-16)}`}
              src={url}
              alt={`页面 ${i + 1}`}
              className="h-10 w-full rounded border border-border object-cover"
              draggable={false}
            />
          ))}
        </div>
      )}
      {outputImages.length > 6 && (
        <div className="text-[10px] text-muted-foreground">已导出 {outputImages.length} 张页面图片</div>
      )}

      <button
        type="button"
        onClick={() => setEditorOpen(true)}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
      >
        🎨 打开 UI 原型绘制
      </button>

      {uiGenPending && !uiGenPending.error && (
        <div className="flex items-center gap-1.5 rounded-md bg-violet-500/10 px-2 py-1 text-[11px] text-violet-600">
          <Wand2 className="h-3 w-3 shrink-0 animate-pulse" />
          <span className="truncate">UI 图生成中…{uiGenPending.prompt ? `（${String(uiGenPending.prompt).slice(0, 16)}）` : ''}</span>
        </div>
      )}
      {uiGenPending?.error && (
        <div className="flex items-center gap-1.5 rounded-md bg-red-500/10 px-2 py-1 text-[11px] text-red-600">
          <span className="truncate">UI 图生成失败：{uiGenPending.error}（在原型编辑器内可重试）</span>
        </div>
      )}

      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <UiPrototypeDialog
        open={editorOpen}
        protoData={protoData}
        uiImages={uiImages}
        uiGenPending={uiGenPending}
        initialEditParams={getLastParams?.(NODE_TYPES.editImage) || null}
        onGenerateImage={handleGenerateImage}
        onCancelGenerate={handleCancelGenerate}
        onDeleteUiImage={handleDeleteUiImage}
        onDismissGenPending={() => onUpdate?.({ uiGenPending: null })}
        onProjectChange={handleProjectChange}
        onSave={handleSave}
        onClose={() => setEditorOpen(false)}
      />
    </NodeShell>
  );
}
