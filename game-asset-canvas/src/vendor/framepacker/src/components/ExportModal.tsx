import React, { useEffect } from 'react';
import { Download, X } from 'lucide-react';
import { ExportConfig, FrameItem } from '../types/FrameStudio';
import { StepExport } from './StepExport';

interface ExportModalProps {
  open: boolean;
  assetName: string;
  frames: FrameItem[];
  config: ExportConfig;
  onConfigChange: (config: ExportConfig) => void;
  onClose: () => void;
  onNotify: (message: string) => void;
}

export function ExportModal({
  open,
  assetName,
  frames,
  config,
  onConfigChange,
  onClose,
  onNotify,
}: ExportModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      data-testid="export-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2140]/40 backdrop-blur-[2px] p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white border border-[#BFDBFE] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#EDF3FC] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
              <Download className="w-4 h-4" />
            </span>
            <h2 id="export-modal-title" className="text-base font-semibold text-[#0F2140] whitespace-nowrap">
              导出
            </h2>
            <span className="text-xs font-mono text-[#738EB5] truncate">
              · {assetName}
            </span>
          </div>

          <button
            type="button"
            aria-label="关闭导出窗口"
            onClick={onClose}
            className="p-1.5 text-[#738EB5] hover:text-[#0F2140] hover:bg-[#F4F8FF] rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5 pt-2">
          <StepExport
            frames={frames}
            config={config}
            onConfigChange={onConfigChange}
            onNotify={onNotify}
          />
        </div>
      </div>
    </div>
  );
}
