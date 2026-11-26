import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, SearchSelect, toast } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import { useNodeDialog } from './NodeDialogContext';
import PromptLibraryField from './PromptLibraryField';
import CountAndConcurrency from './CountAndConcurrency';
import { DEFAULT_VOICE_MODEL, NODE_TYPES, VOICE_MODEL_OPTIONS, WORKFLOWS } from '../../utils/constants';
import { hasPrompt } from '../../utils/prompts';
import useWorkflowFieldOptions from '../../hooks/useWorkflowFieldOptions';
import { getExtraSelectFields, pickSelectValue, shortLabel } from '../../utils/workflow-inputs';
import TextVariableEditor from './TextVariableEditor';

/**
 * 文字生成语音节点（text_to_voice 工作流）。
 * data.params: { prompt, pickedPrompt, plugin, model, voiceId }
 *   - prompt:       用户输入的要合成语音的文本
 *   - pickedPrompt: 提示词库选中的文本（与 prompt 合并）
 *   - plugin:       语音插件 fish-audio / minimax / qianyin / libtv（分流依据）
 *   - model:        具体模型名（如 s2-pro / speech-2.8-hd / mureka-8）
 *   - voiceId:      发音人 ID（fish-audio→referenceId / minimax→voiceId / qianyin→speakerId / libtv→voiceCard）
 * data.output: { audio: string|null }  产出音频 http URL
 *
 * plugin/model 下拉选项优先读工作流 start 节点 inputFields
 * （useWorkflowFieldOptions，工作流改参数后自动跟随），读取失败回退内置常量。
 */

// 参数 schema（agent 通过 get_node_params 读取）。
export const PARAMS_SCHEMA = [
  {
    key: 'prompt',
    label: '文本',
    type: 'text',
    required: true,
    description: '要合成语音的文本内容。',
  },
  {
    key: 'model',
    label: '模型',
    type: 'select',
    options: VOICE_MODEL_OPTIONS,
    default: DEFAULT_VOICE_MODEL,
    description: '语音合成模型。不同插件支持的模型不同：fish-audio→s2-pro/s1；minimax→speech-2.8-* 等；libtv→seed-audio-1.0/mureka-8 等。',
  },
  {
    key: 'voiceId',
    label: '发音人 ID',
    type: 'text',
    required: false,
    description: '可选。各服务字段名不同：fish-audio→referenceId / minimax→voiceId / qianyin→speakerId / libtv→voiceCard。不填用默认发音人。',
  },
];
// —— 自定义音频播放器（输出区） ——

function formatAudioTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// 从 URL 提取下载文件名；无音频后缀时补 .mp3（音频 URL 普遍可直接播放）
function audioFileNameFromUrl(url) {
  const last = decodeURIComponent(String(url).split('#')[0].split('?')[0].split('/').pop() || '');
  return /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(last) ? last : `${last || 'voice'}.mp3`;
}

/**
 * 单条产出音频的自定义播放器：播放/暂停圆钮 + 可点可拖的渐变进度条 + 时间 + 下载图标按钮。
 * - 进度条为自绘 div + pointer 事件（含 pointerCapture 拖动），外层加 nodrag nopan 防画布拖节点。
 * - 播放时暂停页面内其它音频（单实例互斥）。
 * - 下载走 fetch blob → a[download]（跨域 URL 直接 a[download] 会被浏览器忽略），失败回退浏览器打开。
 */
