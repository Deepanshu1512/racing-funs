// LEVEL 2 Seamless Height-Derived PBR Texture Pipeline
// Every surface generates Color (sRGB), Normal (OpenGL tangent), Roughness, and Ambient Occlusion
// from ONE shared tileable height field so cracks, mortar joints, seams, and stains line up pixel-for-pixel.
import * as THREE from 'three';

let _maxAniso = 8;
export function setMaxAnisotropy(val) {
  _maxAniso = Math.max(1, Math.min(16, val || 8));
}

// Fast deterministic periodic hash & smooth tileable value noise (period = N)
function hash2(ix, iy, period, seed) {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function periodicNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function periodicFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise(u, v, period, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

// Convert linear reflectance (e.g. asphalt 0.06..0.10, concrete 0.30) to sRGB 0..255
function linToSrgbByte(lin) {
  const c = clamp01(lin);
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(clamp01(s) * 255);
}

function makeCanvasTexture(canvas, isColor = false, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = _maxAniso;
  tex.needsUpdate = true;
  return tex;
}

// Derive aligned Normal map (Sobel), Roughness, AO, and Color from a single Float32Array height field
function buildPBRSetFromField(size, height, albedoFn, roughFn, aoFn, normalStrength = 2.6, repeatX = 1, repeatY = 1) {
  const colCanvas = document.createElement('canvas');
  const normCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  const aoCanvas = document.createElement('canvas');
  colCanvas.width = normCanvas.width = roughCanvas.width = aoCanvas.width = size;
  colCanvas.height = normCanvas.height = roughCanvas.height = aoCanvas.height = size;

  const colCtx = colCanvas.getContext('2d');
  const normCtx = normCanvas.getContext('2d');
  const roughCtx = roughCanvas.getContext('2d');
  const aoCtx = aoCanvas.getContext('2d');

  const colImg = colCtx.createImageData(size, size);
  const normImg = normCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const aoImg = aoCtx.createImageData(size, size);

  const sampleH = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;
      const h = height[idx];

      // Sobel gradient for crisp tangent-space normal map (pixel-aligned with cracks/joints)
      const tl = sampleH(x - 1, y - 1);
      const t  = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l  = sampleH(x - 1, y);
      const r  = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b  = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      normImg.data[p]     = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      normImg.data[p + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normImg.data[p + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      normImg.data[p + 3] = 255;

      // Color (linear reflectance -> sRGB, clamped <= 0.80 so nothing blows out)
      const rgb = albedoFn(u, v, h, idx);
      colImg.data[p]     = linToSrgbByte(Math.min(0.8, rgb[0]));
      colImg.data[p + 1] = linToSrgbByte(Math.min(0.8, rgb[1]));
      colImg.data[p + 2] = linToSrgbByte(Math.min(0.8, rgb[2]));
      colImg.data[p + 3] = 255;

      // Roughness
      const rg = Math.round(clamp01(roughFn(u, v, h, idx)) * 255);
      roughImg.data[p] = roughImg.data[p + 1] = roughImg.data[p + 2] = rg;
      roughImg.data[p + 3] = 255;

      // Ambient Occlusion (darker in crevices/joints/bottom dirt)
      const ao = Math.round(clamp01(aoFn(u, v, h, idx)) * 255);
      aoImg.data[p] = aoImg.data[p + 1] = aoImg.data[p + 2] = ao;
      aoImg.data[p + 3] = 255;
    }
  }

  colCtx.putImageData(colImg, 0, 0);
  normCtx.putImageData(normImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  return {
    map: makeCanvasTexture(colCanvas, true, repeatX, repeatY),
    normalMap: makeCanvasTexture(normCanvas, false, repeatX, repeatY),
    roughnessMap: makeCanvasTexture(roughCanvas, false, repeatX, repeatY),
    aoMap: makeCanvasTexture(aoCanvas, false, repeatX, repeatY),
  };
}

// 1. REAL ASPHALT (linear albedo 0.055 - 0.10, damp tire grooves, subtle cracks, aggregate grain)
export function createAsphaltPBR(isNight = false, lineColor = '#f4f4f5') {
  const size = 512;
  const height = new Float32Array(size * size);
  const crackMask = new Float32Array(size * size);
  const stainMask = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const agg = periodicFbm(u, v, 48, 3, 101);
      const med = periodicFbm(u, v, 10, 2, 211);
      const large = periodicFbm(u, v, 3, 2, 307);
      // Thin wandering tar crack lines
      const cw = Math.abs(periodicFbm(u, v, 5, 3, 409) - 0.5);
      const crack = cw < 0.014 ? 1 - cw / 0.014 : 0;

      // Slight dual tire wear depressions
      const grooveL = Math.exp(-Math.pow((u - 0.30) / 0.09, 2));
      const grooveR = Math.exp(-Math.pow((u - 0.70) / 0.09, 2));
      const groove = Math.min(1, grooveL + grooveR);

      crackMask[idx] = crack;
      stainMask[idx] = large;
      height[idx] = clamp01(0.55 + (agg - 0.5) * 0.42 + (med - 0.5) * 0.14 - groove * 0.11 - crack * 0.46);
    }
  }

  const pbr = buildPBRSetFromField(
    size,
    height,
    (u, v, h, idx) => {
      // Physically dark real asphalt: ~0.055 to 0.10 linear!
      const base = 0.058 + (h - 0.5) * 0.045 - stainMask[idx] * 0.018 - crackMask[idx] * 0.035;
      const r = base;
      const g = base * 1.01;
      const b = base * 1.05;

      // Painted crisp edge lines (real worn paint ~0.58 linear)
      if ((u > 0.028 && u < 0.048) || (u > 0.952 && u < 0.972)) {
        const wear = 0.85 + h * 0.15;
        return [0.58 * wear, 0.58 * wear, 0.56 * wear];
      }
      // Dashed center line
      if (u > 0.491 && u < 0.509 && (v % 0.5) > 0.08 && (v % 0.5) < 0.42) {
        if (lineColor === '#00e5ff') return [0.06, 0.52, 0.68];
        return [0.55, 0.53, 0.48];
      }
      return [r, g, b];
    },
    (u, v, h, idx) => {
      // Tire grooves & damp night patches are slightly smoother (0.38-0.55), aggregate & cracks rougher (0.85-0.98)
      const groove = Math.min(1, Math.exp(-Math.pow((u - 0.30) / 0.1, 2)) + Math.exp(-Math.pow((u - 0.70) / 0.1, 2)));
      const damp = isNight ? Math.max(0, stainMask[idx] - 0.45) * 1.15 : 0;
      const rough = 0.86 - groove * 0.22 - damp * 0.44 + crackMask[idx] * 0.14 - (h - 0.5) * 0.12;
      return clamp01(Math.max(0.2, rough));
    },
    (u, v, h, idx) => clamp01(0.95 - crackMask[idx] * 0.48 - (0.5 - h) * 0.25),
    3.2
  );

  return pbr;
}

// 2. REAL CONCRETE / 40cm PAVING SLABS (linear albedo ~0.27 - 0.34, expansion joints, soft stains, ground dirt)
export function createConcretePBR(repeatX = 1, repeatY = 1) {
  const size = 256;
  const height = new Float32Array(size * size);
  const jointMask = new Float32Array(size * size);

  // Tile covers 1.6m × 1.6m -> 4 slabs of 40 cm each!
  const slabs = 4;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const sx = (u * slabs) % 1;
      const sy = (v * slabs) % 1;
      const j = (sx < 0.035 || sx > 0.965 || sy < 0.035 || sy > 0.965) ? 1 : 0;
      const grain = periodicFbm(u, v, 24, 3, 521);
      const stain = periodicFbm(u, v, 3, 2, 617);
      jointMask[idx] = j;
      height[idx] = clamp01(0.62 + (grain - 0.5) * 0.16 + (stain - 0.5) * 0.08 - j * 0.45);
    }
  }

  return buildPBRSetFromField(
    size,
    height,
    (u, v, h, idx) => {
      const stain = periodicFbm(u, v, 3, 2, 617);
      const dirtBottom = Math.pow(clamp01(1 - v), 2.5) * 0.12;
      const lum = 0.29 + (h - 0.6) * 0.09 - (stain - 0.5) * 0.08 - jointMask[idx] * 0.15 - dirtBottom;
      return [lum * 1.02, lum, lum * 0.96];
    },
    (u, v, h, idx) => clamp01(0.84 + jointMask[idx] * 0.14 + (0.5 - h) * 0.12),
    (u, v, h, idx) => clamp01(0.96 - jointMask[idx] * 0.5 - Math.pow(clamp01(1 - v), 2.5) * 0.22),
    2.8,
    repeatX,
    repeatY
  );
}

