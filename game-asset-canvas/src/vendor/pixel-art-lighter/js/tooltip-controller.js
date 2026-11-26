// Pixel Art Lighter v3.6.1 — createTooltipController
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 3735-3894（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createTooltipController({ uiControls, getEditSession }) {
      const { element: $, renderShortcutText, styleShortcutMentions } = uiControls;
      const descriptions = {
        "Show Texture": "Shows the edited texture. \nUncheck to use the main View setting.",
        "Apply Direction":
          "Applies the direction angle to the current selection. \nAdjust Angle Strenght if needed.",
        "Face Angle":
          "Visualizes the selected facing direction. \nClick a facet to apply it to the current selection. \nNormal Strength affects the visualization.",
        "Angle Strength":
          "Adjusts how much the normal angle is applied. \nLower values make the normal more front-facing.",
        "Brightness Adjustment":
          "Relative - Adjusts brightness relative to its original value.\nFixed - Set the entire selection to a fixed value.",
        Contiguous:
          "Selects all pixels of the same value, even if they are not connected.\nPress (C) to toggle.",
        "Wand Source": "Choose the map used by the Wand tool.",
        "Selection Color": "Set the hint color.",
        Zoom: "Change preview scale. Pinch or Ctrl-wheel to zoom. 100% shows native pixels.",
        Fit: "Fit the whole image inside the canvas.",
        Export: "Save this texture as a PNG file.",
        Preset: "Use presets as a starting point for the selected subject type.",
        "Shape Strength": "Strength of the estimated shape.",
        "Normal Strength": "Adjust the intensity of the entire Normal Map.",
        "Edge Width": "Smoothing width. \nLow values preserve thin, sharp edges.",
        "Shading Strength": "Amount of albedo shading used in the Light Mask map.",
        "Merge Outlines": "Attempt to include pixel art outlines into nearby facets.",
        "Facet Splitting": "Allow large color clusters to use several surface directions.",
        "Lightest Value": "Cap generated highlights at this grayscale value (0–255).",
        "Darkest Value": "Minimum light reception before cavity darkening.",
        "Cavity Darkening": "Reduce light reception in enclosed dark clusters.",

        Albedo: "Base color texture.",
        Normal: "Surface direction texture.",
        "Light Mask": "Controls how much light each pixel receives.",
        View: "Select the displayed texture or lighting result.\nFinal (Numpad 1)\nAlbedo (Numpad 2)\nNormal (Numpad 3)\nLight Mask (Numpad 4)",
        "Light Color": "Color of the point light.",
        Height: "Height of the light above the surface. Alt+Drag",
        Falloff: "Distance over which light fades. Ctrl+Drag",
        Brightness: "Strength of the point light. Shift+Drag",
        Ambient: "Uses albedo color to set ambient light intensity.",
        "Hide BG": "Hide pixels matching the background color.",
        "BG Color": "Color used to identify the background.",
        "Detect BG": "Sample the most common color along the image border.",
        "Light Cursor":
          "Simple - Shows a basic point light. (Numpad 7)\nAdvanced - Shows additional light settings. (Numpad 8)\nOff - Hides the cursor. (Numpad 9)",
        "Follow Mouse": "Makes the Light Cursor follow your mouse.\nPress (F) to toggle.",
      };
      const tooltip = document.createElement("div");
      tooltip.id = "tooltip";
      tooltip.hidden = true;
      tooltip.setAttribute("role", "tooltip");
      document.body.appendChild(tooltip);
      const mapButtonTips = {
        "generate-normal": "Create a Normal Map texture from the Albedo.",
        "modify-normal": "Manually edit the Normal Map texture.",
        "generate-mask": "Create a Light Mask texture from the Albedo.",
        "modify-mask": "Manually edit the Light Mask texture.",
      };
      for (const button of document.querySelectorAll(".generation-buttons button"))
        button.title = mapButtonTips[button.id] || descriptions[button.textContent.trim()] || "";
      styleShortcutMentions($("hint-help"));
      styleShortcutMentions($("tool-info-content"));
      const tipTargets = [
        ...document.querySelectorAll(
          ".texture-heading label,.view-field,.color-field,.cursor-field,.toggle,.slider-heading>span,#detect-bg,#generator label,#modifier label,#modifier .direction-label,#zoom-fit,[title],[data-shortcut-tooltip]",
        ),
      ];
      for (const target of tipTargets) {
        const name = target.matches(".slider-heading>span")
            ? target.firstChild.textContent.trim().replace(/\s+/g, " ")
            : [...target.childNodes]
                .filter((n) => n.nodeType === 3)
                .map((n) => n.textContent)
                .join("")
                .trim()
                .replace(/\s+/g, " "),
          title = target.getAttribute("title"),
          description =
            title ||
            (target.closest("#modifier") && name === "Brightness"
              ? "Adjusts the brightness value of the current selection."
              : descriptions[name]);
        target.removeAttribute("title");
        if (!description) continue;
        let anchor = target;
        if (target.tagName === "LABEL" && !target.closest(".texture-heading")) {
          const text = [...target.childNodes].find(
            (n) => n.nodeType === 3 && n.textContent.trim(),
          );
          if (text) {
            anchor = document.createElement("span");
            anchor.textContent = text.textContent;
            target.replaceChild(anchor, text);
          }
        }
        anchor.dataset.tooltip = description;
        anchor.classList.add("tip-target");
        if (!anchor.matches("button,input,select,a,[tabindex]")) anchor.tabIndex = 0;
        anchor.setAttribute("aria-description", description);
        if (target.contains($("modifier-show-texture"))) anchor.dataset.textureTooltip = "modify";
        if (target.contains($("generator-show-texture")))
          anchor.dataset.textureTooltip = "generate";
      }
      let tooltipTimer = null,
        tooltipAnchor = null;
      function hideTooltip() {
        clearTimeout(tooltipTimer);
        tooltipTimer = null;
        tooltip.hidden = true;
        tooltipAnchor = null;
      }
      function queueTooltip(anchor) {
        if (!anchor || anchor === tooltipAnchor) return;
        hideTooltip();
        tooltipAnchor = anchor;
        tooltipTimer = setTimeout(() => {
          if (tooltipAnchor !== anchor || !anchor.isConnected) return;
          const r = anchor.getBoundingClientRect();
          if (!r.width || !r.height) {
            hideTooltip();
            return;
          }
          const session = getEditSession();
          const description =
            anchor.dataset.textureTooltip && session
              ? "Shows the " +
                (session.mode === "modify" ? "edited " : "generated ") +
                (session.kind === "normal" ? "Normal" : "Light Mask") +
                " texture.\nHold or Press (S) to toggle."
              : anchor.dataset.tooltip;
          renderShortcutText(tooltip, description);
          tooltip.hidden = false;
          const t = tooltip.getBoundingClientRect();
          tooltip.style.left =
            Math.max(
              6,
              Math.min(window.innerWidth - t.width - 6, r.left + r.width / 2 - t.width / 2),
            ) + "px";
          tooltip.style.top =
            (r.top - t.height - 8 >= 6
              ? r.top - t.height - 8
              : Math.min(window.innerHeight - t.height - 6, r.bottom + 8)) + "px";
        }, 450);
      }
      const tooltipTarget = (e) =>
        e.target instanceof Element ? e.target.closest("[data-tooltip]") : null;
      document.addEventListener("pointerover", (e) => queueTooltip(tooltipTarget(e)));
      document.addEventListener("pointerout", (e) => {
        if (!tooltipAnchor) return;
        const next =
          e.relatedTarget instanceof Element ? e.relatedTarget.closest("[data-tooltip]") : null;
        if (next !== tooltipAnchor) hideTooltip();
      });
      document.addEventListener("focusin", (e) => queueTooltip(tooltipTarget(e)));
      document.addEventListener("focusout", hideTooltip);
      document.addEventListener("pointerdown", hideTooltip, true);
      document.addEventListener("keydown", hideTooltip);
      window.addEventListener("scroll", hideTooltip, true);
      window.addEventListener("resize", hideTooltip);
      window.addEventListener("blur", hideTooltip);
    }
