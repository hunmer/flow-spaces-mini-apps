// Pixel Art Lighter v3.6.1 — createApplicationState
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 2682-2692（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createApplicationState() {
      return {
        textures: { albedo: null, normal: null, mask: null },
        width: 250,
        height: 200,
        light: { x: 125, y: 100 },
        render: { normals: null, albedoLinear: null },
        lighting: { overrides: {}, settings: null },
        edit: { session: null, hints: null, undo: [], redo: [] },
      };
    }
