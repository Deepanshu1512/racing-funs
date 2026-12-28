// Closed 3D Catmull-Rom spline with elevation, banking, orthonormal frames, and fast surface queries.
// Single source of truth for BOTH 3D road extrusion AND 3D vehicle physics!

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

export class SplineTrack3D {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.laps = def.laps;
    this.roadWidth = def.roadWidth;
    this.halfRoad = def.roadWidth * 0.5;
    this.shoulderWidth = def.shoulderWidth;
    this.wallRadius = this.halfRoad + this.shoulderWidth;
    this.night = !!def.night;
    this.theme = def.theme;

    this.points = [];
    this.totalLength = 0;
    this.boostPads = [];
    this.bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };

    this._build();
  }

  _build() {
    // Scale all circuits ~1.85x longer in XZ for grand-prix length straights & high-speed sweeping curves
    const LENGTH_SCALE = 1.85;
    const cp = this.def.controlPoints.map((p) => [p[0] * LENGTH_SCALE, p[1], p[2] * LENGTH_SCALE, p[3] || 0]);
    const n = cp.length;
    const samplesPerSeg = 36;
    const raw = [];

    for (let i = 0; i < n; i++) {
      const p0 = cp[(i - 1 + n) % n];
      const p1 = cp[i];
      const p2 = cp[(i + 1) % n];
      const p3 = cp[(i + 2) % n];
      for (let j = 0; j < samplesPerSeg; j++) {
        const t = j / samplesPerSeg;
        raw.push({
          x: catmull(p0[0], p1[0], p2[0], p3[0], t),
          y: catmull(p0[1], p1[1], p2[1], p3[1], t),
          z: catmull(p0[2], p1[2], p2[2], p3[2], t),
          bank: catmull(p0[3] || 0, p1[3] || 0, p2[3] || 0, p3[3] || 0, t),
        });
      }
    }

    const total = raw.length;
    let dist = 0;

    for (let i = 0; i < total; i++) {
      const prev = raw[(i - 1 + total) % total];
      const curr = raw[i];
      const next = raw[(i + 1) % total];

      if (i > 0) {
        dist += Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z);
      }

      // 3D Tangent
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      let tz = next.z - prev.z;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      // Strictly right-handed orthonormal frame with +Y always pointing UP toward the sky:
      // right = normalize(worldUp × tangent) = (tz, 0, -tx)
      let rx = tz;
      let ry = 0;
      let rz = -tx;
      const rLen = Math.hypot(rx, rz) || 1;
      rx /= rLen;
      rz /= rLen;

      // Apply subtle banking around tangent
      const bank = curr.bank;
      const cosB = Math.cos(bank);
      const sinB = Math.sin(bank);
      // Base up = tangent × right (strictly points upward +Y)
      let ux = ty * rz - tz * ry;
      let uy = tz * rx - tx * rz;
      let uz = tx * ry - ty * rx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;

      const brx = rx * cosB + ux * sinB;
      const bry = ry * cosB + uy * sinB;
      const brz = rz * cosB + uz * sinB;

      const bux = ux * cosB - rx * sinB;
      const buy = uy * cosB - ry * sinB;
      const buz = uz * cosB - rz * sinB;

      // Horizontal yaw for minimap & initial heading (atan2(tz, tx))
      const yaw = Math.atan2(tz, tx);

      // Horizontal curvature for AI braking & apex chevrons
      const pA = raw[(i - 5 + total) % total];
      const pB = raw[(i + 5) % total];
      const v1x = curr.x - pA.x;
      const v1z = curr.z - pA.z;
      const v2x = pB.x - curr.x;
      const v2z = pB.z - curr.z;
      const l1 = Math.hypot(v1x, v1z) || 1;
      const l2 = Math.hypot(v2x, v2z) || 1;
      const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1z * v2z) / (l1 * l2)));
      const curvature = Math.acos(dot);
      const crossY = v1x * v2z - v1z * v2x;

      if (curr.x < this.bounds.minX) this.bounds.minX = curr.x;
      if (curr.x > this.bounds.maxX) this.bounds.maxX = curr.x;
      if (curr.z < this.bounds.minZ) this.bounds.minZ = curr.z;
      if (curr.z > this.bounds.maxZ) this.bounds.maxZ = curr.z;

      this.points.push({
        index: i,
        x: curr.x,
        y: curr.y,
        z: curr.z,
        tx, ty, tz,
        rx: brx, ry: bry, rz: brz,
        ux: bux, uy: buy, uz: buz,
        yaw,
        bank,
        s: dist,
        curvature,
        turnSign: crossY >= 0 ? 1 : -1,
      });
    }

    const last = raw[total - 1];
    const first = raw[0];
    this.totalLength = dist + Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);

    // Boost pads along track
    this.def.boostPadFractions.forEach((frac, i) => {
      const idx = Math.floor(frac * total) % total;
      const p = this.points[idx];
      const lat = (i % 2 === 0 ? -1 : 1) * this.halfRoad * 0.3;
      this.boostPads.push({
        index: idx,
        x: p.x + p.rx * lat,
        y: p.y + p.ry * lat,
        z: p.z + p.rz * lat,
        lateral: lat,
        point: p,
        radius: 4.8,
      });
    });
  }

  // Fast closest-point query in XZ plane (with optional hint index for O(1) per-frame physics)
  findNearest(x, z, hintIndex = null) {
    const pts = this.points;
    const n = pts.length;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== null) {
      const win = 26;
      for (let off = -win; off <= win; off++) {
        const i = (hintIndex + off + n) % n;
        const dx = x - pts[i].x;
        const dz = z - pts[i].z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
      if (bestDistSq < this.wallRadius * this.wallRadius * 3.5) {
        return this._makeHit(bestIdx, x, z, Math.sqrt(bestDistSq));
      }
    }

    for (let i = 0; i < n; i++) {
      const dx = x - pts[i].x;
      const dz = z - pts[i].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
    return this._makeHit(bestIdx, x, z, Math.sqrt(bestDistSq));
  }

  _makeHit(idx, x, z, dist) {
    const p = this.points[idx];
    const dx = x - p.x;
    const dz = z - p.z;
    // Signed lateral offset along right vector in XZ
    const lat = dx * p.rx + dz * p.rz;
    const surfaceY = p.y + p.ry * lat;
    return {
      index: idx,
      point: p,
      dist,
      lateral: lat,
      surfaceY,
    };
  }

  getSpawnState(gridSlot) {
    const n = this.points.length;
    const idx = (n - 5 - gridSlot * 4) % n;
    const p = this.points[idx];
    const lat = (gridSlot % 2 === 0 ? -1 : 1) * (this.halfRoad * 0.34);
    return {
      x: p.x + p.rx * lat,
      y: p.y + p.ry * lat,
      z: p.z + p.rz * lat,
      yaw: p.yaw,
      trackIndex: idx,
      point: p,
    };
  }
}
