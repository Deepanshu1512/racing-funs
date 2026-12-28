// Endless 4-Lane Infinite Highway Mode with recycling road chunks,
// dynamic AI traffic, destructible cones, near-miss combo multipliers & distance tracking.
import * as THREE from 'three';
import { createAsphaltPBR, createConcretePBR } from './textures.js';

const LANE_WIDTH = 4.6;
const LANE_CENTERS = [-1.5 * LANE_WIDTH, -0.5 * LANE_WIDTH, 0.5 * LANE_WIDTH, 1.5 * LANE_WIDTH];
const ROAD_HALF = LANE_WIDTH * 2 + 1.4;
const CHUNK_LEN = 120;
const CHUNK_COUNT = 5;

function makeTrafficCarMesh(colorHex) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, metalness: 0.75, roughness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#0b1220', metalness: 0.9, roughness: 0.1 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#14171d', roughness: 0.88 });
  const tailMat = new THREE.MeshBasicMaterial({ color: '#ff2222' });
  tailMat.color.multiplyScalar(4.0); // HDR bloom!
  const headMat = new THREE.MeshBasicMaterial({ color: '#fef3c7' });
  headMat.color.multiplyScalar(3.5);

  const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.88, 4.4), bodyMat);
  body.position.y = 0.72;
  body.castShadow = true;
  g.add(body);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.58, 2.2), glassMat);
  cab.position.set(0, 1.38, -0.15);
  g.add(cab);

  const wGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12);
  wGeo.rotateZ(Math.PI * 0.5);
  for (const [wx, wz] of [[-0.98, 1.3], [0.98, 1.3], [-0.98, -1.3], [0.98, -1.3]]) {
    const w = new THREE.Mesh(wGeo, wheelMat);
    w.position.set(wx, 0.36, wz);
    g.add(w);
  }

  for (const tx of [-0.65, 0.65]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.08), tailMat);
    tl.position.set(tx, 0.76, -2.22);
    g.add(tl);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.08), headMat);
    hl.position.set(tx, 0.72, 2.22);
    g.add(hl);
  }

  return g;
}

export class InfiniteHighwayMode {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.active = false;

    this.chunks = [];
    this.traffic = [];
    this.cones = [];

    this.playerX = 0;
    this.playerZ = 0;
    this.playerSpeed = 0;
    this.playerVx = 0;
    this.playerYaw = Math.PI * 0.5;
    this.nitro = 100;
    this.nitroActive = false;

    this.distance = 0;
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.nearMisses = 0;
    this.topSpeed = 0;
    this.shield = 3;
    this.invulnTimer = 0;
    this.over = false;

