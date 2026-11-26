import React, { useEffect, useRef, useState } from 'react';
import { host } from '../host.js';
import { PROMPTS } from '../defaultAssets.js';
import { postprocessSprite, splitSpriteSheet, loadImage } from '../utils/spritePost.js';

// ---- {objects} 变量：选项与「上次实际提交值」记忆（按模板分键） ----
// 上游图类型无法程序识别（营地场景 / UI 截图 / 截帧都只是图片 URL），自适应退而求其次：
// 从生成结果的最终 prompt（已替换变量）按模板签名反查上次所填 {objects}，存 localStorage，
// 下次打开对应表单作为默认值（无记录回落各模板默认）。
// 部件/整件拆分是固定提示词（无变量），只有 emptyMap 需要记忆上次所选值。
const EMPTY_MAP_OBJECT_OPTIONS = [
  'buildings, tents, stalls, props and fences',
  'buildings and structures',
  'tents, stalls and shops',
  'props and small items',
  // 明确列举界面元素：只写 "overlays" 时模型会把旗帜/石框等压在画面上的场景物也算作覆盖层
  'on-screen UI: menus, buttons, text labels, icons and panels',
  'characters and creatures',
  'text and watermarks',
  'all visible objects',
];

// 模板签名（对生成结果的最终 prompt 匹配并截取 {objects} 所填值）→ localStorage 记忆键
const OBJECTS_MEMORY = [
  { key: 'camp-builder:emptyMap:objects', sig: /remove ALL (.+?) — and ONLY/ },
];

function rememberedObjects(key) {
  try {
    const v = localStorage.getItem(key);
    return v && v.trim() ? v : '';
  } catch { return ''; }
}

/**
 * 生成面板：三个生成按钮触发宿主节点的表单对话框（文生图 / 图生图，直接执行模式）；
 * 「拆分全部素材」出结果后追加「手动编辑」按钮——把抠图结果（sprite sheet）传入
 * 宿主图片拆分器（精灵图模式）人工切分，作为自动拆分的兜底。
 * 表单提交后生成在宿主节点后台执行，本面板只负责：
 *  - 发起（携带预填 prompt 与参考图）
 *  - 展示进度 / 结果候选（多张时挑一张应用）
 *  - sprite 结果为 sprite sheet：连通分量切片 → 逐个后处理（修蓝影）→ 上传落地为多个素材
 *  - 手动编辑导出的切片：带 box（切片原位）时交 App 原位摆放；否则逐个后处理（修蓝影 + 裁边）→ 上传落地为素材
 *
 * props.gen = { kind, running, error, urls, prompt }（由 App 订阅 camp:gen-state/result 维护）
 * props.onRunDiffExtract()：触发差异提取（算法在 App，预览在 Stage 舞台叠加层 + 顶部悬浮条）
 * props.diffBusy：差异提取计算/入库中（禁用触发按钮）
 * props.uploadSceneImage(file)：手动上传参考图（落地宿主后更新当前工作区 sceneImage）
 * props.onPlaceSplitItems(items)：手动编辑导出 items=[{url,box,imageWidth,imageHeight}] → App 原位摆放（素材+摆放成对入库）
 */
