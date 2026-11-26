/**
 * 基于 nodes/edges 拓扑计算每个「图片接收节点」的输入图片（纯函数）。
 *
 * 从 Canvas.jsx 抽出。参考 https://reactflow.dev/learn/advanced-use/computing-flows ：
 * 图是派生数据，nodes/edges 是真值。
 *
 * - 有连入边：input = 所有 source 节点产出图（output.images 优先，回退 data.images），覆盖手动值
 * - 无连入边：不注入，保留节点自身 data.images（手动粘贴/上传）
 *
 * 这样连线 / 断开 / 上游重新生成 / 上游后上传 都能自动反映，无需在 onConnect 里手工推。
 *
 * 🔴 多跳转发（fixed-point 迭代）：receiver 节点（如 imageDisplay）收到上游图后，
 * 这些派生图只活在 decoratedNodes.data 里，不会回写 node.data 真值。当该 receiver 再作为
 * source 连给更下游时，单遍计算会读 node.data 真值取到空 → 下游收不到图。
 * 故迭代到稳定：每轮把上一轮的派生结果并进 source 视图，直到不再变化（最多 nodes.length 轮）。
 *
 * @param {Array} nodes
 * @param {Array} edges
 * edge.data.inputTarget 可把图片路由到目标节点的其它 FileUpload；旧边默认进入 images。
 *
 * @returns {Map<string, {images: string[], resources: Array<{url:string,thumb?:string}>, fileUploads: Record<string, string[]>, isDisplay: boolean}>} nodeId -> 派生输入
 */
import { NODE_TYPES, isImageProcessNodeType, IMAGE_RECEIVER_NODE_TYPE_SET } from './constants.js';
import {
  CONNECTION_INPUT_TYPES, DEFAULT_FILE_UPLOAD_TARGET, resolveFileUploadTarget,
} from './connection-targets.js';
import { resolveStoryboardHandleAssets } from './storyboard-assets.js';
import { isEdgeEnabled } from './canvas-edges.js';

function selectedEdgeAsset(edge, inputType) {
  const asset = edge?.data?.sourceAsset;
  if (!asset) return null;
  return asset.type === inputType && typeof asset.url === 'string' && asset.url
    ? asset
    : false;
}

// 产出索引：node.data.versions 由 useCanvasState 在每次生成完成时自动存档（output 整快照），
// data.activeVersion 指向当前版本。outputAll 连线需要汇集「全部版本 + 当前产出」。
function outputMediaItems(output, inputType) {
  if (!output || typeof output !== 'object') return [];
  if (inputType === CONNECTION_INPUT_TYPES.image) {
    return Array.isArray(output.images) ? output.images : [];
  }
  if (inputType === CONNECTION_INPUT_TYPES.video) {
    return Array.isArray(output.videos) ? output.videos : (output.video ? [output.video] : []);
  }
  if (inputType === CONNECTION_INPUT_TYPES.audio) {
    return Array.isArray(output.audios) ? output.audios : (output.audio ? [output.audio] : []);
  }
  return [];
}

/**
 * 按 URL 出现顺序把 resources 配到 items 上（与 createOutputAssetItems 相同的队列语义：
 * 重复 URL 可能属于不同产出/分组，不能用 Map<url, resource> 覆盖，必须逐次消费）。
 */
function pairOutputAssets(items, resources) {
  const list = Array.isArray(resources) ? resources : [];
  const queues = new Map();
  const used = new Set();
  list.forEach((resource, index) => {
    if (!resource?.url) return;
    if (!queues.has(resource.url)) queues.set(resource.url, []);
    queues.get(resource.url).push({ resource, index });
  });
  const assets = [];
  items.forEach((url, index) => {
    if (typeof url !== 'string' || !url) return;
    let resource = null;
    if (list[index]?.url === url) {
      resource = list[index];
      used.add(index);
    } else {
      const match = (queues.get(url) || []).find((entry) => !used.has(entry.index));
      if (match) {
        resource = match.resource;
        used.add(match.index);
      }
    }
    const asset = { url, thumb: resource?.thumb || url };
    if (resource?.label) asset.label = resource.label;
    if (resource?.groupName) asset.groupName = resource.groupName;
    assets.push(asset);
  });
  return assets;
}

