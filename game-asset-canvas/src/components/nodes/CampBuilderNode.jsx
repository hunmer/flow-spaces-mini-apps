import { useCallback, useEffect, useRef, useState } from 'react';
import { FileUpload, Tent, Wand2 } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import UpstreamImageList, { orderUpstream } from './UpstreamImageList';
import CampBuilderDialog from '../CampBuilderDialog';
import { NODE_TYPES, WORKFLOWS } from '../../utils/constants';
import { dedupeUrls } from '../../utils/workflow';
import UploadSection from './UploadSection';

/**
 * 场景搭建器节点：iframe 加载 vendor/camp-builder 构建产物（Vite+React dist），
 * 在浏览器内做「生成场景 → 拆分建筑素材 → 自由摆放」（精灵 Y 排序 / 遮挡区域 / 特效 / 多工作区）。
 *
 * 输入（可选，作为生图参考与场景源图注入搭建器）：
 * 1. FileUpload 用户上传的图（data.uploadedImages: string[]，持久化）
 * 2. 上游连线推入的图（data.images: string[]，由 computeInputImages 派生）
 *
 * 生图：搭建器「生成」面板三按钮 → 父端弹出节点表单（NodeFormDialog 直接执行模式：
 * scene=文生图，sprite/emptyMap=图生图，prompt/参考图预填）→ 提交经 onGenerate 走本节点
 * 的生成执行（状态/队列/历史/取消归画布统一链路），完成后 effect 把结果推回 iframe 应用。
 *
 * 导出：搭建器「导出场景」合成 PNG → uploadFile → 写 data.output.images，下游可用；
 *      布局自动保存到 data.campLayout（随节点持久化）。
 */
