// Arcade drift physics, AI controller, collisions, and lap/checkpoint tracking.

export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createRacer({ id, name, spec, spawn, isPlayer = false, playerIndex = 0, aiSkill = 0.92, laneOffset = 0 }) {
  return {
    id,
    name,
    isPlayer,
    playerIndex,
    spec,
    color: spec.color,
    accent: spec.accent || '#ffffff',
    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    angle: spawn.angle,
    speed: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    steer: 0,
    braking: false,
    drifting: false,
    driftIntensity: 0,
    nitro: spec.nitroCap * 0.65,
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

    // Skid mark memory
    prevRearL: null,
    prevRearR: null,

    // Visual radius for collision
    radius: 20,
    hitFlash: 0,
  };
}

export function computeAIInput(car, track, playerCar, raceTime, dt) {
  const pts = track.points;
  const n = pts.length;

  car.aiLaneTimer -= dt;
  if (car.aiLaneTimer <= 0) {
    car.aiLaneTimer = 3.5 + Math.random() * 4.5;
    car.laneOffset = (Math.random() - 0.5) * track.halfRoad * 0.95;
  }

  // Lookahead scales with speed
  const lookSteps = Math.round(7 + Math.min(11, Math.abs(car.speed) / 55));
  let targetIdx = (car.trackIndex + lookSteps) % n;
  const tp = pts[targetIdx];

  let targetX = tp.x + tp.nx * car.laneOffset;
  let targetY = tp.y + tp.ny * car.laneOffset;

  // Slightly steer toward nearby boost pads ahead
  for (const pad of track.boostPads) {
    const dx = pad.x - car.x;
    const dy = pad.y - car.y;
    const d = Math.hypot(dx, dy);
    if (d < 260 && d > 25) {
      const angToPad = Math.atan2(dy, dx);
      if (Math.abs(normalizeAngle(angToPad - car.angle)) < 0.45) {
        targetX = pad.x;
        targetY = pad.y;
        break;
      }
    }
  }

  const desiredAngle = Math.atan2(targetY - car.y, targetX - car.x);
  const diff = normalizeAngle(desiredAngle - car.angle);
  const steer = Math.max(-1, Math.min(1, diff * 2.7));

  // Corner preview for braking
  let maxCurv = 0;
  for (let k = 3; k <= 14; k++) {
    const c = pts[(car.trackIndex + k) % n].curvature;
    if (c > maxCurv) maxCurv = c;
  }

  // Subtle rubber-banding relative to player (keeps pack exciting)
  let rubberFactor = 1.0;
  if (playerCar && playerCar.isPlayer && !car.isPlayer && raceTime > 2.5) {
    const gap = playerCar.totalProgress - car.totalProgress;
    if (gap > 0.14) rubberFactor = 1.06;
    else if (gap > 0.06) rubberFactor = 1.03;
    else if (gap < -0.18) rubberFactor = 0.91;
    else if (gap < -0.09) rubberFactor = 0.95;
  }

  const targetCornerSpeed = maxCurv > 0.45 ? 0.62 : maxCurv > 0.28 ? 0.78 : 1.0;
  const speedRatio = Math.max(0.1, car.speed / (car.spec.maxSpeed * car.aiSkill * rubberFactor));

  let throttle = 1;
  let brake = 0;
  if (speedRatio > targetCornerSpeed + 0.08 && Math.abs(diff) > 0.28) {
    throttle = 0.25;
    brake = 0.65;
  }

  // AI uses nitro on straightaways
  const straightEnough = Math.abs(diff) < 0.16 && maxCurv < 0.22;
  const nitro = straightEnough && car.nitro > 45 && car.speed > car.spec.maxSpeed * 0.55;

  return { throttle, brake, steer, nitro, rubberFactor };
}

