// Pixel Art Lighter v3.6.1 — createFileAccess
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 3238-3402（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createFileAccess() {
      const versions = { albedo: 0, normal: 0, mask: 0 },
        handles = { albedo: null, normal: null, mask: null },
        stamps = { albedo: null, normal: null, mask: null },
        watchErrors = { albedo: null, normal: null, mask: null },
        exportsInProgress = new Set();
      let lastBrowseHandle = null;
      // A stable picker ID remembers the directory in supporting browsers.
      // IndexedDB also retains the latest file handle across page reloads.
      let pickerDB = null;
      try {
        const request = indexedDB.open("pixel-art-lighter-files", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("locations");
        request.onsuccess = () => {
          pickerDB = request.result;
          const read = pickerDB.transaction("locations").objectStore("locations").get("latest");
          read.onsuccess = () => { if (!lastBrowseHandle) lastBrowseHandle = read.result || null; };
        };
        request.onerror = () => {};
      } catch {}
      function rememberPickerHandle(handle) {
        lastBrowseHandle = handle;
        try { pickerDB?.transaction("locations", "readwrite").objectStore("locations").put(handle, "latest"); } catch {}
      }
      let polling = false;
      const canWatch = typeof window.showOpenFilePicker === "function" && window.isSecureContext;

      function readImage(uri) {
        return new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            try {
              const c = document.createElement("canvas");
              c.width = img.naturalWidth;
              c.height = img.naturalHeight;
              const x = c.getContext("2d");
              x.drawImage(img, 0, 0);
              resolve({
                w: c.width,
                h: c.height,
                data: x.getImageData(0, 0, c.width, c.height).data,
              });
            } catch (e) {
              reject(e);
            }
          };
          img.onerror = () => reject(Error("Cannot decode this image. Try a PNG file."));
          img.src = uri;
        });
      }
      async function writePNG(handle, blob, verify = false) {
        const writable = await handle.createWritable();
        try {
          await writable.write(blob);
          await writable.close();
        } catch (error) {
          try { await writable.abort(); } catch {}
          throw error;
        }
        if (!verify) return;
        const saved = await handle.getFile();
        const expected = new Uint8Array(await blob.arrayBuffer());
        const actual = new Uint8Array(await saved.arrayBuffer());
        if (expected.length !== actual.length || expected.some((value, i) => value !== actual[i]))
          throw Error("Saved PNG did not update correctly. Try saving again or choose another location.");
      }
      async function pollFiles(callbacks) {
        if (callbacks.isPaused() || exportsInProgress.size || polling || !canWatch)
          return;
        polling = true;
        try {
          for (const kind of ["albedo", "normal", "mask"]) {
            const handle = handles[kind];
            if (!handle) continue;
            try {
              if (
                handle.queryPermission &&
                (await handle.queryPermission({ mode: "read" })) !== "granted"
              ) {
                watchErrors[kind] = "reopen the file to allow reading";
                continue;
              }
              const file = await handle.getFile();
              if (handles[kind] !== handle || exportsInProgress.has(kind)) continue;
              const stamp = file.lastModified + ":" + file.size;
              if (stamp !== stamps[kind]) {
                const ok = await callbacks.onChanged(kind, file, false);
                if (handles[kind] !== handle || exportsInProgress.has(kind)) continue;
                if (ok) {
                  stamps[kind] = stamp;
                  watchErrors[kind] = null;
                } else watchErrors[kind] = "save still in progress; retrying";
              } else watchErrors[kind] = null;
            } catch (e) {
              watchErrors[kind] = "cannot read file; retrying, or Browse again";
            }
          }
        } finally {
          polling = false;
          callbacks.onStatus();
        }
      }
      async function pickPNG() {
        const picked = await window.showOpenFilePicker({
          id: "pixel-art-lighter-files",
          ...(lastBrowseHandle ? { startIn: lastBrowseHandle } : {}),
          multiple: false,
          excludeAcceptAllOption: true,
          types: [{ description: "PNG textures", accept: { "image/png": [".png"] } }],
        });
        rememberPickerHandle(picked[0]);
        return picked[0];
      }
      async function pickSavePNG(filename) {
        if (typeof window.showSaveFilePicker !== "function") return null;
        return window.showSaveFilePicker({
          id: "pixel-art-lighter-files",
          ...(lastBrowseHandle ? { startIn: lastBrowseHandle } : {}),
          suggestedName: filename,
          types: [{ description: "PNG image", accept: { "image/png": [".png"] } }],
        });
      }
      async function withPNG(file, onURL) {
        if (!/\.png$/i.test(file.name)) throw Error("Choose a PNG texture file.");
        const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
        if (signature.length !== 8 || ![137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => signature[i] === value))
          throw Error("This file is not a valid PNG.");
        const uri = URL.createObjectURL(file);
        try { return await onURL(uri); }
        finally { URL.revokeObjectURL(uri); }
      }
      function startWatching(callbacks) {
        if (!canWatch) return;
        const poll = () => pollFiles(callbacks);
        setInterval(poll, 1000);
        window.addEventListener("focus", poll);
        document.addEventListener("visibilitychange", poll);
      }
      async function exportPNG(image, filename, { verify = false, onHandle = () => {} } = {}) {
        // Snapshot before opening the asynchronous picker.
        const width = image.w ?? image.width, height = image.h ?? image.height;
        const pixels = new Uint8ClampedArray(image.data);
        const handle = await pickSavePNG(filename);
        const output = document.createElement("canvas");
        output.width = width;
        output.height = height;
        output.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
        const blob = await new Promise((resolve) => output.toBlob(resolve, "image/png"));
        if (!blob) throw Error("Could not create PNG.");
        if (handle) {
          rememberPickerHandle(handle);
          onHandle(handle);
          await writePNG(handle, blob, verify);
        } else {
          const uri = URL.createObjectURL(blob), link = document.createElement("a");
          link.href = uri;
          link.download = filename;
          link.click();
          setTimeout(() => URL.revokeObjectURL(uri), 1000);
        }
        return handle;
      }
      return Object.freeze({ versions, handles, stamps, errors: watchErrors, saving: exportsInProgress,
        canWatch, readImage, pickPNG, exportPNG, withPNG, startWatching });
    }