export default function CampBuilderNode({ id, data, selected }) {
  const uploadedImages = Array.isArray(data?.uploadedImages) ? data.uploadedImages : [];
  const rawUpstream = Array.isArray(data?.images) ? data.images : [];
  const upstreamOrder = Array.isArray(data?.upstreamOrder) ? data.upstreamOrder : [];
  const upstreamImages = orderUpstream(rawUpstream, upstreamOrder);
  const allInputs = dedupeUrls([...uploadedImages, ...upstreamImages]);
  const uploading = data?.uploading;
  const onUpdate = data?.onUpdate;
  const onGenerate = data?.onGenerate;
  // 表单记忆（useLastParams，注入在 node.data）：按 from 键（camp-builder:scene 等）读写上次表单参数
  const getLastParams = data?.getLastParams;
  const saveLastParams = data?.saveLastParams;
  // 图片拆分器（手动编辑）配置：AI 识别 + 抠图工作流（与 imageSplitter 节点同源）
  const agentConfig = data?.agentConfig;
  const cutoutWorkflowId = data?.cutoutWorkflowId;
  const [builderOpen, setBuilderOpen] = useState(false);

  const layout = data?.campLayout && typeof data.campLayout === 'object' ? data.campLayout : null;
  // campLayout 兼容两种格式：v2 工作区文档 {version:2,activeId,workspaces[]} / 旧版单布局 {map,objects,regions}
  const wsStats = (() => {
    if (!layout) return null;
    if (Array.isArray(layout?.workspaces)) {
      const act = layout.workspaces.find((w) => w.id === layout.activeId) || layout.workspaces[0] || {};
      return {
        name: act.name || '',
        placed: act.objects?.length || 0,
        regions: act.regions?.length || 0,
        wsCount: layout.workspaces.length,
      };
    }
    return { name: '', placed: layout.objects?.length || 0, regions: layout.regions?.length || 0, wsCount: 0 };
  })();

  const campGen = data?.campGen || null; // { kind, prompt, startedAt } 运行态
  const campGenResult = data?.campGenResult || null; // { kind, urls?, error?, prompt?, stamp } 完成暂存（待 iframe ack）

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
      console.error('CampBuilder upload failed:', err);
      onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
    }
  }, [onUpdate]);

  const handleSaveLayout = useCallback((nextLayout) => {
    onUpdate?.({ campLayout: nextLayout });
  }, [onUpdate]);

  const handleExport = useCallback((urls) => {
    onUpdate?.({ status: 'done', output: { images: urls }, error: undefined });
  }, [onUpdate]);

  // 表单提交（NodeFormDialog 直接执行模式）→ 走本节点的生成执行
  const handleGenerateImage = useCallback(({ kind, nodeType, input }) => {
    const workflowId = nodeType === NODE_TYPES.textToImage
      ? WORKFLOWS.text_to_image
      : WORKFLOWS.edit_image;
    onUpdate?.({
      campGen: { kind, prompt: input?.prompt || '', startedAt: Date.now() },
      campGenResult: null,
      error: undefined,
    });
    onGenerate?.(id, nodeType, { workflowId, input: input || {} });
  }, [id, onGenerate, onUpdate]);

  // 生成完成/失败/取消 → 暂存结果（campGenResult），由 Dialog 推给 iframe（关闭期间暂存，下次 init 下发）
  const handledRef = useRef(null);
  useEffect(() => {
    if (!campGen) return;
    if (handledRef.current === campGen.startedAt) return;
    const status = data?.status;
    if (status === 'done' || status === 'error' || status === 'cancelled') {
      handledRef.current = campGen.startedAt;
      const urls = Array.isArray(data?.output?.images) ? data.output.images : [];
      const result = status === 'done' && urls.length
        ? { kind: campGen.kind, urls, prompt: campGen.prompt, stamp: `g${campGen.startedAt}` }
        : { kind: campGen.kind, error: data?.error || (status === 'cancelled' ? '已取消' : '未返回图片'), prompt: campGen.prompt, stamp: `g${campGen.startedAt}` };
      onUpdate?.({ campGen: null, campGenResult: result });
    }
  }, [campGen, data?.status, data?.output?.images, data?.error, onUpdate]);

  // iframe 应用过结果（camp:ack-result）→ 清暂存
  const handleConsumeResult = useCallback((stamp) => {
    if (campGenResult?.stamp && campGenResult.stamp === stamp) {
      onUpdate?.({ campGenResult: null });
    }
  }, [campGenResult, onUpdate]);

  const fileUploadValue = uploadedImages.map((url, i) => ({
    id: `up-${i}-${url.slice(-12)}`,
    file: { name: `reference-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
    preview: url,
  }));

  return (
    <NodeShell
      id={id}
      nodeType={NODE_TYPES.campBuilder}
      data={data}
      selected={selected}
      targetHandle
      sourceHandle
      toolbarActions={[
        { label: '场景搭建器', icon: <Tent className="h-3.5 w-3.5" />, title: '打开场景搭建器', onClick: () => setBuilderOpen(true), disabled: uploading },
      ]}
    >
      <UploadSection>
        <FileUpload
          value={fileUploadValue}
          onChange={handleFilesChange}
          accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] }}
          maxFiles={0}
          sortable
          placeholder="可选：上传场景/参考图注入搭建器"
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
          itemLabel={(i) => `参考 ${i + 1}`}
          onDelete={data?.onDeleteUpstreamImage}
          nonDeletableUrls={data?.protectedUpstreamImageUrls}
        />
      )}

      <div className="text-[11px] text-muted-foreground">
        {wsStats?.placed > 0 || wsStats?.wsCount > 1
          ? `${wsStats.wsCount > 1 ? `${wsStats.wsCount} 个工作区 · ` : ''}${wsStats.name ? `「${wsStats.name}」` : '当前工作区'}：${wsStats.placed} 个摆放 · ${wsStats.regions} 个遮挡区域`
          : allInputs.length
            ? `参考图输入：${allInputs.length} 张（打开搭建器开始摆放）`
            : '打开搭建器：生成场景整图、抠取建筑素材并自由摆放'}
      </div>

      {campGen && (
        <div className="flex items-center gap-1.5 rounded-md bg-lime-500/10 px-2 py-1 text-[11px] text-lime-700">
          <Wand2 className="h-3 w-3 shrink-0 animate-pulse" />
          <span className="truncate">
            生成中（{KIND_LABEL[campGen.kind] || campGen.kind}）…{campGen.prompt ? `（${String(campGen.prompt).slice(0, 16)}）` : ''}
          </span>
        </div>
      )}

      <button
        type="button"
        onClick={() => setBuilderOpen(true)}
        disabled={uploading}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        🏗️ 打开场景搭建器
      </button>

      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <CampBuilderDialog
        open={builderOpen}
        layout={layout}
        upstreamUrls={allInputs}
        runningGen={campGen}
        pendingResult={campGenResult}
        onSaveLayout={handleSaveLayout}
        onExport={handleExport}
        onGenerateImage={handleGenerateImage}
        onConsumeResult={handleConsumeResult}
        getSavedParams={getLastParams}
        saveParams={saveLastParams}
        agentConfig={agentConfig}
        cutoutWorkflowId={cutoutWorkflowId}
        onClose={() => setBuilderOpen(false)}
      />
    </NodeShell>
  );
}

const KIND_LABEL = { scene: '首版图片', sprite: '拆分素材', emptyMap: '剔除元素' };
