import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  Input, ScrollArea, Button, SearchSelect, TagInput,
} from '@flow-spaces/ui';
import {
  Library, Plus, RotateCcw, SquarePen, Trash2,
  PersonStanding, Palette, Image as ImageIcon, Film, Mountain, Repeat,
} from '@flow-spaces/ui';
import { PROMPT_CATEGORIES, PROMPT_SCENES, extractPromptVars, getPromptsByScene } from '../utils/prompts';
import { ASPECT_OPTIONS } from '../utils/constants';
import { resolveReferenceImages, toStorageReference, dataRefPath } from '../utils/workflow';
import { useCanvasGallery } from '../utils/canvas-gallery';
import usePromptLibrary from '../hooks/usePromptLibrary';
import ImageHoverCard from './ImageHoverCard';
import AutoResizeTextarea from './AutoResizeTextarea';
import FileUpload from './FileUpload';

/** 效果图默认展示比例（条目无 aspect 时兜底） */
const PREVIEW_DEFAULT_RATIO = 4 / 3;

/** 解析条目效果图（preview）为 <img> 可用 URL；空/不可解析返回 ''（复用 references 的三格式解析） */
function resolvePreviewUrl(p) {
  return p?.preview ? (resolveReferenceImages([p.preview])[0] || '') : '';
}

/** 效果图宽高比数值（高度估算用）：条目 aspect（如 '16:9'）优先，否则 4/3 */
function previewRatioNum(p) {
  const m = p?.aspect?.match(/^(\d+):(\d+)$/);
  return m ? Number(m[1]) / Number(m[2]) : PREVIEW_DEFAULT_RATIO;
}

/** 效果图 CSS aspect-ratio 值（如 '16 / 9'） */
function previewRatioCss(p) {
  const m = p?.aspect?.match(/^(\d+):(\d+)$/);
  return m ? `${m[1]} / ${m[2]}` : '4 / 3';
}

/**
 * 异步清理不再被引用的本地 data 文件（仅 '@data/' 前缀的 miniapp 私有文件）。
 * fire-and-forget：不阻塞保存/删除流程，失败仅告警留孤儿文件（下次无自动重试）。
 * 旧宿主无 deleteDataFile 能力时静默跳过。
 */
function purgeDataRefs(refs) {
  const AS = window.AgentSpaces;
  if (!AS?.deleteDataFile) return;
  for (const ref of refs) {
    const rel = dataRefPath(ref);
    if (!rel) continue; // src 相对路径 / 外链 / 旧 /static/uploads 不归 miniapp data 目录管
    AS.deleteDataFile(rel).catch((err) => console.warn('[PromptPickerDialog] 清理本地文件失败:', rel, err));
  }
}

/**
 * 提示词选择器：内置库 + 用户自定义库合并展示。
 *
 * - 自定义提示词持久化到 configs/prompt-library.json（usePromptLibrary），内置库不可删。
 * - 参考图/效果图上传落 miniapp 私有 data/references/（saveDataFile），JSON 里存 '@data/' 相对路径
 *   （toStorageReference），展示时 resolveReferenceImages 经 dataFileUrl 解析；旧 /static/uploads/ URL 兼容。
 *   删除条目/保存时移除引用会经 deleteDataFile 同步删除对应本地文件（purgeDataRefs，仅 @data/ 前缀）。
 * - pickerMode=true（默认，节点表单入口）：点选卡片 → onPick(item) 填充并关闭。
 * - pickerMode=false（顶部菜单「提示词管理」入口）：纯管理，点卡片不填充不关闭，仅展示/编辑/删除。
 * - 卡片列表为瀑布流布局（参考 apps/web 的 masonry.tsx 简化实现）：不显示提示词正文；
 *   标题置顶大号展示，卡片只展示效果图（preview，单张、按条目 aspect 比例），不展示参考图——
 *   参考图仅作生成输入（选中后由 NodeFormDialog/EditImageNode 填充），有效果图的条目排序靠前。
 * - 对话框内不使用 emoji 图标，统一为 lucide 图标（分类图标按 id 映射，见 CATEGORY_ICONS）。
 * - onPick 传整个 item（含可选 aspect）：调用方据此联动设置比例下拉。
 *
 * @param {{ open:boolean, scene?:'text'|'edit', pickerMode?:boolean, onClose:()=>void, onPick?:(item:object)=>void }} props
 */
