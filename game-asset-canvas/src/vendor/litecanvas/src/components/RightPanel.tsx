import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Paintbrush,
  Pencil,
  Pipette,
  Plus,
  Scissors,
  Shapes,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import {
  EditorLayer,
  ShapeStyleMode,
  TextAlign,
} from '../types/editor';
import { COLOR_SWATCHES, TEXT_PRESETS } from '../utils/presets';
import {
  removeImageBackground,
  removeImageColorKey,
} from '../services/backgroundRemoval';

function LayerTypeIcon({ type }: { type: EditorLayer['type'] }) {
  switch (type) {
    case 'image':
      return <ImageIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />;
    case 'paint':
      return <Layers className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />;
    case 'shape':
      return <Shapes className="w-3.5 h-3.5 text-slate-500 shrink-0" />;
    case 'text':
      return <Type className="w-3.5 h-3.5 text-slate-500 shrink-0" />;
    case 'draw':
      return <Paintbrush className="w-3.5 h-3.5 text-slate-500 shrink-0" />;
  }
}

export function RightPanel() {
  const {
    documents,
    activeDocId,
    rightPanelOpen,
    selectLayer,
    updateLayer,
    deleteLayer,
    duplicateLayer,
    toggleLayerVisibility,
    toggleLayerLock,
    renameLayer,
    reorderLayers,
    moveLayerStep,
    setDocumentBackground,
    addBlankLayer,
    clearPaintLayer,
    setActiveTool,
    cutoutMode,
    cutoutKeyColor,
    isRemovingBg,
    cutoutTolerance,
    cutoutFeather,
    setCutoutSettings,
    applyCutoutToLayer,
  } = useEditorStore();

  const activeDoc = documents.find((d) => d.id === activeDocId) || null;
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  if (!rightPanelOpen || !activeDoc) {
    return null;
  }

  const selectedLayer =
    activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) || null;

  const commitLayerRename = () => {
    if (renamingId && renameText.trim()) {
      renameLayer(renamingId, renameText.trim());
    }
    setRenamingId(null);
  };

  const handleQuickCutout = async (
    layerId: string,
    src: string,
    modeOverride?: 'color' | 'auto'
  ) => {
    if (isRemovingBg) return;
    const mode = modeOverride ?? cutoutMode;
    setCutoutSettings({
      isRemovingBg: true,
      isPickingCutoutColor: false,
      cutoutError: null,
    });
    try {
      const result =
        mode === 'color'
          ? await removeImageColorKey(src, cutoutKeyColor, {
              tolerance: cutoutTolerance,
              feather: cutoutFeather,
            })
          : await removeImageBackground(src, {
              tolerance: cutoutTolerance,
              feather: cutoutFeather,
            });
      applyCutoutToLayer(layerId, result);
    } catch (err) {
      setCutoutSettings({
        isRemovingBg: false,
        cutoutError: err instanceof Error ? err.message : '抠图处理失败',
      });
    }
  };

  // Visual order: top layer first (index length-1 down to 0)
  const reversedLayers = [...activeDoc.layers]
    .map((layer, actualIndex) => ({ layer, actualIndex }))
    .reverse();

  return (
    <aside
      aria-label="属性与图层面板"
      className="w-72 h-full flex flex-col shrink-0 z-20 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800"
    >
      {/* Top Half: Contextual Inspector */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 overflow-y-auto max-h-[54%] space-y-4">
        {selectedLayer ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                属性 · {selectedLayer.name}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label="复制当前图层"
                  onClick={() => duplicateLayer(selectedLayer.id)}
                  className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  title="复制图层"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="删除当前图层"
                  onClick={() => deleteLayer(selectedLayer.id)}
                  className="p-1 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  title="删除图层"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Position, Dimensions, Rotation & Opacity */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                  X
                </label>
                <input
                  type="number"
                  aria-label="图层 X 坐标"
                  value={Math.round(selectedLayer.x)}
                  onChange={(e) =>
                    updateLayer(selectedLayer.id, { x: Number(e.target.value) })
                  }
                  className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                  Y
                </label>
                <input
                  type="number"
                  aria-label="图层 Y 坐标"
                  value={Math.round(selectedLayer.y)}
                  onChange={(e) =>
                    updateLayer(selectedLayer.id, { y: Number(e.target.value) })
                  }
                  className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                  旋转°
                </label>
                <input
                  type="number"
                  aria-label="图层旋转角度"
                  value={Math.round(selectedLayer.rotation)}
                  onChange={(e) =>
                    updateLayer(selectedLayer.id, {
                      rotation: Number(e.target.value),
                    })
                  }
                  className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              {selectedLayer.type !== 'draw' && (
                <>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      W
                    </label>
                    <input
                      type="number"
                      aria-label="图层宽度"
                      min={8}
                      value={Math.round(selectedLayer.width)}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          width: Math.max(8, Number(e.target.value)),
                        })
                      }
                      className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      H
                    </label>
                    <input
                      type="number"
                      aria-label="图层高度"
                      min={8}
                      value={Math.round(selectedLayer.height)}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          height: Math.max(8, Number(e.target.value)),
                        })
                      }
                      className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </>
              )}

              <div className={selectedLayer.type === 'draw' ? 'col-span-3' : ''}>
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                  不透明度%
                </label>
                <input
                  type="number"
                  aria-label="图层不透明度"
                  min={0}
                  max={100}
                  value={Math.round(selectedLayer.opacity * 100)}
                  onChange={(e) =>
                    updateLayer(selectedLayer.id, {
                      opacity: Math.max(
                        0,
                        Math.min(1, Number(e.target.value) / 100)
                      ),
                    })
                  }
                  className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            {/* Layer Flip */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  updateLayer(selectedLayer.id, {
                    scaleX: -selectedLayer.scaleX,
                    x:
                      selectedLayer.scaleX > 0
                        ? selectedLayer.x + selectedLayer.width
                        : selectedLayer.x - selectedLayer.width,
                  })
                }
                className="flex-1 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                <span>水平翻转</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateLayer(selectedLayer.id, {
                    scaleY: -selectedLayer.scaleY,
                    y:
                      selectedLayer.scaleY > 0
                        ? selectedLayer.y + selectedLayer.height
                        : selectedLayer.y - selectedLayer.height,
                  })
                }
                className="flex-1 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <FlipVertical2 className="w-3.5 h-3.5" />
                <span>垂直翻转</span>
              </button>
            </div>

            {/* IMAGE LAYER SPECIFIC */}
            {selectedLayer.type === 'image' && (
              <div className="pt-1 space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isRemovingBg}
                    onClick={() =>
                      handleQuickCutout(selectedLayer.id, selectedLayer.src, 'color')
                    }
                    className="py-2 px-2.5 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap"
                  >
                    {isRemovingBg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <span
                        className="w-3 h-3 rounded-xs border border-white/60 shrink-0"
                        style={{ backgroundColor: cutoutKeyColor }}
                      />
                    )}
                    <span>吸色抠图</span>
                  </button>

                  <button
                    type="button"
                    disabled={isRemovingBg}
                    onClick={() => {
                      setActiveTool('cutout');
                      setCutoutSettings({
                        cutoutMode: 'color',
                        isPickingCutoutColor: true,
                      });
                    }}
                    className="py-2 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap"
                  >
                    <Pipette className="w-3.5 h-3.5" />
                    <span>吸取颜色</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isRemovingBg}
                  onClick={() =>
                    handleQuickCutout(selectedLayer.id, selectedLayer.src, 'auto')
                  }
                  className="w-full py-1.5 px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>一键自动去背</span>
                </button>
              </div>
            )}

            {/* BLANK / PAINT LAYER SPECIFIC */}
            {selectedLayer.type === 'paint' && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>空白绘制层</span>
                  <span className="tabular-nums">
                    {selectedLayer.strokes.length} 笔触
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveTool('draw')}
                    className="h-8 px-2.5 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Paintbrush className="w-3.5 h-3.5" />
                    <span>在此层绘制</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedLayer.strokes.length === 0}
                    onClick={() => clearPaintLayer(selectedLayer.id)}
                    className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                  >
                    清空笔触
                  </button>
                </div>
              </div>
            )}

            {/* TEXT LAYER SPECIFIC */}
            {selectedLayer.type === 'text' && (
              <div className="space-y-3 pt-1 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label
                    htmlFor="inspector-text-content"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    文本内容
                  </label>
                  <textarea
                    id="inspector-text-content"
                    rows={2}
                    value={selectedLayer.text}
                    onChange={(e) =>
                      updateLayer(
                        selectedLayer.id,
                        { text: e.target.value },
                        false
                      )
                    }
                    onBlur={() => useEditorStore.getState().commitHistory()}
                    className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#2563EB] resize-none"
                  />
                </div>

                {/* Font Size & Alignment */}
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label
                      htmlFor="inspector-font-size"
                      className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                    >
                      字号 (px)
                    </label>
                    <input
                      id="inspector-font-size"
                      type="number"
                      min={10}
                      max={240}
                      value={selectedLayer.fontSize}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          fontSize: Math.max(10, Number(e.target.value)),
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>

                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      对齐
                    </span>
                    <div className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      {(
                        [
                          { id: 'left', label: '左对齐', icon: AlignLeft },
                          { id: 'center', label: '居中对齐', icon: AlignCenter },
                          { id: 'right', label: '右对齐', icon: AlignRight },
                        ] as Array<{
                          id: TextAlign;
                          label: string;
                          icon: React.ComponentType<{ className?: string }>;
                        }>
                      ).map((al) => {
                        const AIcon = al.icon;
                        return (
                          <button
                            key={al.id}
                            type="button"
                            aria-label={al.label}
                            onClick={() =>
                              updateLayer(selectedLayer.id, { align: al.id })
                            }
                            className={`w-7 h-7 rounded flex items-center justify-center transition-colors ${
                              selectedLayer.align === al.id
                                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            <AIcon className="w-3.5 h-3.5" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Preset Style Switcher */}
                <div>
                  <label
                    htmlFor="inspector-text-preset"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    预设风格
                  </label>
                  <select
                    id="inspector-text-preset"
                    value={selectedLayer.preset}
                    onChange={(e) => {
                      const meta = TEXT_PRESETS.find(
                        (p) => p.id === e.target.value
                      );
                      if (meta) {
                        updateLayer(selectedLayer.id, {
                          preset: meta.id,
                          fontFamily: meta.defaults.fontFamily,
                          fontStyle: meta.defaults.fontStyle,
                          fill: meta.defaults.fill,
                          stroke: meta.defaults.stroke,
                          strokeWidth: meta.defaults.strokeWidth,
                          letterSpacing: meta.defaults.letterSpacing,
                        });
                      }
                    }}
                    className="w-full h-8 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#2563EB]"
                  >
                    {TEXT_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Text Fill & Stroke Color */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      文字色
                    </span>
                    <input
                      type="color"
                      aria-label="文字颜色"
                      value={
                        selectedLayer.fill === 'transparent'
                          ? '#2563EB'
                          : selectedLayer.fill
                      }
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { fill: e.target.value })
                      }
                      className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      描边色
                    </span>
                    <input
                      type="color"
                      aria-label="文字描边颜色"
                      value={selectedLayer.stroke}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { stroke: e.target.value })
                      }
                      className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* SHAPE LAYER SPECIFIC */}
            {selectedLayer.type === 'shape' && (
              <div className="space-y-3 pt-1 border-t border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800">
                  {(
                    [
                      { id: 'filled', label: '填充' },
                      { id: 'outline', label: '描边' },
                      { id: 'gradient', label: '渐变' },
                    ] as Array<{ id: ShapeStyleMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        updateLayer(selectedLayer.id, { styleMode: m.id })
                      }
                      className={`py-1 text-xs font-medium rounded transition-colors ${
                        selectedLayer.styleMode === m.id
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {selectedLayer.styleMode === 'gradient' ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        起色
                      </span>
                      <input
                        type="color"
                        aria-label="形状渐变起始颜色"
                        value={selectedLayer.gradientStart}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            gradientStart: e.target.value,
                          })
                        }
                        className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        止色
                      </span>
                      <input
                        type="color"
                        aria-label="形状渐变结束颜色"
                        value={selectedLayer.gradientEnd}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            gradientEnd: e.target.value,
                          })
                        }
                        className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      颜色
                    </span>
                    <input
                      type="color"
                      aria-label="形状填充或描边主色"
                      value={selectedLayer.fill}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          fill: e.target.value,
                          ...(selectedLayer.styleMode === 'outline'
                            ? { stroke: e.target.value }
                            : {}),
                        })
                      }
                      className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    描边宽度
                  </span>
                  <input
                    type="number"
                    aria-label="形状描边宽度"
                    min={0}
                    max={40}
                    value={Math.round(selectedLayer.strokeWidth)}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, {
                        strokeWidth: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-16 h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums"
                  />
                </div>
              </div>
            )}
          </>
        ) : (
          /* DOCUMENT PROPERTIES WHEN NO LAYER SELECTED */
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                画布属性
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {activeDoc.width} × {activeDoc.height} px
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  画布背景
                </span>
                <input
                  type="color"
                  aria-label="自定义画布背景色"
                  value={
                    activeDoc.background === 'transparent'
                      ? '#FFFFFF'
                      : activeDoc.background
                  }
                  onChange={(e) => setDocumentBackground(e.target.value)}
                  className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                />
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setDocumentBackground('transparent')}
                  className={`h-7 px-2.5 rounded text-xs border transition-colors ${
                    activeDoc.background === 'transparent'
                      ? 'border-[#2563EB] text-[#2563EB] bg-blue-50 dark:bg-blue-950/40 font-medium'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  透明
                </button>
                {['#FFFFFF', '#F8FAFC', '#0F172A', '#FEF3C7', '#DBEAFE'].map(
                  (bg) => (
                    <button
                      key={bg}
                      type="button"
                      aria-label={`背景色 ${bg}`}
                      onClick={() => setDocumentBackground(bg)}
                      style={{ backgroundColor: bg }}
                      className={`w-7 h-7 rounded border transition-transform ${
                        activeDoc.background.toLowerCase() === bg.toLowerCase()
                          ? 'ring-2 ring-[#2563EB] scale-105'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                  )
                )}
              </div>
              { COLOR_SWATCHES.length > 0 && null }
            </div>
          </div>
        )}
      </div>

      {/* Bottom Half: Layer Manager */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              图层
            </span>
            <span className="text-xs text-slate-400 tabular-nums">
              {activeDoc.layers.length}
            </span>
          </div>

          <button
            type="button"
            aria-label="新建空白图层"
            onClick={() => addBlankLayer()}
            className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建图层</span>
          </button>
        </div>

        <div
          role="list"
          aria-label="图层列表"
          className="flex-1 overflow-y-auto p-2 space-y-1"
        >
          {reversedLayers.length === 0 ? (
            <div className="py-10 flex flex-col items-center gap-2.5 text-center text-xs text-slate-400 dark:text-slate-500">
              <span>暂无图层</span>
              <button
                type="button"
                onClick={() => addBlankLayer()}
                className="h-7 px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建空白图层</span>
              </button>
            </div>
          ) : (
            reversedLayers.map(({ layer, actualIndex }) => {
              const isSelected = activeDoc.selectedLayerId === layer.id;
              const isRenaming = renamingId === layer.id;
              const isDragTarget = dragOverIdx === actualIndex;

              return (
                <div
                  key={layer.id}
                  role="listitem"
                  draggable
                  onDragStart={() => setDragFromIdx(actualIndex)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverIdx(actualIndex);
                  }}
                  onDragLeave={() => {
                    if (dragOverIdx === actualIndex) setDragOverIdx(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFromIdx !== null && dragFromIdx !== actualIndex) {
                      reorderLayers(dragFromIdx, actualIndex);
                    }
                    setDragFromIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragFromIdx(null);
                    setDragOverIdx(null);
                  }}
                  className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs transition-colors border ${
                    isDragTarget
                      ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/40'
                      : isSelected
                      ? 'bg-blue-50 dark:bg-slate-800 border-blue-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                  } ${!layer.visible ? 'opacity-50' : ''}`}
                >
                  <GripVertical className="w-3.5 h-3.5 text-slate-400 cursor-grab shrink-0" />
                  <LayerTypeIcon type={layer.type} />

                  {isRenaming ? (
                    <input
                      type="text"
                      value={renameText}
                      aria-label="编辑图层名称"
                      autoFocus
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={commitLayerRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitLayerRename();
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#2563EB] text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => selectLayer(layer.id)}
                      onDoubleClick={() => {
                        setRenamingId(layer.id);
                        setRenameText(layer.name);
                      }}
                      className="flex-1 min-w-0 truncate text-left font-medium focus:outline-none"
                    >
                      {layer.name}
                    </button>
                  )}

                  {/* Layer Quick Controls */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`重命名图层 ${layer.name}`}
                      onClick={() => {
                        setRenamingId(layer.id);
                        setRenameText(layer.name);
                      }}
                      className="hidden group-hover:inline-flex focus:inline-flex p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      aria-label={`上移图层 ${layer.name}`}
                      disabled={actualIndex === activeDoc.layers.length - 1}
                      onClick={() => moveLayerStep(layer.id, 'up')}
                      className="hidden group-hover:inline-flex focus:inline-flex p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-20"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      aria-label={`下移图层 ${layer.name}`}
                      disabled={actualIndex === 0}
                      onClick={() => moveLayerStep(layer.id, 'down')}
                      className="hidden group-hover:inline-flex focus:inline-flex p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-20"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      aria-label={
                        layer.visible
                          ? `隐藏图层 ${layer.name}`
                          : `显示图层 ${layer.name}`
                      }
                      onClick={() => toggleLayerVisibility(layer.id)}
                      className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {layer.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      aria-label={
                        layer.locked
                          ? `解锁图层 ${layer.name}`
                          : `锁定图层 ${layer.name}`
                      }
                      onClick={() => toggleLayerLock(layer.id)}
                      className={`p-1 rounded ${
                        layer.locked
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      {layer.locked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      aria-label={`删除图层 ${layer.name}`}
                      onClick={() => deleteLayer(layer.id)}
                      className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
