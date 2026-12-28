// 3D spline-surface vehicle physics: elevation/banking lock, weight transfer, suspension,
// grip/drift slip-angle model, collisions, nitro charging, boost pads & lap validation.

export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createRacer({ id, name, spec, spawn, isPlayer = false, aiSkill = 0.92, laneOffset = 0 }) {
  return {
    id,
    name,
    isPlayer,
    spec,
    color: spec.color,
    accent: spec.accent || '#ffffff',

    // 3D Position & orientation
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: spawn.yaw,
    upX: spawn.point.ux,
    upY: spawn.point.uy,
    upZ: spawn.point.uz,

    // Horizontal velocity in XZ (m/s)
    vx: 0,
    vz: 0,
    speed: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    prevForwardSpeed: 0,

    // Dynamic chassis suspension & weight transfer
    pitch: 0,
    roll: 0,
    suspOffset: 0,

    // Control state
    steer: 0,
    braking: false,
    drifting: false,
    driftIntensity: 0,
    driftScore: 0,
    activeDriftPoints: 0,
    nitro: spec.nitroCap * 0.68,
    nitroActive: false,
    boostTimer: 0,
    padCooldown: 0,
    offroad: false,
    wrongWay: false,

    // Lap / progress state
    trackIndex: spawn.trackIndex,
    lastTrackIndex: spawn.trackIndex,
    lap: 1,
    maxSector: 0,
    totalProgress: -0.02 * (id + 1),
    lapStartTime: 0,
    bestLap: null,
    finished: false,
    finishTime: null,

    // AI tuning
    aiSkill,
    laneOffset,
    aiLaneTimer: 2 + Math.random() * 4,

    // Collision
    radius: 2.05,
  };
}

