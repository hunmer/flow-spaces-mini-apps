import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dropzone, FileUpload, ScrollArea, setCanvasImageDragData,
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  Plus, Trash2, Loader2, Pencil, Check, CopyPlus, Boxes, Users, ImageOff, UploadCloud, toast,
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@flow-spaces/ui';
import useAssetLibrary from '../hooks/useAssetLibrary';
import useCharacterLibrary from '../hooks/useCharacterLibrary';
import useSettings from '../hooks/useSettings';
import CharactersTab from './right-panel/CharactersTab';
import ImageHoverCard from './ImageHoverCard';
import { useCanvasGallery } from '../utils/canvas-gallery';
import { ASSET_UPLOAD_ACCEPT, getAssetType, getAssetText } from '../utils/asset-library';

// 素材库分类预设：一键批量创建分类（已存在的同名分类自动跳过）。
// kind='character' 的分类是特殊分类：卡片渲染为角色库入口（新建角色/管理角色），不接收拖拽上传。
const CATEGORY_PRESETS = [
  {
    name: '2D游戏',
    categories: [
      { name: 'CG' },
      { name: '场景' },
      { name: '背景' },
      { name: 'UI' },
      { name: '角色', kind: 'character' },
      { name: '道具图标' },
      { name: '技能图标' },
      { name: '音乐' },
      { name: '音效' },
    ],
  },
];

/**
 * 素材库 tab：与当前工作区绑定。支持创建/重命名/删除分类，每个分类可上传图片及 md/txt 文本。
 * - 整个分类卡片是一个 Dropzone（拖文件到卡片任意位置即上传到该分类）
 * - 卡片内 FileUpload 作为「点击/拖拽上传」入口（上传后资产进下方网格，FileUpload value 即清空）
 * - 图片网格：缩略图点击看大图，hover 删除单图
 *
 * 选择器模式（picker）—— 供「添加到素材库」等对话框复用本列表：
 * - picker='group'：分类卡片可点选（单/多选），隐藏上传/重命名/删除；图片仍可预览
 * - picker='image'：图片缩略图可点选（单/多选），隐藏上传/重命名/删除；分类仅作分组容器
 * - onSelectionChange：选中变化时回调，group 模式传 [{id,name}]，image 模式传 [{url,name,categoryId,id}]
 *
 * @param {{
 *   workspaceId: string,
 *   picker?: 'group'|'image',
 *   multi?: boolean,
 *   onSelectionChange?: (selected: array)=>void,
 * }} props
 */
