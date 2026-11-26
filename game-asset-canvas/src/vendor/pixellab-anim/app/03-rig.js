/* ===== app/03-rig.js · FBX 骨架构建、克隆重绑、分区着色与姿态应用 · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- FBX 骨架（照搬 MannequinBody）----------
  var rig = null; // {group, bones, restPose, legLength}

  function cloneSkinned(source) { // 照搬源码的克隆重绑
    var cloneToSource = new Map(), sourceToClone = new Map();
    var clone = source.clone();
    (function walk(src, dst) {
      cloneToSource.set(dst, src); sourceToClone.set(src, dst);
      for (var i = 0; i < src.children.length; i++) walk(src.children[i], dst.children[i]);
    })(source, clone);
    clone.traverse(function (node) {
      if (!node.isSkinnedMesh) return;
      var srcMesh = cloneToSource.get(node);
      var srcBones = srcMesh.skeleton.bones;
      node.skeleton = srcMesh.skeleton.clone();
      node.bindMatrix.copy(srcMesh.bindMatrix);
      node.skeleton.bones = srcBones.map(function (b) { return sourceToClone.get(b); });
      node.bind(node.skeleton, node.bindMatrix);
    });
    return clone;
  }

  function bodyPartColor(boneName) {
    // 低饱和哑光色调，接近黏土模型分区标注，避免高亮荧光感。
    if (/^(head|neck)/.test(boneName)) return 0xc4a35a;
    if (/^(shoulder|arm_|forearm_|hand)/.test(boneName)) return /l$/.test(boneName) ? 0xb9837f : 0x7f93b9;
    if (/^(thigh_|leg_|foot|toes_)/.test(boneName)) return /l$/.test(boneName) ? 0x7fa892 : 0x9c86b3;
    return 0xbfa17e;
  }

  function addBodyPartColors(mesh) {
    // 按最大蒙皮权重所属骨骼分区，仅新增颜色，不改顶点位置、权重或骨架。
    var geometry = mesh.geometry.clone();
    var indices = geometry.getAttribute("skinIndex"), weights = geometry.getAttribute("skinWeight");
    var colors = new Float32Array(geometry.getAttribute("position").count * 3);
    var color = new THREE.Color();
    for (var i = 0; i < indices.count; i++) {
      var slot = 0;
      for (var j = 1; j < 4; j++) {
        if (weights.array[i * 4 + j] > weights.array[i * 4 + slot]) slot = j;
      }
      var bone = mesh.skeleton.bones[indices.array[i * 4 + slot]];
      color.setHex(bodyPartColor(bone ? bone.name : ""));
      color.toArray(colors, i * 3);
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    mesh.geometry = geometry;
  }

  function setBodyPartColors(enabled) {
    if (!rig) return;
    rig.group.traverse(function (node) {
      if (node.isSkinnedMesh) node.material = enabled ? rig.partMaterial : rig.material;
    });
    renderFrame();
  }

  function buildRig() {
    var bin = atob(FBX_B64);
    var buf = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    var fbx = new THREE.FBXLoader().parse(buf.buffer, "");
    var model = cloneSkinned(fbx);
    var mat = new THREE.MeshStandardMaterial({ color: MAT_COLOR, roughness: 0.5, metalness: 0.05, skinning: true });
    var partMaterial = mat.clone();
    partMaterial.color.setHex(0xffffff);
    partMaterial.vertexColors = true;
    // 哑光黏土质感：低反光、无金属感，让分区色更柔和。
    partMaterial.roughness = 0.85;
    partMaterial.metalness = 0;
    var bones = {};
    model.traverse(function (n) {
      if (n.isBone) {
        n.scale.setScalar(1);
        if (n.userData.originalPosition) n.position.copy(n.userData.originalPosition);
        bones[n.name] = n;
      }
      if (n.isSkinnedMesh) {
        addBodyPartColors(n);
        n.material = mat;
      }
    });
    var group = new THREE.Group();
    group.add(model);
    group.updateMatrixWorld(true);
    var restPose = {};
    Object.keys(bones).forEach(function (k) {
      restPose[k] = { quaternion: bones[k].quaternion.clone(), position: bones[k].position.clone() };
    });
    var legLength = worldPos(bones.thigh_stretchl).distanceTo(worldPos(bones.leg_stretchl))
      + worldPos(bones.leg_stretchl).distanceTo(worldPos(bones.footl));
    return { group: group, bones: bones, restPose: restPose, legLength: legLength, material: mat, partMaterial: partMaterial };
  }

  // 姿态应用（照搬源码，rest/当前帧区分一致）
  var _wp = new THREE.Vector3();
  function applyPose(rig, joints, rest) {
    var bones = rig.bones;
    Object.keys(bones).forEach(function (k) {
      bones[k].quaternion.copy(rig.restPose[k].quaternion);
      bones[k].position.copy(rig.restPose[k].position);
    });
    rig.group.position.set(0, 0, 0);
    var legLen = function (side) {
      return joints[side + " HIP"].distanceTo(joints[side + " KNEE"]) + joints[side + " KNEE"].distanceTo(joints[side + " LEG"]);
    };
    rig.group.scale.setScalar(((legLen("LEFT") + legLen("RIGHT")) / 2) / rig.legLength);
    rig.group.updateMatrixWorld(true);

    var hipC = mid(joints["LEFT HIP"], joints["RIGHT HIP"]);
    var A = basisFrom(joints["LEFT HIP"].clone().sub(joints["RIGHT HIP"]), joints.NECK.clone().sub(hipC));
    var I = basisFrom(worldPos(bones.thigh_stretchl).clone().sub(worldPos(bones.thigh_stretchr)),
      worldPos(bones.neckx).clone().sub(worldPos(bones.rootx)));
    var s = new THREE.Quaternion().setFromRotationMatrix(A.multiply(I.transpose()));
    applyWorldDeltaQuat(bones.rootx, s);

    ["l", "r"].forEach(function (side) {
      var S = side === "l" ? "LEFT" : "RIGHT";
      alignBone(bones["thigh_stretch" + side], bones["leg_stretch" + side], joints[S + " KNEE"].clone().sub(joints[S + " HIP"]));
      alignBone(bones["leg_stretch" + side], bones["foot" + side], joints[S + " LEG"].clone().sub(joints[S + " KNEE"]));
      alignBone(bones["shoulder" + side], bones["arm_stretch" + side], joints[S + " SHOULDER"].clone().sub(joints.NECK));
      alignBone(bones["arm_stretch" + side], bones["forearm_stretch" + side], joints[S + " ELBOW"].clone().sub(joints[S + " SHOULDER"]));
      alignBone(bones["forearm_stretch" + side], bones["hand" + side], joints[S + " ARM"].clone().sub(joints[S + " ELBOW"]));
    });

    var l = headCenter(rest).sub(rest.NECK).applyQuaternion(s).normalize();
    var u = headCenter(joints).sub(joints.NECK).normalize();
    applyWorldDeltaQuat(bones.neckx, new THREE.Quaternion().setFromUnitVectors(l, u));

    rig.group.position.add(hipC.clone().sub(worldPos(bones.rootx)));
    rig.group.updateMatrixWorld(true);
  }

