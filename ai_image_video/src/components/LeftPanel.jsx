import { useState, useCallback, useRef, useEffect } from 'react';
import {
  MODES,
  PROVIDERS,
  RATIO_OPTIONS,
  RESOLUTION_OPTIONS,
  normalizeResolution,
  getAvailableProviders,
  getModelOptions,
} from '../utils/providers';
import useUI from '../hooks/useUI';
import { looksLikeJson, parseImport, readClipboardText } from '../utils/clipboard';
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

function readInitialForm(visibleModels, mode) {
  const saved = window.AgentSpaces?.getUserSetting?.('submissions', mode, null)
    || window.AgentSpaces?.getUserSetting?.('lastSubmission');
  const form = saved?.mode === mode ? saved.formData || {} : {};
  const models = getAvailableProviders(mode).flatMap(({ id }) => getModelOptions(id, mode))
    .filter(({ value }) => visibleModels.includes(value));
  const model = models.find(({ value }) => value === form.model)?.value || models[0]?.value;
  const provider = findModelProvider(mode, model) || 'jimeng';
  const ratios = RATIO_OPTIONS[provider][mode];
  const images = mode === 'image_to_image' && Array.isArray(form.imageUrls)
    ? form.imageUrls.slice(0, 4).flatMap((url, i) => {
        if (!url) return [];
        const [item] = makeRemoteFile(url, '参考图 ' + (i + 1));
        item.file.uploadedPath = form.imagePaths?.[i] || '';
        return [item];
      })
    : [];
  return {
    mode, provider, model, images,
    title: form.title || '',
    prompt: form.prompt || '',
    negativePrompt: form.negativePrompt || '',
    ratio: ratios.find(({ value }) => value === form.ratio)?.value || ratios[0].value,
    resolution: normalizeResolution(form.resolution),
    n: Number.isInteger(form.n) && form.n >= 0 && form.n <= 10 ? form.n : 1,
  };
}

export default function LeftPanel({ preset, onReady, ...props }) {
  const [mode, setMode] = useState(() => {
    const host = window.AgentSpaces;
    const last = host?.getUserSetting?.('lastMode') || host?.getUserSetting?.('lastSubmission')?.mode;
    return last === 'image_to_image' ? last : 'text_to_image';
  });
  const active = useRef(mode);
  const forms = useRef({});
  const switchMode = useCallback((next) => {
    if (!MODES.some(m => m.id === next)) return;
    active.current = next;
    setMode(next);
  }, []);

  useEffect(() => {
    onReady?.({
      switchMode,
      applyFormPatch: patch => forms.current[active.current]?.applyFormPatch(patch),
      submit: () => forms.current[active.current]?.submit(),
    });
    return () => onReady?.(null);
  }, [onReady, switchMode]);

  useEffect(() => {
    if (!preset) return;
    if (preset.mode) switchMode(preset.mode);
    const form = forms.current[active.current];
    if (preset.kind === 'setForm') form?.applyFormPatch(preset.patch);
    else if (preset.kind === 'triggerGenerate') form?.submit();
    else if (preset.item) form?.useAsSource(preset.item);
  }, [preset, switchMode]);

  // 两个组件各自保留表单、上传和导入状态，只渲染当前模式。
  return MODES.map(({ id }) => (
    <ModeForm key={id} {...props} mode={id} active={mode === id} forms={forms} switchMode={switchMode} />
  ));
}

