import { useMemo, useState } from 'react';
import NodeShell from './NodeShell';
import CharacterStageDialog, { buildStagePresets, resolveStagePreset } from '../CharacterStageDialog';
import { NODE_TYPES } from '../../utils/constants';

/**
 * 角色舞台节点：接收精灵表图片输入 + 预设角色移动/动作预览面板。
 *
 * - 预设：默认「剑与魔法角色包 · 免费合集」（20 张 64×64×6×13 精灵表，
 *   src/assets/character-presets/free-character-pack）；上游输入图片同样按
 *   6 列 × 13 行网格切帧作为自定义预设。
 * - 面板（CharacterStageDialog）：左侧网格舞台，光标点击/拖动（或 WASD/方向键）
 *   驱动角色四向移动（第 8/9/10 行动画，向右镜像）；右侧 13 行动作列表点击播放。
 * - 预设选择持久化在 data.stagePrefs.sheetId（pack:<i> / input:<i>）。
 */
export default function CharacterStageNode({ id, nodeType, data, selected }) {
  const [open, setOpen] = useState(false);
  const inputImages = Array.isArray(data?.images) ? data.images.filter(Boolean) : [];
  const imagesKey = inputImages.join('\n');
  const stagePrefs = data?.stagePrefs || {};

  const presets = useMemo(() => buildStagePresets(inputImages), [imagesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const preset = resolveStagePreset(presets, stagePrefs.sheetId);

  // 面板内切换预设 → 写节点 data（局部 patch，遵守 updateNodeData 约定）
  const handleSheetIdChange = (sheetId) => {
    data.onUpdate?.({ stagePrefs: { ...stagePrefs, sheetId } });
  };

  return (
    <NodeShell
      id={id}
      nodeType={nodeType || NODE_TYPES.characterStage}
      data={data}
      selected={selected}
      targetHandle
    >
      <p className="text-[10px] leading-snug text-muted-foreground">
        角色舞台：选择预设角色（剑与魔法免费合集 20 套）或上游输入精灵表，光标/WASD 控制人物四向移动，右侧动作列表点击播放
      </p>

      <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="truncate">
          预设：{preset ? `${preset.kind === 'input' ? '📥 ' : ''}${preset.name}` : '无可用预设'}
        </span>
        <span className="shrink-0">{inputImages.length > 0 ? `已接收 ${inputImages.length} 张输入图` : '可连线接收精灵表图片'}</span>
      </div>

      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
      >
        🎭 打开角色舞台
      </button>

      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <CharacterStageDialog
        open={open}
        onClose={() => setOpen(false)}
        inputImages={inputImages}
        sheetId={stagePrefs.sheetId}
        onSheetIdChange={handleSheetIdChange}
      />
    </NodeShell>
  );
}
