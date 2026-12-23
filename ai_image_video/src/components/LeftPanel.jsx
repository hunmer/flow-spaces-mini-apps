import { useState, useCallback, useRef, useEffect } from 'react';
import {
  MODES,
  PROVIDERS,
  SIZE_OPTIONS,
  RESOLUTION_OPTIONS,
  QUALITY_OPTIONS,
  OUTPUT_FORMAT_OPTIONS,
  getAvailableProviders,
  getModelOptions,
  getDefaultModel,
} from '../utils/providers';
import useUI from '../hooks/useUI';
import ClipboardImportDialog from './ClipboardImportDialog';

const IMAGE_ACCEPT = { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'] };

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function resolveFile(item) {
  const file = item?.file;
  if (!file) return null;
  if (file.uploadError) throw new Error(file.uploadError);
  if (file.uploadPromise) {
    const uploaded = await file.uploadPromise;
    applyUploadedFile(file, uploaded);
  }
  if (!getLocalPath(file) && file instanceof File) {
    const uploaded = await window.AgentSpacesUI.uploadFile(file);
    applyUploadedFile(file, uploaded);
  }
  return file;
}

async function resolveFileUrl(item) {
  const file = await resolveFile(item);
  if (!file) return '';
  if (file.uploadedHttpPath || file.uploadedUrl || file.httpPath || file.url) {
    return file.uploadedHttpPath || file.uploadedUrl || file.httpPath || file.url;
  }
  return fileToDataUrl(file);
}

async function resolveFilePath(item) {
  const file = await resolveFile(item);
  return getLocalPath(file);
}

function applyUploadedFile(file, uploaded) {
  Object.assign(file, {
    uploadedPath: uploaded.path,
    uploadedUrl: uploaded.url,
    uploadedHttpPath: uploaded.httpPath,
    uploading: false,
    uploadError: undefined,
    uploadPromise: Promise.resolve(uploaded),
  });
}

function getLocalPath(file) {
  const path = file?.uploadedPath || file?.path || '';
  return isAbsoluteLocalPath(path) ? path : '';
}

function isAbsoluteLocalPath(path) {
  return /^[A-Za-z]:[\\/]/.test(path || '') || String(path || '').startsWith('/');
}

const IMAGE_INPUT_MODES = new Set(['image_to_image', 'image_edit']);

/** 构造远程 URL 的 FileUpload value（图片）。提交时直接当公网 URL 用，不触发本地落盘或云存储转存。 */
function makeRemoteFile(url, name) {
  return [
    {
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      file: { name, size: 0, type: 'image/png', url, httpPath: url },
    },
  ];
}

/** 查找某模式下模型所属的提供商（模型 id 全局唯一） */
function findModelProvider(modeId, modelValue) {
  for (const p of PROVIDERS) {
    if (!p.supportedModes.includes(modeId)) continue;
    if (getModelOptions(p.id, modeId).some((o) => o.value === modelValue)) return p.id;
  }
  return null;
}

export default function LeftPanel({ onGenerate, taskQueue, error, preset, onReady }) {
  const UI = useUI();
  const [mode, setMode] = useState('text_to_image');
  const [provider, setProvider] = useState('jimeng');
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [imageFiles, setImageFiles] = useState([]);
  const [ratio, setRatio] = useState(() => (SIZE_OPTIONS.jimeng?.text_to_image || [])[0]?.value || '');
  const [size, setSize] = useState('');
  const [resolution, setResolution] = useState('2k');
  const [sampleStrength, setSampleStrength] = useState(0.7);
  const [n, setN] = useState(1);
  const [quality, setQuality] = useState('auto');
  const [outputFormat, setOutputFormat] = useState('png');
  const [model, setModel] = useState(() => getDefaultModel('jimeng', 'text_to_image'));
  const [submittingUpload, setSubmittingUpload] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [clipboardLines, setClipboardLines] = useState(null);
  const modeRef = useRef(mode);
  const providerRef = useRef(provider);
  modeRef.current = mode;
  providerRef.current = provider;
  const modelRef = useRef(model);
  const sizeRef = useRef(size);
  const ratioRef = useRef(ratio);
  modelRef.current = model;
  sizeRef.current = size;
  ratioRef.current = ratio;

  // 当前模式下所有提供商的模型并集（选模型自动联动提供商）
  const modelItems = getAvailableProviders(mode).flatMap((p) =>
    getModelOptions(p.id, mode).map((o) => ({ ...o, provider: p.id })),
  );
  const sizeOptions = SIZE_OPTIONS[provider]?.[mode] || [];
  const resolutionOptions = RESOLUTION_OPTIONS[provider]?.[mode] || [];
  const isSizeMode = provider === 'aliyun' || provider === 'openai';

  const clearUploads = () => {
    setImageFiles([]);
  };

  // ====== 预设应用：支持 agent 广播的多类操作（switchMode / setForm / triggerGenerate / useAsSource） ======
  // preset.kind 缺省时走 useAsSource（向后兼容右侧卡片的二次创作入口）
  const lastPresetSeq = useRef(0);
  const submitRef = useRef(() => {});

  const handleModeChange = useCallback((newMode) => {
    modeRef.current = newMode;
    setMode(newMode);
    clearUploads();
    const available = getAvailableProviders(newMode);
    const currentProvider = providerRef.current;
    const current = available.find((p) => p.id === currentProvider);
    const effectiveProvider = current ? currentProvider : (available[0]?.id || '');
    providerRef.current = effectiveProvider;
    if (!current) setProvider(effectiveProvider);
    // 模型在新 provider+mode 列表中仍有效则保留，否则回到默认
    const modelOpts = getModelOptions(effectiveProvider, newMode);
    if (!modelOpts.some((o) => o.value === modelRef.current)) setModel(modelOpts[0]?.value || '');
    // 尺寸/比例选项随 provider+mode 变化，失效则回落到第一个可用值（无「默认」空值项）
    const sizeVals = (SIZE_OPTIONS[effectiveProvider]?.[newMode] || []).map((o) => o.value);
    if (!sizeVals.includes(sizeRef.current)) setSize(sizeVals[0] || '');
    if (!sizeVals.includes(ratioRef.current)) setRatio(sizeVals[0] || '');
    // 重置分辨率到当前 provider+mode 的第一个可用选项
    const resOpts = RESOLUTION_OPTIONS[effectiveProvider]?.[newMode];
    setResolution(resOpts ? resOpts[0]?.value : '');
  }, []);

  /** 批量应用表单字段（来自 agent set_form 广播） */
  const applyFormPatch = useCallback((patch) => {
    if (!patch || typeof patch !== 'object') return;
    if (typeof patch.prompt === 'string') setPrompt(patch.prompt);
    if (typeof patch.negativePrompt === 'string') setNegativePrompt(patch.negativePrompt);
    if (typeof patch.provider === 'string') {
      const currentMode = modeRef.current;
      const available = getAvailableProviders(currentMode);
      if (available.some((p) => p.id === patch.provider)) {
        providerRef.current = patch.provider;
        setProvider(patch.provider);
        setModel(getDefaultModel(patch.provider, currentMode));
        const resOpts = RESOLUTION_OPTIONS[patch.provider]?.[currentMode];
        setResolution(resOpts ? resOpts[0]?.value : '');
        const sizeVals = (SIZE_OPTIONS[patch.provider]?.[currentMode] || []).map((o) => o.value);
        if (!sizeVals.includes(sizeRef.current)) setSize(sizeVals[0] || '');
        if (!sizeVals.includes(ratioRef.current)) setRatio(sizeVals[0] || '');
      }
    }
    if (typeof patch.model === 'string') {
      setModel(patch.model);
      // 模型自动联动提供商（模型 id 全局唯一）
      const nextProvider = findModelProvider(modeRef.current, patch.model);
      if (nextProvider && nextProvider !== providerRef.current) {
        providerRef.current = nextProvider;
        setProvider(nextProvider);
        const resOpts = RESOLUTION_OPTIONS[nextProvider]?.[modeRef.current];
        setResolution(resOpts ? resOpts[0]?.value : '');
        const sizeVals = (SIZE_OPTIONS[nextProvider]?.[modeRef.current] || []).map((o) => o.value);
        if (!sizeVals.includes(sizeRef.current)) setSize(sizeVals[0] || '');
        if (!sizeVals.includes(ratioRef.current)) setRatio(sizeVals[0] || '');
      }
    }
    if (typeof patch.size === 'string') setSize(patch.size);
    if (typeof patch.ratio === 'string') setRatio(patch.ratio);
    if (typeof patch.resolution === 'string') setResolution(patch.resolution);
    if (patch.sampleStrength != null) setSampleStrength(Number(patch.sampleStrength));
    if (patch.n != null) setN(Number(patch.n));
    if (typeof patch.quality === 'string') setQuality(patch.quality);
    if (typeof patch.outputFormat === 'string') setOutputFormat(patch.outputFormat);
  }, []);

  /** 切换模式（来自 agent switch_mode 广播） */
  const applySwitchMode = useCallback((targetMode) => {
    if (!MODES.some((m) => m.id === targetMode)) return;
    handleModeChange(targetMode);
  }, [handleModeChange]);

  /** 用远程 URL 源预填输入（来自 agent use_as_source 广播或右侧二次创作） */
  const applyUseAsSource = useCallback((source, targetMode) => {
    const available = getAvailableProviders(targetMode);
    const targetProvider =
      (source.provider && available.find((p) => p.id === source.provider)?.id) ||
      available[0]?.id ||
      '';
    modeRef.current = targetMode;
    providerRef.current = targetProvider;
    setMode(targetMode);
    setProvider(targetProvider);
    setModel(getDefaultModel(targetProvider, targetMode));
    const resOpts = RESOLUTION_OPTIONS[targetProvider]?.[targetMode];
    setResolution(resOpts ? resOpts[0]?.value : '');
    const sizeVals = (SIZE_OPTIONS[targetProvider]?.[targetMode] || []).map((o) => o.value);
    if (!sizeVals.includes(sizeRef.current)) setSize(sizeVals[0] || '');
    if (!sizeVals.includes(ratioRef.current)) setRatio(sizeVals[0] || '');
    if (typeof source.prompt === 'string' && source.prompt.trim()) {
      setPrompt(source.prompt);
    }

    setImageFiles([]);
    if (source.type === 'image' && IMAGE_INPUT_MODES.has(targetMode)) {
      setImageFiles(makeRemoteFile(source.url, '来源图片'));
    }
  }, []);

  useEffect(() => {
    if (!preset || preset.seq === lastPresetSeq.current) return;
    lastPresetSeq.current = preset.seq;

    const kind = preset.kind || 'useAsSource';
    if (kind === 'switchMode') {
      applySwitchMode(preset.mode);
      return;
    }
    if (kind === 'setForm') {
      applyFormPatch(preset.patch);
      return;
    }
    if (kind === 'triggerGenerate') {
      // submitRef.current 在每次渲染同步为最新 handleGenerate，调用时拿到最新 state
      submitRef.current();
      return;
    }

    // 默认：useAsSource（兼容右侧卡片二次创作入口的旧 preset 结构）
    applyUseAsSource(preset.item, preset.mode);
  }, [preset, applySwitchMode, applyFormPatch, applyUseAsSource]);

  // ====== 暴露 imperative API 给 App（供 agent broadcast 调用） ======
  // 用 ref 持有最新的 applySwitchMode / applyFormPatch / submitRef，确保 onReady
  // 只触发一次（避免 setLeftPanelApi 频繁触发 re-render），但调用时拿到最新闭包。
  const switchModeRef = useRef(applySwitchMode);
  const applyFormPatchRef = useRef(applyFormPatch);
  switchModeRef.current = applySwitchMode;
  applyFormPatchRef.current = applyFormPatch;
  useEffect(() => {
    if (typeof onReady !== 'function') return;
    onReady({
      switchMode: (mode) => switchModeRef.current(mode),
      applyFormPatch: (patch) => applyFormPatchRef.current(patch),
      submit: () => submitRef.current(),
    });
    return () => onReady(null);
  }, [onReady]);

  if (!UI) return null;

  const {
    Button, Card, CardContent, Label,
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
    Tabs, TabsList, TabsTrigger, Textarea, Slider, ScrollArea, Loader,
    Badge,
    DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
    DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuGroup,
  } = UI;

  /** 按当前表单参数提交若干条提示词（每条各一个生成任务；剪切板批量导入复用） */
  const submitPrompts = async (prompts) => {
    if (!provider || !prompts.length) return;

    setSubmittingUpload(true);
    setSubmitError('');
    try {
      const imageUrls = await Promise.all(imageFiles.map(resolveFileUrl));
      const imagePaths = await Promise.all(imageFiles.map(resolveFilePath));

      for (const line of prompts) {
        onGenerate(provider, mode, {
          prompt: line,
          negativePrompt: negativePrompt.trim(),
          imageUrls,
          imagePath: imagePaths[0] || '',
          imagePaths,
          model,
          ratio,
          size,
          resolution,
          sampleStrength,
          n,
          quality,
          outputFormat,
        });
      }
    } catch (err) {
      const message = err?.message || String(err || '文件上传失败');
      setSubmitError(message);
    } finally {
      setSubmittingUpload(false);
    }
  };

  const handleGenerate = () => submitPrompts([prompt.trim()]);

  /** 剪切板导入：按行拆分；多行弹窗选择批量生成（当前参数）或合并为单条提示词 */
  const handleClipboardImport = async () => {
    try {
      const text = (await navigator.clipboard.readText()) || '';
      const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (!lines.length) {
        setSubmitError('剪切板中没有可用文本');
        return;
      }
      if (lines.length === 1) {
        setPrompt(lines[0]);
        return;
      }
      setClipboardLines(lines);
    } catch {
      setSubmitError('读取剪切板失败，请直接粘贴到提示词输入框');
    }
  };

  // 保持 submitRef 持有最新 handleGenerate 闭包，供 agent trigger_generate 调用
  submitRef.current = handleGenerate;

  const allFiles = [...imageFiles];
  const filesUploading = allFiles.some((item) => item.file?.uploading);
  const hasUploadError = allFiles.some((item) => item.file?.uploadError);
  const canGenerate = !submittingUpload && !filesUploading && !hasUploadError && provider && (
    (mode === 'text_to_image' && prompt.trim()) ||
    (mode === 'image_to_image' && prompt.trim() && imageFiles.length > 0) ||
    (mode === 'image_edit' && prompt.trim() && imageFiles.length > 0)
  );

  const runningTasks = taskQueue.filter(t => t.status === 'running');
  const runningCount = runningTasks.length;
  const providerName = (id) => PROVIDERS.find(p => p.id === id)?.name || id;
  const maxImageFiles = mode === 'image_edit'
    ? (provider === 'aliyun' ? 9 : 4)
    : 4;
  const canBatchGenerate = !submittingUpload && !filesUploading && !hasUploadError && provider && (
    mode === 'text_to_image' || imageFiles.length > 0
  );

  /** 选择模型：自动联动提供商，并重置失效的尺寸/比例/分辨率 */
  const selectModel = (value) => {
    setModel(value);
    const nextProvider = findModelProvider(mode, value);
    if (nextProvider && nextProvider !== provider) {
      providerRef.current = nextProvider;
      setProvider(nextProvider);
      const sizeVals = (SIZE_OPTIONS[nextProvider]?.[mode] || []).map((o) => o.value);
      if (!sizeVals.includes(size)) setSize(sizeVals[0] || '');
      if (!sizeVals.includes(ratio)) setRatio(sizeVals[0] || '');
      const resOpts = RESOLUTION_OPTIONS[nextProvider]?.[mode];
      setResolution(resOpts ? resOpts[0]?.value : '');
    }
  };

  return (
    <div style={styles.root}>
      <Tabs value={mode} onValueChange={handleModeChange} style={{ flexShrink: 0 }}>
        <TabsList style={styles.tabsList}>
          {MODES.map((m) => (
            <TabsTrigger key={m.id} value={m.id} style={styles.tabTrigger}>
              {m.icon} {m.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {modelItems.length > 0 && (
        <div>
          <Label style={styles.fieldLabel}>模型（选择后自动切换提供商，当前：{providerName(provider)}）</Label>
          <RadioList options={modelItems} value={model} onChange={selectModel} />
        </div>
      )}

      <ScrollArea style={{ flex: 1, minHeight: 0 }}>
        <div style={styles.formBody}>
          {(mode === 'image_to_image' || mode === 'image_edit') && (
            <UploadField
              UI={UI}
              label={`图片（最多${maxImageFiles}张） *`}
              value={imageFiles}
              onChange={setImageFiles}
              accept={IMAGE_ACCEPT}
              maxFiles={maxImageFiles}
              maxSize={20 * 1024 * 1024}
            />
          )}

          <div>
            <div style={styles.promptLabelRow}>
              <Label style={styles.promptLabel}>
              {mode === 'image_edit' ? '编辑指令 *' : '提示词 *'}
              </Label>
              <button
                type="button"
                onClick={handleClipboardImport}
                style={styles.clipboardBtn}
                title="读取剪切板文本：多行时可批量生成"
              >
                📋 剪切板导入
              </button>
            </div>
            <Textarea
              className="w-full"
              placeholder={getPromptPlaceholder(mode)}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={4}
            />
          </div>

          <div>
            <Label style={styles.fieldLabel}>反向提示词（可选）</Label>
            <Textarea
              className="w-full"
              placeholder="排除不想出现的内容..."
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              rows={2}
            />
          </div>

          {sizeOptions.length > 0 && (
            <div>
              <Label style={styles.fieldLabel}>{isSizeMode ? '尺寸' : '比例'}</Label>
              <RadioList
                options={sizeOptions}
                value={isSizeMode ? size : ratio}
                onChange={(v) => (isSizeMode ? setSize(v) : setRatio(v))}
              />
            </div>
          )}

          {resolutionOptions.length > 0 && (
            <div>
              <Label style={styles.fieldLabel}>分辨率</Label>
              <Select value={resolution || resolutionOptions[0]?.value} onValueChange={setResolution}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {resolutionOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {mode === 'image_to_image' && provider === 'jimeng' && (
            <div>
              <Label style={styles.fieldLabel}>采样强度: {sampleStrength.toFixed(2)}</Label>
              <Slider className="w-full" value={[sampleStrength]} onValueChange={([v]) => setSampleStrength(v)} min={0} max={1} step={0.05} />
            </div>
          )}

          {(mode === 'text_to_image' || mode === 'image_edit') && provider === 'aliyun' && (
            <div>
              <Label style={styles.fieldLabel}>生成数量: {n}</Label>
              <Slider className="w-full" value={[n]} onValueChange={([v]) => setN(v)} min={1} max={10} step={1} />
            </div>
          )}

          {provider === 'openai' && (
            <div>
              <Label style={styles.fieldLabel}>生成数量: {n}</Label>
              <Slider className="w-full" value={[n]} onValueChange={([v]) => setN(v)} min={1} max={10} step={1} />
            </div>
          )}

          {provider === 'openai' && (
            <div>
              <Label style={styles.fieldLabel}>质量</Label>
              <Select value={quality} onValueChange={setQuality}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {QUALITY_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {mode === 'text_to_image' && provider === 'openai' && (
            <div>
              <Label style={styles.fieldLabel}>输出格式</Label>
              <Select value={outputFormat} onValueChange={setOutputFormat}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OUTPUT_FORMAT_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </ScrollArea>

      {(error || submitError) && (
        <Card style={styles.errorCard}>
          <CardContent style={{ padding: '10px 14px' }}>
            <p style={styles.errorText}>{error || submitError}</p>
          </CardContent>
        </Card>
      )}

      <div style={styles.actionRow}>
        <Button onClick={handleGenerate} disabled={!canGenerate} style={{ flex: 1 }}>
          {submittingUpload || filesUploading ? '文件上传中...' : `✨ 生成${MODES.find((m) => m.id === mode)?.label || ''}`}
        </Button>

        {runningCount > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" style={styles.queueButton} title={`${runningCount} 个任务进行中`}>
                <Loader style={styles.queueLoader} />
                <span style={styles.queueBadge}>{runningCount}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" style={{ width: '280px', maxHeight: '320px' }}>
              <DropdownMenuGroup>
                <DropdownMenuLabel style={styles.queueLabel}>
                  <span>任务队列</span>
                  <Badge variant="secondary" style={{ fontSize: '11px' }}>{runningCount} 个进行中</Badge>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              {taskQueue.map((task) => (
                <DropdownMenuItem
                  key={task.id}
                  style={styles.taskItem}
                  onSelect={(e) => e.preventDefault()}
                >
                  <div style={styles.taskHeader}>
                    <span style={styles.taskTitle}>
                      {task.modeLabel || task.mode} · {providerName(task.provider)}
                    </span>
                    {task.status === 'running' && <Loader style={styles.taskLoader} />}
                    {task.status === 'completed' && <span style={styles.doneText}>✓</span>}
                    {task.status === 'failed' && <span style={styles.failText}>✕</span>}
                  </div>
                  {(task.progress || task.error) && (
                    <span style={{ ...styles.taskProgress, color: task.status === 'failed' ? '#ef4444' : '#888' }}>
                      {task.status === 'failed' ? task.error : task.progress}
                    </span>
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>

      <ClipboardImportDialog
        open={Boolean(clipboardLines)}
        lines={clipboardLines || []}
        batchDisabled={!canBatchGenerate}
        onClose={() => setClipboardLines(null)}
        onSingle={() => {
          setPrompt((clipboardLines || []).join('\n'));
          setClipboardLines(null);
        }}
        onBatch={() => {
          const lines = clipboardLines || [];
          setClipboardLines(null);
          submitPrompts(lines);
        }}
      />
    </div>
  );
}

function UploadField({ UI, label, value, onChange, accept, maxFiles, maxSize }) {
  const { Label, FileUpload } = UI;
  return (
    <div>
      <Label style={styles.fieldLabel}>{label}</Label>
      <FileUpload
        value={value}
        onChange={onChange}
        accept={accept}
        maxFiles={maxFiles}
        maxSize={maxSize}
        autoUpload={false}
        placeholder="拖拽或点击上传文件"
      />
    </div>
  );
}

/** 单选 pill 组：options = [{ value, label }]，value 为当前选中值 */
function RadioList({ options, value, onChange }) {
  return (
    <div style={styles.radioWrap}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            style={{ ...styles.radioItem, ...(active ? styles.radioItemActive : null) }}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function getPromptPlaceholder(mode) {
  if (mode === 'text_to_image') return '描述你想生成的图片...';
  if (mode === 'image_to_image') return '描述生成方向...';
  return '描述编辑操作，如：将背景改为星空、移除图中的汽车...';
}

const styles = {
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    gap: '16px',
    overflow: 'hidden',
  },
  tabsList: {
    width: '100%',
    height: 'auto',
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: '4px',
  },
  tabTrigger: {
    minWidth: 0,
    fontSize: '12px',
    padding: '6px 4px',
  },
  formBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    paddingRight: '4px',
  },
  fieldLabel: {
    marginBottom: '6px',
    display: 'block',
    fontSize: '12px',
    color: '#888',
  },
  promptLabelRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginBottom: '6px',
  },
  promptLabel: {
    fontSize: '12px',
    color: '#888',
  },
  clipboardBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    fontSize: '11px',
    color: '#2563eb',
    backgroundColor: 'transparent',
    border: 'none',
    padding: '2px 4px',
    cursor: 'pointer',
  },
  radioWrap: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
  },
  radioItem: {
    padding: '4px 10px',
    fontSize: '12px',
    borderRadius: '6px',
    border: '1px solid #d1d5db',
    backgroundColor: 'transparent',
    color: '#4b5563',
    cursor: 'pointer',
    lineHeight: 1.4,
  },
  radioItemActive: {
    borderColor: '#2563eb',
    backgroundColor: '#eff6ff',
    color: '#2563eb',
    fontWeight: 500,
  },
  errorCard: {
    flexShrink: 0,
    borderColor: '#fca5a5',
    backgroundColor: '#fef2f2',
  },
  errorText: {
    fontSize: '12px',
    color: '#dc2626',
    margin: 0,
  },
  actionRow: {
    flexShrink: 0,
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
  },
  queueButton: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '40px',
    height: '40px',
    borderRadius: '8px',
    border: '1px solid #d1d5db',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    flexShrink: 0,
  },
  queueLoader: {
    width: '18px',
    height: '18px',
    animation: 'spin 1s linear infinite',
  },
  queueBadge: {
    position: 'absolute',
    top: '-6px',
    right: '-6px',
    backgroundColor: '#ef4444',
    color: '#fff',
    borderRadius: '10px',
    fontSize: '10px',
    fontWeight: 600,
    minWidth: '16px',
    height: '16px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0 4px',
    lineHeight: 1,
  },
  queueLabel: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  taskItem: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: '4px',
    padding: '8px 12px',
  },
  taskHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    width: '100%',
    alignItems: 'center',
  },
  taskTitle: {
    fontSize: '12px',
    fontWeight: 500,
  },
  taskLoader: {
    width: '12px',
    height: '12px',
    animation: 'spin 1s linear infinite',
    flexShrink: 0,
  },
  taskProgress: {
    fontSize: '11px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    width: '100%',
  },
  doneText: {
    fontSize: '12px',
    color: '#22c55e',
  },
  failText: {
    fontSize: '12px',
    color: '#ef4444',
  },
};
