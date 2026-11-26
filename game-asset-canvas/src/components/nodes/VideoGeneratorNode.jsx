import UploadSection from './UploadSection';
import { useCallback, useMemo } from 'react';
import { FileUpload, SearchSelect } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import { useNodeDialog } from './NodeDialogContext';
import UpstreamImageList, { orderUpstream } from './UpstreamImageList';
import PromptLibraryField from './PromptLibraryField';
import CountAndConcurrency from './CountAndConcurrency';
import {
  DEFAULT_VIDEO_DURATION, DEFAULT_VIDEO_MODEL, NODE_TYPES, VIDEO_ASPECT_OPTIONS, VIDEO_DURATION_MAX, VIDEO_DURATION_MIN,
  VIDEO_MODE_OPTIONS, VIDEO_MODE_MODEL_WHITELIST, VIDEO_MODEL_OPTIONS, VIDEO_QUALITY_OPTIONS, VIDEO_SOUND_OPTIONS, WORKFLOWS,
  getVideoModelConstraint, isAliyunVideoModel,
} from '../../utils/constants';
import { dedupeUrls, normalizeImageUrls } from '../../utils/workflow';
import useWorkflowFieldOptions from '../../hooks/useWorkflowFieldOptions';
import { getExtraSelectFields, pickSelectValue, shortLabel } from '../../utils/workflow-inputs';
import { hasPrompt } from '../../utils/prompts';
import TextVariableEditor from './TextVariableEditor';

/**
 * 生成视频节点（video_generator 工作流）。
 *
 * 输入图片来源（两种合并，去重）：
 * 1. FileUpload 上传图（data.uploadedImages）
 * 2. 上游连线推入的图（data.images，由 computeInputImages 派生）
 *
 * data.params: { prompt, pickedPrompt, model, aspect, quality, duration }
 * data.output: { video: string|null }  产出视频 http URL
 */

