import { useMemo } from 'react';
import { NODE_TYPES, IMAGE_TAGS, modelValuesToOptions } from '../utils/constants';
import { computeInputAudios, computeInputImages, computeInputTexts, computeInputVideos, computeInputSpineAssets } from '../utils/input-images';
import { computeTextVariableBindings, computeTextOutputSuggestions } from '../utils/text-variable-bindings.js';
import { dedupeTags } from '../utils/canvas-constants';
import { effectiveWorkflowId } from '../utils/workflow-inputs';

// 展示类节点的自定义拖拽 handle（节点内容区可点选/播放/编辑，不触发整节点拖拽）
const DRAG_HANDLE_BY_TYPE = {
  [NODE_TYPES.imageDisplay]: '.image-drag-handle',
  [NODE_TYPES.videoDisplay]: '.image-drag-handle',
  [NODE_TYPES.audioDisplay]: '.audio-drag-handle',
  [NODE_TYPES.text]: '.text-drag-handle',
};

/**
 * 给每个节点的 data 注入回调与派生数据（computeInputImages 派生输入图 + 注入执行/编辑回调）。
 * 从 Canvas.jsx 抽出（原 B13）。
 *
 * 注意：不要覆盖 node.selected —— 选中状态由 ReactFlow 通过 onNodesChange 的
 * selection 变更 + applyNodeChanges 自行管理；这里强行赋值会破坏点击选中/删除机制。
 * 对「图片接收节点」(editImage/imageDisplay)，有连入边时用 computeInputImages 派生输入图片覆盖 data.images，
 * 无连入边时保留节点自身手动值（粘贴/上传）。ImageDisplay 同时置 source='upstream' 让 UI 区分来源。
 *
 * @param {object} deps
 * @param {Array} deps.nodes
 * @param {Array} deps.edges
 * @param {string[]} deps.protectedImageUrls 当前分组素材实例的只读 URL（兼容旧快照）
 * @param {number} deps.selectionCount
 * @param {object} deps.outputPreviewState 节点预览高度临时状态
 * @param {Function} deps.onOutputPreviewHeight 上报节点预览高度
 * @param {Function} deps.onOutputPreviewModeChange 设置单节点输出预览模式
 * @param {object} deps.settings
 * @param {object} deps.callbacks  注入到节点 data 的回调集合：
 *   { makeOnUpdate, onGenerate, onGenerateMedia, onExportImages, onProcessImage, onProcessLocal,
 *     onCutout, onCutoutCreate, onCancelProcess, onPromptReverse, onEditImages, onCropImages, onAutoSize, onAutoSizeToContent,
 *     onRemoveVersionImages }
 * @returns {{ decoratedNodes: Array }}
 */