/**
 * 汇集节点的全部历史版本产出：versions[0..n-1] 按存档顺序展开，
 * activeVersion 槽位以 data.output 为准——这样对当前产出的编辑（增删/重排）立即生效。
 * 保留每次出现及其元数据：项目允许同一 URL 属于不同产出/分组，不能按 URL 去重。
 */
function allVersionAssets(node, inputType) {
  const data = node?.data || {};
  const versions = Array.isArray(data.versions) ? data.versions : [];
  const active = Number.isInteger(data.activeVersion) ? data.activeVersion : versions.length - 1;
  const current = data.output && typeof data.output === 'object' ? data.output : null;
  const slots = versions.map((version, index) => (
    index === active && current ? current : (version?.output || null)
  ));
  if (!versions.length || active < 0 || active >= versions.length) {
    if (current) slots.push(current);
  }
  const assets = [];
  for (const output of slots) {
    const items = outputMediaItems(output, inputType);
    if (!items.length) continue;
    assets.push(...pairOutputAssets(items, output.resources));
  }
  return assets;
}

/**
 * outputAll 连线：忽略单素材选择，取来源的全部索引资源。
 * - 分镜 scene handle：该 scene 下全部同类索引素材（如 `图片 1..N`）
 * - 普通节点：data.versions 的全部历史版本 + 当前产出（见 allVersionAssets）
 * 返回 null 仅表示「该边不适用 outputAll」（未开启 / inputType 不匹配 / 透传节点无产出索引），
 * 调用方回退既有行为；已适用但产出为空时返回空数组，绝不回退到 sourceAsset。
 */
function allEdgeAssets(edge, sourceNode, inputType) {
  if (edge?.data?.outputAll !== true) return null;
  const declared = edge?.data?.inputType;
  if (declared && declared !== inputType) return null;
  const sceneAssets = resolveStoryboardHandleAssets(sourceNode, edge.sourceHandle);
  if (sceneAssets) {
    // 分镜 scene 即使暂时没有同类素材也返回空数组：空产出不回退到已选的 sourceAsset。
    return sceneAssets.filter((asset) => asset?.type === inputType && asset?.url);
  }
  const data = sourceNode?.data || {};
  const hasVersions = Array.isArray(data.versions) && data.versions.length > 0;
  // 透传节点无任何产出索引（无 versions、无 output、无单选素材）时返回 null，交给派生回退。
  if (!hasVersions && data.output == null && !edge?.data?.sourceAsset) return null;
  // 有产出索引：即使产出为空也返回空数组，不回退到 sourceAsset。
  return allVersionAssets(sourceNode, inputType);
}