// 参数 schema（agent 通过 get_node_params 读取）。
// VIDEO_MODEL_OPTIONS 是分组结构（[{group,options}]），拍平成单层 options 并带 group 前缀便于 agent 选择。
export const PARAMS_SCHEMA = [
  {
    key: 'prompt',
    label: '提示词',
    type: 'text',
    required: true,
    description: '视频内容描述。',
  },
  {
    key: 'model',
    label: '视频模型',
    type: 'select',
    options: VIDEO_MODEL_OPTIONS.flatMap((g) =>
      g.options.map((o) => ({ value: o.value, label: `${g.group} · ${o.label}` })),
    ),
    default: DEFAULT_VIDEO_MODEL,
    description: '即梦(jimeng)/MiniMax(海螺)纯文生视频可用；阿里云(万相)分支需参考图（无图会失败）。',
  },
  {
    key: 'aspect',
    label: '画面比例',
    type: 'select',
    options: VIDEO_ASPECT_OPTIONS.map((v) => ({ value: v, label: v })),
    default: VIDEO_ASPECT_OPTIONS[0],
  },
  {
    key: 'quality',
    label: '质量',
    type: 'select',
    options: VIDEO_QUALITY_OPTIONS.map((v) => ({ value: v, label: v })),
    default: VIDEO_QUALITY_OPTIONS[0],
    description: '分辨率，数字越大越清晰越贵。',
  },
  {
    key: 'duration',
    label: '时长(秒)',
    type: 'number',
    default: DEFAULT_VIDEO_DURATION,
    min: VIDEO_DURATION_MIN,
    max: VIDEO_DURATION_MAX,
    description: `视频时长 ${VIDEO_DURATION_MIN}-${VIDEO_DURATION_MAX} 秒（滑条选择）。`,
  },
];
export default function VideoGeneratorNode({ id, data, selected }) {
  const storedParams = data?.params || {};
  const params = { ...storedParams, ...(data?.textInputValues || {}) };
  const uploadedImages = Array.isArray(data?.uploadedImages) ? data.uploadedImages : [];
  const uploadedVideos = Array.isArray(data?.uploadedVideos) ? data.uploadedVideos : [];
  const rawUpstream = Array.isArray(data?.images) ? data.images : [];
  const upstreamOrder = Array.isArray(data?.upstreamOrder) ? data.upstreamOrder : [];
  const upstreamImages = orderUpstream(rawUpstream, upstreamOrder);
  const inputImages = dedupeUrls([...uploadedImages, ...upstreamImages]);

  const status = data?.status || 'idle';
  const error = data?.error;
  const running = status === 'running';
  const onUpdate = data?.onUpdate;
  const onGenerate = data?.onGenerateMedia;
  const onCancelProcess = data?.onCancelProcess;
  const uploading = data?.uploading;
  const { openPicker } = useNodeDialog();

  const set = useCallback((patch) => {
    onUpdate?.({ params: { ...storedParams, ...patch } });
  }, [onUpdate, storedParams]);

  // 下拉选项优先读工作流 start 节点 inputFields（工作流改参数后自动跟随），回退内置常量
  const wf = useWorkflowFieldOptions(data?.workflowId || WORKFLOWS.video_generator);
  const wfOptions = wf?.optionsMap || {};
  const pluginOptions = wfOptions.plugin || null;
  // 工作流新增的未知 select 字段自动渲染为下拉框
  const extraFields = useMemo(
    () => getExtraSelectFields(wf?.fields, ['prompt', 'pickedPrompt', 'model', 'aspect', 'quality', 'duration', 'mode', 'enableSound', 'plugin', 'count', 'concurrency', 'images']),
    [wf],
  );
  const aspectValue = pickSelectValue(params.aspect, wfOptions.aspect, VIDEO_ASPECT_OPTIONS[0]);
  // 生成模式：优先组件内置中文选项；'' = 自动（工作流侧按参考图数量自动选 modeType）
  const modeValue = VIDEO_MODE_OPTIONS.some((o) => o.value === params.mode) ? params.mode : '';
  const modelValue = pickSelectValue(params.model, wfOptions.model, DEFAULT_VIDEO_MODEL);
  // 按生成模式过滤可用模型（避免运行后才被服务端校验拒绝）；白名单为空数组 = 平台暂无开放模型
  const allModelOptions = (wfOptions.model && wfOptions.model.length)
    ? wfOptions.model
    : VIDEO_MODEL_OPTIONS.flatMap((g) => g.options);
  const modeWhitelist = modeValue ? VIDEO_MODE_MODEL_WHITELIST[modeValue] : undefined;
  const modelOptions = modeWhitelist ? allModelOptions.filter((o) => modeWhitelist.includes(o.value)) : allModelOptions;
  const effectiveModelValue = modelOptions.some((o) => o.value === modelValue)
    ? modelValue
    : (modelOptions[0]?.value ?? modelValue);
  // 模型搜索下拉选项：描述显示该模型的分辨率/时长能力（来自约束表）；优先模式过滤列表，回退工作流定义/内置分组
  const describeModel = (key) => {
    const c = getVideoModelConstraint(key);
    if (!c) return '';
    const res = c.resolutions.join('/');
    const dur = c.durationValues ? `${c.durationValues.join('/')} 秒` : `${c.duration[0]}-${c.duration[1]} 秒`;
    return `${res} · ${dur}`;
  };
  const searchModelOptions = useMemo(() => {
    if (modeWhitelist) {
      return modelOptions.map((o) => ({ value: o.value, label: o.label, description: describeModel(o.value) }));
    }
    if (wfOptions.model?.length) {
      return wfOptions.model.map((o) => ({ value: o.value, label: o.label, description: describeModel(o.value) }));
    }
    return VIDEO_MODEL_OPTIONS.flatMap((g) =>
      g.options.map((o) => ({ value: o.value, label: o.label, group: g.group, description: describeModel(o.value) })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeWhitelist, modelOptions, wfOptions.model]);
  // 按模型约束收敛质量（分辨率）/时长选项（与 libtv 插件服务端自检同一套规则）
  const modelConstraint = getVideoModelConstraint(effectiveModelValue);
  const qualityOptions = modelConstraint
    ? modelConstraint.resolutions.map((v) => ({ value: v, label: v }))
    : (wfOptions.quality || VIDEO_QUALITY_OPTIONS.map((v) => ({ value: v, label: v })));
  const qualityValue = pickSelectValue(params.quality, qualityOptions, VIDEO_QUALITY_OPTIONS[0]);
  const durMin = modelConstraint?.duration?.[0] ?? VIDEO_DURATION_MIN;
  const durMax = modelConstraint?.duration?.[1] ?? VIDEO_DURATION_MAX;
  const durationValues = modelConstraint?.durationValues || null;
  const durationValue = durationValues
    ? (durationValues.includes(Number(params.duration)) ? Number(params.duration) : durationValues[0])
    : Math.min(
      durMax,
      Math.max(
        durMin,
        Math.round(Number(params.duration)) || DEFAULT_VIDEO_DURATION,
      ),
    );
  const pluginValue = pluginOptions ? pickSelectValue(params.plugin, pluginOptions) : '';
  const extraInput = {};
  for (const f of extraFields) extraInput[f.key] = pickSelectValue(params[f.key], wfOptions[f.key]);

  const handleFilesChange = useCallback(async (files) => {
    const AS = window.AgentSpaces;
    if (!AS?.uploadFile) {
      console.warn('AgentSpaces.uploadFile 不可用');
      return;
    }
    const imageUrls = [];
    const videoUrls = [];
    const pending = [];
    const isVideo = (name, type) =>
      String(type || '').startsWith('video/') || /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(String(name || ''));
    for (const item of files || []) {
      const f = item?.file;
      if (!f) continue;
      const existing = f.uploadedUrl || f.uploadedHttpPath || f.url || f.httpPath;
      if (existing) { (isVideo(f.name, f.type) ? videoUrls : imageUrls).push(existing); continue; }
      if (f instanceof File) pending.push(f);
    }
    if (pending.length) {
      onUpdate?.({ uploading: true, uploadError: undefined });
      try {
        for (const f of pending) {
          const uploaded = await AS.uploadFile(f);
          const httpUrl = uploaded?.url || uploaded?.httpPath;
          if (httpUrl) (isVideo(f.name, f.type) ? videoUrls : imageUrls).push(httpUrl);
        }
      } catch (err) {
        console.error('Video upload failed:', err);
        onUpdate?.({ uploading: false, uploadError: err?.message || String(err) });
        return;
      }
    }
    // files 为组件当前完整列表：剩余项 URL + 本次新上传，整体覆盖（正确处理删除/重排）
    onUpdate?.({
      uploading: false,
      uploadedImages: imageUrls,
      uploadedVideos: videoUrls,
    });
  }, [onUpdate]);

  // 声音开关（off/on），仅 libtv 支持音频的模型生效
  const soundValue = params.enableSound === 'on' ? 'on' : 'off';

  const handleRun = useCallback(() => {
    const merged = [params.pickedPrompt, params.prompt].map((s) => (s || '').trim()).filter(Boolean).join('\n');
    // uploadFile 返回的可能是相对路径（如 /static/uploads/xxx.png），提交给工作流后端下载需完整 http URL；
    // normalizeImageUrls 补全 origin（同源相对路径前置 window.location.origin）。
    const images = normalizeImageUrls(inputImages);
    // 参考视频（视频编辑/续写/全能参考模式）；normalize 补全同源相对路径的 origin
    const videos = normalizeImageUrls(uploadedVideos);
    onGenerate?.(id, NODE_TYPES.videoGenerator, 'video', {
      workflowId: WORKFLOWS.video_generator,
      input: {
        prompt: merged,
        model: effectiveModelValue,
        aspect: aspectValue,
        quality: qualityValue,
        duration: String(durationValue),
        mode: modeValue,
        enableSound: soundValue,
        ...(pluginValue ? { plugin: pluginValue } : {}),
        ...extraInput,
        // 图片可作为参考输入传给工作流（string[]）；aliyun 分支会用 images[0]/images[1] 作首尾帧
        images,
        // 参考视频（libtv 视频编辑/续写/全能参考模式）
        videos,
        count: Math.max(1, Number(params.count) || 1),
        concurrency: Math.max(1, Number(params.concurrency) || 1),
      },
    });
  }, [onGenerate, id, params, inputImages, uploadedVideos, effectiveModelValue, aspectValue, qualityValue, durationValue, modeValue, soundValue, pluginValue, extraInput]);

  // aliyun 分支需 ≥1 张参考图（工作流 run_code 会取 images[0]/images[1]）
  const needsRefImage = isAliyunVideoModel(effectiveModelValue);
  const canRun = hasPrompt(params) && !uploading && !running
    && (!needsRefImage || inputImages.length > 0)
    // 模式白名单为空 = 平台暂无开放模型，禁止运行
    && !(modeWhitelist && modelOptions.length === 0);

  const fileUploadValue = [
    ...uploadedImages.map((url, i) => ({
      id: `up-${i}-${url.slice(-12)}`,
      file: { name: `upload-${i + 1}.png`, size: 0, type: 'image/png', url, httpPath: url },
      preview: url,
    })),
    ...uploadedVideos.map((url, i) => ({
      id: `vid-${i}-${url.slice(-12)}`,
      file: { name: `upload-video-${i + 1}.mp4`, size: 0, type: 'video/mp4', url, httpPath: url },
      preview: url,
    })),
  ];

  const upCount = uploadedImages.length;
  const usCount = upstreamImages.length;

  return (
    <NodeShell id={id} nodeType={NODE_TYPES.videoGenerator} data={data} selected={selected} targetHandle sourceHandle onRun={handleRun}>
      <PromptLibraryField
        label="提示词"
        scene="video"
        pickedItem={params.pickedPromptItem}
        pickedPrompt={params.pickedPrompt}
        values={params.pickedPromptValues}
        openPicker={openPicker}
        onPick={(item) => set({
          pickedPrompt: item.prompt,
          pickedPromptItem: item,
          pickedPromptValues: {},
        })}
        onApplyPrompt={(prompt, values) => set({ pickedPrompt: prompt, pickedPromptValues: values })}
        onClear={() => set({ pickedPrompt: undefined, pickedPromptItem: undefined, pickedPromptValues: undefined })}
      >
        <div className="nodrag nopan nowheel min-h-[64px] rounded-md border border-border bg-background px-2 py-1.5 text-sm focus-within:border-primary">
          <TextVariableEditor
            data={data}
            field="prompt"
            value={storedParams.prompt || ''}
            resolvedValue={params.prompt || ''}
            placeholder="描述要生成的视频，如：森林精灵转动魔杖，金色粒子飞溅"
            onChange={(value) => set({ prompt: value })}
          />
        </div>
      </PromptLibraryField>

      {/* 参考图片：FileUpload 上传 + 上游连线 */}
      <UploadSection>
        <FileUpload
        value={fileUploadValue}
        onChange={handleFilesChange}
        accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'], 'video/*': ['.mp4', '.webm', '.mov', '.m4v'] }}
        maxFiles={0}
        placeholder="点击或拖入参考图 / 参考视频（可选）"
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
          onChangeOrder={(next) => onUpdate?.({ upstreamOrder: next })}
        />
      )}
      <div className="text-[11px] text-muted-foreground">
        参考 {inputImages.length} 张{upCount ? `（上传 ${upCount}` : ''}{upCount && usCount ? ' + ' : ''}{usCount ? `连线 ${usCount}` : ''}{upCount || usCount ? '）' : '（无）'}
        {uploadedVideos.length > 0 && ` · 视频 ${uploadedVideos.length} 个`}
      </div>

      {/* 插件：选项来自工作流 inputFields（工作流未定义 plugin 字段时不渲染） */}
      {pluginOptions && (
        <LabeledSelect label="插件" value={pluginValue} options={pluginOptions} onChange={(v) => set({ plugin: v })} />
      )}

      <div className="grid grid-cols-2 gap-2">
        {/* 模型：SearchSelect 可搜索下拉（分组/描述来自约束表）；nodrag 防止触发节点拖拽 */}
        <div className="col-span-2 nodrag nopan nowheel flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">模型</span>
          {modelOptions.length > 0 ? (
            <SearchSelect
              value={effectiveModelValue}
              onChange={(v) => set({ model: v })}
              options={searchModelOptions}
              placeholder="选择或搜索模型"
              searchPlaceholder="搜索模型…"
              allowCustom={false}
            />
          ) : (
            <p className="rounded-md bg-amber-500/10 px-2 py-1 text-[11px] text-amber-600">
              「{VIDEO_MODE_OPTIONS.find((o) => o.value === modeValue)?.label}」模式暂无已开放的模型，请换其他模式
            </p>
          )}
        </div>
        <LabeledSelect label="比例" value={aspectValue} options={wfOptions.aspect} rawOptions={VIDEO_ASPECT_OPTIONS} onChange={(v) => set({ aspect: v })} />
        {/* 质量：按模型约束收敛为允许的分辨率（未命中约束时用工作流/内置选项） */}
        <LabeledSelect label="质量" value={qualityValue} options={qualityOptions} onChange={(v) => set({ quality: v })} />
        {/* 生成模式（libtv modeType）：文生视频/图生视频/首尾帧/图片参考/视频编辑/视频续写/全能参考/自动 */}
        <LabeledSelect
          label="生成模式"
          value={modeValue}
          options={VIDEO_MODE_OPTIONS}
          onChange={(v) => set({ mode: v })}
        />
        {/* 声音：libtv 支持音频的模型生效（如 Wan 3.0 / Seedance），不支持的模型由插件自动忽略 */}
        <LabeledSelect label="声音" value={soundValue} options={VIDEO_SOUND_OPTIONS} onChange={(v) => set({ enableSound: v })} />
      {/* 时长：按模型约束调整范围（默认 1-30 秒滑条）；离散时长模型（如 pixverse）用下拉 */}
        {durationValues ? (
          <LabeledSelect
            label={`时长（${durationValues.join('/')} 秒）`}
            value={String(durationValue)}
            options={durationValues.map((v) => ({ value: String(v), label: `${v} 秒` }))}
            onChange={(v) => set({ duration: Number(v) })}
          />
        ) : (
          <label className="col-span-2 flex flex-col gap-1">
            <span className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>时长</span>
              <span className="text-foreground">{durationValue} 秒{modelConstraint ? `（${durMin}-${durMax}）` : ''}</span>
            </span>
            <input
              type="range"
              className="nodrag nopan nowheel w-full accent-primary"
              min={durMin}
              max={durMax}
              step={1}
              value={durationValue}
              onChange={(e) => set({ duration: Number(e.target.value) })}
            />
          </label>
        )}
      </div>
      {/* 工作流新增的未知 select 字段（inputFields 里除已知键外）自动渲染 */}
      {extraFields.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {extraFields.map((f) => (
            <LabeledSelect
              key={f.key}
              label={shortLabel(f)}
              value={extraInput[f.key]}
              options={wfOptions[f.key]}
              onChange={(v) => set({ [f.key]: v })}
            />
          ))}
        </div>
      )}
      <CountAndConcurrency
        count={params.count ?? 1}
        concurrency={params.concurrency ?? 1}
        onChange={(patch) => set(patch)}
      />
      {needsRefImage && inputImages.length === 0 && (
        <p className="rounded-md bg-amber-500/10 px-2 py-1 text-[11px] text-amber-600">
          该模型（阿里云）需至少 1 张参考图，请上传或连线上游图片
        </p>
      )}
      {(modeValue === 'videoEdit2video' || modeValue === 'videoExtend2video') && uploadedVideos.length === 0 && (
        <p className="rounded-md bg-amber-500/10 px-2 py-1 text-[11px] text-amber-600">
          {modeValue === 'videoEdit2video' ? '视频编辑' : '视频续写'}模式需上传 1 个参考视频（且仅 libtv 插件支持）
        </p>
      )}

      {/* data-fixed-footer：整块固定在节点底部 footer，不进入滚动区 */}
      <div data-fixed-footer className="flex flex-col gap-2">
        {running ? (
          <button
            type="button"
            onClick={() => onCancelProcess?.(id)}
            className="w-full rounded-md border border-destructive bg-background px-3 py-1.5 text-sm font-medium text-destructive transition hover:bg-destructive hover:text-destructive-foreground"
          >
            取消生成
          </button>
        ) : (
          <button
            type="button"
            disabled={!canRun}
            onClick={handleRun}
            className="w-full rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            生成视频
          </button>
        )}

        {error && (
          <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{error}</p>
        )}
      </div>
    </NodeShell>
  );
}

function LabeledSelect({ label, value, options, rawOptions, onChange }) {
  const opts = options || (rawOptions || []).map((o) => ({ value: o, label: o }));
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <select
        className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {opts.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
