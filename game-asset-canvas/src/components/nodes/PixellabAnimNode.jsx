import { useState } from 'react';
import NodeShell from './NodeShell';
import PixellabAnimDialog from '../PixellabAnimDialog';
import { NODE_TYPES } from '../../utils/constants';

/**
 * 动作模板预览节点：iframe 加载 vendor/pixellab-anim 构建产物
 * （pixellab.ai "Template Motion" 复刻，见 utils/pixellab-anim.js）。
 *
 * 节点本体不带表单：提供「打开动作预览」按钮，在对话框里加载
 * 49 个 mannequin 骨骼动作 × 8 朝向的预览页。
 * 对话框内「导入到画布」会上传导出产物并写入节点产出：
 *   视频 → data.output.videos；序列帧/精灵图 → data.output.images。
 * NodeShell 自动渲染产出（NodeShell.jsx:134-136），下游节点可连线消费。
 */
export default function PixellabAnimNode({ id, nodeType, data, selected, sourceHandle }) {
  const [open, setOpen] = useState(false);

  // { images?: string[], videos?: string[] }，与节点既有产出合并（各自字段以本次导出为准）
  const handleSave = ({ images, videos }) => {
    const prev = data?.output || {};
    data.onUpdate?.({
      status: 'done',
      output: {
        images: images ?? prev.images ?? [],
        videos: videos ?? prev.videos ?? [],
      },
      error: undefined,
      statusMsg: '',
    });
  };

  return (
    <NodeShell
      id={id}
      nodeType={nodeType || NODE_TYPES.pixellabAnim}
      data={data}
      selected={selected}
      targetHandle
      sourceHandle
    >
      <p className="text-[10px] leading-snug text-muted-foreground">
        49 个 mannequin 骨骼动作 × 8 朝向（2400+ 帧），分类筛选 + 8fps 循环播放 + 帧滑块，可导出视频/帧序列/精灵表并导入为节点产出
      </p>

      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
      >
        🏃 打开动作模板预览
      </button>

      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <PixellabAnimDialog
        open={open}
        onClose={() => setOpen(false)}
        onSave={handleSave}
      />
    </NodeShell>
  );
}