export function stepVehiclePhysics(car, input, track, dt, raceTime, callbacks = {}) {
  const { onBoost, onWallHit, onLap, onFinish, onDriftEnd } = callbacks;
  const spec = car.spec;

  if (car.padCooldown > 0) car.padCooldown -= dt;
  if (car.boostTimer > 0) car.boostTimer -= dt;

  // Forward & right unit vectors in XZ plane (yaw = atan2(vz, vx))
  const fx = Math.cos(car.yaw);
  const fz = Math.sin(car.yaw);
  const rx = -fz;
  const rz = fx;

  let fwd = car.vx * fx + car.vz * fz;
  let lat = car.vx * rx + car.vz * rz;

  const skillScale = car.isPlayer ? 1.0 : (car.aiSkill * (input.rubberFactor || 1.0));
  const wantNitro = !!input.nitro && car.nitro > 1.5 && input.throttle > 0;
  car.nitroActive = wantNitro;

  if (car.nitroActive) {
    car.nitro = Math.max(0, car.nitro - spec.nitroDrain * dt);
  } else {
    car.nitro = Math.min(spec.nitroCap, car.nitro + 2.6 * dt);
  }

  const padBonus = car.boostTimer > 0 ? 16 : 0;
  const nitroBonus = car.nitroActive ? spec.nitroPower : 0;
  const surfaceSpeedMult = car.offroad ? 0.68 : 1.0;
  const topSpeed = (spec.maxSpeed * skillScale + nitroBonus + padBonus) * surfaceSpeedMult;

  // Steering response (smoothly scales with speed, flips in reverse)
  const steerFactor = Math.min(1, Math.abs(fwd) / 11);
  const revFlip = fwd < -1 ? -1 : 1;
  car.steer += (input.steer - car.steer) * Math.min(1, dt * 11);
  const driftTurnMult = car.drifting ? 1.15 : 1.0;
  // Positive steer = turn right (+yaw in right-handed XZ with forward=(cos,sin))
  car.yaw = normalizeAngle(car.yaw + car.steer * spec.turnRate * driftTurnMult * steerFactor * revFlip * dt);

  // Longitudinal accel / brake
  const accelRate = spec.accel * (car.nitroActive ? 1.48 : 1.0) * (car.boostTimer > 0 ? 1.5 : 1.0) * (car.offroad ? 0.72 : 1.0);
  if (input.throttle > 0) {
    fwd += accelRate * input.throttle * dt;
  }
  car.braking = input.brake > 0 && fwd > 1.5;
  if (input.brake > 0) {
    if (fwd > 2) fwd -= 48 * input.brake * dt;
    else fwd -= 18 * input.brake * dt;
  }

  // Rolling drag & slope gravity feel
  const hitBefore = track.findNearest(car.x, car.z, car.trackIndex);
  const slopeAssist = -hitBefore.point.ty * 14; // Downhill accelerates, uphill pulls slightly!
  fwd += slopeAssist * dt;

  if (input.throttle <= 0 && input.brake <= 0) {
    fwd *= Math.exp(-(car.offroad ? 2.4 : 0.72) * dt);
  }
  if (fwd > topSpeed) {
    fwd += (topSpeed - fwd) * Math.min(1, dt * 4.2);
  }
  if (fwd < -16) fwd = -16;

  // Drift detection & lateral grip
  const wasDrifting = car.drifting;
  const hardTurn = Math.abs(car.steer) > 0.45 && fwd > 20;
  const highSlip = Math.abs(lat) > 5.8 && fwd > 14;
  car.drifting = (hardTurn || highSlip) && !car.offroad;

  const grip = car.offroad ? 3.2 : car.drifting ? spec.driftGrip : spec.grip;
  if (car.drifting && Math.abs(car.steer) > 0.2) {
    lat -= car.steer * Math.min(1, fwd / 38) * 14.5 * dt;
  }
  lat *= Math.exp(-grip * dt);

  car.driftIntensity = Math.min(1, Math.abs(lat) / 14);
  if (car.drifting && car.driftIntensity > 0.18) {
    car.nitro = Math.min(spec.nitroCap, car.nitro + (14 + car.driftIntensity * 22) * dt);
    if (car.isPlayer) {
      car.activeDriftPoints += (45 + car.driftIntensity * 120) * dt;
    }
  } else if (wasDrifting && car.activeDriftPoints > 35) {
    car.driftScore += Math.round(car.activeDriftPoints);
    onDriftEnd?.(car, Math.round(car.activeDriftPoints));
    car.activeDriftPoints = 0;
  }

  // Recombine velocity
  const nfx = Math.cos(car.yaw);
  const nfz = Math.sin(car.yaw);
  const nrx = -nfz;
  const nrz = nfx;

  car.vx = nfx * fwd + nrx * lat;
  car.vz = nfz * fwd + nrz * lat;
  car.x += car.vx * dt;
  car.z += car.vz * dt;
  car.forwardSpeed = fwd;
  car.lateralSpeed = lat;
  car.speed = Math.hypot(car.vx, car.vz);

  // Sample exact 3D road surface so car NEVER floats or sinks!
  const hit = track.findNearest(car.x, car.z, car.trackIndex);
  const p = hit.point;
  car.y = hit.surfaceY;
  car.upX += (p.ux - car.upX) * Math.min(1, dt * 12);
  car.upY += (p.uy - car.upY) * Math.min(1, dt * 12);
  car.upZ += (p.uz - car.upZ) * Math.min(1, dt * 12);

  car.offroad = hit.dist > track.halfRoad + 0.6;

  // Weight transfer pitch & roll + suspension bounce
  const longAccel = (fwd - car.prevForwardSpeed) / Math.max(0.008, dt);
  car.prevForwardSpeed = fwd;
  const targetPitch = Math.max(-0.085, Math.min(0.085, -longAccel * 0.0018));
  const targetRoll = Math.max(-0.12, Math.min(0.12, -car.steer * Math.min(1, fwd / 38) * 0.085));
  car.pitch += (targetPitch - car.pitch) * Math.min(1, dt * 9);
  car.roll += (targetRoll - car.roll) * Math.min(1, dt * 9);

  const roadBump = car.offroad ? Math.sin(raceTime * 34 + car.id) * 0.09 : Math.sin(raceTime * 14 + car.id) * 0.014 * Math.min(1, car.speed / 40);
  car.suspOffset += (roadBump - car.suspOffset) * Math.min(1, dt * 16);

  // Hard barrier wall clamp & bounce
  const maxDist = track.wallRadius - car.radius * 0.65;
  if (hit.dist > maxDist) {
    const dx = car.x - p.x;
    const dz = car.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d;
    const nz = dz / d;
    car.x = p.x + nx * maxDist;
    car.z = p.z + nz * maxDist;

    const vn = car.vx * nx + car.vz * nz;
    if (vn > 0) {
      car.vx -= 1.45 * vn * nx;
      car.vz -= 1.45 * vn * nz;
      car.vx *= 0.85;
      car.vz *= 0.85;
      if (vn > 7) {
        onWallHit?.(car, Math.min(1, vn / 24));
      }
    }
  }

  // Boost pad detection
  if (car.padCooldown <= 0) {
    for (const pad of track.boostPads) {
      const d = Math.hypot(car.x - pad.x, car.z - pad.z);
      if (d < pad.radius) {
        car.boostTimer = 0.9;
        car.padCooldown = 0.7;
        car.nitro = Math.min(spec.nitroCap, car.nitro + 20);
        onBoost?.(car);
        break;
      }
    }
  }

  // Wrong-way check
  const dot = nfx * p.tx + nfz * p.tz;
  car.wrongWay = fwd > 6 && dot < -0.35;

  // Lap & checkpoint validation
  const n = track.points.length;
  car.lastTrackIndex = car.trackIndex;
  car.trackIndex = hit.index;

  const frac = car.trackIndex / n;
  const sector = Math.floor(frac * 4);
  if (sector === car.maxSector + 1) {
    car.maxSector = sector;
  } else if (sector === 2 && car.maxSector === 0 && car.lap >= 1) {
    car.maxSector = 2;
  }

  if (car.lastTrackIndex > n * 0.82 && car.trackIndex < n * 0.18 && car.maxSector >= 2) {
    const lapTime = raceTime - car.lapStartTime;
    if (lapTime > 4) {
      if (car.bestLap === null || lapTime < car.bestLap) {
        car.bestLap = lapTime;
      }
      car.lapStartTime = raceTime;
      car.maxSector = 0;

      if (car.lap >= track.laps && !car.finished) {
        car.finished = true;
        car.finishTime = raceTime;
        onFinish?.(car);
      } else {
        car.lap += 1;
        onLap?.(car, car.lap === track.laps);
      }
    }
  }

  const effectiveFrac = (car.maxSector === 0 && frac > 0.8) ? frac - 1 : frac;
  car.totalProgress = (car.lap - 1) + effectiveFrac;
}

export function resolveVehicleCollisions(cars, onBump) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      const minDist = a.radius + b.radius;
      if (dist > 0 && dist < minDist) {
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = (minDist - dist) * 0.52;
        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velN = rvx * nx + rvz * nz;
        if (velN < 0) {
          const imp = -velN * 0.72;
          a.vx -= imp * nx;
          a.vz -= imp * nz;
          b.vx += imp * nx;
          b.vz += imp * nz;
          const strength = Math.min(1, imp / 16);
          if (strength > 0.14) onBump?.(a, b, strength);
        }
      }
    }
  }
}
