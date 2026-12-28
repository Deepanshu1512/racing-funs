// Object-pooled 3D VFX system: tire smoke, offroad dust, sparks, confetti & biome ambient particles.
import * as THREE from 'three';

const MAX_PARTICLES = 260;

export class VFXSystem3D {
  constructor(scene) {
    this.scene = scene;
    this.pool = [];
    this.dummy = new THREE.Object3D();

    const geo = new THREE.SphereGeometry(0.32, 6, 6);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, new THREE.Color('#ffffff'));
      this.pool.push({ active: false, life: 0, maxLife: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1 });
    }
    this.cursor = 0;
    scene.add(this.mesh);

    // Ambient biome particles (snow / sakura petals / embers / neon rain)
    this.ambientCount = 180;
    this.ambientGeo = new THREE.BufferGeometry();
    this.ambientPos = new Float32Array(this.ambientCount * 3);
    for (let i = 0; i < this.ambientCount; i++) {
      this.ambientPos[i * 3] = (Math.random() - 0.5) * 90;
      this.ambientPos[i * 3 + 1] = Math.random() * 28;
      this.ambientPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    this.ambientGeo.setAttribute('position', new THREE.BufferAttribute(this.ambientPos, 3));
    this.ambientMat = new THREE.PointsMaterial({ size: 0.4, transparent: true, opacity: 0.7, depthWrite: false });
    this.ambientPoints = new THREE.Points(this.ambientGeo, this.ambientMat);
    this.ambientPoints.frustumCulled = false;
    this.ambientType = 'none';
    scene.add(this.ambientPoints);
  }

  setBiome(propType) {
    this.ambientType = propType;
    if (propType === 'alpine') {
      this.ambientPoints.visible = true;
      this.ambientMat.color.set('#f8fafc');
      this.ambientMat.size = 0.48;
      this.ambientMat.opacity = 0.78;
    } else if (propType === 'sakura') {
      this.ambientPoints.visible = true;
      this.ambientMat.color.set('#fbcfe8');
      this.ambientMat.size = 0.52;
      this.ambientMat.opacity = 0.85;
    } else if (propType === 'volcano') {
      this.ambientPoints.visible = true;
      this.ambientMat.color.set('#fb923c');
      this.ambientMat.size = 0.42;
      this.ambientMat.opacity = 0.9;
    } else if (propType === 'autumn') {
      this.ambientPoints.visible = true;
      this.ambientMat.color.set('#f59e0b');
      this.ambientMat.size = 0.54;
      this.ambientMat.opacity = 0.85;
    } else if (propType === 'snow') {
      this.ambientPoints.visible = true;
      this.ambientMat.color.set('#f8fafc');
      this.ambientMat.size = 0.5;
      this.ambientMat.opacity = 0.82;
    } else if (propType === 'neon') {
      this.ambientPoints.visible = true;
      this.ambientMat.color.set('#38bdf8');
      this.ambientMat.size = 0.34;
      this.ambientMat.opacity = 0.55;
    } else {
      this.ambientPoints.visible = false;
    }
  }

  spawn({ x, y, z, vx = 0, vy = 1, vz = 0, life = 0.55, size = 1, color = '#f1f5f9' }) {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.life = life;
    p.maxLife = life;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.size = size;
    this.mesh.setColorAt(this.cursor === 0 ? MAX_PARTICLES - 1 : this.cursor - 1, new THREE.Color(color));
  }

  emitTireSmoke(car, propType) {
    const fx = Math.cos(car.yaw);
    const fz = Math.sin(car.yaw);
    const rx = -fz;
    const rz = fx;
    const color = car.offroad
      ? (propType === 'canyon' ? '#d98a5f' : propType === 'alpine' ? '#e2e8f0' : '#cab382')
      : '#f1f5f9';
    for (const side of [-0.95, 0.95]) {
      this.spawn({
        x: car.x - fx * 1.45 + rx * side + (Math.random() - 0.5) * 0.25,
        y: car.y + 0.22,
        z: car.z - fz * 1.45 + rz * side + (Math.random() - 0.5) * 0.25,
        vx: -fx * 2.2 + (Math.random() - 0.5) * 1.5,
        vy: 0.9 + Math.random() * 1.2,
        vz: -fz * 2.2 + (Math.random() - 0.5) * 1.5,
        life: 0.45 + Math.random() * 0.28,
        size: car.offroad ? 1.4 : 1.05 + car.driftIntensity * 0.5,
        color,
      });
    }
  }

  emitSparks(x, y, z, count = 8) {
    for (let i = 0; i < count; i++) {
      this.spawn({
        x, y: y + 0.6, z,
        vx: (Math.random() - 0.5) * 14,
        vy: 2 + Math.random() * 6,
        vz: (Math.random() - 0.5) * 14,
        life: 0.25 + Math.random() * 0.18,
        size: 0.45,
        color: '#fde047',
      });
    }
  }

  emitConfetti(x, y, z, count = 65) {
    const palette = ['#ff5e2b', '#ffb703', '#00e5ff', '#22c55e', '#ec4899'];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 14;
      this.spawn({
        x, y: y + 2, z,
        vx: Math.cos(ang) * spd,
        vy: 8 + Math.random() * 10,
        vz: Math.sin(ang) * spd,
        life: 1.5 + Math.random() * 1.1,
        size: 0.55,
        color: palette[i % palette.length],
      });
    }
  }

  update(dt, focusCar) {
    let anyColor = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy *= Math.exp(-1.5 * dt);
      const t = p.life / p.maxLife;
      const sc = p.size * (1.5 - t * 0.7) * Math.min(1, t * 2.2);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.setScalar(sc);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      anyColor = true;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (anyColor && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    // Update ambient particles around focus car
    if (this.ambientPoints.visible && focusCar) {
      const arr = this.ambientPos;
      for (let i = 0; i < this.ambientCount; i++) {
        const bi = i * 3;
        if (this.ambientType === 'volcano') {
          arr[bi + 1] += dt * 5.2;
          if (arr[bi + 1] > 28) arr[bi + 1] = 0;
        } else if (this.ambientType === 'neon') {
          arr[bi + 1] -= dt * 24;
          if (arr[bi + 1] < 0) arr[bi + 1] = 28;
        } else {
          arr[bi + 1] -= dt * 3.8;
          arr[bi] += Math.sin(performance.now() * 0.001 + i) * dt * 1.4;
          if (arr[bi + 1] < 0) arr[bi + 1] = 26;
        }
      }
      this.ambientGeo.attributes.position.needsUpdate = true;
      this.ambientPoints.position.set(focusCar.x, focusCar.y - 4, focusCar.z);
    }
  }
}
