// MJ 提示词工坊 主入口：表单 + 参考图 → 拼装预览 → 一键复制/历史/收藏
import ParamForm from './components/ParamForm';
import SidePanel from './components/SidePanel';
import StylePresets from './components/StylePresets';
import { useConfigData } from './hooks/useConfigData';
import { DEFAULT_FORM, DEFAULT_SETTINGS, buildPrompt } from './utils/params';
import { DEFAULT_UPLOAD_WORKFLOW_ID, hashUrl } from './utils/upload';
import { STYLE_PRESETS } from './presets/stylePresets.js';

const {
  Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  Settings, RotateCcw, Loader2,
} = window.AgentSpacesUI;

const DRAFT_KEY = 'mjPromptDraft:v1';

const CSS = `
.mjp-app{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--background,#fff);color:var(--foreground,#111)}
.mjp-main{display:flex;flex:1;min-height:0}
.mjp-float-actions{display:flex;gap:2px;justify-content:flex-end;margin:-4px 0 -8px}
.mjp-left{flex:1;min-width:0;overflow-y:auto;padding:14px 16px 24px;display:flex;flex-direction:column;gap:12px}
.mjp-side{width:400px;flex:none;border-left:1px solid var(--border,#e5e7eb);display:flex;flex-direction:column;min-height:0;background:var(--muted,#fafafa)}
@media (max-width:960px){.mjp-main{flex-direction:column;overflow-y:auto}.mjp-left{overflow:visible}.mjp-side{width:auto;border-left:none;border-top:1px solid var(--border,#e5e7eb)}}
.mjp-form{display:flex;flex-direction:column;gap:16px}
/* 宽屏真实两列：内容流自然分栏（主体跨全宽），卡片不可拆分、按 DOM 顺序流动 */
@media (min-width:1200px){
  .mjp-form{display:block;column-count:2;column-gap:14px}
  .mjp-form>.mjp-section{break-inside:avoid;margin-bottom:8px}
  .mjp-form>.mjp-section:first-child{column-span:all;margin-bottom:10px}
  .mjp-form>.mjp-section .mjp-section-head{padding:8px 12px}
  .mjp-form>.mjp-section .mjp-section-body{padding:4px 12px 10px;gap:12px}
}
.mjp-section{border:1px solid var(--border,#e5e7eb);border-radius:10px;background:var(--card,#fff);overflow:hidden}
.mjp-section-head{display:flex;align-items:center;justify-content:space-between;width:100%;padding:10px 12px;background:transparent;border:none;cursor:pointer;font-size:13px;font-weight:600;color:inherit}
.mjp-section-title{display:flex;align-items:center;gap:6px}
.mjp-section-hint{font-weight:400;font-size:11px;color:var(--muted-foreground,#888)}
.mjp-section-body{padding:6px 12px 14px;display:flex;flex-direction:column;gap:14px}
.mjp-chevron{transition:transform .15s;color:var(--muted-foreground,#888)}
.mjp-chevron.is-open{transform:rotate(180deg)}
.mjp-field{display:flex;flex-direction:column;gap:5px}
.mjp-field-label{font-size:12px;font-weight:500}
.mjp-field-hint{font-size:11px;color:var(--muted-foreground,#888);font-weight:400}
.mjp-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.mjp-grid-3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
.mjp-prompt-wrap{position:relative}
.mjp-prompt-input{min-height:96px;font-size:13px;resize:vertical;padding-bottom:40px}
.mjp-prompt-acts{position:absolute;right:8px;bottom:8px;display:flex;gap:6px;z-index:1}
.mjp-translate-btn{display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:999px;border:1px solid var(--border,#e5e7eb);background:var(--card,#fff);color:var(--foreground,#111);font-size:12px;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.08);white-space:nowrap}
.mjp-translate-btn:hover:not(:disabled){border-color:#a78bfa;color:#7c3aed}
.mjp-translate-btn:disabled{opacity:.45;cursor:not-allowed}
.mjp-agent-chips{display:flex;gap:6px;flex:none}
.mjp-mutex-hint{margin-top:4px;font-size:11px;color:#d97706}
.mjp-polish-pop{position:absolute;right:8px;bottom:42px;width:280px;padding:10px;border-radius:10px;border:1px solid var(--border,#e5e7eb);background:var(--card,#fff);box-shadow:0 8px 28px rgba(0,0,0,.16);z-index:7;display:flex;flex-direction:column;gap:6px}
.mjp-polish-title{font-size:12px;font-weight:600}
.mjp-polish-input{width:100%;border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:6px 8px;font-size:12px;resize:vertical;min-height:56px;background:transparent;color:inherit}
.mjp-polish-input:focus{outline:none;border-color:#a78bfa}
.mjp-polish-acts{display:flex;gap:6px;justify-content:flex-end}
.mjp-polish-btn{display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:999px;border:1px solid #7c3aed;background:#7c3aed;color:#fff;font-size:12px;cursor:pointer}
.mjp-polish-btn:hover:not(:disabled){background:#6d28d9}
.mjp-polish-btn:disabled{opacity:.5;cursor:not-allowed}
.mjp-polish-btn.is-ghost{background:transparent;color:inherit;border-color:var(--border,#e5e7eb)}
.mjp-ar-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(62px,1fr));gap:6px}
.mjp-ar-item{display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 4px 5px;border:1px solid var(--border,#e5e7eb);border-radius:8px;background:var(--card,#fff);cursor:pointer;color:var(--muted-foreground,#666)}
.mjp-ar-item:hover:not(:disabled){border-color:#a78bfa;color:var(--foreground,#333)}
.mjp-ar-item.is-on{border-color:#7c3aed;background:#7c3aed;color:#fff}
.mjp-ar-item:disabled{opacity:.45;cursor:not-allowed}
.mjp-ar-svg{display:block;flex:none}
.mjp-ar-label{font-size:10.5px;font-weight:600;font-family:ui-monospace,Menlo,Consolas,monospace}
.mjp-chip{padding:3px 10px;border-radius:999px;border:1px solid var(--border,#d4d4d8);background:transparent;font-size:12px;cursor:pointer;color:inherit}
.mjp-chip:hover{border-color:var(--primary,#333)}
.mjp-chip.is-selected{background:var(--primary,#333);color:var(--primary-foreground,#fff);border-color:var(--primary,#333)}
.mjp-num-row{display:flex;align-items:center;gap:8px}
.mjp-num-range{flex:1;min-width:0}
.mjp-num-value{flex:none;min-width:38px;text-align:center;padding:3px 7px;border-radius:6px;border:1px solid transparent;background:var(--accent,#f4f4f5);font-size:11.5px;font-weight:600;font-family:ui-monospace,Menlo,Consolas,monospace;cursor:pointer;color:inherit}
.mjp-num-value:hover:not(:disabled){border-color:#c4b5fd}
.mjp-num-value:disabled{cursor:default}
.mjp-num-value.is-default{color:var(--muted-foreground,#888);font-weight:400}
.mjp-radio{display:flex;flex-wrap:wrap;gap:6px}
.mjp-radio-item{padding:5px 11px;border-radius:8px;border:1px solid var(--border,#e5e7eb);background:var(--card,#fff);font-size:12px;cursor:pointer;color:inherit}
.mjp-radio-item:hover:not(:disabled){border-color:#a78bfa;background:rgba(124,58,237,.05)}
.mjp-radio-item.is-on{background:#7c3aed;color:#fff;border-color:#7c3aed}
.mjp-radio-item:disabled{opacity:.45;cursor:not-allowed}
.mjp-tg-row{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:40px;padding:6px 10px;border:1px solid var(--border,#e5e7eb);border-radius:8px;background:var(--card,#fff);cursor:pointer;font-size:12px;font-weight:500;color:inherit;text-align:left}
.mjp-tg-row:hover:not(:disabled){border-color:#a78bfa}
.mjp-tg-row:disabled{opacity:.5;cursor:not-allowed}
.mjp-tg-row.is-on{border-color:#7c3aed;background:rgba(124,58,237,.05)}
.mjp-tg-label{display:flex;align-items:center;gap:6px;min-width:0}
.mjp-tg-track{flex:none;width:34px;height:19px;border-radius:999px;background:#d4d4d8;position:relative;transition:background .15s}
.mjp-tg-row.is-on .mjp-tg-track{background:#7c3aed}
.mjp-tg-thumb{position:absolute;top:2px;left:2px;width:15px;height:15px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2);transition:left .15s}
.mjp-tg-row.is-on .mjp-tg-thumb{left:17px}
.mjp-seed-row{display:flex;gap:6px;align-items:center}
.mjp-seed-row>*:first-child{flex:1;min-width:0}
.mjp-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:6px;border:1px solid var(--border,#d4d4d8);background:transparent;cursor:pointer;color:inherit;flex:none}
.mjp-icon-btn:hover:not(:disabled){background:var(--accent,#f4f4f5)}
.mjp-icon-btn:disabled{opacity:.45;cursor:not-allowed}
.mjp-icon-btn.is-fav{color:#f59e0b}
.mjp-select{font-size:12px}
/* 参考图三列条带（Attach to prompt / Style reference / Image Prompts） */
.mjp-refstrip{display:flex;gap:8px;flex-wrap:wrap;position:relative}
.mjp-refcol{flex:1 1 180px;min-width:170px;border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:7px 8px 6px;display:flex;flex-direction:column;gap:6px;background:var(--card,#fff)}
.mjp-refcol-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.mjp-refcol-title{font-size:11.5px;font-weight:600;color:var(--foreground,#333);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mjp-refcol-url{display:inline-flex;align-items:center;gap:3px;border:none;background:transparent;color:var(--muted-foreground,#888);font-size:10.5px;cursor:pointer;padding:2px 5px;border-radius:6px}
.mjp-refcol-url:hover{color:#7c3aed;background:#f5f3ff}
.mjp-refcol-urlrow{display:flex;gap:5px}
.mjp-refthumbs{display:flex;flex-wrap:nowrap;overflow-x:auto;gap:5px;align-items:center;scrollbar-width:thin}
.mjp-refthumb{position:relative;width:44px;height:44px;border-radius:7px;border:1px solid var(--border,#e5e7eb);background:var(--muted,#f4f4f5);overflow:hidden;cursor:pointer;padding:0;display:flex;align-items:center;justify-content:center;color:var(--muted-foreground,#888);flex:none}
.mjp-refthumb img{width:100%;height:100%;object-fit:contain;display:block}
.mjp-refthumb.is-on{border-color:#7c3aed;box-shadow:0 0 0 2px rgba(124,58,237,.25)}
.mjp-refthumb.is-busy{opacity:.7}
.mjp-refdot{position:absolute;right:2px;bottom:2px;width:10px;height:10px;border-radius:50%;border:1.5px solid #fff;display:flex;align-items:center;justify-content:center}
.mjp-refdot.is-ok{background:#22c55e}
.mjp-refdot.is-wait{background:#f59e0b}
.mjp-refdot.is-busy{background:#fff;color:#7c3aed}
.mjp-refdrop{flex:1 1 44px;min-width:44px;display:flex;overflow:hidden}
.mjp-refdrop .mjp-fu-shell{flex:1;width:100%;height:100%}
.mjp-fu-shell>div:not(:first-child){display:none!important}
.mjp-fu-shell>div{width:100%;height:100%}
.mjp-refdrop .group{display:none!important}
.mjp-refdrop p{display:none!important}
.mjp-refdrop>div,.mjp-refdrop form,.mjp-refdrop .file-upload{width:100%}
.mjp-refdrop{flex:0 0 44px;width:44px;height:44px;display:flex;overflow:hidden}
.mjp-refdrop .border-dashed{width:100%;height:100%;padding:0;flex-direction:column;justify-content:center;gap:0;border-radius:7px}
.mjp-refdrop .border-dashed svg{width:15px;height:15px;flex:none;margin:0}
.mjp-refcol-foot{display:flex;align-items:center;justify-content:space-between;gap:6px}
.mjp-refcol-convert{display:inline-flex;align-items:center;gap:3px;border:1px solid var(--border,#e5e7eb);background:transparent;border-radius:6px;font-size:10.5px;padding:2px 7px;cursor:pointer;color:#7c3aed}
.mjp-refcol-convert:hover{background:#f5f3ff}
.mjp-refstrip-uploading{flex-basis:100%;font-size:11px;color:#7c3aed}
.mjp-refstrip-error{flex-basis:100%;font-size:12px;color:#dc2626;background:#fee2e2;border-radius:6px;padding:5px 9px}
.mjp-badge-ok{background:#dcfce7;color:#166534}
.mjp-badge-wait{background:#fef9c3;color:#854d0e}
.mjp-muted{color:var(--muted-foreground,#888);font-size:11px}
.mjp-error{font-size:12px;color:#dc2626;background:#fee2e2;border-radius:6px;padding:6px 10px}
/* 参考图缩略图 popover（强度等选项） */
.mjp-refpop{width:min(320px,90vw);display:flex;flex-direction:column;gap:10px}
.mjp-refpop-head{display:flex;gap:10px;align-items:center}
.mjp-refpop-preview{width:56px;height:56px;border-radius:8px;background:var(--muted,#f4f4f5);display:flex;align-items:center;justify-content:center;overflow:hidden;color:var(--muted-foreground,#888);flex:none}
.mjp-refpop-preview img{width:100%;height:100%;object-fit:contain;background:#0f172a}
.mjp-refpop-meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.mjp-refpop-name{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mjp-refpop-row{display:flex;flex-direction:column;gap:5px}
.mjp-refpop-label{font-size:11.5px;font-weight:600}
.mjp-refpop-ctrl{display:flex;align-items:center;gap:8px}
.mjp-refpop-ctrl>div:first-child{flex:1}
.mjp-refpop-val{font-size:11.5px;font-variant-numeric:tabular-nums;min-width:30px;text-align:right;color:#7c3aed;font-weight:600}
.mjp-refpop-chips{display:flex;gap:5px;flex-wrap:wrap}
.mjp-refpop-actions{display:flex;gap:6px;border-top:1px solid var(--border,#e5e7eb);padding-top:9px}
.mjp-refpop-act{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--border,#e5e7eb);background:transparent;border-radius:7px;font-size:11.5px;padding:4px 9px;cursor:pointer}
.mjp-refpop-act:hover{background:var(--muted,#f4f4f5)}
.mjp-refpop-act.is-danger{color:#dc2626;border-color:#fecaca}
.mjp-refpop-act.is-danger:hover{background:#fee2e2}
.mjp-preview-card{padding:12px;border-bottom:1px solid var(--border,#e5e7eb);display:flex;flex-direction:column;gap:8px;flex:none}
.mjp-preview-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.mjp-preview-title{font-size:13px;font-weight:600}
.mjp-copy-btn{flex:none}
.mjp-copy-group{position:relative;display:flex;flex:none}
.mjp-copy-group .mjp-copy-btn{border-top-right-radius:0;border-bottom-right-radius:0}
.mjp-copy-dd{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;border:1px solid var(--border,#e5e7eb);border-left:none;border-top-right-radius:calc(var(--radius,6px) - 1px);border-bottom-right-radius:calc(var(--radius,6px) - 1px);background:var(--secondary,#f4f4f5);color:var(--muted-foreground,#71717a);cursor:pointer}
.mjp-copy-dd:hover:not(:disabled){color:var(--foreground,#18181b)}
.mjp-copy-dd:disabled{opacity:.5;cursor:not-allowed}
.mjp-copy-dd svg{transition:transform .12s}
.mjp-copy-group[data-open] .mjp-copy-dd svg{transform:rotate(180deg)}
.mjp-copy-mask{position:fixed;inset:0;z-index:40}
.mjp-copy-pop{position:absolute;top:calc(100% + 6px);right:0;z-index:41;min-width:190px;display:flex;flex-direction:column;gap:2px;padding:4px;border:1px solid var(--border,#e5e7eb);border-radius:10px;background:var(--popover,#fff);color:var(--popover-foreground,#18181b);box-shadow:0 8px 24px rgba(0,0,0,.14)}
.mjp-copy-opt{display:flex;flex-direction:column;gap:1px;align-items:flex-start;padding:7px 10px;border:none;border-radius:7px;background:none;text-align:left;cursor:pointer}
.mjp-copy-opt:hover{background:var(--accent,#f4f4f5)}
.mjp-copy-opt.is-on{background:rgba(124,58,237,.08);box-shadow:inset 0 0 0 1px rgba(124,58,237,.35)}
.mjp-copy-opt-name{font-size:12.5px;font-weight:600;color:var(--foreground,#18181b)}
.mjp-copy-opt.is-on .mjp-copy-opt-name{color:#7c3aed}
.mjp-copy-opt-desc{font-size:11px;color:var(--muted-foreground,#a1a1aa)}
.mjp-preview{margin:0;max-height:180px;overflow:auto;font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-all;background:var(--muted,#f4f4f5);border-radius:8px;padding:10px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;user-select:text;-webkit-user-select:text;cursor:text}
.mjp-preview .mjp-arg{border-radius:4px;padding:1px 4px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.mjp-preview .mjp-arg-model{background:rgba(37,99,235,.16)}
.mjp-preview .mjp-arg-frame{background:rgba(13,148,136,.18)}
.mjp-preview .mjp-arg-style{background:rgba(217,119,6,.18)}
.mjp-preview .mjp-arg-ref{background:rgba(124,58,237,.18)}
.mjp-preview .mjp-arg-misc{background:rgba(225,29,72,.14)}
.mjp-tabs{flex:1;display:flex;flex-direction:column;min-height:0}
.mjp-tabs-row{display:flex;align-items:center;justify-content:space-between;padding:8px 12px 0}
.mjp-tab-content{flex:1;min-height:0;overflow-y:auto;padding:8px 12px 16px;display:flex;flex-direction:column;gap:6px;margin:0}
.mjp-hist-toolbar{display:flex;align-items:center;justify-content:space-between}
.mjp-hist-item{border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:8px;background:var(--card,#fff)}
.mjp-hist-main{min-width:0;display:flex;flex-direction:column;gap:4px}
.mjp-hist-prompt{font-size:12px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer;word-break:break-all}
.mjp-hist-prompt:hover{text-decoration:underline}
.mjp-hist-chips{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.mjp-chip-badge{font-size:10px;font-weight:400;font-family:ui-monospace,Menlo,Consolas,monospace}
.mjp-hist-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px}
.mjp-hist-time{font-size:10px;color:var(--muted-foreground,#888);flex:none}
.mjp-hist-actions{display:flex;gap:2px;flex:none}
/* 历史详情对话框（左右双栏，文本可选中复制） */
.mjp-hist-dialog .mjp-hist-dlg-time{font-size:11px;color:var(--muted-foreground,#888);font-weight:400}
.mjp-hist-cols{display:flex;gap:14px;align-items:stretch}
.mjp-hist-col{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.mjp-hist-col:first-child{flex:1.2}
.mjp-hist-col-title{font-size:11px;font-weight:600;color:var(--muted-foreground,#888)}
.mjp-hist-full{margin:0;padding:10px 12px;border-radius:8px;background:var(--background-secondary,#f5f5f5);border:1px solid var(--border,#e5e7eb);font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-all;flex:1;min-height:180px;max-height:320px;overflow-y:auto;user-select:text;-webkit-user-select:text;cursor:text}
.mjp-detail-table{display:flex;flex-direction:column;gap:2px;flex:1;min-height:180px;max-height:320px;overflow-y:auto;padding-right:2px}
.mjp-detail-row{display:flex;gap:10px;font-size:12px;line-height:1.5;padding:4px 22px 4px 0;border-bottom:1px dashed var(--border,#eee);position:relative;align-items:flex-start}
.mjp-detail-row:last-child{border-bottom:none}
.mjp-detail-k{flex:none;width:96px;color:var(--muted-foreground,#888)}
.mjp-detail-v{flex:1;min-width:0;word-break:break-all;white-space:pre-wrap;user-select:text;-webkit-user-select:text;cursor:text}
.mjp-detail-apply{position:absolute;right:0;top:3px;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:5px;border:none;background:transparent;color:var(--muted-foreground,#888);cursor:pointer;opacity:0;transition:opacity .12s}
.mjp-detail-row:hover .mjp-detail-apply,.mjp-detail-apply:focus-visible{opacity:1}
.mjp-detail-apply:hover{background:rgba(124,58,237,.12);color:#7c3aed}
.mjp-hist-dlg-foot{gap:8px}
/* 媒体 tab：历史图片网格 */
.mjp-media-scroll{max-height:calc(100vh - 320px);overflow-y:auto;padding:2px}
.mjp-media-wrap{display:flex;flex-direction:column;gap:6px}
.mjp-media-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none}
.mjp-media-count{font-size:11px;color:var(--muted-foreground,#888)}
.mjp-media-clear{flex:none;font-size:11px;padding:3px 10px;border-radius:999px;border:1px solid var(--border,#e5e7eb);background:transparent;color:var(--muted-foreground,#888);cursor:pointer}
.mjp-media-clear:hover{border-color:#dc2626;color:#dc2626}
.mjp-media-item{position:relative;height:100%;min-height:0;border-radius:8px;overflow:hidden;border:1px solid var(--border,#e5e7eb);background:var(--muted,#f4f4f5);cursor:zoom-in}
.mjp-media-item img{width:100%;height:100%;object-fit:cover;display:block}
.mjp-media-del{position:absolute;top:5px;right:5px;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:6px;border:none;background:rgba(17,17,17,.72);color:#fff;cursor:pointer;opacity:0;transition:opacity .12s;z-index:3}
.mjp-media-item:hover .mjp-media-del,.mjp-media-del:focus-visible{opacity:1}
.mjp-media-del:hover{background:#dc2626}
.mjp-media-item.is-menu{cursor:default}
.mjp-media-act{position:absolute;right:5px;bottom:5px;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;border:none;background:rgba(17,17,17,.72);color:#fff;cursor:pointer;opacity:0;transition:opacity .12s}
.mjp-media-item:hover .mjp-media-act,.mjp-media-act:focus-visible{opacity:1}
.mjp-media-act:hover{background:#7c3aed}
.mjp-media-mask{position:fixed;inset:0;z-index:1}
.mjp-media-menu{position:absolute;right:5px;bottom:32px;z-index:2;display:flex;flex-direction:column;min-width:132px;padding:4px;border-radius:8px;background:var(--card,#fff);border:1px solid var(--border,#e5e7eb);box-shadow:0 6px 20px rgba(0,0,0,.16)}
.mjp-media-menu-title{font-size:10px;color:var(--muted-foreground,#888);padding:2px 8px 4px}
.mjp-media-opt{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px;text-align:left;padding:6px 8px;border:none;background:transparent;border-radius:6px;cursor:pointer;color:var(--foreground,#111)}
.mjp-media-opt:hover{background:rgba(124,58,237,.1);color:#7c3aed}
.mjp-media-opt.is-cur{font-weight:600}
.mjp-media-cur{font-size:10px;color:var(--muted-foreground,#888);font-weight:400}
@media (max-width:640px){.mjp-hist-cols{flex-direction:column}.mjp-hist-col{min-height:0}.mjp-hist-full,.mjp-detail-table{min-height:100px;max-height:200px}}
.mjp-empty{font-size:12px;color:var(--muted-foreground,#888);padding:18px 8px;text-align:center}
.mjp-toast{position:fixed;top:14px;right:16px;z-index:60;padding:8px 14px;border-radius:8px;font-size:12px;box-shadow:0 4px 16px rgba(0,0,0,.14);background:#111;color:#fff;max-width:340px}
.mjp-toast.is-err{background:#dc2626}
.mjp-spin{animation:mjp-spin 1s linear infinite}
@keyframes mjp-spin{to{transform:rotate(360deg)}}
.mjp-dlg-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 0}
.mjp-dlg-name{font-size:13px;font-weight:500;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* ---------- 风格预设（表单内入口 + 已选 chips） ---------- */
.mjp-sel-thumbs{display:flex;flex-wrap:nowrap;overflow-x:auto;gap:8px;align-items:stretch;scrollbar-width:thin}
.mjp-sel-th{position:relative;flex:0 0 88px;border:1px solid var(--border,#e5e7eb);border-radius:9px;overflow:hidden;background:var(--card,#fff);transition:border-color .12s}
.mjp-sel-th:hover{border-color:#7c3aed}
.mjp-sel-th-img{height:56px;background:linear-gradient(135deg,#ede9fe,#fae8ff 55%,#fef3c7);display:flex;align-items:center;justify-content:center;color:var(--muted-foreground,#888);font-size:17px}
.mjp-sel-th-img img{width:100%;height:100%;object-fit:contain;display:block}
.mjp-sel-th-name{font-size:10.5px;font-weight:500;padding:3px 6px 5px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.mjp-sel-add{position:relative;flex:0 0 88px;border:1px dashed #c4b5fd;border-radius:9px;background:transparent;color:#7c3aed;cursor:pointer;display:flex;flex-direction:column;overflow:hidden;padding:0}
.mjp-sel-add:hover{background:#f5f3ff}
.mjp-sel-add:disabled{opacity:.5;cursor:not-allowed}
.mjp-sel-add-img{height:56px;background:linear-gradient(135deg,#f5f3ff,#fdf4ff);display:flex;align-items:center;justify-content:center}
.mjp-sel-add-name{font-size:10.5px;font-weight:500;padding:3px 6px 5px;line-height:1.25;text-align:center}
.mjp-sel-add-n{position:absolute;top:3px;right:3px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#7c3aed;color:#fff;font-size:10px;font-weight:600;line-height:16px;text-align:center;z-index:2}
.mjp-sel-x{position:absolute;top:3px;right:3px;width:17px;height:17px;border-radius:50%;border:none;background:rgba(17,24,39,.6);color:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;z-index:2}
.mjp-sel-x:hover{background:#dc2626}
.mjp-sel-x:disabled{opacity:.4;cursor:not-allowed}

.mjp-vars{display:flex;flex-direction:column;gap:8px;margin-top:2px;padding:10px 12px;border:1px dashed #c4b5fd;border-radius:10px;background:rgba(124,58,237,.04)}
.mjp-vars-title{font-size:11.5px;color:#6d28d9;font-weight:600}
.mjp-vars-grid{display:grid;grid-template-columns:1fr;gap:8px}
.mjp-var-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.mjp-var-name{font-size:11px;color:#7c3aed;font-weight:600;font-family:ui-monospace,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mjp-var-input{width:100%;min-height:52px;resize:vertical;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.45}

/* ---------- 风格预设库弹窗 ---------- */
.mjp-style-dialog{max-width:min(1080px,94vw);width:min(1080px,94vw);height:min(760px,88vh);display:flex;flex-direction:column;gap:10px;padding:16px 18px}
.mjp-style-title{display:flex;align-items:center;gap:8px;font-size:15px}
.mjp-style-sub{font-size:11.5px;font-weight:400;color:var(--muted-foreground,#888)}
.mjp-style-bar{display:flex;align-items:center;gap:6px;flex:none}
.mjp-abs-left{position:absolute;left:8px;top:50%;transform:translateY(-50%);color:var(--muted-foreground,#888)}
.mjp-style-cats{display:flex;flex-wrap:wrap;gap:6px;flex:none}
.mjp-chip{padding:3px 10px;border-radius:999px;border:1px solid var(--border,#e5e7eb);background:transparent;color:var(--foreground,#444);font-size:12px;cursor:pointer}
.mjp-chip:disabled{opacity:.38;cursor:not-allowed}
.mjp-chip:hover{background:var(--accent,#f4f4f5)}
.mjp-chip.is-on{background:#7c3aed;color:#fff;border-color:#7c3aed}
.mjp-style-scroll{flex:1;min-height:0;overflow-y:auto;padding:2px 4px 10px}
.mjp-style-masonry{margin:0 auto}
.mjp-style-card{height:100%;display:flex;flex-direction:column;border:1px solid var(--border,#e5e7eb);border-radius:10px;overflow:hidden;cursor:pointer;background:var(--card,#fff);transition:border-color .12s,box-shadow .12s}
.mjp-style-card:hover{border-color:#a78bfa;box-shadow:0 2px 10px rgba(124,58,237,.12)}
.mjp-style-card.is-on{border-color:#7c3aed;box-shadow:0 0 0 2px rgba(124,58,237,.28)}
.mjp-style-thumb{position:relative;flex:1;min-height:0;background:linear-gradient(135deg,#ede9fe,#fae8ff 55%,#fef3c7);overflow:hidden}
.mjp-style-thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}
.mjp-style-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:800;color:rgba(124,58,237,.4)}
.mjp-style-check{position:absolute;top:6px;right:6px;width:20px;height:20px;border-radius:50%;background:#7c3aed;color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.25)}
.mjp-style-meta{display:flex;align-items:center;gap:4px;padding:6px 7px;flex:none}
.mjp-style-name{flex:1;min-width:0;font-size:11.5px;line-height:1.3;color:var(--foreground,#333);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.mjp-style-badge{flex:none;font-size:9.5px;padding:1px 5px;max-height:16px}
.mjp-style-copy{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border:none;border-radius:5px;background:transparent;color:var(--muted-foreground,#888);cursor:pointer}
.mjp-style-copy:hover{background:var(--accent,#f4f4f5);color:var(--foreground,#333)}
.mjp-style-more{font-size:12px;color:var(--muted-foreground,#888)}
.mjp-style-footer{display:flex;align-items:center;justify-content:space-between;gap:10px;flex:none;padding-top:8px;border-top:1px solid var(--border,#e5e7eb)}
.mjp-style-count{font-size:12px;color:var(--muted-foreground,#888)}
.mjp-style-empty{padding:40px 0;text-align:center;font-size:13px;color:var(--muted-foreground,#888)}
.mjp-style-toast{position:absolute;bottom:64px;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:999px;background:#111;color:#fff;font-size:12px;pointer-events:none}
`;

