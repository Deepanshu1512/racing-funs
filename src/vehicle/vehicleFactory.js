// Detailed multi-part PBR 3D vehicle builder with distinct body classes,
// beveled extruded chassis, panel-gap/scratch/dirt PBR maps, cockpit glass, GT wing, lights, and 4 independent wheels.
import * as THREE from 'three';
import { createHeroCarPBR } from '../world/textures.js';

let _sharedHeroPBR = null;
function getHeroPBR() {
  if (!_sharedHeroPBR) _sharedHeroPBR = createHeroCarPBR();
  return _sharedHeroPBR;
}

function makeWheelAssembly(radius, width, caliperColor) {
  const mount = new THREE.Group();
  const steerPivot = new THREE.Group();
  const spinGroup = new THREE.Group();

  // Rubber tire (dielectric, metalness = 0)
  const tireMat = new THREE.MeshStandardMaterial({ color: '#13161b', roughness: 0.88, metalness: 0.0 });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 18);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  spinGroup.add(tire);

  // Alloy rim dish (bare metal, metalness = 1)
  const rimMat = new THREE.MeshStandardMaterial({ color: '#b4bcc8', metalness: 1.0, roughness: 0.24 });
  const rimGeo = new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.04, 14);
  rimGeo.rotateZ(Math.PI * 0.5);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  spinGroup.add(rim);

  // 5 spoke bars for visible spin motion (bare machined metal, metalness = 1)
  const spokeGeo = new THREE.BoxGeometry(width + 0.08, radius * 1.16, 0.07);
  const spokeMat = new THREE.MeshStandardMaterial({ color: '#1f2937', metalness: 1.0, roughness: 0.28 });
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(spokeGeo, spokeMat);
    sp.rotation.x = (i * Math.PI) / 3;
    spinGroup.add(sp);
  }

  // Painted center hub cap
  const hubGeo = new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.1, 10);
  hubGeo.rotateZ(Math.PI * 0.5);
  const hub = new THREE.Mesh(hubGeo, new THREE.MeshStandardMaterial({ color: caliperColor, metalness: 0.0, roughness: 0.3 }));
  spinGroup.add(hub);

  steerPivot.add(spinGroup);
  mount.add(steerPivot);
  return { mount, steerPivot, spinGroup };
}

function buildBodyShape(bodyClass) {
  const s = new THREE.Shape();
  // Local profile in (Z-forward, Y-up) extruded along X width
  if (bodyClass === 'f1') {
    s.moveTo(-2.35, 0.28);
    s.lineTo(-2.1, 0.62);
    s.lineTo(-1.1, 0.66);
    s.lineTo(-0.4, 0.92);
    s.lineTo(0.2, 0.9);
    s.lineTo(0.95, 0.52);
    s.lineTo(2.3, 0.32);
    s.lineTo(2.45, 0.18);
    s.lineTo(-2.35, 0.18);
  } else if (bodyClass === 'super' || bodyClass === 'v12') {
    s.moveTo(-2.22, 0.3);
    s.lineTo(-2.15, 0.88);
    s.lineTo(-1.1, 0.96);
    s.lineTo(-0.2, 1.24);
    s.lineTo(0.55, 1.18);
    s.lineTo(1.25, 0.78);
    s.lineTo(2.26, 0.5);
    s.lineTo(2.3, 0.26);
    s.lineTo(-2.22, 0.24);
  } else {
    // GT / RS / EV coupe silhouette
    s.moveTo(-2.18, 0.32);
    s.lineTo(-2.1, 0.96);
    s.lineTo(-1.25, 1.02);
    s.lineTo(-0.48, 1.38);
    s.lineTo(0.42, 1.36);
    s.lineTo(1.18, 0.88);
    s.lineTo(2.18, 0.64);
    s.lineTo(2.24, 0.28);
    s.lineTo(-2.18, 0.26);
  }
  s.closePath();
  return s;
}