function AudioPlayerRow({ url }) {
  const audioRef = useRef(null);
  const trackRef = useRef(null);
  const draggingRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [downloading, setDownloading] = useState(false);

  const toggle = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => setPlaying(false));
    else el.pause();
  }, []);

  // 播放中用 rAF 刷新进度与时长：timeupdate 粒度粗且部分环境不触发
  // （对齐 AudioDisplayNode 的成熟方案），拖动进度条期间不回写。
  useEffect(() => {
    if (!playing) return undefined;
    let raf = 0;
    const tick = () => {
      const a = audioRef.current;
      if (a && !draggingRef.current) {
        if (Number.isFinite(a.currentTime)) setCurrent(a.currentTime);
        if (Number.isFinite(a.duration) && a.duration > 0) {
          setDuration((d) => (a.duration !== d ? a.duration : d));
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const readDuration = useCallback((el) => {
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      setDuration((d) => (el.duration !== d ? el.duration : d));
    }
  }, []);

  // 流式音频 duration=Infinity：seek 到超大值骗浏览器算出真实时长，再回起点
  const fixStreamDuration = useCallback((el) => {
    if (!el || el.duration !== Infinity || !Number.isFinite(el.currentTime)) return;
    const onSeeked = () => {
      el.removeEventListener('seeked', onSeeked);
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration((d) => (el.duration !== d ? el.duration : d));
      }
      el.currentTime = 0;
    };
    el.addEventListener('seeked', onSeeked);
    el.currentTime = 1e101;
  }, []);

  const seekFromEvent = useCallback((clientX) => {
    const el = audioRef.current;
    const track = trackRef.current;
    if (!el || !track) return;
    const rect = track.getBoundingClientRect();
    const total = Number.isFinite(el.duration) ? el.duration : 0;
    if (rect.width <= 0 || total <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const next = ratio * total;
    el.currentTime = next;
    setCurrent(next);
  }, []);

  const handlePointerDown = useCallback((e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    seekFromEvent(e.clientX);
  }, [seekFromEvent]);

  const handlePointerMove = useCallback((e) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) seekFromEvent(e.clientX);
  }, [seekFromEvent]);

  const handlePointerUp = useCallback((e) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    draggingRef.current = false;
  }, []);

  const handleDownload = useCallback(async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = audioFileNameFromUrl(url);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      window.open(url, '_blank', 'noreferrer');
      toast?.('音频下载失败，已改为在浏览器打开');
    } finally {
      setDownloading(false);
    }
  }, [downloading, url]);

  const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  return (
    <div className="flex items-center gap-2 rounded-lg border bg-card/80 px-2 py-1.5 shadow-sm">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        className="hidden"
        onPlay={(e) => {
          document.querySelectorAll('audio').forEach((a) => { if (a !== e.target) a.pause(); });
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => { readDuration(e.currentTarget); fixStreamDuration(e.currentTarget); }}
        onDurationChange={(e) => readDuration(e.currentTarget)}
        onError={() => { setPlaying(false); setDuration(0); }}
      />
      <button
        type="button"
        onClick={toggle}
        title={playing ? '暂停' : '播放'}
        className="nodrag flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 active:scale-95"
      >
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-px h-3.5 w-3.5" />}
      </button>
      <div
        ref={trackRef}
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(current)}
        tabIndex={0}
        className="nodrag nopan group relative h-4 flex-1 cursor-pointer"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-gradient-to-r from-primary to-sky-400 transition-[width] duration-75"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div
          className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-background opacity-0 transition-opacity group-hover:opacity-100"
          style={{ left: `${pct}%` }}
        />
      </div>
      <span className="w-[60px] shrink-0 text-center font-mono text-[10px] tabular-nums text-muted-foreground">
        {formatAudioTime(current)} / {formatAudioTime(duration)}
      </span>
      <button
        type="button"
        onClick={handleDownload}
        title={downloading ? '下载中…' : '下载音频'}
        disabled={downloading}
        className="nodrag flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-muted-foreground transition hover:bg-accent hover:text-accent-foreground active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Download className={`h-3.5 w-3.5 ${downloading ? 'animate-pulse' : ''}`} />
      </button>
    </div>
  );
}

