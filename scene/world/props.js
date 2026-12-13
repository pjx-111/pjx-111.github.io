import * as THREE from "three";

export function material(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.92,
    metalness: opts.metalness ?? 0,
    // 默认平滑着色：保留低模轮廓，但让表面转折更柔和。
    flatShading: opts.flatShading ?? false,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    depthWrite: opts.depthWrite ?? true,
    fog: opts.fog ?? true
  });
}

export function box(parent, w, h, d, x, y, z, mat, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? true;
  parent.add(mesh);
  return mesh;
}

export function cylinder(parent, rt, rb, h, seg, x, y, z, mat, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  mesh.position.set(x, y, z);
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? true;
  parent.add(mesh);
  return mesh;
}

export function makeRadialTexture(inner, outer = "rgba(0,0,0,0)") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 63);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlowSprite(color = 0xffc27a, size = 1.6, opacity = 0.8) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeRadialTexture("rgba(255,238,196,0.95)", "rgba(255,180,90,0)"),
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  sprite.scale.set(size, size, 1);
  return sprite;
}

export function createCloudTexture(seed = 0) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  let s = 17 + seed * 97;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  ctx.clearRect(0, 0, 256, 128);
  for (let i = 0; i < 24; i++) {
    const x = 30 + rand() * 196;
    const y = 50 + rand() * 44;
    const r = 18 + rand() * 35;
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, "rgba(255,249,236,0.72)");
    g.addColorStop(0.55, "rgba(250,241,226,0.35)");
    g.addColorStop(1, "rgba(248,238,222,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSky() {
  const geo = new THREE.SphereGeometry(180, 32, 18);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x263955) },
      uHorizon: { value: new THREE.Color(0xa4a9c4) },
      uSun: { value: new THREE.Color(0xffe2c4) },
      uSunDir: { value: new THREE.Vector3(-0.47, 0.265, -0.91).normalize() }
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vDir = normalize(world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uSun;
      uniform vec3 uSunDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y, -0.1, 1.0);
        vec3 col = mix(uHorizon, uTop, smoothstep(-0.045, 0.57, h));
        float light = max(dot(dir, uSunDir), 0.0);
        float halo = pow(light, 17.0);
        float disc = smoothstep(0.99977, 0.99991, light);
        float highCloud = sin(dir.x * 16.0 + h * 23.0) * 0.36 + sin(dir.x * 9.0 - h * 85.0) * 0.44;
        float wisp = smoothstep(0.19, 0.78, highCloud) * smoothstep(0.02, 0.12, h) * (1.0 - smoothstep(0.19, 0.51, h));
        col = mix(col, uSun, halo * 0.19 + wisp * 0.11);
        col += uSun * disc * 0.86;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  return sky;
}

function createStrawHat(radius = 0.36, height = 0.2) {
  const profile = [
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius * 0.93, 0.018),
    new THREE.Vector2(radius * 0.8, 0.042)
  ];
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    profile.push(new THREE.Vector2(
      radius * 0.8 * Math.pow(1 - t, 0.85),
      0.042 + (height - 0.042) * Math.pow(t, 1.3)
    ));
  }
  const hat = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 20),
    material(0xc9a86a, { side: THREE.DoubleSide })
  );
  hat.castShadow = true;
  hat.receiveShadow = true;
  return hat;
}

