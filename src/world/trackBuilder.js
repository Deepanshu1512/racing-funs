// Builds the 3D road deck, concrete embankment skirts, raised kerbs, shoulders, guardrails, gantry, and boost pads.
import * as THREE from 'three';
import {
  createAsphaltPBR,
  createConcretePBR,
  createBrickPBR,
  createPaintedMetalPBR,
  createCheckeredTexture,
  createBoostPadTexture,
} from './textures.js';

function buildRibbonGeometry(points, offsetLeft, offsetRight, yOffset = 0, uvScaleV = 0.08, closeLoop = true) {
  const n = points.length;
  const count = closeLoop ? n + 1 : n;
  const positions = new Float32Array(count * 2 * 3);
  const normals = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices = [];

  for (let i = 0; i < count; i++) {
    const p = points[i % n];
    const vCoord = (i === n ? points[n - 1].s + 6 : p.s) * uvScaleV;

    const lx = p.x + p.rx * offsetLeft + p.ux * yOffset;
    const ly = p.y + p.ry * offsetLeft + p.uy * yOffset;
    const lz = p.z + p.rz * offsetLeft + p.uz * yOffset;

    const rx = p.x + p.rx * offsetRight + p.ux * yOffset;
    const ry = p.y + p.ry * offsetRight + p.uy * yOffset;
    const rz = p.z + p.rz * offsetRight + p.uz * yOffset;

    const vi = i * 6;
    positions[vi] = lx;
    positions[vi + 1] = ly;
    positions[vi + 2] = lz;
    positions[vi + 3] = rx;
    positions[vi + 4] = ry;
    positions[vi + 5] = rz;

    normals[vi] = p.ux;
    normals[vi + 1] = p.uy;
    normals[vi + 2] = p.uz;
    normals[vi + 3] = p.ux;
    normals[vi + 4] = p.uy;
    normals[vi + 5] = p.uz;

    const ui = i * 4;
    uvs[ui] = 0;
    uvs[ui + 1] = vCoord;
    uvs[ui + 2] = 1;
    uvs[ui + 3] = vCoord;

    if (i < count - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildSkirtGeometry(points, offset, dropDepth = 18) {
  const n = points.length;
  const count = n + 1;
  const positions = new Float32Array(count * 2 * 3);
  const indices = [];

  for (let i = 0; i < count; i++) {
    const p = points[i % n];
    const tx = p.x + p.rx * offset;
    const ty = p.y + p.ry * offset;
    const tz = p.z + p.rz * offset;

    const vi = i * 6;
    positions[vi] = tx;
    positions[vi + 1] = ty;
    positions[vi + 2] = tz;
    positions[vi + 3] = tx;
    positions[vi + 4] = ty - dropDepth;
    positions[vi + 5] = tz;

    if (i < count - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildTrackGroup(track) {
  const group = new THREE.Group();
  const pts = track.points;
  const t = track.theme;

  // 1. Main asphalt road deck (LEVEL 2: seamless height-derived PBR, albedo 0.055–0.10, metalness 0)
  const asphaltPBR = createAsphaltPBR(
    track.night,
    track.night ? '#00e5ff' : '#f4f4f5'
  );
  const roadGeo = buildRibbonGeometry(pts, -track.halfRoad, track.halfRoad, 0, 0.045);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltPBR.map,
    normalMap: asphaltPBR.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: asphaltPBR.roughnessMap,
    aoMap: asphaltPBR.aoMap,
    aoMapIntensity: 0.75,
    roughness: 1.0,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // 2. Runoff shoulders (real 40cm concrete paving slabs PBR, metalness 0)
  const concretePBR = createConcretePBR(1, 1);
  const shoulderMat = new THREE.MeshStandardMaterial({
    color: t.shoulder,
    map: concretePBR.map,
    normalMap: concretePBR.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: concretePBR.roughnessMap,
    aoMap: concretePBR.aoMap,
    aoMapIntensity: 0.8,
    roughness: 1.0,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const leftSh = new THREE.Mesh(buildRibbonGeometry(pts, -track.wallRadius, -track.halfRoad - 0.5, -0.08, 0.14), shoulderMat);
  const rightSh = new THREE.Mesh(buildRibbonGeometry(pts, track.halfRoad + 0.5, track.wallRadius, -0.08, 0.14), shoulderMat);
  leftSh.receiveShadow = true;
  rightSh.receiveShadow = true;
  group.add(leftSh, rightSh);

  // 3. Solid brick retaining walls under elevated road decks (21cm real bricks, metalness 0)
  const brickPBR = createBrickPBR(6, 4);
  const skirtMat = new THREE.MeshStandardMaterial({
    map: brickPBR.map,
    normalMap: brickPBR.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: brickPBR.roughnessMap,
    aoMap: brickPBR.aoMap,
    aoMapIntensity: 0.85,
    roughness: 1.0,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(buildSkirtGeometry(pts, -track.wallRadius - 0.2, 24), skirtMat));
  group.add(new THREE.Mesh(buildSkirtGeometry(pts, track.wallRadius + 0.2, 24), skirtMat));

  // 4. Instanced 3D alternating raised kerbs tucked tightly along both road edges
  const kerbGeo = new THREE.BoxGeometry(1.15, 0.14, 3.6);
  const kerbMatA = new THREE.MeshStandardMaterial({
    color: t.kerbA,
    roughness: 0.55,
    emissive: track.night ? t.kerbA : '#000000',
    emissiveIntensity: track.night ? 0.5 : 0,
  });
  const kerbMatB = new THREE.MeshStandardMaterial({
    color: t.kerbB,
    roughness: 0.55,
    emissive: track.night ? t.kerbB : '#000000',
    emissiveIntensity: track.night ? 0.42 : 0,
  });

  const kerbCount = pts.length;
  const kA = new THREE.InstancedMesh(kerbGeo, kerbMatA, kerbCount);
  const kB = new THREE.InstancedMesh(kerbGeo, kerbMatB, kerbCount);
  kA.receiveShadow = true;
  kB.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const upVec = new THREE.Vector3();
  const fwdVec = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();
  const rightVec = new THREE.Vector3();
  let iA = 0;
  let iB = 0;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    rightVec.set(p.rx, p.ry, p.rz);
    upVec.set(p.ux, p.uy, p.uz);
    fwdVec.set(p.tx, p.ty, p.tz);
    mat4.makeBasis(rightVec, upVec, fwdVec);

    for (const side of [-1, 1]) {
      dummy.position.set(
        p.x + p.rx * side * (track.halfRoad + 0.56) + p.ux * 0.04,
        p.y + p.ry * side * (track.halfRoad + 0.56) + p.uy * 0.04,
        p.z + p.rz * side * (track.halfRoad + 0.56) + p.uz * 0.04
      );
      dummy.quaternion.setFromRotationMatrix(mat4);
      dummy.updateMatrix();
      if (Math.floor(i / 2) % 2 === 0) {
        if (iA < kerbCount) kA.setMatrixAt(iA++, dummy.matrix);
      } else {
        if (iB < kerbCount) kB.setMatrixAt(iB++, dummy.matrix);
      }
    }
  }
  kA.count = iA;
  kB.count = iB;
  kA.instanceMatrix.needsUpdate = true;
  kB.instanceMatrix.needsUpdate = true;
  group.add(kA, kB);

  // 5. Outer 3D painted metal guardrails with panel seams, edge scratches & lower rust (metalness 0 painted coat)
  const railPBR = createPaintedMetalPBR(2, 1);
  const railMat = new THREE.MeshStandardMaterial({
    color: t.barrier,
    map: railPBR.map,
    normalMap: railPBR.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: railPBR.roughnessMap,
    aoMap: railPBR.aoMap,
    aoMapIntensity: 0.85,
    roughness: 1.0,
    metalness: 0.0,
    emissive: track.night ? t.barrier : '#000000',
    emissiveIntensity: track.night ? 0.14 : 0,
  });
  const leftWall = new THREE.Mesh(buildRibbonGeometry(pts, -track.wallRadius - 0.5, -track.wallRadius, 0.9, 0.05), railMat);
  const rightWall = new THREE.Mesh(buildRibbonGeometry(pts, track.wallRadius, track.wallRadius + 0.5, 0.9, 0.05), railMat);
  group.add(leftWall, rightWall);
  // Vertical rail skirts
  const wallFaceL = new THREE.Mesh(buildSkirtGeometry(pts, -track.wallRadius, 1.05), railMat);
  wallFaceL.position.y = 0.95;
  const wallFaceR = new THREE.Mesh(buildSkirtGeometry(pts, track.wallRadius, 1.05), railMat);
  wallFaceR.position.y = 0.95;
  wallFaceL.castShadow = true;
  wallFaceR.castShadow = true;
  group.add(wallFaceL, wallFaceR);

  // 6. Corner apex chevron warning boards on sharp turns
  const chevronGeo = new THREE.BoxGeometry(0.3, 1.5, 2.2);
  const chevronMat = new THREE.MeshStandardMaterial({
    color: track.night ? '#00e5ff' : '#facc15',
    emissive: track.night ? '#00e5ff' : '#ca8a04',
    emissiveIntensity: track.night ? 0.85 : 0.3,
    roughness: 0.4,
  });
  const sharpPts = pts.filter((p, i) => i % 4 === 0 && p.curvature > 0.3);
  if (sharpPts.length > 0) {
    const chevMesh = new THREE.InstancedMesh(chevronGeo, chevronMat, sharpPts.length);
    sharpPts.forEach((p, idx) => {
      const side = -p.turnSign;
      dummy.position.set(
        p.x + p.rx * side * (track.wallRadius + 0.8) + p.ux * 1.4,
        p.y + p.ry * side * (track.wallRadius + 0.8) + p.uy * 1.4,
        p.z + p.rz * side * (track.wallRadius + 0.8) + p.uz * 1.4
      );
      rightVec.set(p.rx, p.ry, p.rz);
      upVec.set(p.ux, p.uy, p.uz);
      fwdVec.set(p.tx, p.ty, p.tz);
      mat4.makeBasis(rightVec, upVec, fwdVec);
      dummy.quaternion.setFromRotationMatrix(mat4);
      dummy.updateMatrix();
      chevMesh.setMatrixAt(idx, dummy.matrix);
    });
    chevMesh.instanceMatrix.needsUpdate = true;
    group.add(chevMesh);
  }

  // 7. Start / Finish Checkered Line & Overhead 3D Gantry Arch
  const st = pts[0];
  const lineGeo = new THREE.PlaneGeometry(track.roadWidth - 0.5, 3.8);
  const lineMat = new THREE.MeshStandardMaterial({
    map: createCheckeredTexture(),
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const finishLine = new THREE.Mesh(lineGeo, lineMat);
  finishLine.position.set(st.x + st.ux * 0.08, st.y + st.uy * 0.08, st.z + st.uz * 0.08);
  rightVec.set(st.rx, st.ry, st.rz);
  upVec.set(st.ux, st.uy, st.uz);
  fwdVec.set(st.tx, st.ty, st.tz);
  mat4.makeBasis(rightVec, upVec, fwdVec);
  finishLine.quaternion.setFromRotationMatrix(mat4);
  finishLine.rotateX(-Math.PI * 0.5);
  finishLine.receiveShadow = true;
  group.add(finishLine);

  const gantry = new THREE.Group();
  gantry.position.set(st.x, st.y, st.z);
  gantry.quaternion.setFromRotationMatrix(mat4);

  const pillarMat = new THREE.MeshStandardMaterial({
    color: '#2c3440',
    map: railPBR.map,
    normalMap: railPBR.normalMap,
    roughnessMap: railPBR.roughnessMap,
    roughness: 1.0,
    metalness: 1.0,
  });
  const beamMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    map: railPBR.map,
    normalMap: railPBR.normalMap,
    roughnessMap: railPBR.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  });
  const halfSpan = track.wallRadius + 0.8;

  const pillarGeo = new THREE.BoxGeometry(1.4, 9.2, 1.4);
  const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
  leftPillar.position.set(-halfSpan, 4.6, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
  rightPillar.position.set(halfSpan, 4.6, 0);
  rightPillar.castShadow = true;

  const beam = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 2, 1.9, 1.8), beamMat);
  beam.position.set(0, 8.8, 0);
  beam.castShadow = true;

  const bannerStrip = new THREE.Mesh(
    new THREE.BoxGeometry(halfSpan * 1.9, 0.55, 1.95),
    new THREE.MeshStandardMaterial({ color: t.kerbA, emissive: t.kerbA, emissiveIntensity: 0.35, roughness: 0.4 })
  );
  bannerStrip.position.set(0, 8.2, 0);

  gantry.add(leftPillar, rightPillar, beam, bannerStrip);

  // 5 starting light pods on the gantry
  const lightGeo = new THREE.SphereGeometry(0.32, 10, 10);
  for (let i = -2; i <= 2; i++) {
    const bulb = new THREE.Mesh(
      lightGeo,
      new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 1.4 })
    );
    bulb.position.set(i * 2.2, 7.65, -0.95);
    gantry.add(bulb);
  }
  group.add(gantry);

  // 8. Glowing 3D Boost Pads
  const padTex = createBoostPadTexture();
  const padGeo = new THREE.PlaneGeometry(4.4, 8.4);
  const padMat = new THREE.MeshStandardMaterial({
    map: padTex,
    transparent: true,
    emissive: '#00e5ff',
    emissiveMap: padTex,
    emissiveIntensity: 0.9,
    roughness: 0.3,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });

  const boostMeshes = [];
  for (const pad of track.boostPads) {
    const p = pad.point;
    const mesh = new THREE.Mesh(padGeo, padMat);
    mesh.position.set(pad.x + p.ux * 0.11, pad.y + p.uy * 0.11, pad.z + p.uz * 0.11);
    rightVec.set(p.rx, p.ry, p.rz);
    upVec.set(p.ux, p.uy, p.uz);
    fwdVec.set(p.tx, p.ty, p.tz);
    mat4.makeBasis(rightVec, upVec, fwdVec);
    mesh.quaternion.setFromRotationMatrix(mat4);
    mesh.rotateX(-Math.PI * 0.5);
    group.add(mesh);
    boostMeshes.push(mesh);
  }

  return { group, boostMeshes, padTex };
}