export function createVehicleMesh(spec) {
  const root = new THREE.Group();
  // Chassis tilts for pitch (accel/brake), roll (cornering), and suspension bounce
  const chassis = new THREE.Group();
  root.add(chassis);

  const bodyClass = spec.bodyClass || 'gt';
  const width = bodyClass === 'f1' ? 1.55 : bodyClass === 'v12' || bodyClass === 'super' ? 2.02 : 1.92;

  const heroPBR = getHeroPBR();
  // Binary metalness rule: clearcoat painted car body is dielectric (metalness = 0) with clearcoat reflections;
  // panel gaps, scratches & lower dirt come from the height-derived hero PBR maps!
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: spec.color,
    map: heroPBR.map,
    normalMap: heroPBR.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: heroPBR.roughnessMap,
    aoMap: heroPBR.aoMap,
    aoMapIntensity: 0.9,
    metalness: 0.0,
    roughness: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.09,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: spec.accent || '#d8d8d8',
    metalness: 0.0,
    roughness: 0.26,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: '#15181e',
    metalness: 0.0,
    roughness: 0.58,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#0a101d',
    metalness: 0.0,
    roughness: 0.05,
    reflectivity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.88,
  });

  // Sculpted extruded body (oriented so +Z is forward)
  const profile = buildBodyShape(bodyClass);
  const bodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: width - 0.18,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 3,
  });
  // Extrude runs along +Z; rotate so profile X maps to +Z (forward)
  bodyGeo.translate(0, 0, -(width - 0.18) * 0.5);
  bodyGeo.rotateY(-Math.PI * 0.5);
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassis.add(bodyMesh);

  // Center racing stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 4.15), accentMat);
  stripe.position.set(0, bodyClass === 'f1' ? 0.68 : bodyClass === 'super' || bodyClass === 'v12' ? 0.98 : 1.06, 0.05);
  chassis.add(stripe);

  // Tinted cockpit canopy glass
  const canopyGeo = new THREE.BoxGeometry(width * 0.72, bodyClass === 'f1' ? 0.34 : 0.42, bodyClass === 'f1' ? 1.15 : 1.58);
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.position.set(0, bodyClass === 'f1' ? 0.88 : bodyClass === 'super' || bodyClass === 'v12' ? 1.14 : 1.22, -0.02);
  chassis.add(canopy);

  // Front splitter & air intake
  const splitterW = bodyClass === 'f1' ? 2.15 : width + 0.14;
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(splitterW, 0.09, 0.62), carbonMat);
  splitter.position.set(0, 0.24, 2.22);
  splitter.castShadow = true;
  chassis.add(splitter);

  // Side skirts
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 2.9), carbonMat);
    skirt.position.set(sx * (width * 0.52), 0.28, 0.0);
    chassis.add(skirt);

    // Side mirrors
    if (bodyClass !== 'f1') {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.16), paintMat);
      mirror.position.set(sx * (width * 0.56), 0.98, 0.62);
      chassis.add(mirror);
    }
  }

  // Rear diffuser
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, 0.22, 0.32), carbonMat);
  diffuser.position.set(0, 0.32, -2.24);
  chassis.add(diffuser);

  // Rear GT Wing with endplates & struts
  const wingH = bodyClass === 'f1' ? 1.08 : 1.3;
  const wingW = bodyClass === 'f1' ? 2.12 : width + 0.16;
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(wingW, 0.09, 0.48), carbonMat);
  wingBlade.position.set(0, wingH, -2.02);
  wingBlade.rotation.x = 0.14;
  wingBlade.castShadow = true;
  chassis.add(wingBlade);

  for (const sx of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, wingH - 0.72, 0.28), carbonMat);
    strut.position.set(sx * (wingW * 0.28), 0.72 + (wingH - 0.72) * 0.5, -1.96);
    chassis.add(strut);

    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.58), accentMat);
    endplate.position.set(sx * (wingW * 0.5), wingH, -2.02);
    chassis.add(endplate);
  }

  // Dual exhaust pipes & animated nitro flame cones
  const exhaustGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.28, 10);
  exhaustGeo.rotateX(Math.PI * 0.5);
  const exhaustMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', metalness: 1.0, roughness: 0.22 });

  const flameGeo = new THREE.ConeGeometry(0.16, 1.5, 10);
  flameGeo.rotateX(-Math.PI * 0.5);
  flameGeo.translate(0, 0, -0.75);
  const flameMat = new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.9 });
  const flames = [];

  for (const ex of [-0.42, 0.42]) {
    const pipe = new THREE.Mesh(exhaustGeo, exhaustMat);
    pipe.position.set(ex, 0.36, -2.36);
    chassis.add(pipe);

    const flame = new THREE.Mesh(flameGeo, flameMat.clone());
    flame.position.set(ex, 0.36, -2.42);
    flame.visible = false;
    chassis.add(flame);
    flames.push(flame);
  }

  // LED Headlights
  const headMat = new THREE.MeshStandardMaterial({
    color: '#fef9c3',
    emissive: '#fef9c3',
    emissiveIntensity: 1.4,
  });
  for (const hx of [-width * 0.34, width * 0.34]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.1), headMat);
    hl.position.set(hx, bodyClass === 'f1' ? 0.36 : 0.62, 2.26);
    chassis.add(hl);
  }

  // Rear LED Brake Light Bar (sits cleanly behind the beveled rear fascia)
  const brakeMat = new THREE.MeshStandardMaterial({
    color: '#991b1b',
    emissive: '#ff1e1e',
    emissiveIntensity: 0.9,
  });
  const brakeBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.78, 0.14, 0.09), brakeMat);
  brakeBar.position.set(0, bodyClass === 'f1' ? 0.56 : 0.84, -2.36);
  chassis.add(brakeBar);

  // Rear license / race number plate recess
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.18, 0.06),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.45 })
  );
  plate.position.set(0, 0.56, -2.36);
  chassis.add(plate);

  // 4 Independent Wheel Assemblies (FL, FR, RL, RR)
  const wRad = bodyClass === 'f1' ? 0.38 : 0.41;
  const wWid = bodyClass === 'f1' ? 0.38 : 0.34;
  const trackHalf = bodyClass === 'f1' ? 0.98 : width * 0.5 + 0.06;
  const frontZ = 1.42;
  const rearZ = -1.36;

  const wheels = {
    fl: makeWheelAssembly(wRad, wWid, spec.color),
    fr: makeWheelAssembly(wRad, wWid, spec.color),
    rl: makeWheelAssembly(wRad, wWid, spec.color),
    rr: makeWheelAssembly(wRad, wWid, spec.color),
  };

  wheels.fl.mount.position.set(-trackHalf, wRad, frontZ);
  wheels.fr.mount.position.set(trackHalf, wRad, frontZ);
  wheels.rl.mount.position.set(-trackHalf, wRad, rearZ);
  wheels.rr.mount.position.set(trackHalf, wRad, rearZ);

  root.add(wheels.fl.mount, wheels.fr.mount, wheels.rl.mount, wheels.rr.mount);

  // LEVEL 4: Soft radial contact shadow decal directly beneath chassis so car NEVER looks floating!
  const csCanvas = document.createElement('canvas');
  csCanvas.width = 128;
  csCanvas.height = 128;
  const csCtx = csCanvas.getContext('2d');
  const csGrad = csCtx.createRadialGradient(64, 64, 14, 64, 64, 62);
  csGrad.addColorStop(0, 'rgba(0,0,0,0.82)');
  csGrad.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  csGrad.addColorStop(1, 'rgba(0,0,0,0.0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const csTex = new THREE.CanvasTexture(csCanvas);
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 1.35, 5.5),
    new THREE.MeshBasicMaterial({ map: csTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
  );
  contactShadow.rotation.x = -Math.PI * 0.5;
  contactShadow.position.y = 0.05;
  root.add(contactShadow);

  // LEVEL 7: Dual soft volumetric headlight beams (visible on night tracks)
  const beamGeo = new THREE.ConeGeometry(2.6, 18, 10, 1, true);
  beamGeo.rotateX(-Math.PI * 0.5);
  beamGeo.translate(0, 0, 9);
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#ffe4b5',
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const headlightBeams = [];
  for (const hx of [-width * 0.34, width * 0.34]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(hx, 0.55, 2.3);
    beam.visible = false;
    root.add(beam);
    headlightBeams.push(beam);
  }

  return {
    root,
    chassis,
    wheels,
    brakeMat,
    headMat,
    flames,
    headlightBeams,
    wheelRadius: wRad,
  };
}

