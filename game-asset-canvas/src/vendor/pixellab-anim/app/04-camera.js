/* ===== app/04-camera.js · 相机自动取景（照搬 CameraRig） · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- 相机自动取景（照搬 CameraRig）----------
  function frameCamera(anim, aspect) {
    var tilt = THREE.MathUtils.degToRad(anim.t + state.cameraHeight);
    camera.position.set(0, 10 * Math.sin(tilt), 10 * Math.cos(tilt));
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    var pts = [];
    anim.f.forEach(function (fr) {
      for (var i = 0; i < fr.length; i += 3) pts.push(new THREE.Vector3(fr[i], fr[i + 1], fr[i + 2]));
    });
    var center = new THREE.Vector3();
    pts.forEach(function (p) { center.add(p); });
    center.multiplyScalar(1 / pts.length);
    var maxD = 0;
    pts.forEach(function (p) { maxD = Math.max(maxD, p.distanceTo(center)); });
    var u = 1.22 * maxD;
    var w = canvas.clientWidth, h = Math.max(canvas.clientHeight, 1);
    var cx = center.x;
    var cy = center.y * Math.cos(tilt) - center.z * Math.sin(tilt);
    var p = aspect || w / h;
    camera.left = cx - u * Math.max(p, 1);
    camera.right = cx + u * Math.max(p, 1);
    camera.top = cy + u * Math.max(1 / p, 1);
    camera.bottom = cy - u * Math.max(1 / p, 1);
    camera.near = 0.01; camera.far = 50; camera.zoom = 1;
    camera.updateProjectionMatrix();
  }

