// Sculpted 3D PBR terrain, dusk sky dome, ocean/lava plane, instanced trees/buildings, grandstands, animated crowd & flags.
import * as THREE from 'three';
import {
  createTerrainPBR,
  createConcretePBR,
  createBrickPBR,
  createPaintedMetalPBR,
  createBuildingTexture,
} from './textures.js';
import { buildCityAvenue } from './cityBuilder.js';

function seeded(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createDuskSkyDome(sunDir, topHex = '#10244d', midHex = '#3a578a', horizonHex = '#e68f5c', glowHex = '#ffb478') {
  const geo = new THREE.SphereGeometry(1250, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(topHex) },
      midColor: { value: new THREE.Color(midHex) },
      horizonColor: { value: new THREE.Color(horizonHex) },
      sunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      sunGlow: { value: new THREE.Color(glowHex) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = normalize(wp.xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      uniform vec3 sunGlow;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        // Cool deep twilight overhead blending smoothly to warm horizon band
        float towardSun = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z))), 0.0);
        vec3 coolH = mix(midColor, topColor, pow(h, 0.65));
        vec3 warmBand = mix(midColor * 0.85, horizonColor, pow(towardSun, 1.35) * 0.78 + 0.22);
        float bandWeight = exp(-h * 5.2);
        vec3 col = mix(coolH, warmBand, bandWeight);

        // Soft post-sunset solar glow low on the horizon
        float sunAmt = max(dot(d, sunDir), 0.0);
        col += sunGlow * pow(sunAmt, 14.0) * 0.42;
        col += sunGlow * pow(sunAmt, 160.0) * 1.15;

        // Slightly darker below horizon so cubemap ground bounce is realistic
        if (d.y < 0.0) {
          col = mix(col, vec3(0.04, 0.05, 0.07), clamp(-d.y * 5.0, 0.0, 1.0));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function buildGrandstand(accentColor) {
  const g = new THREE.Group();
  const concPBR = createConcretePBR(6, 2);
  const brickPBR = createBrickPBR(6, 2);
  const metalPBR = createPaintedMetalPBR(3, 1);

  const stepMat = new THREE.MeshStandardMaterial({
    map: concPBR.map,
    normalMap: concPBR.normalMap,
    roughnessMap: concPBR.roughnessMap,
    aoMap: concPBR.aoMap,
    roughness: 1.0,
    metalness: 0.0,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    map: brickPBR.map,
    normalMap: brickPBR.normalMap,
    roughnessMap: brickPBR.roughnessMap,
    aoMap: brickPBR.aoMap,
    roughness: 1.0,
    metalness: 0.0,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#9aa4b2',
    map: metalPBR.map,
    normalMap: metalPBR.normalMap,
    roughnessMap: metalPBR.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.32,
    metalness: 1.0,
  });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.42, metalness: 0.0 });

  // Brick back wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(35, 6.2, 0.9), wallMat);
  backWall.position.set(0, 3.1, 5.2);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  g.add(backWall);

  // Concrete tiered bleacher steps
  for (let r = 0; r < 4; r++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(34, 1.1 + r * 1.05, 2.6), stepMat);
    step.position.set(0, (1.1 + r * 1.05) * 0.5, r * 2.4 - 3.2);
    step.castShadow = true;
    step.receiveShadow = true;
    g.add(step);
  }
  // Painted metal roof overhang & bare steel posts
  const roof = new THREE.Mesh(new THREE.BoxGeometry(36, 0.7, 11.5), roofMat);
  roof.position.set(0, 7.6, 0.8);
  roof.castShadow = true;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(36.2, 0.55, 0.7), accentMat);
  trim.position.set(0, 7.55, -4.9);
  g.add(roof, trim);

  for (const px of [-16, 0, 16]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.65, 7.6, 0.65), postMat);
    post.position.set(px, 3.8, 5.2);
    g.add(post);
  }

  return g;
}