export function createCharacter() {
  const root = new THREE.Group();
  const avatar = new THREE.Group();
  root.add(avatar);

  const robe = material(0x87a092);
  const robeDark = material(0x5e756c);
  const skin = material(0xe7c6a1);
  const hair = material(0x2b211c);
  const sash = material(0x9a5139);
  const lanternMat = material(0xffc179, { emissive: 0xff9a46, emissiveIntensity: 1.5, roughness: 0.7 });
  const lanternDark = material(0x3b271b);

  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  leftLeg.position.set(-0.12, 0.5, 0);
  rightLeg.position.set(0.12, 0.5, 0);
  avatar.add(leftLeg, rightLeg);
  const legGeo = new THREE.CapsuleGeometry(0.058, 0.34, 4, 8);
  const legL = new THREE.Mesh(legGeo, robeDark);
  legL.position.y = -0.235;
  const legR = legL.clone();
  legL.castShadow = legR.castShadow = true;
  leftLeg.add(legL);
  rightLeg.add(legR);
  const footGeo = new THREE.SphereGeometry(0.1, 10, 8);
  const footMat = material(0x33251c);
  const footL = new THREE.Mesh(footGeo, footMat);
  footL.position.set(0, -0.45, 0.06);
  footL.scale.set(0.78, 0.48, 1.28);
  const footR = footL.clone();
  leftLeg.add(footL);
  rightLeg.add(footR);

  const body = cylinder(avatar, 0.2, 0.31, 0.62, 9, 0, 0.84, 0, robe);
  body.castShadow = true;
  cylinder(avatar, 0.305, 0.315, 0.075, 9, 0, 0.61, 0, sash);
  const collar = cylinder(avatar, 0.13, 0.2, 0.16, 8, 0, 1.12, 0, robeDark);
  collar.castShadow = true;

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.195, 2), skin);
  head.position.y = 1.3;
  head.castShadow = true;
  avatar.add(head);

  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), hair);
  hairBack.position.set(0, 1.34, -0.055);
  hairBack.scale.set(1.02, 0.82, 0.92);
  avatar.add(hairBack);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), hair);
  bun.position.set(0, 1.5, -0.02);
  avatar.add(bun);

  const hat = createStrawHat(0.36, 0.2);
  hat.position.y = 1.42;
  avatar.add(hat);

  const eyeMat = material(0x211713);
  const eyeGeo = new THREE.SphereGeometry(0.018, 5, 4);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.065, 1.31, 0.178);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.065;
  avatar.add(eyeL, eyeR);

  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  leftArm.position.set(-0.29, 1.04, 0);
  rightArm.position.set(0.29, 1.04, 0);
  avatar.add(leftArm, rightArm);
  const shoulderGeo = new THREE.SphereGeometry(0.072, 10, 8);
  const shoulderL = new THREE.Mesh(shoulderGeo, robe);
  shoulderL.scale.set(1.05, 0.9, 1.05);
  const shoulderR = shoulderL.clone();
  shoulderL.position.y = -0.015;
  shoulderR.position.y = -0.015;
  leftArm.add(shoulderL);
  rightArm.add(shoulderR);
  const armGeo = new THREE.CapsuleGeometry(0.052, 0.31, 4, 8);
  const armL = new THREE.Mesh(armGeo, robe);
  armL.position.y = -0.2;
  armL.castShadow = true;
  const armR = armL.clone();
  leftArm.add(armL);
  rightArm.add(armR);
  const handGeo = new THREE.SphereGeometry(0.055, 10, 8);
  const handL = new THREE.Mesh(handGeo, skin);
  handL.position.y = -0.42;
  const handR = handL.clone();
  leftArm.add(handL);
  rightArm.add(handR);

  const lantern = new THREE.Group();
  lantern.position.set(0.34, 0.58, 0.08);
  avatar.add(lantern);
  const cord = box(lantern, 0.018, 0.24, 0.018, 0, 0.22, 0, lanternDark, { cast: false });
  const cap = cylinder(lantern, 0.1, 0.1, 0.04, 10, 0, 0.09, 0, lanternDark);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 9), lanternMat);
  lamp.position.y = -0.02;
  lamp.scale.set(1, 1.05, 1);
  lamp.castShadow = true;
  lantern.add(lamp);
  cylinder(lantern, 0.105, 0.105, 0.035, 10, 0, -0.13, 0, lanternDark);
  const glow = createGlowSprite(0xffad58, 0.8, 0.75);
  glow.position.set(0, -0.02, 0);
  lantern.add(glow);
  lantern.userData.lamp = lamp;
  lantern.userData.cap = cap;
  lantern.userData.cord = cord;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({
      map: makeRadialTexture("rgba(20,12,8,0.42)", "rgba(20,12,8,0)"),
      transparent: true,
      depthWrite: false
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  shadow.scale.set(1.1, 1.1, 1);
  root.add(shadow);

  return { root, avatar, leftLeg, rightLeg, leftArm, rightArm, lantern, head };
}

export function createSeatedFigure() {
  const root = new THREE.Group();
  const robe = material(0x87a092);
  const robeDark = material(0x5e756c);
  const skin = material(0xe7c6a1);
  const hair = material(0x2b211c);
  const sash = material(0x9a5139);

  const body = cylinder(root, 0.24, 0.35, 0.5, 8, 0, 0.42, 0, robe);
  cylinder(root, 0.35, 0.35, 0.08, 8, 0, 0.2, 0, robeDark);
  cylinder(root, 0.35, 0.4, 0.08, 8, 0, 0.12, 0, sash);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.195, 2), skin);
  head.position.y = 0.86;
  root.add(head);
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), hair);
  hairBack.position.set(0, 0.9, -0.055);
  hairBack.scale.set(1.02, 0.82, 0.92);
  root.add(hairBack);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), hair);
  bun.position.set(0, 1.05, -0.02);
  root.add(bun);
  const hat = createStrawHat(0.34, 0.18);
  hat.position.y = 0.99;
  root.add(hat);
  const armGeo = new THREE.CapsuleGeometry(0.052, 0.27, 4, 8);
  const armL = new THREE.Mesh(armGeo, robe);
  armL.position.set(-0.26, 0.52, 0.12);
  armL.rotation.x = -0.7;
  armL.rotation.z = 0.18;
  const armR = armL.clone();
  armR.position.x = 0.26;
  armR.rotation.z = -0.18;
  root.add(armL, armR);
  const handGeo = new THREE.SphereGeometry(0.05, 10, 8);
  const handL = new THREE.Mesh(handGeo, skin);
  handL.position.y = -0.19;
  const handR = handL.clone();
  armL.add(handL);
  armR.add(handR);
  const eyeMat = material(0x211713);
  const eyeGeo = new THREE.SphereGeometry(0.018, 6, 5);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.065, 0.87, 0.178);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.065;
  root.add(eyeL, eyeR);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return root;
}