export default function PromptPickerDialog({ open, scene = 'text', pickerMode = true, onClose, onPick }) {
  const openCanvasGallery = useCanvasGallery();
  const { mergedPrompts, savePrompt, deletePrompt, resetPrompts } = usePromptLibrary();
  const [activeCat, setActiveCat] = useState(null); // null = 全部
  const [keyword, setKeyword] = useState('');
  const [editing, setEditing] = useState(null); // null=关闭，对象=正在新增/编辑

  // 合并：custom 在前 builtin 在后。
  // pickerMode（节点表单入口）按 scene 过滤出该节点的专属库（video 为独立库，text/edit 含 both）；
  // 管理模式（pickerMode=false）展示全部条目，不按 scene 过滤。
  const merged = useMemo(() => {
    const custom = mergedPrompts.filter((p) => p.custom);
    const builtin = mergedPrompts.filter((p) => !p.custom);
    const sorted = [...custom, ...builtin];
    return pickerMode ? getPromptsByScene(sorted, scene) : sorted;
  }, [mergedPrompts, pickerMode, scene]);

  const list = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return merged.filter((p) => {
      if (activeCat && p.category !== activeCat) return false;
      if (!kw) return true;
      return (
        p.title.toLowerCase().includes(kw)
        || p.desc.toLowerCase().includes(kw)
        || p.prompt.toLowerCase().includes(kw)
      );
    });
  }, [merged, activeCat, keyword]);

  // 效果图优先：有效果图（preview）的条目排前面（各组内保持 custom → builtin 原序）
  const sorted = useMemo(() => {
    const withImgs = [];
    const noImgs = [];
    list.forEach((p) => {
      (resolvePreviewUrl(p) ? withImgs : noImgs).push(p);
    });
    return [...withImgs, ...noImgs];
  }, [list]);

  // 卡片高度估算（瀑布流布局用）：chrome + 标题行 + 效果图（单张，按条目比例）+ 描述 2 行
  const getCardMeta = useCallback((p, _index, colWidth) => {
    const inner = colWidth - CARD_CHROME;
    let h = CARD_CHROME + TITLE_ROW_H;
    if (resolvePreviewUrl(p)) {
      h += inner / previewRatioNum(p) + ROW_GAP;
    }
    if (p.desc) h += DESC_H + ROW_GAP;
    return { height: h };
  }, []);

  const handlePick = (item) => {
    if (!pickerMode) return; // 管理模式：点卡片不填充、不关闭
    onPick?.(item);
    onClose?.();
  };

  const handleDelete = (e, item) => {
    e.stopPropagation();
    const label = item.builtin ? '内置' : '自定义';
    if (window.confirm(`删除${label}提示词「${item.title}」？${item.builtin ? '（重置后会恢复）' : ''}`)) {
      // 同步清理该条目独占的本地文件（@data/references/…）；内置项重置恢复默认后不再引用它们
      purgeDataRefs([item.preview, ...(Array.isArray(item.references) ? item.references : [])]);
      deletePrompt(item.id).catch((err) => console.error('deletePrompt failed:', err));
    }
  };

  // 重置：默认值覆盖同 id，保留用户独有新增
  const handleReset = () => {
    if (window.confirm('重置提示词库？\n内置项恢复默认值（含已删除/编辑过的），\n你新增的提示词会保留。')) {
      resetPrompts().catch((err) => console.error('resetPrompts failed:', err));
    }
  };

  const cats = useMemo(() => {
    const sceneCats = new Set(merged.map((p) => p.category));
    return PROMPT_CATEGORIES.filter((c) => sceneCats.has(c.id));
  }, [merged]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { setEditing(null); onClose?.(); } }}>
      <DialogContent className="flex h-[80vh] max-h-[640px] !w-[80vw] !max-w-[80vw] flex-col gap-0 p-0">
        <DialogHeader className="shrink-0 border-b border-border px-4 py-3">
          <DialogTitle className="flex items-center gap-2">
            <Library size={18} className="shrink-0 text-primary" />
            提示词库{pickerMode ? '' : ' · 管理'}
          </DialogTitle>
        </DialogHeader>

        {/* 搜索 + 分类 + 新建 */}
        <div className="shrink-0 space-y-2 border-b border-border px-4 py-3">
          <div className="flex gap-2">
            <Input
              placeholder="搜索标题 / 描述 / 关键词…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="h-8 text-sm"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 shrink-0"
              onClick={() => setEditing({ id: '', title: '', desc: '', prompt: '', category: cats[0]?.id || 'character', aspect: '', scene })}
            >
              <Plus size={14} /> 新建
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 shrink-0"
              onClick={handleReset}
              title="用默认值覆盖同 id 项，保留你新增的提示词"
            >
              <RotateCcw size={14} /> 重置
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <CatChip active={!activeCat} onClick={() => setActiveCat(null)}>全部</CatChip>
            {cats.map((c) => (
              <CatChip key={c.id} active={activeCat === c.id} onClick={() => setActiveCat(c.id)}>
                <span className="flex items-center gap-1"><CategoryIcon cat={c} /> {c.label}</span>
              </CatChip>
            ))}
          </div>
        </div>

        {/* 新增/编辑表单：独立对话框，避免与列表布局互相挤压 */}
        <PromptEditor
          open={!!editing}
          initial={editing}
          scene={scene}
          onSave={async (item) => {
            try {
              await savePrompt({ ...item, id: item.id || `cust-${Date.now().toString(36)}`, custom: true });
              setEditing(null);
            } catch (err) {
              console.error('savePrompt failed:', err);
            }
          }}
          onCancel={() => setEditing(null)}
        />

        {/* 提示词卡片列表：瀑布流布局；不显示提示词正文，只展示效果图（preview），有效果图的排前 */}
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-3">
            {sorted.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">无匹配提示词</p>
            ) : (
              <Masonry
                data={sorted}
                columns={{ base: 2, md: 3, lg: 4 }}
                gap={8}
                getKey={(p) => p.id}
                getMeta={getCardMeta}
                renderItem={(p) => {
                  const previewUrl = resolvePreviewUrl(p);
                  return (
                    <div
                      className="group relative flex h-full flex-col gap-1 rounded-md border border-border bg-background p-3 text-left transition hover:border-primary hover:bg-accent"
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => handlePick(p)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handlePick(p);
                          }
                        }}
                        className="flex flex-1 flex-col gap-1 text-left"
                      >
                        {/* 标题行置顶放大 */}
                        <span className="flex items-center gap-1.5">
                          {p.custom && !p.builtin && <span className="shrink-0 rounded bg-primary/15 px-1 text-[10px] text-primary">自</span>}
                          {p.builtin && <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">默</span>}
                          <span className="line-clamp-1 text-base font-semibold leading-6">{p.title}</span>
                          {p.aspect && <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">{p.aspect}</span>}
                        </span>
                        {previewUrl && (
                          <div className="w-full overflow-hidden rounded" style={{ aspectRatio: previewRatioCss(p) }}>
                            <ImageHoverCard
                              url={previewUrl}
                              title={p.title}
                              triggerShape="fixed"
                              className="h-full w-full bg-muted"
                              renderTrigger={() => (
                                <button
                                  type="button"
                                  title="点击查看大图"
                                  onClick={(e) => {
                                    // 阻止冒泡到卡片选中按钮，避免选中提示词并关闭弹窗
                                    e.stopPropagation();
                                    openCanvasGallery([{ src: previewUrl, type: 'image' }], 0);
                                  }}
                                  className="block h-full w-full cursor-pointer overflow-hidden"
                                >
                                  <img src={previewUrl} alt={`${p.title} 效果图`} className="h-full w-full object-cover" />
                                </button>
                              )}
                            />
                          </div>
                        )}
                        <span className="line-clamp-2 text-xs text-muted-foreground">{p.desc}</span>
                      </div>
                      <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => setEditing(p)}
                          className="flex h-6 w-6 items-center justify-center rounded bg-background/80 text-muted-foreground hover:text-primary"
                          title="编辑"
                        >
                          <SquarePen size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleDelete(e, p)}
                          className="flex h-6 w-6 items-center justify-center rounded bg-background/80 text-muted-foreground hover:text-red-500"
                          title="删除"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

/** item.variables（[{ name, desc, options: string[] }]）→ 编辑表单用的 { [name]: { desc, options } } */
function toVarMeta(variables) {
  const meta = {};
  (Array.isArray(variables) ? variables : []).forEach((v) => {
    if (!v?.name) return;
    meta[v.name] = {
      desc: v.desc || '',
      options: Array.isArray(v.options) ? v.options.slice() : [],
    };
  });
  return meta;
}

/** 新增/编辑自定义提示词的独立对话框 */
function PromptEditor({ open, initial, scene, onSave, onCancel }) {
  // open=false 时 initial 可能为 null，统一兜底为空对象避免解构报错
  const init = initial || {};
  const [title, setTitle] = useState(init.title || '');
  const [desc, setDesc] = useState(init.desc || '');
  const [prompt, setPrompt] = useState(init.prompt || '');
  const [category, setCategory] = useState(init.category || 'character');
  // 适用场景：编辑已有条目时用条目自身值，新建时默认继承打开入口的 scene（视频节点入口即 'video'）
  const [sceneVal, setSceneVal] = useState(init.scene || scene || 'text');
  const [aspect, setAspect] = useState(init.aspect || '');
  // references 内部用「已 resolve 的 http URL 数组」展示与编辑（FileUpload value 即 URL 数组）。
  // 上传走 uploadReference：文件落 miniapp 私有 data/references/（随项目走，不进全局 /static/uploads/），
  // 表单里持 dataFileUrl http URL；保存时经 toStorageReference 归一为 '@data/references/...' 相对路径。
  const [references, setReferences] = useState(
    () => resolveReferenceImages(init.references).slice(0, 6)
  );
  // 效果图（preview）：单张，卡片列表的展示图。表单里持 http URL，保存时同样归一为 '@data/...'。
  const [preview, setPreview] = useState(() => resolvePreviewUrl(init));
  // 变量元数据：prompt 正文的 {xxx} 占位符 → { [name]: { desc, options } }。
  // options 为可选项数组（TagInput 编辑），保存时按数组存进 item.variables。
  const [varMeta, setVarMeta] = useState(() => toVarMeta(init.variables));

  // 参考图/效果图上传：saveDataFile 写二进制到 data/references/，dataFileUrl 生成 <img> 可用 http URL（带 token）。
  // namePrefix 区分用途（'prompt-' 参考图 / 'prompt-preview-' 效果图），便于排查孤儿文件。
  const uploadReference = async (file, namePrefix = 'prompt-') => {
    const AS = window.AgentSpaces;
    if (!AS?.saveDataFile || !AS?.dataFileUrl) throw new Error('上传能力不可用');
    const extMatch = file.name.match(/\.([a-zA-Z0-9]+)$/);
    const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.png';
    const name = `references/${namePrefix}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}${ext}`;
    const saved = await AS.saveDataFile(name, file);
    if (!saved?.ok) throw new Error(saved?.error || '参考图保存失败');
    return AS.dataFileUrl(name);
  };

  // 每次打开时用最新 initial 重置表单（支持连续编辑不同条目）
  useEffect(() => {
    if (!open || !initial) return;
    setTitle(initial.title || '');
    setDesc(initial.desc || '');
    setPrompt(initial.prompt || '');
    setCategory(initial.category || 'character');
    setSceneVal(initial.scene || scene || 'text');
    setAspect(initial.aspect || '');
    setReferences(resolveReferenceImages(initial.references).slice(0, 6));
    setPreview(resolvePreviewUrl(initial));
    setVarMeta(toVarMeta(initial.variables));
  }, [open, initial]);

  // 正文中检测到的变量（{xxx}，按出现顺序去重）：变量列表仅展示检测到的占位符，
  // 从正文删掉 {xxx} 后对应行自动消失（varMeta 里的旧配置保留，重新输入同名变量时回显）。
  const detectedVars = extractPromptVars(prompt);

  const valid = title.trim() && prompt.trim();

  const submit = () => {
    if (!valid) return;
    // 保存前清理「被移除」的本地文件：初始引用（存储格式）- 保存后引用（归一为存储格式）。
    // 取消不触发本函数 → 取消不删文件；仅上传未保存的新文件不属于初始引用，也不在此清理（宁多勿删）。
    const after = new Set([
      ...references.map(toStorageReference),
      ...(preview ? [toStorageReference(preview)] : []),
    ]);
    const removed = [
      ...(init.preview ? [init.preview] : []),
      ...(Array.isArray(init.references) ? init.references : []),
    ].filter((ref) => !after.has(ref));
    if (removed.length > 0) purgeDataRefs(removed);
    // 变量：仅保存正文当前检测到的占位符（含空注释/空可选项的也保存——变量存在本身即声明）
    const variables = detectedVars.map((name) => {
      const m = varMeta[name] || {};
      const options = (Array.isArray(m.options) ? m.options : [])
        .map((s) => String(s).trim())
        .filter(Boolean);
      return { name, desc: String(m.desc || '').trim(), options };
    });
    onSave({
      id: init.id,
      title: title.trim(),
      desc: desc.trim(),
      prompt: prompt.trim(),
      category,
      scene: sceneVal,
      ...(aspect ? { aspect } : {}),
      ...(variables.length > 0 ? { variables } : {}),
      ...(preview ? { preview: toStorageReference(preview) } : {}),
      ...(references.length > 0 ? { references: references.map(toStorageReference) } : {}),
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel?.(); }}>
      <DialogContent className="flex max-h-[85vh] !w-[640px] !max-w-[640px] flex-col gap-0 p-0">
        <DialogHeader className="shrink-0 border-b border-border px-4 py-3">
          <DialogTitle className="flex items-center gap-2">
            {init.id
              ? <SquarePen size={18} className="shrink-0 text-primary" />
              : <Plus size={18} className="shrink-0 text-primary" />}
            {init.id ? '编辑提示词' : '新建提示词'}
          </DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-4 py-4">
          <div className="grid grid-cols-2 gap-2">
            <input
              className="h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus:border-primary"
              placeholder="标题 *"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <input
              className="h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus:border-primary"
              placeholder="简短描述"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          </div>
          <AutoResizeTextarea
            minHeight={120}
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
            placeholder="提示词正文 *（可用 {style}、{ratio} 等占位符，下方自动列出变量）"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          {/* 变量列表：检测正文 {xxx} 占位符，编辑各变量的注释与可选项（保存进 item.variables） */}
          {detectedVars.length > 0 && (
            <div className="rounded-md border border-border bg-muted/30 p-2">
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                变量（{detectedVars.length}）——正文中检测到 {'{xxx}'} 占位符，选中该提示词时按下方定义填写
              </p>
              <div className="mb-1 grid grid-cols-[110px_1fr_1fr] gap-1.5 text-[11px] font-medium text-muted-foreground">
                <span>变量</span>
                <span>注释</span>
                <span>可选项（可空）</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {detectedVars.map((name) => {
                  const m = varMeta[name] || { desc: '', options: [] };
                  return (
                    <div key={name} className="grid grid-cols-[110px_1fr_1fr] items-start gap-1.5">
                      <span
                        className="flex h-8 items-center truncate rounded bg-primary/10 px-2 font-mono text-xs text-primary"
                        title={`{${name}}`}
                      >
                        {name}
                      </span>
                      <input
                        className="h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus:border-primary"
                        placeholder="注释：该变量的用途说明"
                        value={m.desc}
                        onChange={(e) => setVarMeta((prev) => ({ ...prev, [name]: { ...m, desc: e.target.value } }))}
                      />
                      <TagInput
                        value={m.options}
                        onChange={(tags) => setVarMeta((prev) => ({ ...prev, [name]: { ...m, options: tags } }))}
                        placeholder="可选项，回车或点击添加"
                        addLabel="添加"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">效果图（可选 1 张，列表卡片展示用）</p>
            <FileUpload
              value={preview ? [preview] : []}
              onChange={(urls) => setPreview(urls[urls.length - 1] || '')}
              max={1}
              placeholder="上传效果图"
              uploadFn={(file) => uploadReference(file, 'prompt-preview-')}
            />
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">参考图（可选，最多 6 张，选中提示词时填充到节点）</p>
            <FileUpload
              value={references}
              onChange={setReferences}
              max={6}
              placeholder="上传参考图"
              uploadFn={uploadReference}
            />
          </div>
          <div className="flex items-center gap-2">
            <SearchSelect
              value={category}
              onChange={setCategory}
              options={PROMPT_CATEGORIES.map((c) => ({ value: c.id, label: c.label }))}
              placeholder="分类 *"
              searchPlaceholder="搜索或输入新分类…"
              className="w-40"
            />
            <select
              className="h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus:border-primary"
              value={sceneVal}
              onChange={(e) => setSceneVal(e.target.value)}
              title="适用场景：决定该条目出现在哪个节点的提示词库里"
            >
              {PROMPT_SCENES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
            <select
              className="h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus:border-primary"
              value={aspect}
              onChange={(e) => setAspect(e.target.value)}
            >
              <option value="">比例（可选）</option>
              {ASPECT_OPTIONS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-border px-4 py-3">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>取消</Button>
          <Button type="button" size="sm" disabled={!valid} onClick={submit}>保存</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------- 瀑布流（简化版） --------------------------- */
// 参考 apps/web/src/components/ui/masonry.tsx 的贪心布局：ResizeObserver 测容器宽，
// 每个 item 放到「当前最矮」的列（绝对定位）。mini-app 无 framer-motion，动画/懒加载/无限滚动从简省略。

// 提示词卡片高度估算常量（与卡片样式对应）：
// border×2 + p-3×2 = 26；标题行 text-base(16/24) = 24；描述 line-clamp-2 text-xs(12/16) = 32；gap-1 = 4
const CARD_CHROME = 26;
const TITLE_ROW_H = 24;
const DESC_H = 32;
const ROW_GAP = 4;

/** 响应式列数：数字 或 Tailwind 断点映射（移动优先 base -> xl） */
const MASONRY_BP = { sm: 640, md: 768, lg: 1024, xl: 1280 };

function resolveColumns(width, cols) {
  if (typeof cols === 'number') return Math.max(1, Math.floor(cols));
  if (width >= MASONRY_BP.xl && cols.xl) return cols.xl;
  if (width >= MASONRY_BP.lg && cols.lg) return cols.lg;
  if (width >= MASONRY_BP.md && cols.md) return cols.md;
  if (width >= MASONRY_BP.sm && cols.sm) return cols.sm;
  return cols.base ?? 1;
}

function useContainerWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(w);
    });
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/**
 * 简化版瀑布流容器。
 *
 * @param {{
 *   data: object[],
 *   columns?: number | Partial<Record<'base'|'sm'|'md'|'lg'|'xl', number>>,
 *   gap?: number,
 *   rowHeight?: number,
 *   getKey?: (item:object, index:number)=>string|number,
 *   getMeta?: (item:object, index:number, colWidth:number)=>({height:number}|undefined),
 *   renderItem: (item:object, index:number)=>React.ReactNode,
 *   className?: string,
 * }} props
 */
function Masonry({ data, columns = 3, gap = 8, rowHeight = 100, getKey, getMeta, renderItem, className }) {
  const { ref, width } = useContainerWidth();
  const colCount = resolveColumns(width, columns);
  const colWidth = width > 0 ? (width - (colCount - 1) * gap) / colCount : 0;

  // 贪心布局：每个 item 放到当前最矮的列；getMeta 可拿到 colWidth 精确估算高度
  const placed = useMemo(() => {
    if (colWidth <= 0) return [];
    const bottoms = new Array(colCount).fill(0); // bottoms[k] = 第 k 列「下一个可用 top」
    return data.map((item, index) => {
      const meta = getMeta?.(item, index, colWidth);
      const height = typeof meta?.height === 'number' ? meta.height : rowHeight;
      let col = 0;
      for (let k = 1; k < colCount; k++) {
        if (bottoms[k] < bottoms[col]) col = k;
      }
      const top = bottoms[col];
      bottoms[col] = top + height + gap;
      return {
        key: getKey ? getKey(item, index) : (item.id ?? index),
        item,
        index,
        left: col * (colWidth + gap),
        top,
        width: colWidth,
        height,
      };
    });
  }, [data, colCount, colWidth, gap, rowHeight, getMeta, getKey]);

  const totalHeight = placed.length
    ? Math.max(...placed.map((p) => p.top + p.height))
    : 0;

  return (
    <div ref={ref} className={`relative w-full ${className || ''}`} style={{ height: totalHeight }}>
      {placed.map((p) => (
        <div
          key={p.key}
          style={{ position: 'absolute', left: p.left, top: p.top, width: p.width, height: p.height }}
        >
          {renderItem(p.item, p.index)}
        </div>
      ))}
    </div>
  );
}

// 分类图标：内置分类按 id 映射 lucide 图标；未知分类（用户自定义 categories）回退显示原 icon 字符
const CATEGORY_ICONS = {
  character: PersonStanding,
  icon: Palette,
  portrait: ImageIcon,
  sprite: Film,
  background: Mountain,
  convert: Repeat,
};

function CategoryIcon({ cat }) {
  const Icon = CATEGORY_ICONS[cat?.id];
  if (Icon) return <Icon size={12} className="shrink-0" />;
  return cat?.icon ? <span>{cat.icon}</span> : null;
}

function CatChip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'rounded-full border px-2.5 py-0.5 text-xs transition '
        + (active
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground')
      }
    >
      {children}
    </button>
  );
}
