import * as THREE from "three";
import {
  material,
  box,
  cylinder,
  createSky,
  createCloudTexture,
  createStoneLantern,
  createPine,
  createPlaqueTexture,
  createWindowTexture,
  createGlowSprite,
  makeRadialTexture
} from "./props.js?v=4";
import { addGardenPlants, addPondGarden, addPondLantern, addPracticeStones, gardenGround, POND, stoneGeometry } from "./garden.js?v=2";

/* ============================================================
 * 栖云坪外景
 * 云海浮岛、石径、松竹、溪桥与松风棋馆
 * ============================================================ */

const PATH_START_Z = 27.2;
const HALL_Z = -11;

function rand(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function pathX(z) {
  return Math.sin((z + 3) * 0.105) * 1.1;
}

function createBambooCluster(x, z, count, seed) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const r = rand(seed);
  const stalkMat = material(0x748f66);
  const joints = material(0x4d6d50);
  const leaves = new THREE.Group();
  const leafGeometry = new THREE.BufferGeometry();
  leafGeometry.setAttribute("position", new THREE.Float32BufferAttribute([
    0, 0, 0, 0.19, 0.039, -0.11, 0.33, 0.015, 0, 0.18, -0.018, 0.10, 0.17, 0.058, 0
  ], 3));
  leafGeometry.setIndex([0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]);
  leafGeometry.computeVertexNormals();
  const foliage = new THREE.InstancedMesh(leafGeometry, material(0xffffff, { side: THREE.DoubleSide }), count * 24);
  const dummy = new THREE.Object3D();
  const shade = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const angle = r() * Math.PI * 2;
    const dist = r() * 0.9;
    const h = 3.2 + r() * 2.6;
    const px = Math.cos(angle) * dist;
    const pz = Math.sin(angle) * dist;
    const stem = new THREE.Group();
    stem.position.set(px, 0, pz);
    stem.rotation.z = (r() - 0.5) * 0.12;
    g.add(stem);
    cylinder(stem, 0.025, 0.054, h, 7, 0, h / 2, 0, stalkMat);
    for (let n = 1; n <= 5; n++) {
      const y = h * (n / 6);
      const radius = 0.057 - 0.029 * n / 6;
      cylinder(stem, radius, radius, 0.032, 7, 0, y, 0, joints, { cast: false });
    }
    for (let n = 0; n < 4; n++) {
      const a = r() * Math.PI * 2;
      const y = h - 0.23 - n * 0.42;
      for (let j = 0; j < 6; j++) {
        const spread = 0.12 + j * 0.11;
        dummy.position.set(px - y * stem.rotation.z + Math.sin(a) * spread, y + j * 0.025, pz + Math.cos(a) * spread);
        dummy.rotation.set(j * 0.11 - 0.38, a + (j % 2 ? 0.59 : 2.4), -0.25 - r() * 0.44, "YXZ");
        dummy.scale.setScalar(0.67 + r() * 0.69);
        dummy.updateMatrix();
        const index = i * 24 + n * 6 + j;
        foliage.setMatrixAt(index, dummy.matrix);
        foliage.setColorAt(index, shade.setHSL(0.31 + r() * 0.115, 0.26 + r() * 0.22, 0.31 + r() * 0.22));
      }
    }
  }
  foliage.castShadow = true;
  leaves.add(foliage);
  g.add(leaves);
  g.userData.leaves = leaves;
  return g;
}

function createHangingLantern(x, y, z, scale = 1) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const dark = material(0x3a2519);
  const paper = material(0xffc27a, {
    emissive: 0xff9b45,
    emissiveIntensity: 1.45,
    roughness: 0.82,
    side: THREE.DoubleSide
  });
  const cord = box(g, 0.02, 0.5, 0.02, 0, 0.44, 0, dark, { cast: false });
  cylinder(g, 0.16, 0.16, 0.055, 10, 0, 0.2, 0, dark);
  const body = cylinder(g, 0.23, 0.29, 0.5, 12, 0, -0.06, 0, paper);
  cylinder(g, 0.2, 0.2, 0.05, 10, 0, -0.34, 0, dark);
  const tassel = cylinder(g, 0.012, 0.02, 0.3, 6, 0, -0.5, 0, material(0x9a5139), { cast: false });
  const glow = createGlowSprite(0xffb35e, 1.5, 0.72);
  glow.position.y = -0.05;
  g.add(glow);
  g.scale.setScalar(scale);
  g.userData.body = body;
  g.userData.tassel = tassel;
  g.userData.cord = cord;
  return g;
}

