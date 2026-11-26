// Pixel Art Lighter v3.6.1 — createGenerationSessions
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 4714-5139（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createGenerationSessions({
      appState,
      uiControls,
      processor,
      fileAccess,
      cancelSelectionGesture,
      ensureHints,
      freshHints,
      getSelectionColor,
      positionToolPopup,
      rebuild,
      requestDraw,
      saveHintUndo,
      updateHintControls,
      updatePanHint,
      updateTextureButtons,
      watchStatus,
    }) {
      const {
        element: $,
        setRangeValue,
        reportIssue,
        shortcutModalOpen,
        shortcutContextBlocked,
        onShortcut,
        setTextureInfo,
        textureInfoSnapshot,
      } = uiControls;
      const { rgb, applySurfaceHints, generateTexture, copyHints, presetDefaults } = processor;
      let generationTimer = null;
      function resetGenerationPreset() {
        const defaults =
          appState.edit.session && appState.edit.session.kind === "mask"
            ? { strength: 100, facets: 0, floor: 20, ceiling: 255, cavity: 35 }
            : presetDefaults[$("gen-preset").value];
        for (const key of [
          "strength",
          "normal-strength",
          "edge-width",
          "facets",
          "floor",
        "ceiling",
          "cavity",
        ])
          setRangeValue("gen-" + key, defaults[key] ??
            (key === "normal-strength"
              ? 100
              : key === "edge-width"
                ? $("gen-preset").value === "architecture"
                  ? 1
                  : $("gen-preset").value === "character"
                    ? 2
                    : 3
                : 0));
        if (appState.edit.session && appState.edit.session.kind === "mask") setRangeValue("gen-strength", 100);
        previewGeneration();
      }
      function generationOptions() {
        return {
          kind: appState.edit.session.kind,
          preset: appState.edit.session.kind === "mask" ? "object" : $("gen-preset").value,
          strength: Number($("gen-strength").value),
          normalStrength: Number($("gen-normal-strength").value),
          edgeWidth: Number($("gen-edge-width").value),
          facets: Number($("gen-facets").value),
          floor: Number($("gen-floor").value),
          ceiling: Number($("gen-ceiling").value),
          cavity: Number($("gen-cavity").value),
          hints: null,
          merge: $("gen-merge").checked,
          bg: rgb($("bg-color").value),
          hide: $("hide-bg").checked,
        };
      }
      function previewGeneration() {
        if (!appState.edit.session) return;
        const token = appState.edit.session;
        for (const key of [
          "strength",
          "normal-strength",
          "edge-width",
          "facets",
          "floor",
        "ceiling",
          "cavity",
        ])
          $("gen-" + key + "-value").textContent =
            $("gen-" + key).value + ((key === "floor" || key === "ceiling") ? "" : key === "edge-width" ? " px" : "%");
        clearTimeout(generationTimer);
        $(appState.edit.session?.mode === "modify" ? "modifier-status" : "generator-status").textContent =
          "";
        $(appState.edit.session?.mode === "modify" ? "modifier-apply" : "generator-apply").disabled = true;
        generationTimer = setTimeout(() => {
          if (appState.edit.session !== token) return;
          try {
            let data;
            if (token.mode === "modify") data = modifiedTexture(token);
            else {
              data = generateTexture(appState.textures.albedo, generationOptions());
              token.base = data;
            }
            appState.textures[token.kind] = data;
            token.result = data;
            setTextureInfo(token.kind, "Generated preview", data);
            rebuild();
            $(
              appState.edit.session?.mode === "modify" ? "modifier-status" : "generator-status",
            ).textContent = "";
            $(appState.edit.session?.mode === "modify" ? "modifier-apply" : "generator-apply").disabled =
              false;
          } catch (error) {
            $(
              appState.edit.session?.mode === "modify" ? "modifier-status" : "generator-status",
            ).textContent = error.message;
          }
        }, 100);
      }

      function openGeneration(kind) {
        if (!appState.textures.albedo) {
          reportIssue("Load an albedo texture before generating.");
          return;
        }
        if (appState.textures.albedo.w * appState.textures.albedo.h > 2048 * 2048) {
          reportIssue("Generation supports up to 4,194,304 pixels per image (2048 × 2048).");
          return;
        }
        if (appState.edit.session) closeGeneration(false);
        ensureHints();
        appState.edit.undo = [];
        appState.edit.redo = [];
        appState.edit.session = {
          hintSnapshot: copyHints(appState.edit.hints),
          kind,
          previous: appState.textures[kind],
          info: textureInfoSnapshot(kind),
          result: null,
          mode: "generate",
        };
        fileAccess.versions[kind]++;
        $("generator-title").textContent =
          kind === "normal" ? "Create Normal Map" : "Create Light Mask";
        $("gen-strength-label").firstChild.textContent =
          kind === "normal" ? "Shape Strength " : "Shading Strength ";
        $("gen-strength").max = kind === "normal" ? "200" : "100";
        document
          .querySelectorAll(".normal-option")
          .forEach((el) => (el.hidden = kind !== "normal"));
        document.querySelectorAll(".mask-option").forEach((el) => (el.hidden = kind !== "mask"));
        updateTextureButtons();
        updateHintControls();
        enterPopupLighting();
        $("generator").show();
        positionToolPopup($("generator"));
        resetGenerationPreset();
      }
      let textureToggleHold = null;
      function popupTextureCheckbox() {
        return $(
          appState.edit.session.mode === "modify" ? "modifier-show-texture" : "generator-show-texture",
        );
      }
      function setPopupTextureView(value) {
        if (!appState.edit.session) return;
        popupTextureCheckbox().checked = value;
        requestDraw();
      }
      function cancelTextureToggleHold() {
        if (textureToggleHold) {
          const hold = textureToggleHold;
          textureToggleHold = null;
          if (appState.edit.session === hold.session) setPopupTextureView(hold.original);
        }
      }
      window.addEventListener("keydown", (e) => {
        if (
          e.key.toLowerCase() !== "s" ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          e.defaultPrevented ||
          !appState.edit.session ||
          shortcutContextBlocked(e.target)
        )
          return;
        e.preventDefault();
        if (e.repeat || textureToggleHold) return;
        textureToggleHold = {
          session: appState.edit.session,
          original: popupTextureCheckbox().checked,
          start: performance.now(),
        };
        setPopupTextureView(!textureToggleHold.original);
      });
      window.addEventListener("keyup", (e) => {
        if (e.key.toLowerCase() !== "s" || !textureToggleHold) return;
        const hold = textureToggleHold;
        textureToggleHold = null;
        if (appState.edit.session === hold.session && performance.now() - hold.start >= 250)
          setPopupTextureView(hold.original);
      });
      window.addEventListener("blur", cancelTextureToggleHold);

      function enterPopupLighting() {
        appState.edit.session.mainLightSettings = {
          cursor: $("show-marker").value,
          follow: $("follow-mouse").checked,
        };
        $("show-marker").value = "off";
        $("show-marker").disabled = false;
        $("follow-mouse").checked = true;
        updatePanHint();
      }
      function leavePopupLighting() {
        cancelTextureToggleHold();
        const settings = appState.edit.session.mainLightSettings;
        if (settings) {
          $("show-marker").value = settings.cursor;
          $("follow-mouse").checked = settings.follow;
        }
        $("show-marker").disabled = false;
      }
      onShortcut((e) => {
        if (
          e.key !== "Enter" ||
          e.repeat ||
          e.defaultPrevented ||
          !appState.edit.session ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          e.shiftKey
        )
          return;
        if (
          e.target.closest(
            'textarea,select,[contenteditable],input:not([type="range"]):not([type="checkbox"])',
          ) ||
          shortcutModalOpen()
        )
          return;
        const button = $(appState.edit.session.mode === "modify" ? "modifier-apply" : "generator-apply"),
          focusedButton = e.target.closest("button");
        if (focusedButton && focusedButton !== button) return;
        e.preventDefault();
        if (!button.disabled) button.click();
      });
      function closeGeneration(apply) {
        if (!appState.edit.session) return;
        clearTimeout(generationTimer);
        const g = appState.edit.session;
        if (apply && !g.result) return;
        if (apply) {
          appState.textures[g.kind] = g.result;
          fileAccess.handles[g.kind] = null;
          fileAccess.stamps[g.kind] = null;
          fileAccess.errors[g.kind] = null;
          setTextureInfo(g.kind, g.kind === "normal" ? "Generated Normal Map" : "Generated Light Mask", g.result);
        } else {
          appState.edit.hints = g.hintSnapshot;
          appState.textures[g.kind] = g.previous;
          setTextureInfo(g.kind, g.info.name, g.info.size);
        }
        cancelSelectionGesture();
        leavePopupLighting();
        appState.edit.session = null;
        appState.edit.hints = null;
        appState.edit.undo = [];
        appState.edit.redo = [];
        $("generator").close();
        $("modifier").close();

        updateTextureButtons();
        rebuild();
        watchStatus();
      }
      for (const kind of ["normal", "mask"])
        $("generate-" + kind).addEventListener("click", () => openGeneration(kind));
      $("gen-preset").addEventListener("change", resetGenerationPreset);
      for (const key of [
        "strength",
        "normal-strength",
        "edge-width",
        "facets",
        "floor",
        "ceiling",
        "cavity",
        "merge",
      ])
        $("gen-" + key).addEventListener("input", previewGeneration);
      $("generator-apply").addEventListener("click", () => closeGeneration(true));
      for (const id of ["generator-cancel", "generator-close"])
        $(id).addEventListener("click", () => closeGeneration(false));
      $("generator").addEventListener("cancel", (e) => {
        e.preventDefault();
        closeGeneration(false);
      });

      function modifiedTexture(token) {
        const a = appState.textures.albedo,
          N = appState.width * appState.height,
          fg = new Uint8Array(N),
          bg = rgb($("bg-color").value);
        for (let p = 0; p < N; p++)
          fg[p] =
            a.data[p * 4 + 3] > 0 &&
            !(
              $("hide-bg").checked &&
              a.data[p * 4] === bg[0] &&
              a.data[p * 4 + 1] === bg[1] &&
              a.data[p * 4 + 2] === bg[2]
            );
        const data = applySurfaceHints(
          (token.working || token.base.data).slice(),
          fg,
          appState.edit.hints,
          token.kind,
          1,
        );
        if (token.kind === "normal" && token.mapStrength !== 100) {
          const gain = token.mapStrength / 100;
          for (let p = 0; p < N; p++) {
            if (!fg[p]) continue;
            const x = ((data[p * 4] / 255) * 2 - 1) * gain,
              y = ((data[p * 4 + 1] / 255) * 2 - 1) * gain,
              z = (data[p * 4 + 2] / 255) * 2 - 1,
              len = Math.hypot(x, y, z) || 1;
            data[p * 4] = Math.round((x / len + 1) * 127.5);
            data[p * 4 + 1] = Math.round((y / len + 1) * 127.5);
            data[p * 4 + 2] = Math.round((z / len + 1) * 127.5);
          }
        }
        return { w: appState.width, h: appState.height, data };
      }
      function openModify(kind) {
        if (!appState.textures.albedo) {
          reportIssue("Load an albedo texture before modifying.");
          return;
        }
        if (appState.edit.session) closeGeneration(false);
        appState.edit.hints = freshHints();
        appState.edit.undo = [];
        appState.edit.redo = [];
        $("hint-contiguous").checked = true;
        $("hint-selection-source").value = "albedo";
        const previous = appState.textures[kind];
        let base = previous;
        if (!base || base.w !== appState.width || base.h !== appState.height) {
          const data = new Uint8ClampedArray(appState.width * appState.height * 4);
          for (let p = 0; p < appState.width * appState.height; p++) {
            data.set(
              kind === "normal"
                ? [128, 128, 255, appState.textures.albedo.data[p * 4 + 3]]
                : [255, 255, 255, appState.textures.albedo.data[p * 4 + 3]],
              p * 4,
            );
          }
          base = { w: appState.width, h: appState.height, data };
        }
        setRangeValue("modifier-normal-strength", 100);
        $("modifier-normal-strength-value").textContent = "100%";
        appState.edit.session = {
          mode: "modify",
          kind,
          base,
          working: base.data.slice(),
          previous,
          mapStrength: 100,
          info: textureInfoSnapshot(kind),
          result: null,
          hintSnapshot: copyHints(appState.edit.hints),
        };
        fileAccess.versions[kind]++;
        $("modifier-title").textContent =
          kind === "normal" ? "Modify Normal Map" : "Modify Light Mask";
        $("modifier")
          .querySelectorAll(".normal-option")
          .forEach((el) => (el.hidden = kind !== "normal"));
        $("modifier")
          .querySelectorAll(".mask-option")
          .forEach((el) => (el.hidden = kind !== "mask"));
        $("hint-color").value = getSelectionColor();
        updateHintControls();
        updateTextureButtons();
        enterPopupLighting();
        $("modifier").show();
        positionToolPopup($("modifier"));
        previewGeneration();
        requestDraw();
      }
      $("modifier-normal-strength").addEventListener("input", () => {
        if (!appState.edit.session || appState.edit.session.mode !== "modify") return;
        saveHintUndo();
        appState.edit.session.mapStrength = Number($("modifier-normal-strength").value);
        $("modifier-normal-strength-value").textContent = appState.edit.session.mapStrength + "%";
        previewGeneration();
      });
      for (const kind of ["normal", "mask"])
        $("modify-" + kind).addEventListener("click", () => openModify(kind));
      $("modifier-apply").addEventListener("click", () => closeGeneration(true));
      for (const id of ["modifier-close", "modifier-cancel"])
        $(id).addEventListener("click", () => closeGeneration(false));
      $("modifier").addEventListener("cancel", (e) => {
        e.preventDefault();
        closeGeneration(false);
      });
      onShortcut((e) => {
        if (e.key !== "Escape" || !appState.edit.session || e.defaultPrevented) return;
        if (
          ($("art-color-picker") && !$("art-color-picker").hidden) ||
          $("tool-info-dialog").open || $("tool-changelog-dialog").open ||
          $("texture-mismatch").open
        )
          return;
        e.preventDefault();
        closeGeneration(false);
      });
      for (const id of ["generator-show-texture", "modifier-show-texture"])
        $(id).addEventListener("change", requestDraw);
      return Object.freeze({
        cancelTextureToggleHold,
        modifiedTexture,
        popupTextureCheckbox,
        previewGeneration,
      });
    }
