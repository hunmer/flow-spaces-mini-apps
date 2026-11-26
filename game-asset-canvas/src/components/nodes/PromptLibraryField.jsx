import { useMemo, useState } from 'react';
import { Braces } from '@flow-spaces/ui';
import { extractPromptVars, fillPromptVars } from '../../utils/prompts';
import PickedPromptBadge from './PickedPromptBadge';
import PromptVariableFormDialog from './PromptVariableFormDialog';

/**
 * 提示词库字段（通用组件）：统一「已选徽章 + 标签行（📋 提示词库 / 填写变量按钮）+ 变量填写弹窗」
 * 五处复用（TextToImageNode / EditImageNode / TextToVoiceNode / VideoGeneratorNode / NodeFormDialog）。
 *
 * 受控组件——所有持久状态由调用方保存（节点存 params，NodeFormDialog 存 state），
 * 组件只持有弹窗开关（预览态切换卸载重挂不丢已填值）：
 *
 * @param {object} props
 *   - label:         标签文案（如「提示词」「编辑指令」「文本」）
 *   - labelSuffix:   标签后补充小字（如「（输入 @ 插入参考图）」）
 *   - scene:         提示词库场景过滤（'text' | 'edit' | 'video'）
 *   - pickedItem:    提示词库选中的完整条目（含 variables 变量定义；null=未选中）
 *   - pickedPrompt:  已应用的提示词文本（徽章展示；应用变量后为替换占位符的结果）
 *   - values:        已填变量值 { [name]: value }（弹窗回显；重新应用幂等基于原文）
 *   - openPicker:    (opts:{scene,onPick})=>void 打开提示词库（节点传 useNodeDialog().openPicker，
 *                    NodeFormDialog 传本地包装；opts.scene/onPick 由本组件填好）
 *   - onPick:        (item)=>void 选中条目回调（调用方保存 item.prompt/pickedItem/values，清旧值）
 *   - onApplyPrompt: (prompt, values)=>void 变量表单应用（prompt 已替换占位符）
 *   - onClear:       ()=>void 清除选中（清 pickedPrompt/pickedItem/values + 各自副作用）
 *   - locked:        true=预设锁定模式：隐藏「提示词库」按钮与徽章清除 ✕（保留变量填写），
 *                    调用方传入 preset 提示词时使用（NodeFormDialog）
 *   - children:      提示词编辑器本体（标签行下方渲染；预设锁定时调用方通常不传）
 */
export default function PromptLibraryField({
  label = '提示词',
  labelSuffix,
  scene = 'text',
  locked = false,
  pickedItem,
  pickedPrompt,
  values,
  openPicker,
  onPick,
  onApplyPrompt,
  onClear,
  children,
}) {
  const [formOpen, setFormOpen] = useState(false);

  // 选中条目的变量列表：以正文 {xxx} 检测为准（variables 里的元数据补充注释/可选项），
  // 两者合并保证旧数据（无 variables 字段）也能填写
  const pickedVars = useMemo(() => {
    if (!pickedItem) return [];
    const meta = new Map((Array.isArray(pickedItem.variables) ? pickedItem.variables : [])
      .filter((v) => v?.name)
      .map((v) => [v.name, v]));
    return extractPromptVars(pickedItem.prompt)
      .map((name) => {
        const m = meta.get(name) || {};
        return { name, desc: m.desc || '', options: Array.isArray(m.options) ? m.options : [] };
      });
  }, [pickedItem]);

  return (
    <>
      <PickedPromptBadge pickedPrompt={pickedPrompt} onClear={locked ? undefined : onClear} />
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">
            {label}
            {labelSuffix && <span className="ml-1 text-[10px] text-muted-foreground">{labelSuffix}</span>}
          </span>
          <div className="flex items-center gap-2">
            {/* 选中的提示词含 {xxx} 变量时展示：点击弹出变量填写表单 */}
            {pickedVars.length > 0 && (
              <button
                type="button"
                onClick={() => setFormOpen(true)}
                className="flex items-center gap-0.5 text-xs text-primary transition hover:opacity-80"
                title={`填写选中的提示词变量：${pickedVars.map((v) => `{${v.name}}`).join(' ')}`}
              >
                <Braces size={13} /> 填写变量
              </button>
            )}
            {/* 预设锁定模式（调用方传入 preset）不展示提示词库入口，防止覆盖固定提示词 */}
            {!locked && (
              <button
                type="button"
                onClick={() => openPicker({ scene, onPick })}
                className="text-xs text-muted-foreground transition hover:text-primary"
              >
                📋 提示词库
              </button>
            )}
          </div>
        </div>
        {children}
      </div>

      {/* 变量填写表单：应用后基于条目原始正文替换占位符（未填写的变量保留 {xxx} 原样），幂等 */}
      <PromptVariableFormDialog
        open={formOpen}
        vars={pickedVars}
        values={values}
        onApply={(next) => {
          onApplyPrompt?.(fillPromptVars(pickedItem?.prompt, next), next);
          setFormOpen(false);
        }}
        onCancel={() => setFormOpen(false)}
      />
    </>
  );
}