function createPondBridge(pondX, pondZ) {
  const g = new THREE.Group();
  g.position.set(pondX, 0, pondZ);
  const wood = material(0x856153);
  const woodDark = material(0x493c42);
  const plankCount = 23;
  const span = 10.9;
  const rail = (x) => 0.13 + Math.cos(x / span * Math.PI) * 0.71;
  for (const side of [-1, 1]) {
    for (const [offset, z, width] of [[-0.109, 0.77, 0.105], [0.76, 1.0, 0.049]]) {
      const points = Array.from({ length: 9 }, (_, i) => {
        const x = (i / 8 - 0.5) * span;
        return new THREE.Vector3(x, rail(x) + offset, side * z);
      });
      const beam = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, width, 6, false), woodDark);
      beam.castShadow = beam.receiveShadow = true;
      g.add(beam);
    }
  }
  for (let i = 0; i < plankCount; i++) {
    const t = i / (plankCount - 1);
    const x = -span / 2 + t * span;
    const y = rail(x);
    const tilt = Math.atan(-0.71 * Math.PI / span * Math.sin(x / span * Math.PI));
    box(g, span / (plankCount - 1) - 0.024, 0.085, 2.15, x, y, 0, i % 4 ? wood : woodDark, { rotZ: tilt });
    if (i % 2 === 0) {
      const mainPost = i === 0 || i === plankCount - 1 || i % 4 === 0;
      const postWidth = mainPost ? 0.12 : 0.044;
      for (const side of [-1, 1]) {
        box(g, postWidth, 0.75, postWidth, x, y + 0.38, side, woodDark, { cast: mainPost });
      }
    }
  }
  return g;
}

function createDistantIsland(x, y, z, scale, seed) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const rock = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 0.35, 3.1, 10, 3),
    material(0x626d92)
  );
  rock.position.y = -1.55;
  g.add(rock);
  const top = new THREE.Mesh(new THREE.CircleGeometry(3.15, 14), material(0x536c79));
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.02;
  top.receiveShadow = true;
  g.add(top);
  const tree = createPine(0.55 + (seed % 3) * 0.15);
  tree.position.set(0.7, 0, -0.4);
  g.add(tree);
  const tree2 = createPine(0.38 + (seed % 2) * 0.12);
  tree2.position.set(-1.1, 0, 0.9);
  g.add(tree2);
  g.scale.setScalar(scale);
  g.rotation.y = seed * 0.9;
  g.traverse((part) => { part.castShadow = false; });
  return g;
}

