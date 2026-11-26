// Pixel Art Lighter v3.6.1 — createUIControls
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 3404-3523（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createUIControls() {
      const $ = (id) => document.getElementById(id);

      function syncRange(input) {
        if (input.type !== "range" || input.id === "picker-hue") return;
        const min = input.min === "" ? 0 : Number(input.min);
        const max = input.max === "" ? 100 : Number(input.max);
        const ratio = max > min ? Math.min(1, Math.max(0, (Number(input.value) - min) / (max - min))) : 0;
        input.style.setProperty("--slider-fill", `calc(${ratio * 100}% + ${5.5 - 11 * ratio}px)`);
      }
      function setRangeValue(id, value) {
        const input = typeof id === "string" ? $(id) : id;
        input.value = String(value);
        syncRange(input);
      }
      document.addEventListener("input", (event) => {
        if (event.target instanceof HTMLInputElement) syncRange(event.target);
      });
      document.querySelectorAll('input[type="range"]').forEach(syncRange);
      function reportIssue(message) {
        console.warn("Pixel Art Lighter: " + message);
      }
      function shortcutModalOpen() {
        return !$("art-color-picker").hidden || $("tool-info-dialog").open || $("tool-changelog-dialog").open || $("texture-mismatch").open;
      }
      function shortcutContextBlocked(target) {
        return shortcutTextEntry(target) || shortcutModalOpen();
      }
      const shortcutHandlers = [];
      function onShortcut(handler) {
        if (!shortcutHandlers.length) {
          document.addEventListener("keydown", (event) => {
            for (const shortcut of shortcutHandlers) shortcut(event);
          });
        }
        shortcutHandlers.push(handler);
      }
      function shortcutTextEntry(target) {
        return !!target.closest('textarea,[contenteditable]:not([contenteditable="false"]),input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="color"]):not([type="file"])');
      }

      function setTextureInfo(kind, name, size = null) {
        const node = $(kind + "-info");
        node.dataset.name = name;
        if (!size) {
          delete node.dataset.width;
          delete node.dataset.height;
          node.textContent = name;
          return;
        }
        node.dataset.width = String(size.w);
        node.dataset.height = String(size.h);
        const filename = document.createElement("span");
        filename.className = "texture-filename";
        filename.textContent = name;
        filename.dataset.tooltip = name;
        const resolution = document.createElement("span");
        resolution.className = "texture-resolution";
        resolution.textContent = size.w + " × " + size.h;
        node.replaceChildren(filename, resolution);
      }
      function textureInfoSnapshot(kind) {
        const node = $(kind + "-info");
        return {
          name: node.dataset.name ?? node.textContent,
          size: node.dataset.width ? { w: Number(node.dataset.width), h: Number(node.dataset.height) } : null,
        };
      }
      function readLighting(readNumber) {
        return {
          lightColor: $("light-color").value,
          backgroundColor: $("bg-color").value,
          hide: $("hide-bg").checked,
          height: readNumber("height"),
          falloff: readNumber("falloff"),
          power: readNumber("power"),
          ambient: readNumber("ambient") / 100,
          maskMix: readNumber("mask-strength") / 100,
        };
      }
      function renderShortcutText(node, text) {
        node.replaceChildren();
        let last = 0;
        const parenthetical = node.id === "tooltip",
          pattern = parenthetical
            ? /\(?\b(?:(?:(?:Ctrl|Control|Shift|Alt|Command|Cmd|Meta)(?:\+|-))+(?:Click|Drag|wheel|[A-Z])|Numpad [1-9]|appState.width|B|M|S|F|C|Enter)\b\)?/gi
            : /\b(?:(?:(?:Ctrl|Control|Shift|Alt|Command|Cmd|Meta)(?:\+|-))+(?:Click|Drag|wheel|[A-Z])|Hold Space|middle mouse drag|Click|Drag|Numpad [1-9]|appState.width|B|M|S|F|C|Enter)\b/gi;
        for (const match of text.matchAll(pattern)) {
          node.appendChild(document.createTextNode(text.slice(last, match.index)));
          const shortcut = document.createElement("span");
          shortcut.className = "tooltip-shortcut";
          shortcut.textContent = parenthetical
            ? "(" + match[0].replace(/[()]/g, "").replace(/Numpad /gi, "") + ")"
            : match[0];
          node.appendChild(shortcut);
          last = match.index + match[0].length;
        }
        node.appendChild(document.createTextNode(text.slice(last)));
      }
      function styleShortcutMentions(root) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT),
          nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const node of nodes)
          if (
            /\b(?:(?:(?:Ctrl|Control|Shift|Alt|Command|Cmd|Meta)(?:\+|-))+(?:Click|Drag|wheel|[A-Z])|Hold Space|Click)\b/i.test(
              node.textContent,
            ) &&
            !node.parentElement.closest(".tooltip-shortcut")
          ) {
            const span = document.createElement("span");
            renderShortcutText(span, node.textContent);
            node.replaceWith(span);
          }
      }

      return Object.freeze({ element: $, syncRange, setRangeValue, reportIssue, shortcutModalOpen,
        shortcutContextBlocked, shortcutTextEntry, onShortcut, setTextureInfo, textureInfoSnapshot, readLighting,
        renderShortcutText, styleShortcutMentions });
    }
