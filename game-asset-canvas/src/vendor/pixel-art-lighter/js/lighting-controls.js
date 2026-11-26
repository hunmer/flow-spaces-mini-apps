// Pixel Art Lighter v3.6.1 — createLightingControls
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 6774-6948（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createLightingControls({
      appState,
      uiControls,
      backgroundSample,
      cancelTextureToggleHold,
      popupTextureCheckbox,
      requestDraw,
    }) {
      const { element: $, setRangeValue, shortcutContextBlocked, onShortcut } = uiControls;
      const sliderNumber = (id) => appState.lighting.overrides[id] ?? Number($(id).value);
      const sliderSpecs = [
        ["height", "height-value"],
        ["falloff", "falloff-value"],
        ["power", "power-value"],
        ["ambient", "ambient-value"],
        ["mask-strength", "mask-value"],
      ];

      function setSliderValue(id, value) {
        const n = Number(value);
        if (!Number.isFinite(n) || String(value).trim() === "") return false;
        if (n < 0 || (id === "mask-strength" && n > 100)) return false;
        appState.lighting.overrides[id] = n;
        setRangeValue(id, String(n));
        requestDraw();
        return true;
      }
      function editSlider(id, label) {
        const output = $(label);
        if (output.querySelector("input")) return;
        const input = document.createElement("input");
        input.type = "number";
        input.className = "number-editor";
        input.step = id === "power" ? "0.1" : "1";
        input.min = "0";
        if (id === "mask-strength") input.max = "100";
        input.value = String(sliderNumber(id));
        input.setAttribute("aria-label", "Set " + id);
        output.textContent = "";
        output.appendChild(input);
        let closed = false;
        function finish(commit) {
          if (closed) return;
          if (commit && !setSliderValue(id, input.value)) {
            input.setCustomValidity(
              id === "mask-strength"
                ? "Enter a value from 0 to 100."
                : "Enter a valid nonnegative number.",
            );
            input.reportValidity();
            input.focus();
            return;
          }
          closed = true;
          input.remove();
          requestDraw();
        }
        input.addEventListener("click", (e) => e.stopPropagation());
        input.addEventListener("dblclick", (e) => e.stopPropagation());
        input.addEventListener("input", () => input.setCustomValidity(""));
        input.addEventListener("keydown", (e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const step = (id === "power" ? 0.1 : 1) * (e.shiftKey ? 10 : 1),
              min = Number(input.min),
              max = id === "mask-strength" ? 100 : Infinity;
            input.value = String(
              Math.max(
                min,
                Math.min(
                  max,
                  Number((Number(input.value) + (e.key === "ArrowUp" ? step : -step)).toFixed(6)),
                ),
              ),
            );
            input.setCustomValidity("");
          }
          if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            finish(false);
          }
        });
        input.addEventListener("blur", () => finish(true));
        input.focus();
        input.select();
      }
      for (const [id, label] of sliderSpecs) {
        $(id).addEventListener("input", () => {
          delete appState.lighting.overrides[id];
        });
        $(id).addEventListener("dblclick", (e) => {
          e.preventDefault();
          editSlider(id, label);
        });
        $(label).addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          editSlider(id, label);
        });
      }
      document.querySelectorAll(".reset").forEach((button) => {
        button.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const id = button.dataset.slider;
          delete appState.lighting.overrides[id];
          setRangeValue(id, $(id).defaultValue);
          if (id === "falloff") appState.lighting.overrides[id] = Number($(id).defaultValue);
          requestDraw();
        });
      });
      for (const id of [
        "view",
        "light-color",
        "height",
        "falloff",
        "power",
        "ambient",
        "mask-strength",
        "hide-bg",
        "bg-color",
        "show-marker",
      ])
        $(id).addEventListener("input", requestDraw);
      onShortcut((e) => {
        if (
          e.defaultPrevented ||
          e.repeat ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          e.shiftKey ||
          shortcutContextBlocked(e.target)
        )
          return;
        const shortcut = {
          Digit1: ["view", "lit"],
          Digit2: ["view", "albedo"],
          Digit3: ["view", "normal"],
          Digit4: ["view", "mask"],
          Digit7: ["show-marker", "simple"],
          Digit8: ["show-marker", "advanced"],
          Digit9: ["show-marker", "off"],
          Numpad1: ["view", "lit"],
          Numpad2: ["view", "albedo"],
          Numpad3: ["view", "normal"],
          Numpad4: ["view", "mask"],
          Numpad7: ["show-marker", "simple"],
          Numpad8: ["show-marker", "advanced"],
          Numpad9: ["show-marker", "off"],
        }[e.code];
        if (!shortcut || !/^\d$/.test(e.key)) return;
        const control = $(shortcut[0]);
        if (control.disabled) return;
        e.preventDefault();
        control.value = shortcut[1];
        if (appState.edit.session && shortcut[0] === "view") {
          cancelTextureToggleHold();
          popupTextureCheckbox().checked = false;
        }
        if (appState.edit.session && shortcut[0] === "show-marker" && appState.edit.session.mainLightSettings) {
          appState.edit.session.mainLightSettings.cursor = shortcut[1];
        }
        control.dispatchEvent(new Event("input", { bubbles: true }));
      });
      $("detect-bg").addEventListener("click", () => {
        backgroundSample();
        requestDraw();
      });
      return Object.freeze({ setSliderValue, sliderNumber });
    }
