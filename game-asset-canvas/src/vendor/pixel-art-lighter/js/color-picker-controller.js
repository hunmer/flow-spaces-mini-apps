// Pixel Art Lighter v3.6.1 — createColorPickerController
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 3525-3733（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createColorPickerController({ uiControls, processor }) {
      const { element: $ } = uiControls;
      const { rgb, hex } = processor;
      function rgbToHsv(channels) {
        const [r, g, b] = channels.map((v) => v / 255),
          max = Math.max(r, g, b),
          min = Math.min(r, g, b),
          d = max - min;
        let hue = 0;
        if (d) {
          if (max === r) hue = ((g - b) / d) % 6;
          else if (max === g) hue = (b - r) / d + 2;
          else hue = (r - g) / d + 4;
        }
        return [(hue * 60 + 360) % 360, max ? d / max : 0, max];
      }
      function hsvToRgb(h, s, v) {
        const c = v * s,
          x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
          m = v - c;
        const a =
          h < 60
            ? [c, x, 0]
            : h < 120
              ? [x, c, 0]
              : h < 180
                ? [0, c, x]
                : h < 240
                  ? [0, x, c]
                  : h < 300
                    ? [x, 0, c]
                    : [c, 0, x];
        return a.map((n) => Math.round((n + m) * 255));
      }
      let pickerTarget = null,
        pickerHsv = [0, 0, 1],
        pickerDragging = false;
      const colorPopup = $("art-color-picker");
      function pickerHsl() {
        const [h, s, v] = pickerHsv,
          l = v * (1 - s / 2);
        return [h, l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l), l];
      }
      function pickerRenderFields() {
        const mode = $("picker-mode").value,
          container = $("picker-fields");
        container.replaceChildren();
        const channels = hsvToRgb(...pickerHsv),
          hsl = pickerHsl();
        const names =
          mode === "rgb" ? ["R", "G", "B"] : mode === "hsl" ? ["H", "S", "L"] : ["HEX"];
        const values =
          mode === "rgb"
            ? channels
            : mode === "hsl"
              ? [Math.round(hsl[0]), Math.round(hsl[1] * 100), Math.round(hsl[2] * 100)]
              : [hex(channels)];
        for (let i = 0; i < names.length; i++) {
          const label = document.createElement("label"),
            input = document.createElement("input"),
            caption = document.createElement("span");
          input.type = mode === "hex" ? "text" : "number";
          input.value = values[i];
          input.setAttribute("aria-label", names[i]);
          if (mode !== "hex") {
            input.min = 0;
            input.max = mode === "rgb" ? 255 : i === 0 ? 359 : 100;
            input.step = 1;
          } else {
            input.maxLength = 7;
            input.spellcheck = false;
          }
          input.addEventListener("input", () => pickerReadFields(mode));
          input.addEventListener("change", () => pickerPaint(true));
          caption.textContent = names[i];
          label.append(input, caption);
          container.appendChild(label);
        }
      }
      function pickerPaint(fields = true) {
        const channels = hsvToRgb(...pickerHsv),
          value = hex(channels);
        $("picker-sv").style.backgroundColor = "hsl(" + pickerHsv[0] + " 100% 50%)";
        $("picker-dot").style.left = pickerHsv[1] * 100 + "%";
        $("picker-dot").style.top = (1 - pickerHsv[2]) * 100 + "%";
        $("picker-hue").value = Math.round(pickerHsv[0]);
        $("picker-preview").style.background = value;
        $("picker-sv").setAttribute(
          "aria-valuetext",
          "Saturation " +
            Math.round(pickerHsv[1] * 100) +
            "%, brightness " +
            Math.round(pickerHsv[2] * 100) +
            "%",
        );
        if (fields) pickerRenderFields();
        if (pickerTarget && pickerTarget.value !== value) {
          pickerTarget.value = value;
          pickerTarget.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
      function pickerReadFields(mode) {
        const inputs = [...$("picker-fields").querySelectorAll("input")];
        if (mode === "hex") {
          const value = inputs[0].value;
          if (!/^#?[0-9a-f]{6}$/i.test(value)) return;
          pickerHsv = rgbToHsv(rgb("#" + value.replace("#", "")));
        } else {
          const values = inputs.map((input) => Number(input.value));
          if (inputs.some((input) => input.value === "" || !input.checkValidity())) return;
          if (mode === "rgb") pickerHsv = rgbToHsv(values);
          else {
            const [h, sPercent, lPercent] = values,
              s = sPercent / 100,
              l = lPercent / 100,
              v = l + s * Math.min(l, 1 - l);
            pickerHsv = [h, v ? 2 * (1 - l / v) : 0, v];
          }
        }
        pickerPaint(false);
      }
      function openArtPicker(target) {
        pickerTarget = target;
        pickerHsv = rgbToHsv(rgb(target.value));
        colorPopup.hidden = false;
        $("picker-status").textContent = "";
        pickerPaint();
        const r = target.getBoundingClientRect(),
          p = colorPopup.getBoundingClientRect();
        colorPopup.style.left =
          Math.max(8, Math.min(window.innerWidth - p.width - 8, r.left)) + "px";
        colorPopup.style.top =
          Math.max(8, Math.min(window.innerHeight - p.height - 8, r.bottom + 5)) + "px";
        $("picker-sv").focus({ preventScroll: true });
      }
      function closeArtPicker() {
        colorPopup.hidden = true;
        pickerDragging = false;
        pickerTarget = null;
      }
      document.querySelectorAll("input[type=color]").forEach((input) => {
        input.addEventListener("click", (e) => {
          e.preventDefault();
          openArtPicker(input);
        });
      });
      function pickerSetPoint(e) {
        const r = $("picker-sv").getBoundingClientRect();
        pickerHsv[1] = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        pickerHsv[2] = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        pickerPaint();
      }
      $("picker-sv").addEventListener("pointerdown", (e) => {
        e.preventDefault();
        pickerDragging = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        pickerSetPoint(e);
      });
      $("picker-sv").addEventListener("pointermove", (e) => {
        if (pickerDragging) pickerSetPoint(e);
      });
      for (const name of ["pointerup", "pointercancel"])
        $("picker-sv").addEventListener(name, () => (pickerDragging = false));
      $("picker-sv").addEventListener("keydown", (e) => {
        const amount = e.shiftKey ? 0.1 : 0.01;
        if (e.key === "ArrowLeft") pickerHsv[1] -= amount;
        else if (e.key === "ArrowRight") pickerHsv[1] += amount;
        else if (e.key === "ArrowUp") pickerHsv[2] += amount;
        else if (e.key === "ArrowDown") pickerHsv[2] -= amount;
        else return;
        e.preventDefault();
        pickerHsv[1] = Math.max(0, Math.min(1, pickerHsv[1]));
        pickerHsv[2] = Math.max(0, Math.min(1, pickerHsv[2]));
        pickerPaint();
      });
      $("picker-hue").addEventListener("input", (e) => {
        pickerHsv[0] = Number(e.target.value);
        pickerPaint();
      });
      $("picker-mode").addEventListener("change", pickerRenderFields);
      $("picker-eyedropper").disabled = typeof window.EyeDropper !== "function";
      $("picker-eyedropper").addEventListener("click", async () => {
        try {
          const result = await new window.EyeDropper().open();
          pickerHsv = rgbToHsv(rgb(result.sRGBHex));
          pickerPaint();
        } catch (error) {
          if (error.name !== "AbortError")
            $("picker-status").textContent = "Screen sampling is unavailable.";
        }
      });
      document.addEventListener("pointerdown", (e) => {
        if (!colorPopup.hidden && !colorPopup.contains(e.target) && e.target !== pickerTarget)
          closeArtPicker();
      });
      document.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Escape" && !colorPopup.hidden) {
            e.preventDefault();
            e.stopImmediatePropagation();
            closeArtPicker();
          }
        },
        true,
      );
      window.addEventListener("resize", closeArtPicker);
      window.addEventListener("scroll", closeArtPicker, true);
    }
