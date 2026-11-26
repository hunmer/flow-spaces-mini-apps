// 角色设定图快捷生成预设：把「主视图 → 图片编辑」打包成画布节点组预设。
//
// 角色库（CharactersTab）的【四面图】【八向图】快捷按钮调用 buildCharacterDesignPreset
// 构造一个与「节点预设库」同构的 preset 对象，再经 Canvas.instantiatePresetAt 落到画布：
//   imageDisplay（主视图参考） ──> editImage（pickedPrompt=提示词库对应文本，characterDesign 标记）
// 外层包一个分组，分组名 = 「角色名 · 四面图/八向图」。
//
// editImage 节点 data 上的 characterDesign = { characterId, characterName, kind } 是持久化标记
//（不在 node-preset.js 的 TRANSIENT_DATA_KEYS 内，保存预设/复制均保留），产出图操作栏据此显示
//「添加到角色设定图」按钮，把生成结果回填到角色库的 designs（其他设定图）。

import { DEFAULT_SIZE } from './canvas-constants.js';
import { resolveReferenceImages } from './workflow.js';

// 快捷生成类型：kind 为展示名，promptId 对应提示词库（prompt-defaults.json / 用户覆盖）的条目 id。
// 复用用户创建的两条模板：四面图（正/左/背/右四视图）与八向环形转身图。
export const CHARACTER_DESIGN_KINDS = [
  { kind: '四面图', promptId: 'char-four-view' },
  { kind: '八向图', promptId: 'char-eight-dir-turnaround' },
];

// 各类型无模板 aspect 时的默认画幅（模板自带 aspect 时以模板优先）
export const CHARACTER_DESIGN_ASPECTS = { 四面图: '16:9', 八向图: '1:1' };

/**
 * 从提示词库（usePromptLibrary 的 mergedPrompts）按 id 解析设定图提示词模板条目。
 * 返回整条 item（而非仅文本），调用方可同时应用模板的 references 参考图与 aspect 画幅。
 * @param {Array} mergedPrompts 合并后的提示词列表
 * @param {string} kind 展示名（四面图/八向图）
 * @returns {object|null} 提示词条目；库未加载/条目不存在时返回 null（调用方负责提示，不再静默兜底）
 */
export function resolveCharacterDesignPrompt(mergedPrompts, kind) {
  const def = CHARACTER_DESIGN_KINDS.find((d) => d.kind === kind);
  if (!def) return null;
  return (mergedPrompts || []).find((p) => p && p.id === def.promptId) || null;
}

/**
 * 取角色的主视图 URL：优先 images 里 selected 星标图，回退第一张。
 * @param {object} character 角色对象（含 images: [{id,url,selected}]）
 * @returns {string|null}
 */
export function characterMainViewUrl(character) {
  const images = Array.isArray(character?.images) ? character.images : [];
  const picked = images.find((img) => img && img.selected && img.url) || images.find((img) => img && img.url);
  return picked?.url || null;
}

// editImage 参数的内置默认值（与 canvas-constants.js initialData(editImage) 的 params 保持一致）。
// 仅在无「上次提交参数」时兜底使用。
const DEFAULT_EDIT_IMAGE_PARAMS = {
  model: 'gpt-image-2',
  aspect: '1:1',
  size: '1k',
  count: 1,
  concurrency: 1,
};

// 「上次提交参数」里不沿用的字段：提示词库专属内容（文本/模板 id/参考图/画幅）跟随本次模板，
// 不应把上一次在别的节点选过的模板残留带进设定图节点。
const LAST_PARAM_EXCLUDE_KEYS = ['prompt', 'pickedPrompt', 'pickedPromptId', 'referenceImages', 'aspect'];

