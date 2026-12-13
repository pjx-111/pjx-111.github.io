import * as THREE from "three";
import { box, cylinder, createGlowSprite, material } from "./props.js?v=4";

export const POND = { x: -10.2, z: 8.4, width: 5.1, depth: 3.5 };

function random(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

export function gardenGround() {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 26.6, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absellipse(POND.x, 8 - POND.z, POND.width, POND.depth, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new THREE.ShapeGeometry(shape, 40);

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  const r = random(334);
  ctx.fillStyle = "#cad3bf";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 180; i++) {
    const x = r() * 512, y = r() * 512, radius = 14 + r() * 91;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, i % 2 ? "#74857738" : "#f0e5bf55");
    gradient.addColorStop(1, "#a5ad8500");
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  for (let i = 0; i < 8900; i++) {
    ctx.fillStyle = i % 3 ? "#1b334118" : "#efe8bc40";
    ctx.fillRect(r() * 512, r() * 512, 0.8 + r() * 1.9, 0.8 + r() * 1.3);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
  texture.repeat.set(0.12, 0.12);
  texture.anisotropy = 4;
  const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    map: texture, color: 0x58735e, roughness: 1
  }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.z = 8;
  ground.receiveShadow = true;
  return ground;
}

export function addPondGarden(parent) {
  const pond = new THREE.Group();
  pond.position.set(POND.x, 0, POND.z);
  parent.add(pond);
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 80), new THREE.ShaderMaterial({
    uniforms: {
      elapsed: { value: 0 },
      deep: { value: new THREE.Color(0x294955) },
      shallow: { value: new THREE.Color(0x5d8d88) },
      skyGlow: { value: new THREE.Color(0x94a5d3) },
      warmGlow: { value: new THREE.Color(0xe2a269) }
    },
    vertexShader: `
      varying vec2 point;
      void main() {
        point = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float elapsed;
      uniform vec3 deep, shallow, skyGlow, warmGlow;
      varying vec2 point;
      void main() {
        float wave = sin(point.y * 61.0 + sin(point.x * 13.0 + elapsed * 0.65) * 1.2 + elapsed * 1.7);
        float width = 0.04 + fwidth(wave) * 1.15;
        float crest = smoothstep(0.96 - width, 1.0, wave) * (1.0 - smoothstep(0.34, 1.45, width));
        float shore = smoothstep(0.62, 1.01, length(point));
        float glints = pow(0.5 + 0.5 * sin(point.x * 7.0 + point.y * 5.0), 2.0);
        vec3 color = mix(deep, shallow, shore * 0.69 + glints * 0.21);
        color = mix(color, skyGlow, crest * glints * 0.48);
        vec2 reflection = vec2((point.x - 0.66 + sin(point.y * 61.0 + elapsed) * 0.046) * 7.1, (point.y - 0.34) * 2.5);
        float lantern = exp(-dot(reflection, reflection));
        color += warmGlow * lantern * (0.10 + 0.26 * crest);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  }));
  water.rotation.x = -Math.PI / 2;
  water.scale.set(POND.width, POND.depth, 1);
  water.position.y = -0.13;
  pond.add(water);
  const bank = new THREE.Mesh(new THREE.RingGeometry(0.975, 1.075, 80),
    material(0x526c60, { side: THREE.DoubleSide }));
  bank.rotation.x = -Math.PI / 2;
  bank.scale.set(POND.width, POND.depth, 1);
  bank.position.y = -0.006;
  pond.add(bank);

  const r = random(714);
  const pads = new THREE.Shape();
  pads.moveTo(0, 0);
  pads.absarc(0, 0, 1, 0.29, Math.PI * 2 - 0.29, false);
  pads.lineTo(0, 0);
  const leaves = new THREE.InstancedMesh(new THREE.ShapeGeometry(pads, 14),
    material(0x5c9c80, { side: THREE.DoubleSide }), 28);
  const petals = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 9, 6), material(0xec9caa), 35);
  const centers = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), material(0xffd78c), 7);
  const seed = new THREE.Object3D();
  for (let i = 0; i < leaves.count; i++) {
    const a = r() * Math.PI * 2;
    const d = 0.33 + r() * 0.60;
    const x = Math.cos(a) * d * POND.width, z = Math.sin(a) * d * POND.depth;
    const size = 0.17 + r() * 0.30;
    seed.position.set(x, -0.105 + i * 0.00045, z);
    seed.rotation.set(-Math.PI / 2, 0, a);
    seed.scale.set(size, size * 0.75, 1);
    seed.updateMatrix();
    leaves.setMatrixAt(i, seed.matrix);
    leaves.setColorAt(i, new THREE.Color().setHSL(0.35 + r() * 0.09, 0.23 + r() * 0.18, 0.52 + r() * 0.23));
    if (i % 4 !== 0) continue;
    seed.position.set(x - 0.15, -0.035, z);
    seed.rotation.set(0, 0, 0);
    seed.scale.set(0.072, 0.055, 0.072);
    seed.updateMatrix();
    centers.setMatrixAt(i / 4, seed.matrix);
    for (let j = 0; j < 5; j++) {
      const angle = j * Math.PI * 2 / 5;
      seed.position.set(x - 0.15 + Math.sin(angle) * 0.097, -0.04, z + Math.cos(angle) * 0.097);
      seed.rotation.set(-0.46, angle, 0, "YXZ");
      seed.scale.set(0.053, 0.033, 0.111);
      seed.updateMatrix();
      petals.setMatrixAt(i / 4 * 5 + j, seed.matrix);
    }
  }
  pond.add(leaves, petals, centers);
  return water.material.uniforms.elapsed;
}

export function stoneGeometry(radius, height, seed) {
  const r = random(seed);
  const sides = 12;
  const positions = [], colors = [], indices = [];
  const shades = [];
  for (let i = 0; i < sides; i++) shades.push([0.88 + r() * 0.17, 0.9 + r() * 0.18]);
  const sideColor = new THREE.Color(0x56666b);
  const topColor = new THREE.Color(0x94a19e);
  const colorsAtHeight = [sideColor, sideColor.clone().lerp(topColor, 0.23), topColor, topColor];
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < sides; i++) {
      const [variation, brightness] = shades[i];
      const a = i * Math.PI * 2 / sides;
      const ring = radius * variation * [0.86, 1.01, 0.96, 0.83][row];
      positions.push(Math.sin(a) * ring, height * [0, 0.28, 0.76, 1][row], Math.cos(a) * ring);
      const color = colorsAtHeight[row].clone().multiplyScalar(brightness * (0.90 + r() * 0.14));
      colors.push(color.r, color.g, color.b);
      if (row < 3) {
        const u = row * sides + i, v = row * sides + (i + 1) % sides;
        indices.push(u, v, u + sides, v, v + sides, u + sides);
      }
    }
  }
  positions.push(0, height, 0);
  colors.push(topColor.r, topColor.g, topColor.b);
  for (let i = 0; i < sides; i++) indices.push(3 * sides + i, 3 * sides + (i + 1) % sides, 4 * sides);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function addPracticeStones(parent, platforms, stoneMaterial) {
  const seed = new THREE.Object3D();
  const moss = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 5),
    material(0x718968), 36);
  const r = random(516);
  const stones = [[-3.78, 24.1, 0.88, 0.24], [-4.42, 22.25, 0.89, 0.47], [-4.54, 20.42, 0.91, 0.68],
    [-3.35, 12.9, 0.78, 0.25], [-4.10, 11.50, 0.76, 0.47], [-4.26, 9.95, 0.77, 0.66]];
  for (const [i, [x, z, radius, top]] of stones.entries()) {
    const step = new THREE.Mesh(stoneGeometry(radius, top, 129 + i * 93), stoneMaterial);
    step.position.set(x, 0, z);
    step.castShadow = step.receiveShadow = true;
    parent.add(step);
    platforms.push({ x, z, radius: radius * 0.82, top });
    for (let j = 0; j < 6; j++) {
      const angle = (j / 6 + i * 0.17) * 3.5;
      const d = radius * (0.50 + r() * 0.25);
      seed.position.set(x + d * Math.sin(angle), top - 0.006, z + d * Math.cos(angle));
      seed.scale.set(0.09 + 0.08 * r(), 0.02, 0.10 + r() * 0.09);
      seed.updateMatrix();
      moss.setMatrixAt(i * 6 + j, seed.matrix);
    }
  }
  parent.add(moss);
}

export function addGardenPlants(parent, pathX, mobile) {
  const r = random(18131);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const blade = new THREE.BufferGeometry();
  blade.setAttribute("position", new THREE.Float32BufferAttribute([
    -0.04, 0, 0, 0.044, 0, 0, 0.032, 0.18, 0.025, 0.112, 0.34, 0.058, -0.016, 0.16, -0.013
  ], 3));
  blade.setIndex([0, 1, 2, 0, 2, 4, 4, 2, 3]);
  blade.computeVertexNormals();
  const count = mobile ? 600 : 1030;
  const leaves = new THREE.InstancedMesh(blade, material(0xb7cf9a, { side: THREE.DoubleSide }), count);
  let inserted = 0;
  while (inserted < count) {
    const z = 25 - r() * 30;
    const x = pathX(z) + (r() > 0.5 ? -1 : 1) * (1.2 + r() ** 1.6 * 9);
    if (Math.hypot((x - POND.x) / POND.width, (z - POND.z) / POND.depth) < 1.12) continue;
    if ([[-4.2, 22.2], [-4.0, 11.5]].some(([sx, sz]) => Math.hypot(x - sx, (z - sz) * 0.5) < 1.1)) continue;
    const blades = Math.min(3, count - inserted);
    for (let i = 0; i < blades; i++, inserted++) {
      dummy.position.set(x + (r() - 0.5) * 0.18, 0, z + (r() - 0.5) * 0.18);
      dummy.rotation.set(0, r() * Math.PI * 2, 0);
      dummy.scale.setScalar(0.43 + r() * 0.63);
      dummy.updateMatrix();
      leaves.setMatrixAt(inserted, dummy.matrix);
      leaves.setColorAt(inserted, color.setHSL(0.23 + r() * 0.12, 0.16 + r() * 0.31, 0.36 + r() * 0.27));
    }
  }
  leaves.receiveShadow = true;
  parent.add(leaves);

  const flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 4),
    material(0xffefc2, { roughness: 0.77, emissive: 0x88805d, emissiveIntensity: 0.12 }), 112);
  for (let i = 0; i < flowers.count; i++) {
    const z = 24 - r() * 25;
    const x = pathX(z) + (i % 2 ? -1 : 1) * (1.34 + r() * 1.40);
    dummy.position.set(x, 0.077 + r() * 0.13, z);
    dummy.rotation.y = r() * Math.PI;
    dummy.scale.set(0.035 + r() * 0.022, 0.029, 0.048);
    dummy.updateMatrix();
    flowers.setMatrixAt(i, dummy.matrix);
    flowers.setColorAt(i, color.setHSL(i % 3 ? 0.14 : 0.76, 0.4, 0.64));
  }
  parent.add(flowers);
}

export function addPondLantern(parent) {
  const lamp = new THREE.Group();
  lamp.position.set(-6.3, 0, 4.75);
  const granite = material(0x667073);
  const paper = material(0xffcb86, { emissive: 0xff983b, emissiveIntensity: 1.6 });
  cylinder(lamp, 0.33, 0.42, 0.18, 8, 0, 0.09, 0, granite);
  cylinder(lamp, 0.135, 0.17, 0.62, 8, 0, 0.43, 0, granite);
  box(lamp, 0.40, 0.29, 0.40, 0, 0.84, 0, paper);
  cylinder(lamp, 0.10, 0.48, 0.23, 6, 0, 1.09, 0, granite);
  const glow = createGlowSprite(0xffb877, 1.8, 0.44);
  glow.position.y = 0.87;
  lamp.add(glow);
  parent.add(lamp);
}
