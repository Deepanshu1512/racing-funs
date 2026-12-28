// Racing-line AI controller with lookahead, corner braking, boost seeking & gentle rubber-banding.
import { normalizeAngle } from './vehiclePhysics.js';

export function computeAIInput(car, track, playerCar, raceTime, dt) {
  const pts = track.points;
  const n = pts.length;

  car.aiLaneTimer -= dt;
  if (car.aiLaneTimer <= 0) {
    car.aiLaneTimer = 3.2 + Math.random() * 4.2;
    car.laneOffset = (Math.random() - 0.5) * track.halfRoad * 0.9;
  }

  const lookSteps = Math.round(7 + Math.min(12, Math.abs(car.speed) * 0.2));
  const tp = pts[(car.trackIndex + lookSteps) % n];

  let targetX = tp.x + tp.rx * car.laneOffset;
  let targetZ = tp.z + tp.rz * car.laneOffset;

  // Seek nearby boost pads ahead
  for (const pad of track.boostPads) {
    const dx = pad.x - car.x;
    const dz = pad.z - car.z;
    const d = Math.hypot(dx, dz);
    if (d < 28 && d > 3) {
      const ang = Math.atan2(dz, dx);
      if (Math.abs(normalizeAngle(ang - car.yaw)) < 0.42) {
        targetX = pad.x;
        targetZ = pad.z;
        break;
      }
    }
  }

  const desiredYaw = Math.atan2(targetZ - car.z, targetX - car.x);
  const diff = normalizeAngle(desiredYaw - car.yaw);
  const steer = Math.max(-1, Math.min(1, diff * 2.5));

  let maxCurv = 0;
  for (let k = 3; k <= 14; k++) {
    const c = pts[(car.trackIndex + k) % n].curvature;
    if (c > maxCurv) maxCurv = c;
  }

  let rubberFactor = 1.0;
  if (playerCar && playerCar.isPlayer && !car.isPlayer && raceTime > 3) {
    const gap = playerCar.totalProgress - car.totalProgress;
    if (gap > 0.14) rubberFactor = 1.06;
    else if (gap > 0.06) rubberFactor = 1.03;
    else if (gap < -0.18) rubberFactor = 0.91;
    else if (gap < -0.09) rubberFactor = 0.95;
  }

  const targetCorner = maxCurv > 0.44 ? 0.64 : maxCurv > 0.28 ? 0.79 : 1.0;
  const speedRatio = Math.max(0.1, car.speed / (car.spec.maxSpeed * car.aiSkill * rubberFactor));

  let throttle = 1;
  let brake = 0;
  if (speedRatio > targetCorner + 0.08 && Math.abs(diff) > 0.28) {
    throttle = 0.2;
    brake = 0.6;
  }

  const straight = Math.abs(diff) < 0.16 && maxCurv < 0.22;
  const nitro = straight && car.nitro > 48 && car.speed > car.spec.maxSpeed * 0.55;

  return { throttle, brake, steer, nitro, rubberFactor };
}