export default function GeneratePanel({
  gen,
  sceneImage,
  mapSrc,
  upstream,
  splits,
  onDeleteSplit,
  onAutoPlace,
  onRunDiffExtract,
  diffBusy,
  setSplitMode,
  onPlaceSplitItems,
  uploadSceneImage,
  onSpriteReady,
  onMapReady,
  onSceneReady,
  setInfo,
}) {
  const [post, setPost] = useState(false); // sprite 后处理/入库中
  const fileRef = useRef(null);
  const [modeOpen, setModeOpen] = useState(false); // 拆分模式选择浮层

  const refImage = sceneImage || upstream?.[0]; // 参考图缺省时退回第一张上游图
  const refImages = refImage ? [refImage] : [];

  const onPickFile = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) uploadSceneImage(f);
  };

  // 双参考差异类操作要求两图尺寸完全一致（不同分辨率的「同画面」逐像素/语义对比都不成立）
  const checkRefSizes = async (label) => {
    const sizeOf = (url) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = url;
    });
    const [a, b] = await Promise.all([sizeOf(sceneImage), sizeOf(mapSrc)]);
    if (!a || !b) return true; // 读不到尺寸时不拦截（可能是跨域/正在加载）
    if (a.w !== b.w || a.h !== b.h) {
      setInfo(`${label}要求两张参考图尺寸一致：场景图 ${a.w}×${a.h}，背景地图 ${b.w}×${b.h}。请用与场景图相同的尺寸档重做空地图（或重新上传），再试`);
      return false;
    }
    return true;
  };

  const run = async (kind) => {
    if (kind === 'scene') {
      // 文生图：无输入图（上游图可作为风格参考描述写在 prompt 里）；
      // 不传 preset——首版图片提示词自由填写（可用提示词库），from 记忆回填用户上次输入
      host.requestGenerate({
        kind,
        images: [],
      });
      setInfo('已打开宿主「文生图」表单，自由填写提示词（也可用提示词库），提交后生成首版图片');
    } else if (kind === 'sprite') {
      if (!sceneImage) { setInfo('请先生成或上传场景整图（差异提取需要它作为参考 #1）'); return; }
      if (!mapSrc) { setInfo('当前工作区没有背景地图（参考 #2）——先应用背景或用「剔除元素」生成空地图'); return; }
      if (!(await checkRefSizes('部件拆分'))) return;
      // 固定提示词、无变量：双参考（#1 场景图 + #2 空地图），只提取两图有差异的部分
      setSplitMode('part');
      host.requestGenerate({
        kind,
        prompt: PROMPTS.diffSplit,
        images: [sceneImage, mapSrc],
        fromKey: 'camp-builder:diffSplit',
        preset: {
          title: '差异拆分模板',
          prompt: PROMPTS.diffSplit,
        },
      });
      setInfo('已打开宿主「图生图」表单（双参考：场景图 + 背景地图），提交后只提取两图有差异的物体，拆成网格 sheet 再自动切片入库');
    } else {
      if (!refImage) { setInfo('请先生成或上传场景整图（也可连接上游图片节点）'); return; }
      host.requestGenerate({
        kind: 'emptyMap',
        prompt: PROMPTS.emptyMap,
        images: refImages,
        preset: {
          title: '剔除元素模板',
          prompt: PROMPTS.emptyMap,
          // {objects} 变量：换剔除目标（全部物体/仅建筑/拆UI…），SearchSelect 可搜可选可自定义；
          // 默认值自适应：优先上次实际提交的剔除目标（如拆 UI 的 'UI elements and overlays'），
          // 无记录回落营地默认（tents/stalls 营地流专用）
          variables: [{
            name: 'objects',
            desc: '要剔除的物体类型',
            options: EMPTY_MAP_OBJECT_OPTIONS,
          }],
          varDefaults: { objects: rememberedObjects('camp-builder:emptyMap:objects') || EMPTY_MAP_OBJECT_OPTIONS[0] },
        },
      });
      setInfo('已打开宿主「图生图」表单（可换剔除目标），提交后剔除场景中的物体元素');
    }
  };

  /**
   * 整件拆分（固定提示词，无变量）：双参考图（#1 场景图 + #2 空地图/当前背景），要求模型对比两图，
   * 只保留两图有差异的物体，整件原位、其余全透明——结果仍走 sprite 管线（连通分量切片入库，
   * 建筑天然分散互不接触，原位即可切）。fromKey 独立记忆（camp-builder:buildingSplit）。
   */
  const runBuildingSplit = async () => {
    if (!sceneImage) { setInfo('请先生成或上传场景整图（整件拆分需要它作为参考 #1）'); return; }
    if (!mapSrc) { setInfo('当前工作区没有背景地图（参考 #2）——先应用背景或生成空地图'); return; }
    if (!(await checkRefSizes('整件拆分'))) return;
    setSplitMode('building');
    host.requestGenerate({
      kind: 'sprite',
      prompt: PROMPTS.wholeSplit,
      images: [sceneImage, mapSrc],
      fromKey: 'camp-builder:buildingSplit',
      preset: {
        title: '整件拆分模板',
        prompt: PROMPTS.wholeSplit,
      },
    });
    setInfo('已打开宿主「图生图」表单（双参考：场景图 + 背景地图），提交后差异物体整件保留在原位，切片入库并自动摆放');
  };

  /**
   * 手动编辑导出的切片入库（camp:split-result → urls）：
   * 逐张修蓝影 + 裁边 → 上传落地 → onSpriteReady。
   */
  const applySplits = async (urls) => {
    const list = Array.isArray(urls) ? urls.filter(Boolean) : [];
    if (!list.length) return;
    setPost(true);
    try {
      const stamp = new Date().toTimeString().slice(0, 8);
      let done = 0;
      for (const u of list) {
        const r = await postprocessSprite(u, { fixBlue: true, trim: true });
        const name = `素材 ${stamp} #${done + 1}`;
        const up = await host.upload(r.dataUrl, `sprite-${Date.now().toString(36)}-${done}.png`);
        onSpriteReady({
          name,
          url: up.url,
          w: Math.min(400, Math.max(120, Math.round(r.w))),
          ratio: r.ratio,
        });
        done++;
        setInfo(`手动切片入库中… ${done}/${list.length}`);
      }
      setInfo(`手动编辑导出的 ${done} 个素材已入库（摆放后可在属性面板调宽）`);
    } catch (err) {
      setInfo(`切片入库失败：${err.message}`);
    } finally {
      setPost(null);
    }
  };

  useEffect(() => host.onSplitMessage((payload) => {
    // 十四改：新协议 items=[{url, box:{x,y,w,h}, imageWidth, imageHeight}]（box = 切片在拆分器
    // 原图自然像素中的位置）→ 交 App 原位摆放；旧 payload.urls 退化为仅入库素材库
    if (Array.isArray(payload?.items) && payload.items.length) {
      onPlaceSplitItems?.(payload.items);
    } else if (Array.isArray(payload?.urls)) {
      applySplits(payload.urls);
    }
  }), []);

  // {objects} 记忆：生成成功后，从回传的最终 prompt（已替换变量）按模板签名截取所填值存对应键
  // （选项与自定义值都能覆盖——截取到的就是用户实际提交的文本）；下次打开对应表单作默认值。
  useEffect(() => {
    if (!gen || gen.running || gen.error || !gen.urls?.length || !gen.prompt) return;
    for (const t of OBJECTS_MEMORY) {
      const value = t.sig.exec(gen.prompt)?.[1]?.trim();
      if (value) {
        try { localStorage.setItem(t.key, value); } catch { /* ignore */ }
      }
    }
  }, [gen]);

  /**
   * sprite sheet 拆分入库：连通分量切片 → 逐片修蓝影（bbox 已紧，无需再裁）→
   * 逐片上传落地 → onSpriteReady 进素材库（sheet 只有一片时退化为单体素材）。
   */
  const pickSprite = async (url) => {
    setPost(true);
    try {
      setInfo('正在拆分 sprite sheet…');
      const img = await loadImage(url);
      const parts = splitSpriteSheet(img);
      if (!parts.length) {
        setInfo('未检测到独立物体（图可能是空的或物体连成一片）——检查生成图透明度');
        return;
      }
      const stamp = new Date().toTimeString().slice(0, 8);
      let done = 0;
      for (const p of parts) {
        const r = await postprocessSprite(p.dataUrl, { fixBlue: true, trim: false });
        const name = `素材 ${stamp} #${done + 1}`;
        const up = await host.upload(r.dataUrl, `sprite-${Date.now().toString(36)}-${done}.png`);
        onSpriteReady({
          name,
          url: up.url,
          w: Math.min(400, Math.max(120, Math.round(r.w))),
          ratio: r.ratio,
        });
        done++;
        setInfo(`拆分中… ${done}/${parts.length}`);
      }
      setInfo(
        parts.length > 1
          ? `已拆分 ${done} 个素材进素材库（摆放后可在属性面板调宽）`
          : `素材「素材 ${stamp} #1」已加入素材库`,
      );
    } catch (err) {
      setInfo(`拆分失败：${err.message}`);
    } finally {
      setPost(null);
    }
  };

  return (
    <div className="gen-panel">
      <div className="gen-ref">
        <div className="gen-ref-title">场景参考图</div>
        <div className="gen-ref-body">
          {refImage ? (
            <img className="gen-ref-img" src={refImage} alt="" title="当前参考图（场景整图，或上游图）" />
          ) : (
            <div className="gen-ref-empty">尚无参考图</div>
          )}
          <div className="gen-ref-ops">
            <button className="gen-ref-btn" onClick={() => fileRef.current?.click()}>
              ⬆ 上传参考图
            </button>
          </div>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickFile} />
      </div>

      <div className="gen-actions">
        <button className="gen-btn" onClick={() => run('scene')} disabled={gen?.running}>
          <span className="gen-ico">🖼️</span>
          <span className="gen-txt">
            <b>生成首版图片</b>
            <i>文生图 · 自由填写提示词，作为拆分与剔除的源图</i>
          </span>
        </button>
        <button className="gen-btn" onClick={() => run('emptyMap')} disabled={gen?.running}>
          <span className="gen-ico">🧹</span>
          <span className="gen-txt">
            <b>剔除图片元素</b>
            <i>图生图 · 移除所有物体元素，得到干净底图</i>
          </span>
        </button>
        <div className="gen-split-wrap">
          <button className="gen-btn" onClick={() => setModeOpen((v) => !v)} disabled={gen?.running}>
            <span className="gen-ico">✂️</span>
            <span className="gen-txt">
              <b>拆分全部素材</b>
              <i>部件 / 整件 / 差异提取三种模式，切片自动入库</i>
            </span>
          </button>
          {modeOpen && (
            <div className="gen-mode-pop">
              <div className="gen-mode-title">选择拆分模式</div>
              <button
                className="gen-mode-card"
                onClick={() => { setModeOpen(false); run('sprite'); }}
              >
                <span className="gen-ico">🧩</span>
                <span className="gen-txt">
                  <b>部件拆分</b>
                  <i>提取场景图与空地图的差异部分，拆成细组件按网格排列，自动切片逐个入库</i>
                </span>
              </button>
              <button
                className="gen-mode-card"
                onClick={() => { setModeOpen(false); runBuildingSplit(); }}
              >
                <span className="gen-ico">📦</span>
                <span className="gen-txt">
                  <b>整件拆分</b>
                  <i>提取场景图与空地图的差异部分，整件保留在原位、其余透明，切片入库并原位摆放</i>
                </span>
              </button>
              <button
                className="gen-mode-card"
                onClick={async () => { setModeOpen(false); if (await checkRefSizes('差异提取')) onRunDiffExtract(); }}
                disabled={diffBusy}
              >
                <span className="gen-ico">⚡</span>
                <span className="gen-txt">
                  <b>差异提取（算法）</b>
                  <i>场景图 − 空地图 逐像素差分（两图尺寸必须一致），舞台预览对齐效果，确认后入库</i>
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {gen?.running && (
        <div className="gen-busy">
          生成中（{KIND_LABEL[gen.kind] || gen.kind}）… 节点后台执行，可关闭对话框，通常 30–120 秒
        </div>
      )}
      {gen?.error && (
        <div className="gen-error">
          生成失败：{gen.error}
          <button className="gen-retry" onClick={() => run(gen.kind)}>重试</button>
        </div>
      )}

      {/* ---- 拆分结果历史（工作区持久化，多张累积；kind=sprite 的当前结果已并入此列表） ---- */}
      {splits?.length > 0 && (
        <div className="gen-cands">
          <div className="gen-cands-title">拆分结果（{splits.length}）</div>
          {splits.map((s) => (
            <div key={s.id} className="gen-cand">
              <img
                src={s.url}
                alt=""
                title={
                  s.mode === 'building' ? '整件拆分结果（原位）'
                    : s.mode === 'diff' ? '差异提取结果（算法 · 原位）'
                      : '部件拆分结果（网格 sheet）'
                }
              />
              <button className="gen-cand-del" onClick={() => onDeleteSplit(s.id)} title="从历史删除（不影响已入库素材）">✕</button>
              <div className="gen-cand-ops">
                {s.mode === 'building' || s.mode === 'diff' ? (
                  <button className="primary" onClick={() => onAutoPlace(s.url)} disabled={post}>
                    {post ? '处理中…' : '自动摆放'}
                  </button>
                ) : (
                  <button className="primary" onClick={() => pickSprite(s.url)} disabled={post}>
                    {post ? '拆分中…' : '切片入库'}
                  </button>
                )}
                <button onClick={() => host.requestSplit([s.url])} disabled={post}>手动编辑</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!gen?.running && gen?.urls?.length > 0 && gen.kind !== 'sprite' && (
        <div className="gen-cands">
          <div className="gen-cands-title">
            {KIND_LABEL[gen.kind] || gen.kind}结果 · 点击应用
          </div>
          {gen.urls.map((u, i) => (
            <div key={i} className="gen-cand">
              <img src={u} alt="" />
              <div className="gen-cand-ops">
                {gen.kind === 'scene' ? (
                  <>
                    <button onClick={() => onSceneReady(u)}>设为参考图</button>
                    <button className="primary" onClick={() => onMapReady(u)}>应用为背景</button>
                  </>
                ) : gen.kind === 'sprite' ? (
                  <button className="primary" onClick={() => pickSprite(u)} disabled={post}>
                    {post ? '拆分中…' : '拆分并加入素材库'}
                  </button>
                ) : (
                  <button className="primary" onClick={() => onMapReady(u)}>设为舞台地图</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const KIND_LABEL = { scene: '首版图片', sprite: '拆分素材', emptyMap: '剔除元素' };
