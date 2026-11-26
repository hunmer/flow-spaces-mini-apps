import { useEffect, useMemo, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  Button, Label, RotateCcw,
} from '@flow-spaces/ui';
import {
  ASPECT_OPTIONS, BACKGROUND_OPTIONS, DEFAULT_MODEL, IMAGE_QUALITY_OPTIONS, MODEL_OPTIONS,
  NODE_META, NODE_TYPES, OUTPUT_FORMAT_OPTIONS, SIZE_OPTIONS,
  WORKFLOWS, modelValuesToOptions,
} from '../utils/constants';
import { normalizeImageUrls, resolveReferenceImages, editPromptToText } from '../utils/workflow';
import { fillPromptVars } from '../utils/prompts';
import useWorkflowFieldOptions from '../hooks/useWorkflowFieldOptions';
import { getExtraSelectFields, pickSelectValue, shortLabel } from '../utils/workflow-inputs';
import PromptPickerDialog from './PromptPickerDialog';
import PromptLibraryField from './nodes/PromptLibraryField';
import TextVariableEditor from './nodes/TextVariableEditor';
import FileUpload from './FileUpload';

/**
 * 节点表单弹窗：从右侧【新增节点】tab 点文生图/编辑图片旁的按钮打开，
 * 或从节点工具栏【编辑】按钮打开（此时 nodeType=editImage 且 initialImages 预填默认图），
 * 填写表单后提交到执行队列。
 *
 * @param {{ open:boolean, nodeType:string, initialImages?:string[], initialParams?:object,
 *           from?:string, getSavedParams?:(from:string)=>object|null, saveParams?:(from:string, params:object)=>void,
 *           settings?:object, onClose:()=>void, onSubmit:(task)=>void }} props
 *   task = { nodeType, label, workflowId, input }
 *
 * 表单记忆（可选）：传 from（来源标识，如 'camp-builder:scene'）+ getSavedParams/saveParams 时，
 * 打开自动回填该 from 上次提交的参数（覆盖 initialParams 同名字段），提交时按 from 保存当前参数子集。
 * 调用方通常接 useLastParams 的 getLastParams / saveLastParams（configs/workspaces/<id>/last-params.json）。
 *
 * 提示词预设（可选）：传 preset（{ prompt: string, title?, variables?, varDefaults?, references?, aspect? }）时，
 * 表单直接应用该预设并锁定——prompt 只读展示（走 pickedPrompt 徽章），隐藏提示词库按钮、
 * 徽章清除与补充输入框，保留变量填写（variables 声明 {target} 占位符时可填）；
 * preset.varDefaults（{ [变量名]: 值 }）预填变量值，占位符全部有默认值时直接替换为最终正文；
 * preset 优先于 initialParams/from 记忆的 prompt，其余参数（model/aspect/size）记忆仍生效。
 */