// 3. REAL BRICKWORK (21 cm × 6.5 cm real brick scale relative to a 2.1m door -> tile ≈ 1.7m × 1.7m)
export function createBrickPBR(repeatX = 2, repeatY = 2) {
  const size = 256;
  const height = new Float32Array(size * size);
  const mortarMask = new Float32Array(size * size);
  const brickSeed = new Float32Array(size * size);

  const cols = 8;   // 8 * 21cm ≈ 1.68m wide
  const rows = 24;  // 24 * 7cm ≈ 1.68m tall
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(v * rows);
    const ry = (v * rows) % 1;
    const uShift = (row % 2 === 0 ? 0 : 0.5);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const col = Math.floor(u * cols + uShift);
      const rx = (u * cols + uShift) % 1;
      const isMortar = (rx < 0.07 || rx > 0.93 || ry < 0.14 || ry > 0.86) ? 1 : 0;
      const grit = periodicFbm(u, v, 32, 2, 811);
      mortarMask[idx] = isMortar;
      brickSeed[idx] = hash2(col, row, 64, 907);
      height[idx] = clamp01(isMortar ? 0.2 + grit * 0.08 : 0.72 + (brickSeed[idx] - 0.5) * 0.12 + (grit - 0.5) * 0.14);
    }
  }

  return buildPBRSetFromField(
    size,
    height,
    (u, v, h, idx) => {
      if (mortarMask[idx] > 0.5) {
        const m = 0.2 + (h - 0.2) * 0.2;
        return [m * 0.98, m * 0.95, m * 0.88];
      }
      const b = brickSeed[idx];
      const stain = periodicFbm(u, v, 3, 2, 733);
      const damp = 1 - Math.max(0, stain - 0.48) * 0.35;
      // Rich kiln-fired terracotta linear reflectance (~0.14 - 0.28)
      return [(0.24 + b * 0.09) * damp, (0.095 + b * 0.04) * damp, (0.072 + b * 0.025) * damp];
    },
    (u, v, h, idx) => mortarMask[idx] > 0.5 ? 0.96 : clamp01(0.78 + (brickSeed[idx] - 0.5) * 0.16),
    (u, v, h, idx) => mortarMask[idx] > 0.5 ? 0.48 : clamp01(0.95 - (0.72 - h) * 0.4),
    3.6,
    repeatX,
    repeatY
  );
}

