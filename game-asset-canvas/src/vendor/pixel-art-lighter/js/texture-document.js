// Pixel Art Lighter v3.6.1 — createTextureDocument
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 3896-4238（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createTextureDocument({
      appState,
      uiControls,
      processor,
      fileAccess,
      fitCanvas,
      isZoomInitialized,
      renderPixels,
      requestDraw,
      updateTextureButtons,
    }) {
      const { element: $, setRangeValue, reportIssue, setTextureInfo } = uiControls;
      const { hex } = processor;
      const { readImage } = fileAccess;
      const canvas = $("canvas"), ctx = canvas.getContext("2d");
      function backgroundSample() {
        const a = appState.textures.albedo;
        if (!a) return;
        const counts = new Map();
        function take(x, y) {
          const i = (y * a.w + x) * 4;
          if (a.data[i + 3] !== 255) return;
          const key = a.data[i] + "," + a.data[i + 1] + "," + a.data[i + 2];
          counts.set(key, (counts.get(key) || 0) + 1);
        }
        for (let x = 0; x < a.w; x++) {
          take(x, 0);
          take(x, a.h - 1);
        }
        for (let y = 1; y < a.h - 1; y++) {
          take(0, y);
          take(a.w - 1, y);
        }
        if (counts.size)
          $("bg-color").value = hex(
            [...counts]
              .sort((a, b) => b[1] - a[1])[0][0]
              .split(",")
              .map(Number),
          );
      }
      function updateDefaultFalloff() {
        const value = 70;
        const input = $("falloff");
        input.defaultValue = String(value);
        setRangeValue(input, value);
        appState.lighting.overrides.falloff = value;
      }
      function rebuild() {
        const a = appState.textures.albedo;
        if (!a) return;
        const oldW = appState.width,
          oldH = appState.height;
        appState.width = a.w;
        appState.height = a.h;
        if (!isZoomInitialized() || oldW !== appState.width || oldH !== appState.height) {
          appState.light.x = appState.width / 2;
          appState.light.y = appState.height / 2;
        } else {
          appState.light.x = (appState.light.x / oldW) * appState.width;
          appState.light.y = (appState.light.y / oldH) * appState.height;
        }
        if (canvas.width !== appState.width) canvas.width = appState.width;
        if (canvas.height !== appState.height) canvas.height = appState.height;
        if (!isZoomInitialized() || oldW !== appState.width || oldH !== appState.height) fitCanvas();
        Object.assign(appState.render, processor.prepareTextures(a, appState.textures.normal));
        requestDraw();
      }
      $("export-canvas").addEventListener("click", async () => {
        if (!appState.textures.albedo || appState.edit.session) return;
        const image = renderPixels(ctx, "lit");
        const name = (
            $("albedo-info").querySelector(".texture-filename")?.textContent || "Texture"
          ).replace(/\.[^.]+$/, ""),
          filename = name + "-Final.png";
        try {
          await fileAccess.exportPNG(image, filename);
        } catch (error) {
          if (error.name !== "AbortError")
            reportIssue("Could not save preview: " + error.message);
        }
      });

      function compatibleTexture(kind) {
        const t = appState.textures[kind],
          a = appState.textures.albedo;
        return t && a && t.w === a.w && t.h === a.h ? t : null;
      }
      function clearTexture(kind) {
        fileAccess.versions[kind]++;
        fileAccess.handles[kind] = null;
        fileAccess.stamps[kind] = null;
        fileAccess.errors[kind] = null;
        appState.textures[kind] = null;
        $(kind + "-file").value = "";
        setTextureInfo(kind, kind === "normal"
            ? "Flat surface"
            : kind === "mask"
              ? "All pixels receive light"
              : "No albedo");
      }
      function imageDimensionsMismatch(kind, data) {
        return ["albedo", "normal", "mask"].some(
          (k) =>
            k !== kind && appState.textures[k] && (appState.textures[k].w !== data.w || appState.textures[k].h !== data.h),
        );
      }
      function confirmNewResolution() {
        const dialog = $("texture-mismatch");
        if (dialog.open) return Promise.resolve(false);
        return new Promise((resolve) => {
          let done = false;
          const finish = (accepted) => {
            if (done) return;
            done = true;
            dialog.removeEventListener("click", click);
            dialog.removeEventListener("cancel", cancel);
            dialog.removeEventListener("close", closed);
            dialog.close();
            resolve(accepted);
          };
          const click = (e) => {
            const button = e.target.closest("[data-resolution-choice]");
            if (button) finish(button.dataset.resolutionChoice === "continue");
          };
          const cancel = (e) => {
            e.preventDefault();
            finish(false);
          };
          const closed = () => finish(false);
          dialog.addEventListener("click", click);
          dialog.addEventListener("cancel", cancel);
          dialog.addEventListener("close", closed);
          dialog.showModal();
        });
      }
      async function load(kind, uri, name, detectBackground = true) {
        const version = ++fileAccess.versions[kind];
        try {
          const data = await readImage(uri);
          if (version !== fileAccess.versions[kind]) return false;
          if (detectBackground && imageDimensionsMismatch(kind, data)) {
            if (!(await confirmNewResolution()) || version !== fileAccess.versions[kind]) return false;
            for (const k of ["albedo", "normal", "mask"])
              if (
                k !== kind &&
                appState.textures[k] &&
                (appState.textures[k].w !== data.w || appState.textures[k].h !== data.h)
              )
                clearTexture(k);
            appState.edit.hints = null;
            appState.edit.undo = [];
            appState.edit.redo = [];
            appState.render.normals = null;
            appState.render.albedoLinear = null;
          }
          appState.textures[kind] = data;
          setTextureInfo(kind, name, data);
          if (kind === "albedo" && detectBackground) {
            appState.edit.hints = null;
            // Fresh loads use alpha if any pixel is transparent or translucent.
            // Automatic refresh preserves manual Hide BG choices.
            let hasTransparency = false;
            for (let i = 3; i < data.data.length; i += 4) {
              if (data.data[i] < 255) { hasTransparency = true; break; }
            }
            if (hasTransparency) $("hide-bg").checked = false;
            backgroundSample();
            updateDefaultFalloff();
          }
          rebuild();
          requestDraw();
          return true;
        } catch (e) {
          if (version === fileAccess.versions[kind]) {
            reportIssue(name + ": " + e.message);
          }
          return false;
        }
      }
      async function linkExportedTexture(kind, handle, texture) {
        let file;
        try {
          file = await handle.getFile();
        } catch (error) {
          reportIssue("Texture saved, but could not link it. Browse the saved file to link it.");
          return;
        }
        if (appState.textures[kind] !== texture) return;
        fileAccess.handles[kind] = handle;
        fileAccess.stamps[kind] = file.lastModified + ":" + file.size;
        fileAccess.errors[kind] = null;
        setTextureInfo(kind, file.name, texture);
        watchStatus();
        requestDraw();
      }
      function watchStatus() {
        if (appState.edit.session) {
          $("watch-status").textContent = "Automatic refresh paused";
          return;
        }
        if (!fileAccess.canWatch) {
          $("watch-status").textContent = "Automatic file refresh may not be supported.";
          return;
        }
        const linked = Object.keys(fileAccess.handles).filter((k) => fileAccess.handles[k]),
          errors = linked.filter((k) => fileAccess.errors[k]);
        $("watch-status").textContent = errors.length
          ? errors.map((k) => k + ": " + fileAccess.errors[k]).join(" · ")
          : "";
      }

      for (const kind of ["albedo", "normal", "mask"]) {
        $("open-" + kind).addEventListener("click", async () => {
          if (!fileAccess.canWatch) {
            $(kind + "-file").click();
            return;
          }
          try {
            const handle = await fileAccess.pickPNG();
            const file = await handle.getFile();
            const ok = await loadFile(kind, file);
            if (ok) {
              fileAccess.handles[kind] = handle;
              fileAccess.stamps[kind] = file.lastModified + ":" + file.size;
              fileAccess.errors[kind] = null;
              watchStatus();
            }
          } catch (e) {
            if (e.name !== "AbortError") {
              $("watch-status").textContent =
                "Could not open a linked file: " + e.message + "; use the fallback file picker.";
              $(kind + "-file").click();
            }
          }
        });
        $(kind + "-file").addEventListener("change", async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          if (await loadFile(kind, f)) {
            fileAccess.handles[kind] = null;
            fileAccess.stamps[kind] = null;
            fileAccess.errors[kind] = null;
          }
          watchStatus();
        });
        $("clear-" + kind).addEventListener("click", () => {
          clearTexture(kind);
          if (kind === "albedo") {
            appState.render.normals = null;
            appState.render.albedoLinear = null;
            requestDraw();
          } else rebuild();
          watchStatus();
        });
      }

      fileAccess.startWatching({
        isPaused: () => !!appState.edit.session || $("texture-mismatch").open || document.hidden,
        onChanged: loadFile,
        onStatus: watchStatus,
      });
      watchStatus();

      for (const kind of ["normal", "mask"]) {
        $("export-" + kind).addEventListener("click", async () => {
          if (appState.edit.session || fileAccess.saving.has(kind)) return;
          const texture = appState.textures[kind];
          if (!texture) {
            reportIssue("Load or generate a " + kind + " texture first.");
            return;
          }
          const name = (
              $("albedo-info").querySelector(".texture-filename")?.textContent || "Texture"
            ).replace(/\.[^.]+$/, ""),
            filename = name + (kind === "normal" ? "-Normal" : "-Light Mask") + ".png";
          fileAccess.saving.add(kind);
          $("export-" + kind).disabled = true;

          try {
            const handle = await fileAccess.exportPNG(texture, filename, {
              verify: true,
              onHandle: () => { ++fileAccess.versions[kind]; },
            });
            if (handle) await linkExportedTexture(kind, handle, texture);
          } catch (error) {
            if (error.name !== "AbortError") reportIssue("Could not save texture: " + error.message);
          } finally {
            fileAccess.saving.delete(kind);
            updateTextureButtons();
          }
        });
      }
      for (const kind of ["albedo", "normal", "mask"]) {
        const button = $("open-" + kind);
        button.addEventListener("dragover", (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          button.classList.add("drag-over");
        });
        button.addEventListener("dragleave", () => button.classList.remove("drag-over"));
        button.addEventListener("drop", async (e) => {
          e.preventDefault();
          button.classList.remove("drag-over");
          if (appState.edit.session) return;
          const item = [...e.dataTransfer.items].find((item) => item.kind === "file");
          const fallback = e.dataTransfer.files[0];
          const handlePromise =
            fileAccess.canWatch && item && item.getAsFileSystemHandle ? item.getAsFileSystemHandle() : null;
          try {
            const handle = handlePromise ? await handlePromise : null;
            if (handle && handle.kind !== "file")
              throw Error("Drop an image file, not a folder.");
            const file = handle ? await handle.getFile() : fallback;
            if (!file) return;
            if (await loadFile(kind, file)) {
              fileAccess.handles[kind] = handle;
              fileAccess.stamps[kind] = handle ? file.lastModified + ":" + file.size : null;
              fileAccess.errors[kind] = null;
              watchStatus();
            }
          } catch (error) {
            reportIssue("Could not load dropped file: " + error.message);
          }
        });
      }
      document.addEventListener("dragover", (e) => {
        if ([...e.dataTransfer.types].includes("Files")) e.preventDefault();
      });
      document.addEventListener("drop", (e) => {
        if ([...e.dataTransfer.types].includes("Files")) e.preventDefault();
      });

      async function loadFile(kind, file, detectBackground = true) {
        try {
          return await fileAccess.withPNG(file, (uri) => load(kind, uri, file.name, detectBackground));
        } catch (error) {
          reportIssue(error.message);
          return false;
        }
      }
      return Object.freeze({ backgroundSample, compatibleTexture, load, rebuild, watchStatus });
    }