export function updateVehicleVisuals(meshSet, car, dt, isNight) {
  // Orient root to road surface normal + yaw so wheels sit flush on sloped/banked tracks!
  meshSet.root.position.set(car.x, car.y, car.z);

  // Smooth quaternion alignment with road up vector + car yaw
  const fwd = new THREE.Vector3(Math.cos(car.yaw), 0, Math.sin(car.yaw));
  const up = new THREE.Vector3(car.upX, car.upY, car.upZ).normalize();
  const right = new THREE.Vector3().crossVectors(up, fwd).normalize();
  const alignedFwd = new THREE.Vector3().crossVectors(right, up).normalize();
  const basis = new THREE.Matrix4().makeBasis(right, up, alignedFwd);
  meshSet.root.quaternion.setFromRotationMatrix(basis);

  // Weight transfer pitch (nose lifts on accel, dips on brake) & body roll on turns
  meshSet.chassis.rotation.x = car.pitch;
  meshSet.chassis.rotation.z = car.roll;
  meshSet.chassis.position.y = car.suspOffset;

  // Independent wheel spin & front steering
  const spinDelta = (car.forwardSpeed / meshSet.wheelRadius) * dt;
  const steerAngle = -car.steer * 0.44;
  meshSet.wheels.fl.steerPivot.rotation.y = steerAngle;
  meshSet.wheels.fr.steerPivot.rotation.y = steerAngle;
  for (const key of ['fl', 'fr', 'rl', 'rr']) {
    meshSet.wheels[key].spinGroup.rotation.x += spinDelta;
  }

  // Dynamic brake light & headlight emissives (HDR values for Level 6 Bloom!)
  meshSet.brakeMat.emissiveIntensity = car.braking ? 6.2 : (isNight ? 2.4 : 0.7);
  meshSet.headMat.emissiveIntensity = isNight ? 5.5 : 1.1;

  // Toggle volumetric headlight beams on night tracks (Level 7)
  if (meshSet.headlightBeams) {
    for (const beam of meshSet.headlightBeams) {
      beam.visible = isNight;
    }
  }

  // Nitro / boost exhaust flames
  const boosting = car.nitroActive || car.boostTimer > 0;
  for (const flame of meshSet.flames) {
    flame.visible = boosting;
    if (boosting) {
      const fLen = (car.boostTimer > 0 ? 1.35 : 0.95) + Math.random() * 0.55;
      flame.scale.set(1, 1, fLen);
      flame.material.color.set(car.boostTimer > 0 ? '#ffb703' : '#00e5ff');
    }
  }
}
