import { Fragment, useState } from 'react';
import {
  ContextMenu, ContextMenuTrigger, ContextMenuContent,
  ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator,
  ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent,
} from '@flow-spaces/ui';
import { createNodePickerOptions } from './AddNodeMenuItems';
import ImageSelectionMenuItems from './ImageSelectionMenuItems';
import { groupContextMenuOptions } from '../../utils/canvas-context-menu';
import useImportImagesPicker from '../../hooks/useImportImagesPicker';

/**
 * 画布右键菜单。
 * 从 Canvas.jsx 抽出。结构：
 *   <ContextMenu>
 *     <ContextMenuTrigger render={<画布容器 div/>}>  ← children：ReactFlow 等
 *       {children}
 *     </ContextMenuTrigger>
 *     <ContextMenuContent>
 *       <AddNodeMenuItems/>  ← 节点类型列表
 *     </ContextMenuContent>
 *   </ContextMenu>
 *
 * ContextMenuTrigger 用 render prop 包裹画布容器（Base UI 的 render 自动合并 ref/props/children）。
 * onContextMenu 只记录右键处的画布坐标供建节点（浮层定位/关闭由 Base UI 管）。
 *
 * 菜单项「导入」（仅空白处右键出现）：复用工具栏「导入图片」逻辑（useImportImagesPicker），
 * 导入的图片落在打开菜单的右键位置。
 *
 * @param {object} props
 * @param {React.ReactElement} props.triggerElement  画布容器 div（带 ref/onDrop/onDragOver/onContextMenu）
 * @param {React.ReactNode} props.children           ReactFlow 等主体内容（放进 trigger 内）
 * @param {Function} props.onPick  (type, dataPatch?) => void  右键选中节点类型后在右键位置建节点
 * @param {object} props.imageSelectionMenuProps 图片选择共享动作参数
 * @param {(nodeId:string,url:string)=>void} props.onSelectContextImage 确保右键图片进入选择集
 * @param {(files: File[], position?: {x:number,y:number}) => Promise} [props.onImportImages]
 *   导入图片并建节点；缺省（宿主无上传能力）时「导入」项禁用
 * @param {{x:number,y:number}|null} [props.contextMenuPosition] 打开菜单时右键处的画布坐标（导入图片的落点）
 */
export default function CanvasContextMenu({
  triggerElement, children, onPick, imageSelectionMenuProps, onSelectContextImage,
  groupMenuProps, onImportImages, contextMenuPosition,
}) {
  const [open, setOpen] = useState(false);
  const [showImageMenu, setShowImageMenu] = useState(false);
  const importImagesPicker = useImportImagesPicker(onImportImages);

  const handleOpenChange = (nextOpen, eventDetails) => {
    if (!nextOpen) {
      setOpen(false);
      setShowImageMenu(false);
      return;
    }
    const target = eventDetails.event?.target;
    if (target?.closest?.('[data-slot="dialog-content"]')) {
      eventDetails.cancel();
      return;
    }
    // 右键落在 ReactFlow 节点上：放行给节点自有的右键菜单，避免画布菜单叠加弹出。
    if (target?.closest?.('.react-flow__node')) {
      eventDetails.cancel();
      return;
    }
    const imageTarget = target?.closest?.('[data-image-selection-url]');
    const nodeId = imageTarget?.dataset?.imageSelectionNodeId;
    const url = imageTarget?.dataset?.imageSelectionUrl;
    if (nodeId && url) {
      onSelectContextImage?.(nodeId, url);
      setShowImageMenu(true);
    } else {
      setShowImageMenu(false);
    }
    setOpen(true);
  };

  const nodeOptions = createNodePickerOptions(onPick);
  const nodeMenuGroups = groupContextMenuOptions(nodeOptions);

  return (
    <>
    <ContextMenu open={open} onOpenChange={handleOpenChange}>
      <ContextMenuTrigger render={triggerElement}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        {groupMenuProps?.group && (
          <>
            <ContextMenuSub>
              <ContextMenuSubTrigger>分组菜单</ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-44">
                <ContextMenuItem
                  onClick={() => {
                    groupMenuProps.onUngroup?.(groupMenuProps.group.id);
                    setOpen(false);
                  }}
                >
                  解除分组
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={!groupMenuProps.assets?.length}
                  onClick={() => {
                    groupMenuProps.onAddToAssets?.();
                    setOpen(false);
                  }}
                >
                  添加到素材库
                </ContextMenuItem>
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuSeparator />
          </>
        )}
        {showImageMenu ? (
          <ContextMenuGroup>
            <ContextMenuLabel>已选 {imageSelectionMenuProps?.selectedCount || 0} 张</ContextMenuLabel>
            <ContextMenuSeparator />
            <ImageSelectionMenuItems
              {...imageSelectionMenuProps}
              renderSeparator={() => <ContextMenuSeparator />}
              renderItem={({ id, label, Icon, onClick, disabled, loading }) => (
                <ContextMenuItem key={id} onClick={onClick} disabled={disabled}>
                  <Icon className={loading ? 'animate-spin' : undefined} />
                  {label}
                </ContextMenuItem>
              )}
            />
          </ContextMenuGroup>
        ) : (
          <ContextMenuSub>
            <ContextMenuSubTrigger>选择节点</ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-52">
              {nodeMenuGroups.map((group) => (
                <ContextMenuSub key={group.label}>
                  <ContextMenuSubTrigger>{group.label}</ContextMenuSubTrigger>
                  <ContextMenuSubContent className="w-52">
                    {group.items.map((option) => (
                      <ContextMenuItem
                        key={option.value}
                        title={option.description}
                        onClick={() => {
                          option.onSelect?.();
                          setOpen(false);
                        }}
                      >
                        {option.label}
                      </ContextMenuItem>
                    ))}
                  </ContextMenuSubContent>
                </ContextMenuSub>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {!showImageMenu && (
          <ContextMenuItem
            disabled={importImagesPicker.importing || !onImportImages}
            onClick={() => {
              setOpen(false);
              // 必须用箭头函数包装 pick：直接传 pick 会把 click event 当成 position。
              importImagesPicker.pick(contextMenuPosition);
            }}
          >
            {importImagesPicker.importing ? '导入中…' : '导入'}
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
    {/* 导入用的隐藏 file input：放在菜单外部，菜单关闭/卸载不影响它，且不占布局 */}
    <input {...importImagesPicker.inputProps} />
    </>
  );
}
