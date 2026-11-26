import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';
import NodeFormDialog from './NodeFormDialog';
import ImageSplitterDialog from './ImageSplitterDialog';
import useSettings from '../hooks/useSettings';
import { NODE_TYPES } from '../utils/constants';

/**
 * 场景搭建器对话框：iframe 加载 vendor/camp-builder 构建产物（dist/index.html）。
 *
 * 通信协议（camp-builder/src/host.js 已实现，camp:* 前缀）：
 *   - iframe→父 camp:ready            搭建器就绪 → 父回 camp:init { layout, upstreamImages, pendingResult }
 *   - iframe→父 camp:generate-request { kind:'scene'|'sprite'|'emptyMap', prompt, images, fromKey?, preset? }
 *                                       → 父弹出节点表单对话框（NodeFormDialog 直接执行模式：
 *                                         scene=文生图，sprite/emptyMap=图生图，prompt/images 预填；
 *                                         preset 传入时提示词按预设锁定只读，禁止更改），
 *                                         提交后生成归节点后台执行（状态/队列/历史/取消均走画布统一链路）
 *   - 父→iframe camp:gen-state        { kind, running, error? }（表单提交后 / 失败时）
 *   - 父→iframe camp:gen-result       { kind, urls, prompt, stamp }（生成完成）
 *   - iframe→父 camp:ack-result       { stamp }（结果已应用，父清 data.campGenResult 暂存）
 *   - iframe→父 camp:split-request    { images } → 父打开图片拆分器（ImageSplitterDialog 精灵图
 *                                       模式，复用图片拆分器节点的编辑器与 AI 识别/抠图配置）；
 *                                       导出切片经 camp:split-result { items:[{url,box,imageWidth,imageHeight}] } 回 iframe
 *                                       （box = 切片在原图自然像素中的位置，带 box 时 iframe 可原位摆放）
 *   - iframe→父 camp:upload-request   { requestId, dataUrl, fileName }
 *                                       → fetch blob + AS.uploadFile → camp:upload-response { url }
 *   - iframe→父 camp:save-layout      { layout } → onSaveLayout（写节点 data.campLayout 持久化）
 *   - iframe→父 camp:export-request   { requestId, dataUrl, fileName }
 *                                       → 上传 → onExport([url]) 写 data.output.images
 *   - iframe→父 camp:close            用户点关闭 → onClose
 *
 * props.onGenResult（由 CampBuilderNode 的 effect 调用）：
 *   { kind, urls?, error?, prompt?, stamp } —— open 时实时推给 iframe；
 *   Dialog 关闭期间完成的结果由节点存 data.campGenResult，下次 camp:init 随 pendingResult 下发。
 *
 * iframe 同源（父页面 origin + srcFileUrl 路径段），无跨域阻断。
 */
