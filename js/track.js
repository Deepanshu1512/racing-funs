// Closed Catmull-Rom spline track builder with pre-rendered offscreen background cache.

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (
      (2 * p1.x) +
      (-p0.x + p2.x) * t +
      (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
      (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3
    ),
    y: 0.5 * (
      (2 * p1.y) +
      (-p0.y + p2.y) * t +
      (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
      (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3
    ),
  };
}

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export class Track {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.laps = def.laps;
    this.worldWidth = def.worldWidth;
    this.worldHeight = def.worldHeight;
    this.roadWidth = def.roadWidth;
    this.halfRoad = def.roadWidth / 2;
    this.shoulderWidth = def.shoulderWidth;
    this.wallRadius = this.halfRoad + this.shoulderWidth;
    this.theme = def.theme;
    this.night = !!def.night;

    this.points = [];
    this.totalLength = 0;
    this.boostPads = [];
    this.props = [];
    this.lamps = [];
    this.spectators = [];
    this.flags = [];

    this._buildSpline();
    this._buildBoostPads();
    this._buildProps();

    // Offscreen caches for fast rendering
    this.cacheScale = 0.6;
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = Math.round(this.worldWidth * this.cacheScale);
    this.bgCanvas.height = Math.round(this.worldHeight * this.cacheScale);
    this.skidCanvas = document.createElement('canvas');
    this.skidCanvas.width = Math.round(this.worldWidth * this.cacheScale);
    this.skidCanvas.height = Math.round(this.worldHeight * this.cacheScale);
    this.skidCtx = this.skidCanvas.getContext('2d');

    this._renderStaticTrack();
  }

  clearSkids() {
    this.skidCtx.clearRect(0, 0, this.skidCanvas.width, this.skidCanvas.height);
  }

  addSkidSegment(x1, y1, x2, y2, alpha = 0.28, color = '#111827', width = 5) {
    const s = this.cacheScale;
    const ctx = this.skidCtx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1 * s, y1 * s);
    ctx.lineTo(x2 * s, y2 * s);
    ctx.stroke();
    ctx.restore();
  }

  _buildSpline() {
    const cp = this.def.controlPoints;
    const n = cp.length;
    const samplesPerSeg = 26;
    const raw = [];
    for (let i = 0; i < n; i++) {
      const p0 = cp[(i - 1 + n) % n];
      const p1 = cp[i];
      const p2 = cp[(i + 1) % n];
      const p3 = cp[(i + 2) % n];
      for (let j = 0; j < samplesPerSeg; j++) {
        raw.push(catmullRom(p0, p1, p2, p3, j / samplesPerSeg));
      }
    }

    // Compute cumulative arc lengths, tangents, normals, and curvature
    const total = raw.length;
    let dist = 0;
    for (let i = 0; i < total; i++) {
      const prev = raw[(i - 1 + total) % total];
      const curr = raw[i];
      const next = raw[(i + 1) % total];
      if (i > 0) {
        dist += Math.hypot(curr.x - prev.x, curr.y - prev.y);
      }
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const dx = tx / len;
      const dy = ty / len;
      const nx = -dy;
      const ny = dx;

      // Curvature estimate for AI braking
      const pA = raw[(i - 4 + total) % total];
      const pB = raw[(i + 4) % total];
      const v1x = curr.x - pA.x;
      const v1y = curr.y - pA.y;
      const v2x = pB.x - curr.x;
      const v2y = pB.y - curr.y;
      const l1 = Math.hypot(v1x, v1y) || 1;
      const l2 = Math.hypot(v2x, v2y) || 1;
      const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
      const curvature = Math.acos(dot);

      this.points.push({
        index: i,
        x: curr.x,
        y: curr.y,
        tx: dx,
        ty: dy,
        nx,
        ny,
        angle: Math.atan2(dy, dx),
        s: dist,
        curvature,
      });
    }
    const last = raw[total - 1];
    const first = raw[0];
    this.totalLength = dist + Math.hypot(first.x - last.x, first.y - last.y);
  }

  _buildBoostPads() {
    const total = this.points.length;
    this.def.boostPadFractions.forEach((frac, i) => {
      const idx = Math.floor(frac * total) % total;
      const p = this.points[idx];
      const lateral = (i % 2 === 0 ? -1 : 1) * this.halfRoad * 0.28;
      this.boostPads.push({
        x: p.x + p.nx * lateral,
        y: p.y + p.ny * lateral,
        angle: p.angle,
        width: 48,
        length: 92,
        radius: 52,
      });
    });
  }

  _buildProps() {
    const rand = seededRandom(this.def.id.length * 1337 + this.def.worldWidth);
    const total = this.points.length;

    // Lamp posts on night track (and grandstands near start/finish)
    for (let i = 0; i < total; i += 10) {
      const p = this.points[i];
      if (this.night) {
        const side = (i / 10) % 2 === 0 ? 1 : -1;
        this.lamps.push({
          x: p.x + p.nx * side * (this.wallRadius + 24),
          y: p.y + p.ny * side * (this.wallRadius + 24),
          color: this.def.propType === 'volcano'
            ? (side > 0 ? '#f97316' : '#facc15')
            : (side > 0 ? '#00e5ff' : '#ec4899'),
        });
      }
    }

    // Grandstand along start/finish straight
    const start = this.points[0];
    this.props.push({
      type: 'grandstand',
      x: start.x + start.nx * (this.wallRadius + 90),
      y: start.y + start.ny * (this.wallRadius + 90),
      angle: start.angle,
    });
    // Opposite pit wall grandstand / banners near start straight
    this.props.push({
      type: 'grandstand',
      x: start.x - start.nx * (this.wallRadius + 90),
      y: start.y - start.ny * (this.wallRadius + 90),
      angle: start.angle + Math.PI,
    });

    // Line both sides of the track with lively spectator crowds & fluttering flags
    const jerseyColors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7', '#ec4899', '#f8fafc'];
    const skinTones = ['#f5d0b5', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
    for (let i = 0; i < total; i += 2) {
      const p = this.points[i];
      // Denser near start/finish and sharp corners; occasional clusters elsewhere
      const nearStart = i < 24 || i > total - 24;
      const isCorner = p.curvature > 0.24;
      if (!nearStart && !isCorner && rand() > 0.55) continue;

      for (const side of [-1, 1]) {
        if (!nearStart && rand() > 0.7) continue;
        const rows = nearStart ? 2 : 1;
        for (let r = 0; r < rows; r++) {
          const offset = this.wallRadius + 24 + r * 16 + (rand() - 0.5) * 6;
          const jitterT = (rand() - 0.5) * 14;
          const sx = p.x + p.nx * side * offset + p.tx * jitterT;
          const sy = p.y + p.ny * side * offset + p.ty * jitterT;
          // Ensure crowd never spills onto another segment of track
          const near = this.findNearestPoint(sx, sy);
          if (near.dist < this.wallRadius + 16) continue;
          this.spectators.push({
            x: sx,
            y: sy,
            shirt: jerseyColors[Math.floor(rand() * jerseyColors.length)],
            skin: skinTones[Math.floor(rand() * skinTones.length)],
            phase: rand() * Math.PI * 2,
            facing: Math.atan2(p.y - sy, p.x - sx),
          });
        }
        if (i % 14 === 0 && rand() > 0.3) {
          this.flags.push({
            x: p.x + p.nx * side * (this.wallRadius + 18),
            y: p.y + p.ny * side * (this.wallRadius + 18),
            color: side > 0 ? this.theme.kerbA : '#ffb703',
            phase: rand() * Math.PI * 2,
          });
        }
      }
    }

    // Scatter scenic props safely outside track walls
    const attempts = 210;
    for (let a = 0; a < attempts; a++) {
      const x = 90 + rand() * (this.worldWidth - 180);
      const y = 90 + rand() * (this.worldHeight - 180);
      const nearest = this.findNearestPoint(x, y);
      if (nearest.dist < this.wallRadius + 58) continue;

      if (this.def.propType === 'coast') {
        const r = rand();
        this.props.push({
          type: r < 0.72 ? 'palm' : r < 0.88 ? 'umbrella' : 'rock',
          x,
          y,
          scale: 0.8 + rand() * 0.65,
          angle: rand() * Math.PI * 2,
          color: ['#ff5e2b', '#ffb703', '#00e5ff', '#f43f5e'][Math.floor(rand() * 4)],
        });
      } else if (this.def.propType === 'canyon') {
        const r = rand();
        this.props.push({
          type: r < 0.45 ? 'mesa' : r < 0.8 ? 'cactus' : 'rock',
          x,
          y,
          scale: 0.75 + rand() * 0.9,
          angle: rand() * Math.PI * 2,
        });
      } else if (this.def.propType === 'alpine') {
        const r = rand();
        this.props.push({
          type: r < 0.78 ? 'pine' : 'rock',
          x,
          y,
          scale: 0.75 + rand() * 0.75,
          angle: rand() * Math.PI * 2,
        });
      } else if (this.def.propType === 'sakura') {
        const r = rand();
        this.props.push({
          type: r < 0.8 ? 'sakura' : 'rock',
          x,
          y,
          scale: 0.78 + rand() * 0.72,
          angle: rand() * Math.PI * 2,
        });
      } else if (this.def.propType === 'volcano') {
        const r = rand();
        this.props.push({
          type: r < 0.48 ? 'lava' : 'rock',
          x,
          y,
          scale: 0.7 + rand() * 0.95,
          angle: rand() * Math.PI * 2,
        });
      } else {
        const r = rand();
        this.props.push({
          type: r < 0.55 ? 'building' : 'container',
          x,
          y,
          scale: 0.8 + rand() * 0.85,
          angle: Math.floor(rand() * 2) * (Math.PI / 2),
          color: ['#00e5ff', '#ec4899', '#a855f7', '#38bdf8'][Math.floor(rand() * 4)],
        });
      }
    }
  }

  _traceCenterline(ctx) {
    const pts = this.points;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
  }

  _renderStaticTrack() {
    const ctx = this.bgCanvas.getContext('2d');
    const s = this.cacheScale;
    const t = this.theme;
    ctx.save();
    ctx.scale(s, s);

    // Base ground
    ctx.fillStyle = t.grassA;
    ctx.fillRect(0, 0, this.worldWidth, this.worldHeight);

    // Subtle striped terrain texture
    ctx.fillStyle = t.grassB;
    const stripe = 110;
    for (let x = -this.worldHeight; x < this.worldWidth + this.worldHeight; x += stripe * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + stripe, 0);
      ctx.lineTo(x + stripe - 360, this.worldHeight);
      ctx.lineTo(x - 360, this.worldHeight);
      ctx.closePath();
      ctx.fill();
    }

    // Coastline / Harbor water edge
    if (t.water) {
      ctx.fillStyle = t.waterDeep;
      ctx.fillRect(0, 0, this.worldWidth, 165);
      ctx.fillStyle = t.water;
      ctx.fillRect(0, 120, this.worldWidth, 110);
      if (this.def.propType === 'coast') {
        ctx.fillStyle = t.sand;
        ctx.beginPath();
        ctx.moveTo(0, 215);
        for (let x = 0; x <= this.worldWidth; x += 200) {
          ctx.lineTo(x, 225 + Math.sin(x * 0.004) * 32);
        }
        ctx.lineTo(this.worldWidth, 340);
        ctx.lineTo(0, 340);
        ctx.closePath();
        ctx.fill();
      }
      // Subtle foam line
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 220);
      for (let x = 0; x <= this.worldWidth; x += 160) {
        ctx.lineTo(x, 220 + Math.sin(x * 0.005) * 16);
      }
      ctx.stroke();
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Outer barrier shadow
    this._traceCenterline(ctx);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = this.wallRadius * 2 + 34;
    ctx.stroke();

    // Outer barrier wall rim
    this._traceCenterline(ctx);
    ctx.strokeStyle = t.barrierColor;
    ctx.lineWidth = this.wallRadius * 2 + 16;
    ctx.stroke();

    // Runoff shoulder / gravel trap
    this._traceCenterline(ctx);
    ctx.strokeStyle = t.offroadColor;
    ctx.lineWidth = this.wallRadius * 2;
    ctx.stroke();

    // Kerb outer bands (alternating colors)
    const pts = this.points;
    const kerbWidth = this.roadWidth + 24;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      ctx.strokeStyle = Math.floor(i / 2) % 2 === 0 ? t.kerbA : t.kerbB;
      ctx.lineWidth = kerbWidth;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Asphalt edge highlight
    this._traceCenterline(ctx);
    ctx.strokeStyle = t.asphaltEdge;
    ctx.lineWidth = this.roadWidth + 4;
    ctx.stroke();

    // Main asphalt
    this._traceCenterline(ctx);
    ctx.strokeStyle = t.asphalt;
    ctx.lineWidth = this.roadWidth;
    ctx.stroke();

    // Realistic procedural asphalt aggregate grain scattered right along the road width
    const grainRand = seededRandom(4242);
    for (let i = 0; i < pts.length; i++) {
      const gp = pts[i];
      for (let s = 0; s < 14; s++) {
        const lat = (grainRand() - 0.5) * (this.roadWidth - 16);
        const along = (grainRand() - 0.5) * 26;
        const gx = gp.x + gp.nx * lat + gp.tx * along;
        const gy = gp.y + gp.ny * lat + gp.ty * along;
        ctx.fillStyle = grainRand() > 0.45 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)';
        ctx.fillRect(gx, gy, 2.6, 2.6);
      }
    }

    // Dual racing groove / subtle tire-worn darkening
    this._traceCenterline(ctx);
    ctx.strokeStyle = 'rgba(0,0,0,0.14)';
    ctx.lineWidth = this.roadWidth * 0.52;
    ctx.stroke();

    // Crisp painted white edge lines along road boundary
    ctx.save();
    this._traceCenterline(ctx);
    ctx.strokeStyle = 'rgba(255,255,255,0.34)';
    ctx.lineWidth = this.roadWidth - 10;
    ctx.stroke();
    this._traceCenterline(ctx);
    ctx.strokeStyle = t.asphalt;
    ctx.lineWidth = this.roadWidth - 18;
    ctx.stroke();
    ctx.restore();

    // Center dashed lane line
    ctx.save();
    this._traceCenterline(ctx);
    ctx.strokeStyle = t.lineColor;
    ctx.lineWidth = 4;
    ctx.setLineDash([28, 34]);
    ctx.stroke();
    ctx.restore();

    // Start / Finish checkered line
    const st = pts[0];
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.rotate(st.angle);
    const cols = 2;
    const rows = 12;
    const cellW = 16;
    const cellH = this.roadWidth / rows;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = (c + r) % 2 === 0 ? '#f8fafc' : '#0f172a';
        ctx.fillRect(-cellW + c * cellW, -this.halfRoad + r * cellH, cellW, cellH);
      }
    }
    ctx.restore();

    // Starting grid boxes
    for (let g = 0; g < 4; g++) {
      const idx = (pts.length - 4 - g * 3) % pts.length;
      const gp = pts[idx];
      const lat = (g % 2 === 0 ? -1 : 1) * (this.halfRoad * 0.34);
      ctx.save();
      ctx.translate(gp.x + gp.nx * lat, gp.y + gp.ny * lat);
      ctx.rotate(gp.angle);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(22, -22);
      ctx.lineTo(34, -22);
      ctx.lineTo(34, 22);
      ctx.lineTo(22, 22);
      ctx.stroke();
      ctx.restore();
    }

    // Scenic props baked into background cache
    this._renderProps(ctx);

    // Subtle ground surface grain for natural terrain realism
    const turfRand = seededRandom(9001);
    for (let i = 0; i < 2400; i++) {
      const tx = turfRand() * this.worldWidth;
      const ty = turfRand() * this.worldHeight;
      ctx.fillStyle = turfRand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(tx, ty, 3, 3);
    }

    ctx.restore();
  }

  _renderProps(ctx) {
    for (const p of this.props) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      if (p.type === 'grandstand') {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(-170, -40, 356, 92);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-176, -46, 352, 86);
        ctx.fillStyle = this.night ? '#1e293b' : '#334155';
        ctx.fillRect(-168, -36, 336, 66);
        // Crowd dots
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 18; c++) {
            ctx.fillStyle = ['#ff5e2b', '#ffb703', '#38bdf8', '#f8fafc', '#22c55e'][(r * 7 + c) % 5];
            ctx.beginPath();
            ctx.arc(-150 + c * 17.5, -20 + r * 18, 4.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        // Roof accent stripe
        ctx.fillStyle = this.theme.kerbA;
        ctx.fillRect(-176, -46, 352, 10);
      } else if (p.type === 'palm') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.arc(8, 10, 26, 0, Math.PI * 2);
        ctx.fill();
        for (let k = 0; k < 6; k++) {
          ctx.save();
          ctx.rotate((k * Math.PI) / 3);
          ctx.fillStyle = k % 2 === 0 ? '#15803d' : '#16a34a';
          ctx.beginPath();
          ctx.ellipse(16, 0, 18, 7, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#854d0e';
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'umbrella') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.arc(5, 6, 20, 0, Math.PI * 2);
        ctx.fill();
        for (let k = 0; k < 8; k++) {
          ctx.fillStyle = k % 2 === 0 ? p.color : '#f8fafc';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, 19, (k * Math.PI) / 4, ((k + 1) * Math.PI) / 4);
          ctx.closePath();
          ctx.fill();
        }
      } else if (p.type === 'rock') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.ellipse(5, 6, 18, 14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = this.def.propType === 'canyon'
          ? '#8c4427'
          : this.def.propType === 'volcano'
            ? '#44403c'
            : this.def.propType === 'alpine'
              ? '#94a3b8'
              : '#64748b';
        ctx.beginPath();
        ctx.ellipse(0, 0, 17, 13, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.beginPath();
        ctx.ellipse(-4, -3, 8, 5, 0.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'mesa') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(0,0,0,0.24)';
        ctx.beginPath();
        ctx.roundRect(-24, -18, 56, 44, 14);
        ctx.fill();
        ctx.fillStyle = '#9a3e20';
        ctx.beginPath();
        ctx.roundRect(-28, -22, 56, 44, 14);
        ctx.fill();
        ctx.fillStyle = '#b4532c';
        ctx.beginPath();
        ctx.roundRect(-20, -14, 40, 28, 10);
        ctx.fill();
      } else if (p.type === 'cactus') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.arc(4, 5, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.arc(-2, -2, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'building') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(-36, -26, 82, 64);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-42, -32, 84, 64);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3;
        ctx.strokeRect(-42, -32, 84, 64);
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(-30, -20, 60, 40);
      } else if (p.type === 'container') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(-28, -12, 64, 30);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(-32, -14, 64, 28);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(0,0,0,0.3)';
        ctx.lineWidth = 2;
        for (let x = -22; x <= 22; x += 11) {
          ctx.beginPath();
          ctx.moveTo(x, -14);
          ctx.lineTo(x, 14);
          ctx.stroke();
        }
      } else if (p.type === 'pine') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(15,23,42,0.22)';
        ctx.beginPath();
        ctx.arc(7, 9, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f5132';
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#198754';
        ctx.beginPath();
        ctx.arc(-2, -2, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(241,245,249,0.85)';
        ctx.beginPath();
        ctx.arc(-3, -3, 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'sakura') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.arc(7, 8, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f472b6';
        ctx.beginPath();
        ctx.arc(0, 0, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fbcfe8';
        ctx.beginPath();
        ctx.arc(-5, -4, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(6, -5, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (p.type === 'lava') {
        ctx.scale(p.scale, p.scale);
        ctx.fillStyle = '#9a3412';
        ctx.beginPath();
        ctx.ellipse(0, 0, 30, 22, 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.ellipse(-2, -2, 22, 15, 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.ellipse(-4, -3, 11, 7, 0.25, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  findNearestPoint(x, y, hintIndex = null) {
    const pts = this.points;
    const n = pts.length;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== null) {
      const window = 24;
      for (let offset = -window; offset <= window; offset++) {
        const i = (hintIndex + offset + n) % n;
        const dx = x - pts[i].x;
        const dy = y - pts[i].y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
      if (bestDistSq < this.wallRadius * this.wallRadius * 3) {
        return {
          index: bestIdx,
          point: pts[bestIdx],
          dist: Math.sqrt(bestDistSq),
        };
      }
    }

    for (let i = 0; i < n; i++) {
      const dx = x - pts[i].x;
      const dy = y - pts[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }

    return {
      index: bestIdx,
      point: pts[bestIdx],
      dist: Math.sqrt(bestDistSq),
    };
  }

  getSpawnState(gridSlot) {
    const n = this.points.length;
    const idx = (n - 4 - gridSlot * 3) % n;
    const p = this.points[idx];
    const lat = (gridSlot % 2 === 0 ? -1 : 1) * (this.halfRoad * 0.34);
    return {
      x: p.x + p.nx * lat,
      y: p.y + p.ny * lat,
      angle: p.angle,
      trackIndex: idx,
    };
  }
}
