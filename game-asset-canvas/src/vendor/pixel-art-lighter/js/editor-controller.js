// Pixel Art Lighter v3.6.1 — createEditorController
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 6950-7055（MIT License, (c) 2026 Red Hat Sprite）。
// 拆分时的功能性改动（拆分脚本完成，其余逻辑未动）：
//   1. 顶部 import 原本同 IIFE 内的 8 个组件工厂；
//   2. return 扩展为 { loadTexture, generateMaps, exportMaps, appState }，
//      其中 generateMaps/exportMaps 供 js/host-bridge.js（画布节点 iframe 集成）调用。
import { createTextureDocument } from './texture-document.js';
import { createCanvasPresenter } from './canvas-presenter.js';
import { createGenerationSessions } from './generation-sessions.js';
import { createSelectionEditor } from './selection-editor.js';
import { createViewportInteraction } from './viewport-interaction.js';
import { createLightingControls } from './lighting-controls.js';
import { createColorPickerController } from './color-picker-controller.js';
import { createTooltipController } from './tooltip-controller.js';
export function createEditorController({ appState, processor, fileAccess, uiControls }) {
      const { element: $, setRangeValue, setTextureInfo } = uiControls;
      let textureDocument, canvasPresenter, generationSessions, selectionEditor, viewportInteraction, lightingControls;
      textureDocument = createTextureDocument({
        appState,
        uiControls,
        processor,
        fileAccess,
        fitCanvas: (...args) => viewportInteraction.fitCanvas(...args),
        isZoomInitialized: (...args) => viewportInteraction.isZoomInitialized(...args),
        renderPixels: (...args) => canvasPresenter.renderPixels(...args),
        requestDraw: (...args) => canvasPresenter.requestDraw(...args),
        updateTextureButtons: (...args) => canvasPresenter.updateTextureButtons(...args),
      });
      canvasPresenter = createCanvasPresenter({
        appState,
        uiControls,
        processor,
        fileAccess,
        compatibleTexture: (...args) => textureDocument.compatibleTexture(...args),
        drawHintOverlay: (...args) => selectionEditor.drawHintOverlay(...args),
        editingHints: (...args) => selectionEditor.editingHints(...args),
        getSelectionRevision: (...args) => selectionEditor.getSelectionRevision(...args),
        previewGeneration: (...args) => generationSessions.previewGeneration(...args),
        saveHintUndo: (...args) => selectionEditor.saveHintUndo(...args),
        sliderNumber: (...args) => lightingControls.sliderNumber(...args),
        updateHandCursor: (...args) => viewportInteraction.updateHandCursor(...args),
        updateHintControls: (...args) => selectionEditor.updateHintControls(...args),
        updatePanHint: (...args) => viewportInteraction.updatePanHint(...args),
      });
      generationSessions = createGenerationSessions({
        appState,
        uiControls,
        processor,
        fileAccess,
        cancelSelectionGesture: (...args) => selectionEditor.cancelSelectionGesture(...args),
        ensureHints: (...args) => selectionEditor.ensureHints(...args),
        freshHints: (...args) => selectionEditor.freshHints(...args),
        getSelectionColor: (...args) => selectionEditor.getSelectionColor(...args),
        positionToolPopup: (...args) => viewportInteraction.positionToolPopup(...args),
        rebuild: (...args) => textureDocument.rebuild(...args),
        requestDraw: (...args) => canvasPresenter.requestDraw(...args),
        saveHintUndo: (...args) => selectionEditor.saveHintUndo(...args),
        updateHintControls: (...args) => selectionEditor.updateHintControls(...args),
        updatePanHint: (...args) => viewportInteraction.updatePanHint(...args),
        updateTextureButtons: (...args) => canvasPresenter.updateTextureButtons(...args),
        watchStatus: (...args) => textureDocument.watchStatus(...args),
      });
      selectionEditor = createSelectionEditor({
        appState,
        uiControls,
        processor,
        isSpaceHeld: (...args) => viewportInteraction.isSpaceHeld(...args),
        modifiedTexture: (...args) => generationSessions.modifiedTexture(...args),
        position: (...args) => viewportInteraction.position(...args),
        previewGeneration: (...args) => generationSessions.previewGeneration(...args),
        requestDraw: (...args) => canvasPresenter.requestDraw(...args),
        requestOverlayDraw: (...args) => canvasPresenter.requestOverlayDraw(...args),
        updateHandCursor: (...args) => viewportInteraction.updateHandCursor(...args),
      });
      viewportInteraction = createViewportInteraction({
        appState,
        uiControls,
        clearModifierSelection: (...args) => selectionEditor.clearModifierSelection(...args),
        currentSelectionCursor: (...args) => selectionEditor.currentSelectionCursor(...args),
        editingHints: (...args) => selectionEditor.editingHints(...args),
        markHints: (...args) => selectionEditor.markHints(...args),
        requestDraw: (...args) => canvasPresenter.requestDraw(...args),
        requestOverlayDraw: (...args) => canvasPresenter.requestOverlayDraw(...args),
        selectingHints: (...args) => selectionEditor.selectingHints(...args),
        setSelectionCursor: (...args) => selectionEditor.setSelectionCursor(...args),
        setSliderValue: (...args) => lightingControls.setSliderValue(...args),
        sliderNumber: (...args) => lightingControls.sliderNumber(...args),
      });
      lightingControls = createLightingControls({
        appState,
        uiControls,
        backgroundSample: (...args) => textureDocument.backgroundSample(...args),
        cancelTextureToggleHold: (...args) => generationSessions.cancelTextureToggleHold(...args),
        popupTextureCheckbox: (...args) => generationSessions.popupTextureCheckbox(...args),
        requestDraw: (...args) => canvasPresenter.requestDraw(...args),
      });
      for (const [openId, dialogId, closeId] of [
        ["tool-info-open", "tool-info-dialog", "tool-info-close"],
        ["tool-changelog-open", "tool-changelog-dialog", "tool-changelog-close"],
      ]) {
        const dialog = $(dialogId);
        $(openId).addEventListener("click", () => dialog.showModal());
        $(closeId).addEventListener("click", () => dialog.close());
        dialog.addEventListener("cancel", (event) => { event.preventDefault(); dialog.close(); });
        let backdropDown = false;
        const outside = (event) => {
          const rect = dialog.getBoundingClientRect();
          return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
        };
        dialog.addEventListener("pointerdown", (event) => { backdropDown = event.target === dialog && outside(event); });
        dialog.addEventListener("click", (event) => { if (backdropDown && outside(event)) dialog.close(); backdropDown = false; });
      }

      createColorPickerController({ uiControls, processor });

      createTooltipController({ uiControls, getEditSession: () => appState.edit.session });

      requestAnimationFrame(viewportInteraction.fitCanvas);
      // ===== 宿主桥接支持（game-asset-canvas 画布节点集成，见 js/host-bridge.js）=====
      function hostPrepareControls(kind) {
        // 复刻 generation-sessions.js 的 resetGenerationPreset()：把生成预设控件
        // 恢复到指定 kind 的默认值（不改 appState.edit.session，供宿主无会话调用）。
        const defaults =
          kind === "mask"
            ? { strength: 100, facets: 0, floor: 20, ceiling: 255, cavity: 35 }
            : processor.presetDefaults[$("gen-preset").value];
        for (const key of [
          "strength",
          "normal-strength",
          "edge-width",
          "facets",
          "floor",
          "ceiling",
          "cavity",
        ])
          setRangeValue(
            "gen-" + key,
            defaults[key] ??
              (key === "normal-strength"
                ? 100
                : key === "edge-width"
                  ? $("gen-preset").value === "architecture"
                    ? 1
                    : $("gen-preset").value === "character"
                      ? 2
                      : 3
                  : 0),
          );
        if (kind === "mask") setRangeValue("gen-strength", 100);
      }
      function hostGenerationOptions(kind) {
        // 与 generation-sessions.js 的 generationOptions() 同构，kind 由宿主指定。
        return {
          kind,
          preset: kind === "mask" ? "object" : $("gen-preset").value,
          strength: Number($("gen-strength").value),
          normalStrength: Number($("gen-normal-strength").value),
          edgeWidth: Number($("gen-edge-width").value),
          facets: Number($("gen-facets").value),
          floor: Number($("gen-floor").value),
          ceiling: Number($("gen-ceiling").value),
          cavity: Number($("gen-cavity").value),
          hints: null,
          merge: $("gen-merge").checked,
          bg: processor.rgb($("bg-color").value),
          hide: $("hide-bg").checked,
        };
      }
      // 供宿主调用的批量生成：复刻 openGeneration 的校验与 closeGeneration(true)
      // 的写回副作用（textures/handles/stamps/errors/setTextureInfo/rebuild/按钮/watch）。
      function generateMaps({ kinds = ["normal", "mask"] } = {}) {
        const albedo = appState.textures.albedo;
        if (!albedo) throw new Error("No albedo texture loaded.");
        if (albedo.w * albedo.h > 2048 * 2048)
          throw new Error(
            "Generation supports up to 4,194,304 pixels per image (2048 × 2048).",
          );
        const generated = [];
        for (const kind of kinds) {
          if (kind !== "normal" && kind !== "mask") continue;
          hostPrepareControls(kind);
          const data = processor.generateTexture(albedo, hostGenerationOptions(kind));
          appState.textures[kind] = data;
          fileAccess.handles[kind] = null;
          fileAccess.stamps[kind] = null;
          fileAccess.errors[kind] = null;
          setTextureInfo(
            kind,
            kind === "normal" ? "Generated Normal Map" : "Generated Light Mask",
            data,
          );
          generated.push(kind);
        }
        if (!generated.length) throw new Error("No supported map kinds requested.");
        textureDocument.rebuild();
        canvasPresenter.updateTextureButtons();
        textureDocument.watchStatus();
        return generated;
      }
      // 供宿主调用的批量导出：按视图整幅渲染并转 PNG dataUrl（参考原 export-canvas）。
      function exportMaps({ views = ["normal", "mask"], autoGenerate = true } = {}) {
        const wanted = views.filter((view) =>
          ["lit", "albedo", "normal", "mask"].includes(view),
        );
        if (!wanted.length) throw new Error("No supported views requested.");
        if (!appState.textures.albedo) throw new Error("No albedo texture loaded.");
        const missing = wanted.filter(
          (view) => (view === "normal" || view === "mask") && !appState.textures[view],
        );
        if (missing.length && autoGenerate) generateMaps({ kinds: missing });
        const images = [];
        for (const view of wanted) {
          if ((view === "normal" || view === "mask") && !appState.textures[view]) continue;
          const canvas = document.createElement("canvas");
          canvas.width = appState.width;
          canvas.height = appState.height;
          const ctx = canvas.getContext("2d");
          const image = canvasPresenter.renderPixels(ctx, view);
          ctx.putImageData(image, 0, 0);
          images.push({ kind: view, dataUrl: canvas.toDataURL("image/png") });
        }
        if (!images.length) throw new Error("No exportable maps.");
        return images;
      }
      return Object.freeze({
        loadTexture: textureDocument.load,
        generateMaps,
        exportMaps,
        get appState() {
          return appState;
        },
      });
    }