export default function CampBuilderDialog({
  open,
  layout,
  upstreamUrls,
  runningGen,
  pendingResult,
  onSaveLayout,
  onExport,
  onGenerateImage,
  onConsumeResult,
  getSavedParams,
  saveParams,
  agentConfig,
  cutoutWorkflowId,
  onClose,
}) {
  const iframeRef = useRef(null);
  const readyRef = useRef(false);
  const pushedStampRef = useRef(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [loadError, setLoadError] = useState('');
  const { settings } = useSettings();

  // 节点表单对话框（NodeFormDialog 直接执行模式）
  // 预填参数在打开时一次性快照（formReq），之后传稳定引用——
  // NodeFormDialog 的初始化 effect 依赖 initialImages/initialParams，
  // 传字面量会在本 Dialog 每次 re-render（iframe autosave 消息等）时重置用户输入
  const [formOpen, setFormOpen] = useState(false);
  const [formReq, setFormReq] = useState(null); // { kind, images, params }
  const onGenerateImageRef = useRef(onGenerateImage);
  onGenerateImageRef.current = onGenerateImage;

  // 图片拆分器对话框（手动编辑）：入参在打开时一次性快照（splitReq），
  // 导出的切片 urls 经 camp:split-result 推回 iframe 逐个入库素材库
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitReq, setSplitReq] = useState(null); // { images }

  const upstreams = Array.isArray(upstreamUrls) ? upstreamUrls : [];

  // 构造 camp-builder dist/index.html 的同源 URL（参考 DirectorDeskDialog 的 projectId 解析）
  const appUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^\/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/camp-builder/dist/index.html`;
  })();

  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[camp-builder-parent] postToIframe failed:', type, err);
      return false;
    }
  }, []);

  const dataUrlToFile = async (dataUrl, fileName) => {
    const blob = await (await fetch(dataUrl)).blob();
    return new File([blob], fileName, { type: blob.type || 'image/png' });
  };

  const uploadViaHost = async (dataUrl, fileName) => {
    const AS = window.AgentSpaces;
    if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
    const file = await dataUrlToFile(dataUrl, fileName);
    const uploaded = await AS.uploadFile(file);
    const httpUrl = uploaded?.url || uploaded?.httpPath;
    if (!httpUrl) throw new Error('上传未返回 URL');
    return httpUrl;
  };

  // 全局 message 监听
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;
      const p = msg.payload || {};

      if (msg.type === 'camp:ready') {
        readyRef.current = true;
        postToIframe('camp:init', {
          layout: layout || null,
          upstreamImages: upstreams,
          pendingResult: pendingResult || null,
        });
        setStatusMsg('场景搭建器已就绪');
        return;
      }

      if (msg.type === 'camp:generate-request') {
        // 打开节点表单（直接执行模式）：scene→文生图，sprite/emptyMap→图生图（预填参考图与模板 prompt）
        // fromKey：iframe 指定的表单记忆键（sprite 用 camp-builder:spriteSheet，区别于旧单体抠图记忆）
        const kind = p.kind || 'scene';
        setFormReq({
          kind,
          images: Array.isArray(p.images) ? p.images.filter(Boolean) : [],
          params: typeof p.prompt === 'string' && p.prompt ? { prompt: p.prompt } : null,
          fromKey: typeof p.fromKey === 'string' && p.fromKey ? p.fromKey : `camp-builder:${kind}`,
          // 提示词预设（可选）：传入即锁定——表单只读展示 preset.prompt，禁止更改/覆盖
          // （{ prompt, title?, variables?, references?, aspect? }，详见 NodeFormDialog JSDoc）
          preset: p.preset && typeof p.preset === 'object' && typeof p.preset.prompt === 'string' && p.preset.prompt.trim()
            ? p.preset
            : null,
        });
        setFormOpen(true);
        setStatusMsg(`已打开${kind === 'scene' ? '文生图' : '图生图'}表单（${kind}），提交后在节点后台执行`);
        return;
      }

      if (msg.type === 'camp:split-request') {
        // 手动编辑：打开图片拆分器（复用图片拆分器节点的编辑器 + AI 识别/抠图配置）
        const images = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
        if (!images.length) {
          setStatusMsg('手动编辑：没有可传入的图片');
          return;
        }
        setSplitReq({ images });
        setSplitOpen(true);
        setStatusMsg('已打开图片拆分器，导出的切片会自动入库素材库');
        return;
      }

      if (msg.type === 'camp:ack-result') {
        onConsumeResult?.(p.stamp);
        return;
      }

      if (msg.type === 'camp:upload-request') {
        const { requestId, dataUrl, fileName } = p;
        try {
          const url = await uploadViaHost(dataUrl, fileName || 'sprite.png');
          postToIframe('camp:upload-response', { requestId, ok: true, url });
        } catch (err) {
          console.error('[camp-builder-parent] upload failed:', err);
          postToIframe('camp:upload-response', { requestId, ok: false, error: err?.message || String(err) });
        }
        return;
      }

      if (msg.type === 'camp:save-layout') {
        onSaveLayout?.(p.layout);
        return;
      }

      if (msg.type === 'camp:export-request') {
        const { requestId, dataUrl, fileName } = p;
        setStatusMsg('正在导出场景图…');
        try {
          const url = await uploadViaHost(dataUrl, fileName || 'camp-scene.png');
          onExport?.([url]);
          postToIframe('camp:export-response', { requestId, ok: true, url });
          setStatusMsg('场景图已导出为节点产出');
        } catch (err) {
          console.error('[camp-builder-parent] export failed:', err);
          postToIframe('camp:export-response', { requestId, ok: false, error: err?.message || String(err) });
          setStatusMsg('导出失败');
        }
        return;
      }

      if (msg.type === 'camp:close') {
        onClose?.();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, postToIframe, onClose, onSaveLayout, onExport, onConsumeResult, pendingResult]);

  // 生成运行态 → iframe（表单已提交、节点执行中）
  useEffect(() => {
    if (!open) return;
    if (runningGen?.kind) {
      postToIframe('camp:gen-state', { kind: runningGen.kind, running: true, prompt: runningGen.prompt });
    }
  }, [open, runningGen, postToIframe]);

  // 生成完成/失败（data.campGenResult 暂存）→ iframe；同 stamp 只推一次，iframe 应用后 ack → onConsumeResult 清暂存
  useEffect(() => {
    if (!open || !pendingResult?.stamp) return;
    if (pushedStampRef.current === pendingResult.stamp) return;
    pushedStampRef.current = pendingResult.stamp;
    if (pendingResult.error) {
      postToIframe('camp:gen-state', { kind: pendingResult.kind, running: false, error: pendingResult.error });
      setStatusMsg(`生成失败（${pendingResult.kind}）：${pendingResult.error}`);
    } else {
      postToIframe('camp:gen-result', {
        kind: pendingResult.kind,
        urls: Array.isArray(pendingResult.urls) ? pendingResult.urls : [],
        prompt: pendingResult.prompt,
        stamp: pendingResult.stamp,
      });
      setStatusMsg(`生成完成（${pendingResult.urls?.length || 0} 张），在搭建器「生成」面板应用`);
    }
  }, [open, pendingResult, postToIframe]);

  // 打开时重置状态
  useEffect(() => {
    if (open) {
      readyRef.current = false;
      setLoadError('');
      setStatusMsg('正在加载场景搭建器…');
    }
  }, [open]);

  // 表单 kind → 节点执行类型（scene 走文生图；sprite/emptyMap 参考图生图）
  const formNodeType = formReq?.kind === 'scene' ? NODE_TYPES.textToImage : NODE_TYPES.editImage;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent
        className="gap-0 p-0 overflow-hidden flex flex-col w-[96vw] max-w-[96vw] sm:max-w-none"
        style={{ width: '96vw', maxWidth: '96vw', maxHeight: '96vh', height: '96vh' }}
      >
        <DialogHeader className="px-4 py-3 border-b border-border !gap-0">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>🏗️ 场景搭建器</DialogTitle>
          </div>
          {statusMsg && <div className="mt-1 text-[11px] text-muted-foreground">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">{loadError}</p>
        )}

        <div className="relative flex min-h-0 flex-1 bg-black">
          <iframe
            ref={iframeRef}
            src={appUrl}
            title="场景搭建器"
            allow="autoplay; fullscreen"
            className="h-full w-full border-0"
            onLoad={() => { if (!readyRef.current) setStatusMsg(''); }}
          />
        </div>

        {/* 节点表单（直接执行模式）：提交后生成归节点，对话框可保持打开。
            initialImages/initialParams 均来自快照 formReq（稳定引用），避免重置用户输入。
            from + getSavedParams/saveParams：按 'camp-builder:<kind>' 记忆上次表单参数，重开自动回填 */}
        <NodeFormDialog
          open={formOpen}
          nodeType={formNodeType}
          initialImages={formReq?.images}
          initialParams={formReq?.params || null}
          settings={settings}
          from={formReq?.fromKey || (formReq ? `camp-builder:${formReq.kind}` : undefined)}
          preset={formReq?.preset || undefined}
          getSavedParams={getSavedParams}
          saveParams={saveParams}
          onClose={() => setFormOpen(false)}
          onSubmit={(task) => {
            onGenerateImageRef.current?.({ kind: formReq?.kind, nodeType: task.nodeType, input: task.input });
            setFormOpen(false);
            setStatusMsg(`已提交生成（${formReq?.kind}），节点后台执行中…`);
          }}
        />
        {/* 手动编辑（图片拆分器）：复用拆分器节点的编辑器与 agentConfig/cutoutWorkflowId；
            onSave 的 items 已由 ImageSplitterDialog 上传落地（{url, box, imageWidth, imageHeight}，
            box = 切片在原图自然像素中的位置），直接推给 iframe（带 box 可原位摆放） */}
        <ImageSplitterDialog
          open={splitOpen}
          inputImages={splitReq?.images || []}
          defaultAssetMode="sprite"
          agentConfig={agentConfig}
          cutoutWorkflowId={cutoutWorkflowId}
          onSave={(items) => {
            postToIframe('camp:split-result', { items });
            setSplitOpen(false);
            setStatusMsg(`图片拆分器导出 ${Array.isArray(items) ? items.length : 0} 个切片，正在入库…`);
          }}
          onClose={() => setSplitOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