export function buildEnvironment(track, quality = 'high', season = null, tod = null) {
  const group = new THREE.Group();
  const t = track.theme;
  const rand = seeded(track.id.length * 913 + 77);

  // 1. Season & Time-of-Day Sky Dome
  const effectiveNight = tod ? tod.isNight : track.night;
  const duskSunDir = tod ? tod.sunDir : [t.sunPos[0], 24, t.sunPos[2]];
  const skyTop = tod ? tod.skyTop : (track.night ? '#060c1f' : '#132852');
  const skyMid = tod ? tod.skyMid : (track.night ? '#162447' : '#35507c');
  const skyHor = tod ? tod.skyHor : (track.def?.propType === 'volcano' ? '#8c3318' : track.night ? '#28365e' : '#d98154');
  const skyGlow = tod ? tod.skyGlow : (track.night ? '#6384c9' : '#ffad6b');
  const sky = createDuskSkyDome(duskSunDir, skyTop, skyMid, skyHor, skyGlow);
  group.add(sky);

  // 2. Sculpted 3D PBR Terrain Plane (expanded to 1280m for longer grand-prix circuits!)
  const terrainA = season && track.def.propType !== 'volcano' && track.def.propType !== 'neon'
    ? season.terrainTint
    : t.terrainA;
  const terrainPBR = createTerrainPBR(terrainA, t.terrainB, 52);
  const terrainSize = 1280;
  const segs = quality === 'low' ? 36 : 72;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI * 0.5);

  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const hit = track.findNearest(x, z);
    const rollingHills =
      Math.sin(x * 0.018) * Math.cos(z * 0.016) * 5.5 +
      Math.sin(x * 0.045 + z * 0.03) * 1.8;

    let y;
    if (hit.dist < track.wallRadius + 2.5) {
      // Directly under track deck
      y = hit.surfaceY - 2.6;
    } else if (hit.dist < track.wallRadius + 28) {
      const blend = (hit.dist - (track.wallRadius + 2.5)) / 25.5;
      const under = hit.surfaceY - 2.6;
      const outer = (track.def.propType === 'alpine' ? 8 : 1.5) + rollingHills;
      y = under * (1 - blend) + Math.min(hit.surfaceY + 12, outer) * blend;
    } else {
      y = Math.max(
        track.def.waterLevel !== null ? track.def.waterLevel - 2.2 : -6,
        (track.def.propType === 'alpine' ? 11 : track.def.propType === 'canyon' ? 7 : 0.8) + rollingHills * 1.4
      );
      // Tall outer rim mountains / cliffs for majestic horizon framing
      const edgeDist = Math.max(Math.abs(x), Math.abs(z));
      if (edgeDist > 380) {
        y += ((edgeDist - 380) / 180) * (track.def.propType === 'alpine' ? 56 : 32);
      }
    }
    posAttr.setY(i, y);
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainPBR.map,
    normalMap: terrainPBR.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: terrainPBR.roughnessMap,
    aoMap: terrainPBR.aoMap,
    roughness: 1.0,
    metalness: 0.0,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  // 3. Water / Ocean / Molten Lava plane (expanded to cover longer circuits)
  let waterMesh = null;
  if (track.def.waterLevel !== null && t.water) {
    const isLava = track.def.propType === 'volcano';
    const waterGeo = new THREE.PlaneGeometry(1420, 1420);
    waterGeo.rotateX(-Math.PI * 0.5);
    const waterMat = new THREE.MeshStandardMaterial({
      color: t.water,
      roughness: isLava ? 0.55 : 0.14,
      metalness: isLava ? 0.1 : 0.55,
      emissive: isLava ? '#f97316' : '#000000',
      emissiveIntensity: isLava ? 0.85 : 0,
      transparent: !isLava,
      opacity: isLava ? 1.0 : 0.88,
    });
    waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = track.def.waterLevel;
    group.add(waterMesh);
  }

  // 4. Dual Grandstands flanking the Start / Finish straight
  const st = track.points[0];
  const rightVec = new THREE.Vector3(st.rx, st.ry, st.rz);
  const upVec = new THREE.Vector3(0, 1, 0);
  const fwdVec = new THREE.Vector3(st.tx, 0, st.tz).normalize();
  const mat4 = new THREE.Matrix4().makeBasis(rightVec, upVec, fwdVec);

  for (const side of [-1, 1]) {
    const gs = buildGrandstand(t.kerbA);
    gs.position.set(
      st.x + st.rx * side * (track.wallRadius + 10.5),
      st.y - 0.8,
      st.z + st.rz * side * (track.wallRadius + 10.5)
    );
    gs.quaternion.setFromRotationMatrix(mat4);
    if (side > 0) gs.rotateY(Math.PI);
    group.add(gs);
  }

  // 5. Instanced Biome Scenery (Trees / Palms / Pines / Sakura / Buildings / Mesas / Rocks)
  const propCount = quality === 'low' ? 120 : quality === 'medium' ? 210 : 300;
  const placements = [];
  for (let i = 0; i < propCount * 2.5 && placements.length < propCount; i++) {
    const x = (rand() - 0.5) * 820;
    const z = (rand() - 0.5) * 700;
    const hit = track.findNearest(x, z);
    if (hit.dist < track.wallRadius + 12) continue;
    placements.push({
      x,
      z,
      y: hit.surfaceY - 1.2 + (rand() - 0.5) * 2.5,
      scale: 0.75 + rand() * 0.85,
      rot: rand() * Math.PI * 2,
    });
  }

  const dummy = new THREE.Object3D();
  const type = track.def.propType;

  let cityStats = null;
  let cityUpdate = null;

  if (type === 'coast' || type === 'alpine' || type === 'sakura') {
    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.52, 6.2, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: type === 'alpine' ? '#4b3621' : '#714d31', roughness: 0.92 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
    trunks.castShadow = quality !== 'low';

    const crownGeo = type === 'alpine'
      ? new THREE.ConeGeometry(3.2, 8.2, 7)
      : new THREE.DodecahedronGeometry(3.2, 0);
    const crownColor = season
      ? season.foliage
      : (type === 'alpine' ? '#14532d' : type === 'sakura' ? '#f472b6' : '#16a34a');
    const crownMat = new THREE.MeshStandardMaterial({ color: crownColor, roughness: 0.82 });
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, placements.length);
    crowns.castShadow = quality !== 'low';

    placements.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 3.0 * p.scale, p.z);
      dummy.rotation.set(0, p.rot, type === 'coast' ? 0.14 : 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x + (type === 'coast' ? Math.sin(p.rot) * 0.6 : 0), p.y + (type === 'alpine' ? 6.8 : 6.4) * p.scale, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.scale, p.scale * (type === 'coast' ? 0.55 : 1.0), p.scale);
      dummy.updateMatrix();
      crowns.setMatrixAt(idx, dummy.matrix);
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    group.add(trunks, crowns);
  } else if (type === 'neon') {
    // LEVEL 1: Full Modular Instanced Big City Avenue (9 part layers, 3 depth layers, volumetric cones, pooled lights!)
    const city = buildCityAvenue(track, quality);
    group.add(city.group);
    cityStats = city.stats;
    cityUpdate = city.update;
  } else {
    // Canyon mesas & volcano basalt boulders
    const rockGeo = new THREE.DodecahedronGeometry(4.2, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: type === 'volcano' ? '#292524' : '#9a3e20',
      roughness: 0.94,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, placements.length);
    rocks.castShadow = quality !== 'low';
    placements.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 2.2 * p.scale, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.scale * 1.4, p.scale * (type === 'canyon' ? 1.8 : 1.1), p.scale * 1.2);
      dummy.updateMatrix();
      rocks.setMatrixAt(idx, dummy.matrix);
    });
    rocks.instanceMatrix.needsUpdate = true;
    group.add(rocks);
  }

  // 6. Trackside Street Lamps on night volcano track (neon-harbor uses modular city avenue lamps)
  if (track.night && type !== 'neon') {
    const poleGeo = new THREE.CylinderGeometry(0.16, 0.22, 6.8, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.7, roughness: 0.4 });
    const bulbGeo = new THREE.SphereGeometry(0.45, 8, 8);
    const lampPts = track.points.filter((_, i) => i % 10 === 0);
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPts.length);
    const bulbsA = new THREE.InstancedMesh(
      bulbGeo,
      new THREE.MeshBasicMaterial({ color: type === 'volcano' ? '#f97316' : '#00e5ff' }),
      lampPts.length
    );
    lampPts.forEach((p, idx) => {
      const side = idx % 2 === 0 ? 1 : -1;
      const lx = p.x + p.rx * side * (track.wallRadius + 1.5);
      const ly = p.y + p.ry * side * (track.wallRadius + 1.5);
      const lz = p.z + p.rz * side * (track.wallRadius + 1.5);
      dummy.position.set(lx, ly + 3.4, lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(lx, ly + 6.9, lz);
      dummy.updateMatrix();
      bulbsA.setMatrixAt(idx, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    bulbsA.instanceMatrix.needsUpdate = true;
    group.add(poles, bulbsA);
  }

  // 7. Animated Instanced 3D Spectator Crowd lining both sides of the circuit!
  const spectatorData = [];
  const step = quality === 'low' ? 6 : 3;
  for (let i = 0; i < track.points.length; i += step) {
    const p = track.points[i];
    const nearStart = i < 24 || i > track.points.length - 24;
    const isCorner = p.curvature > 0.22;
    if (!nearStart && !isCorner && rand() > 0.45) continue;
    for (const side of [-1, 1]) {
      if (!nearStart && rand() > 0.65) continue;
      const sx = p.x + p.rx * side * (track.wallRadius + 2.6 + rand() * 1.4);
      const sy = p.y + p.ry * side * (track.wallRadius + 2.6);
      const sz = p.z + p.rz * side * (track.wallRadius + 2.6 + rand() * 1.4);
      const check = track.findNearest(sx, sz);
      if (check.dist < track.wallRadius + 1.5) continue;
      spectatorData.push({
        x: sx,
        y: sy,
        z: sz,
        phase: rand() * Math.PI * 2,
        color: ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7', '#ec4899', '#f8fafc'][Math.floor(rand() * 8)],
      });
    }
  }

  const bodyGeo = new THREE.CapsuleGeometry(0.32, 0.72, 4, 6);
  const headGeo = new THREE.SphereGeometry(0.24, 6, 6);
  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#f1c27d', roughness: 0.8 });

  const crowdBodies = new THREE.InstancedMesh(bodyGeo, bodyMat, Math.max(1, spectatorData.length));
  const crowdHeads = new THREE.InstancedMesh(headGeo, headMat, Math.max(1, spectatorData.length));
  const col = new THREE.Color();

  spectatorData.forEach((s, i) => {
    dummy.position.set(s.x, s.y + 0.7, s.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    crowdBodies.setMatrixAt(i, dummy.matrix);
    col.set(s.color);
    crowdBodies.setColorAt(i, col);

    dummy.position.set(s.x, s.y + 1.5, s.z);
    dummy.updateMatrix();
    crowdHeads.setMatrixAt(i, dummy.matrix);
  });
  crowdBodies.count = spectatorData.length;
  crowdHeads.count = spectatorData.length;
  crowdBodies.instanceMatrix.needsUpdate = true;
  if (crowdBodies.instanceColor) crowdBodies.instanceColor.needsUpdate = true;
  crowdHeads.instanceMatrix.needsUpdate = true;
  group.add(crowdBodies, crowdHeads);

  // Subtle animation update callback
  const update = (time, focusCar) => {
    cityUpdate?.(time, focusCar);
    if (waterMesh) {
      waterMesh.position.y = track.def.waterLevel + Math.sin(time * 1.6) * 0.14;
    }
    // Gentle cheering bounce on spectators near start/corners
    const animLimit = Math.min(spectatorData.length, 160);
    for (let i = 0; i < animLimit; i++) {
      const s = spectatorData[i];
      const hop = Math.max(0, Math.sin(time * 6.5 + s.phase)) * 0.28;
      dummy.position.set(s.x, s.y + 0.7 + hop, s.z);
      dummy.scale.setScalar(1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      crowdBodies.setMatrixAt(i, dummy.matrix);
      dummy.position.set(s.x, s.y + 1.5 + hop, s.z);
      dummy.updateMatrix();
      crowdHeads.setMatrixAt(i, dummy.matrix);
    }
    if (animLimit > 0) {
      crowdBodies.instanceMatrix.needsUpdate = true;
      crowdHeads.instanceMatrix.needsUpdate = true;
    }
  };

  return { group, update, cityStats, duskParams: { duskSunDir, skyTop, skyMid, skyHor, skyGlow, effectiveNight, tod } };
}
