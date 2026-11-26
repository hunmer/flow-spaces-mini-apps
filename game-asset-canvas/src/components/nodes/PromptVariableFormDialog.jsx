import { useEffect, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  Button, Braces, SearchSelect,
} from '@flow-spaces/ui';

/**
 * 提示词变量填写表单（对话框）：选中的提示词含 {xxx} 占位符时由「填写变量」按钮打开。
 * 每个变量一行：有可选项（string[]）时用 SearchSelect 下拉（可搜索、可输入自定义值，
 * 也可选「未选择」保留占位符），否则文本输入；未填写的变量保留原样。
 * 「应用」后由调用方用 fillPromptVars 基于条目原始正文替换占位符（幂等）。
 *
 * @param {{ open:boolean, vars:{name:string,desc?:string,options?:string[]}[], values:object,
 *           onApply:(values:object)=>void, onCancel:()=>void }} props
 *   - vars:   变量定义列表（提示词条目正文 {xxx} 检测 + variables 元数据合并）
 *   - values: 已填写值（打开时回显，重复打开修改不丢已填内容；由调用方持久化）
 */
export default function PromptVariableFormDialog({ open, vars, values, onApply, onCancel }) {
  // 本地编辑态：打开时从 values 初始化（vars 变化即选中了新提示词，也重置）
  const [local, setLocal] = useState({});
  useEffect(() => {
    if (open) setLocal({ ...(values || {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vars]);

  const unfilled = vars.filter((v) => !String(local[v.name] || '').trim()).length;

  const setVal = (name, val) => setLocal((prev) => ({ ...prev, [name]: val }));

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel?.(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Braces size={16} className="shrink-0 text-primary" />
            填写提示词变量
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3 py-2">
          {vars.map((v) => (
            <div key={v.name} className="flex flex-col gap-1">
              <div className="flex items-baseline gap-1.5">
                <code className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary">{`{${v.name}}`}</code>
                {v.desc && <span className="text-xs text-muted-foreground">{v.desc}</span>}
              </div>
              {v.options.length > 0 ? (
                <SearchSelect
                  value={local[v.name] || ''}
                  onChange={(val) => setVal(v.name, val)}
                  options={[
                    { value: '', label: '未选择（保留占位符）' },
                    ...v.options.map((o) => ({ value: o, label: o })),
                  ]}
                  placeholder="未选择（保留占位符）"
                  searchPlaceholder="搜索或输入自定义值…"
                  allowCustom
                />
              ) : (
                <input
                  className="h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus:border-primary"
                  placeholder="输入变量值…"
                  value={local[v.name] || ''}
                  onChange={(e) => setVal(v.name, e.target.value)}
                />
              )}
            </div>
          ))}
          {unfilled > 0 && (
            <p className="text-xs text-muted-foreground">
              还有 {unfilled} 个变量未填写，未填写的占位符将保留原样。
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>取消</Button>
          <Button onClick={() => onApply?.(local)}>应用</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
