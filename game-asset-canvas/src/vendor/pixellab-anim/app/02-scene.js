/* ===== app/02-scene.js · 渲染器/场景/相机/灯光初始化 · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- 场景 ----------
  var canvas = document.getElementById("scene");
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  var scene = new THREE.Scene();
  var camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  var hemiLight = new THREE.HemisphereLight(0xe8e4ff, 0x1a2233, 0.48); // 30% 默认
  scene.add(hemiLight);
  var dirLight = new THREE.DirectionalLight(0xffffff, 0.66); // 30% 默认
  dirLight.position.set(1.5, 3, 2.5);
  scene.add(dirLight);

