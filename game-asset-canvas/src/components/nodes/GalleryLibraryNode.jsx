import { useState } from 'react';
import { X } from '@flow-spaces/ui';
import NodeShell from './NodeShell';
import GalleryLibraryDialog from '../GalleryLibraryDialog';
import { GALLERY_LIBRARIES } from '../../data/gallery';
import { NODE_TYPES } from '../../utils/constants';

/**
 * 通用图库节点（服装写实/服装动画/脸型/姿势/深度/二次元共用一个组件）。
 * 卡片只放概要与「打开编辑器」入口，完整浏览/搜索/多选界面在 GalleryLibraryDialog 弹窗中。
 * 弹窗关闭时把浏览状态（category/keyword/selectedIds）写回 data；
 * 「应用为输出」额外写入 status/output.images 供下游连线消费；
 * 「导入画布」经 data.onExportImages 在画布上批量创建图片展示节点。
 */
const MAX_THUMBS = 6;

export default function GalleryLibraryNode({ id, type, data, selected }) {
  const onUpdate = data?.onUpdate;
  const [dialogOpen, setDialogOpen] = useState(false);

  const library = GALLERY_LIBRARIES[type] || GALLERY_LIBRARIES[NODE_TYPES.costumeGallery];

  const category = typeof data?.category === 'string' ? data.category : '';
  const keyword = typeof data?.keyword === 'string' ? data.keyword : '';
  const selectedIds = Array.isArray(data?.selectedIds) ? data.selectedIds : [];

  return (
    <NodeShell
      id={id}
      nodeType={type}
      data={data}
      selected={selected}
      sourceHandle
      toolbarActions={[
        {
          label: '清空',
          icon: <X className="h-3.5 w-3.5" />,
          title: '清空已选',
          onClick: () => onUpdate?.({ selectedIds: [], status: 'idle', output: { images: [] } }),
          disabled: !selectedIds.length,
        },
      ]}
    >
      {/* 概要 */}
      <div className="text-[11px] leading-relaxed text-muted-foreground">
        {library.TITLE} · {library.COUNT} 张 · {library.CATEGORIES.length} 分类
      </div>

      {/* 已选预览 */}
      {selectedIds.length ? (
        <div className="flex items-center gap-1">
          {selectedIds.slice(0, MAX_THUMBS).map((cid) => (
            <img
              key={cid}
              src={library.thumbUrl(cid)}
              alt={cid}
              loading="lazy"
              draggable={false}
              className="h-12 w-9 rounded border border-border bg-muted object-cover"
            />
          ))}
          {selectedIds.length > MAX_THUMBS && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
              +{selectedIds.length - MAX_THUMBS}
            </span>
          )}
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">已选 {selectedIds.length}</span>
        </div>
      ) : (
        <div className="rounded-md border border-dashed border-border px-2 py-3 text-center text-[11px] text-muted-foreground">
          尚未选择图片
        </div>
      )}

      {/* 打开编辑器 */}
      <button
        type="button"
        onClick={() => setDialogOpen(true)}
        className="nodrag w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
      >
        打开{library.TITLE}编辑器
      </button>

      <GalleryLibraryDialog
        open={dialogOpen}
        library={library}
        initialCategory={category}
        initialKeyword={keyword}
        initialSelectedIds={selectedIds}
        onApply={(patch) => onUpdate?.(patch)}
        onClose={() => setDialogOpen(false)}
        onExportImages={(urls) => data?.onExportImages?.(urls)}
      />
    </NodeShell>
  );
}