export default function AssetLibrary({ workspaceId, picker, multi, onSelectionChange, onInsertImagesToCanvas, onSpawnCharacterDesign, defaultSelectedGroupIds }) {
  const {
    categories, createCategory, renameCategory, deleteCategory,
    removeAsset, updateAsset, moveAsset, uploadFiles, uploadingCount, applyCategoryPreset,
  } = useAssetLibrary(workspaceId);
  // 角色库（与分镜角色库同源，workspaces/<id>/storyboard-characters.json）：供「角色」特殊分类卡复用
  const characterLibrary = useCharacterLibrary(workspaceId);
  const { settings } = useSettings();
  const [characterLibraryOpen, setCharacterLibraryOpen] = useState(false);

  const isPicker = picker === 'group' || picker === 'image';
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [applyingPreset, setApplyingPreset] = useState(false);

  // 应用分类预设：批量创建分类，同名跳过；按服务端返回的 createdNames 提示结果
  const applyPreset = async (preset) => {
    if (applyingPreset) return;
    setApplyingPreset(true);
    try {
      const result = await applyCategoryPreset(preset.categories);
      const created = result?.createdNames?.length || 0;
      if (created === 0) toast.success(`「${preset.name}」预设分类已全部存在，跳过创建`);
      else toast.success(`「${preset.name}」预设已应用：新建 ${created} 个分类`);
    } catch (error) {
      toast.error(`应用预设失败：${error?.message || error}`);
    } finally {
      setApplyingPreset(false);
    }
  };

  // picker 内部自管选中，变化时通知上层
  const [selectedGroupIds, setSelectedGroupIds] = useState([]);
  const [selectedAssetKeys, setSelectedAssetKeys] = useState([]); // key = `${categoryId}#${assetId}`
  // 记录是否已应用默认选中（避免 categories 刷新时反复覆盖用户操作）
  const defaultAppliedRef = useRef(false);

  const emit = useCallback((next) => {
    onSelectionChange?.(next);
  }, [onSelectionChange]);

  // group picker 模式：categories 首次加载完成后，应用外部传入的默认选中分组并 emit 一次。
  // 必须放在 emit 定义之后（const TDZ），否则组件渲染期访问 emit 报 ReferenceError。
  useEffect(() => {
    if (picker !== 'group' || defaultAppliedRef.current) return;
    if (!categories.length || !Array.isArray(defaultSelectedGroupIds) || !defaultSelectedGroupIds.length) return;
    defaultAppliedRef.current = true;
    const valid = defaultSelectedGroupIds.filter((id) => categories.some((c) => c.id === id));
    if (!valid.length) return;
    setSelectedGroupIds(valid);
    emit(categories.filter((c) => valid.includes(c.id)).map((c) => ({ id: c.id, name: c.name })));
  }, [picker, categories, defaultSelectedGroupIds, emit]);

  const toggleGroup = useCallback((cat) => {
    setSelectedGroupIds((prev) => {
      const next = multi
        ? (prev.includes(cat.id) ? prev.filter((x) => x !== cat.id) : [...prev, cat.id])
        : (prev.includes(cat.id) ? [] : [cat.id]);
      emit(categories.filter((c) => next.includes(c.id)).map((c) => ({ id: c.id, name: c.name })));
      return next;
    });
  }, [multi, categories, emit]);

  const toggleAsset = useCallback((categoryId, ast) => {
    if (getAssetType(ast) !== 'image') return;
    const key = `${categoryId}#${ast.id}`;
    setSelectedAssetKeys((prev) => {
      const next = multi
        ? (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key])
        : (prev.includes(key) ? [] : [key]);
      // 反查选中对象
      const picked = [];
      categories.forEach((c) => {
        (c.assets || []).forEach((a) => {
          if (getAssetType(a) === 'image' && next.includes(`${c.id}#${a.id}`)) picked.push({ url: a.url, thumb: a.thumb || a.url, name: a.name, categoryId: c.id, id: a.id });
        });
      });
      emit(picked);
      return next;
    });
  }, [multi, categories, emit]);

  const handleCreate = useCallback(async () => {
    const name = newName.trim();
    if (!name) { setCreating(false); setNewName(''); return; }
    await createCategory(name);
    setNewName('');
    setCreating(false);
  }, [newName, createCategory]);

  return (
    <div className="flex h-full flex-col">
      {/* 顶部：新建分类（picker='image' 时不需要新建分组，隐藏） */}
      {(!isPicker || picker === 'group') && (
        <div className="border-b border-border p-2">
          {creating ? (
            <div className="flex items-center gap-1.5">
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreate();
                  if (e.key === 'Escape') { setCreating(false); setNewName(''); }
                }}
                onBlur={handleCreate}
                placeholder="分类名称"
                className="flex-1 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-primary"
              />
            </div>
          ) : (
            <div className="flex gap-1.5">
              {!isPicker && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={applyingPreset}
                      title="一键批量创建预设分类（同名自动跳过）"
                      className="flex shrink-0 items-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition hover:border-primary hover:text-primary disabled:opacity-50"
                    >
                      {applyingPreset ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Boxes className="h-3.5 w-3.5" />}
                      预设
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {CATEGORY_PRESETS.map((preset) => (
                      <DropdownMenuItem key={preset.name} onClick={() => applyPreset(preset)}>
                        <Boxes className="h-3.5 w-3.5" />
                        <span>{preset.name}</span>
                        <span className="ml-auto text-[10px] text-muted-foreground">{preset.categories.length} 个分类</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-dashed border-border px-3 py-2 text-xs font-medium text-muted-foreground transition hover:border-primary hover:text-primary"
              >
                <Plus className="h-3.5 w-3.5" />
                新建分类
              </button>
            </div>
          )}
          {!isPicker && uploadingCount > 0 && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              上传中 {uploadingCount} 个文件…
            </div>
          )}
        </div>
      )}

      {/* 分类列表 */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-2 p-2">
          {categories.length === 0 && !creating && (
            <p className="px-2 py-8 text-center text-xs text-muted-foreground">
              暂无分类，点击上方「新建分类」开始管理素材
            </p>
          )}
          {categories.map((cat) => (
            cat.kind === 'character' ? (
              <CharacterCategoryCard
                key={cat.id}
                category={cat}
                characters={characterLibrary.characters}
                onOpenLibrary={() => setCharacterLibraryOpen(true)}
                onInsertImagesToCanvas={!isPicker ? onInsertImagesToCanvas : undefined}
              />
            ) : (
            <CategoryCard
              key={cat.id}
              category={cat}
              picker={picker}
              multi={multi}
              selectedGroup={selectedGroupIds.includes(cat.id)}
              selectedAssetKeys={selectedAssetKeys}
              onToggleGroup={toggleGroup}
              onToggleAsset={toggleAsset}
              onUploadFiles={!isPicker ? (files) => uploadFiles(cat.id, files) : undefined}
              onRename={!isPicker ? (name) => renameCategory(cat.id, name) : undefined}
              onDelete={!isPicker ? () => deleteCategory(cat.id) : undefined}
              onRemoveAsset={!isPicker ? (assetId) => removeAsset(cat.id, assetId) : undefined}
              onUpdateAsset={!isPicker ? (assetId, patch) => updateAsset(cat.id, assetId, patch) : undefined}
              onMoveAsset={!isPicker ? (fromCatId, assetId) => moveAsset(fromCatId, assetId, cat.id) : undefined}
              onInsertImagesToCanvas={!isPicker ? onInsertImagesToCanvas : undefined}
            />
            )
          ))}
        </div>
      </ScrollArea>

      {/* 角色库弹窗：「角色」特殊分类卡入口打开，与分镜角色库同源同组件 */}
      <Dialog open={characterLibraryOpen} onOpenChange={setCharacterLibraryOpen}>
        <DialogContent
          className="flex flex-col gap-0 overflow-hidden p-0"
          style={{ width: '760px', maxWidth: 'calc(100vw - 32px)', height: '76vh', maxHeight: '760px' }}
        >
          <DialogHeader className="border-b border-border px-5 py-4">
            <DialogTitle>角色库</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 p-4">
            <CharactersTab
              embedded
              embeddedHeight="100%"
              characters={characterLibrary.characters}
              onSave={characterLibrary.saveCharacter}
              onDelete={characterLibrary.deleteCharacter}
              settings={settings}
              onSpawnDesign={onSpawnCharacterDesign}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============ 角色分类卡片（kind='character'）：角色库入口，不接收拖拽上传 ============
// 角色卡支持把主视图拖到画布（复用素材库资产的 CANVAS_DROP_MIME 协议，落点建 imageDisplay 节点），
// 悬停角标按钮可一键插入主视图到画布。
function CharacterCategoryCard({ category, characters = [], onOpenLibrary, onInsertImagesToCanvas }) {
  const insertToCanvas = (url) => {
    if (!url || !onInsertImagesToCanvas) return;
    onInsertImagesToCanvas([url]);
  };
  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Users className="h-3.5 w-3.5 text-primary" />
        <span className="truncate text-sm font-medium">{category.name}</span>
        <span className="text-xs text-muted-foreground">{characters.length}</span>
        <button
          type="button"
          onClick={onOpenLibrary}
          className="ml-auto flex h-7 items-center gap-1 rounded border border-border px-2 text-xs transition hover:border-primary hover:text-primary"
        >
          <Plus className="h-3.5 w-3.5" />新建角色
        </button>
        <button
          type="button"
          onClick={onOpenLibrary}
          className="flex h-7 items-center rounded border border-border px-2 text-xs transition hover:border-primary hover:text-primary"
        >
          管理
        </button>
      </div>
      {/* 角色网格：限高 400px，超出组内滚动 */}
      <div className="max-h-[400px] overflow-y-auto p-2">
        {characters.length === 0 ? (
          <p className="px-1 py-3 text-center text-xs text-muted-foreground">
            还没有角色，点击「新建角色」开始
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {characters.map((character) => {
              const main = (character.images || []).find((img) => img?.selected) || (character.images || [])[0];
              const mainUrl = main?.url || '';
              return (
                <div
                  key={character.id}
                  draggable={!!mainUrl}
                  onDragStart={(e) => {
                    if (!mainUrl) return;
                    // 与素材库资产同协议：拖到画布按 url 建 imageDisplay 节点
                    setCanvasImageDragData(e.dataTransfer, [mainUrl]);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  title={mainUrl ? `${character.name || '未命名'}（可拖到画布）` : character.name || '未命名'}
                  className="group relative aspect-square cursor-grab overflow-hidden rounded border border-border bg-muted active:cursor-grabbing"
                >
                  <button
                    type="button"
                    onClick={onOpenLibrary}
                    className="absolute inset-0 h-full w-full text-left"
                  >
                    {mainUrl ? (
                      <img src={mainUrl} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                        <ImageOff className="h-5 w-5 opacity-50" />
                      </span>
                    )}
                    <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-1 py-0.5 text-[10px] text-foreground">
                      {character.name || '未命名'}
                    </span>
                  </button>
                  {mainUrl && onInsertImagesToCanvas && (
                    <button
                      type="button"
                      title="插入主视图到画布"
                      onClick={() => insertToCanvas(mainUrl)}
                      className="absolute right-1 top-1 hidden rounded bg-background/85 p-1 text-foreground shadow-sm transition hover:bg-background group-hover:block"
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ============ 分类卡片（正常模式 Dropzone 包裹；picker 模式纯展示+选择）============
function CategoryCard({
  category, picker, multi,
  selectedGroup, selectedAssetKeys,
  onToggleGroup, onToggleAsset,
  onUploadFiles, onRename, onDelete, onRemoveAsset, onUpdateAsset, onMoveAsset,
  onInsertImagesToCanvas,
}) {
  const assets = category.assets || [];
  const imageAssets = assets.filter((asset) => getAssetType(asset) === 'image');
  const visibleAssets = picker === 'image' ? imageAssets : assets;
  const isPicker = picker === 'group' || picker === 'image';
  // FileUpload 本地 value：上传后立即清空（资产已进网格，不在 FileUpload 列表里重复展示）
  const [fuValue, setFuValue] = useState([]);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(category.name);
  // 库内图片拖入移动高亮态（仅正常模式，与 Dropzone 的上传高亮互斥）
  const [moveOver, setMoveOver] = useState(false);
  // 外部文件拖入悬停态：整卡显示 dropzone 提示（有素材的分类没有 FileUpload 占位，靠它提示可上传）
  const [fileOver, setFileOver] = useState(false);
  // 插入选择模式：进入后图片可勾选，分类头按钮切换为 插入/插入到分组/取消
  const [insertMode, setInsertMode] = useState(false);
  const [insertSelected, setInsertSelected] = useState([]); // 选中的 assetId 列表

  const handleFilesChange = useCallback(async (files) => {
    const pending = [];
    for (const item of files || []) {
      const f = item?.file;
      if (!f) continue;
      if (f.uploadedUrl || f.uploadedHttpPath || f.url || f.httpPath) continue;
      if (f instanceof File) pending.push(f);
    }
    setFuValue([]);
    if (pending.length) onUploadFiles?.(pending);
  }, [onUploadFiles]);

  const handleDropFiles = useCallback((files) => {
    if (files && files.length) onUploadFiles?.(files);
  }, [onUploadFiles]);

  const commitRename = () => {
    const name = editName.trim();
    if (name && name !== category.name) onRename?.(name);
    setEditing(false);
  };

  const handleDelete = () => {
    if (window.confirm(`确认删除分类「${category.name}」？该分类下 ${assets.length} 个素材将一并删除。`)) {
      onDelete?.();
    }
  };

  // 库内图片拖入：识别移动协议（dragover 阶段只能读 types，drop 才能读内容）
  // 命中移动协议时 preventDefault + stopPropagation，阻止 Dropzone 误判为上传
  const isAssetMoveDrag = (e) => Array.from(e.dataTransfer?.types || []).includes(ASSET_MOVE_MIME);
  // 外部文件拖入（区别于库内移动协议）：types 含 'Files' 才算文件拖拽
  const isFileDrag = (e) => {
    const types = Array.from(e.dataTransfer?.types || []);
    return types.includes('Files') && !types.includes(ASSET_MOVE_MIME);
  };

  const handleCardDragOver = (e) => {
    if (onMoveAsset && isAssetMoveDrag(e)) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      setMoveOver(true);
      return;
    }
    // 外部文件悬停：整卡 dropzone 提示（drop 交给外层 Dropzone 上传）
    if (isFileDrag(e)) setFileOver(true);
  };

  const handleCardDragLeave = (e) => {
    // 仅当离开卡片容器（relatedTarget 不在卡片内）才清除高亮
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setMoveOver(false);
      setFileOver(false);
    }
  };

  const handleCardDrop = (e) => {
    setMoveOver(false);
    setFileOver(false);
    // 库内移动协议优先处理；外部文件 drop 不拦截，冒泡给外层 Dropzone 上传
    const raw = e.dataTransfer?.getData?.(ASSET_MOVE_MIME);
    if (!onMoveAsset || !raw) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      const { assetId, fromCategoryId } = JSON.parse(raw);
      if (assetId && fromCategoryId && fromCategoryId !== category.id) {
        onMoveAsset?.(fromCategoryId, assetId);
      }
    } catch {
      // payload 解析失败，忽略
    }
  };

  // 卡片头：picker='group' 时整条可点击切换选中
  const headerInner = (
    <>
      {editing ? (
        <input
          autoFocus
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitRename();
            if (e.key === 'Escape') { setEditing(false); setEditName(category.name); }
          }}
          onBlur={commitRename}
          className="flex-1 rounded border border-border bg-background px-1.5 py-0.5 text-sm outline-none focus:border-primary"
        />
      ) : (
        <span
          className={'flex-1 truncate text-sm font-medium ' + (picker === 'group' ? 'cursor-pointer' : 'cursor-text')}
          onDoubleClick={!isPicker ? () => { setEditName(category.name); setEditing(true); } : undefined}
          title={!isPicker ? '双击重命名' : undefined}
        >
          {category.name}
        </span>
      )}
      <span className="shrink-0 text-[10px] text-muted-foreground">
        {visibleAssets.length} 个
      </span>
      {selectedGroup && (
        <span className="flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="h-2.5 w-2.5" />
        </span>
      )}
      {!isPicker && (
        <>
          {insertMode ? (
            // 插入选择模式：插入 / 插入到分组 / 取消
            <>
              <button
                type="button"
                disabled={insertSelected.length === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  const urls = imageAssets.filter((a) => insertSelected.includes(a.id)).map((a) => a.url);
                  onInsertImagesToCanvas?.(urls, {});
                  setInsertMode(false);
                  setInsertSelected([]);
                }}
                className="rounded px-1.5 py-0.5 text-[11px] text-primary transition hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                插入{insertSelected.length > 0 ? `(${insertSelected.length})` : ''}
              </button>
              <button
                type="button"
                disabled={insertSelected.length === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  const urls = imageAssets.filter((a) => insertSelected.includes(a.id)).map((a) => a.url);
                  onInsertImagesToCanvas?.(urls, { group: true, groupName: category.name });
                  setInsertMode(false);
                  setInsertSelected([]);
                }}
                className="rounded px-1.5 py-0.5 text-[11px] text-primary transition hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                插入到分组
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setInsertMode(false); setInsertSelected([]); }}
                className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:text-foreground"
              >
                取消
              </button>
            </>
          ) : (
            <>
              {onInsertImagesToCanvas && imageAssets.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <button
                        type="button"
                        className="rounded p-1 text-muted-foreground transition hover:text-primary"
                        onClick={(e) => e.stopPropagation()}
                        title="插入到画布"
                      />
                    }
                  >
                    <CopyPlus className="h-3 w-3" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                    <DropdownMenuItem onClick={() => { setInsertMode(true); setInsertSelected([]); }}>
                      选择插入
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onInsertImagesToCanvas(imageAssets.map((a) => a.url), {})}>
                      全部插入
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onInsertImagesToCanvas(imageAssets.map((a) => a.url), { group: true, groupName: category.name })}>
                      全部插入到新分组
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <button
                type="button"
                className="rounded p-1 text-muted-foreground transition hover:text-primary"
                onClick={(e) => { e.stopPropagation(); setEditName(category.name); setEditing(true); }}
                title="重命名"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                className="rounded p-1 text-muted-foreground transition hover:text-destructive"
                onClick={(e) => { e.stopPropagation(); handleDelete(); }}
                title="删除分类"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </>
          )}
        </>
      )}
    </>
  );

  const headerEl = (
    <div
      className={
        'flex items-center gap-1.5 border-b border-border px-2 py-1.5 '
        + (picker === 'group' ? 'cursor-pointer select-none' : '')
      }
    >
      {headerInner}
    </div>
  );

  // 图片网格：限高 400px，超出组内滚动（三种渲染路径共用 gridEl）
  const gridEl = visibleAssets.length > 0 && (
    <div className="max-h-[400px] overflow-y-auto p-2">
      <div
        className="grid gap-1.5"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(56px, 1fr))' }}
      >
        {visibleAssets.map((ast) => getAssetType(ast) === 'text' ? (
          <TextAssetThumb
            key={ast.id}
            asset={ast}
            categoryId={category.id}
            onRemove={onRemoveAsset ? () => onRemoveAsset(ast.id) : undefined}
            onUpdateTitle={onUpdateAsset ? (title) => onUpdateAsset(ast.id, { title }) : undefined}
          />
        ) : (
          <AssetThumb
            key={ast.id}
            asset={ast}
            categoryId={category.id}
            picker={picker}
            selected={selectedAssetKeys?.includes(`${category.id}#${ast.id}`)}
            onToggle={() => onToggleAsset?.(category.id, ast)}
            onRemove={onRemoveAsset ? () => onRemoveAsset(ast.id) : undefined}
            onUpdateTitle={onUpdateAsset ? (title) => onUpdateAsset(ast.id, { title }) : undefined}
            insertSelect={insertMode}
            insertChecked={insertSelected.includes(ast.id)}
            onInsertCheck={() => setInsertSelected((prev) =>
              prev.includes(ast.id) ? prev.filter((x) => x !== ast.id) : [...prev, ast.id],
            )}
          />
        ))}
      </div>
    </div>
  );

  // 上传入口（picker 模式 / 插入选择模式 隐藏；已有素材的分类不展示占位，拖文件到整卡即上传）
  const uploadEl = !isPicker && !insertMode && assets.length === 0 && (
    <div className="p-2 pt-0">
      <FileUpload
        value={fuValue}
        onChange={handleFilesChange}
        accept={ASSET_UPLOAD_ACCEPT}
        maxFiles={0}
        placeholder="上传图片、md 或 txt 到此分类"
        className="[&>div:first-child]:py-4 [&>div:first-child]:px-2"
      />
    </div>
  );

  // picker='group' 时整张卡片可点击选中（用 div+role 避免 button 嵌 button）
  if (picker === 'group') {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onToggleGroup?.(category)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggleGroup?.(category); } }}
        className={
          'block cursor-pointer rounded-lg border bg-background p-0 text-left transition '
          + (selectedGroup ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-primary/50')
        }
      >
        {headerEl}
        {gridEl}
      </div>
    );
  }

  // 正常模式 / picker='image'：Dropzone 仅正常模式包裹
  if (isPicker) {
    return (
      <div className="rounded-lg border border-border bg-background">
        {headerEl}
        {gridEl}
      </div>
    );
  }

  return (
    <Dropzone
      onFiles={handleDropFiles}
      accept={ASSET_UPLOAD_ACCEPT}
      className="mt-2 rounded-lg first:mt-0"
    >
      <div
        className={
          'relative rounded-lg border bg-background transition-colors '
          + (moveOver
            ? 'border-primary ring-2 ring-primary bg-primary/5'
            : fileOver ? 'border-primary' : 'border-border')
        }
        onDragOver={handleCardDragOver}
        onDragLeave={handleCardDragLeave}
        onDrop={handleCardDrop}
      >
        {headerEl}
        {gridEl}
        {uploadEl}
        {fileOver && (
          <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center gap-1.5 rounded-lg bg-background/85">
            <UploadCloud className="h-6 w-6 text-primary" />
            <p className="text-xs font-medium text-primary">松开鼠标，上传到「{category.name}」</p>
          </div>
        )}
      </div>
    </Dropzone>
  );
}

