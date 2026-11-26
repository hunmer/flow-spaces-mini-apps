import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Stage, { zOf } from './stage/Stage.jsx';
import Toolbar from './components/Toolbar.jsx';
import ToolDock from './components/ToolDock.jsx';
import Palette from './components/Palette.jsx';
import Inspector from './components/Inspector.jsx';
import GeneratePanel from './components/GeneratePanel.jsx';
import StatusBar from './components/StatusBar.jsx';
import { host } from './host.js';
import { extractDiff } from './utils/diffExtract.js';
import {
  makeBlankWorkspace,
  normalizeDoc,
} from './defaultAssets.js';
import { composeScene, canvasToDataUrl } from './utils/exportScene.js';
import { loadImage, splitSpriteSheet, postprocessSprite } from './utils/spritePost.js';

const LS_KEY = 'camp-state'; // v2 工作区文档（旧 'camp-layout' 由 normalizeDoc 兼容读取）
const LEGACY_LS_KEY = 'camp-layout';
const LEVELS = [
  { v: 0, name: 'L0 贴地装饰' },
  { v: 1, name: 'L1 地面物件' },
  { v: 2, name: 'L2 站立遮挡' },
  { v: 3, name: 'L3 顶层覆盖' },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export default function App() {
  // ---- 工作区文档：{ version:2, activeId, workspaces:[{id,name,sceneImage,map,assets,objects,regions}] } ----
  const [doc, setDoc] = useState(null);
  const [selection, setSelection] = useState(null);
  const [tool, setTool] = useState('select');
  const [draft, setDraft] = useState(null);
  const [upstream, setUpstream] = useState([]);
  const [info, setInfo] = useState('就绪 — 从左侧素材面板拖入或单击摆放');
  const [ready, setReady] = useState(false);
  const [rightTab, setRightTab] = useState('props');
  // 宿主节点生成的运行态：{ kind, running, error, urls, prompt } | null
  const [gen, setGen] = useState(null);
  const [view, setView] = useState({
    scale: 0.5,
    pan: { x: 40, y: 40 },
    showRegions: true,
    showAnchors: true,
    showRef: false,
    refSrc: null,
    refOpacity: 0.5,
  });

  const uidRef = useRef(0);
  const nextUid = () => ++uidRef.current;
  const saveTimer = useRef(null);

  const ws = doc?.workspaces?.find((w) => w.id === doc?.activeId) || null;
  const { map, assets, objects, regions, sceneImage } = ws || {
    map: { src: null, width: 2752, height: 1536 },
    assets: [], objects: [], regions: [], sceneImage: null,
  };

  const selObj = objects.find((o) => o.uid === selection) || null;
  const selRegion = regions.find((r) => r.uid === selection) || null;

  // ---- 工作区更新帮助函数：patch 写当前工作区 ----
  const patchWs = useCallback((patch) => {
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((w) => (w.id === d.activeId ? { ...w, ...patch } : w)),
      };
    });
  }, []);

  // ---------------- 布局装载/导出 ----------------
  const dumpLayout = useCallback(
    () => ({
      map: { src: map.src, width: map.width, height: map.height },
      objects: objects.map(({ id, x, y, w, flip, level, fx }) => ({
        id,
        x: Math.round(x),
        y: Math.round(y),
        w: Math.round(w),
        flip,
        level,
        fx,
      })),
      regions: regions.map(({ name, level, baseY, points }) => ({
        name,
        level,
        baseY: Math.round(baseY),
        points: points.map((p) => p.map(Math.round)),
      })),
    }),
    [map, objects, regions],
  );

  const dumpDoc = useCallback(
    () => ({
      version: 2,
      activeId: doc?.activeId,
      workspaces: (doc?.workspaces || []).map((w) => ({
        ...w,
        map: { src: w.map?.src ?? null, width: w.map?.width || 2752, height: w.map?.height || 1536 },
        objects: (w.objects || []).map(({ id, x, y, w: ow, flip, level, fx }) => ({
          id, x: Math.round(x), y: Math.round(y), w: Math.round(ow), flip, level, fx,
        })),
        regions: (w.regions || []).map(({ name, level, baseY, points }) => ({
          name, level, baseY: Math.round(baseY), points: (points || []).map((p) => p.map(Math.round)),
        })),
      })),
    }),
    [doc],
  );

  /** 把 layout 写入当前工作区（导入 JSON 用） */
  const applyLayout = useCallback((layout) => {
    if (!layout) return;
    if (Array.isArray(layout)) layout = { objects: layout };
    const objs = (layout.objects || []).map((o) => ({
      kind: 'sprite',
      uid: nextUid(),
      id: o.id,
      x: o.x,
      y: o.y,
      w: o.w,
      flip: !!o.flip,
      level: o.level ?? 1,
      fx: o.fx || {},
    }));
    const regs = (layout.regions || []).map((r) => ({
      kind: 'region',
      uid: nextUid(),
      name: r.name || '区域',
      level: r.level ?? 2,
      baseY: r.baseY ?? Math.max(...(r.points || [[0, 0]]).map((p) => p[1])),
      points: (r.points || []).map((p) => [...p]),
    }));
    patchWs({
      ...(layout.map?.src && layout.map.width ? { map: layout.map } : {}),
      objects: objs,
      regions: regs,
    });
    setSelection(null);
  }, [patchWs]);

  // ---------------- 工作区操作 ----------------
  const switchWorkspace = useCallback((id) => {
    setDoc((d) => (d && d.activeId !== id ? { ...d, activeId: id } : d));
    setSelection(null);
    setDraft(null);
    setTool('select');
  }, []);

  const createWorkspace = useCallback((name) => {
    const w = makeBlankWorkspace(name);
    setDoc((d) => ({ ...(d || normalizeDoc(null)), activeId: w.id, workspaces: [...(d?.workspaces || []), w] }));
    setSelection(null);
    setDraft(null);
    setInfo(`新工作区「${name}」已创建：在「生成」面板上传或生成场景图开始`);
  }, []);

  const renameWorkspace = useCallback((id, name) => {
    setDoc((d) => (d ? { ...d, workspaces: d.workspaces.map((w) => (w.id === id ? { ...w, name } : w)) } : d));
  }, []);

  const deleteWorkspace = useCallback((id) => {
    setDoc((d) => {
      if (!d || d.workspaces.length <= 1) return d;
      const rest = d.workspaces.filter((w) => w.id !== id);
      if (!rest.length) return d;
      return { ...d, workspaces: rest, activeId: d.activeId === id ? rest[0].id : d.activeId };
    });
    setSelection(null);
    setDraft(null);
    setInfo('工作区已删除，已切换到首个工作区');
  }, []);

  // ---------------- 初始化 ----------------
  useEffect(() => {
    (async () => {
      host.ready();
      const init = await Promise.race([host.init(), sleep(3000).then(() => ({}))]);
      let raw = init?.layout;
      if (!raw) {
        try {
          raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null')
            || JSON.parse(localStorage.getItem(LEGACY_LS_KEY) || 'null');
        } catch {
          /* ignore */
        }
      }
      const doc = normalizeDoc(raw);
      setDoc(doc);
      // 重载后 uidRef 与持久化数据对齐：扫全部工作区 objects/regions 的 uid 取 max，
      // 防止新元素 uid 从 1 重数与已有元素撞号（选择/更新/删除会命中错误目标）
      let maxUid = 0;
      (doc?.workspaces || []).forEach((w) => {
        (w.objects || []).forEach((o) => { if (Number.isFinite(o?.uid) && o.uid > maxUid) maxUid = o.uid; });
        (w.regions || []).forEach((r) => { if (Number.isFinite(r?.uid) && r.uid > maxUid) maxUid = r.uid; });
      });
      uidRef.current = maxUid;
      if (init?.upstreamImages?.length) {
        setUpstream(init.upstreamImages);
        setInfo(`注入了 ${init.upstreamImages.length} 张上游图片，可在「生成」面板使用`);
      }
      setReady(true);
      // 关闭对话框期间完成的生成结果（一次性）：恢复展示并回执
      const pr = init?.pendingResult;
      if (pr && Array.isArray(pr.urls) && pr.urls.length) {
        setGen({ kind: pr.kind, running: false, error: null, urls: pr.urls, prompt: pr.prompt });
        setRightTab('gen');
        if (pr.kind === 'sprite') pushSplits(pr.urls, splitModeRef.current);
        if (pr.stamp) host.ackResult(pr.stamp);
      }
    })();
  }, []);

  // ---------------- 宿主节点生成进度/结果（camp:gen-state / camp:gen-result） ----------------
  useEffect(() => {
    const off = host.onGenMessage((msg) => {
      if (!msg || !msg.kind) return;
      if (msg.done) {
        const urls = Array.isArray(msg.urls) ? msg.urls : [];
        setGen({
          kind: msg.kind,
          running: false,
          error: urls.length ? null : '工作流未返回图片',
          urls,
          prompt: msg.prompt,
        });
        // 拆分类（sprite）结果追加进工作区 splits 历史（持久化，生成面板统一展示）
        if (msg.kind === 'sprite' && urls.length) pushSplits(urls, splitModeRef.current);
        setInfo(urls.length ? `生成完成（${urls.length} 张），请在「生成」面板应用` : '生成未返回图片');
        if (msg.stamp) host.ackResult(msg.stamp);
      } else {
        setGen((g) => ({
          kind: msg.kind,
          running: !!msg.running,
          error: msg.error || null,
          urls: msg.running ? null : (g?.urls || null),
          prompt: msg.prompt || g?.prompt,
        }));
        if (msg.running) setInfo('宿主节点生成中…');
        else if (msg.error) setInfo(`生成失败：${msg.error}`);
      }
    });
    return off;
  }, []);

  // ---------------- 自动保存（debounce → 节点数据 + localStorage 兜底） ----------------
  useEffect(() => {
    if (!ready || !doc) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const d = dumpDoc();
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(d));
      } catch {
        /* ignore */
      }
      host.saveLayout(d);
    }, 600);
    return () => clearTimeout(saveTimer.current);
  }, [doc, ready, dumpDoc]);

  // ---------------- 对象操作 ----------------
  const updateObject = useCallback((uid, patch) => {
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((w) =>
          w.id === d.activeId
            ? { ...w, objects: w.objects.map((o) => (o.uid === uid ? { ...o, ...patch } : o)) }
            : w,
        ),
      };
    });
  }, []);
  const updateRegion = useCallback((uid, patch) => {
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((w) =>
          w.id === d.activeId
            ? { ...w, regions: w.regions.map((r) => (r.uid === uid ? { ...r, ...patch } : r)) }
            : w,
        ),
      };
    });
  }, []);

  const addSpriteAt = useCallback(
    (assetId, x, y) => {
      const a = assets.find((s) => s.id === assetId);
      if (!a) return;
      const uid = nextUid();
      patchWs({
        objects: [
          ...objects,
          { kind: 'sprite', uid, id: assetId, x, y, w: a.w, flip: false, level: 1, fx: {} },
        ],
      });
      setSelection(uid);
      setInfo(`添加 ${a.name}（底部中心 x=${Math.round(x)} y=${Math.round(y)}）`);
    },
    [assets, objects, patchWs],
  );

  const deleteSelected = useCallback(() => {
    if (!selection) return;
    patchWs({
      objects: objects.filter((o) => o.uid !== selection),
      regions: regions.filter((r) => r.uid !== selection),
    });
    setSelection(null);
    setInfo('已删除选中元素');
  }, [selection, objects, regions, patchWs]);

  const duplicateSelected = useCallback(() => {
    if (selObj) {
      const uid = nextUid();
      patchWs({
        objects: [
          ...objects,
          { ...selObj, uid, x: selObj.x + 60, y: selObj.y + 30, fx: { ...selObj.fx } },
        ],
      });
      setSelection(uid);
    } else if (selRegion) {
      const uid = nextUid();
      patchWs({
        regions: [
          ...regions,
          {
            ...selRegion,
            uid,
            points: selRegion.points.map((p) => [p[0] + 40, p[1] + 40]),
            baseY: selRegion.baseY + 40,
            name: selRegion.name + ' 副本',
          },
        ],
      });
      setSelection(uid);
    }
  }, [selObj, selRegion, objects, regions, patchWs]);

  const clearLayout = useCallback(() => {
    patchWs({ objects: [] });
  }, [patchWs]);

  /** 删除素材：连同引用它的摆放一并删除（选中项被删时清选中）。 */
  const deleteAsset = useCallback(
    (assetId) => {
      const a = assets.find((s) => s.id === assetId);
      if (!a) return;
      const removedObjects = objects.filter((o) => o.id === assetId);
      patchWs({
        assets: assets.filter((s) => s.id !== assetId),
        objects: objects.filter((o) => o.id !== assetId),
      });
      if (removedObjects.some((o) => o.uid === selection)) setSelection(null);
      setInfo(
        removedObjects.length > 0
          ? `已删除素材「${a.name}」（连带 ${removedObjects.length} 个摆放）`
          : `已删除素材「${a.name}」`,
      );
    },
    [assets, objects, selection, patchWs],
  );

  /** 一键清空素材库：全部素材 + 全部精灵摆放删除（区域保留），需确认 */
  const clearAssets = useCallback(() => {
    if (!assets.length) return;
    if (!window.confirm(`确定清空素材库？将删除全部 ${assets.length} 个素材及所有摆放（区域保留，需重新生成/上传素材）。`)) return;
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((w) => (w.id === d.activeId
          ? { ...w, assets: [], objects: (w.objects || []).filter((o) => o.kind !== 'sprite') }
          : w)),
      };
    });
    setSelection(null);
    setInfo('已清空素材库（连带删除全部摆放，区域保留）');
  }, [assets.length]);

  // ---------------- 区域绘制 ----------------
  const finishDraw = useCallback(() => {
    if (!draft || draft.length < 3) {
      setDraft(null);
      return;
    }
    const uid = nextUid();
    patchWs({
      regions: [
        ...regions,
        {
          kind: 'region',
          uid,
          name: `区域 ${regions.length + 1}`,
          level: 2,
          baseY: Math.max(...draft.map((p) => p[1])),
          points: draft.map((p) => [...p]),
        },
      ],
    });
    setDraft(null);
    setSelection(uid);
    setTool('select');
    setInfo(`遮挡区域完成（${draft.length} 个顶点），可拖动顶点/基线微调`);
  }, [draft, regions, patchWs]);

  const stagePointerDown = useCallback(
    (p) => {
      // 回到起点闭合
      if (draft && draft.length >= 3) {
        const f = draft[0];
        if (Math.hypot(p.x - f[0], p.y - f[1]) < 14 / view.scale) {
          finishDraw();
          return;
        }
      }
      setDraft((d) => [...(d || []), [p.x, p.y]]);
    },
    [draft, view.scale, finishDraw],
  );
  const addDraftPoint = useCallback((p) => {
    setDraft((d) => [...(d || []), [p.x, p.y]]);
  }, []);

  const deleteRegionVertex = useCallback((uid, index) => {
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((w) =>
          w.id === d.activeId
            ? { ...w, regions: w.regions.map((r) => (r.uid === uid ? { ...r, points: r.points.filter((_, i) => i !== index) } : r)) }
            : w,
        ),
      };
    });
  }, []);
  const insertRegionVertex = useCallback((uid, edgeIndex, p) => {
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((w) => {
          if (w.id !== d.activeId) return w;
          return {
            ...w,
            regions: w.regions.map((r) => {
              if (r.uid !== uid) return r;
              const pts = [...r.points];
              pts.splice(edgeIndex + 1, 0, [p.x, p.y]);
              return { ...r, points: pts };
            }),
          };
        }),
      };
    });
  }, []);

  // ---------------- 视图 ----------------
  const fitView = useCallback(() => {
    const vp = document.querySelector('.stage-viewport');
    if (!vp || !map.width) return;
    const r = vp.getBoundingClientRect();
    const scale = Math.min(r.width / map.width, r.height / map.height) * 0.96;
    setView((v) => ({
      ...v,
      scale,
      pan: { x: (r.width - map.width * scale) / 2, y: (r.height - map.height * scale) / 2 },
    }));
  }, [map]);

  // 切换工作区 / 首次就绪后适应视图
  const wsLoadedRef = useRef(null);
  useEffect(() => {
    if (!ready || !doc?.activeId) return;
    if (wsLoadedRef.current === doc.activeId) return;
    wsLoadedRef.current = doc.activeId;
    if (doc.activeId) {
      const t = setTimeout(fitView, 30);
      return () => clearTimeout(t);
    }
  }, [ready, doc?.activeId, fitView]);

  // 工作区切换时同步参考图叠加
  useEffect(() => {
    setView((v) => ({ ...v, refSrc: sceneImage || null, showRef: false }));
  }, [doc?.activeId, sceneImage]);

  // ---------------- 快捷键 ----------------
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return;
      const k = e.key;
      if (tool === 'draw') {
        if (k === 'Enter') { e.preventDefault(); finishDraw(); }
        else if (k === 'Escape') setDraft(null);
        else if (k === 'Backspace') { e.preventDefault(); setDraft((d) => (d && d.length ? d.slice(0, -1) : d)); }
        return;
      }
      if (k === 'v' || k === 'V') setTool('select');
      else if (k === 'p' || k === 'P') setTool('draw');
      else if ((k === 'Delete' || k === 'Backspace') && selection) { e.preventDefault(); deleteSelected(); }
      else if (k === 'f' || k === 'F' && selObj) updateObject(selObj.uid, { flip: !selObj.flip });
      else if ((k === 'd' || k === 'D') && (e.ctrlKey || e.metaKey) && selection) { e.preventDefault(); duplicateSelected(); }
      else if (/^[0-3]$/.test(k) && selection) {
        const lv = +k;
        if (selObj) updateObject(selObj.uid, { level: lv });
        if (selRegion) updateRegion(selRegion.uid, { level: lv });
      } else if (k.startsWith('Arrow') && (selObj || selRegion)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0;
        const dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
        if (selObj) updateObject(selObj.uid, { x: selObj.x + dx, y: selObj.y + dy });
        if (selRegion)
          updateRegion(selRegion.uid, {
            points: selRegion.points.map((p) => [p[0] + dx, p[1] + dy]),
            baseY: selRegion.baseY + dy,
          });
      } else if (k === '+' || k === '=') setView((v) => ({ ...v, scale: Math.min(2.5, v.scale * 1.15) }));
      else if (k === '-') setView((v) => ({ ...v, scale: Math.max(0.04, v.scale / 1.15) }));
      else if (k === '0') fitView();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------------- 导入 / 导出 ----------------
  const importJson = (file) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        // v2 文档：合并工作区列表；旧 layout：导入当前工作区
        if (data?.version === 2 && Array.isArray(data.workspaces)) {
          setDoc((d) => {
            const incoming = data.workspaces.map((w) => ({ ...makeBlankWorkspace(w.name), ...w }));
            return { ...d, workspaces: [...(d?.workspaces || []), ...incoming], activeId: incoming[0]?.id || d?.activeId };
          });
          setInfo(`已导入 ${data.workspaces.length} 个工作区`);
        } else {
          applyLayout(data);
          setInfo('布局已导入当前工作区');
        }
      } catch (err) {
        setInfo(`导入失败：${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  const exportPng = async () => {
    try {
      setInfo('正在合成场景 PNG…');
      const canvas = await composeScene({ map, objects, assets, regions, zOf });
      const dataUrl = canvasToDataUrl(canvas);
      await host.exportImage(dataUrl, `scene-${Date.now()}.png`);
      setInfo('场景已导出到节点输出图片');
    } catch (err) {
      setInfo(`导出失败：${err.message}`);
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(dumpLayout(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(ws?.name || 'workspace').replace(/[\\/:*?"<>|]/g, '_')}-layout.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  // ---------------- 拆分结果历史（工作区级持久化） ----------------
  // 每次拆分生成（kind sprite，部件/整件两种模式）返回的图存 ws.splits：
  // [{id, url, mode:'part'|'building', at}]——生成面板统一展示历史，可删除。
  // mode 由发起侧（GeneratePanel）通过 setSplitMode 记录（同一时刻只有一个生成在跑，结果即当前模式）
  const splitModeRef = useRef('part');
  const setSplitMode = useCallback((m) => { splitModeRef.current = m === 'building' ? 'building' : 'part'; }, []);

  /** 唯一 split id：字符串随机（nextUid 是会话内计数，重载后从 1 重数会与持久化 splits 撞号 → 删除错乱） */
  const nextSplitId = () => `sp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const pushSplits = useCallback((urls, mode) => {
    const list = (Array.isArray(urls) ? urls : []).filter(Boolean);
    if (!list.length) return;
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((w) => (w.id === d.activeId
          ? { ...w, splits: [...(w.splits || []), ...list.map((url) => ({ id: nextSplitId(), url, mode: mode || splitModeRef.current, at: Date.now() }))] }
          : w)),
      };
    });
  }, []);

  const deleteSplit = useCallback((id) => {
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((w) => (w.id === d.activeId
          ? { ...w, splits: (w.splits || []).filter((s) => s.id !== id) }
          : w)),
      };
    });
  }, []);

  // ---------------- 差异提取预览（十八改预览 / 十九改舞台级） ----------------
  // 点击「差异提取」后进入预览态：差异图以叠加层直接铺在舞台地图上（stage-diff-overlay），
  // 顶部悬浮条调容差（防抖重算）与透明度；「确认添加」才入库进拆分历史。
  const [diffPrev, setDiffPrev] = useState(null); // {dataUrl,diffRatio,tol,imgs,w,h}
  const [diffAlpha, setDiffAlpha] = useState(70); // 预览叠层透明度 %
  const [diffBusy, setDiffBusy] = useState(false); // 容差重算中
  const [diffPost, setDiffPost] = useState(false); // 确认入库中
  const diffRecalcRef = useRef(0); // 重算防抖 timer
  const diffImgRef = useRef(null); // 预览图缓存引用（容差重算免重复网络加载）
  const diffParamsRef = useRef({ tol: 46, fill: true, buildingsOnly: false }); // 最新重算参数（tol/闭合/只显示建筑）

  /** 进入差异提取预览（GeneratePanel 按钮触发）：算法跑出初始结果，不直接入库 */
  const runDiffExtract = useCallback(async () => {
    const sceneImg = ws?.sceneImage;
    const mapImgSrc = map?.src;
    if (!sceneImg) { setInfo('请先生成或上传场景整图（差异提取需要它作为原图）'); return; }
    if (!mapImgSrc) { setInfo('当前工作区没有背景地图——差异提取需要空地图作为「擦除后」的对照'); return; }
    setDiffPost(true);
    try {
      setInfo('正在逐像素差分（本地算法）…');
      const imgs = { scene: await loadImage(sceneImg), map: await loadImage(mapImgSrc) };
      diffImgRef.current = imgs;
      diffParamsRef.current = { tol: 46, fill: true, buildingsOnly: false };
      const r = await extractDiff(imgs.scene, imgs.map, diffParamsRef.current);
      if (r.diffRatio < 0.0005) {
        setInfo('两图几乎一致，未检测到差异——确认空地图是同一场景的擦除版？');
        return;
      }
      setDiffAlpha(70);
      setDiffPrev({ ...r, ...diffParamsRef.current, imgs });
      setInfo(`差异提取预览已生成（差异占比 ${(r.diffRatio * 100).toFixed(1)}%）——在舞台上调整容差与透明度，确认后入库`);
    } catch (err) {
      setInfo(`差异提取失败：${err.message}`);
    } finally {
      setDiffPost(null);
    }
  }, [ws, map, setInfo]);

  /** 参数变更后的防抖重算（250ms；用缓存的 img 引用与最新参数） */
  const scheduleDiffRecalc = useCallback(() => {
    clearTimeout(diffRecalcRef.current);
    const imgs = diffImgRef.current;
    if (!imgs) return;
    const params = { ...diffParamsRef.current };
    diffRecalcRef.current = setTimeout(async () => {
      setDiffBusy(true);
      try {
        const r = await extractDiff(imgs.scene, imgs.map, params);
        setDiffPrev((p) => (p ? { ...p, ...r } : p));
      } catch (err) {
        setInfo(`差异重算失败：${err.message}`);
      } finally {
        setDiffBusy(false);
      }
    }, 250);
  }, [setInfo]);

  /** 容差变更：更新参数并防抖重算 */
  const onDiffTol = useCallback((tol) => {
    diffParamsRef.current.tol = tol;
    setDiffPrev((p) => (p ? { ...p, tol } : p));
    scheduleDiffRecalc();
  }, [scheduleDiffRecalc]);

  /** 闭合开关（二十改）：透明像素被不透明区域包围时填回（填孔洞），防抖重算 */
  const onDiffFill = useCallback((fill) => {
    diffParamsRef.current.fill = fill;
    setDiffPrev((p) => (p ? { ...p, fill } : p));
    scheduleDiffRecalc();
  }, [scheduleDiffRecalc]);

  /** 只显示建筑开关（二十一改）：连通分量过滤小碎片（杂草/阴影噪点），防抖重算 */
  const onDiffBuildingsOnly = useCallback((buildingsOnly) => {
    diffParamsRef.current.buildingsOnly = buildingsOnly;
    setDiffPrev((p) => (p ? { ...p, buildingsOnly } : p));
    scheduleDiffRecalc();
  }, [scheduleDiffRecalc]);

  /** 确认入库：当前预览结果上传 → 拆分历史（mode 'diff'），退出预览态 */
  const confirmDiff = useCallback(async () => {
    if (!diffPrev) return;
    setDiffPost(true);
    try {
      const up = await host.upload(diffPrev.dataUrl, `diff-${Date.now().toString(36)}.png`);
      pushSplits([up.url], 'diff');
      setInfo(`差异提取已入库（差异占比 ${(diffPrev.diffRatio * 100).toFixed(1)}%）——可自动摆放或手动编辑`);
      setDiffPrev(null);
    } catch (err) {
      setInfo(`入库失败：${err.message}`);
    } finally {
      setDiffPost(null);
    }
  }, [diffPrev, pushSplits, setInfo]);

  const cancelDiff = useCallback(() => setDiffPrev(null), []);

  /**
   * 整件拆分结果自动摆放：连通分量切片（带图上原位 bbox）→ 修蓝影 → 上传入库
   * → 按原图→地图比例换算，直接在原位创建摆放（锚点=切片底边中心）。
   */
  const autoPlace = useCallback(async (url) => {
    try {
      setInfo('整件拆分自动摆放中…（切片 → 入库 → 原位摆放）');
      const img = await loadImage(url);
      const parts = await splitSpriteSheet(img);
      if (!parts.length) { setInfo('未在整件拆分结果中检测到物体块'); return; }
      const mapW = map?.width || img.naturalWidth;
      const scale = mapW / img.naturalWidth;
      const stamp = new Date().toTimeString().slice(0, 8);
      let done = 0;
      for (const p of parts) {
        const r = await postprocessSprite(p.dataUrl, { fixBlue: true, trim: false });
        const up = await host.upload(r.dataUrl, `building-${Date.now().toString(36)}-${done}.png`);
        const assetId = `gen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const name = `整件 ${stamp} #${done + 1}`;
        const asset = {
          id: assetId,
          name,
          src: up.url,
          w: Math.max(60, Math.round(p.w * scale)),
          ratio: r.ratio,
        };
        const obj = {
          kind: 'sprite',
          uid: nextUid(),
          id: assetId,
          x: Math.round((p.x + p.w / 2) * scale),
          y: Math.round((p.y + p.h) * scale),
          w: Math.round(p.w * scale),
          flip: false,
          level: 1,
          fx: {},
        };
        setDoc((d) => {
          if (!d) return d;
          return {
            ...d,
            workspaces: d.workspaces.map((w) => (w.id === d.activeId
              ? { ...w, assets: [...(w.assets || []), asset], objects: [...(w.objects || []), obj] }
              : w)),
          };
        });
        done++;
        setInfo(`自动摆放中… ${done}/${parts.length}`);
      }
      setInfo(`自动摆放完成：${done} 个整件已入库并按原位摆放`);
    } catch (err) {
      setInfo(`自动摆放失败：${err.message}`);
    }
  }, [map]);

  /**
   * 手动编辑（宿主图片拆分器）导出切片的原位摆放（十四改）：
   * items = [{url, box:{x,y,w,h}, imageWidth, imageHeight}]（box = 切片在拆分器原图
   * 自然像素中的位置）→ 逐片修蓝影（bbox 已紧，无需再裁）→ 上传入库
   * → 按拆分器原图→地图比例换算原位创建摆放（锚点=切片底边中心）。
   * 无 box 的 item 退化为仅入库（不放摆放）。
   */
  const placeSplitItems = useCallback(async (items) => {
    const list = (Array.isArray(items) ? items : []).filter((it) => it && it.url);
    if (!list.length) return;
    try {
      const stamp = new Date().toTimeString().slice(0, 8);
      let placed = 0;
      let stored = 0;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        const scale = it.box && it.imageWidth
          ? (map?.width || it.imageWidth) / it.imageWidth
          : null;
        const r = await postprocessSprite(it.url, { fixBlue: true, trim: false });
        const up = await host.upload(r.dataUrl, `split-${Date.now().toString(36)}-${i}.png`);
        const assetId = `gen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const asset = {
          id: assetId,
          name: `素材 ${stamp} #${i + 1}`,
          src: up.url,
          w: Math.max(60, Math.round(scale ? it.box.w * scale : Math.min(400, r.w))),
          ratio: r.ratio,
        };
        const obj = scale ? {
          kind: 'sprite',
          uid: nextUid(),
          id: assetId,
          x: Math.round((it.box.x + it.box.w / 2) * scale),
          y: Math.round((it.box.y + it.box.h) * scale),
          w: Math.round(it.box.w * scale),
          flip: false,
          level: 1,
          fx: {},
        } : null;
        setDoc((d) => {
          if (!d) return d;
          return {
            ...d,
            workspaces: d.workspaces.map((w) => (w.id === d.activeId
              ? {
                  ...w,
                  assets: [...(w.assets || []), asset],
                  objects: obj ? [...(w.objects || []), obj] : (w.objects || []),
                }
              : w)),
          };
        });
        if (obj) placed++; else stored++;
        setInfo(`手动切片原位摆放中… ${i + 1}/${list.length}`);
      }
      setInfo(`手动编辑导出的 ${list.length} 个切片已入库${placed ? `（${placed} 个已按原位摆放${stored ? `，${stored} 个仅入库` : ''}）` : ''}`);
    } catch (err) {
      setInfo(`手动切片摆放失败：${err.message}`);
    }
  }, [map]);

  // ---------------- 生成回调（GeneratePanel → 舞台） ----------------
  // 注意：追加素材必须用函数式 setDoc（基于最新 doc 计算新数组）——
  // 批量入库（sheet 切片 / 手动编辑切片）会在一次循环里连续调用多次，
  // 若基于闭包里的旧 ws 数组追加，同批各张互相覆盖，最终只剩一张
  const onSpriteReady = useCallback(({ name, url, w, ratio }) => {
    const id = `gen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setDoc((d) => {
      if (!d) return d;
      return {
        ...d,
        workspaces: d.workspaces.map((it) => (it.id === d.activeId
          ? { ...it, assets: [...(it.assets || []), { id, name, src: url, w, ratio }] }
          : it)),
      };
    });
    setInfo(`新素材「${name}」已加入素材面板（拖到舞台摆放）`);
  }, []);

  const onMapReady = useCallback(async (url) => {
    try {
      const img = await loadImage(url);
      patchWs({ map: { src: url, width: img.naturalWidth, height: img.naturalHeight } });
      setInfo(`地图已更新（${img.naturalWidth}×${img.naturalHeight}）`);
    } catch {
      patchWs({ map: { ...(ws?.map || {}), src: url } });
    }
  }, [patchWs, ws]);

  const onSceneReady = useCallback((url) => {
    patchWs({ sceneImage: url });
    setView((v) => ({ ...v, refSrc: url, showRef: true }));
    setInfo('场景图已就绪（参考叠加已开启，可在顶栏关闭）');
  }, [patchWs]);

  /** 参考图手动上传：落地宿主后走 onSceneReady 同路径 */
  const uploadSceneImage = useCallback(async (file) => {
    try {
      setInfo('正在上传参考图…');
      const dataUrl = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(file);
      });
      const up = await host.upload(dataUrl, `scene-ref-${Date.now().toString(36)}.${file.name.split('.').pop() || 'png'}`);
      onSceneReady(up.url);
    } catch (err) {
      setInfo(`参考图上传失败：${err.message || err}`);
    }
  }, [onSceneReady]);

  // ---------------- 组装 ----------------
  const state = { map, assets, objects, regions, selection, tool, draft, view, diffPrev, diffAlpha, diffBusy, diffPost };
  const actions = useMemo(
    () => ({
      setView,
      select: setSelection,
      updateObject,
      updateRegion,
      addSpriteAt,
      stagePointerDown,
      addDraftPoint,
      finishDraw,
      deleteRegionVertex,
      insertRegionVertex,
      onDiffTol,
      onDiffFill,
      onDiffBuildingsOnly,
      setDiffAlpha,
      confirmDiff,
      cancelDiff,
    }),
    [updateObject, updateRegion, addSpriteAt, stagePointerDown, addDraftPoint, finishDraw, deleteRegionVertex, insertRegionVertex, onDiffTol, onDiffFill, onDiffBuildingsOnly, confirmDiff],
  );

  if (!ready) {
    return <div className="app-loading">场景搭建器加载中…</div>;
  }

  return (
    <div className="app">
      <Toolbar
        workspaceName={ws?.name || '未命名工作区'}
        workspaces={doc?.workspaces || []}
        activeId={doc?.activeId}
        onSwitchWorkspace={switchWorkspace}
        onCreateWorkspace={createWorkspace}
        onRenameWorkspace={renameWorkspace}
        onDeleteWorkspace={deleteWorkspace}
      />
      <div className="app-main">
        <Palette
          assets={assets}
          empty={!assets.length}
          onAdd={(id) => addSpriteAt(id, map.width / 2, map.height / 2)}
          onDelete={deleteAsset}
          onClear={clearAssets}
        />
        <Stage state={state} actions={actions} />
        <aside className="right-panel">
          <div className="tabs">
            <button className={rightTab === 'props' ? 'on' : ''} onClick={() => setRightTab('props')}>
              属性
            </button>
            <button className={rightTab === 'gen' ? 'on' : ''} onClick={() => setRightTab('gen')}>
              生成
            </button>
          </div>
          <div className="tab-body">
            {rightTab === 'props' ? (
              <Inspector
                selObj={selObj}
                selRegion={selRegion}
                asset={selObj ? assets.find((a) => a.id === selObj.id) : null}
                levels={LEVELS}
                updateObject={updateObject}
                updateRegion={updateRegion}
                deleteSelected={deleteSelected}
                duplicateSelected={duplicateSelected}
              />
            ) : (
              <GeneratePanel
                gen={gen}
                sceneImage={sceneImage}
                mapSrc={map?.src || null}
                upstream={upstream}
                splits={ws?.splits || []}
                onDeleteSplit={deleteSplit}
                onAutoPlace={autoPlace}
                onRunDiffExtract={runDiffExtract}
                diffBusy={diffPost}
                onPlaceSplitItems={placeSplitItems}
                setSplitMode={setSplitMode}
                onSpriteReady={onSpriteReady}
                onMapReady={onMapReady}
                onSceneReady={onSceneReady}
                uploadSceneImage={uploadSceneImage}
                setInfo={setInfo}
              />
            )}
          </div>
        </aside>
      </div>
      <ToolDock
        view={view}
        setView={setView}
        tool={tool}
        setTool={setTool}
        fitView={fitView}
        exportPng={exportPng}
        exportJson={exportJson}
        importJson={importJson}
        clearLayout={clearLayout}
        setInfo={setInfo}
      />
      <StatusBar
        info={info}
        selObj={selObj}
        selRegion={selRegion}
        asset={selObj ? assets.find((a) => a.id === selObj.id) : null}
        objects={objects}
        regions={regions}
        zOf={zOf}
      />
    </div>
  );
}
