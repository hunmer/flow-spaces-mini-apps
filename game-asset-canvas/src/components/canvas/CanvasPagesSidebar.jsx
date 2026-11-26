import { useState } from 'react';
import { Files, Plus, Pencil, Trash2, PanelLeftClose, Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, Button } from '@flow-spaces/ui';

export default function CanvasPagesSidebar({ pages, activePageId, nodeCount, onSwitch, onCreate, onEdit, onDelete, busy }) {
  const [panel, setPanel] = useState(null);
  const [editor, setEditor] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const openEditor = (page) => setEditor(page
    ? { id: page.id, name: page.name, description: page.description || '' }
    : { name: `页面 ${pages.length + 1}`, description: '' });
  return (
    <>
      <nav aria-label="画布侧栏" className="flex h-full shrink-0 flex-col items-center gap-2 border-r border-border bg-background py-3" style={{ width: 48 }}>
        <button type="button" title="页面列表" aria-label="页面列表" aria-expanded={panel === 'pages'} aria-controls="canvas-pages-panel"
          onClick={() => setPanel(panel === 'pages' ? null : 'pages')}
          className={`flex h-8 w-8 items-center justify-center rounded-md ${panel === 'pages' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'}`}>
          <Files className="h-4 w-4" />
        </button>
      </nav>
      {panel === 'pages' && (
        <aside id="canvas-pages-panel" aria-label="页面列表" className="flex h-full min-h-0 shrink-0 flex-col border-r border-border bg-background" style={{ width: 300 }}>
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <span className="text-sm font-semibold">页面 <span className="text-muted-foreground">{pages.length}</span></span>
            <div className="flex items-center gap-2">
              <button type="button" title="新建页面" aria-label="新建页面" disabled={busy} onClick={() => openEditor()} className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"><Plus className="h-4 w-4" /></button>
              <button type="button" title="收起页面列表" aria-label="收起页面列表" onClick={() => setPanel(null)} className="rounded p-1 text-muted-foreground hover:bg-muted"><PanelLeftClose className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {pages.map((page) => (
              <div key={page.id} className={`mb-2 rounded-md border p-2 ${page.id === activePageId ? 'border-primary bg-primary/10' : 'border-border'}`}>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={busy && page.id !== activePageId} aria-current={page.id === activePageId ? 'page' : undefined}
                    onClick={() => onSwitch(page.id)} className="min-w-0 flex-1 text-left disabled:opacity-50" title={page.name}>
                    <span className="block truncate text-sm font-medium">{page.name}</span>
                    <span className="text-xs text-muted-foreground">{page.id === activePageId ? nodeCount : (page.nodes?.length || 0)} 个节点</span>
                  </button>
                  <button type="button" aria-label={`编辑 ${page.name}`} title="编辑页面信息" onClick={() => openEditor(page)} className="rounded p-1 text-muted-foreground hover:bg-muted"><Pencil className="h-3 w-3" /></button>
                  <button type="button" aria-label={`删除 ${page.name}`} title={pages.length <= 1 ? '至少保留一个页面' : '删除页面'} disabled={busy || pages.length <= 1}
                    onClick={() => setDeleteTarget(page)} className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"><Trash2 className="h-3 w-3" /></button>
                </div>
                {page.description && <p className="mt-1 break-words text-xs text-muted-foreground">{page.description}</p>}
              </div>
            ))}
          </div>
          <div className="border-t border-border p-3 text-xs text-muted-foreground">{busy ? '任务执行期间暂不可切换、新建或删除页面。' : '页面独立保存画布；生成记录与素材库在工作区内共享。'}</div>
        </aside>
      )}
      <Dialog open={!!editor} onOpenChange={(open) => { if (!open) setEditor(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{editor?.id ? '编辑页面信息' : '新建页面'}</DialogTitle></DialogHeader>
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!editor?.name.trim()) return;
            if (editor.id) onEdit(editor.id, editor); else onCreate(editor);
            setEditor(null);
          }}>
            <label className="mb-3 block text-sm">页面名称
              <input autoFocus required maxLength={80} value={editor?.name || ''} onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" />
            </label>
            <label className="mb-3 block text-sm">页面说明
              <textarea rows={3} maxLength={500} value={editor?.description || ''} onChange={(event) => setEditor({ ...editor, description: event.target.value })}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" />
            </label>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setEditor(null)}>取消</Button><Button type="submit" disabled={!editor?.name.trim() || (!editor?.id && busy)}>保存</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>删除页面</DialogTitle></DialogHeader>
          <p className="text-sm">确定删除“{deleteTarget?.name}”及其中的画布节点和连线？生成记录和素材库将保留。</p>
          <DialogFooter><Button variant="outline" onClick={() => setDeleteTarget(null)}>取消</Button><Button disabled={busy || pages.length <= 1} onClick={() => { onDelete(deleteTarget.id); setDeleteTarget(null); }}>删除</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