    this._buildChunks();
    this._buildTraffic();
    this._buildCones();
  }

  _buildChunks() {
    const asphalt = createAsphaltPBR(true, '#00e5ff');
    asphalt.map.repeat.set(1, 6);
    asphalt.normalMap.repeat.set(1, 6);
    asphalt.roughnessMap.repeat.set(1, 6);

    const roadMat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      normalMap: asphalt.normalMap,
      roughnessMap: asphalt.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
    });

    const conc = createConcretePBR(1, 10);
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      map: conc.map,
      normalMap: conc.normalMap,
      roughness: 0.88,
      metalness: 0.0,
    });
    const laneMat = new THREE.MeshBasicMaterial({ color: 'rgba(255,255,255,0.65)', transparent: true, opacity: 0.65 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 1.0, roughness: 0.35 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffaa4c' });
    bulbMat.color.multiplyScalar(8.0);
    const groundMat = new THREE.MeshStandardMaterial({ color: '#0d1322', roughness: 0.96 });

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const ch = new THREE.Group();
      const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, CHUNK_LEN), roadMat);
      road.rotation.x = -Math.PI * 0.5;
      road.receiveShadow = true;
      ch.add(road);

      const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, CHUNK_LEN), groundMat);
      ground.rotation.x = -Math.PI * 0.5;
      ground.position.y = -0.35;
      ch.add(ground);

      // Dashed lane dividers
      for (const lx of [-LANE_WIDTH, 0, LANE_WIDTH]) {
        for (let z = -CHUNK_LEN * 0.5 + 8; z < CHUNK_LEN * 0.5; z += 16) {
          const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 6.2), laneMat);
          dash.rotation.x = -Math.PI * 0.5;
          dash.position.set(lx, 0.04, z);
          ch.add(dash);
        }
      }

      // Guardrails
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.05, CHUNK_LEN), wallMat);
        rail.position.set(side * (ROAD_HALF + 0.35), 0.52, 0);
        rail.castShadow = true;
        rail.receiveShadow = true;
        ch.add(rail);

        // Streetlamps every 30m
        for (let z = -CHUNK_LEN * 0.5 + 15; z < CHUNK_LEN * 0.5; z += 30) {
          const pole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 7.6, 0.26), poleMat);
          pole.position.set(side * (ROAD_HALF + 1.0), 3.8, z);
          const arm = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 0.2), poleMat);
          arm.position.set(side * (ROAD_HALF - 0.1), 7.6, z);
          const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.48), bulbMat);
          bulb.position.set(side * (ROAD_HALF - 1.1), 7.45, z);
          ch.add(pole, arm, bulb);
        }
      }

      // Overhead glowing highway sign every chunk
      const arch = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2 + 2.2, 1.15, 0.8), poleMat);
      arch.position.set(0, 8.2, 0);
      const neonStrip = new THREE.Mesh(
        new THREE.BoxGeometry(ROAD_HALF * 1.7, 0.25, 0.9),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? '#00e5ff' : '#ffaa4c' })
      );
      neonStrip.material.color.multiplyScalar(3.5);
      neonStrip.position.set(0, 7.8, 0);
      ch.add(arch, neonStrip);

      // Distant city silhouette blocks on sides
      for (const side of [-1, 1]) {
        for (let bz = -CHUNK_LEN * 0.4; bz <= CHUNK_LEN * 0.4; bz += 32) {
          const h = 18 + ((i * 13 + Math.abs(bz)) % 36);
          const bldg = new THREE.Mesh(
            new THREE.BoxGeometry(14, h, 18),
            new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.9 })
          );
          bldg.position.set(side * (ROAD_HALF + 20 + (Math.abs(bz) % 14)), h * 0.5 - 1, bz);
          ch.add(bldg);
        }
      }

      ch.position.z = i * CHUNK_LEN;
      this.chunks.push(ch);
      this.group.add(ch);
    }
  }

  _buildTraffic() {
    const colors = ['#e2e8f0', '#38bdf8', '#f59e0b', '#a855f7', '#22c55e', '#f43f5e', '#94a3b8'];
    for (let i = 0; i < 12; i++) {
      const mesh = makeTrafficCarMesh(colors[i % colors.length]);
      const t = {
        mesh,
        lane: i % LANE_CENTERS.length,
        x: LANE_CENTERS[i % LANE_CENTERS.length],
        z: 48 + i * 32,
        speed: 19 + Math.random() * 11,
        passed: false,
      };
      mesh.position.set(t.x, 0, t.z);
      this.traffic.push(t);
      this.group.add(mesh);
    }
  }

  _buildCones() {
    const coneGeo = new THREE.ConeGeometry(0.32, 0.85, 8);
    const coneMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.5, emissive: '#ea580c', emissiveIntensity: 0.3 });
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(coneGeo, coneMat);
      const side = i % 2 === 0 ? -1 : 1;
      const c = {
        mesh,
        x: side * (ROAD_HALF - 0.8),
        z: 35 + i * 28,
        hit: false,
        vx: 0,
        vy: 0,
        vz: 0,
        rotVel: 0,
      };
      mesh.position.set(c.x, 0.42, c.z);
      this.cones.push(c);
      this.group.add(mesh);
    }
  }

  reset(playerSpec) {
    this.playerX = LANE_CENTERS[1];
    this.playerZ = 0;
    this.playerSpeed = 24;
    this.playerVx = 0;
    this.playerYaw = Math.PI * 0.5;
    this.nitro = playerSpec.nitroCap * 0.75;
    this.nitroActive = false;
    this.distance = 0;
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.nearMisses = 0;
    this.topSpeed = 0;
    this.shield = 3;
    this.invulnTimer = 0;
    this.over = false;

    this.chunks.forEach((ch, i) => {
      ch.position.z = (i - 1) * CHUNK_LEN;
    });
    this.traffic.forEach((t, i) => {
      t.lane = Math.floor(Math.random() * 4);
      t.x = LANE_CENTERS[t.lane];
      t.z = 56 + i * 32;
      t.speed = 18 + Math.random() * 12;
      t.passed = false;
      t.mesh.position.set(t.x, 0, t.z);
    });
    this.cones.forEach((c, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      c.hit = false;
      c.x = side * (ROAD_HALF - 0.8);
      c.z = 35 + i * 28;
      c.vx = c.vy = c.vz = 0;
      c.mesh.position.set(c.x, 0.42, c.z);
      c.mesh.rotation.set(0, 0, 0);
    });
  }

  attach() {
    if (!this.group.parent) this.scene.add(this.group);
    this.group.visible = true;
    this.active = true;
  }

  detach() {
    this.group.visible = false;
    this.active = false;
  }

  update(playerCar, input, dt, callbacks = {}) {
    if (!this.active || this.over) return;
    const { onNearMiss, onCrash, onConeHit, onGameOver } = callbacks;
    const spec = playerCar.spec;

    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    // Nitro handling
    this.nitroActive = !!input.nitro && this.nitro > 1.5;
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - spec.nitroDrain * 0.9 * dt);
    } else {
      this.nitro = Math.min(spec.nitroCap, this.nitro + 4.5 * dt);
    }

    // Longitudinal speed
    const maxSpd = spec.maxSpeed * 1.18 + (this.nitroActive ? spec.nitroPower : 0);
    if (input.throttle > 0) {
      this.playerSpeed += spec.accel * (this.nitroActive ? 1.55 : 0.95) * dt;
    } else if (input.brake > 0) {
      this.playerSpeed -= 42 * dt;
    } else {
      this.playerSpeed *= Math.exp(-0.35 * dt);
    }
    this.playerSpeed = Math.max(12, Math.min(maxSpd, this.playerSpeed));
    if (this.playerSpeed > this.topSpeed) this.topSpeed = this.playerSpeed;

    // Lateral lane-change steering (when looking along +Z with +Y up, -X is screen RIGHT and +X is screen LEFT)
    const targetVx = -input.steer * 18.5;
    this.playerVx += (targetVx - this.playerVx) * Math.min(1, dt * 11);
    this.playerX += this.playerVx * dt;
    const maxLat = ROAD_HALF - 1.5;
    if (this.playerX < -maxLat) { this.playerX = -maxLat; this.playerVx = 0; }
    if (this.playerX > maxLat) { this.playerX = maxLat; this.playerVx = 0; }

    this.playerZ += this.playerSpeed * dt;
    this.distance += this.playerSpeed * dt;
    this.score += this.playerSpeed * dt * (this.nitroActive ? 1.5 : 0.8);

    // Sync player car state so 3D mesh, chase camera, wind, rain & HUD all work seamlessly!
    playerCar.x = this.playerX;
    playerCar.y = 0;
    playerCar.z = this.playerZ;
    playerCar.vx = this.playerVx;
    playerCar.vz = this.playerSpeed;
    playerCar.speed = Math.hypot(this.playerVx, this.playerSpeed);
    playerCar.forwardSpeed = this.playerSpeed;
    playerCar.yaw = Math.PI * 0.5 - this.playerVx * 0.018;
    playerCar.upX = 0; playerCar.upY = 1; playerCar.upZ = 0;
    playerCar.steer = input.steer;
    playerCar.braking = input.brake > 0;
    playerCar.roll = -input.steer * 0.06;
    playerCar.pitch = this.nitroActive ? -0.04 : (input.brake > 0 ? 0.04 : 0);
    playerCar.nitro = this.nitro;
    playerCar.nitroActive = this.nitroActive;
    playerCar.boostTimer = 0;
    playerCar.drifting = Math.abs(this.playerVx) > 10;
    playerCar.driftIntensity = Math.min(1, Math.abs(this.playerVx) / 18);

    // Recycle road chunks seamlessly ahead of the player
    for (const ch of this.chunks) {
      if (ch.position.z < this.playerZ - CHUNK_LEN * 1.4) {
        ch.position.z += CHUNK_COUNT * CHUNK_LEN;
      }
    }

    // Update traffic & check near misses / crashes
    for (const t of this.traffic) {
      t.z += t.speed * dt;
      if (t.z < this.playerZ - 32) {
        t.lane = Math.floor(Math.random() * 4);
        t.x = LANE_CENTERS[t.lane];
        t.z = this.playerZ + 220 + Math.random() * 140;
        t.speed = 18 + Math.random() * 14;
        t.passed = false;
      }
      t.mesh.position.set(t.x, 0, t.z);

      const dx = Math.abs(this.playerX - t.x);
      const dz = Math.abs(this.playerZ - t.z);

      // Direct collision
      if (dx < 1.85 && dz < 3.9 && this.invulnTimer <= 0) {
        this.shield -= 1;
        this.invulnTimer = 1.6;
        this.combo = 1;
        this.playerSpeed *= 0.55;
        t.z += 12;
        onCrash?.(this.shield);
        if (this.shield <= 0) {
          this.over = true;
          onGameOver?.({
            distance: this.distance,
            score: Math.round(this.score),
            nearMisses: this.nearMisses,
            topSpeed: Math.round(this.topSpeed * 3.6),
          });
          return;
        }
      } else if (!t.passed && dz < 4.5 && dx < 3.9 && dx >= 1.85 && this.playerSpeed > 30) {
        // Exciting near-miss bonus!
        t.passed = true;
        this.nearMisses += 1;
        this.combo = Math.min(8, this.combo + 1);
        this.comboTimer = 4.2;
        const pts = 150 * this.combo;
        this.score += pts;
        this.nitro = Math.min(spec.nitroCap, this.nitro + 18);
        onNearMiss?.(pts, this.combo);
      }
    }

    // Update destructible traffic cones (zero dead-stop!)
    for (const c of this.cones) {
      if (c.z < this.playerZ - 26) {
        const side = Math.random() < 0.5 ? -1 : 1;
        c.hit = false;
        c.x = side * (ROAD_HALF - 0.8);
        c.z = this.playerZ + 180 + Math.random() * 140;
        c.vx = c.vy = c.vz = 0;
        c.mesh.position.set(c.x, 0.42, c.z);
        c.mesh.rotation.set(0, 0, 0);
      } else if (!c.hit) {
        if (Math.abs(this.playerX - c.x) < 1.55 && Math.abs(this.playerZ - c.z) < 2.6) {
          c.hit = true;
          c.vx = (c.x >= this.playerX ? 1 : -1) * (8 + Math.random() * 6);
          c.vy = 6 + Math.random() * 4;
          c.vz = this.playerSpeed * 0.8;
          c.rotVel = (Math.random() - 0.5) * 16;
          this.score += 25;
          onConeHit?.(c.x, c.z);
        }
      } else {
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.mesh.position.x = c.x;
        c.mesh.position.y = Math.max(0.3, c.mesh.position.y + c.vy * dt);
        c.vy -= 18 * dt;
        c.mesh.position.z = c.z;
        c.mesh.rotation.x += c.rotVel * dt;
        c.mesh.rotation.z += c.rotVel * 0.7 * dt;
      }
    }
  }
}