export default function useDecoratedNodes({
  nodes, edges, propertyApplyNodeIds, protectedImageUrls = [], selectionCount, outputPreviewState,
  onOutputPreviewHeight, onOutputPreviewModeChange, settings, callbacks, storyboardCharacters = [],
}) {
  const upstreamMap = useMemo(() => computeInputImages(nodes, edges), [nodes, edges]);
  const upstreamTextsMap = useMemo(() => computeInputTexts(nodes, edges), [nodes, edges]);
  const textVariableBindingsMap = useMemo(() => computeTextVariableBindings(nodes, edges), [nodes, edges]);
  const textOutputSuggestionsMap = useMemo(() => computeTextOutputSuggestions(nodes, edges), [nodes, edges]);
  const upstreamVideosMap = useMemo(() => computeInputVideos(nodes, edges), [nodes, edges]);
  const upstreamAudiosMap = useMemo(() => computeInputAudios(nodes, edges), [nodes, edges]);
  const upstreamSpineMap = useMemo(() => computeInputSpineAssets(nodes, edges), [nodes, edges]);

  const decoratedNodes = useMemo(() => {
    const groupAssetUrls = new Set([
      ...protectedImageUrls,
      ...nodes.flatMap((node) => (
        Array.isArray(node.data?.groupAssetInputUrls) ? node.data.groupAssetInputUrls : []
      )),
    ]);
    const {
      makeOnUpdate, onGenerate, onGenerateMedia, onExportImages,
      onProcessImage, onProcessLocal, onCutout, onDepthEngine, onCancelProcess,
      onPixelBuilding,
      onPromptReverse, onEditImages, onAutoSize, onAutoSizeToContent, onResetParams,
      onCropImages,
      onAddToAssets,
      onAddOutputImages, onRemoveOutputImage, onRemoveVersionImages, onClearOutputImages, onReorderOutputImages,
      onSwitchVersion,
      onDeleteUpstreamImage,
      onExportVideos,
      onExportAudios,
      onApplyToGroup,
      onImportStoryboard,
      onGenerateStoryboardMedia,
      onSaveStoryboardCharacter,
      onDeleteStoryboardCharacter,
      onSpawnCharacterDesign,
      onAddImagesToCharacterDesign,
      onDeleteEdge,
      onRunNode,
      onDeleteNode,
      getLastParams,
      saveLastParams,
    } = callbacks || {};
    return nodes.map((nd) => {
      const up = upstreamMap.get(nd.id);
      const upTexts = upstreamTextsMap.get(nd.id);
      const upVids = upstreamVideosMap.get(nd.id);
      const upAudios = upstreamAudiosMap.get(nd.id);
      const upSpine = upstreamSpineMap.get(nd.id);
      const data = { ...nd.data };
      const textVariableBindings = textVariableBindingsMap.get(nd.id);
      if (textVariableBindings) data.textVariableBindings = textVariableBindings;
      const textOutputSuggestions = textOutputSuggestionsMap.get(nd.id);
      if (textOutputSuggestions) data.textOutputSuggestions = textOutputSuggestions;
      if (up) {
        data.images = up.images;
        data.imageResources = up.resources;
        data.fileUploadInputs = up.fileUploads;
        data.protectedUpstreamImageUrls = up.images.filter((url) => groupAssetUrls.has(url));
        if (up.isDisplay) {
          data.resources = up.resources;
          data.source = 'upstream';
          data.tags = dedupeTags([...(nd.data?.tags || []), IMAGE_TAGS.upstream]);
        }
      }
      // 图片展示节点是透传节点：当前展示/输入图片同时作为输出，供输出预览、
      // 历史记录和下游节点统一读取 data.output.images。
      if (nd.type === NODE_TYPES.imageDisplay) {
        const passthroughImages = Array.isArray(data.images) ? data.images.filter(Boolean) : [];
        const passthroughResources = Array.isArray(data.imageResources)
          ? data.imageResources
          : (Array.isArray(data.resources) ? data.resources : []);
        data.output = {
          ...(data.output || {}),
          images: passthroughImages,
          resources: passthroughResources,
        };
      }
      if (upTexts) data.textInputValues = upTexts;
      // 视频派生注入（对称图片逻辑）：
      // - videoDisplay：有连入边时用上游视频覆盖 data.videos（纯展示节点）
      // - videoEditor：编辑器场景，上游视频与用户上传去重合并（不覆盖用户数据）
      if (upVids) {
        if (nd.type === NODE_TYPES.videoEditor) {
          const own = Array.isArray(nd.data?.videos) ? nd.data.videos : [];
          data.videos = Array.from(new Set([...own, ...upVids.videos]));
          data.source = own.length ? (nd.data?.source || 'upload') : 'upstream';
        } else {
          data.videos = upVids.videos;
          if (upVids.isDisplay) {
            data.source = 'upstream';
          }
        }
      }
      if (upAudios) {
        data.audios = upAudios.audios;
        if (upAudios.isDisplay) data.source = 'upstream';
      }
      // Spine 三件套派生注入：
      // - 节点自身已上传（data.spineAssets 完整）→ 保留自身，不覆盖
      // - 自身无资源但有上游 → 注入上游 spineAssets + source='upstream'
      if (upSpine) {
        const ownAssets = nd.data?.spineAssets;
        const ownComplete = ownAssets?.skel && ownAssets?.atlas && ownAssets?.png;
        if (ownComplete) {
          data.spineAssets = ownAssets;
        } else if (upSpine.spineAssets) {
          data.spineAssets = upSpine.spineAssets;
          data.source = 'upstream';
        }
      }
      const preview = outputPreviewState?.[nd.id];
      // spineDisplay 的产出是 spineAssets（三件套），非 images，需单独判断
      const hasSpineOutput = nd.type === NODE_TYPES.spineDisplay
        && !!(data?.spineAssets?.skel && data?.spineAssets?.atlas && data?.spineAssets?.png);
      const previewEnabled = data?.outputPreviewMode === true
        && (data?.output?.images?.length > 0 || hasSpineOutput || data?.status === 'running');
      const previewHeight = previewEnabled ? preview?.height : null;
      return {
        ...nd,
        ...(previewHeight ? {
          height: previewHeight,
          style: { ...nd.style, height: previewHeight },
        } : {}),
        // 展示类节点限定拖拽 handle：媒体区域/编辑区可点选播放编辑，不触发整节点拖拽
        dragHandle: DRAG_HANDLE_BY_TYPE[nd.type] || nd.dragHandle,
        data: {
          ...data,
          nodeJson: JSON.stringify(nd, null, 2),
          selectionCount,
          onOutputPreviewHeight: (height) => onOutputPreviewHeight?.(nd.id, height),
          onOutputPreviewModeChange: (enabled) => onOutputPreviewModeChange?.(nd.id, enabled),
          onUpdate: makeOnUpdate?.(nd.id),
          onGenerate,
          // 各 nodeType「上次提交参数」读取（如 uiPrototype 打开图片编辑表单时预填）
          getLastParams,
          // 表单记忆写入（NodeFormDialog 传 from 时按来源键保存，如 camp-builder 的三种生成表单）
          saveLastParams,
          onGenerateMedia,
          onExportImages: (imgs) => onExportImages?.(nd, imgs),
          onExportVideos: (vids) => onExportVideos?.(nd, vids),
          onExportAudios: (auds, opts) => onExportAudios?.(nd, auds, opts),
          onProcessImage,
          onProcessLocal,
          onPixelBuilding,
          onCutout,
          onDepthEngine,
          onCancelProcess,
          onPromptReverse,
          onEditImages: (imgs) => onEditImages?.(imgs),
          // 裁切图片（快速执行对话框，图片展示节点菜单用）
          onCropImages: (imgs, sourceNodeId) => onCropImages?.(imgs, sourceNodeId),
          onAutoSize,
          onAutoSizeToContent,
          // 图片拆分器 AI 识别配置（从 settings 注入，imageSplitter 与 campBuilder 的
          // 手动编辑共用——场景搭建器的「手动编辑」复用图片拆分器编辑器与配置）
          agentConfig: (nd.type === NODE_TYPES.imageSplitter || nd.type === NODE_TYPES.campBuilder) ? {
            id: settings.bboxAgentConfigId || '',
            userPrompt: settings.bboxAiUserPrompt || '',
            compressThresholdMB: Number(settings.bboxCompressThresholdMB) || 0,
            compressTargetMB: Number(settings.bboxCompressTargetMB) || 0,
          } : undefined,
          // 工作流抠图使用的 image_enchanter 工作流 ID（设置页可覆盖，与抠图节点同源）
          cutoutWorkflowId: (nd.type === NODE_TYPES.imageSplitter || nd.type === NODE_TYPES.campBuilder)
            ? (settings.imageEnchanterWorkflowId || '')
            : undefined,
          // 文生图/编辑图片模型列表（用户在设置页自定义；空则节点回退到内置 MODEL_OPTIONS）
          modelOptions: nd.type === NODE_TYPES.textToImage
            ? modelValuesToOptions(settings.textToImageModels)
            : nd.type === NODE_TYPES.editImage
              ? modelValuesToOptions(settings.editImageModels)
              : undefined,
          // 生成节点实际执行的工作流 ID（设置页可覆盖）：节点下拉选项的动态来源
          // （useWorkflowFieldOptions 据此读取工作流 start inputFields 渲染插件/模型/分辨率）
          workflowId: (nd.type === NODE_TYPES.textToImage
            || nd.type === NODE_TYPES.editImage
            || nd.type === NODE_TYPES.videoGenerator)
            ? effectiveWorkflowId(nd.type, settings)
            : undefined,
          // 提示词优化 AI 配置（从 settings 注入，仅 textToImage/editImage 节点用；systemPrompt 归 agent preset）
          promptOptimizeAgent: (nd.type === NODE_TYPES.textToImage || nd.type === NODE_TYPES.editImage) ? {
            id: settings.promptOptimizeAgentConfigId || '',
            userPrompt: settings.promptOptimizeUserPrompt || '',
          } : undefined,
          // 重置参数回调：仅对有 params 的节点注入（imageDisplay/note/imageSplitter 等无 params 不注入）
          onResetParams: (data?.params != null && typeof data.params === 'object')
            ? () => onResetParams?.(nd.id, nd.type)
            : undefined,
          // 添加到素材库：节点产出图右上角按钮用（节点 ImageResult 通过 data.onAddToAssets 取）
          onAddToAssets,
          // 产出区添加/删除单张/清空（绑定 nodeId，写 data.output.images；节点 ImageResult 透传）
          onAddImages: onAddOutputImages ? (urls) => onAddOutputImages(nd.id, urls) : undefined,
          onRemoveImage: onRemoveOutputImage ? (index) => onRemoveOutputImage(nd.id, index) : undefined,
          onRemoveVersionImages: onRemoveVersionImages
            ? (versionIndex, ids) => onRemoveVersionImages(nd.id, versionIndex, ids)
            : undefined,
          onClearImages: onClearOutputImages ? () => onClearOutputImages(nd.id) : undefined,
          onReorderImages: onReorderOutputImages ? (next, nextResources) => onReorderOutputImages(nd.id, next, nextResources) : undefined,
          // 版本切换（还原 params/output/status 到历史版本；节点 ImageResult 渲染版本标记）
          onSwitchVersion: onSwitchVersion ? (index) => onSwitchVersion(nd.id, index) : undefined,
          // 删除一张上游输入图（断开产出该图的连入边）
          onDeleteUpstreamImage: onDeleteUpstreamImage ? (url) => onDeleteUpstreamImage(nd.id, url) : undefined,
          onDeleteEdge,
          onRunNode: buildNodeExecutionSupport(nd.type) && onRunNode
            ? () => onRunNode(nd.id)
            : undefined,
          onDeleteNode: onDeleteNode ? () => onDeleteNode(nd.id) : undefined,
          onApplyToGroup: propertyApplyNodeIds?.has(nd.id) && onApplyToGroup
            ? () => onApplyToGroup(nd.id)
            : undefined,
          storyboardCharacters: nd.type === NODE_TYPES.storyboard ? storyboardCharacters : undefined,
          onImportStoryboard: nd.type === NODE_TYPES.storyboard ? onImportStoryboard : undefined,
          onGenerateStoryboardMedia: nd.type === NODE_TYPES.storyboard ? onGenerateStoryboardMedia : undefined,
          onSaveStoryboardCharacter: nd.type === NODE_TYPES.storyboard ? onSaveStoryboardCharacter : undefined,
          onDeleteStoryboardCharacter: nd.type === NODE_TYPES.storyboard ? onDeleteStoryboardCharacter : undefined,
          // 角色库「三视图/八向图」快捷生成：分镜节点（角色库弹窗）可触发落画布节点组
          onSpawnCharacterDesign: nd.type === NODE_TYPES.storyboard ? onSpawnCharacterDesign : undefined,
          // 产出图回填「其他设定图」：带 characterDesign 标记的 editImage 节点（含设定图快捷生成组）可用
          onAddImagesToCharacterDesign: (nd.type === NODE_TYPES.editImage && nd.data?.characterDesign && onAddImagesToCharacterDesign)
            ? onAddImagesToCharacterDesign
            : undefined,
          storyboardAgent: nd.type === NODE_TYPES.storyboard ? {
            id: settings.storyboardAgentConfigId || '',
            name: settings.storyboardAgentName || '',
          } : undefined,
          storyboardSettings: nd.type === NODE_TYPES.storyboard ? settings : undefined,
        },
      };
    });
  }, [
    nodes, upstreamMap, upstreamTextsMap, textVariableBindingsMap, textOutputSuggestionsMap, upstreamVideosMap, upstreamAudiosMap, propertyApplyNodeIds,
    protectedImageUrls, selectionCount, outputPreviewState,
    onOutputPreviewHeight, onOutputPreviewModeChange, settings, callbacks, storyboardCharacters,
  ]);

  return { decoratedNodes };
}

function buildNodeExecutionSupport(nodeType) {
  return nodeType === NODE_TYPES.textToImage
    || nodeType === NODE_TYPES.editImage
    || nodeType === NODE_TYPES.textToVoice
    || nodeType === NODE_TYPES.videoGenerator;
}