function ModeForm({ mode, active, forms, switchMode, onGenerate, taskQueue, error, visibleModels }) {
  const UI = useUI();
  const [initial] = useState(() => readInitialForm(visibleModels, mode));
  const [provider, setProvider] = useState(initial.provider);
  const [title, setTitle] = useState(initial.title);
  const [prompt, setPrompt] = useState(initial.prompt);
  const [negativePrompt, setNegativePrompt] = useState(initial.negativePrompt);
  const [imageFiles, setImageFiles] = useState(initial.images);
  const [ratio, setRatio] = useState(initial.ratio);
  const [resolution, setResolution] = useState(initial.resolution);
  const [n, setN] = useState(initial.n);
  const [model, setModel] = useState(initial.model);
  const [submittingUpload, setSubmittingUpload] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [importDraft, setImportDraft] = useState(null);
  const submitRef = useRef(() => {});

  // 当前模式下所有提供商的模型并集（选模型自动联动提供商）
  const modelItems = getAvailableProviders(mode).flatMap((p) =>
    getModelOptions(p.id, mode).map((o) => ({ ...o, provider: p.id })),
  ).filter(({ value }) => visibleModels.includes(value));
  const ratioOptions = RATIO_OPTIONS[provider]?.[mode] || [];
  const resolutionOptions = RESOLUTION_OPTIONS[provider]?.[mode] || [];

  const applyFormPatch = useCallback((patch) => {
    if (!patch || typeof patch !== 'object') return;
    if (typeof patch.prompt === 'string') setPrompt(patch.prompt);
    if (typeof patch.negativePrompt === 'string') setNegativePrompt(patch.negativePrompt);
    const available = getAvailableProviders(mode);
    const requested = findModelProvider(mode, patch.model)
      || available.find(p => p.id === patch.provider)?.id;
    if (requested) {
      setProvider(requested);
      const models = getModelOptions(requested, mode).filter(o => visibleModels.includes(o.value));
      setModel(models.find(o => o.value === patch.model)?.value || models[0]?.value || '');
      const ratios = RATIO_OPTIONS[requested][mode];
      setRatio(prev => ratios.some(o => o.value === prev) ? prev : ratios[0].value);
    }
    if (RATIO_OPTIONS[requested || provider]?.[mode]?.some(option => option.value === patch.ratio)) setRatio(patch.ratio);
    if (typeof patch.resolution === 'string') setResolution(normalizeResolution(patch.resolution));
    if (Number.isInteger(patch.n) && patch.n >= 0 && patch.n <= 10) setN(patch.n);
  }, [mode, provider, visibleModels]);

  const fallbackModel = (modelItems.find((item) => item.provider === provider) || modelItems[0])?.value;
  useEffect(() => {
    if (!visibleModels.includes(model) && fallbackModel) {
      applyFormPatch({ model: fallbackModel });
    }
  }, [visibleModels, model, fallbackModel, applyFormPatch]);

  useEffect(() => {
    forms.current[mode] = {
      applyFormPatch,
      submit: () => submitRef.current(),
      useAsSource(source) {
        applyFormPatch({
          provider: source.provider === 'openai' ? 'ai-image' : source.provider,
          model: source.model, ratio: source.ratio, prompt: source.prompt,
        });
        setTitle(source.title || '');
        if (mode === 'image_to_image' && source.type === 'image') {
          setImageFiles(makeRemoteFile(source.url, '来源图片'));
        }
      },
    };
    return () => { delete forms.current[mode]; };
  }, [mode, forms, applyFormPatch]);

  if (!UI) return null;

  const {
    Button, Card, CardContent, Label,
    Tabs, TabsList, TabsTrigger, Textarea, Slider, ScrollArea, Loader,
    Badge,
    DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
    DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuGroup,
  } = UI;

  /** 按当前表单参数提交若干条提示词（每条各一个生成任务；剪贴板批量导入复用） */
  const submitPrompts = async (prompts) => {
    if (!provider || !prompts.length) return;

    setSubmittingUpload(true);
    setSubmitError('');
    try {
      const imageUrls = await Promise.all(imageFiles.map(resolveFileUrl));
      const imagePaths = await Promise.all(imageFiles.map(resolveFilePath));

      for (const entry of prompts) {
        const { provider: targetProvider = provider, ...fields } = entry;
        onGenerate(targetProvider, mode, {
          negativePrompt: negativePrompt.trim(),
          imageUrls,
          imagePath: imagePaths[0] || '',
          imagePaths,
          model,
          ratio,
          resolution,
          n,
          ...fields,
        });
      }
    } catch (err) {
      const message = err?.message || String(err || '文件上传失败');
      setSubmitError(message);
    } finally {
      setSubmittingUpload(false);
    }
  };

  const handleGenerate = () => submitPrompts([{ title, prompt: prompt.trim() }]);

  const applyImport = (entry) => {
    setTitle(entry.title || '');
    applyFormPatch(entry);
    setImportDraft(null);
    setSubmitError('');
  };

  const importText = (text) => {
    try {
      const parsed = parseImport(text, { mode, model, ratio, visibleModels });
      if (parsed.entries.length === 1) applyImport(parsed.entries[0]);
      else setImportDraft(parsed);
    } catch (error) {
      setImportDraft({ text, error: error.message });
    }
  };

  const handleClipboardImport = async () => {
    setSubmitError('');
    try {
      const text = await readClipboardText();
      if (text.trim()) importText(text);
      else if (window.electronAPI?.isElectron) setSubmitError('剪贴板中没有可导入的文本');
      else setImportDraft({ text: '' });
    } catch (error) {
      if (!window.electronAPI?.isElectron) return setImportDraft({ text: '' });
      console.error('Electron 剪贴板读取失败', error);
      setSubmitError(error.message || '系统剪贴板读取失败');
    }
  };

  // 保持 submitRef 持有最新 handleGenerate 闭包，供 agent trigger_generate 调用
  submitRef.current = handleGenerate;
  if (!active) return null;

  const allFiles = [...imageFiles];
  const filesUploading = allFiles.some((item) => item.file?.uploading);
  const hasUploadError = allFiles.some((item) => item.file?.uploadError);
  const canGenerate = !submittingUpload && !filesUploading && !hasUploadError && provider && (
    (mode === 'text_to_image' && prompt.trim()) ||
    (mode === 'image_to_image' && prompt.trim() && imageFiles.length > 0)
  );

  const runningTasks = taskQueue.filter(t => t.status === 'running');
  const runningCount = runningTasks.length;
  const providerName = (id) => PROVIDERS.find(p => p.id === id)?.name || id;
  const maxImageFiles = 4;
  const canBatchGenerate = !submittingUpload && !filesUploading && !hasUploadError && provider && (
    mode === 'text_to_image' || imageFiles.length > 0
  );

  return (
    <div style={styles.root}>
      <Tabs value={mode} onValueChange={switchMode} style={{ flexShrink: 0 }}>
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
          <RadioList options={modelItems} value={model} onChange={value => applyFormPatch({ model: value })} />
        </div>
      )}

      <ScrollArea style={{ flex: 1, minHeight: 0 }}>
        <div style={styles.formBody}>
          {mode === 'image_to_image' && (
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
              提示词 *
              </Label>
              <button
                type="button"
                onClick={handleClipboardImport}
                style={styles.clipboardBtn}
                title="导入纯文本或 JSON，可批量生成"
              >
                📋 剪贴板导入
              </button>
            </div>
            {title && (
              <div style={styles.promptLabelRow}>
                <span style={styles.fieldLabel}>{title}</span>
                <button type="button" style={styles.clipboardBtn} onClick={() => setTitle('')}>移除标题</button>
              </div>
            )}
            <Textarea
              className="w-full"
              placeholder={getPromptPlaceholder(mode)}
              onPaste={(event) => {
                const text = event.clipboardData.getData('text/plain');
                const field = event.currentTarget;
                if (!looksLikeJson(text) || field.selectionEnd - field.selectionStart !== prompt.length) return;
                event.preventDefault();
                importText(text);
              }}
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

          {ratioOptions.length > 0 && (
            <div>
              <Label style={styles.fieldLabel}>比例</Label>
              <RadioList
                options={ratioOptions}
                value={ratio}
                onChange={setRatio}
              />
            </div>
          )}

          {resolutionOptions.length > 0 && (
            <div>
              <Label style={styles.fieldLabel}>分辨率</Label>
              <RadioList options={resolutionOptions} value={resolution} onChange={setResolution} />
            </div>
          )}

          {provider === 'ai-image' && (
            <div>
              <Label style={styles.fieldLabel}>生成数量: {n}{n === 0 && '（接口默认）'}</Label>
              <Slider className="w-full" thumbLabel="生成数量" value={n} onValueChange={setN} min={0} max={10} minValue={0} maxValue={10} step={1} />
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

      {importDraft && (
        <ClipboardImportDialog
          draft={importDraft}
          batchDisabled={!canBatchGenerate}
          onClose={() => setImportDraft(null)}
          onParse={importText}
          onApply={applyImport}
          onBatch={(entries) => {
            setImportDraft(null);
            submitPrompts(entries);
          }}
        />
      )}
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
  return '描述生成方向或修改要求，如将背景改为星空...';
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
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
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
