// Complete Post-Processing Pipeline:
// - LEVEL 4: GTAOPass (Ground-Truth Ambient Occlusion, toggleable B&W debug view!)
// - LEVEL 6: UnrealBloomPass (HDR multi-mip tight + wide bloom ONLY on emissive highlights > 1.15)
// - LEVEL 8: Subtle speed-scaled radial Motion Blur (12 samples, hero car center protected sharp!)
// - LEVEL 9: ACES Filmic tone mapping + Teal shadows / Amber highlights + saturation + vignette + film grain + corner chromatic aberration
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const FilmGradeMotionShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uExposure: { value: 1.04 },
    uGradeStrength: { value: 1.0 },
    uShowAOOnly: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uSpeed;
    uniform float uExposure;
    uniform float uGradeStrength;
    uniform float uShowAOOnly;
    varying vec2 vUv;

    // ACES Filmic tone mapping (fitted curve)
    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      if (uShowAOOnly > 0.5) {
        vec3 ao = texture2D(tDiffuse, vUv).rgb;
        gl_FragColor = vec4(ao, 1.0);
        return;
      }

      // Subtle corner-only chromatic aberration (Level 9)
      float ca = pow(dist * 1.45, 2.4) * 0.0022 * uGradeStrength;
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);

      // Subtle 12-sample radial speed motion blur (Level 8) - hero car zone stays razor sharp!
      float heroProtect = smoothstep(0.16, 0.42, dist);
      float blurAmt = clamp(uSpeed * 0.011, 0.0, 0.014) * heroProtect * uGradeStrength;

      vec3 col = vec3(0.0);
      if (blurAmt > 0.0005) {
        const int SAMPLES = 12;
        for (int i = 0; i < SAMPLES; i++) {
          float t = (float(i) / float(SAMPLES - 1)) - 0.5;
          vec2 suv = vUv + centered * t * blurAmt * 2.0;
          col.r += texture2D(tDiffuse, suv + dir * ca).r;
          col.g += texture2D(tDiffuse, suv).g;
          col.b += texture2D(tDiffuse, suv - dir * ca).b;
        }
        col /= float(SAMPLES);
      } else {
        col.r = texture2D(tDiffuse, vUv + dir * ca).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - dir * ca).b;
      }

      // Apply exposure tuned for hero car (not lamps!) + ACES Filmic tone map
      col = acesFilm(max(col, vec3(0.0)) * uExposure);

      // Level 9 Color Grading: Teal shadows + Warm Amber highlights + subtle desaturation
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 tealShadow = vec3(0.03, 0.11, 0.14);
      vec3 amberHigh = vec3(1.06, 0.96, 0.84);
      float shadowMask = 1.0 - smoothstep(0.0, 0.48, luma);
      float highMask = smoothstep(0.42, 1.0, luma);
      vec3 graded = mix(col, col + tealShadow * 0.35, shadowMask);
      graded = mix(graded, graded * amberHigh, highMask * 0.55);
      // Slightly reduced saturation overall
      graded = mix(vec3(luma), graded, 0.92);
      col = mix(col, graded, uGradeStrength);

      // Soft cinematic vignette
      float vig = smoothstep(0.92, 0.34, dist);
      col *= mix(1.0, 0.72 + 0.28 * vig, uGradeStrength);

      // Fine per-frame animated film grain
      float grain = (hash(vUv * vec2(1280.0, 720.0) + fract(uTime) * 37.0) - 0.5) * 0.022 * uGradeStrength;
      col += grain;

      // Linear -> sRGB output encoding
      col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PostPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = true;
    this.aoOnly = false;
    this.rawMode = false; // LEVEL 0 comparison toggle

    const w = window.innerWidth;
    const h = window.innerHeight;

    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 0,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    // LEVEL 4: Real Ground-Truth Ambient Occlusion (two-scale edge-aware)
    this.gtaoPass = new GTAOPass(scene, camera, Math.max(1, Math.floor(w * 0.65)), Math.max(1, Math.floor(h * 0.65)));
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.9,
      distanceExponent: 1.5,
      thickness: 1.4,
      scale: 1.0,
      samples: 12,
      distanceFallOff: 1.0,
    });
    this.gtaoPass.blendIntensity = 0.72;
    this.composer.addPass(this.gtaoPass);

    // LEVEL 6: HDR Multi-Mip Bloom (only emissives > 1.15 glow!)
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.55, 1.12);
    this.composer.addPass(this.bloomPass);

    // LEVEL 8 + 9: Speed Motion Blur + ACES Filmic + Teal/Amber Color Grading + Grain + Vignette + CA
    this.gradePass = new ShaderPass(FilmGradeMotionShader);
    this.composer.addPass(this.gradePass);
  }

  setNightMode(isNight) {
    this.bloomPass.strength = isNight ? 0.38 : 0.16;
    this.bloomPass.threshold = isNight ? 1.08 : 1.35;
    this.gradePass.uniforms.uExposure.value = isNight ? 1.08 : 0.96;
  }

  setQuality(key) {
    if (key === 'low') {
      this.gtaoPass.enabled = false;
      this.bloomPass.enabled = false;
    } else if (key === 'medium') {
      this.gtaoPass.enabled = false;
      this.bloomPass.enabled = true;
    } else {
      this.gtaoPass.enabled = true;
      this.bloomPass.enabled = true;
    }
  }

  toggleAOView() {
    this.aoOnly = !this.aoOnly;
    this.gtaoPass.enabled = true;
    this.gtaoPass.output = this.aoOnly ? GTAOPass.OUTPUT.AO : GTAOPass.OUTPUT.Default;
    this.bloomPass.enabled = !this.aoOnly && !this.rawMode;
    this.gradePass.uniforms.uShowAOOnly.value = this.aoOnly ? 1 : 0;
    return this.aoOnly;
  }

  toggleRawLevel0() {
    this.rawMode = !this.rawMode;
    this.aoOnly = false;
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gradePass.uniforms.uShowAOOnly.value = 0;
    this.gradePass.uniforms.uGradeStrength.value = this.rawMode ? 0 : 1;
    this.bloomPass.enabled = !this.rawMode;
    return this.rawMode;
  }

  resize(w, h) {
    this.composer.setSize(w, h);
    this.gtaoPass.setSize(Math.max(1, Math.floor(w * 0.65)), Math.max(1, Math.floor(h * 0.65)));
    this.bloomPass.setSize(w, h);
  }

  render(time, speedRatio) {
    this.gradePass.uniforms.uTime.value = time;
    this.gradePass.uniforms.uSpeed.value = this.rawMode ? 0 : Math.min(1.5, speedRatio);
    this.composer.render();
  }
}
