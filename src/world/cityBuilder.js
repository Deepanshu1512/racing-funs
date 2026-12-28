// LEVEL 1 Procedural Instanced Big City Avenue
// Decomposes city architecture into 9 separate InstancedMesh part layers:
// wallPanels, windowFrames, ledges, balconies, drainpipes, streetLamps, signs, wires, farSilhouettes.
// Enforces 3 depth layers (detailed near, simpler mid, plain silhouettes far) and 3-color night lighting
// palette: warm amber, red, cyan (with ~50% of windows dark!).
import * as THREE from 'three';
import { createConcretePBR, createPaintedMetalPBR } from './textures.js';

function seeded(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Soft additive volumetric cone material for streetlights (Level 7)
function createLampConeMaterial(hexColor, opacity = 0.14) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(hexColor) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // Soft edge fade + stronger near lamp head, fading toward ground
        float fresnel = pow(abs(dot(vNormal, vViewDir)), 1.6);
        float vertical = smoothstep(0.0, 0.85, vUv.y);
        float mist = 0.82 + 0.18 * sin(vUv.y * 10.0 - uTime * 1.4);
        float alpha = fresnel * vertical * uOpacity * mist;
        gl_FragColor = vec4(uColor * (1.2 + vertical * 0.8), alpha);
      }
    `,
  });
}

export function buildCityAvenue(track, quality = 'high') {
  const group = new THREE.Group();
  const rand = seeded(20261228 + track.id.length * 73);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  // Strictly limited 3-color night light palette: warm amber, red, cyan
  const PALETTE = {
    amber: new THREE.Color('#ffaa4c'),
    red: new THREE.Color('#ff3540'),
    cyan: new THREE.Color('#1ad9ff'),
  };

  // Shared PBR materials
  const concPBR = createConcretePBR(2, 2);
  const metalPBR = createPaintedMetalPBR(1, 1);

  const wallMat = new THREE.MeshStandardMaterial({
    color: '#6b7280',
    map: concPBR.map,
    normalMap: concPBR.normalMap,
    roughnessMap: concPBR.roughnessMap,
    aoMap: concPBR.aoMap,
    roughness: 1.0,
    metalness: 0.0,
  });

  const ledgeMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.82,
    metalness: 0.0,
  });

  const pipeMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    map: metalPBR.map,
    normalMap: metalPBR.normalMap,
    roughnessMap: metalPBR.roughnessMap,
    roughness: 1.0,
    metalness: 1.0,
  });

  // Emissive HDR materials (Bloom threshold > 1.15 catches ONLY bright emissives!)
  const winMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const signMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffcf88' });
  bulbMat.color.multiplyScalar(8.5); // HDR ~8.5-10 luminance for tight + wide bloom!

  // Arrays of transforms for each modular part
  const walls = [];
  const windows = [];
  const ledges = [];
  const balconies = [];
  const pipes = [];
  const lampPoles = [];
  const lampBulbs = [];
  const signs = [];
  const wires = [];
  const farTowers = [];
  const lampPositions = [];

  const isNight = track.night;

  // --- A. STREETLAMPS IN A DISCIPLINED LINE + OVERHEAD WIRES ---
  const lampStep = quality === 'low' ? 14 : 9;
  const lastLamp = { '-1': null, '1': null };

  for (let i = 0; i < track.points.length; i += lampStep) {
    const p = track.points[i];
    const side = (i / lampStep) % 2 === 0 ? 1 : -1;
    const lx = p.x + p.rx * side * (track.wallRadius + 1.3);
    const ly = p.y + p.ry * side * (track.wallRadius + 1.3);
    const lz = p.z + p.rz * side * (track.wallRadius + 1.3);
    const headX = lx - p.rx * side * 2.1;
    const headY = ly + 7.4;
    const headZ = lz - p.rz * side * 2.1;

    // Lamp pole + arm
    lampPoles.push({ x: lx, y: ly + 3.7, z: lz, sx: 0.28, sy: 7.4, sz: 0.28, rot: p.yaw });
    lampPoles.push({ x: (lx + headX) * 0.5, y: headY, z: (lz + headZ) * 0.5, sx: 2.3, sy: 0.2, sz: 0.2, rot: Math.atan2(p.rz, p.rx) });

    lampBulbs.push({ x: headX, y: headY - 0.16, z: headZ, sx: 0.55, sy: 0.18, sz: 1.05, rot: p.yaw, isCyan: (i / lampStep) % 5 === 0 });
    lampPositions.push({ x: headX, y: headY - 0.3, z: headZ, color: (i / lampStep) % 5 === 0 ? '#1ad9ff' : '#ffaa4c' });

    // Overhead wire connecting consecutive poles on the same side
    const prev = lastLamp[String(side)];
    if (prev && Math.hypot(headX - prev.x, headZ - prev.z) < 62) {
      wires.push({
        ax: prev.x, ay: prev.y, az: prev.z,
        bx: lx, by: ly + 7.2, bz: lz,
      });
    }
    lastLamp[String(side)] = { x: lx, y: ly + 7.2, z: lz };
  }

  // --- B. NEAR & MID DETAILED MODULAR BUILDINGS (Layer 1 & 2) ---
  const bldgCount = quality === 'low' ? 28 : quality === 'medium' ? 50 : 68;
  for (let b = 0; b < bldgCount; b++) {
    const idx = Math.floor((b / bldgCount) * track.points.length);
    const p = track.points[idx];
    const side = b % 2 === 0 ? 1 : -1;
    const distOut = track.wallRadius + 13 + rand() * 18;
    const bx = p.x + p.rx * side * distOut;
    const bz = p.z + p.rz * side * distOut;

    // Ensure nothing ever blocks ANY segment of the road!
    const check = track.findNearest(bx, bz);
    if (check.dist < track.wallRadius + 8.5) continue;

    const baseY = check.surfaceY - 2.0;
    const w = 9 + rand() * 7;
    const d = 9 + rand() * 7;
    const floors = 3 + Math.floor(rand() * 6);
    const floorH = 3.4;
    const totalH = floors * floorH;
    const rot = Math.atan2(p.rz, p.rx) + (side > 0 ? Math.PI : 0);

    // Slight per-building concrete tint shift (hides repetition!)
    const shade = 0.72 + rand() * 0.34;
    const bColor = new THREE.Color(shade * 0.78, shade * 0.82, shade * 0.9);
    walls.push({ x: bx, y: baseY + totalH * 0.5, z: bz, sx: d, sy: totalH, sz: w, rot, color: bColor });

    // Drainpipe running vertically down front corner
    const fx = Math.cos(rot);
    const fz = Math.sin(rot);
    const rx = -fz;
    const rz = fx;
    pipes.push({
      x: bx + fx * (d * 0.5 + 0.14) + rx * (w * 0.44),
      y: baseY + totalH * 0.5,
      z: bz + fz * (d * 0.5 + 0.14) + rz * (w * 0.44),
      sx: 0.22,
      sy: totalH,
      sz: 0.22,
      rot,
    });

    // Hanging glowing avenue sign above ground floor storefront
    const signPick = rand();
    const sCol = signPick < 0.55 ? PALETTE.amber : signPick < 0.8 ? PALETTE.cyan : PALETTE.red;
    signs.push({
      x: bx + fx * (d * 0.5 + 0.65) + rx * ((rand() - 0.5) * w * 0.4),
      y: baseY + 3.2,
      z: bz + fz * (d * 0.5 + 0.65) + rz * ((rand() - 0.5) * w * 0.4),
      sx: 0.24,
      sy: 0.95 + rand() * 0.65,
      sz: 2.6 + rand() * 2.2,
      rot,
      color: sCol.clone().multiplyScalar(isNight ? 4.2 : 1.0),
    });

    // Ledges, balconies & recessed windows per floor (~50% windows dark!)
    const winCols = Math.max(2, Math.floor(w / 2.9));
    for (let fl = 0; fl < floors; fl++) {
      const fy = baseY + (fl + 0.55) * floorH;
      // Floor ledge
      ledges.push({
        x: bx,
        y: baseY + (fl + 1) * floorH,
        z: bz,
        sx: d + 0.45,
        sy: 0.34,
        sz: w + 0.45,
        rot,
      });

      // Occasional projecting balcony on mid floors
      if (fl > 0 && fl < floors - 1 && rand() > 0.62) {
        balconies.push({
          x: bx + fx * (d * 0.5 + 0.62),
          y: baseY + fl * floorH + 0.42,
          z: bz + fz * (d * 0.5 + 0.62),
          sx: 1.2,
          sy: 0.82,
          sz: w * 0.56,
          rot,
        });
      }

      for (let c = 0; c < winCols; c++) {
        const lat = ((c + 0.5) / winCols - 0.5) * (w - 1.5);
        const lit = rand() > 0.5; // Half the windows stay DARK!
        let wCol;
        if (!lit) {
          wCol = new THREE.Color(0.03, 0.04, 0.06);
        } else {
          const base = rand() > 0.26 ? PALETTE.amber : PALETTE.cyan;
          wCol = base.clone().multiplyScalar(isNight ? (1.8 + rand() * 0.7) : 0.9);
        }
        windows.push({
          x: bx + fx * (d * 0.5 + 0.08) + rx * lat,
          y: fy,
          z: bz + fz * (d * 0.5 + 0.08) + rz * lat,
          sx: 0.14,
          sy: 1.65,
          sz: 1.45,
          rot,
          color: wCol,
        });
      }
    }
  }

  // --- C. LAYER 3: FAR PLAIN SKYLINE SILHOUETTES (depth + haze) ---
  const farCount = quality === 'low' ? 36 : 72;
  for (let i = 0; i < farCount; i++) {
    const ang = (i / farCount) * Math.PI * 2 + (rand() - 0.5) * 0.08;
    const rad = 215 + rand() * 85;
    const fx = Math.cos(ang) * rad;
    const fz = Math.sin(ang) * rad;
    const fh = 38 + rand() * 82;
    farTowers.push({ x: fx, y: fh * 0.42 - 6, z: fz, sx: 14 + rand() * 20, sy: fh, sz: 14 + rand() * 20, rot: rand() * Math.PI });
  }

  // Helper to build an InstancedMesh cleanly
  function makeInstanced(name, geo, mat, list, castShadow = false, receiveShadow = false) {
    if (list.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    list.forEach((it, idx) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, -it.rot, 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      if (it.color) mesh.setColorAt(idx, it.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
    return mesh;
  }

  makeInstanced('city_wallPanels', new THREE.BoxGeometry(1, 1, 1), wallMat, walls, quality !== 'low', true);
  makeInstanced('city_windowFrames', new THREE.BoxGeometry(1, 1, 1), winMat, windows, false, false);
  makeInstanced('city_ledges', new THREE.BoxGeometry(1, 1, 1), ledgeMat, ledges, false, true);
  makeInstanced('city_balconies', new THREE.BoxGeometry(1, 1, 1), ledgeMat, balconies, false, true);
  makeInstanced('city_drainpipes', new THREE.CylinderGeometry(0.5, 0.5, 1, 6), pipeMat, pipes, false, false);
  makeInstanced('city_streetLamps', new THREE.BoxGeometry(1, 1, 1), pipeMat, lampPoles, false, false);
  makeInstanced('city_signs', new THREE.BoxGeometry(1, 1, 1), signMat, signs, false, false);

  // Lamp bulbs (HDR emissive!)
  if (lampBulbs.length > 0) {
    const bulbMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff' }), lampBulbs.length);
    lampBulbs.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, -b.rot, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      bulbMesh.setMatrixAt(i, dummy.matrix);
      col.copy(b.isCyan ? PALETTE.cyan : PALETTE.amber).multiplyScalar(isNight ? 9.5 : 2.2);
      bulbMesh.setColorAt(i, col);
    });
    bulbMesh.instanceMatrix.needsUpdate = true;
    if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;
    group.add(bulbMesh);
  }

  // Overhead wires as thin oriented InstancedMesh segments
  if (wires.length > 0) {
    const wireGeo = new THREE.CylinderGeometry(0.04, 0.04, 1, 4);
    wireGeo.rotateX(Math.PI * 0.5);
    const wireMesh = new THREE.InstancedMesh(wireGeo, new THREE.MeshBasicMaterial({ color: '#111827' }), wires.length);
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    wires.forEach((w, i) => {
      vA.set(w.ax, w.ay, w.az);
      vB.set(w.bx, w.by, w.bz);
      mid.addVectors(vA, vB).multiplyScalar(0.5);
      const len = vA.distanceTo(vB);
      dir.subVectors(vB, vA).normalize();
      dummy.position.copy(mid);
      dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      dummy.scale.set(1, 1, len);
      dummy.updateMatrix();
      wireMesh.setMatrixAt(i, dummy.matrix);
    });
    wireMesh.instanceMatrix.needsUpdate = true;
    group.add(wireMesh);
  }

  // Layer 3 far silhouettes (plain matte, blends into fog/haze)
  makeInstanced(
    'city_farSilhouettes',
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#0f1629', roughness: 0.96, metalness: 0.0 }),
    farTowers,
    false,
    false
  );

  // LEVEL 7: Volumetric soft light cones under streetlights on night circuits
  const coneMats = [];
  if (isNight) {
    const coneGeo = new THREE.ConeGeometry(4.8, 7.6, 12, 1, true);
    const amberConeMat = createLampConeMaterial('#ffaa4c', 0.13);
    const cyanConeMat = createLampConeMaterial('#1ad9ff', 0.12);
    coneMats.push(amberConeMat, cyanConeMat);
    const amberCones = lampPositions.filter((l) => l.color === '#ffaa4c');
    const cyanCones = lampPositions.filter((l) => l.color === '#1ad9ff');

    if (amberCones.length > 0) {
      const m = new THREE.InstancedMesh(coneGeo, amberConeMat, amberCones.length);
      amberCones.forEach((l, i) => {
        dummy.position.set(l.x, l.y - 3.6, l.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
      group.add(m);
    }
    if (cyanCones.length > 0) {
      const m = new THREE.InstancedMesh(coneGeo, cyanConeMat, cyanCones.length);
      cyanCones.forEach((l, i) => {
        dummy.position.set(l.x, l.y - 3.6, l.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
      group.add(m);
    }
  }

  // LEVEL 6: Pooled dynamic real PointLights (nearest 12 lights smoothly faded by distance)
  const lightPool = [];
  const POOL_SIZE = isNight ? (quality === 'low' ? 4 : 10) : 0;
  for (let i = 0; i < POOL_SIZE; i++) {
    const pl = new THREE.PointLight('#ffaa4c', 0, 26, 2);
    group.add(pl);
    lightPool.push(pl);
  }

  const update = (time, focusCar) => {
    for (const cm of coneMats) cm.uniforms.uTime.value = time;

    // Assign nearest streetlights to the dynamic PointLight pool with smooth distance fade
    if (POOL_SIZE > 0 && focusCar) {
      const sorted = lampPositions
        .map((lp) => {
          const dx = lp.x - focusCar.x;
          const dz = lp.z - focusCar.z;
          return { lp, d2: dx * dx + dz * dz };
        })
        .sort((a, b) => a.d2 - b.d2);

      for (let i = 0; i < POOL_SIZE; i++) {
        const pl = lightPool[i];
        const entry = sorted[i];
        if (!entry) {
          pl.intensity = 0;
          continue;
        }
        const d = Math.sqrt(entry.d2);
        const fade = Math.max(0, 1 - Math.max(0, d - 35) / 45);
        pl.position.set(entry.lp.x, entry.lp.y - 0.5, entry.lp.z);
        pl.color.set(entry.lp.color);
        pl.intensity = fade * 38;
      }
    }
  };

  const totalInstances =
    walls.length +
    windows.length +
    ledges.length +
    balconies.length +
    pipes.length +
    lampPoles.length +
    lampBulbs.length +
    signs.length +
    wires.length +
    farTowers.length;

  return {
    group,
    update,
    stats: {
      totalInstances,
      walls: walls.length,
      windows: windows.length,
      ledges: ledges.length,
      balconies: balconies.length,
      pipes: pipes.length,
      lamps: lampBulbs.length,
      signs: signs.length,
      wires: wires.length,
      farTowers: farTowers.length,
      partDrawCalls: 10,
    },
  };
}