// 4. PAINTED METAL (panel gaps, rivets, edge scratches & subtle rust under lower edges)
export function createPaintedMetalPBR(repeatX = 1, repeatY = 1) {
  const size = 256;
  const height = new Float32Array(size * size);
  const seamMask = new Float32Array(size * size);
  const scratchMask = new Float32Array(size * size);
  const rustMask = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const sx = (u * 2) % 1;
      const sy = (v * 2) % 1;
      const seam = (sx < 0.02 || sx > 0.98 || sy < 0.02 || sy > 0.98) ? 1 : 0;
      const brush = periodicNoise(u, v, 32, 313) * 0.06;
      const scNoise = Math.abs(periodicFbm(u, v, 14, 3, 443) - 0.5);
      const scratch = (scNoise < 0.012 && (sx < 0.12 || sx > 0.88 || sy < 0.12 || sy > 0.88)) ? 1 : 0;
      const rust = (sy < 0.16 && periodicFbm(u, v, 12, 2, 557) > 0.56) ? 1 : 0;

      seamMask[idx] = seam;
      scratchMask[idx] = scratch;
      rustMask[idx] = rust;
      height[idx] = clamp01(0.7 + brush - seam * 0.52 - scratch * 0.16 - rust * 0.1);
    }
  }

  return buildPBRSetFromField(
    size,
    height,
    (u, v, h, idx) => {
      if (seamMask[idx] > 0.5) return [0.04, 0.04, 0.045];
      if (rustMask[idx] > 0.5) return [0.18, 0.075, 0.032];
      if (scratchMask[idx] > 0.5) return [0.55, 0.57, 0.6]; // exposed metal edge
      // Neutral multiplier map so material.color tints paint cleanly
      const g = 0.72 + (h - 0.7) * 0.25;
      return [g, g, g];
    },
    (u, v, h, idx) => {
      if (rustMask[idx] > 0.5) return 0.92;
      if (seamMask[idx] > 0.5) return 0.9;
      if (scratchMask[idx] > 0.5) return 0.28;
      return 0.24 + (0.7 - h) * 0.22;
    },
    (u, v, h, idx) => clamp01(0.96 - seamMask[idx] * 0.55 - rustMask[idx] * 0.25),
    2.4,
    repeatX,
    repeatY
  );
}