export function stepCarPhysics(car, input, track, dt, raceTime, callbacks = {}) {
  const { onBoost, onWallHit, onLap, onFinish, onParticle } = callbacks;
  const spec = car.spec;

  if (car.padCooldown > 0) car.padCooldown -= dt;
  if (car.boostTimer > 0) car.boostTimer -= dt;
  if (car.hitFlash > 0) car.hitFlash = Math.max(0, car.hitFlash - dt * 4);

  const forwardX = Math.cos(car.angle);
  const forwardY = Math.sin(car.angle);
  const rightX = -forwardY;
  const rightY = forwardX;

  let fwd = car.vx * forwardX + car.vy * forwardY;
  let lat = car.vx * rightX + car.vy * rightY;

  const skillScale = car.isPlayer ? 1.0 : (car.aiSkill * (input.rubberFactor || 1.0));
  const wantNitro = !!input.nitro && car.nitro > 2 && input.throttle > 0;
  car.nitroActive = wantNitro;

  if (car.nitroActive) {
    car.nitro = Math.max(0, car.nitro - spec.nitroDrain * dt);
  } else {
    // Gentle passive trickling refill
    car.nitro = Math.min(spec.nitroCap, car.nitro + 2.4 * dt);
  }

  // Boost pad bonus
  const padBonus = car.boostTimer > 0 ? 190 : 0;
  const nitroBonus = car.nitroActive ? spec.nitroPower : 0;
  const topSpeed = (spec.maxSpeed * skillScale + nitroBonus + padBonus) * (car.offroad ? 0.68 : 1.0);

  // Steering (scales smoothly with speed)
  const steerFactor = Math.min(1, Math.abs(fwd) / 140);
  const reverseFlip = fwd < -10 ? -1 : 1;
  car.steer = input.steer;
  const driftTurnBoost = car.drifting ? 1.16 : 1.0;
  car.angle = normalizeAngle(car.angle + input.steer * spec.turnRate * driftTurnBoost * steerFactor * reverseFlip * dt);

  // Acceleration & Braking
  const accelRate = spec.accel * (car.nitroActive ? 1.48 : 1.0) * (car.boostTimer > 0 ? 1.55 : 1.0) * (car.offroad ? 0.72 : 1.0);
  if (input.throttle > 0) {
    fwd += accelRate * input.throttle * dt;
  }
  car.braking = input.brake > 0 && fwd > 20;
  if (input.brake > 0) {
    if (fwd > 25) {
      fwd -= 680 * input.brake * dt;
    } else {
      fwd -= 240 * input.brake * dt;
    }
  }

  // Natural rolling drag
  const drag = car.offroad ? 2.15 : 0.78;
  if (input.throttle <= 0 && input.brake <= 0) {
    fwd *= Math.exp(-drag * dt);
  }
  if (fwd > topSpeed) {
    fwd += (topSpeed - fwd) * Math.min(1, dt * 4.5);
  }
  if (fwd < -190) fwd = -190;

  // Drift detection & lateral grip
  const turningHard = Math.abs(input.steer) > 0.55 && fwd > 240;
  const highSlip = Math.abs(lat) > 78 && fwd > 170;
  car.drifting = (turningHard || highSlip) && !car.offroad;

  const grip = car.offroad ? 3.1 : car.drifting ? spec.driftGrip : spec.grip;
  // Kick tail out slightly during hard turn for satisfying arcade drift
  if (car.drifting && Math.abs(input.steer) > 0.25) {
    lat -= input.steer * Math.min(1, fwd / 480) * 140 * dt;
  }
  lat *= Math.exp(-grip * dt);

  car.driftIntensity = Math.min(1, Math.abs(lat) / 180);
  if (car.drifting && car.driftIntensity > 0.22) {
    // Reward drifting with nitro charge!
    car.nitro = Math.min(spec.nitroCap, car.nitro + (14 + car.driftIntensity * 22) * dt);
  }

  // Recombine velocity with updated heading
  const newFwdX = Math.cos(car.angle);
  const newFwdY = Math.sin(car.angle);
  const newRightX = -newFwdY;
  const newRightY = newFwdX;

  car.vx = newFwdX * fwd + newRightX * lat;
  car.vy = newFwdY * fwd + newRightY * lat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.forwardSpeed = fwd;
  car.lateralSpeed = lat;
  car.speed = Math.hypot(car.vx, car.vy);

  // Nearest spline point for offroad, wall bounce, and progress tracking
  const nearest = track.findNearestPoint(car.x, car.y, car.trackIndex);
  const p = nearest.point;
  car.offroad = nearest.dist > track.halfRoad + 8;

  // Hard barrier wall clamp & bounce
  const maxDist = track.wallRadius - car.radius * 0.55;
  if (nearest.dist > maxDist) {
    const dx = car.x - p.x;
    const dy = car.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = dx / d;
    const ny = dy / d;
    car.x = p.x + nx * maxDist;
    car.y = p.y + ny * maxDist;

    const vn = car.vx * nx + car.vy * ny;
    if (vn > 0) {
      const impact = vn;
      car.vx -= 1.45 * vn * nx;
      car.vy -= 1.45 * vn * ny;
      car.vx *= 0.86;
      car.vy *= 0.86;
      if (impact > 90) {
        car.hitFlash = Math.min(1, impact / 240);
        onWallHit?.(car, Math.min(1, impact / 280));
        // Sparks
        if (onParticle) {
          for (let k = 0; k < 5; k++) {
            onParticle({
              x: car.x + nx * 12,
              y: car.y + ny * 12,
              vx: -nx * (80 + Math.random() * 140) + (Math.random() - 0.5) * 140,
              vy: -ny * (80 + Math.random() * 140) + (Math.random() - 0.5) * 140,
              life: 0.22 + Math.random() * 0.16,
              maxLife: 0.38,
              size: 2.5 + Math.random() * 2,
              color: '#fde047',
              kind: 'spark',
            });
          }
        }
      }
    }
  }

  // Boost pad detection
  if (car.padCooldown <= 0) {
    for (const pad of track.boostPads) {
      const d = Math.hypot(car.x - pad.x, car.y - pad.y);
      if (d < pad.radius) {
        car.boostTimer = 0.85;
        car.padCooldown = 0.7;
        car.nitro = Math.min(spec.nitroCap, car.nitro + 18);
        onBoost?.(car);
        break;
      }
    }
  }

  // Wrong-way detection
  const headingDot = Math.cos(car.angle) * p.tx + Math.sin(car.angle) * p.ty;
  car.wrongWay = fwd > 60 && headingDot < -0.35;

  // Lap & checkpoint tracking
  const n = track.points.length;
  car.lastTrackIndex = car.trackIndex;
  car.trackIndex = nearest.index;

  const frac = car.trackIndex / n;
  const sector = Math.floor(frac * 4); // 0,1,2,3
  if (sector === car.maxSector + 1) {
    car.maxSector = sector;
  } else if (sector === 2 && car.maxSector === 0 && car.lap >= 1) {
    // Allow minor missed check if racing cleanly
    car.maxSector = 2;
  }

  // Crossing start/finish line forward (from high index to low index)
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

  // Smooth continuous race progress metric
  const effectiveFrac = (car.maxSector === 0 && frac > 0.8) ? frac - 1 : frac;
  car.totalProgress = (car.lap - 1) + effectiveFrac;

  // Rear wheel positions for skid marks & smoke
  const rearDist = -17;
  const halfAxle = 10;
  const rearLX = car.x + newFwdX * rearDist - newRightX * halfAxle;
  const rearLY = car.y + newFwdY * rearDist - newRightY * halfAxle;
  const rearRX = car.x + newFwdX * rearDist + newRightX * halfAxle;
  const rearRY = car.y + newFwdY * rearDist + newRightY * halfAxle;

  if ((car.drifting && car.driftIntensity > 0.18) || car.offroad) {
    const skidColor = car.offroad ? (track.def.propType === 'canyon' ? '#6b2f16' : '#947e50') : '#0f172a';
    const skidAlpha = car.offroad ? 0.2 : Math.min(0.36, 0.14 + car.driftIntensity * 0.24);
    if (car.prevRearL && Math.hypot(rearLX - car.prevRearL.x, rearLY - car.prevRearL.y) < 40) {
      track.addSkidSegment(car.prevRearL.x, car.prevRearL.y, rearLX, rearLY, skidAlpha, skidColor, car.offroad ? 7 : 5);
      track.addSkidSegment(car.prevRearR.x, car.prevRearR.y, rearRX, rearRY, skidAlpha, skidColor, car.offroad ? 7 : 5);
    }
    if (onParticle && Math.random() < 0.72) {
      const dustColor = car.offroad
        ? (track.def.propType === 'canyon' ? '#d98a5f' : '#e5d4a6')
        : 'rgba(241,245,249,0.75)';
      onParticle({
        x: (Math.random() < 0.5 ? rearLX : rearRX) + (Math.random() - 0.5) * 6,
        y: (Math.random() < 0.5 ? rearLY : rearRY) + (Math.random() - 0.5) * 6,
        vx: -car.vx * 0.08 + (Math.random() - 0.5) * 32,
        vy: -car.vy * 0.08 + (Math.random() - 0.5) * 32,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        size: car.offroad ? 7 + Math.random() * 6 : 6 + Math.random() * 5,
        color: dustColor,
        kind: 'smoke',
      });
    }
  }
  car.prevRearL = { x: rearLX, y: rearLY };
  car.prevRearR = { x: rearRX, y: rearRY };

  // Nitro / boost exhaust flames
  if (onParticle && (car.nitroActive || car.boostTimer > 0)) {
    const flameX = car.x - newFwdX * 24;
    const flameY = car.y - newFwdY * 24;
    onParticle({
      x: flameX + (Math.random() - 0.5) * 8,
      y: flameY + (Math.random() - 0.5) * 8,
      vx: -newFwdX * (160 + Math.random() * 90) + (Math.random() - 0.5) * 40,
      vy: -newFwdY * (160 + Math.random() * 90) + (Math.random() - 0.5) * 40,
      life: 0.14 + Math.random() * 0.08,
      maxLife: 0.22,
      size: 6 + Math.random() * 4,
      color: car.boostTimer > 0 ? '#ffb703' : '#00e5ff',
      kind: 'flame',
    });
  }
}

export function resolveCarCollisions(cars, onBump, onParticle) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius - 2;
      if (dist > 0 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.52;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal < 0) {
          const impulse = -velAlongNormal * 0.72;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;

          const strength = Math.min(1, impulse / 180);
          if (strength > 0.15) {
            onBump?.(a, b, strength);
            if (onParticle) {
              const cx = (a.x + b.x) * 0.5;
              const cy = (a.y + b.y) * 0.5;
              for (let k = 0; k < 4; k++) {
                onParticle({
                  x: cx,
                  y: cy,
                  vx: (Math.random() - 0.5) * 200,
                  vy: (Math.random() - 0.5) * 200,
                  life: 0.18 + Math.random() * 0.12,
                  maxLife: 0.3,
                  size: 2.5 + Math.random() * 2,
                  color: '#fde047',
                  kind: 'spark',
                });
              }
            }
          }
        }
      }
    }
  }
}
