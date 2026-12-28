// LEVEL 3 Dusk Lighting Pipeline:
// - ONE warm low dusk main directional light with Cascaded Shadow Maps (CSM) for sharp near shadows & flicker-free far shadows
// - Cool twilight sky rendered into a CubeCamera -> PMREMGenerator.fromCubemap -> scene.environment (shadows lit by sky, NOT flat ambient!)
// - Horizon-matched height fog + ACES Filmic tone mapping + crisp anisotropic PBR filtering
import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { setMaxAnisotropy } from '../world/textures.js';
import { createDuskSkyDome } from '../world/environment.js';
import { PostPipeline } from './postPipeline.js';
import { GPURainSystem } from './rainSystem.js';
import { WindRushSystem } from './windSystem.js';

export const QUALITY_PRESETS = {
  low: { dpr: 1.0, shadows: false, cascades: 1, shadowSize: 512, label: 'LOW' },
  medium: { dpr: 1.5, shadows: true, cascades: 2, shadowSize: 1024, label: 'MED' },
  high: { dpr: 2.0, shadows: true, cascades: 3, shadowSize: 2048, label: 'HIGH' },
};

export class Renderer3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.qualityKey = 'high';
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Enable maximum hardware anisotropic filtering on all generated PBR maps
    setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.25, 1650);

    // Subtle twilight fill light (cool sky tint, kept low so key vs shadow contrast pops!)
    this.skyFill = new THREE.HemisphereLight('#5c82bd', '#1a1518', 0.38);
    this.scene.add(this.skyFill);

    // Main dusk directional light (replaced/managed by CSM on MED/HIGH)
    this.csm = null;
    this.fallbackSun = null;

    // Environment cubemap generator
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileCubemapShader();
    this.envRT = null;

    this.worldGroup = new THREE.Group();
    this.carsGroup = new THREE.Group();
    this.scene.add(this.worldGroup, this.carsGroup);

    // LEVEL 4 (GTAO) + LEVEL 6 (HDR Bloom) + LEVEL 8 (Motion Blur) + LEVEL 9 (Film Color Grading)
    this.post = new PostPipeline(this.renderer, this.scene, this.camera);
    // LEVEL 8: GPU-Instanced Rain Streaks
    this.rain = new GPURainSystem(this.scene, 2000);
    // High-speed 3D aerodynamic wind rush streaks
    this.wind = new WindRushSystem(this.scene, 110);

    const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    this.setQuality(isMobile ? 'medium' : 'high');
    this.resize();
  }

  _buildCSM(lightDirVec) {
    if (this.csm) {
      this.csm.dispose();
      this.csm = null;
    }
    if (this.fallbackSun) {
      this.scene.remove(this.fallbackSun);
      this.fallbackSun = null;
    }

    const preset = QUALITY_PRESETS[this.qualityKey];
    if (!preset.shadows) {
      this.fallbackSun = new THREE.DirectionalLight('#ff9a5a', 2.4);
      this.fallbackSun.position.copy(lightDirVec).multiplyScalar(-120);
      this.scene.add(this.fallbackSun);
      return;
    }

    this.csm = new CSM({
      maxFar: 260,
      cascades: preset.cascades,
      mode: 'practical',
      parent: this.scene,
      shadowMapSize: preset.shadowSize,
      lightDirection: lightDirVec.clone().normalize(),
      camera: this.camera,
      lightIntensity: 2.8,
      lightMargin: 60,
      lightNear: 1,
      lightFar: 420,
    });
    this.csm.fade = true;
    for (const l of this.csm.lights) {
      l.color.set('#ff9b59'); // Warm golden-amber dusk key light
      l.shadow.bias = -0.0005;
      l.shadow.normalBias = 0.04;
    }
  }

  // Render the actual dusk sky dome into a small cubemap -> PMREM -> scene.environment
  bakeSkyEnvironment(duskParams) {
    const envScene = new THREE.Scene();
    const skyMesh = createDuskSkyDome(
      duskParams.duskSunDir,
      duskParams.skyTop,
      duskParams.skyMid,
      duskParams.skyHor,
      duskParams.skyGlow
    );
    envScene.add(skyMesh);

    const cubeRT = new THREE.WebGLCubeRenderTarget(128, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: THREE.HalfFloatType,
    });
    const cubeCam = new THREE.CubeCamera(1, 700, cubeRT);
    cubeCam.update(this.renderer, envScene);

    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromCubemap(cubeRT.texture);
    this.scene.environment = this.envRT.texture;

    // Clean up temporary bake resources
    skyMesh.geometry.dispose();
    skyMesh.material.dispose();
    cubeRT.dispose();
  }

  setQuality(key) {
    if (!QUALITY_PRESETS[key]) return;
    this.qualityKey = key;
    const p = QUALITY_PRESETS[key];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.dpr));
    this.renderer.shadowMap.enabled = p.shadows;
    this._buildCSM(new THREE.Vector3(-0.78, -0.26, 0.56));
    if (this.post) this.post.setQuality(key);
    this.resize();
  }

  cycleQuality() {
    const order = ['low', 'medium', 'high'];
    const next = order[(order.indexOf(this.qualityKey) + 1) % order.length];
    this.setQuality(next);
    return QUALITY_PRESETS[next];
  }

  applyTrackTheme(theme, isNight, duskParams = null) {
    const tod = duskParams?.tod;
    const effectiveNight = tod ? tod.isNight : isNight;
    // Horizon-matched fog scaled nicely for longer grand-prix circuits
    const fogHex = duskParams ? duskParams.skyHor : theme.fogColor;
    const fogDensity = tod ? tod.fogDensity : (effectiveNight ? 0.0028 : 0.0022);
    this.scene.fog = new THREE.FogExp2(fogHex, fogDensity);
    this.scene.background = new THREE.Color(fogHex);

    // Cool sky fill vs warm main light
    this.skyFill.color.set(tod ? tod.hemiSky : (effectiveNight ? '#3d63a8' : '#5e88c7'));
    this.skyFill.groundColor.set(tod ? tod.hemiGround : '#141114');
    this.skyFill.intensity = tod ? tod.hemiIntensity : (effectiveNight ? 0.28 : 0.42);

    if (duskParams) {
      this.bakeSkyEnvironment(duskParams);
      const dir = new THREE.Vector3(...duskParams.duskSunDir).normalize().negate();
      this._buildCSM(dir);
      const mainColor = tod ? tod.sunColor : (effectiveNight ? '#8bb4f8' : '#ff9852');
      const mainIntensity = tod ? tod.sunIntensity : (effectiveNight ? 1.4 : 2.9);
      if (this.csm) {
        for (const l of this.csm.lights) {
          l.color.set(mainColor);
          l.intensity = mainIntensity;
        }
      } else if (this.fallbackSun) {
        this.fallbackSun.color.set(mainColor);
        this.fallbackSun.intensity = mainIntensity;
      }
    }

    if (this.post) this.post.setNightMode(effectiveNight);
    if (this.rain) this.rain.setEnabled(effectiveNight && duskParams?.skyHor !== '#8c3318', '#a8d8f8', 0.24);
    this.renderer.toneMappingExposure = tod ? tod.exposure : (effectiveNight ? 1.24 : 1.08);
  }

  clearWorld() {
    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children.pop();
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  clearCars() {
    while (this.carsGroup.children.length > 0) {
      const child = this.carsGroup.children.pop();
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  followSunShadow() {
    if (this.csm) this.csm.update();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.csm) this.csm.updateFrustums();
    if (this.post) this.post.resize(w, h);
  }

  render(time = 0, speedRatio = 0, focusCar = null) {
    if (this.csm) this.csm.update();
    if (this.rain) this.rain.update(time, focusCar);
    if (this.wind) this.wind.update(time, focusCar, this.camera);
    if (this.post) {
      this.post.render(time, speedRatio);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
