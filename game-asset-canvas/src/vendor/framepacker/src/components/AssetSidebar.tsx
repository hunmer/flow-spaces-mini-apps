import React, { useRef, useState } from 'react';
import {
  FileArchive,
  FileVideo,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { WorkspaceAsset } from '../types/FrameStudio';
import { formatTimecode } from '../utils/timecode';

interface AssetSidebarProps {
  assets: WorkspaceAsset[];
  activeAssetId: string | null;
  onSelectAsset: (id: string) => void;
  onRemoveAsset: (id: string) => void;
  onImportFiles: (files: FileList | File[]) => void;
}

export function AssetSidebar({
  assets,
  activeAssetId,
  onSelectAsset,
  onRemoveAsset,
  onImportFiles,
}: AssetSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const getKindIcon = (kind: WorkspaceAsset['kind']) => {
    switch (kind) {
      case 'video':
        return <FileVideo className="w-4 h-4 text-[#2563EB]" />;
      case 'zip':
        return <FileArchive className="w-4 h-4 text-[#2563EB]" />;
      default:
        return <ImageIcon className="w-4 h-4 text-[#2563EB]" />;
    }
  };

  return (
    <aside
      aria-label="素材列表"
      data-testid="asset-sidebar"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files.length > 0) {
          onImportFiles(e.dataTransfer.files);
        }
      }}
      className={`w-[272px] shrink-0 bg-white border-r border-[#D9E6FA] flex flex-col min-h-0 transition-colors ${
        isDragging ? 'bg-[#EFF6FF]' : ''
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="video/*,image/*,.zip"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) onImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Sidebar Header */}
      <div className="px-4 h-13 shrink-0 border-b border-[#EDF3FC] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-[#0F2140] whitespace-nowrap">素材列表</h2>
          <span
            data-testid="asset-count"
            className="font-mono text-xs text-[#738EB5] tabular-nums"
          >
            {assets.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            导入
          </button>
        </div>
      </div>

      {/* Asset List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {assets.length === 0 ? (
          <div className="h-full min-h-[240px] rounded-xl border border-dashed border-[#CBDDF8] bg-[#FAFCFF] flex flex-col items-center justify-center gap-3 p-4">
            <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
              <Upload className="w-4 h-4" />
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap"
            >
              上传素材
            </button>
          </div>
        ) : (
          assets.map((asset) => {
            const active = asset.id === activeAssetId;
            const thumb =
              asset.frames[0]?.editedThumbUrl ??
              asset.frames[0]?.originalThumbUrl ??
              asset.thumbUrl;
            const width = asset.frames[0]?.width ?? asset.source?.width;
            const height = asset.frames[0]?.height ?? asset.source?.height;

            return (
              <div
                key={asset.id}
                data-testid={`asset-item-${asset.id}`}
                data-active={active ? 'true' : 'false'}
                className={`group relative rounded-xl border transition-colors ${
                  active
                    ? 'bg-[#EFF6FF] border-[#2563EB]'
                    : 'bg-white border-[#E2ECFA] hover:bg-[#F8FBFF] hover:border-[#93C5FD]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAsset(asset.id)}
                  className="w-full p-2.5 pr-8 flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-xl"
                >
                  <div className="w-14 h-11 rounded-lg border border-[#D9E6FA] checkerboard-bg overflow-hidden flex items-center justify-center shrink-0">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={asset.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      getKindIcon(asset.kind)
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div
                      className={`text-xs font-semibold truncate ${
                        active ? 'text-[#1D4ED8]' : 'text-[#0F2140]'
                      }`}
                    >
                      {asset.name}
                    </div>
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#4A658C] tabular-nums truncate">
                      {asset.frames.length > 0 ? (
                        <span className="text-[#2563EB] font-medium">
                          {asset.frames.length} 帧
                        </span>
                      ) : asset.source ? (
                        <span>{formatTimecode(asset.source.duration)}</span>
                      ) : null}
                      {width && height && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {width}×{height}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={`移除 ${asset.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveAsset(asset.id);
                  }}
                  className="absolute top-2.5 right-2 p-1 rounded-md text-[#738EB5] opacity-0 group-hover:opacity-100 hover:bg-[#DBEAFE] hover:text-[#1D4ED8] transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Drop Footer */}
      <div className="px-4 py-2.5 border-t border-[#EDF3FC] text-[11px] text-[#738EB5] flex items-center justify-between tabular-nums">
        <span>MP4 · PNG · ZIP</span>
        <span>≤ 500MB</span>
      </div>
    </aside>
  );
}
