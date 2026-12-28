// High-craft Canvas 2D renderer: chase camera, biome atmosphere, detailed cars, apex markers, popups, and minimap.
import { normalizeAngle } from './physics.js';

export class Renderer {
  constructor(canvas, minimapCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.minimapCanvas = minimapCanvas;
    this.mctx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

    this.camMode = 'chase'; // 'chase' (default) | 'topdown'
    this.cam = { x: 0, y: 0, angle: -Math.PI / 2, zoom: 1, shake: 0 };
    this.time = 0;
    this.width = 1280;
    this.height = 720;
    this.dpr = 1;

    // Ambient biome particles in screen space (snow, sakura petals, embers, neon rain)
    this.ambient = [];
    for (let i = 0; i < 42; i++) {
      this.ambient.push({
        x: Math.random(),
        y: Math.random(),
        s: 0.5 + Math.random() * 1.3,
        drift: Math.random() * Math.PI * 2,
      });
    }

    // Floating world-space feedback popups
    this.popups = [];

    this.resize();
  }

  toggleCamMode() {
    this.camMode = this.camMode === 'chase' ? 'topdown' : 'chase';
    return this.camMode;
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  snapCamera(car) {
    this.cam.x = car.x;
    this.cam.y = car.y;
    this.cam.angle = car.angle;
  }

  addShake(amount) {
    this.cam.shake = Math.min(18, this.cam.shake + amount);
  }

  addPopup(x, y, text, color = '#ffb703') {
    if (this.popups.length > 10) this.popups.shift();
    this.popups.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  render(track, cars, focusCar, particles, dt, isMenu = false) {
    this.time += dt;
    const ctx = this.ctx;
    const cam = this.cam;
    const isChase = this.camMode === 'chase';

    // Update popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].life -= dt;
      if (this.popups[i].life <= 0) this.popups.splice(i, 1);
    }

    // Tight behind-the-car chase camera positioning & rotation
    const lookAhead = isChase
      ? (isMenu ? 48 : Math.min(95, 26 + focusCar.speed * 0.13))
      : (isMenu ? 75 : Math.min(140, focusCar.speed * 0.24));

    const targetX = focusCar.x + Math.cos(focusCar.angle) * lookAhead;
    const targetY = focusCar.y + Math.sin(focusCar.angle) * lookAhead;
    const posLerp = 1 - Math.exp(-(isChase ? 11.5 : 8.5) * dt);
    cam.x += (targetX - cam.x) * posLerp;
    cam.y += (targetY - cam.y) * posLerp;

    const angLerp = 1 - Math.exp(-(isChase ? 9.5 : 12) * dt);
    const diff = normalizeAngle(focusCar.angle - cam.angle);
    cam.angle = normalizeAngle(cam.angle + diff * angLerp);

    const baseScale = Math.min(this.width / 1200, this.height / 760);
    const clampedBase = Math.max(0.72, Math.min(1.18, baseScale));
    const speedZoom = isMenu
      ? 0.96
      : (1 - Math.min(0.14, (focusCar.speed / 760) * 0.14) - (focusCar.nitroActive ? 0.045 : 0) - (focusCar.boostTimer > 0 ? 0.025 : 0));
    const desiredZoom = clampedBase * speedZoom * (isChase ? 1.24 : 1.0);
    cam.zoom += (desiredZoom - cam.zoom) * (1 - Math.exp(-5.8 * dt));

    let shakeX = 0;
    let shakeY = 0;
    if (cam.shake > 0.1) {
      shakeX = (Math.random() - 0.5) * cam.shake * 2;
      shakeY = (Math.random() - 0.5) * cam.shake * 2;
      cam.shake *= Math.exp(-12 * dt);
    } else {
      cam.shake = 0;
    }

    ctx.fillStyle = track.theme.grassA;
    ctx.fillRect(0, 0, this.width, this.height);

    // Anchor right behind the car in the lower portion of the screen
    const anchorX = this.width * 0.5 + shakeX;
    const anchorY = this.height * (isChase ? 0.74 : 0.5) + shakeY;
    const viewRot = isChase ? (cam.angle + Math.PI * 0.5) : 0;

    ctx.save();
    ctx.translate(anchorX, anchorY);
    if (isChase) ctx.rotate(-viewRot);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // Pre-rendered track + props
    ctx.drawImage(track.bgCanvas, 0, 0, track.worldWidth, track.worldHeight);

    // Animated trackside spectator crowds & fluttering flags
    this._drawCrowd(ctx, track, focusCar);

    // Subtle animated corner apex markers for better readability at high speed
    this._drawApexMarkers(ctx, track);

    // Persistent tire skid marks
    ctx.drawImage(track.skidCanvas, 0, 0, track.worldWidth, track.worldHeight);

    // Animated boost pads
    this._drawBoostPads(ctx, track);

    // Under-car particles (smoke / dust)
    this._drawParticles(ctx, particles, 'smoke');

    // Cars (draw focus car last so it stays crisp on top)
    const sorted = [...cars].sort((a, b) => (a === focusCar ? 1 : b === focusCar ? -1 : 0));
    for (const car of sorted) {
      this._drawCar(ctx, car, track, viewRot, car === focusCar);
    }

    // Overhead Start / Finish gantry arch (drawn above cars for realistic depth!)
    this._drawStartGantry(ctx, track);

    // Over-car particles (flames / sparks / confetti)
    this._drawParticles(ctx, particles, 'flame');
    this._drawParticles(ctx, particles, 'spark');
    this._drawParticles(ctx, particles, 'confetti');

    // Night streetlamp & headlight additive lighting
    if (track.night) {
      this._drawNightLights(ctx, track, cars);
    }

    // World-space floating popups (kept upright in screen space)
    this._drawPopups(ctx, viewRot);

    ctx.restore();

    // Biome atmospheric overlay particles (snow, sakura petals, embers, neon streaks)
    this._drawAmbient(ctx, track, dt);

    // Speed lines & nitro radial bloom
    const boosting = focusCar.nitroActive || focusCar.boostTimer > 0;
    if (!isMenu && (boosting || focusCar.speed > 495)) {
      this._drawSpeedLines(ctx, boosting ? 1 : 0.48, focusCar.boostTimer > 0 ? '#ffb703' : '#00e5ff');
    }

    // Warm sunlight glow on daytime circuits
    if (!track.night) {
      const sunGrad = ctx.createRadialGradient(
        this.width * 0.84,
        this.height * 0.08,
        24,
        this.width * 0.84,
        this.height * 0.08,
        this.width * 0.68
      );
      const sunColor = track.def.propType === 'canyon'
        ? 'rgba(255, 200, 140, 0.2)'
        : track.def.propType === 'sakura'
          ? 'rgba(255, 214, 232, 0.18)'
          : track.def.propType === 'alpine'
            ? 'rgba(224, 242, 254, 0.18)'
            : 'rgba(255, 244, 214, 0.16)';
      sunGrad.addColorStop(0, sunColor);
      sunGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // Cinematic edge vignette (subtle, intensifies slightly during boost)
    const vig = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.5,
      Math.min(this.width, this.height) * 0.36,
      this.width * 0.5,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, boosting ? 'rgba(0, 22, 48, 0.38)' : 'rgba(6, 10, 22, 0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.width, this.height);

    // Minimap
    if (!isMenu && this.mctx) {
      this._drawMinimap(track, cars, focusCar);
    }
  }

  _drawCrowd(ctx, track, focusCar) {
    const viewRad = 950 / Math.max(0.6, this.cam.zoom);
    const viewRadSq = viewRad * viewRad;
    const t = this.time;

    // Animated cheering spectators
    for (const s of track.spectators) {
      const dx = s.x - focusCar.x;
      const dy = s.y - focusCar.y;
      if (dx * dx + dy * dy > viewRadSq) continue;

      const bounce = Math.sin(t * 7.5 + s.phase) * 1.4;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.facing);

      // Soft ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(2, 2, 7, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Shoulders / Jersey
      ctx.fillStyle = s.shirt;
      ctx.beginPath();
      ctx.roundRect(-4.5 + bounce * 0.4, -7, 9, 14, 4);
      ctx.fill();

      // Cheering arms bobbing slightly
      if (Math.sin(t * 6 + s.phase) > 0.35) {
        ctx.fillStyle = s.skin;
        ctx.beginPath();
        ctx.arc(3.5, -8, 2.2, 0, Math.PI * 2);
        ctx.arc(3.5, 8, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Head
      ctx.fillStyle = s.skin;
      ctx.beginPath();
      ctx.arc(bounce * 0.4, 0, 4.1, 0, Math.PI * 2);
      ctx.fill();
      // Hair / cap highlight
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.arc(-1.2 + bounce * 0.4, 0, 3.2, Math.PI * 0.45, Math.PI * 1.55);
      ctx.fill();

      ctx.restore();
    }

    // Fluttering trackside flags
    for (const f of track.flags) {
      const dx = f.x - focusCar.x;
      const dy = f.y - focusCar.y;
      if (dx * dx + dy * dy > viewRadSq) continue;

      const wave = Math.sin(t * 8 + f.phase) * 5;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = f.color;
      ctx.beginPath();
      ctx.moveTo(0, -2.5);
      ctx.quadraticCurveTo(10, -2.5 + wave, 18, wave * 0.6);
      ctx.lineTo(18, 5 + wave * 0.6);
      ctx.quadraticCurveTo(10, 5 + wave, 0, 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  _drawStartGantry(ctx, track) {
    const st = track.points[0];
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.rotate(st.angle);
    const half = track.halfRoad + 14;

    // Arch shadow projected onto track
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(10, -half, 22, half * 2);

    // Metallic overhead truss beam
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-10, -half, 20, half * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-6, -half + 12, 12, half * 2 - 24);
    ctx.fillStyle = track.theme.kerbA;
    ctx.fillRect(-10, -half, 20, 14);
    ctx.fillRect(-10, half - 14, 20, 14);

    // Gantry lights
    for (let i = -2; i <= 2; i++) {
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(0, i * 28, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawApexMarkers(ctx, track) {
    const pulse = 0.55 + Math.sin(this.time * 6) * 0.25;
    const pts = track.points;
    for (let i = 0; i < pts.length; i += 4) {
      const p = pts[i];
      if (p.curvature < 0.34) continue;
      // Draw subtle glowing markers along the outer edge of sharp bends
      const next = pts[(i + 1) % pts.length];
      const cross = p.tx * next.ty - p.ty * next.tx;
      const side = cross > 0 ? -1 : 1;
      const mx = p.x + p.nx * side * (track.halfRoad + 14);
      const my = p.y + p.ny * side * (track.halfRoad + 14);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(p.angle);
      ctx.fillStyle = track.night ? `rgba(0, 229, 255, ${pulse})` : `rgba(255, 183, 3, ${pulse})`;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-6, -6);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  _drawBoostPads(ctx, track) {
    const pulse = (this.time * 4.2) % 1;
    for (const pad of track.boostPads) {
      ctx.save();
      ctx.translate(pad.x, pad.y);
      ctx.rotate(pad.angle);

      // Soft outer glow
      ctx.fillStyle = 'rgba(0, 229, 255, 0.14)';
      ctx.beginPath();
      ctx.roundRect(-pad.length * 0.58, -pad.width * 0.62, pad.length * 1.16, pad.width * 1.24, 12);
      ctx.fill();

      ctx.fillStyle = 'rgba(0, 229, 255, 0.24)';
      ctx.beginPath();
      ctx.roundRect(-pad.length * 0.5, -pad.width * 0.5, pad.length, pad.width, 8);
      ctx.fill();

      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 3;
      ctx.stroke();

      for (let i = -1; i <= 1; i++) {
        const offset = ((i * 0.33 + pulse) % 1) * pad.length - pad.length * 0.5;
        ctx.strokeStyle = i === 0 ? '#ffb703' : '#e0f2fe';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(offset - 10, -13);
        ctx.lineTo(offset + 7, 0);
        ctx.lineTo(offset - 10, 13);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawCar(ctx, car, track, viewRot = 0, isFocus = false) {
    const isNight = track.night;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);

    // Subtle neon underglow on night circuits
    if (isNight) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glowCol = car.nitroActive ? 'rgba(0,229,255,0.42)' : track.def.propType === 'volcano' ? 'rgba(249,115,22,0.28)' : 'rgba(0,229,255,0.24)';
      const ug = ctx.createRadialGradient(0, 0, 4, 0, 0, 34);
      ug.addColorStop(0, glowCol);
      ug.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ug;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Dynamic drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.roundRect(-24 + 5, -13 + 7, 48, 26, 8);
    ctx.fill();

    // Dual exhaust tips
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-26, -7.5, 4, 3);
    ctx.fillRect(-26, 4.5, 4, 3);

    // Active nitro / boost flame cones
    if (car.nitroActive || car.boostTimer > 0) {
      const fLen = (car.boostTimer > 0 ? 28 : 20) + Math.random() * 14;
      const outer = car.boostTimer > 0 ? '#ffb703' : '#00e5ff';
      for (const ey of [-6, 6]) {
        ctx.fillStyle = outer;
        ctx.beginPath();
        ctx.moveTo(-25, ey - 3.5);
        ctx.lineTo(-25 - fLen, ey);
        ctx.lineTo(-25, ey + 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(-25, ey - 1.6);
        ctx.lineTo(-25 - fLen * 0.55, ey);
        ctx.lineTo(-25, ey + 1.6);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Wheels
    ctx.fillStyle = '#0f172a';
    const steerVisual = car.steer * 0.35;
    ctx.fillRect(-19, -15.5, 11, 5.2);
    ctx.fillRect(-19, 10.3, 11, 5.2);
    for (const wy of [-12.8, 12.8]) {
      ctx.save();
      ctx.translate(12, wy);
      ctx.rotate(steerVisual);
      ctx.fillRect(-5.5, -2.6, 11, 5.2);
      ctx.restore();
    }

    // Side mirrors
    ctx.fillStyle = car.color;
    ctx.fillRect(6, -15.2, 4, 3);
    ctx.fillRect(6, 12.2, 4, 3);

    // Main sculpted body chassis
    ctx.fillStyle = car.hitFlash > 0.2 ? '#ffffff' : car.color;
    ctx.beginPath();
    ctx.moveTo(26, -7);
    ctx.quadraticCurveTo(28, 0, 26, 7);
    ctx.lineTo(16, 13.2);
    ctx.lineTo(-22, 13.2);
    ctx.quadraticCurveTo(-25, 0, -22, -13.2);
    ctx.lineTo(16, -13.2);
    ctx.closePath();
    ctx.fill();

    // Metallic bevel sheen
    const sheen = ctx.createLinearGradient(-22, -13, 24, 13);
    sheen.addColorStop(0, 'rgba(0,0,0,0.22)');
    sheen.addColorStop(0.38, 'rgba(255,255,255,0.22)');
    sheen.addColorStop(0.65, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.26)');
    ctx.fillStyle = sheen;
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Racing stripe
    ctx.fillStyle = car.accent;
    ctx.fillRect(-21, -2.6, 45, 5.2);

    // Hood vent detail
    ctx.fillStyle = 'rgba(15,23,42,0.45)';
    ctx.fillRect(14, -5.5, 4, 11);

    // Cockpit / Windshield
    ctx.fillStyle = '#0b1020';
    ctx.beginPath();
    ctx.moveTo(8, -8.8);
    ctx.lineTo(13.5, -7);
    ctx.lineTo(13.5, 7);
    ctx.lineTo(8, 8.8);
    ctx.lineTo(-9, 8.2);
    ctx.lineTo(-9, -8.2);
    ctx.closePath();
    ctx.fill();

    // Specular windshield glass reflection
    ctx.fillStyle = 'rgba(186, 230, 253, 0.62)';
    ctx.beginPath();
    ctx.moveTo(7, -6.8);
    ctx.lineTo(12, -5.5);
    ctx.lineTo(12, 5.5);
    ctx.lineTo(7, 6.8);
    ctx.lineTo(2, 5.5);
    ctx.lineTo(2, -5.5);
    ctx.closePath();
    ctx.fill();

    // Rear spoiler wing
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-24.2, -14, 6.2, 28);
    ctx.fillStyle = car.accent;
    ctx.fillRect(-23.5, -14, 2, 28);

    // Headlights
    ctx.fillStyle = isNight ? '#fef9c3' : '#e0f2fe';
    ctx.fillRect(23, -10.5, 3.5, 5);
    ctx.fillRect(23, 5.5, 3.5, 5);

    // Brake / Tail lights with bloom
    ctx.fillStyle = car.braking ? '#ff1f1f' : '#991b1b';
    ctx.fillRect(-24.8, -10.5, 3, 5);
    ctx.fillRect(-24.8, 5.5, 3, 5);
    if (car.braking) {
      ctx.fillStyle = 'rgba(255, 30, 30, 0.5)';
      ctx.beginPath();
      ctx.arc(-25.5, -8, 8, 0, Math.PI * 2);
      ctx.arc(-25.5, 8, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isFocus) {
      ctx.strokeStyle = car.nitroActive ? 'rgba(0, 229, 255, 0.85)' : 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 32, -0.35, 0.35);
      ctx.stroke();
    }

    ctx.restore();

    // Upright rival name tag
    if (!isFocus) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(viewRot);
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(11, 16, 32, 0.72)';
      ctx.beginPath();
      ctx.roundRect(-20, -40, 40, 15, 5);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(car.name, 0, -29);
      ctx.restore();
    }
  }

  _drawNightLights(ctx, track, cars) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const lamp of track.lamps) {
      const g = ctx.createRadialGradient(lamp.x, lamp.y, 4, lamp.x, lamp.y, 105);
      const glow = lamp.color === '#00e5ff'
        ? 'rgba(0,229,255,0.24)'
        : lamp.color === '#ec4899'
          ? 'rgba(236,72,153,0.22)'
          : lamp.color === '#f97316'
            ? 'rgba(249,115,22,0.28)'
            : 'rgba(250,204,21,0.22)';
      g.addColorStop(0, glow);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, 105, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const car of cars) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);
      const hg = ctx.createLinearGradient(18, 0, 210, 0);
      hg.addColorStop(0, 'rgba(254, 249, 195, 0.36)');
      hg.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.moveTo(20, -10);
      ctx.lineTo(210, -70);
      ctx.lineTo(210, 70);
      ctx.lineTo(20, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  _drawPopups(ctx, viewRot) {
    for (const pop of this.popups) {
      const t = pop.life / pop.maxLife;
      const lift = (1 - t) * 34;
      ctx.save();
      ctx.translate(pop.x, pop.y);
      ctx.rotate(viewRot);
      ctx.globalAlpha = Math.min(1, t * 1.4);
      ctx.font = 'italic 900 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 4;
      ctx.strokeText(pop.text, 0, -28 - lift);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, -28 - lift);
      ctx.restore();
    }
  }

  _drawAmbient(ctx, track, dt) {
    const type = track.def.propType;
    ctx.save();
    for (const p of this.ambient) {
      if (type === 'alpine') {
        p.y += dt * (0.09 + p.s * 0.06);
        p.x += Math.sin(this.time * 1.4 + p.drift) * dt * 0.02;
        if (p.y > 1) { p.y = -0.02; p.x = Math.random(); }
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.beginPath();
        ctx.arc(p.x * this.width, p.y * this.height, 2 + p.s * 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (type === 'sakura') {
        p.y += dt * (0.06 + p.s * 0.045);
        p.x += dt * 0.035 + Math.sin(this.time * 1.8 + p.drift) * dt * 0.025;
        if (p.y > 1) { p.y = -0.02; p.x = Math.random(); }
        if (p.x > 1) p.x = -0.02;
        ctx.save();
        ctx.translate(p.x * this.width, p.y * this.height);
        ctx.rotate(this.time * 2 + p.drift);
        ctx.fillStyle = 'rgba(251, 207, 232, 0.85)';
        ctx.beginPath();
        ctx.ellipse(0, 0, 4 * p.s, 2.2 * p.s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (type === 'volcano') {
        p.y -= dt * (0.12 + p.s * 0.09);
        p.x += Math.sin(this.time * 2.5 + p.drift) * dt * 0.03;
        if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
        ctx.fillStyle = p.s > 1 ? 'rgba(253, 224, 71, 0.85)' : 'rgba(249, 115, 22, 0.78)';
        ctx.beginPath();
        ctx.arc(p.x * this.width, p.y * this.height, 1.5 + p.s * 1.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (type === 'neon') {
        p.y += dt * (0.5 + p.s * 0.25);
        p.x -= dt * 0.06;
        if (p.y > 1.05) { p.y = -0.05; p.x = Math.random(); }
        if (p.x < -0.05) p.x = 1.05;
        ctx.strokeStyle = p.s > 1 ? 'rgba(0, 229, 255, 0.24)' : 'rgba(236, 72, 153, 0.18)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        const rx = p.x * this.width;
        const ry = p.y * this.height;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 4, ry + 18);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawParticles(ctx, particles, kind) {
    for (const p of particles) {
      if (p.kind !== kind) continue;
      const t = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = kind === 'smoke' ? t * 0.56 : t;
      ctx.fillStyle = p.color;
      if (kind === 'confetti') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.life * 10);
        ctx.fillRect(-p.size * 0.6, -p.size * 0.3, p.size * 1.2, p.size * 0.6);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, kind === 'smoke' ? p.size * (1.45 - t * 0.5) : p.size * t, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawSpeedLines(ctx, intensity, tint = '#00e5ff') {
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.15 * intensity})`;
    ctx.lineWidth = 2;
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const count = 20;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.sin(this.time * 20 + i) * 0.08;
      const r1 = Math.min(this.width, this.height) * (0.33 + ((this.time * 4.5 + i * 0.37) % 0.14));
      const r2 = r1 + 65 + intensity * 60;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
      ctx.stroke();
    }
    if (intensity > 0.8) {
      ctx.strokeStyle = tint;
      ctx.globalAlpha = 0.14;
      ctx.lineWidth = 10;
      ctx.strokeRect(0, 0, this.width, this.height);
    }
    ctx.restore();
  }

  _drawMinimap(track, cars, focusCar) {
    const mctx = this.mctx;
    const mw = this.minimapCanvas.width;
    const mh = this.minimapCanvas.height;
    mctx.clearRect(0, 0, mw, mh);

    const pad = 14;
    const scale = Math.min((mw - pad * 2) / track.worldWidth, (mh - pad * 2) / track.worldHeight);
    const ox = (mw - track.worldWidth * scale) * 0.5;
    const oy = (mh - track.worldHeight * scale) * 0.5;

    mctx.save();
    mctx.translate(ox, oy);
    mctx.scale(scale, scale);

    const pts = track.points;
    mctx.beginPath();
    mctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 2) {
      mctx.lineTo(pts[i].x, pts[i].y);
    }
    mctx.closePath();
    mctx.strokeStyle = 'rgba(255,255,255,0.45)';
    mctx.lineWidth = track.roadWidth * 0.85;
    mctx.lineJoin = 'round';
    mctx.stroke();

    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mctx.arc(pts[0].x, pts[0].y, 65, 0, Math.PI * 2);
    mctx.fill();

    // Rival dots
    for (const car of cars) {
      if (car === focusCar) continue;
      mctx.fillStyle = car.color;
      mctx.beginPath();
      mctx.arc(car.x, car.y, 72, 0, Math.PI * 2);
      mctx.fill();
    }

    // Player directional chevron arrow
    mctx.save();
    mctx.translate(focusCar.x, focusCar.y);
    mctx.rotate(focusCar.angle);
    mctx.fillStyle = '#ffb703';
    mctx.strokeStyle = '#0b1020';
    mctx.lineWidth = 28;
    mctx.beginPath();
    mctx.moveTo(145, 0);
    mctx.lineTo(-105, -95);
    mctx.lineTo(-55, 0);
    mctx.lineTo(-105, 95);
    mctx.closePath();
    mctx.stroke();
    mctx.fill();
    mctx.restore();

    mctx.restore();
  }
}

export function drawCarPreviewSvg(car) {
  return `
    <svg width="96" height="52" viewBox="-36 -22 72 44">
      <ellipse cx="3" cy="5" rx="28" ry="13" fill="rgba(0,0,0,0.35)"/>
      <rect x="-21" y="-16" width="12" height="6" rx="2" fill="#0f172a"/>
      <rect x="-21" y="10" width="12" height="6" rx="2" fill="#0f172a"/>
      <rect x="10" y="-16" width="12" height="6" rx="2" fill="#0f172a"/>
      <rect x="10" y="10" width="12" height="6" rx="2" fill="#0f172a"/>
      <path d="M 27 -7 Q 29 0 27 7 L 16 14 L -24 14 Q -27 0 -24 -14 L 16 -14 Z" fill="${car.color}" stroke="rgba(0,0,0,0.45)" stroke-width="1.8"/>
      <rect x="-22" y="-3" width="46" height="6" fill="${car.accent}"/>
      <path d="M 8 -9 L 14 -7 L 14 7 L 8 9 L -10 8 L -10 -8 Z" fill="#0f172a"/>
      <path d="M 7 -6.5 L 12 -5.5 L 12 5.5 L 7 6.5 L 2 5.5 L 2 -5.5 Z" fill="rgba(186,230,253,0.65)"/>
      <rect x="-26" y="-14" width="6" height="28" rx="1.5" fill="#0f172a"/>
      <rect x="23" y="-11" width="3.5" height="5" fill="#fef08a"/>
      <rect x="23" y="6" width="3.5" height="5" fill="#fef08a"/>
    </svg>
  `;
}