// 参考图序列化：剥离 File 对象与 dataURL 缩略，历史/草稿均可安全落盘
function persistableReferences(references) {
  return (references || [])
    .filter((r) => r && r.id)
    .map((r) => ({
      id: r.id, kind: r.kind, name: r.name || '', path: r.path || '', httpPath: r.httpPath || '',
      thumbPath: r.thumbPath || '', thumbHttpPath: r.thumbHttpPath || '',
      preview: '', publicUrl: r.publicUrl || '', use: r.use || 'image',
    }));
}

// 为参考图生成服务端缩略图（sharp，fit:inside 保持原比例，width 320）。
// 成功的条目同步回 state（条带立即用上），失败静默容忍（继续用原图）。
async function ensureReferenceThumbs(references, setReferences, AS) {
  if (typeof AS?.generateThumbnail !== 'function') return references;
  const jobs = [];
  const next = references.map((r) => {
    const src = r?.publicUrl || r?.httpPath || '';
    if (!src || !/^https?:\/\//i.test(src) || r.thumbHttpPath) return r;
    jobs.push(1);
    const p = AS.generateThumbnail({
      url: src,
      target: `thumbs/mj-${hashUrl(src)}.jpg`,
      width: 320,
      fit: 'inside',
    }).then((t) => ({ ...r, thumbPath: t.path || '', thumbHttpPath: t.httpUrl || '' }))
      .catch(() => r);
    return p;
  });
  if (!jobs.length) return references;
  const settled = await Promise.all(next);
  setReferences(settled);
  return settled;
}

function loadDraft(AS) {
  try {
    const draft = AS.getUserSetting?.(DRAFT_KEY);
    if (!draft || typeof draft !== 'object') return null;
    const form = { ...DEFAULT_FORM, ...(draft.form || {}) };
    const references = Array.isArray(draft.references)
      ? draft.references.filter((r) => r && r.id).map((r) => ({ ...r, preview: r.preview || '' }))
      : [];
    return { form, references };
  } catch { return null; }
}

export default function App() {
  const AS = window.AgentSpaces;
  const { history, settings, saveSettings } = useConfigData();

  const [form, setForm] = React.useState(() => loadDraft(AS)?.form || { ...DEFAULT_FORM });
  const [references, setReferences] = React.useState(() => loadDraft(AS)?.references || []);
  const [copyState, setCopyState] = React.useState(null);
  const [translating, setTranslating] = React.useState(false);
  const [polishing, setPolishing] = React.useState(false);
  // 复制模式：plain=纯文本 / mj=前缀 /imagine prompt:（偏好持久化）
  const [copyMode, setCopyMode] = React.useState(() => {
    try { return AS.getUserSetting('mjPromptCopyMode', 'plain') === 'mj' ? 'mj' : 'plain'; } catch { return 'plain'; }
  });
  function chooseCopyMode(mode) {
    setCopyMode(mode);
    try { AS.saveUserSettings({ mjPromptCopyMode: mode }); } catch { /* noop */ }
    if (prompt) handleCopyMain(mode);
  }
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [stylesOpen, setStylesOpen] = React.useState(false);
  const [pickingWf, setPickingWf] = React.useState(false);
  const [toast, setToast] = React.useState(null);

  const workflowId = settings.uploadWorkflowId || DEFAULT_UPLOAD_WORKFLOW_ID;
  const prompt = React.useMemo(() => buildPrompt(form, references), [form, references]);

  const showToast = (text, isErr) => {
    setToast({ text, isErr });
    setTimeout(() => setToast(null), 3000);
  };

  // 草稿自动保存（防抖 800ms），同时快照当前表单给 agent 的 get_form_state 读取
  React.useEffect(() => {
    const t = setTimeout(() => {
      try {
        AS.saveUserSettings?.({ [DRAFT_KEY]: { form, references: persistableReferences(references) } });
        AS.invokeService?.('save_current_form', { form }).catch(() => {});
      } catch { /* 忽略 */ }
    }, 800);
    return () => clearTimeout(t);
  }, [form, references]);

  function updateForm(patch) { setForm((f) => ({ ...f, ...patch })); }

  // ====== Agent 事件：api.js 的 apply_form 通过 broadcast 指挥表单 ======
  React.useEffect(() => {
    if (!AS?.onTaskEvent) return undefined;
    const unsubscribe = AS.onTaskEvent((event, data) => {
      if (event !== 'miniApp.applyForm') return;
      const patch = (data && typeof data === 'object' && data.patch) || {};
      const next = {};
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'styles') {
          const arr = Array.isArray(v) ? v : [];
          const full = arr
            .map((s) => (s && typeof s === 'object' ? s.name : s))
            .map((name) => STYLE_PRESETS.find((p) => p.name === name))
            .filter(Boolean);
          if (full.length) next.styles = full;
        } else if (k === 'vars') {
          // 模板变量表 {名: 值}：过滤为纯字符串 map 后合并进当前表（保留未提及的变量）
          const raw = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
          const clean = {};
          for (const [vk, vv] of Object.entries(raw)) {
            if (/^[A-Za-z_][\w-]*$/.test(vk)) clean[vk] = String(vv ?? '');
          }
          if (Object.keys(clean).length) {
            setForm((f) => ({ ...f, vars: { ...(f.vars && typeof f.vars === 'object' ? f.vars : {}), ...clean } }));
          }
        } else if (typeof v === 'string' || typeof v === 'boolean') {
          next[k] = v;
        }
      }
      if (Object.keys(next).length) setForm((f) => ({ ...f, ...next }));
      const refs = Array.isArray(data.references) ? data.references.slice(0, 8) : [];
      if (refs.length) {
        setReferences((rs) => [...rs, ...refs.map((r, i) => ({
          id: `ag-${data.ts || Date.now()}-${i}`,
          kind: 'url',
          name: r.name || '参考图',
          path: '',
          httpPath: '',
          preview: '',
          publicUrl: r.publicUrl || '',
          use: r.use || 'sref',
          converting: false,
        }))]);
      }
      showToast('AI 已应用到表单');
    });
    return unsubscribe;
  }, []);

  function resetAll() {
    setForm({ ...DEFAULT_FORM });
    setReferences([]);
    showToast('已重置表单');
  }

  // AI 翻译：经宿主 chatAgent（agent SSE）把主体描述翻成英文提示词，流式回填输入框
  const translateAgentId = settings.translateAgentId === 'prompt-butler' ? 'prompt-butler' : 'translator';
  async function handleTranslate() {
    const text = (form.prompt || '').trim();
    if (!text) { showToast('请先输入提示词主体'); return; }
    if (translating) return;
    if (typeof AS?.chatAgent !== 'function') { showToast('当前宿主不支持 chatAgent，请更新平台前端后重试', true); return; }
    setTranslating(true);
    let acc = '';
    try {
      await AS.chatAgent(translateAgentId, text, {
        sessionId: `mj-translate-${Date.now()}`,
        onEvent: (ev) => {
          if (ev.type === 'text' && ev.text) { acc += ev.text; updateForm({ prompt: acc }); }
        },
      });
      showToast(acc ? '翻译完成' : '翻译未返回内容', !acc);
    } catch (e) {
      showToast(`翻译失败：${e?.message || e}`, true);
    } finally {
      setTranslating(false);
    }
  }

  // AI 润色：按修改意见经润色 Agent（SSE）改写当前提示词，流式回填输入框
  async function handlePolish(opinion) {
    const text = (form.prompt || '').trim();
    if (!text) { showToast('请先输入提示词主体'); return; }
    if (polishing || translating) return;
    if (typeof AS?.chatAgent !== 'function') { showToast('当前宿主不支持 chatAgent，请更新平台前端后重试', true); return; }
    setPolishing(true);
    let acc = '';
    try {
      const message = `请按修改意见润色下面的 Midjourney 提示词，直接输出润色后的完整英文提示词，不要解释：\n修改意见：${opinion}\n当前提示词：${text}`;
      await AS.chatAgent('polisher', message, {
        sessionId: `mj-polish-${Date.now()}`,
        onEvent: (ev) => {
          if (ev.type === 'text' && ev.text) { acc += ev.text; updateForm({ prompt: acc }); }
        },
      });
      showToast(acc ? '润色完成' : '润色未返回内容', !acc);
    } catch (e) {
      showToast(`润色失败：${e?.message || e}`, true);
    } finally {
      setPolishing(false);
    }
  }

  async function pickWorkflow() {
    setPickingWf(true);
    try {
      const wf = await AS.openWorkflowListDialog?.();
      if (wf?.id) saveSettings({ uploadWorkflowId: wf.id, uploadWorkflowName: wf.name || wf.id });
    } catch (e) {
      showToast(`选择工作流失败：${e?.message || e}`, true);
    } finally {
      setPickingWf(false);
    }
  }

  function needWorkflow() {
    showToast('请先在设置中选择转存工作流', true);
    setSettingsOpen(true);
  }

  async function copyText(value) {
    setCopyState('pending');
    try {
      await AS.copyText(value);
      setCopyState('done');
      setTimeout(() => setCopyState(null), 1500);
      return true;
    } catch (e) {
      setCopyState(null);
      showToast(`复制失败：${e?.message || e}`, true);
      return false;
    }
  }

  // 主复制：宿主剪贴板 + 落历史（服务端 configs，跨端同步）。历史存本体，复制时按模式加前缀。
  // 入库前为参考图补生成缩略图（媒体列表用缩略图展示，原图仅留双击画廊）
  async function handleCopyMain(modeOverride) {
    if (!prompt) return;
    const mode = modeOverride || copyMode;
    const full = mode === 'mj' ? `/imagine prompt: ${prompt}` : prompt;
    const ok = await copyText(full);
    if (!ok) return;
    const withThumbs = await ensureReferenceThumbs(references, setReferences, AS);
    AS.invokeService('add_history', {
      item: {
        id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        prompt,
        form,
        references: persistableReferences(withThumbs),
        createdAt: Date.now(),
        favorite: false,
      },
    });
  }

  // 历史条目 → 表单（local 条目恢复后无 File 对象，卡片仍可用 path/publicUrl 参与拼装）
  function applyEntry(entry) {
    if (!entry) return;
    setForm({ ...DEFAULT_FORM, ...(entry.form || {}) });
    setReferences(Array.isArray(entry.references) ? entry.references.map((r) => ({ ...r })) : []);
    showToast('已应用到表单');
  }

  // 历史详情对话框：快速应用单个参数（不关对话框，可连续应用多项）
  function applyField(entry, key, label) {
    const f = entry?.form || {};
    if (key === 'styles') {
      setForm((prev) => ({ ...prev, styles: Array.isArray(f.styles) ? f.styles.map((s) => ({ ...s })) : [] }));
    } else if (key === 'vars') {
      setForm((prev) => ({ ...prev, vars: { ...(prev.vars && typeof prev.vars === 'object' ? prev.vars : {}), ...(f.vars || {}) } }));
    } else if (key === 'references') {
      const refs = Array.isArray(entry.references) ? entry.references : [];
      setReferences((rs) => {
        const seen = new Set(rs.map((r) => r.publicUrl || r.id));
        return [...rs, ...refs.filter((r) => r?.publicUrl && !seen.has(r.publicUrl)).map((r) => ({ ...r }))];
      });
    } else if (key in f) {
      setForm((prev) => ({ ...prev, [key]: f[key] }));
    } else {
      return;
    }
    showToast(`已应用：${label || key}`);
  }

  // 媒体 tab：历史图片 → 按选定用途追加为参考图（URL 条目，无 File 对象）
  function addReferenceFromMedia(m, use) {
    if (!m?.url) return;
    setReferences((rs) => {
      if (rs.some((r) => r.publicUrl === m.url)) {
        showToast('该图片已在参考图列表中');
        return rs;
      }
      return [...rs, { id: `media-${Date.now()}`, kind: 'url', name: m.name || '', publicUrl: m.url, use }];
    });
    showToast(`已作为${use === 'image' ? '图片提示' : use === 'edit' ? '编辑参考' : '风格参考'}添加`);
  }

  // 风格预设：应用（存完整字段含缩略图路径，历史/草稿可完整还原）/ 移除 / 单独复制描述
  function applyStyles(presets) {
    updateForm({ styles: presets.map((p) => ({ name: p.name, prompt: p.prompt, template: p.template, section: p.section, thumb: p.thumb })) });
    showToast(`已应用 ${presets.length} 个风格`);
  }

  function removeStyle(name) {
    updateForm({ styles: (Array.isArray(form.styles) ? form.styles : []).filter((s) => s.name !== name) });
  }

  async function handleCopyStyle(preset) {
    try {
      await AS.copyText(preset.prompt);
      setCopyState('style-done');
      setTimeout(() => setCopyState(null), 1500);
    } catch (e) {
      showToast(`复制失败：${e?.message || e}`, true);
    }
  }

  return (
    <div className="mjp-app">
      <style>{CSS}</style>

      <div className="mjp-main">
        <div className="mjp-left">
          <div className="mjp-float-actions">
            <Button variant="ghost" size="sm" onClick={resetAll}><RotateCcw size={14} /> 重置</Button>
            <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}><Settings size={14} /> 设置</Button>
          </div>
          <ParamForm
            form={form}
            update={updateForm}
            onOpenStyles={() => setStylesOpen(true)}
            onRemoveStyle={removeStyle}
            translating={translating}
            onTranslate={handleTranslate}
            polishing={polishing}
            onPolish={handlePolish}
            references={references}
            onRefsChange={setReferences}
            workflowId={workflowId}
            onNeedWorkflow={needWorkflow}
          />
        </div>

        <SidePanel
          prompt={prompt}
          history={history}
          copyState={copyState}
          onCopyMain={handleCopyMain}
          copyMode={copyMode}
          onChooseCopyMode={chooseCopyMode}
          onCopy={copyText}
          onApply={applyEntry}
          onApplyField={applyField}
          onAddReference={addReferenceFromMedia}
          onRemoveMedia={(m) => { AS.invokeService('remove_media', { url: m?.url }); showToast('已删除媒体'); }}
          onClearMedia={() => { AS.invokeService('clear_media', {}); showToast('已清空全部媒体'); }}
          onToggleFavorite={(id) => AS.invokeService('toggle_favorite', { id })}
          onRemove={(id) => AS.invokeService('remove_history', { id })}
          onClear={() => AS.invokeService('clear_history', {})}
        />
      </div>

      <StylePresets
        open={stylesOpen}
        onOpenChange={setStylesOpen}
        selected={Array.isArray(form.styles) ? form.styles : []}
        onApply={applyStyles}
        onCopyStyle={handleCopyStyle}
        copyState={copyState}
      />

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>设置</DialogTitle></DialogHeader>
          <div className="mjp-dlg-row">
            <div style={{ minWidth: 0 }}>
              <div className="mjp-dlg-name" title={settings.uploadWorkflowName || '批量上传文件（默认）'}>
                转存工作流：{settings.uploadWorkflowName || '批量上传文件（默认）'}
              </div>
              <div className="mjp-muted">本地参考图经此工作流上传至公网（腾讯云 COS）</div>
            </div>
            <Button size="sm" variant="outline" disabled={pickingWf} onClick={pickWorkflow}>
              {pickingWf ? <Loader2 size={14} className="mjp-spin" /> : null} 选择工作流
            </Button>
          </div>
          <div className="mjp-dlg-row">
            <div style={{ minWidth: 0 }}>
              <div className="mjp-dlg-name">翻译 Agent：{translateAgentId === 'translator' ? '翻译助手 🌐' : '提示词管家 🪄'}</div>
              <div className="mjp-muted">主体输入框右下角「翻译」按钮使用的 Agent（SSE 流式回填）</div>
            </div>
            <div className="mjp-agent-chips">
              <button type="button" className={`mjp-chip${translateAgentId === 'translator' ? ' is-on' : ''}`} onClick={() => saveSettings({ translateAgentId: 'translator' })}>翻译助手</button>
              <button type="button" className={`mjp-chip${translateAgentId === 'prompt-butler' ? ' is-on' : ''}`} onClick={() => saveSettings({ translateAgentId: 'prompt-butler' })}>提示词管家</button>
            </div>
          </div>
          <DialogFooter>
            {settings.uploadWorkflowId ? (
              <Button size="sm" variant="ghost" onClick={() => saveSettings({ uploadWorkflowId: '', uploadWorkflowName: '' })}>
                恢复默认
              </Button>
            ) : null}
            <Button size="sm" onClick={() => setSettingsOpen(false)}>完成</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {toast ? <div className={`mjp-toast${toast.isErr ? ' is-err' : ''}`}>{toast.text}</div> : null}
    </div>
  );
}