export default function NodeFormDialog({
  open, nodeType, initialImages, initialParams, settings,
  from, getSavedParams, saveParams, preset,
  onClose, onSubmit,
}) {
  const meta = NODE_META[nodeType] || {};
  // 模型列表：优先设置页自定义，空则回退内置（editImage/editImage 用 editImageModels）
  const modelOptions = nodeType === NODE_TYPES.editImage
    ? modelValuesToOptions(settings?.editImageModels)
    : modelValuesToOptions(settings?.textToImageModels);
  const [prompt, setPrompt] = useState('');
  const [pickedPrompt, setPickedPrompt] = useState('');
  // 提示词库选中的完整条目（含 variables 变量定义），用于生成变量填写表单
  const [pickedItem, setPickedItem] = useState(null);
  // 已填写的变量值 { [name]: value }；重新应用时基于原始 prompt 替换（幂等）
  const [varValues, setVarValues] = useState({});
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [aspect, setAspect] = useState('1:1');
  const [size, setSize] = useState('1k');
  const [images, setImages] = useState([]);
  const [referenceImages, setReferenceImages] = useState([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  // PromptLibraryField 传入的 openPicker 参数（scene/onPick），转接给本地渲染的 PromptPickerDialog
  const [pickerOpts, setPickerOpts] = useState(null);
  // 插件 + 工作流新增的未知 select 字段（选项/默认值来自工作流 inputFields）
  const [plugin, setPlugin] = useState('');
  const [extraVals, setExtraVals] = useState({});
  // 图片高级选项（仅 libtv 插件生效，其余插件留空即忽略；与节点面板表单字段一致）
  const [outputFormat, setOutputFormat] = useState('');
  const [background, setBackground] = useState('');
  const [quality, setQuality] = useState('');

  // 下拉选项优先读工作流 start 节点 inputFields（工作流改参数后自动跟随），回退内置常量
  const wf = useWorkflowFieldOptions(nodeType === NODE_TYPES.editImage
    ? (settings?.editImageWorkflowId || WORKFLOWS.edit_image)
    : (settings?.textToImageWorkflowId || WORKFLOWS.text_to_image));
  const wfOptions = wf?.optionsMap || {};
  const pluginOptions = wfOptions.plugin || null;
  const extraFields = useMemo(
    () => getExtraSelectFields(wf?.fields, ['prompt', 'model', 'aspect', 'size', 'plugin', 'images', 'count', 'concurrency', 'outputFormat', 'background', 'quality']),
    [wf],
  );
  const resolved = {
    model: pickSelectValue(model, wfOptions.model, DEFAULT_MODEL),
    aspect: pickSelectValue(aspect, wfOptions.aspect, '1:1'),
    size: pickSelectValue(size, wfOptions.size, '1k'),
    ...(pluginOptions ? { plugin: pickSelectValue(plugin, pluginOptions) } : {}),
    ...Object.fromEntries(extraFields.map((f) => [f.key, pickSelectValue(extraVals[f.key], wfOptions[f.key])])),
  };

  // 表单初始化：useSaved=true 合并 from 记忆（dialog 打开时）；useSaved=false 跳过记忆，
  // 只恢复调用方预填（重置按钮——上次记忆出错/过时时一键回到模板默认）
  const applyInitial = (useSaved) => {
    const ip0 = initialParams && typeof initialParams === 'object' ? initialParams : {};
    const saved = useSaved && from && typeof getSavedParams === 'function' ? getSavedParams(from) : null;
    const ip = saved && typeof saved === 'object'
      ? { ...ip0, ...saved }
      : ip0;
    // lastParams 存的是纯文本；无 HTML 标签时把换行转 <br>，避免 tiptap 按 HTML 解析丢换行
    const ipPrompt = typeof ip.prompt === 'string' ? ip.prompt : '';
    setPrompt(ipPrompt && !ipPrompt.includes('<') ? ipPrompt.replace(/\n/g, '<br>') : ipPrompt);
    setPickedPrompt('');
    setPickedItem(null);
    setVarValues({});
    setModel(ip.model || DEFAULT_MODEL);
    setAspect(ip.aspect || '1:1');
    setSize(ip.size || '1k');
    setImages(Array.isArray(initialImages) ? initialImages.filter(Boolean) : []);
    setReferenceImages([]);
    setPlugin(ip.plugin || '');
    setOutputFormat(ip.outputFormat || '');
    setBackground(ip.background || '');
    setQuality(ip.quality || '');
    setExtraVals({});
    // 提示词预设：传入即应用并锁定（prompt 固定，可填变量），优先于记忆/预填的 prompt
    if (preset && typeof preset === 'object' && typeof preset.prompt === 'string' && preset.prompt.trim()) {
      setPickedItem({ ...preset, id: preset.id || 'preset', title: preset.title || '传入预设' });
      // 变量默认值：preset.varDefaults（{ [变量名]: 值 }）预填变量表单（占位符原文保留——
      // 「填写变量」入口按正文 {xxx} 扫描出现，直接替换掉占位符会让入口消失）；
      // 提交时 handleSubmit 兜底用已填值替换，未填变量保留 {xxx} 原样
      setPickedPrompt(preset.prompt);
      // 预设锁定 prompt：清空自由输入框。否则 from 记忆回填的上次「合并后正文」会在提交时
      // 再拼到预设后面，且每提交一次多拼一段（实测同一提示词被重复 9~11 遍）
      setPrompt('');
      const vd = preset.varDefaults && typeof preset.varDefaults === 'object' ? preset.varDefaults : null;
      setVarValues(vd || {});
      if (preset.aspect) setAspect(preset.aspect);
      // 仅 edit 模式注入预设参考图（文生图忽略），与提示词库 onPick 同规则
      if (isEdit && Array.isArray(preset.references)) setReferenceImages(resolveReferenceImages(preset.references));
    }
  };

  // 打开时按 nodeType + initialImages 初始化（兼容「编辑」按钮预填）；
  // initialParams（如 useLastParams.getLastParams(nodeType)）恢复该类型上次提交参数；
  // 传 from + getSavedParams 时，from 记忆（如 'camp-builder:scene'）优先覆盖 initialParams 同名字段；
  // 传 preset 时提示词按预设锁定（见 applyInitial 末尾）
  useEffect(() => {
    if (!open) return;
    applyInitial(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, nodeType, initialImages, initialParams, from, getSavedParams, preset]);

  // 重置：跳过 from 记忆，恢复调用方预填快照（initialParams/initialImages）
  const handleReset = () => applyInitial(false);

  const isEdit = nodeType === NODE_TYPES.editImage;
  // prompt 为 PromptTextEditor 的 HTML（与 EditImageNode 一致），提交时 editPromptToText 转纯文本
  const promptText = editPromptToText(prompt);
  // 提示词库选中 或 用户输入 二者有其一即可提交
  const hasPrompt = promptText.trim() || pickedPrompt.trim();
  // edit 模式：用户上传图 或 提示词库带入的参考图 至少其一非空
  const canSubmit = hasPrompt && (!isEdit || images.length > 0 || referenceImages.length > 0);
  // 表单输入图按提交顺序（参考图在前）映射为 #1/#2… 关键字，供 @ 引用
  const formImages = isEdit ? [...referenceImages, ...images].filter(Boolean) : [];
  const editorReferences = formImages.map((url, i) => ({ url, label: `图${i + 1}`, key: `#${i + 1}` }));

  const handleSubmit = () => {
    if (!canSubmit) return;
    // 提示词库选中 + 用户输入（HTML→纯文本，@参考图 mention → #1/#2 关键字）合并；
    // 选中正文仍含 {xxx} 占位符且变量表已填值时兜底替换（未点「应用」直接提交的场景），未填保留原样
    const pickedText = pickedPrompt && pickedPrompt.includes('{')
      ? fillPromptVars(pickedPrompt, varValues)
      : pickedPrompt;
    const merged = [pickedText, promptText].map((s) => s.trim()).filter(Boolean).join('\n');
    const input = {
      prompt: merged,
      model: resolved.model,
      aspect: resolved.aspect,
      size: resolved.size,
      outputFormat: outputFormat || '',
      background: background || '',
      quality: quality || '',
      ...(resolved.plugin ? { plugin: resolved.plugin } : {}),
      ...Object.fromEntries(extraFields.map((f) => [f.key, resolved[f.key]])),
    };
    if (isEdit) {
      // 参考图（提示词库带入）合并到 input.images 前部
      input.images = normalizeImageUrls([...referenceImages, ...images]);
    }
    // 按来源记忆表单参数子集（剥离图片），下次打开（from 相同）自动回填
    if (from && typeof saveParams === 'function') {
      try {
        saveParams(from, {
          prompt: merged,
          model: resolved.model,
          aspect: resolved.aspect,
          size: resolved.size,
          outputFormat: outputFormat || '',
          background: background || '',
          quality: quality || '',
          ...(resolved.plugin ? { plugin: resolved.plugin } : {}),
          ...Object.fromEntries(extraFields.map((f) => [f.key, resolved[f.key]])),
        });
      } catch (err) {
        console.error('[NodeFormDialog] saveParams failed:', err);
      }
    }
    onSubmit?.({
      nodeType,
      label: `${meta.label}：${merged.slice(0, 16)}${merged.length > 16 ? '…' : ''}`,
      input,
    });
    onClose?.();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose?.(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span>{meta.icon} {meta.label}</span>
            <button
              type="button"
              onClick={handleReset}
              title="重置为预填参数（忽略上次记忆）"
              className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded opacity-50 transition-opacity hover:opacity-100"
            >
              <RotateCcw size={14} />
            </button>
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-2">
          {isEdit && (
            <Field label="输入图片">
              <FileUpload
                value={images}
                onChange={setImages}
                max={6}
                placeholder="点击或拖拽图片上传"
                extraItems={referenceImages.map((src) => ({ src, badge: '参考' }))}
              />
            </Field>
          )}

          <PromptLibraryField
            label="提示词"
            scene={isEdit ? 'edit' : 'text'}
            locked={!!preset}
            pickedItem={pickedItem}
            pickedPrompt={pickedPrompt}
            values={varValues}
            openPicker={(opts) => {
              setPickerOpts({ scene: opts.scene, onPick: opts.onPick });
              setPickerOpen(true);
            }}
            onPick={(item) => {
              setPickedItem(item);
              setVarValues({});
              setPickedPrompt(item.prompt);
              if (item.aspect) setAspect(item.aspect);
              // 仅 edit 模式注入参考图（文生图忽略）
              setReferenceImages(isEdit ? resolveReferenceImages(item.references) : []);
            }}
            onApplyPrompt={(prompt, values) => {
              setVarValues(values);
              setPickedPrompt(prompt);
            }}
            onClear={() => {
              setPickedPrompt('');
              setPickedItem(null);
              setVarValues({});
              setReferenceImages([]);
            }}
          >
            {/* 预设锁定时不渲染补充输入框（prompt 完全固定，仅可填变量）；正常模式保留自由补充 */}
            {!preset && (
              <div className="nodrag nopan nowheel relative min-h-[72px] resize-y rounded-md border border-border bg-background px-2 py-1.5 text-sm focus-within:border-primary">
                <TextVariableEditor
                  data={{}}
                  field="prompt"
                  value={prompt}
                  onChange={(html) => setPrompt(html)}
                  references={editorReferences}
                  valueFormat="html"
                  placeholder={isEdit ? '描述如何编辑图片…（输入 @ 可引用对应序号的输入图）' : '描述要生成的游戏资产…'}
                />
              </div>
            )}
          </PromptLibraryField>

          {/* 插件：选项来自工作流 inputFields（工作流未定义 plugin 字段时不渲染） */}
          {pluginOptions && (
            <Field label="插件">
              <SelectInput value={resolved.plugin} options={pluginOptions} onChange={setPlugin} />
            </Field>
          )}

          <div className="grid grid-cols-3 gap-3">
            <Field label="模型">
              <SelectInput value={resolved.model} options={wfOptions.model || modelOptions || MODEL_OPTIONS} onChange={setModel} />
            </Field>
            <Field label="比例">
              <SelectInput value={resolved.aspect} options={wfOptions.aspect} rawOptions={ASPECT_OPTIONS} onChange={setAspect} />
            </Field>
            <Field label="尺寸">
              <SelectInput value={resolved.size} options={wfOptions.size} rawOptions={SIZE_OPTIONS} onChange={setSize} />
            </Field>
          </div>

          {/* 图片高级选项：仅 libtv 插件生效（输出格式/背景透明/画质），其余插件留空即忽略；与节点面板表单一致 */}
          <div className="grid grid-cols-3 gap-3">
            <Field label="输出格式">
              <SelectInput value={outputFormat} options={OUTPUT_FORMAT_OPTIONS} onChange={setOutputFormat} />
            </Field>
            <Field label="背景">
              <SelectInput value={background} options={BACKGROUND_OPTIONS} onChange={setBackground} />
            </Field>
            <Field label="画质">
              <SelectInput value={quality} options={IMAGE_QUALITY_OPTIONS} onChange={setQuality} />
            </Field>
          </div>

          {/* 工作流新增的未知 select 字段（inputFields 里除已知键外）自动渲染 */}
          {extraFields.length > 0 && (
            <div className="grid grid-cols-3 gap-3">
              {extraFields.map((f) => (
                <Field key={f.key} label={shortLabel(f)}>
                  <SelectInput
                    value={resolved[f.key]}
                    options={wfOptions[f.key]}
                    onChange={(v) => setExtraVals((prev) => ({ ...prev, [f.key]: v }))}
                  />
                </Field>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button disabled={!canSubmit} onClick={handleSubmit}>提交到队列</Button>
        </DialogFooter>

        <PromptPickerDialog
          open={pickerOpen}
          scene={pickerOpts?.scene || (isEdit ? 'edit' : 'text')}
          onClose={() => setPickerOpen(false)}
          onPick={(item) => {
            pickerOpts?.onPick?.(item);
            setPickerOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
    </label>
  );
}

function SelectInput({ value, options, rawOptions, onChange }) {
  const opts = options || (rawOptions || []).map((o) => ({ value: o, label: o }));
  return (
    <select
      className="nodrag nopan nowheel w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {opts.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}