export function createExterior({ reducedMotion = false, mobile = false } = {}) {
  const group = new THREE.Group();
  const colliders = [];
  const platforms = [];
  const r = rand(20260317);

  const spawn = new THREE.Vector3(0, 0, PATH_START_Z);
  const exit = { x: 0, z: -1.2, yaw: Math.PI };
  // 馆舍碰撞体会让角色停在 z≈-6.6，提示范围必须覆盖这个落点。
  const interact = { x: 0, z: -4.6, radius: 2.3, label: "步入棋馆" };
  const bounds = { x: 0, z: 5, radius: 23.6 };

  /* ---------------- 天空与雾 ---------------- */
  const sky = createSky();
  group.add(sky);

  /* ---------------- 光照 ---------------- */
  const hemi = new THREE.HemisphereLight(0xbfcdf7, 0x607065, 1.6);
  group.add(hemi);

  const ambient = new THREE.AmbientLight(0xb2b8d6, 0.26);
  group.add(ambient);

  const sun = new THREE.DirectionalLight(0xe1d9f3, 1.3);
  sun.position.set(-25, 24, 8);
  sun.target.position.set(0, 0, -4);
  sun.castShadow = true;
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 90;
  sun.shadow.camera.left = -36;
  sun.shadow.camera.right = 36;
  sun.shadow.camera.top = 36;
  sun.shadow.camera.bottom = -36;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.045;
  group.add(sun, sun.target);

  const fill = new THREE.DirectionalLight(0xa5b9f5, 0.49);
  fill.position.set(26, 12, -20);
  group.add(fill);

  // 从出生点方向补一层暖光，减轻人物与馆舍正面的明暗对比。
  const bounce = new THREE.DirectionalLight(0xf5decb, 0.31);
  bounce.position.set(8, 10, 28);
  group.add(bounce);

  /* ---------------- 浮岛本体 ---------------- */
  const rockMat = material(0x626d70);
  const rockDark = material(0x4a585d);
  const islandRock = new THREE.Mesh(
    new THREE.CylinderGeometry(26, 4.5, 17, 22, 6),
    rockMat
  );
  islandRock.position.set(0, -8.65, 8);
  islandRock.castShadow = true;
  islandRock.receiveShadow = true;

  const pos = islandRock.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const angle = Math.atan2(pz, px);
    if (py > 8) continue;
    const wobble = Math.sin(angle * 3.1 + 1.2) * 0.42 + Math.sin(angle * 7.4) * 0.2;
    pos.setX(i, px * (1 + wobble * 0.04));
    pos.setZ(i, pz * (1 + wobble * 0.04));
  }
  pos.needsUpdate = true;
  islandRock.geometry.computeVertexNormals();
  group.add(islandRock);

  group.add(gardenGround());

  const grassEdge = new THREE.Mesh(new THREE.RingGeometry(25.7, 27.0, 46), material(0x4c665d, { side: THREE.DoubleSide }));
  grassEdge.rotation.x = -Math.PI / 2;
  grassEdge.position.set(0, -0.01, 8);
  group.add(grassEdge);

  // 岛缘碎石
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + r() * 0.16;
    const radius = 25.1 + r() * 0.9;
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5 + r() * 1.0, 1), i % 3 ? rockMat : rockDark);
    rock.position.set(Math.cos(a) * radius, -0.05 + r() * 0.18, 8 + Math.sin(a) * radius);
    rock.rotation.set(r() * 3, r() * 3, r() * 3);
    rock.scale.y = 0.55 + r() * 0.6;
    rock.castShadow = true;
    group.add(rock);
  }

  /* ---------------- 石径 ---------------- */
  const pathMatA = material(0x8a9490);
  const pathStone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  let stoneIndex = 0;
  for (let z = PATH_START_Z; z >= -4.15; z -= 1.32) {
    const x = pathX(z);
    const stone = new THREE.Mesh(
      stoneGeometry(0.92 + r() * 0.15, 0.10 + r() * 0.035, 100 + 247 * stoneIndex),
      pathStone
    );
    stone.position.set(x + (r() - 0.5) * 0.26, -0.115, z);
    stone.rotation.y = r() * Math.PI;
    stone.scale.set(1.24, 1, 0.73);
    stone.receiveShadow = true;
    group.add(stone);
    stoneIndex++;
  }

  // 路旁小石
  for (let i = 0; i < 42; i++) {
    const z = 26 - r() * 29;
    const side = r() > 0.5 ? 1 : -1;
    const x = pathX(z) + side * (1.7 + r() * 2.6);
    const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.055 + r() * 0.14, 0), r() > 0.5 ? pathMatA : rockMat);
    pebble.position.set(x, 0.025, z);
    pebble.rotation.set(r() * 3, r() * 3, r() * 3);
    pebble.receiveShadow = true;
    group.add(pebble);
  }

  /* ---------------- 溪流与木桥 ---------------- */
  const waterTime = addPondGarden(group);
  addPondLantern(group);
  addPracticeStones(group, platforms, pathStone);
  const bridge = createPondBridge(POND.x, POND.z);
  group.add(bridge);

  for (let i = 0; i < 12; i++) {
    const a = r() * Math.PI * 2;
    const rr = 0.86 + r() * 0.12;
    const stone = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.30 + r() * 0.3, 1),
      i % 2 ? rockMat : pathMatA
    );
    stone.position.set(-10.2 + Math.cos(a) * 5.4 * rr, 0.06, 8.4 + Math.sin(a) * 3.6 * rr);
    stone.rotation.set(r() * 3, r() * 3, r() * 3);
    stone.castShadow = true;
    group.add(stone);
  }

  // 池塘不可直接踏入，桥作为远景装饰
  colliders.push({ type: "ellipse", x: POND.x, z: POND.z, rx: POND.width, rz: POND.depth });
  colliders.push({ type: "circle", x: -6.3, z: 4.75, r: 0.37 });

  /* ---------------- 松树与竹林 ---------------- */
  const pineSpots = [
    [-5.75, 25.0, 1.48],
    [5.65, 23.4, 1.38],
    [-8.2, 18.5, 1.15],
    [-11.8, 13.5, 1.35],
    [8.6, 17.0, 0.95],
    [-14.5, -0.5, 1.5],
    [12.4, 1.6, 1.2],
    [-12.6, -8.2, 1.25],
    [14.3, -9.0, 1.05],
    [9.2, 5.2, 0.8]
  ];
  pineSpots.forEach(([x, z, s]) => {
    const pine = createPine(s);
    pine.position.set(x, 0, z);
    pine.rotation.y = r() * Math.PI * 2;
    group.add(pine);
    colliders.push({ type: "circle", x, z, r: 0.55 + s * 0.3 });
  });

  const bambooSpots = [
    [10.6, -3.4, 6],
    [13.1, 3.6, 7],
    [8.2, -12.8, 5],
    [-8.9, -12.0, 5]
  ];
  const bambooLeaves = [];
  bambooSpots.forEach(([x, z, n], i) => {
    const bamboo = createBambooCluster(x, z, n, 77 + i * 113);
    group.add(bamboo);
    bambooLeaves.push(bamboo.userData.leaves);
    colliders.push({ type: "circle", x, z, r: 1.05 });
  });

  /* ---------------- 岩石与草 ---------------- */
  const boulderSpots = [
    [-5.8, 22.8, 1.0],
    [5.2, 20.6, 0.8],
    [-6.4, 6.2, 0.7],
    [6.9, -1.6, 0.95],
    [-6.9, -2.9, 0.65],
    [4.8, 11.8, 0.55]
  ];
  boulderSpots.forEach(([x, z, s]) => {
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), rockMat);
    rock.position.set(x, s * 0.45, z);
    rock.scale.y = 0.7;
    rock.rotation.set(r() * 2, r() * 4, r() * 2);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
    colliders.push({ type: "circle", x, z, r: s * 0.95 });
  });

  addGardenPlants(group, pathX, mobile);

  /* ---------------- 石灯 ---------------- */
  const lanternSpots = [
    [2.9, 24.1, 0.93],
    [-2.63, 18.65, 0.8],
    [3.4, 15.4, 0.85],
    [-2.62, 8.05, 0.8],
    [3.5, 3.4, 0.85],
    [-3.4, -1.8, 0.8]
  ];
  const lampPool = makeRadialTexture("rgba(255,191,114,0.28)", "rgba(255,165,107,0)");
  const poolGeometry = new THREE.PlaneGeometry(3.35, 3.35);
  const poolMaterial = new THREE.MeshBasicMaterial({ map: lampPool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  lanternSpots.forEach(([x, z, s]) => {
    const lamp = createStoneLantern(s);
    lamp.position.set(x, 0, z);
    lamp.rotation.y = r() * 0.5;
    group.add(lamp);
    const pool = new THREE.Mesh(poolGeometry, poolMaterial);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(x, 0.028, z);
    pool.scale.setScalar(s);
    group.add(pool);
    colliders.push({ type: "circle", x, z, r: 0.4 * s });
  });

  /* ---------------- 松风棋馆 ---------------- */
  const hall = new THREE.Group();
  hall.position.set(0, 0, HALL_Z);
  group.add(hall);

  const stoneBase = material(0x718184);
  const wood = material(0x825342);
  const woodDark = material(0x4a3439);
  const plaster = material(0xb4a899);
  const roofMat = material(0x3d5268, { side: THREE.DoubleSide });
  const roofDark = material(0x293b54, { side: THREE.DoubleSide });
  const bronze = material(0xba9864, { roughness: 0.68 });
  const windowLight = material(0xdbac7a, { emissive: 0xd38c50, emissiveIntensity: 0.55 });

  // 台基与台阶
  box(hall, 10.6, 0.55, 8.4, 0, 0.275, 0, stoneBase);
  box(hall, 9.4, 0.16, 7.2, 0, 0.63, 0, wood);
  for (let i = 0; i < 3; i++) {
    const h = 0.17 + i * 0.17;
    const z = 4.88 - i * 0.37;
    box(hall, 3.30 - i * 0.10, h, 0.61, 0, h / 2, z, stoneBase);
    box(hall, 3.41 - i * 0.10, 0.055, 0.65, 0, h + 0.014, z, pathMatA, { cast: false });
  }

  // 后墙与侧墙
  box(hall, 9.2, 3.85, 0.34, 0, 2.52, -3.5, plaster);
  box(hall, 0.34, 3.85, 7.0, -4.6, 2.52, 0, plaster);
  box(hall, 0.34, 3.85, 7.0, 4.6, 2.52, 0, plaster);

  // 前墙：门洞两侧与门楣
  box(hall, 3.15, 3.85, 0.34, -2.9, 2.52, 3.5, plaster);
  box(hall, 3.15, 3.85, 0.34, 2.9, 2.52, 3.5, plaster);
  box(hall, 2.65, 1.18, 0.34, 0, 3.86, 3.5, plaster);

  // 门框、门扇与暖光
  box(hall, 0.22, 2.9, 0.3, -1.38, 2.06, 3.42, woodDark);
  box(hall, 0.22, 2.9, 0.3, 1.38, 2.06, 3.42, woodDark);
  box(hall, 3.05, 0.24, 0.34, 0, 3.45, 3.4, woodDark);
  const recess = material(0x8e5d4d, { emissive: 0xb04d27, emissiveIntensity: 0.55 });
  const doors = material(0x714d43);
  const litPaper = material(0xf4c58e, { emissive: 0xef9c51, emissiveIntensity: 1.08 });
  box(hall, 2.52, 2.61, 0.08, 0, 1.91, 2.52, recess, { cast: false });
  box(hall, 1.34, 2.11, 0.11, 0, 1.81, 2.60, litPaper, { cast: false });
  for (const x of [-0.47, -0.15, 0.15, 0.47]) {
    box(hall, 0.038, 2.12, 0.05, x, 1.81, 2.68, doors, { cast: false });
  }
  for (const y of [1.22, 1.84, 2.43]) {
    box(hall, 1.39, 0.045, 0.05, 0, y, 2.68, doors, { cast: false });
  }
  box(hall, 2.6, 0.083, 0.22, 0, 0.64, 3.46, bronze, { cast: false });
  box(hall, 2.7, 0.10, 0.18, 0, 3.36, 3.57, bronze, { cast: false });
  for (const side of [-1, 1]) {
    box(hall, 0.29, 2.52, 0.11, side * 1.13, 1.92, 3.53, wood, { rotY: side * 0.25 });
    box(hall, 0.039, 2.52, 0.046, side * 1.01, 1.92, 3.596, bronze, { cast: false });
    box(hall, 0.061, 0.16, 0.063, side * 1.08, 1.54, 3.627, bronze, { cast: false });
  }
  const entryLight = createGlowSprite(0xffb467, 3.7, 0.19);
  entryLight.position.set(0, 1.50, 3.56);
  hall.add(entryLight);
  box(hall, 1.12, 2.5, 0.09, -1.92, 1.92, 3.33, wood, { rotY: -0.16 });
  box(hall, 1.12, 2.5, 0.09, 1.92, 1.92, 3.33, wood, { rotY: 0.16 });

  // 牌匾
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 0.86),
    new THREE.MeshBasicMaterial({ map: createPlaqueTexture("松风棋馆", "栖云坪 · 灯夕") })
  );
  plaque.position.set(0, 3.86, 3.69);
  hall.add(plaque);

  // 前窗
  [-3.28, 3.28].forEach((x) => {
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(1.75, 1.18),
      windowLight
    );
    win.position.set(x, 2.35, 3.69);
    hall.add(win);
    box(hall, 1.94, 0.09, 0.16, x, 2.97, 3.69, woodDark, { cast: false });
    box(hall, 1.94, 0.09, 0.16, x, 1.73, 3.69, woodDark, { cast: false });
    box(hall, 0.09, 1.3, 0.16, x - 0.95, 2.35, 3.69, woodDark, { cast: false });
    box(hall, 0.09, 1.3, 0.16, x + 0.95, 2.35, 3.69, woodDark, { cast: false });
    for (let i = -1; i <= 1; i++) {
      box(hall, 0.043, 1.2, 0.041, x + i * 0.46, 2.35, 3.73, woodDark, { cast: false });
    }
    for (const y of [2.08, 2.60]) box(hall, 1.83, 0.045, 0.04, x, y, 3.73, woodDark, { cast: false });
    box(hall, 2.16, 0.09, 0.33, x, 1.64, 3.76, bronze, { cast: false });
  });

  // 侧窗
  [-1, 1].forEach((side) => {
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 1.1),
      windowLight
    );
    win.position.set(side * 4.79, 2.3, -0.2);
    win.rotation.y = side * Math.PI / 2;
    hall.add(win);
  });

  // 檐柱
  [-4.68, -1.63, 1.63, 4.68].forEach((x) => {
    cylinder(hall, 0.16, 0.20, 3.65, 14, x, 2.52, 3.88, wood);
    cylinder(hall, 0.24, 0.31, 0.21, 10, x, 0.71, 3.88, stoneBase);
    cylinder(hall, 0.21, 0.22, 0.055, 12, x, 0.85, 3.88, bronze, { cast: false });
  });

  const halfX = 6.25;
  const eaveY = 4.45;
  const ridgeY = 6.55;
  const frontZ = 5.1;
  const roofPoint = (x, depth, side, offset = 0) => new THREE.Vector3(
    x * (0.83 + depth * 0.17),
    ridgeY - (ridgeY - eaveY) * (1 - (1 - depth) ** 1.58) + (Math.abs(x) / halfX) ** 6 * (0.25 + depth ** 4 * 0.63) + offset,
    side * (frontZ * depth + 0.22 * depth ** 4 * (Math.abs(x) / halfX) ** 4)
  );
  const columns = 42;
  const rows = 12;
  for (const side of [-1, 1]) {
    const vertices = [], indices = [], tilePositions = [];
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= columns; col++) {
        const x = (col / columns * 2 - 1) * halfX;
        vertices.push(...roofPoint(x, row / rows, side));
        if (row === 0 || col === 0) continue;
        const i = row * (columns + 1) + col;
        indices.push(i, i - 1, i - columns - 1, i - 1, i - columns - 2, i - columns - 1);
      }
    }
    const roofGeometry = new THREE.BufferGeometry();
    roofGeometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    roofGeometry.setIndex(indices);
    roofGeometry.computeVertexNormals();
    const roof = new THREE.Mesh(roofGeometry, roofMat);
    roof.castShadow = roof.receiveShadow = true;
    hall.add(roof);

    // 瓦垄合并成单个网格，并用不同厚度的曲线收住檐口。
    for (let col = 0; col <= columns; col++) {
      const x = (col / columns * 2 - 1) * halfX;
      const curve = new THREE.CatmullRomCurve3([0, 0.24, 0.54, 0.8, 1].map((t) => roofPoint(x, t, side, 0.021)));
      const tube = new THREE.TubeGeometry(curve, 11, 0.062, 5, false);
      const geometry = tube.toNonIndexed();
      for (const value of geometry.attributes.position.array) tilePositions.push(value);
      geometry.dispose();
      tube.dispose();
    }
    const tileGeometry = new THREE.BufferGeometry();
    tileGeometry.setAttribute("position", new THREE.Float32BufferAttribute(tilePositions, 3));
    tileGeometry.computeVertexNormals();
    hall.add(new THREE.Mesh(tileGeometry, material(0x4e617b)));
    for (const [row, offset, thickness, mat] of [[1, -0.079, 0.13, roofDark], [0.989, -0.18, 0.045, bronze]]) {
      const curve = new THREE.CatmullRomCurve3([-1, -0.88, -0.59, 0, 0.59, 0.88, 1].map((x) => roofPoint(x * halfX, row, side, offset)));
      const lip = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, thickness, 8, false), mat);
      lip.castShadow = mat === roofDark;
      hall.add(lip);
    }
    for (const x of [-halfX, halfX]) {
      const curve = new THREE.CatmullRomCurve3([0, 0.26, 0.58, 0.83, 1].map((t) => roofPoint(x, t, side, 0.055)));
      hall.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.11, 8, false), roofDark));
    }
  }
  const ridge = new THREE.CatmullRomCurve3([-1.05, -0.88, -0.61, 0, 0.61, 0.88, 1.05].map((x) => roofPoint(x * halfX, 0, 1, 0.11)));
  hall.add(new THREE.Mesh(new THREE.TubeGeometry(ridge, 36, 0.125, 9, false), roofDark));
  for (const side of [-1, 1]) {
    const tail = roofPoint(side * halfX * 1.06, 0, 1, 0.15);
    const finial = new THREE.Mesh(new THREE.IcosahedronGeometry(0.175, 1), bronze);
    finial.scale.set(1.05, 1.29, 0.8);
    finial.position.copy(tail);
    hall.add(finial);
  }

  // 檐下横梁与斗拱
  box(hall, 10.6, 0.24, 0.3, 0, 4.22, 3.5, woodDark);
  box(hall, 9.93, 0.09, 0.13, 0, 1.04, 3.75, woodDark, { cast: false });
  box(hall, 9.89, 0.07, 0.14, 0, 4.08, 3.79, bronze, { cast: false });
  const turquoise = material(0x487c81);
  for (let i = -3; i <= 3; i++) {
    box(hall, 0.18, 0.40, 0.65, i * 1.38, 4.38, 3.75, woodDark);
    box(hall, 0.35, 0.089, 0.65, i * 1.38, 4.29, 3.86, turquoise, { cast: false });
    box(hall, 0.24, 0.056, 0.66, i * 1.38, 4.18, 3.79, bronze, { cast: false });
  }

  // 门前灯笼
  const hanging = [];
  [-2.11, 2.11].forEach((x, i) => {
    const lamp = createHangingLantern(x, 3.66, 4.10, 0.78);
    hall.add(lamp);
    hanging.push({ node: lamp, phase: i * 1.7 });
  });

  // 门外暖光
  const porchLight = new THREE.PointLight(0xffa85c, 22, 14, 2);
  porchLight.position.set(0, 2.65, 2.8);
  hall.add(porchLight);
  const innerLight = new THREE.PointLight(0xff9c50, 14, 9, 2);
  innerLight.position.set(0, 1.9, 1.8);
  hall.add(innerLight);

  // 馆舍碰撞体
  colliders.push({ type: "box", minX: -5.6, maxX: 5.6, minZ: HALL_Z - 4.4, maxZ: HALL_Z + 4.0 });
  colliders.push({ type: "box", minX: -1.71, maxX: 1.71, minZ: HALL_Z + 3.82, maxZ: HALL_Z + 5.205 });

  /* ---------------- 远景浮岛 ---------------- */
  [
    [-48, -7.5, -40, 1.8, 1],
    [54, -8.5, -52, 2.2, 2],
    [-62, -1.0, 10, 1.3, 3],
    [44, 2.5, 32, 1.0, 4],
    [-52, 15.0, -86, 2.1, 5],
    // 棋馆后方更高的浮岛，让入门第一眼就能看见云海上的岛影
    [-30, 9.5, -58, 1.6, 6],
    [27, 12.5, -70, 1.9, 7],
    [58, 5.5, -38, 1.25, 8],
    [-33, -2.5, 0, 0.85, 9]
  ].forEach(([x, y, z, s, seed]) => {
    group.add(createDistantIsland(x, y, z, s, seed));
  });

  /* ---------------- 云海 ---------------- */
  const cloudTextures = [createCloudTexture(0), createCloudTexture(3), createCloudTexture(7)];
  const seaLayers = cloudTextures.map((texture, i) => {
    const tex = texture.clone();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(260, 200),
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.74 - i * 0.14,
        depthWrite: false,
        side: THREE.DoubleSide,
        color: 0xc6d4fb,
        fog: true
      })
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -7.5 - i * 4.3, 0);
    sea.renderOrder = -2 + i;
    group.add(sea);
    return sea;
  });

  const cloudSprites = [];
  for (let i = 0; i < (mobile ? 12 : 20); i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: cloudTextures[i % cloudTextures.length],
      transparent: true,
      depthWrite: false,
      opacity: 0.2 + r() * 0.28,
      color: 0xc4d0f4,
      fog: true
    }));
    const angle = r() * Math.PI * 2;
    const radius = 36 + r() * 78;
    sprite.position.set(Math.cos(angle) * radius, -6 + r() * 15, Math.sin(angle) * radius);
    const sx = 22 + r() * 34;
    sprite.scale.set(sx, sx * 0.38, 1);
    group.add(sprite);
    cloudSprites.push({ node: sprite, speed: 0.012 + r() * 0.024, baseX: sprite.position.x });
  }

  /* ---------------- 萤火与飘浮光点 ---------------- */
  const fireflyCount = mobile ? 18 : 32;
  const fireflyPos = new Float32Array(fireflyCount * 3);
  const fireflyData = [];
  for (let i = 0; i < fireflyCount; i++) {
    const inBamboo = i % 3 === 0;
    const cx = inBamboo ? 10.5 : (i % 2 ? -5.5 : 4.6);
    const cz = inBamboo ? -2.5 : 18 - r() * 22;
    const x = cx + (r() - 0.5) * 8;
    const y = 0.5 + r() * 2.7;
    const z = cz + (r() - 0.5) * 8;
    fireflyPos[i * 3] = x;
    fireflyPos[i * 3 + 1] = y;
    fireflyPos[i * 3 + 2] = z;
    fireflyData.push({ x, y, z, phase: r() * Math.PI * 2, speed: 0.2 + r() * 0.35 });
  }
  const fireflyGeo = new THREE.BufferGeometry();
  fireflyGeo.setAttribute("position", new THREE.BufferAttribute(fireflyPos, 3));
  const fireflyMat = new THREE.PointsMaterial({
    map: makeRadialTexture("rgba(255,236,184,1)", "rgba(255,170,72,0)"),
    color: 0xffd7a0,
    size: 0.16,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  const fireflies = new THREE.Points(fireflyGeo, fireflyMat);
  group.add(fireflies);

  const moteCount = mobile ? 11 : 18;
  const motePos = new Float32Array(moteCount * 3);
  const moteData = [];
  for (let i = 0; i < moteCount; i++) {
    const x = (r() - 0.5) * 24;
    const y = 1 + r() * 5;
    const z = 22 - r() * 30;
    motePos[i * 3] = x;
    motePos[i * 3 + 1] = y;
    motePos[i * 3 + 2] = z;
    moteData.push({ y, phase: r() * 6.28, drift: 0.08 + r() * 0.12 });
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({
    map: makeRadialTexture("rgba(255,238,210,0.9)", "rgba(255,196,120,0)"),
    color: 0xffe0b0,
    size: 0.13,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  }));
  group.add(motes);

  /* ---------------- 更新 ---------------- */
  function update(dt, t) {
    if (reducedMotion) return;
    // 灯笼轻晃
    for (const item of hanging) {
      item.node.rotation.z = Math.sin(t * 0.9 + item.phase) * 0.035;
      item.node.rotation.x = Math.cos(t * 0.7 + item.phase) * 0.025;
    }

    // 门内灯火呼吸
    const flicker = 0.85 + Math.sin(t * 2.1) * 0.06 + Math.sin(t * 5.7 + 1.2) * 0.035;
    porchLight.intensity = 22 * flicker;
    innerLight.intensity = 14 * (0.9 + Math.sin(t * 1.5 + 2.2) * 0.08);

    // 云海缓慢流动
    for (let i = 0; i < seaLayers.length; i++) {
      const tex = seaLayers[i].material.map;
      tex.offset.x = (t * (0.0035 + i * 0.0012)) % 1;
      tex.offset.y = Math.sin(t * 0.02 + i) * 0.01;
    }
    for (const c of cloudSprites) {
      c.node.position.x = c.baseX + Math.sin(t * c.speed + c.baseX * 0.05) * 3.5;
    }

    // 萤火
    const fp = fireflyGeo.attributes.position;
    for (let i = 0; i < fireflyData.length; i++) {
      const d = fireflyData[i];
      fp.setX(i, d.x + Math.sin(t * d.speed + d.phase) * 0.48);
      fp.setY(i, d.y + Math.sin(t * d.speed * 1.6 + d.phase * 1.3) * 0.3);
      fp.setZ(i, d.z + Math.cos(t * d.speed * 0.8 + d.phase) * 0.42);
    }
    fp.needsUpdate = true;
    fireflyMat.opacity = 0.72 + Math.sin(t * 1.7) * 0.16;

    // 高处光尘
    const mp = moteGeo.attributes.position;
    for (let i = 0; i < moteData.length; i++) {
      const d = moteData[i];
      let y = d.y + Math.sin(t * 0.16 + d.phase) * 1.4;
      if (y < 0.4) y += 5.6;
      mp.setY(i, y);
      mp.setX(i, mp.getX(i) + Math.sin(t * d.drift + d.phase) * dt * 0.05);
    }
    mp.needsUpdate = true;

    waterTime.value = t;
    bambooLeaves.forEach((leaves, index) => {
      leaves.rotation.z = Math.sin(t * 0.86 + index * 1.24) * 0.01;
    });
  }

  return {
    group,
    colliders,
    platforms,
    spawn,
    exit,
    interact,
    bounds,
    pathX,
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