// 库内图片拖拽移动协议：dragstart 写入此 MIME，drop 时识别为「移动」而非「上传」
const ASSET_MOVE_MIME = 'application/x-asset-move';

// 文本仅使用库内移动协议；不传图片 Gallery/画布图片拖拽协议。
function TextAssetThumb({ asset, categoryId, onRemove, onUpdateTitle }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [remoteText, setRemoteText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const displayName = asset.title || asset.name || '文本素材';
  const hasText = typeof asset.text === 'string' || typeof asset.content === 'string';
  const text = hasText ? getAssetText(asset) : remoteText;

  // 兼容旧的仅 URL 文本素材；新上传的文件始终直接读取持久化 text（包括空文件）。
  useEffect(() => {
    if (!open || hasText || !asset.url) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setRemoteText('');
    fetch(asset.url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((value) => { if (!controller.signal.aborted) setRemoteText(value); })
      .catch((err) => { if (!controller.signal.aborted) setError(`读取文本失败：${err.message}`); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, hasText, asset.url]);

  const commitTitle = () => {
    setEditing(false);
    const title = titleDraft.trim();
    if (title !== (asset.title || '')) onUpdateTitle?.(title || undefined);
  };

  return (
    <>
      <div
        className="group relative aspect-square overflow-hidden rounded border border-border bg-muted"
        draggable={!!onRemove && !editing}
        onDragStart={(e) => {
          e.dataTransfer.setData(ASSET_MOVE_MIME, JSON.stringify({ assetId: asset.id, fromCategoryId: categoryId }));
          e.dataTransfer.effectAllowed = 'move';
        }}
        title={`${displayName}${asset.name ? `（${asset.name}）` : ''}`}
      >
        {editing ? (
          <input
            autoFocus
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTitle();
              if (e.key === 'Escape') setEditing(false);
            }}
            onBlur={commitTitle}
            placeholder="标题"
            className="absolute inset-x-0 top-0 z-30 w-full rounded border border-border bg-background px-1 py-0.5 text-[10px] outline-none focus:border-primary"
          />
        ) : (
          <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} className="flex h-full w-full flex-col gap-1 overflow-hidden p-1 text-left">
            <span className="w-full text-center text-[10px] font-medium text-primary">{(/\.md$/i.test(asset.name || '') || /markdown/i.test(asset.mimeType || '')) ? 'MD' : 'TXT'}</span>
            <span className="min-h-0 flex-1 overflow-hidden whitespace-pre-wrap break-words text-[10px] text-muted-foreground">{text.slice(0, 200) || (hasText ? '空文本' : '点击预览')}</span>
            <span className="w-full truncate text-[10px] font-medium">{displayName}</span>
            {asset.name && asset.name !== displayName && <span className="w-full truncate text-[10px] text-muted-foreground">{asset.name}</span>}
          </button>
        )}
        {onUpdateTitle && !editing && (
          <button type="button" title="编辑标题" onClick={(e) => { e.stopPropagation(); setTitleDraft(asset.title || ''); setEditing(true); }} className="absolute left-0.5 top-0.5 z-20 flex size-4 items-center justify-center rounded bg-background/80 text-muted-foreground transition hover:text-primary">
            <Pencil className="h-2.5 w-2.5" />
          </button>
        )}
        {onRemove && !editing && (
          <button type="button" title="删除文本" onClick={(e) => { e.stopPropagation(); onRemove(); }} className="absolute right-0.5 top-0.5 z-20 flex size-4 items-center justify-center rounded bg-background/80 text-muted-foreground transition hover:text-destructive">
            <Trash2 className="h-2.5 w-2.5" />
          </button>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onClick={(e) => e.stopPropagation()} className="flex flex-col" style={{ width: '760px', maxWidth: 'calc(100vw - 32px)', maxHeight: '80vh' }}>
          <DialogHeader><DialogTitle>{displayName}</DialogTitle></DialogHeader>
          <p className="truncate text-xs text-muted-foreground">{asset.name}</p>
          <div className="min-h-0 flex-1 overflow-auto rounded border border-border bg-muted p-3">
            <pre className="whitespace-pre-wrap break-words text-sm" style={{ overflowWrap: 'anywhere' }}>{hasText ? text || '（空文本）' : loading ? '读取中…' : error || text || '（空文本）'}</pre>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ============ 单张资产缩略图 ============
function AssetThumb({ asset, categoryId, picker, selected, onToggle, onRemove, onUpdateTitle, insertSelect, insertChecked, onInsertCheck }) {
  const isPickerImage = picker === 'image';
  // 标题 inline 编辑态
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  // 展示名：优先 title（可读标题），其次 name（文件名）
  const displayName = asset.title || asset.name;
  const openCanvasGallery = useCanvasGallery();
  const handleClick = () => {
    if (isPickerImage) {
      onToggle?.();
    } else {
      openCanvasGallery([{ src: asset.url, type: 'image', alt: displayName, fileName: asset.name }], 0);
    }
  };

  const startEditTitle = (setHoverOpen) => (e) => {
    e.stopPropagation();
    setTitleDraft(asset.title || '');
    setEditingTitle(true);
    setHoverOpen(false);
  };
  const commitTitle = () => {
    setEditingTitle(false);
    const v = titleDraft.trim();
    if (onUpdateTitle && v !== (asset.title || '')) onUpdateTitle(v || undefined);
  };

  // 默认模式：img 可拖拽，拖起时把移动协议写入 dataTransfer 并关闭 HoverCard
  // 同时写入画布图片拖拽协议（CANVAS_DROP_MIME）：拖到画布时按 url 建 imageDisplay 节点。
  // 拖到库内其他分类时由 handleCardDrop 优先识别 ASSET_MOVE_MIME 处理为移动，两者互不干扰。
  const handleDragStart = (setHoverOpen) => (e) => {
    const payload = JSON.stringify({ assetId: asset.id, fromCategoryId: categoryId });
    e.dataTransfer.setData(ASSET_MOVE_MIME, payload);
    e.dataTransfer.setData('text/plain', payload); // 兜底
    setCanvasImageDragData(e.dataTransfer, [asset.url]);
    e.dataTransfer.effectAllowed = 'copyMove';
    setHoverOpen(false);
  };

  // picker='image'：可选中缩略图
  if (isPickerImage) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle?.(); } }}
        title={displayName || '点击选中'}
        className={
          'group relative aspect-square cursor-pointer overflow-hidden rounded border transition '
          + (selected ? 'border-primary ring-2 ring-primary' : 'border-border hover:border-primary/50')
        }
      >
        <img
          src={asset.thumb || asset.url}
          alt={asset.name || ''}
          className="h-full w-full object-cover"
          loading="lazy"
        />
        {selected && (
          <div className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded bg-primary text-primary-foreground">
            <Check className="h-2.5 w-2.5" />
          </div>
        )}
      </div>
    );
  }

  // 插入选择模式：整张图可点选，显示选中角标，不进入 hover 预览
  if (insertSelect) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onInsertCheck}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onInsertCheck?.(); } }}
        title={displayName || '点击选中'}
        className={
          'group relative aspect-square cursor-pointer overflow-hidden rounded border transition '
          + (insertChecked ? 'border-primary ring-2 ring-primary' : 'border-border hover:border-primary/50')
        }
      >
        <img
          src={asset.thumb || asset.url}
          alt={displayName || ''}
          className="h-full w-full object-cover"
          loading="lazy"
        />
        {insertChecked && (
          <div className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded bg-primary text-primary-foreground">
            <Check className="h-2.5 w-2.5" />
          </div>
        )}
      </div>
    );
  }

  // 默认：预览 + 删除 + 改标题（复用 ImageHoverCard）
  return (
    <ImageHoverCard
      url={asset.url}
      title={displayName}
      className="cursor-pointer"
      renderTrigger={({ setHoverOpen }) => (
        <>
          {editingTitle ? (
            // 标题编辑态：覆盖一个 input，回车/失焦提交，Esc 取消
            <div className="absolute inset-0 z-30 flex items-center bg-background/90 p-1" onClick={(e) => e.stopPropagation()}>
              <input
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                onBlur={commitTitle}
                placeholder="标题"
                className="w-full rounded border border-border bg-background px-1 py-0.5 text-[10px] outline-none focus:border-primary nodrag nopan nowheel"
              />
            </div>
          ) : (
            <button type="button" onClick={handleClick} className="block h-full w-full overflow-hidden rounded">
              <img
                src={asset.thumb || asset.url}
                alt={displayName || ''}
                className="h-full w-full cursor-grab object-cover transition hover:opacity-80 active:cursor-grabbing"
                loading="lazy"
                draggable
                onDragStart={handleDragStart(setHoverOpen)}
              />
            </button>
          )}
          {onUpdateTitle && !editingTitle && (
            <button
              type="button"
              onClick={startEditTitle(setHoverOpen)}
              className="absolute left-0.5 top-0.5 z-20 flex size-4 items-center justify-center rounded bg-background/80 text-muted-foreground opacity-0 transition hover:bg-primary hover:text-primary-foreground group-hover:opacity-100"
              title="编辑标题"
            >
              <Pencil className="h-2.5 w-2.5" />
            </button>
          )}
          {onRemove && !editingTitle && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onRemove(); }}
              className="absolute right-0.5 top-0.5 z-20 flex size-4 items-center justify-center rounded bg-background/80 text-muted-foreground opacity-0 transition hover:bg-destructive hover:text-destructive-foreground group-hover:opacity-100"
              title="删除图片"
            >
              <Trash2 className="h-2.5 w-2.5" />
            </button>
          )}
        </>
      )}
    />
  );
}