/**
 * 构造「主视图 → 图片编辑」节点组预设（与 serializePreset 产出的 preset 同构）。
 * 节点 id 用固定占位串，instantiatePreset 会统一重新生成真实 id。
 *
 * @param {object} opts
 *   - character: 角色对象（需有 images 且含主视图）
 *   - kind: '四面图' | '八向图'
 *   - promptText: 写入 editImage params.pickedPrompt 的提示词文本（promptItem 存在时优先取其 prompt）
 *   - promptItem: 提示词库模板条目（resolveCharacterDesignPrompt 的返回值），可为 null（兜底文本路径）。
 *     传入时按模板整条复用（与节点内「📋 提示词库」onPick 同构）：
 *     pickedPrompt=模板文本 + pickedPromptId=模板 id + referenceImages=模板参考图 + aspect=模板画幅。
 *   - baseParams: 上次提交参数（useLastParams.getLastParams('editImage')），可为 null。
 *     合并优先级：baseParams（如 model/插件走「上一次使用的」） > 内置默认；
 *     pickedPrompt / prompt / aspect / referenceImages / pickedPromptId 为模板专属，始终强制覆盖。
 * @returns {{id,name,createdAt,nodes,edges,groups}|null} 无主视图时返回 null
 */
export function buildCharacterDesignPreset({ character, kind, promptText, promptItem = null, baseParams }) {
  const mainUrl = characterMainViewUrl(character);
  if (!mainUrl) return null;

  // 模板整条复用：文本/画幅以 promptItem 优先；参考图经 resolveReferenceImages 解析为可用 URL
  const promptBody = (promptItem?.prompt || promptText || '').trim();
  // 模板参考图（@data/ 上传或 src 内置相对路径 → 可用 <img>/生成 URL）；空/解析失败得空数组则不写
  const templateRefs = resolveReferenceImages(promptItem?.references || []);

  const refSize = DEFAULT_SIZE.imageDisplay || { w: 260, h: 240 };
  const genSize = DEFAULT_SIZE.editImage || DEFAULT_SIZE.default;
  const refId = 'char-design-ref';
  const genNodeId = 'char-design-gen';
  const name = `${character?.name || '角色'}·${kind}`;

  // 上次提交参数：仅沿用生成参数（model/size/count/插件等），剥离提示词库专属字段
  const lastParams = baseParams && typeof baseParams === 'object'
    ? Object.fromEntries(Object.entries(baseParams).filter(([k]) => !LAST_PARAM_EXCLUDE_KEYS.includes(k)))
    : {};

  const nodes = [
    {
      id: refId,
      type: 'imageDisplay',
      position: { x: 0, y: 0 },
      width: refSize.w,
      height: refSize.h,
      data: { images: [mainUrl], source: '角色库' },
    },
    {
      id: genNodeId,
      type: 'editImage',
      position: { x: refSize.w + 80, y: 0 },
      width: genSize.w,
      height: genSize.h,
      data: {
        status: 'idle',
        output: { images: [] },
        uploadedImages: [],
        params: {
          ...DEFAULT_EDIT_IMAGE_PARAMS,
          ...lastParams,
          prompt: '',
          pickedPrompt: promptBody,
          // 记录复用来源模板 id（用户在提示词管理里改模板后，新生成的节点组即用新内容）
          ...(promptItem?.id ? { pickedPromptId: promptItem.id } : {}),
          // 模板参考图：与主视图（上游连线）、上传图一并进入生成输入
          ...(templateRefs.length ? { referenceImages: templateRefs } : {}),
          aspect: promptItem?.aspect || CHARACTER_DESIGN_ASPECTS[kind] || '1:1',
        },
        // 持久化标记：产出图操作栏据此显示「添加到角色设定图」
        characterDesign: {
          characterId: character?.id,
          characterName: character?.name || '',
          kind,
        },
      },
    },
  ];

  const edges = [{ source: refId, target: genNodeId }];

  const groups = [{ name, childNodeIds: [refId, genNodeId] }];

  return {
    id: `char-design-${Date.now().toString(36)}`,
    name,
    createdAt: Date.now(),
    nodes,
    edges,
    groups,
  };
}
