// LEVEL 8: GPU-Instanced Rain Streaks moved entirely in the vertex shader inside a camera-wrapped box!
// Thin, faint streaks that lean forward dynamically with player car speed and glow gently in night haze.
import * as THREE from 'three';

export class GPURainSystem {
  constructor(scene, count = 2000) {
    this.count = count;
    const baseGeo = new THREE.PlaneGeometry(0.032, 1.35);

    const offsets = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      offsets[i * 3] = (Math.random() - 0.5) * 76;
      offsets[i * 3 + 1] = Math.random() * 28;
      offsets[i * 3 + 2] = (Math.random() - 0.5) * 76;
      speeds[i] = 18 + Math.random() * 14;
    }
    baseGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    baseGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uVel: { value: new THREE.Vector3() },
        uColor: { value: new THREE.Color('#a8d8f8') },
        uOpacity: { value: 0.24 },
      },
      vertexShader: `
        attribute vec3 aOffset;
        attribute float aSpeed;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform vec3 uVel;
        varying float vAlpha;
        void main() {
          vec3 box = vec3(76.0, 28.0, 76.0);
          vec3 p = aOffset;
          p.y -= uTime * aSpeed;
          // Wrap cleanly inside box around camera
          p = mod(p - uCenter + box * 0.5, box) - box * 0.5 + uCenter;

          // Lean rain streak backward with car velocity for authentic motion feel
          vec3 local = position;
          float speedLean = clamp(length(uVel.xz) * 0.014, 0.0, 0.85);
          local.x -= local.y * uVel.x * 0.014;
          local.z -= local.y * uVel.z * 0.014;
          local.y *= (1.0 + speedLean * 0.65);

          // Billboard horizontally toward camera roughly
          vec4 worldPos = vec4(p + local, 1.0);
          float dist = length(p.xz - uCenter.xz);
          vAlpha = smoothstep(38.0, 8.0, dist);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vAlpha;
        void main() {
          gl_FragColor = vec4(uColor, uOpacity * vAlpha);
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(baseGeo, this.mat, count);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  setEnabled(enabled, colorHex = '#a8d8f8', opacity = 0.24) {
    this.mesh.visible = enabled;
    this.mat.uniforms.uColor.value.set(colorHex);
    this.mat.uniforms.uOpacity.value = opacity;
  }

  update(time, car) {
    if (!this.mesh.visible || !car) return;
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uCenter.value.set(car.x, car.y + 10, car.z);
    this.mat.uniforms.uVel.value.set(car.vx, 0, car.vz);
  }
}
