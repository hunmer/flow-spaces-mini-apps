// MJ 提示词工坊 主入口：表单 + 参考图 → 拼装预览 → 一键复制/历史/收藏
import ParamForm from './components/ParamForm';
import ReferenceImages from './components/ReferenceImages';
import SidePanel from './components/SidePanel';
import StylePresets from './components/StylePresets';
import { useConfigData } from './hooks/useConfigData';
import { DEFAULT_FORM, DEFAULT_SETTINGS, buildPrompt } from './utils/params';
import { DEFAULT_UPLOAD_WORKFLOW_ID } from './utils/upload';
import { STYLE_PRESETS } from './presets/stylePresets.js';

const {
  Button, Badge, Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  Settings, RotateCcw, ImagePlus, Loader2,
} = window.AgentSpacesUI;

const DRAFT_KEY = 'mjPromptDraft:v1';

const CSS = `
.mjp-app{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--background,#fff);color:var(--foreground,#111)}
.mjp-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px;border-bottom:1px solid var(--border,#e5e7eb);flex:none}
.mjp-brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px}
.mjp-main{display:flex;flex:1;min-height:0}
.mjp-left{flex:1;min-width:0;overflow-y:auto;padding:14px 16px 24px;display:flex;flex-direction:column;gap:12px}
.mjp-side{width:400px;flex:none;border-left:1px solid var(--border,#e5e7eb);display:flex;flex-direction:column;min-height:0;background:var(--muted,#fafafa)}
@media (max-width:960px){.mjp-main{flex-direction:column;overflow-y:auto}.mjp-left{overflow:visible}.mjp-side{width:auto;border-left:none;border-top:1px solid var(--border,#e5e7eb)}}
.mjp-form{display:flex;flex-direction:column;gap:16px}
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
.mjp-prompt-input{min-height:96px;font-size:13px;resize:vertical}
.mjp-ar-chips{display:flex;flex-wrap:wrap;gap:6px}
.mjp-chip{padding:3px 10px;border-radius:999px;border:1px solid var(--border,#d4d4d8);background:transparent;font-size:12px;cursor:pointer;color:inherit}
.mjp-chip:hover{border-color:var(--primary,#333)}
.mjp-chip.is-selected{background:var(--primary,#333);color:var(--primary-foreground,#fff);border-color:var(--primary,#333)}
.mjp-ar-custom{margin-top:6px}
.mjp-num-row{display:flex;align-items:center;gap:8px}
.mjp-num-range{flex:1;min-width:0}
.mjp-num-input{width:82px;flex:none}
.mjp-switch-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 2px}
.mjp-switch-label{font-size:12px;font-weight:500;display:flex;flex-direction:column;gap:2px}
.mjp-seed-row{display:flex;gap:6px;align-items:center}
.mjp-seed-row>*:first-child{flex:1;min-width:0}
.mjp-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:6px;border:1px solid var(--border,#d4d4d8);background:transparent;cursor:pointer;color:inherit;flex:none}
.mjp-icon-btn:hover:not(:disabled){background:var(--accent,#f4f4f5)}
.mjp-icon-btn:disabled{opacity:.45;cursor:not-allowed}
.mjp-icon-btn.is-fav{color:#f59e0b}
.mjp-select{font-size:12px}
.mjp-refs{display:flex;flex-direction:column;gap:10px}
.mjp-refs-add{display:flex;gap:6px}
.mjp-refs-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px}
.mjp-convert-btn{flex:none}
.mjp-ref-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:8px}
.mjp-ref-card{border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:6px;display:flex;flex-direction:column;gap:6px;background:var(--card,#fff)}
.mjp-ref-card.is-busy{opacity:.65}
.mjp-ref-thumb{position:relative;aspect-ratio:1;border-radius:6px;background:var(--muted,#f4f4f5);display:flex;align-items:center;justify-content:center;overflow:hidden;color:var(--muted-foreground,#888)}
.mjp-ref-thumb img{width:100%;height:100%;object-fit:cover}
.mjp-ref-remove{position:absolute;top:3px;right:3px;width:20px;height:20px;border-radius:50%;border:none;background:rgba(0,0,0,.55);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}
.mjp-ref-meta{display:flex;flex-direction:column;gap:3px;min-width:0}
.mjp-ref-name{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mjp-ref-foot{display:flex;gap:4px;align-items:center}
.mjp-ref-foot .mjp-select{flex:1;min-width:0}
.mjp-badge-ok{background:#dcfce7;color:#166534}
.mjp-badge-wait{background:#fef9c3;color:#854d0e}
.mjp-muted{color:var(--muted-foreground,#888);font-size:11px}
.mjp-error{font-size:12px;color:#dc2626;background:#fee2e2;border-radius:6px;padding:6px 10px}
.mjp-refs-empty{padding:6px 2px}
.mjp-preview-card{padding:12px;border-bottom:1px solid var(--border,#e5e7eb);display:flex;flex-direction:column;gap:8px;flex:none}
.mjp-preview-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.mjp-preview-title{font-size:13px;font-weight:600}
.mjp-copy-btn{flex:none}
.mjp-preview{margin:0;max-height:180px;overflow:auto;font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-all;background:var(--muted,#f4f4f5);border-radius:8px;padding:10px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.mjp-tabs{flex:1;display:flex;flex-direction:column;min-height:0}
.mjp-tabs-row{display:flex;align-items:center;justify-content:space-between;padding:8px 12px 0}
.mjp-tab-content{flex:1;min-height:0;overflow-y:auto;padding:8px 12px 16px;display:flex;flex-direction:column;gap:6px;margin:0}
.mjp-hist-toolbar{display:flex;align-items:center;justify-content:space-between}
.mjp-hist-item{display:flex;gap:8px;border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:8px;background:var(--card,#fff)}
.mjp-hist-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.mjp-hist-prompt{font-size:12px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer;word-break:break-all}
.mjp-hist-prompt:hover{text-decoration:underline}
.mjp-hist-chips{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.mjp-chip-badge{font-size:10px;font-weight:400;font-family:ui-monospace,Menlo,Consolas,monospace}
.mjp-hist-time{font-size:10px;color:var(--muted-foreground,#888);margin-left:auto}
.mjp-hist-actions{display:flex;flex-direction:column;gap:4px;flex:none}
.mjp-empty{font-size:12px;color:var(--muted-foreground,#888);padding:18px 8px;text-align:center}
.mjp-toast{position:fixed;top:14px;right:16px;z-index:60;padding:8px 14px;border-radius:8px;font-size:12px;box-shadow:0 4px 16px rgba(0,0,0,.14);background:#111;color:#fff;max-width:340px}
.mjp-toast.is-err{background:#dc2626}
.mjp-spin{animation:mjp-spin 1s linear infinite}
@keyframes mjp-spin{to{transform:rotate(360deg)}}
.mjp-dlg-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 0}
.mjp-dlg-name{font-size:13px;font-weight:500;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* ---------- 风格预设（表单内入口 + 已选 chips） ---------- */
.mjp-style-applied{display:flex;flex-wrap:wrap;gap:6px}
.mjp-style-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;font-size:12px;background:var(--secondary,#f4f4f5);color:var(--secondary-foreground,#333);border:1px solid var(--border,#e5e7eb);max-width:100%}
.mjp-style-chip-x{display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border-radius:50%;border:none;background:transparent;color:inherit;cursor:pointer;opacity:.55;flex:none}
.mjp-style-chip-x:hover{opacity:1;background:rgba(0,0,0,.08)}
.mjp-style-entry{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.mjp-style-entry-btn{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:8px;border:1px dashed var(--border,#d4d4d8);background:transparent;color:var(--foreground,#333);font-size:12.5px;cursor:pointer}
.mjp-style-entry-btn:hover{background:var(--accent,#f4f4f5)}
.mjp-style-entry-btn:disabled{opacity:.5;cursor:not-allowed}
.mjp-style-entry-n{display:inline-flex;align-items:center;justify-content:center;min-width:17px;height:17px;padding:0 5px;border-radius:999px;background:#7c3aed;color:#fff;font-size:10.5px;font-weight:600}
.mjp-vars{display:flex;flex-direction:column;gap:8px;margin-top:2px;padding:10px 12px;border:1px dashed #c4b5fd;border-radius:10px;background:rgba(124,58,237,.04)}
.mjp-vars-title{font-size:11.5px;color:#6d28d9;font-weight:600}
.mjp-vars-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px 12px}
.mjp-var-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.mjp-var-name{font-size:11px;color:#7c3aed;font-weight:600;font-family:ui-monospace,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* ---------- 风格预设库弹窗 ---------- */
.mjp-style-dialog{max-width:min(1080px,94vw);width:min(1080px,94vw);height:min(760px,88vh);display:flex;flex-direction:column;gap:10px;padding:16px 18px}
.mjp-style-title{display:flex;align-items:center;gap:8px;font-size:15px}
.mjp-style-sub{font-size:11.5px;font-weight:400;color:var(--muted-foreground,#888)}
.mjp-style-bar{display:flex;align-items:center;gap:6px;flex:none}
.mjp-abs-left{position:absolute;left:8px;top:50%;transform:translateY(-50%);color:var(--muted-foreground,#888)}
.mjp-style-cats{display:flex;flex-wrap:wrap;gap:6px;flex:none}
.mjp-chip{padding:3px 10px;border-radius:999px;border:1px solid var(--border,#e5e7eb);background:transparent;color:var(--foreground,#444);font-size:12px;cursor:pointer}
.mjp-chip:hover{background:var(--accent,#f4f4f5)}
.mjp-chip.is-on{background:#7c3aed;color:#fff;border-color:#7c3aed}
.mjp-style-scroll{flex:1;min-height:0;overflow-y:auto;padding:2px 4px 10px}
.mjp-style-masonry{margin:0 auto}
.mjp-style-card{height:100%;display:flex;flex-direction:column;border:1px solid var(--border,#e5e7eb);border-radius:10px;overflow:hidden;cursor:pointer;background:var(--card,#fff);transition:border-color .12s,box-shadow .12s}
.mjp-style-card:hover{border-color:#a78bfa;box-shadow:0 2px 10px rgba(124,58,237,.12)}
.mjp-style-card.is-on{border-color:#7c3aed;box-shadow:0 0 0 2px rgba(124,58,237,.28)}
.mjp-style-thumb{position:relative;flex:1;min-height:0;background:linear-gradient(135deg,#ede9fe,#fae8ff 55%,#fef3c7);overflow:hidden}
.mjp-style-thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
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
      preview: '', publicUrl: r.publicUrl || '', use: r.use || 'image',
    }));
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
      if (event !== 'mjApp.applyForm') return;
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

  // 主复制：宿主剪贴板 + 落历史（服务端 configs，跨端同步）
  async function handleCopyMain() {
    if (!prompt) return;
    const ok = await copyText(prompt);
    if (!ok) return;
    AS.invokeService('add_history', {
      item: {
        id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        prompt,
        form,
        references: persistableReferences(references),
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

  // 风格预设：应用（存 name+prompt，历史/草稿可完整还原）/ 移除 / 单独复制描述
  function applyStyles(presets) {
    updateForm({ styles: presets.map((p) => ({ name: p.name, prompt: p.prompt, template: p.template, section: p.section })) });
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

      <header className="mjp-header">
        <div className="mjp-brand">🪄 MJ 提示词工坊 <Badge variant="secondary">v1.0</Badge></div>
        <div style={{ display: 'flex', gap: 6 }}>
          <Button variant="ghost" size="sm" onClick={resetAll}><RotateCcw size={14} /> 重置</Button>
          <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}><Settings size={14} /> 设置</Button>
        </div>
      </header>

      <div className="mjp-main">
        <div className="mjp-left">
          <div className="mjp-section">
            <div className="mjp-section-head">
              <span className="mjp-section-title"><ImagePlus size={14} /> 参考图</span>
            </div>
            <div className="mjp-section-body">
              <ReferenceImages
                references={references}
                onChange={setReferences}
                workflowId={workflowId}
                onNeedWorkflow={needWorkflow}
              />
            </div>
          </div>
          <ParamForm
            form={form}
            update={updateForm}
            onOpenStyles={() => setStylesOpen(true)}
            onRemoveStyle={removeStyle}
          />
        </div>

        <SidePanel
          prompt={prompt}
          history={history}
          copyState={copyState}
          onCopyMain={handleCopyMain}
          onCopy={copyText}
          onApply={applyEntry}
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