export default function TextToVoiceNode({ id, data, selected }) {
  const storedParams = data?.params || {};
  const params = { ...storedParams, ...(data?.textInputValues || {}) };
  // 产出优先取 audios 数组（count>1 时由后端写入），降级旧单 audio 字段
  const audios = Array.isArray(data?.output?.audios) && data.output.audios.length
    ? data.output.audios
    : (data?.output?.audio ? [data.output.audio] : []);
  const status = data?.status || 'idle';
  const error = data?.error;
  const running = status === 'running';
  const onUpdate = data?.onUpdate;
  const onGenerate = data?.onGenerateMedia;
  const onCancelProcess = data?.onCancelProcess;
  const { openPicker } = useNodeDialog();

  const set = useCallback((patch) => {
    onUpdate?.({ params: { ...storedParams, ...patch } });
  }, [onUpdate, storedParams]);

  // 下拉选项优先读工作流 start 节点 inputFields（工作流改参数后自动跟随），回退内置常量
  const wf = useWorkflowFieldOptions(data?.workflowId || WORKFLOWS.text_to_voice);
  const wfOptions = wf?.optionsMap || {};
  const pluginOptions = wfOptions.plugin || null;
  // 工作流新增的未知 select 字段自动渲染为下拉框
  const extraFields = useMemo(
    () => getExtraSelectFields(wf?.fields, ['prompt', 'pickedPrompt', 'plugin', 'model', 'voiceId', 'count', 'concurrency']),
    [wf],
  );
  const pluginValue = pluginOptions ? pickSelectValue(params.plugin, pluginOptions) : '';
  // 提交用模型值：已存值仍在选项内沿用，否则回退默认模型（兼容旧 provider 值如 fish-audio）
  const modelOptions = wfOptions.model || VOICE_MODEL_OPTIONS;
  const modelValue = pickSelectValue(params.model, modelOptions, DEFAULT_VOICE_MODEL);
  const extraInput = {};
  for (const f of extraFields) extraInput[f.key] = pickSelectValue(params[f.key], wfOptions[f.key]);

  const handleRun = useCallback(() => {
    const merged = [params.pickedPrompt, params.prompt].map((s) => (s || '').trim()).filter(Boolean).join('\\n');
    onGenerate?.(id, NODE_TYPES.textToVoice, 'audio', {
      workflowId: WORKFLOWS.text_to_voice,
      input: {
        prompt: merged,
        model: modelValue,
        ...(pluginValue ? { plugin: pluginValue } : {}),
        ...(params.voiceId ? { voiceId: params.voiceId } : {}),
        ...extraInput,
        count: Math.max(1, Number(params.count) || 1),
        concurrency: Math.max(1, Number(params.concurrency) || 1),
      },
    });
  }, [onGenerate, id, params, modelValue, pluginValue, extraInput]);

  return (
    <NodeShell id={id} nodeType={NODE_TYPES.textToVoice} data={data} selected={selected} targetHandle sourceHandle onRun={handleRun}>
      <PromptLibraryField
        label="文本"
        scene="text"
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
        <div className="nodrag nopan nowheel min-h-[72px] rounded-md border border-border bg-background px-2 py-1.5 text-sm focus-within:border-primary">
          <TextVariableEditor
            data={data}
            field="prompt"
            value={storedParams.prompt || ''}
            resolvedValue={params.prompt || ''}
            placeholder="输入要合成语音的文本，如：欢迎来到这片神秘大陆……"
            onChange={(value) => set({ prompt: value })}
          />
        </div>
      </PromptLibraryField>

      <div className="grid grid-cols-1 gap-2">
        {/* 插件：选项来自工作流 inputFields（工作流未定义 plugin 字段时不渲染） */}
        {pluginOptions && (
          <LabeledSelect label="语音插件" value={pluginValue} options={pluginOptions} onChange={(v) => set({ plugin: v })} />
        )}
        {/* 模型：优先工作流定义 → 内置 VOICE_MODEL_OPTIONS；SearchSelect 支持临时输入列表外的值 */}
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">模型</span>
          <SearchSelect
            value={params.model || DEFAULT_VOICE_MODEL}
            onChange={(v) => set({ model: v })}
            options={modelOptions}
            placeholder="选择或输入模型"
            searchPlaceholder="搜索模型…"
          />
        </label>
        {/* 工作流新增的未知 select 字段（inputFields 里除已知键外）自动渲染 */}
        {extraFields.map((f) => (
          <LabeledSelect
            key={f.key}
            label={shortLabel(f)}
            value={extraInput[f.key]}
            options={wfOptions[f.key]}
            onChange={(v) => set({ [f.key]: v })}
          />
        ))}
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">
            发音人 ID（可选）
          </span>
          <div className="nodrag nopan nowheel rounded-md border border-border bg-background px-2 py-1.5 text-sm focus-within:border-primary">
            <TextVariableEditor
              data={data}
              field="voiceId"
              value={storedParams.voiceId || ''}
              resolvedValue={params.voiceId || ''}
              placeholder="fish→referenceId / minimax→voiceId / qianyin→speakerId / libtv→voiceCard"
              singleLine
              onChange={(value) => set({ voiceId: value })}
            />
          </div>
        </label>
      </div>

      <CountAndConcurrency
        count={params.count ?? 1}
        concurrency={params.concurrency ?? 1}
        onChange={(patch) => set(patch)}
      />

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
            disabled={!hasPrompt(params)}
            onClick={handleRun}
            className="w-full rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            生成配音
          </button>
        )}

        {error && (
          <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{error}</p>
        )}
      </div>

      {audios.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            产出{audios.length > 1 ? `（${audios.length}）` : ''}
          </span>
          {audios.map((url, i) => (
            // key 含序号 + url：URL 变化时整个 AudioPlayerRow 重挂载，内部 <audio> 重新加载
            <AudioPlayerRow key={`${url}#${i}`} url={url} />
          ))}
        </div>
      )}
    </NodeShell>
  );
}

function LabeledSelect({ label, value, options, onChange }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <select
        className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
