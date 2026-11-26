/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useRef } from 'react';
import Konva from 'konva';
import { TopBar } from './components/TopBar';
import { LeftToolbar } from './components/LeftToolbar';
import { CanvasStage } from './components/CanvasStage';
import { RightPanel } from './components/RightPanel';
import { KeyboardManager } from './components/KeyboardManager';
import { useEditorStore } from './store/editorStore';
import {
  exportStageDocument,
  triggerDataUrlDownload,
} from './services/exportService';
import { sharedContentLayer, useHostBridge } from './services/hostBridge';
import { ExportOptions } from './types/editor';

export default function App() {
  const documents = useEditorStore((s) => s.documents);
  const activeDocId = useEditorStore((s) => s.activeDocId);

  // 嵌入 flow-spaces 画布节点时启用宿主桥接（非 iframe 环境下为空操作）
  useHostBridge();

  const handleExport = (options: ExportOptions) => {
    const activeDoc = documents.find((d) => d.id === activeDocId);
    const layer = sharedContentLayer.current;
    if (!activeDoc || !layer) return;

    const dataUrl = exportStageDocument(layer, activeDoc, options);
    const baseName = activeDoc.name.replace(/\.[^.]+$/, '') || 'image';
    triggerDataUrlDownload(dataUrl, `${baseName}.${options.format}`);
  };

  return (
    <div
      data-active-tabs={documents.length}
      className="h-screen w-screen flex flex-col overflow-hidden bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
    >
      <KeyboardManager />
      <TopBar onExport={handleExport} />
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <LeftToolbar />
        <CanvasStage
          onContentLayerRef={(layer: Konva.Layer | null) => {
            sharedContentLayer.current = layer;
          }}
        />
        <RightPanel />
      </div>
    </div>
  );
}