// 5. HERO CAR BODY PBR (panel gaps, subtle edge scratches, road dirt lower band)
export function createHeroCarPBR() {
  const size = 256;
  const height = new Float32Array(size * size);
  const gapMask = new Float32Array(size * size);
  const dirtMask = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      // Crisp automotive door/hood/panel gaps
      const gap = (
        Math.abs(u - 0.25) < 0.008 ||
        Math.abs(u - 0.75) < 0.008 ||
        Math.abs(v - 0.5) < 0.008
      ) ? 1 : 0;
      const flake = periodicNoise(u, v, 64, 991) * 0.04;
      const dirtNoise = periodicFbm(u, v, 8, 2, 1117);
      const dirt = clamp01(Math.pow(clamp01(1 - v * 2.2), 1.6) * dirtNoise * 0.85);
      gapMask[idx] = gap;
      dirtMask[idx] = dirt;
      height[idx] = clamp01(0.75 + flake - gap * 0.58 - dirt * 0.05);
    }
  }

  return buildPBRSetFromField(
    size,
    height,
    (u, v, h, idx) => {
      if (gapMask[idx] > 0.5) return [0.03, 0.03, 0.035];
      const d = dirtMask[idx];
      // White-ish multiplier tinted by car paint color, darkened & warmed near lower skirt dirt
      const base = 0.78;
      return [
        base * (1 - d) + 0.14 * d,
        base * (1 - d) + 0.11 * d,
        base * (1 - d) + 0.08 * d,
      ];
    },
    (u, v, h, idx) => {
      if (gapMask[idx] > 0.5) return 0.92;
      return clamp01(0.16 + dirtMask[idx] * 0.72);
    },
    (u, v, h, idx) => clamp01(0.98 - gapMask[idx] * 0.65 - dirtMask[idx] * 0.22),
    2.6
  );
}

// 6. TERRAIN PBR (calibrated natural ground albedo with height-aligned bump & roughness)
export function createTerrainPBR(hexA, hexB, repeat = 34) {
  const size = 256;
  const height = new Float32Array(size * size);
  const cA = new THREE.Color(hexA);
  const cB = new THREE.Color(hexB);
  // Keep linear values physically realistic (darken slightly so terrain doesn't glow under dusk sun)
  cA.multiplyScalar(0.58);
  cB.multiplyScalar(0.58);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      height[y * size + x] = periodicFbm(u, v, 8, 4, 1301);
    }
  }

  return buildPBRSetFromField(
    size,
    height,
    (u, v, h) => {
      const macro = periodicFbm(u, v, 3, 2, 1409);
      const t = clamp01(h * 0.65 + macro * 0.35);
      return [
        cA.r * (1 - t) + cB.r * t,
        cA.g * (1 - t) + cB.g * t,
        cA.b * (1 - t) + cB.b * t,
      ];
    },
    (u, v, h) => clamp01(0.84 + (0.5 - h) * 0.16),
    (u, v, h) => clamp01(0.8 + h * 0.2),
    2.2,
    repeat,
    repeat
  );
}

// Checkered Finish Line texture (calibrated white ~0.72, dark ~0.05)
export function createCheckeredTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  const cols = 16;
  const rows = 4;
  const cw = c.width / cols;
  const ch = c.height / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#d8d8d8' : '#1b1d22';
      ctx.fillRect(x * cw, y * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = _maxAniso;
  return tex;
}

// Glowing Boost Pad texture
export function createBoostPadTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(0, 180, 255, 0.2)';
  ctx.fillRect(0, 0, 128, 256);

  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 118, 246);

  for (let i = 0; i < 3; i++) {
    const cy = 48 + i * 76;
    ctx.strokeStyle = i === 1 ? '#ffb703' : '#bae6fd';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(22, cy + 28);
    ctx.lineTo(64, cy - 18);
    ctx.lineTo(106, cy + 28);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = _maxAniso;
  return tex;
}

// Building window glass + concrete facade texture
export function createBuildingTexture(accentHex = '#00e5ff') {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1d2432';
  ctx.fillRect(0, 0, 128, 256);

  for (let y = 12; y < 248; y += 18) {
    for (let x = 10; x < 118; x += 22) {
      const r = hash2(x, y, 256, 444);
      if (r > 0.3) {
        ctx.fillStyle = r > 0.72 ? accentHex : '#f5c78e';
        ctx.globalAlpha = 0.45 + r * 0.45;
        ctx.fillRect(x, y, 12, 9);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = _maxAniso;
  return tex;
}
