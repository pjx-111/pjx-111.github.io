import * as THREE from "three";
import {
  material,
  box,
  cylinder,
  createScrollTexture,
  createWindowTexture,
  createGlowSprite,
  makeRadialTexture
} from "./props.js?v=4";
import { createSeatedKeeper } from "./roster.js?v=2";

/* ============================================================
 * 棋室内景
 * 暖灯、木案、格栅窗与安静的手谈氛围
 * ============================================================ */

function createPaperLamp(x, y, z, size = 1) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const dark = material(0x3a2519);
  const paper = material(0xffc888, {
    emissive: 0xffa14e,
    emissiveIntensity: 1.35,
    roughness: 0.9,
    side: THREE.DoubleSide
  });
  box(g, 0.02, 0.7, 0.02, 0, 0.65, 0, dark, { cast: false });
  cylinder(g, 0.22, 0.22, 0.05, 8, 0, 0.32, 0, dark);
  cylinder(g, 0.28, 0.34, 0.56, 8, 0, 0.01, 0, paper);
  cylinder(g, 0.22, 0.22, 0.05, 8, 0, -0.3, 0, dark);
  const glow = createGlowSprite(0xffb15c, 1.9, 0.55);
  glow.position.y = 0;
  g.add(glow);
  g.scale.setScalar(size);
  g.userData.paper = paper;
  return g;
}

function createTeapot() {
  const g = new THREE.Group();
  const clay = material(0x6f4a38);
  const clayDark = material(0x513427);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), clay);
  body.position.y = 0.2;
  body.scale.y = 0.78;
  body.castShadow = true;
  g.add(body);
  cylinder(g, 0.1, 0.12, 0.08, 8, 0, 0.37, 0, clayDark);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.28, 5), clay);
  spout.position.set(0.22, 0.24, 0);
  spout.rotation.z = -0.9;
  g.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 5, 9, Math.PI * 1.25), clayDark);
  handle.position.set(-0.2, 0.23, 0);
  handle.rotation.z = -Math.PI / 2;
  g.add(handle);
  return g;
}

function createCup(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const clay = material(0x79604b);
  cylinder(g, 0.075, 0.058, 0.1, 7, 0, 0.05, 0, clay);
  cylinder(g, 0.058, 0.058, 0.012, 7, 0, 0.012, 0, material(0x4c382a));
  return g;
}

function createIncense() {
  const g = new THREE.Group();
  const bronze = material(0x74603f, { metalness: 0.28, roughness: 0.55 });
  cylinder(g, 0.18, 0.21, 0.12, 9, 0, 0.06, 0, bronze);
  cylinder(g, 0.2, 0.2, 0.03, 9, 0, 0.13, 0, bronze);
  box(g, 0.012, 0.46, 0.012, 0.05, 0.34, 0.02, material(0x5d4530), { cast: false });
  box(g, 0.012, 0.4, 0.012, -0.04, 0.32, 0.05, material(0x5d4530), { cast: false });
  const tipL = new THREE.Mesh(new THREE.SphereGeometry(0.013, 5, 4), material(0xff8c45, { emissive: 0xff6a24, emissiveIntensity: 2.2 }));
  tipL.position.set(0.05, 0.57, 0.02);
  const tipR = tipL.clone();
  tipR.position.set(-0.04, 0.52, 0.05);
  g.add(tipL, tipR);
  return g;
}

