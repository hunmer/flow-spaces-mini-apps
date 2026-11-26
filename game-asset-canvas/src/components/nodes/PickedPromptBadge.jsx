import { useState } from 'react';
import { ChevronDown, ChevronUp, Copy } from '@flow-spaces/ui';

/**
 * 已选提示词展示条：从提示词库选中后，以可折叠/可清除的标签形式展示，
 * 不污染用户输入框；提交时由调用方把 pickedPrompt 与用户输入合并。
 * 右上角提供「展开/收起」与「复制提示词」图标按钮。
 *
 * @param {{ pickedPrompt?: string, onClear?:()=>void }} props
 *   - pickedPrompt: 选中的提示词正文（空/undefined 时不渲染）
 *   - onClear:      点击 ✕ 清除选中；不传（如预设锁定模式）时不渲染 ✕，仅只读展示
 */
export default function PickedPromptBadge({ pickedPrompt, onClear }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = (pickedPrompt || '').trim();
  if (!text) return null;
  const handleCopy = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="flex items-start gap-1.5 rounded-md border border-primary/30 bg-primary/5 px-2 py-1.5">
      <p className={`flex-1 font-mono text-[11px] leading-relaxed text-muted-foreground ${expanded ? 'whitespace-pre-wrap break-all' : 'line-clamp-3'}`}>
        {text}
      </p>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setExpanded((v) => !v); }}
          className="rounded p-0.5 text-xs text-muted-foreground transition hover:text-primary"
          title={expanded ? '收起' : '展开'}
        >
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="rounded p-0.5 text-xs text-muted-foreground transition hover:text-primary"
          title={copied ? '已复制' : '复制提示词'}
        >
          {copied ? '已复制' : <Copy size={13} />}
        </button>
        {onClear && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClear?.(); }}
            className="rounded p-0.5 text-xs text-muted-foreground transition hover:text-red-500"
            title="清除选中"
          >
            ✕
          </button>
        )}
      </div>
    </div>
  );
}
