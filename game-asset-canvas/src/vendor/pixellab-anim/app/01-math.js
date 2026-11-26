/* ===== app/01-math.js · 向量/四元数工具与骨骼对齐算法 · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- 工具 ----------
  function toMap(flat) { // 54 长扁平数组 → {label: Vector3}
    var out = {};
    for (var i = 0; i < LABELS.length; i++)
      out[LABELS[i]] = new THREE.Vector3(flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]);
    return out;
  }
  function mid(a, b) { return a.clone().add(b).multiplyScalar(0.5); }
  function headCenter(m) {
    var v = new THREE.Vector3();
    for (var i = 0; i < HEAD_LABELS.length; i++) v.add(m[HEAD_LABELS[i]]);
    return v.multiplyScalar(1 / HEAD_LABELS.length);
  }
  function worldPos(o) { var v = new THREE.Vector3(); o.getWorldPosition(v); return v; }
  function worldQuat(o) { var q = new THREE.Quaternion(); o.getWorldQuaternion(q); return q; }

  // T(t, e): 在世界空间给骨骼 t 追加增量旋转 e（照搬源码）
  function applyWorldDeltaQuat(obj, delta) {
    var n = delta.clone().multiply(worldQuat(obj));
    var pq = worldQuat(obj.parent);
    obj.quaternion.copy(pq.invert().multiply(n));
    obj.updateMatrixWorld(true);
  }
  // g(t, e, n): 把骨骼 t 指向子骨 e 的方向对齐到目标方向 n（照搬源码）
  function alignBone(bone, child, targetDir) {
    var o = worldPos(child).sub(worldPos(bone)).normalize();
    applyWorldDeltaQuat(bone, new THREE.Quaternion().setFromUnitVectors(o, targetDir.clone().normalize()));
  }
  // L(a, b): 由主向量 a 与参考向量 b 构造正交基（照搬源码）
  function basisFrom(nVec, refVec) {
    var n = nVec.clone().normalize();
    var o = new THREE.Vector3().crossVectors(n, refVec).normalize();
    var r = new THREE.Vector3().crossVectors(o, n);
    return new THREE.Matrix4().makeBasis(n, r, o);
  }