export function createStoneLantern(scale = 1) {
  const g = new THREE.Group();
  const stone = material(0x7d786d);
  const glowMat = material(0xffc27a, { emissive: 0xffa34f, emissiveIntensity: 1.35, roughness: 0.8 });
  box(g, 0.62, 0.16, 0.62, 0, 0.08, 0, stone);
  box(g, 0.2, 0.85, 0.2, 0, 0.55, 0, stone);
  box(g, 0.5, 0.12, 0.5, 0, 0.99, 0, stone);
  box(g, 0.4, 0.42, 0.4, 0, 1.2, 0, glowMat);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.46, 0.28, 10, 1), stone);
  roof.position.y = 1.56;
  roof.castShadow = true;
  g.add(roof);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), stone);
  knob.position.y = 1.73;
  knob.castShadow = true;
  g.add(knob);
  const glow = createGlowSprite(0xffb56b, 1.2, 0.7);
  glow.position.y = 1.18;
  g.add(glow);
  g.scale.setScalar(scale);
  return g;
}

export function createPine(scale = 1) {
  const g = new THREE.Group();
  const trunk = material(0x5a504a);
  const center = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.12, 1.1, 0.04),
    new THREE.Vector3(-0.15, 1.98, 0.05), new THREE.Vector3(0.18, 3.34, -0.12)];
  const curve = new THREE.CatmullRomCurve3(center);
  const bark = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.13, 7, false), trunk);
  bark.castShadow = bark.receiveShadow = true;
  g.add(bark);
  const crowns = [[-0.81, 1.43, 0.12, 1.04, 0.36, 0.78], [0.64, 1.85, 0.71, 1.05, 0.42, 0.75],
    [0.64, 2.10, -0.56, 0.91, 0.34, 0.61], [-0.72, 2.45, -0.35, 0.92, 0.37, 0.64],
    [0.42, 2.78, 0.37, 0.73, 0.36, 0.52], [-0.18, 3.17, 0, 0.68, 0.45, 0.56]];
  const canopy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), material(0xffffff), crowns.length * 3);
  const twigs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.105, 1, 7), trunk, crowns.length);
  const dummy = new THREE.Object3D();
  const origin = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [i, [x, y, z, w, h, d]] of crowns.entries()) {
    origin.set(0, y - 0.52, 0);
    tip.set(x, y - 0.09, z);
    dummy.position.copy(origin).lerp(tip, 0.5);
    dummy.quaternion.setFromUnitVectors(up, tip.clone().sub(origin).normalize());
    dummy.scale.set(1, origin.distanceTo(tip), 1);
    dummy.updateMatrix();
    twigs.setMatrixAt(i, dummy.matrix);
    for (let j = 0; j < 3; j++) {
      dummy.position.set(x + (j - 1) * w * 0.38, y + (j === 1 ? 0.13 : -0.025), z + 0.16 * Math.sin(i + j));
      dummy.rotation.set(0.08, i * 1.18 + j * 0.38, (j - 1) * 0.18);
      dummy.scale.set(w * (j === 1 ? 0.76 : 0.63), h, d * 0.87);
      dummy.updateMatrix();
      canopy.setMatrixAt(i * 3 + j, dummy.matrix);
      canopy.setColorAt(i * 3 + j, new THREE.Color([0x355c55, 0x416f60, 0x4b7a68][(i + j) % 3]));
    }
  }
  twigs.castShadow = canopy.castShadow = canopy.receiveShadow = true;
  g.add(twigs, canopy);
  g.scale.setScalar(scale);
  return g;
}