export function computeInputImages(nodes, edges) {
  // 接收图片的节点类型统一由 constants.js 的 IMAGE_RECEIVER_NODE_TYPES 注册表维护（单一来源，勿在此另建清单）。
  const isReceiverType = (type) => IMAGE_RECEIVER_NODE_TYPE_SET.has(type)
    || isImageProcessNodeType(type); // 拆分后的图像处理节点

  // 透传类节点：产出 = 输入（如 imageDisplay 仅展示转发，无独立执行动作）。
  // 生成类节点（editImage/imageProcess/cutout/编辑器/拆分类等）未执行时不应把上游输入误当产出转发。
  const PASSTHROUGH_TYPES = new Set([NODE_TYPES.imageDisplay]);

  // 取某节点「作为 source 时应给出的产出图」：output.images 优先；
  // 仅透传类节点在无 output 时回退到 data.images / 上游派生图，生成类节点无 output 则返回空。
  // derivedByNode 允许把上一轮 receiver 的派生图并入视图（解决多跳转发）。
  const sourceImages = (node, derivedByNode) => {
    const sd = node.data || {};
    if (PASSTHROUGH_TYPES.has(node.type) && derivedByNode.has(node.id)) return derivedByNode.get(node.id);
    if (sd.output?.images?.length) return sd.output.images;
    if (!PASSTHROUGH_TYPES.has(node.type)) return [];
    const derived = derivedByNode.get(node.id);
    // 有连入边时 derived 是当前上游真值（包括空数组），必须覆盖历史/手动残留。
    if (derived !== undefined) return derived;
    return sd.images || [];
  };
  const sourceResources = (node, images, derivedResourcesByNode) => {
    const sd = node.data || {};
    const stored = sd.output?.images?.length ? sd.output?.resources : sd.resources;
    const derivedResources = derivedResourcesByNode.get(node.id);
    const candidates = derivedResources !== undefined && PASSTHROUGH_TYPES.has(node.type)
      ? derivedResources
      : stored;
    const byUrl = new Map((Array.isArray(candidates) ? candidates : []).map((item) => [item?.url, item]));
    return images.map((url) => byUrl.get(url) || { url, thumb: url });
  };

  const incomingByTarget = new Map();
  for (const e of edges) {
    if (!incomingByTarget.has(e.target)) incomingByTarget.set(e.target, []);
    incomingByTarget.get(e.target).push(e);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const map = new Map(); // nodeId -> { images, isDisplay }
  const derived = new Map(); // 视图层累积的派生图（每轮并进 source 视图）
  const derivedResources = new Map();

  // fixed-point：每轮重算所有 receiver 的派生图，并把派生结果并进下一轮的 source 视图。
  // 收敛上限 = nodes.length（最坏线性链）；每轮检测是否还有变化以提前退出。
  for (let iter = 0; iter < nodes.length; iter++) {
    let changed = false;
    for (const node of nodes) {
      if (!isReceiverType(node.type)) continue;
      const incoming = incomingByTarget.get(node.id);
      if (!incoming || !incoming.length) continue;
      const upstreamByTarget = {};
      const resourcesByTarget = {};
      for (const e of incoming) {
        if (!isEdgeEnabled(e)) continue;
        const src = byId.get(e.source);
        if (!src) continue;
        // 显式视频/音频/文本边不参与图片派生（双产出节点如 videoEditor 连出的视频边不应混入其 output.images）
        if (e.data?.inputType && e.data?.inputType !== CONNECTION_INPUT_TYPES.image) continue;
        const targetId = resolveFileUploadTarget(node.type, e.data?.inputTarget);
        if (!upstreamByTarget[targetId]) upstreamByTarget[targetId] = [];
        if (!resourcesByTarget[targetId]) resourcesByTarget[targetId] = [];
        const selectedAsset = selectedEdgeAsset(e, CONNECTION_INPUT_TYPES.image);
        const outputAssets = allEdgeAssets(e, src, CONNECTION_INPUT_TYPES.image);
        const sourceUrls = outputAssets
          ? outputAssets.map((asset) => asset.url)
          : (selectedAsset === null
            ? sourceImages(src, derived)
            : (selectedAsset ? [selectedAsset.url] : []));
        upstreamByTarget[targetId].push(...sourceUrls);
        resourcesByTarget[targetId].push(...(outputAssets
          ? outputAssets.map((asset) => ({
            url: asset.url,
            thumb: asset.thumb || asset.url,
            ...(asset.label ? { label: asset.label } : {}),
            ...(asset.groupName ? { groupName: asset.groupName } : {}),
          }))
          : (selectedAsset
            ? [{
              url: selectedAsset.url,
              thumb: selectedAsset.thumb || selectedAsset.url,
              label: selectedAsset.label,
            }]
            : (selectedAsset === null ? sourceResources(src, sourceUrls, derivedResources) : []))));
      }
      const upstream = upstreamByTarget[DEFAULT_FILE_UPLOAD_TARGET] || [];
      const resources = resourcesByTarget[DEFAULT_FILE_UPLOAD_TARGET] || [];
      const fileUploads = Object.fromEntries(
        Object.entries(upstreamByTarget).filter(([targetId]) => targetId !== DEFAULT_FILE_UPLOAD_TARGET),
      );
      const prev = derived.get(node.id);
      const prevResources = derivedResources.get(node.id);
      map.set(node.id, {
        images: upstream,
        resources,
        fileUploads,
        isDisplay: node.type === NODE_TYPES.imageDisplay,
      });
      const resourceSignature = (item) => [item?.url, item?.thumb, item?.groupName, item?.label].map((value) => value || '').join('\u0000');
      const resourcesSignature = resources.map(resourceSignature).join('|');
      const previousResourcesSignature = (prevResources || []).map(resourceSignature).join('|');
      if (!prev || prev.join('|') !== upstream.join('|') || resourcesSignature !== previousResourcesSignature) {
        derived.set(node.id, upstream);
        derivedResources.set(node.id, resources);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return map;
}

/**
 * 把富文本（tiptap/HTML）产物转成纯文本：剥离 HTML 标签、块级元素补换行、解码实体、合并空白。
 * 兼容普通文本（无标签时原样返回）。运行在浏览器侧，用 DOMParser 解析最稳。
 */
export function htmlToPlainText(html) {
  if (!html) return '';
  // 快速判断：完全不含 < > 视为纯文本，直接返回（避免 DOMParser 开销）
  if (!/[<>]/.test(html)) return html;
  if (typeof DOMParser === 'undefined') {
    // SSR / 测试环境兜底：粗暴去标签 + 实体
    return html.replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // 块级元素前补换行，保证段落/标题边界
  const BLOCK = 'P,DIV,H1,H2,H3,H4,H5,H6,LI,BR,BLOCKQUOTE,PRE,TR';
  doc.querySelectorAll(BLOCK.split(',').join(',')).forEach((el) => el.prepend('\n'));
  let text = doc.body.textContent || '';
  // 兼容历史数据中嵌套/转义的 HTML（例如 <p>&lt;p&gt;文本&lt;/p&gt;</p>）。
  for (let depth = 0; depth < 3 && /<[^>]+>/.test(text); depth += 1) {
    const nested = new DOMParser().parseFromString(text, 'text/html');
    const next = nested.body.textContent || '';
    if (next === text) break;
    text = next;
  }
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * 把文本产物按 edge.data.inputTarget 派生到目标节点参数。
 * 返回值与持久化 params 分离，避免引用关系被表单更新复制进节点数据。
 * 注意：上游文本节点（MarkdownEditor）产出的是 HTML，注入下游提示词前必须纯文本化（htmlToPlainText）。
 */
export function computeInputTexts(nodes, edges) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const valuesByTarget = new Map();
  const outputTokensByTarget = new Map();

  // 双美元引用只对存在文本连线的上游节点开放，避免把画布上无关节点暴露为变量。
  for (const edge of edges) {
    if (!isEdgeEnabled(edge) || edge.data?.inputType !== CONNECTION_INPUT_TYPES.text || !edge.target) continue;
    const source = byId.get(edge.source);
    const output = source?.data?.output;
    if (!output || typeof output !== 'object') continue;
    const label = source.data?.title || source.data?.label || source.type || source.id;
    if (!outputTokensByTarget.has(edge.target)) outputTokensByTarget.set(edge.target, new Map());
    const tokenMap = outputTokensByTarget.get(edge.target);
    for (const [key, raw] of Object.entries(output)) {
      if (raw === null || raw === undefined || typeof raw === 'object') continue;
      tokenMap.set(`${label}.${key}`, typeof raw === 'string' ? htmlToPlainText(raw) : String(raw));
    }
  }

  for (const node of nodes) {
    const manualFields = node?.data?.textVariableValues;
    if (!manualFields || typeof manualFields !== 'object') continue;
    for (const [field, manualValues] of Object.entries(manualFields)) {
      if (!manualValues || typeof manualValues !== 'object') continue;
      if (!valuesByTarget.has(node.id)) valuesByTarget.set(node.id, {});
      const targetValues = valuesByTarget.get(node.id);
      if (!targetValues[field]) targetValues[field] = { whole: [], variables: {}, manual: {} };
      targetValues[field].manual = { ...manualValues };
    }
  }

  for (const edge of edges) {
    if (!isEdgeEnabled(edge) || edge.data?.inputType !== CONNECTION_INPUT_TYPES.text || !edge.data?.inputTarget) continue;
    const sourceText = byId.get(edge.source)?.data?.output?.text;
    if (typeof sourceText !== 'string' || !sourceText.trim()) continue;
    if (!valuesByTarget.has(edge.target)) valuesByTarget.set(edge.target, {});
    const targetValues = valuesByTarget.get(edge.target);
    const targetNode = byId.get(edge.target);
    const field = edge.data.inputTarget || Object.entries(targetNode?.data?.params || {})
      .find(([, value]) => typeof value === 'string')?.[0] || 'prompt';
    if (!targetValues[field]) targetValues[field] = { whole: [], variables: {}, manual: {} };
    const plainText = htmlToPlainText(sourceText);
    const variable = edge.data?.inputVariable;
    if (typeof variable === 'string' && variable) {
      if (!targetValues[field].variables[variable]) targetValues[field].variables[variable] = [];
      targetValues[field].variables[variable].push(plainText);
    } else {
      targetValues[field].whole.push(plainText);
    }
  }

  return new Map(Array.from(valuesByTarget, ([nodeId, fields]) => [
    nodeId,
    Object.fromEntries(Object.entries(fields).map(([field, values]) => {
      const wholeValue = joinUniqueText(values.whole);
      const tokenMap = outputTokensByTarget.get(nodeId);
      const replaceOutputTokens = (text) => tokenMap
        ? text.replace(/\$\$([^$]+)\$\$/g, (token, key) => tokenMap.get(key) ?? token)
        : text;
      if (wholeValue) return [field, replaceOutputTokens(wholeValue)];

      const targetNode = byId.get(nodeId);
      let result = htmlToPlainText(targetNode?.data?.params?.[field] || '');
      const variableNames = new Set([
        ...Object.keys(values.manual || {}),
        ...Object.keys(values.variables || {}),
      ]);
      for (const variable of variableNames) {
        const connectedValue = joinUniqueText(values.variables?.[variable]);
        const replacement = connectedValue || values.manual?.[variable] || '';
        if (replacement) result = result.split(`{${variable}}`).join(replacement);
      }
      return [field, replaceOutputTokens(result)];
    })),
  ]));
}

function joinUniqueText(values = []) {
  return Array.from(new Set(values.filter(Boolean))).join('\n\n');
}

/**
 * 基于 nodes/edges 拓扑计算每个「视频接收节点」的输入视频（纯函数，对称 computeInputImages）。
 *
 * - 视频产出字段：output.videos 优先，降级 output.video（单值兼容 videoGenerator）
 * - 透传类节点（videoDisplay）无 output 时回退 data.videos / 上游派生视频
 * - receiver 含 videoDisplay（透传）+ videoGenerator（消费参考，非透传）+ frameEditor（视频输入，非透传）
 *
 * @param {Array} nodes
 * @param {Array} edges
 * @returns {Map<string, {videos: string[], isDisplay: boolean}>} nodeId -> 派生输入
 */
export function computeInputVideos(nodes, edges) {
  // frameEditor / videoGenerator 是生成类接收器（非透传）：上游视频仅作输入，不回传为自身产出
  // （深度图节点已改走本地引擎，只处理图片，不再是视频接收器）
  const VIDEO_RECEIVER_TYPES = new Set([NODE_TYPES.videoDisplay, NODE_TYPES.videoGenerator, NODE_TYPES.videoEditor, NODE_TYPES.frameEditor]);
  const VIDEO_PASSTHROUGH_TYPES = new Set([NODE_TYPES.videoDisplay, NODE_TYPES.videoEditor]);

  // 取某节点「作为 source 时应给出的产出视频」
  const sourceVideos = (node, derivedByNode) => {
    const sd = node.data || {};
    if (node.type === NODE_TYPES.videoDisplay && derivedByNode.has(node.id)) return derivedByNode.get(node.id);
    const outVideos = Array.isArray(sd.output?.videos) ? sd.output.videos
      : (sd.output?.video ? [sd.output.video] : []);
    if (outVideos.length) return outVideos;
    if (!VIDEO_PASSTHROUGH_TYPES.has(node.type)) return [];
    const derived = derivedByNode.get(node.id);
    const own = Array.isArray(sd.videos) ? sd.videos : [];
    if (derived === undefined) return own;
    // videoEditor 的节点语义是保留用户上传并合并上游；videoDisplay 则完全透传上游。
    return node.type === NODE_TYPES.videoEditor
      ? Array.from(new Set([...own, ...derived]))
      : derived;
  };

  const incomingByTarget = new Map();
  for (const e of edges) {
    if (!incomingByTarget.has(e.target)) incomingByTarget.set(e.target, []);
    incomingByTarget.get(e.target).push(e);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const map = new Map();
  const derived = new Map();

  for (let iter = 0; iter < nodes.length; iter++) {
    let changed = false;
    for (const node of nodes) {
      if (!VIDEO_RECEIVER_TYPES.has(node.type)) continue;
      const incoming = incomingByTarget.get(node.id);
      if (!incoming || !incoming.length) continue;
      const upstream = [];
      for (const e of incoming) {
        if (!isEdgeEnabled(e)) continue;
        const src = byId.get(e.source);
        if (!src) continue;
        // 对称图片派生：显式非视频边（图片/音频/文本）不参与视频派生；旧边无 inputType 保持原行为
        if (e.data?.inputType && e.data?.inputType !== CONNECTION_INPUT_TYPES.video) continue;
        const selectedAsset = selectedEdgeAsset(e, CONNECTION_INPUT_TYPES.video);
        const outputAssets = allEdgeAssets(e, src, CONNECTION_INPUT_TYPES.video);
        upstream.push(...(outputAssets
          ? outputAssets.map((asset) => asset.url)
          : (selectedAsset === null
            ? sourceVideos(src, derived)
            : (selectedAsset ? [selectedAsset.url] : []))));
      }
      const prev = derived.get(node.id);
      if (!prev || prev.join('|') !== upstream.join('|')) {
        derived.set(node.id, upstream);
        map.set(node.id, { videos: upstream, isDisplay: node.type === NODE_TYPES.videoDisplay });
        changed = true;
      }
    }
    if (!changed) break;
  }
  return map;
}

/** 音频展示节点的多跳转发，契约对称 videoDisplay。 */
export function computeInputAudios(nodes, edges) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const incomingByTarget = new Map();
  for (const edge of edges) {
    if (!incomingByTarget.has(edge.target)) incomingByTarget.set(edge.target, []);
    incomingByTarget.get(edge.target).push(edge);
  }
  const derived = new Map();
  const result = new Map();
  const sourceAudios = (node) => {
    const data = node?.data || {};
    if (node?.type === NODE_TYPES.audioDisplay && derived.has(node.id)) return derived.get(node.id);
    const output = Array.isArray(data.output?.audios) ? data.output.audios : (data.output?.audio ? [data.output.audio] : []);
    if (output.length) return output;
    if (node?.type !== NODE_TYPES.audioDisplay) return [];
    return derived.has(node.id) ? derived.get(node.id) : (data.audios || []);
  };
  for (let iteration = 0; iteration < nodes.length; iteration += 1) {
    let changed = false;
    for (const node of nodes) {
      if (node.type !== NODE_TYPES.audioDisplay) continue;
      const incoming = incomingByTarget.get(node.id);
      if (!incoming?.length) continue;
      const audios = incoming.flatMap((edge) => {
        if (!isEdgeEnabled(edge)) return [];
        const selectedAsset = selectedEdgeAsset(edge, CONNECTION_INPUT_TYPES.audio);
        const outputAssets = allEdgeAssets(edge, byId.get(edge.source), CONNECTION_INPUT_TYPES.audio);
        if (outputAssets) return outputAssets.map((asset) => asset.url);
        return selectedAsset === null
          ? sourceAudios(byId.get(edge.source))
          : (selectedAsset ? [selectedAsset.url] : []);
      }).filter(Boolean);
      const previous = derived.get(node.id);
      if (!previous || previous.join('|') !== audios.join('|')) {
        derived.set(node.id, audios);
        result.set(node.id, { audios, isDisplay: true });
        changed = true;
      }
    }
    if (!changed) break;
  }
  return result;
}

/**
 * 计算 Spine 三件套的派生转发（与 computeInputImages/computeInputVideos 对称的第三套）。
 *
 * spineAssets 是一个对象 { skel, atlas, png, name }，非数组。
 * - 源产出：spineDisplay/spineEditor 的 data.spineAssets（三件套 URL）
 * - 接收器：spineDisplay（透传，可串联预览）/ spineEditor（自动填充三件套）
 *
 * @param {Array} nodes
 * @param {Array} edges
 * @returns {Map<string, {spineAssets: object|null, isDisplay: boolean}>} nodeId -> 派生输入
 */
export function computeInputSpineAssets(nodes, edges) {
  const SPINE_RECEIVER_TYPES = new Set([NODE_TYPES.spineDisplay, NODE_TYPES.spineEditor]);
  const SPINE_PASSTHROUGH_TYPES = new Set([NODE_TYPES.spineDisplay]);

  // 取某节点「作为 source 时应给出的 spineAssets」
  const sourceSpineAssets = (node, derivedByNode) => {
    const sd = node.data || {};
    if (sd.spineAssets?.skel && sd.spineAssets?.atlas && sd.spineAssets?.png) return sd.spineAssets;
    if (!SPINE_PASSTHROUGH_TYPES.has(node.type)) return null;
    return derivedByNode.get(node.id) || null;
  };

  const incomingByTarget = new Map();
  for (const e of edges) {
    if (!incomingByTarget.has(e.target)) incomingByTarget.set(e.target, []);
    incomingByTarget.get(e.target).push(e);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const map = new Map();
  const derived = new Map();

  const assetsKey = (a) => (a ? `${a.skel}|${a.atlas}|${a.png}` : '');

  for (let iter = 0; iter < nodes.length; iter++) {
    let changed = false;
    for (const node of nodes) {
      if (!SPINE_RECEIVER_TYPES.has(node.type)) continue;
      const incoming = incomingByTarget.get(node.id);
      if (!incoming || !incoming.length) continue;
      // 三件套是整体，取首个有效上游（不像 images/videos 做数组聚合）
      let upstreamAssets = null;
      for (const e of incoming) {
        if (!isEdgeEnabled(e)) continue;
        const src = byId.get(e.source);
        if (!src) continue;
        const a = sourceSpineAssets(src, derived);
        if (a) { upstreamAssets = a; break; }
      }
      const prev = derived.get(node.id);
      if (!map.has(node.id) || assetsKey(prev) !== assetsKey(upstreamAssets)) {
        derived.set(node.id, upstreamAssets);
        map.set(node.id, { spineAssets: upstreamAssets, isDisplay: node.type === NODE_TYPES.spineDisplay });
        changed = true;
      }
    }
    if (!changed) break;
  }
  return map;
}
