// Smooth 3D racing camera system: behind-the-car Chase (default), Close Chase, Hood, Far Chase & Menu orbit.
import * as THREE from 'three';

export const CAMERA_MODES = [
  { id: 'chase', label: 'CHASE', back: 7.8, up: 3.1, lookAhead: 11, lookUp: 1.35, fovBase: 60 },
  { id: 'close', label: 'CLOSE', back: 5.9, up: 2.35, lookAhead: 12.5, lookUp: 1.2, fovBase: 64 },
  { id: 'hood', label: 'HOOD', back: -0.65, up: 1.48, lookAhead: 18, lookUp: 1.15, fovBase: 72 },
  { id: 'far', label: 'FAR', back: 11.4, up: 4.9, lookAhead: 10, lookUp: 1.2, fovBase: 56 },
];

export class CameraController3D {
  constructor(camera) {
    this.camera = camera;
    this.modeIndex = 0; // Default: Chase right behind the car
    this.pos = new THREE.Vector3();
    this.lookAt = new THREE.Vector3();
    this.shake = 0;
    this.snapped = false;
    this.menuTime = 0;
  }

  get mode() {
    return CAMERA_MODES[this.modeIndex];
  }

  cycleMode() {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    return this.mode;
  }

  addShake(amount) {
    this.shake = Math.min(0.85, this.shake + amount * 0.45);
  }

  snap(car) {
    const m = this.mode;
    const fx = Math.cos(car.yaw);
    const fz = Math.sin(car.yaw);
    this.pos.set(car.x - fx * m.back, car.y + m.up, car.z - fz * m.back);
    this.lookAt.set(car.x + fx * m.lookAhead, car.y + m.lookUp, car.z + fz * m.lookAhead);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.lookAt);
    this.snapped = true;
  }

  update(car, dt, isMenu = false) {
    if (!car) return;
    if (!this.snapped) this.snap(car);

    const fx = Math.cos(car.yaw);
    const fz = Math.sin(car.yaw);
    const rx = -fz;
    const rz = fx;

    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();
    let desiredFov = this.mode.fovBase;

    if (isMenu) {
      this.menuTime += dt;
      const swing = Math.sin(this.menuTime * 0.35) * 3.8;
      targetPos.set(
        car.x - fx * 9.8 + rx * swing,
        car.y + 4.1 + Math.sin(this.menuTime * 0.5) * 0.4,
        car.z - fz * 9.8 + rz * swing
      );
      targetLook.set(car.x + fx * 6, car.y + 1.15, car.z + fz * 6);
      desiredFov = 56;
    } else {
      const m = this.mode;
      const speedRatio = Math.min(1.25, car.speed / Math.max(1, car.spec.maxSpeed));
      const boostPull = (car.nitroActive ? 1.15 : 0) + (car.boostTimer > 0 ? 0.85 : 0);
      const back = m.back + (m.id === 'hood' ? 0 : speedRatio * 1.1 + boostPull * 0.6);
      const sideLag = m.id === 'hood' ? 0 : car.steer * 0.55;

      targetPos.set(
        car.x - fx * back + rx * sideLag,
        car.y + m.up + (car.nitroActive ? -0.12 : 0),
        car.z - fz * back + rz * sideLag
      );
      targetLook.set(
        car.x + fx * m.lookAhead,
        car.y + m.lookUp,
        car.z + fz * m.lookAhead
      );
      desiredFov = m.fovBase + speedRatio * 12 + boostPull * 6.5;
    }

    const posRate = this.mode.id === 'hood' && !isMenu ? 24 : 9.5;
    const lookRate = this.mode.id === 'hood' && !isMenu ? 24 : 13.0;
    this.pos.lerp(targetPos, 1 - Math.exp(-posRate * dt));
    this.lookAt.lerp(targetLook, 1 - Math.exp(-lookRate * dt));

    // Apply impact shake
    let sx = 0;
    let sy = 0;
    if (this.shake > 0.01) {
      sx = (Math.random() - 0.5) * this.shake;
      sy = (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-11 * dt);
    } else {
      this.shake = 0;
    }

    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z);
    this.camera.lookAt(this.lookAt);

    // Smooth dynamic FOV
    this.camera.fov += (desiredFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
    this.camera.updateProjectionMatrix();
  }
}
