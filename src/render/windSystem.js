// High-Speed 3D Wind Rush Streaks around the car & camera!
// Translucent aerodynamic airflow lines that appear above ~45% max speed and intensify during Nitro.
import * as THREE from 'three';

export class WindRushSystem {
  constructor(scene, count = 110) {
    this.count = count;
    const baseGeo = new THREE.PlaneGeometry(0.045, 5.2);
    baseGeo.rotateX(Math.PI * 0.5);

    const offsets = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      // Keep center tunnel clear so car itself is never obscured!
      const side = Math.random() < 0.5 ? -1 : 1;
      const lat = side * (2.6 + Math.random() * 14);
      offsets[i * 3] = lat;
      offsets[i * 3 + 1] = 0.6 + Math.random() * 6.5;
      offsets[i * 3 + 2] = (Math.random() - 0.5) * 44;
      speeds[i] = 1.0 + Math.random() * 0.8;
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
        uIntensity: { value: 0 },
        uColor: { value: new THREE.Color('#e0f2fe') },
      },
      vertexShader: `
        attribute vec3 aOffset;
        attribute float aSpeed;
        uniform float uTime;
        uniform float uIntensity;
        varying float vEdge;
        varying float vSpan;
        void main() {
          vec3 p = aOffset;
          float span = 44.0;
          // Rush rapidly backward along local -Z past the camera
          p.z = mod(p.z - uTime * 72.0 * aSpeed + span * 0.5, span) - span * 0.5;
          vec3 local = position;
          local.z *= (0.7 + uIntensity * 1.4);
          vEdge = 1.0 - abs(uv.y * 2.0 - 1.0);
          vSpan = smoothstep(22.0, 5.0, abs(p.z));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p + local, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying float vEdge;
        varying float vSpan;
        void main() {
          float alpha = vEdge * vSpan * uIntensity * 0.34;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(baseGeo, this.mat, count);
    this.mesh.frustumCulled = false;
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    scene.add(this.group);
  }

  update(time, car, camera) {
    if (!car || !camera) return;
    const speedRatio = car.speed / Math.max(1, car.spec.maxSpeed);
    const boostAdd = (car.nitroActive || car.boostTimer > 0) ? 0.45 : 0;
    const intensity = Math.max(0, Math.min(1.0, (speedRatio - 0.38) * 1.65 + boostAdd));

    this.mesh.visible = intensity > 0.02;
    if (!this.mesh.visible) return;

    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uIntensity.value = intensity;
    this.mat.uniforms.uColor.value.set(car.nitroActive ? '#7dd3fc' : car.boostTimer > 0 ? '#fde68a' : '#f1f5f9');

    // Lock tunnel directly around camera facing forward!
    this.group.position.copy(camera.position);
    this.group.quaternion.copy(camera.quaternion);
  }
}
