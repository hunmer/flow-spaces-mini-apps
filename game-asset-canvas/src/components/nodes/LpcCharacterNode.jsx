import { useState } from 'react';
import NodeShell from './NodeShell';
import LpcCharacterDialog from '../LpcCharacterDialog';
import { NODE_TYPES } from '../../utils/constants';

/**
 * 角色素材生成节点：LPC 通用角色精灵表（vendor Universal-LPC-Spritesheet-Character-Generator）。
 *
 * 节点本体不带表单：只提供一个「打开角色工坊」按钮，在对话框里加载
 * vendor 构建产物（同源路径段 URL，见 utils/lpc-workshop.js）。
 * 工坊页面由 lpc-bridge.js 注入「 导出到画布」按钮，导出的完整
 * spritesheet PNG（如 832×3456，含行走/挥剑/射击/施法等动画帧）经宿主
 * 上传后写 data.output.images，可连线下游。
 */
export default function LpcCharacterNode({ id, nodeType, data, selected, sourceHandle }) {
  const [open, setOpen] = useState(false);

  // Dialog 导出回传：直接写节点产出（不经执行管线，同 3D导演台/建筑工坊）
  const handleSave = (urls) => {
    data.onUpdate?.({
      status: 'done',
      output: { images: urls },
      error: undefined,
      statusMsg: '',
    });
  };

  return (
    <NodeShell
      id={id}
      nodeType={nodeType || NODE_TYPES.lpcCharacter}
      data={data}
      selected={selected}
      targetHandle
      sourceHandle
    >
      <p className="text-[10px] leading-snug text-muted-foreground">
        LPC 通用角色精灵表工坊：挑选身体/发型/服装/武器等部件，生成含行走、挥剑、施法等动画的完整 spritesheet（浏览器本地合成）
      </p>

      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
      >
        🧙 打开角色工坊
      </button>

      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <LpcCharacterDialog
        open={open}
        onSave={handleSave}
        onClose={() => setOpen(false)}
      />
    </NodeShell>
  );
}