export function createPlaqueTexture(text, sub = "") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 168;
  const ctx = canvas.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, 0, 168);
  bg.addColorStop(0, "#2a1a11");
  bg.addColorStop(1, "#140c08");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 168);
  ctx.strokeStyle = "rgba(201,161,95,0.55)";
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, 492, 148);
  ctx.strokeStyle = "rgba(201,161,95,0.2)";
  ctx.strokeRect(18, 18, 476, 132);
  ctx.fillStyle = "#e4c882";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 78px KaiTi, STKaiti, Songti SC, Noto Serif SC, serif";
  ctx.fillText(text, 256, 80);
  if (sub) {
    ctx.fillStyle = "rgba(228,200,130,0.68)";
    ctx.font = "20px KaiTi, STKaiti, serif";
    ctx.fillText(sub, 256, 137);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createWindowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  const sky = ctx.createLinearGradient(0, 0, 0, 192);
  sky.addColorStop(0, "#879db6");
  sky.addColorStop(0.55, "#d9c5ae");
  sky.addColorStop(1, "#f2ddbd");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 256, 192);
  const blob = (x, y, r, a) => {
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, `rgba(255,248,236,${a})`);
    g.addColorStop(1, "rgba(255,248,236,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (let i = 0; i < 12; i++) blob(20 + Math.random() * 220, 110 + Math.random() * 70, 25 + Math.random() * 40, 0.6);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createScrollTexture(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#e8dcc0";
  ctx.fillRect(0, 0, 256, 512);
  ctx.fillStyle = "rgba(98,72,44,0.12)";
  for (let i = 0; i < 12; i++) ctx.fillRect(20 + Math.random() * 200, 20 + Math.random() * 440, 1 + Math.random() * 20, 1 + Math.random() * 3);
  ctx.fillStyle = "#3b2a1d";
  ctx.textAlign = "center";
  ctx.font = "bold 62px KaiTi, STKaiti, Songti SC, serif";
  const chars = Array.from(text);
  chars.slice(0, 3).forEach((ch, i) => ctx.fillText(ch, 128, 150 + i * 100));
  ctx.strokeStyle = "rgba(120,50,35,0.6)";
  ctx.lineWidth = 4;
  ctx.strokeRect(170, 400, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
