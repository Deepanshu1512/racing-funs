// Crisp 2D minimap overlay rendered on top of the 3D WebGL scene.
export class Minimap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
  }

  render(track, racers, focusRacer) {
    if (!this.ctx || !track || !focusRacer) return;
    const ctx = this.ctx;
    const mw = this.canvas.width;
    const mh = this.canvas.height;
    ctx.clearRect(0, 0, mw, mh);

    const bounds = track.bounds;
    const spanX = bounds.maxX - bounds.minX;
    const spanZ = bounds.maxZ - bounds.minZ;
    const pad = 16;
    const scale = Math.min((mw - pad * 2) / spanX, (mh - pad * 2) / spanZ);
    const ox = mw * 0.5 - ((bounds.minX + bounds.maxX) * 0.5) * scale;
    const oz = mh * 0.5 - ((bounds.minZ + bounds.maxZ) * 0.5) * scale;

    ctx.save();
    ctx.translate(ox, oz);
    ctx.scale(scale, scale);

    // Track loop
    const pts = track.points;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].z);
    for (let i = 2; i < pts.length; i += 2) {
      ctx.lineTo(pts[i].x, pts[i].z);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.48)';
    ctx.lineWidth = track.roadWidth * 0.95;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Start marker
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].z, track.roadWidth * 0.38, 0, Math.PI * 2);
    ctx.fill();

    // Rival dots
    for (const r of racers) {
      if (r === focusRacer) continue;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(r.x, r.z, track.roadWidth * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player chevron arrow
    const yaw = Math.atan2(Math.sin(focusRacer.yaw), Math.cos(focusRacer.yaw));
    ctx.save();
    ctx.translate(focusRacer.x, focusRacer.z);
    ctx.rotate(yaw);
    const s = track.roadWidth * 0.85;
    ctx.fillStyle = '#ffb703';
    ctx.strokeStyle = '#0b1020';
    ctx.lineWidth = s * 0.2;
    ctx.beginPath();
    ctx.moveTo(s, 0);
    ctx.lineTo(-s * 0.72, -s * 0.65);
    ctx.lineTo(-s * 0.36, 0);
    ctx.lineTo(-s * 0.72, s * 0.65);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }
}