export function createInterior({ reducedMotion = false, mobile = false } = {}) {
  const group = new THREE.Group();

  const cameraPos = new THREE.Vector3(2.85, 1.82, 3.68);
  const cameraTarget = new THREE.Vector3(0.0, 1.08, -0.4);

  const woodFloor = material(0x705049);
  const woodDark = material(0x403036);
  const woodMid = material(0x5e3e35);
  const plaster = material(0xb1a496);
  const matRed = material(0xa06051);
  const matGreen = material(0x58736e);
  const brass = material(0xbd9860, { metalness: 0.16, roughness: 0.56 });
  const lacquer = material(0x344a51);

  /* ---------------- 房间 ---------------- */
  box(group, 10, 0.18, 8, 0, -0.09, 0, woodDark, { cast: false });

  // 地板木条
  for (let i = 0; i < 18; i++) {
    const z = -3.9 + i * 0.44;
    const plank = box(group, 9.6, 0.05, 0.4, 0, 0.005, z, i % 3 ? woodFloor : woodMid, { cast: false });
    plank.receiveShadow = true;
  }
  box(group, 5.55, 0.018, 4.62, 0, 0.038, -0.62, lacquer, { cast: false });
  box(group, 5.32, 0.021, 4.36, 0, 0.039, -0.62, matGreen, { cast: false });
  for (const side of [-1, 1]) {
    box(group, 5.37, 0.018, 0.031, 0, 0.055, -0.62 + side * 2.17, brass, { cast: false });
    box(group, 0.029, 0.018, 4.35, side * 2.66, 0.055, -0.62, brass, { cast: false });
    box(group, 0.13, 3.6, 0.12, side * 3.64, 1.79, -3.81, woodDark, { cast: false });
    box(group, 2.29, 0.28, 0.09, side * 3.57, 0.39, -3.80, lacquer, { cast: false });
  }

  // 后墙 / 侧墙 / 顶
  box(group, 10, 3.7, 0.28, 0, 1.85, -4.02, plaster, { cast: false });
  box(group, 0.28, 3.7, 8, -4.94, 1.85, 0, plaster, { cast: false });
  box(group, 0.28, 3.7, 8, 4.94, 1.85, 0, plaster, { cast: false });
  box(group, 10.2, 0.26, 8.2, 0, 3.64, 0, woodDark, { cast: false });

  // 墙脚与梁柱
  box(group, 9.7, 0.18, 0.2, 0, 0.11, -3.84, woodDark, { cast: false });
  box(group, 0.2, 3.5, 7.7, -4.74, 1.78, 0, woodDark, { cast: false });
  box(group, 0.2, 3.5, 7.7, 4.74, 1.78, 0, woodDark, { cast: false });
  for (let i = -2; i <= 2; i++) {
    box(group, 0.16, 0.2, 7.7, i * 2.2, 3.46, 0, woodMid, { cast: false });
  }
  box(group, 9.7, 0.22, 0.2, 0, 3.44, -3.82, woodMid, { cast: false });

  /* ---------------- 格栅窗 ---------------- */
  const win = new THREE.Mesh(
    new THREE.PlaneGeometry(3.5, 1.7),
    new THREE.MeshBasicMaterial({ map: createWindowTexture(), color: 0xb7ccff })
  );
  win.position.set(0, 2.28, -3.855);
  group.add(win);
  box(group, 3.76, 0.1, 0.12, 0, 3.17, -3.8, woodDark, { cast: false });
  box(group, 3.76, 0.1, 0.12, 0, 1.39, -3.8, woodDark, { cast: false });
  box(group, 0.1, 1.86, 0.12, -1.84, 2.28, -3.8, woodDark, { cast: false });
  box(group, 0.1, 1.86, 0.12, 1.84, 2.28, -3.8, woodDark, { cast: false });
  for (let i = -2; i <= 2; i++) {
    box(group, 0.055, 1.7, 0.07, i * 0.6, 2.28, -3.79, woodDark, { cast: false });
  }
  for (let i = -1; i <= 1; i++) {
    box(group, 3.5, 0.055, 0.07, 0, 2.28 + i * 0.46, -3.79, woodDark, { cast: false });
  }
  for (const x of [-1.2, -0.6, 0, 0.6, 1.2]) {
    const shape = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 4, 4), woodMid);
    shape.position.set(x + 0.3, 2.05, -3.745);
    group.add(shape);
  }

  // 卷轴
  [-2.98, 2.98].forEach((x, i) => {
    const scroll = new THREE.Mesh(
      new THREE.PlaneGeometry(0.82, 1.62),
      new THREE.MeshBasicMaterial({ map: createScrollTexture(i === 0 ? "静观" : "落子") })
    );
    scroll.position.set(x, 2.18, -3.845);
    group.add(scroll);
  });

  // 博古架（左侧墙）
  const shelf = new THREE.Group();
  shelf.position.set(-4.5, 0, -1.7);
  box(shelf, 0.36, 2.3, 3.0, 0, 1.15, 0, woodMid);
  for (let i = 0; i < 3; i++) {
    box(shelf, 0.46, 0.07, 2.9, 0.04, 0.56 + i * 0.66, 0, woodDark, { cast: false });
  }
  for (let i = 0; i < 5; i++) {
    const pot = cylinder(shelf, 0.11, 0.14, 0.26 + (i % 2) * 0.1, 7, 0.02, 0.72 + (i % 3) * 0.66, -1.1 + i * 0.52, i % 2 ? material(0x7b5d45) : material(0x66705a));
    pot.castShadow = true;
  }
  group.add(shelf);

  /* ---------------- 棋案 ---------------- */
  const table = new THREE.Group();
  table.position.set(0, 0, -0.35);
  const topY = 0.58;
  box(table, 3.2, 0.16, 2.35, 0, topY, 0, woodMid);
  box(table, 3.3, 0.05, 2.45, 0, topY - 0.1, 0, woodDark, { cast: false });
  box(table, 2.95, 0.034, 0.042, 0, topY - 0.045, 1.18, brass, { cast: false });
  [[-1.3, -0.88], [1.3, -0.88], [-1.3, 0.88], [1.3, 0.88]].forEach(([x, z]) => {
    box(table, 0.16, topY, 0.16, x, topY / 2, z, woodDark);
  });
  box(table, 2.75, 0.05, 1.9, 0, topY + 0.1, 0, matGreen, { cast: false });
  const board = material(0xbe9262);
  const boardGrid = material(0x4d413d);
  box(table, 1.63, 0.04, 1.63, 0, topY + 0.13, 0, board, { cast: false });
  for (let i = -7; i <= 7; i++) {
    box(table, 1.46, 0.002, 0.004, 0, topY + 0.151, i * 0.104, boardGrid, { cast: false, receive: false });
    box(table, 0.004, 0.002, 1.46, i * 0.104, topY + 0.151, 0, boardGrid, { cast: false, receive: false });
  }

  const teapot = createTeapot();
  teapot.position.set(1.08, topY + 0.12, -0.45);
  table.add(teapot);
  [[0.62, 0.42], [-0.7, 0.5], [0.82, -0.15]].forEach(([x, z]) => {
    const cup = createCup(x, z);
    cup.position.y = topY + 0.12;
    table.add(cup);
  });
  const incense = createIncense();
  incense.position.set(-1.14, topY + 0.12, -0.38);
  table.add(incense);
  group.add(table);

  // 坐垫
  const cushionNear = cylinder(group, 0.62, 0.68, 0.16, 10, 0, 0.08, 1.85, matRed);
  cushionNear.scale.z = 0.82;
  const cushionFar = cylinder(group, 0.58, 0.64, 0.18, 16, 2.23, 0.10, -2.75, matGreen);
  cushionFar.scale.z = 0.82;

  // 棋手
  const keeper = createSeatedKeeper();
  keeper.root.position.set(2.23, 0.078, -2.77);
  keeper.root.rotation.y = -0.23;
  keeper.root.scale.setScalar(1.10);
  group.add(keeper.root);

  // 桌边小灯
  const tableLamp = createPaperLamp(-2.05, 0.05, 0.7, 0.62);
  group.add(tableLamp);

  /* ---------------- 吊灯 ---------------- */
  const lamps = [];
  [
    [-2.7, 2.92, -0.8, 1.0],
    [2.7, 2.92, -1.0, 1.05],
    [0, 2.9, 2.15, 0.82]
  ].forEach(([x, y, z, s], i) => {
    const lamp = createPaperLamp(x, y, z, s);
    group.add(lamp);
    lamps.push({ node: lamp, phase: i * 1.9 });
  });

  /* ---------------- 光照 ---------------- */
  const amb = new THREE.AmbientLight(0x8f8da5, 0.69);
  group.add(amb);
  const hemi = new THREE.HemisphereLight(0xd7c4d0, 0x605253, 1.11);
  group.add(hemi);

  const centerLight = new THREE.PointLight(0xffbc82, 12, 10, 2);
  centerLight.position.set(0, 2.7, 0.5);
  group.add(centerLight);

  const lampLights = [];
  [-2.7, 2.7].forEach((x) => {
    const light = new THREE.PointLight(0xffa45a, 7.2, 7, 2);
    light.position.set(x, 2.7, -0.9);
    group.add(light);
    lampLights.push(light);
  });

  const spot = new THREE.SpotLight(0xffd9ac, 22, 11, 0.78, 0.75, 1.6);
  spot.position.set(1.8, 3.3, 2.4);
  spot.target.position.set(0, 0.5, -0.3);
  spot.castShadow = true;
  spot.shadow.mapSize.setScalar(mobile ? 512 : 1024);
  spot.shadow.camera.near = 0.4;
  spot.shadow.camera.far = 12;
  spot.shadow.bias = -0.001;
  group.add(spot, spot.target);

  // 窗外冷光补一层，形成暖冷对比
  const moon = new THREE.PointLight(0xa8bfff, 11.5, 8, 2);
  moon.position.set(0, 2.3, -3.3);
  group.add(moon);
  const keeperLight = new THREE.PointLight(0xffce9e, 3.0, 3.5, 2);
  keeperLight.position.set(2.72, 1.41, -1.68);
  group.add(keeperLight);

  /* ---------------- 香炉烟与光尘 ---------------- */
  const smokeCount = 22;
  const smokePos = new Float32Array(smokeCount * 3);
  const smokeSeed = [];
  for (let i = 0; i < smokeCount; i++) {
    smokePos[i * 3] = -1.14 + (Math.random() - 0.5) * 0.12;
    smokePos[i * 3 + 1] = 1.24 + Math.random() * 1.2;
    smokePos[i * 3 + 2] = -0.73 + (Math.random() - 0.5) * 0.12;
    smokeSeed.push({ phase: Math.random() * 6.28, speed: 0.15 + Math.random() * 0.2, x: smokePos[i * 3], z: smokePos[i * 3 + 2] });
  }
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute("position", new THREE.BufferAttribute(smokePos, 3));
  const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({
    map: makeRadialTexture("rgba(226,216,198,0.42)", "rgba(200,190,172,0)"),
    color: 0xd8cbb6,
    size: 0.34,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    blending: THREE.NormalBlending,
    sizeAttenuation: true
  }));
  group.add(smoke);

  const dustCount = 34;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 8.2;
    dustPos[i * 3 + 1] = 0.8 + Math.random() * 2.4;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 6.4;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    map: makeRadialTexture("rgba(255,235,198,0.9)", "rgba(255,200,140,0)"),
    color: 0xffdfae,
    size: 0.055,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  }));
  group.add(dust);

  /* ---------------- 更新 ---------------- */
  function update(dt, t) {
    if (reducedMotion) return;
    keeper.update(t);
    for (const item of lamps) {
      item.node.rotation.z = Math.sin(t * 0.55 + item.phase) * 0.018;
      item.node.rotation.x = Math.cos(t * 0.42 + item.phase) * 0.012;
    }

    const flick = 0.94 + Math.sin(t * 2.3) * 0.035 + Math.sin(t * 6.1 + 0.8) * 0.02;
    centerLight.intensity = 12 * flick;
    lampLights[0].intensity = 7.2 * (0.95 + Math.sin(t * 1.9 + 1.1) * 0.05);
    lampLights[1].intensity = 7.2 * (0.95 + Math.sin(t * 2.2 + 2.4) * 0.05);

    const sp = smokeGeo.attributes.position;
    for (let i = 0; i < smokeSeed.length; i++) {
      const s = smokeSeed[i];
      let y = sp.getY(i) + dt * s.speed;
      if (y > 2.85) y = 1.18 + Math.random() * 0.16;
      sp.setY(i, y);
      sp.setX(i, s.x + Math.sin(t * 0.7 + s.phase) * 0.14 + (y - 1.2) * 0.06);
      sp.setZ(i, s.z + Math.cos(t * 0.5 + s.phase) * 0.1);
    }
    sp.needsUpdate = true;

    const dp = dustGeo.attributes.position;
    for (let i = 0; i < dustCount; i++) {
      dp.setY(i, dp.getY(i) + dt * 0.03);
      if (dp.getY(i) > 3.25) dp.setY(i, 0.75);
    }
    dp.needsUpdate = true;
  }

  return {
    group,
    cameraPos,
    cameraTarget,
    update,
    dispose() {
      group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            if (m.map) m.map.dispose();
            m.dispose();
          });
        }
      });
    }
  };
}
