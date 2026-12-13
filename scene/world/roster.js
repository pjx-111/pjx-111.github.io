import * as THREE from "three";
import { box, cylinder, material } from "./props.js?v=4";
import {
  animateCharacter, createCharacter, group, line, loft, mesh, oval, strand, HIP, THIGH, SHIN
} from "./character.js?v=3";

const STORAGE_KEY = "wuziqi.cloud-character";
const SIDES = [-1, 1];

export const roster = [
  { id: "guide", name: "栖云坪引路人", description: "粉辫、弯角与一盏引路纸灯", color: "#f1a2ad", create: createCharacter },
  { id: "asun", name: "机关小侍 · 阿榫", description: "灯笼面罩，木胎铜骨，弹簧腿", color: "#e6ae6c", create: createRobot },
  { id: "qinglan", name: "竹院巡客 · 青岚", description: "竹笠、短披肩与背负的对弈棋盒", color: "#8dcbbb", create: () => createResident(false) },
  { id: "yanqiu", name: "棋馆守席 · 砚秋", description: "月白长衣、墨色下摆与一串铜铃", color: "#c1bcde", create: () => createResident(true) }
];

export function selectedCharacter() {
  try {
    return roster.find((entry) => entry.id === localStorage.getItem(STORAGE_KEY)) ?? roster[0];
  } catch {
    return roster[0];
  }
}

export function rememberCharacter(id) {
  try { localStorage.setItem(STORAGE_KEY, id); } catch { /* 本次选择仍然有效 */ }
}

function ring(parent, mat, radius, tube, x, y, z) {
  const part = mesh(parent, new THREE.TorusGeometry(radius, tube, 6, 20), mat, false);
  part.position.set(x, y, z);
  return part;
}

function rig(avatar, shoulder, hipWidth) {
  const head = group(avatar, 0, shoulder + 0.29, 0);
  const arms = SIDES.map((side) => {
    const arm = group(avatar, side * hipWidth * 2.0, shoulder);
    const elbow = group(arm, 0, -0.168);
    return { arm, elbow };
  });
  const legs = SIDES.map((side) => {
    const hip = group(avatar, side * hipWidth, HIP);
    const knee = group(hip, 0, -THIGH);
    const foot = group(knee, 0, -SHIN);
    return { hip, knee, foot };
  });
  return { head, arms, legs };
}

function createRobot() {
  const avatar = new THREE.Group();
  const joints = rig(avatar, 1.04, 0.115);
  const { head, arms, legs } = joints;
  const lacquer = material(0x9d5440);
  const wood = material(0xbe7950);
  const ink = material(0x302e32);
  const bronze = material(0xc5894d, { roughness: 0.55, metalness: 0.23 });
  const jade = material(0x4d8f87);
  const paper = material(0xffd799, { emissive: 0xf8a856, emissiveIntensity: 0.4 });
  const eye = material(0x432c33);

  loft(avatar, lacquer, [[0.68, 0.13, 0.105], [0.76, 0.218, 0.155], [0.95, 0.23, 0.15], [1.065, 0.18, 0.12], [1.102, 0.11, 0.09]]);
  oval(avatar, wood, 0, 0.894, 0.10, 0.18, 0.157, 0.091);
  oval(avatar, jade, 0, 0.895, 0.188, 0.087, 0.084, 0.025);
  ring(avatar, bronze, 0.083, 0.009, 0, 0.895, 0.21);
  oval(avatar, paper, 0, 0.895, 0.216, 0.025, 0.026, 0.01, false);
  const spring = group(avatar, 0, 0.91, -0.145);
  oval(spring, ink, 0, 0, -0.014, 0.136, 0.12, 0.05);
  ring(spring, bronze, 0.12, 0.014, 0, 0, -0.047);
  const key = group(spring, 0, 0, -0.095);
  cylinder(key, 0.023, 0.023, 0.10, 12, 0, 0, 0.028, bronze, { rotX: Math.PI / 2 });
  for (const side of SIDES) {
    const loop = ring(key, bronze, 0.05, 0.013, side * 0.055, 0, -0.015);
    loop.scale.y = 0.72;
  }
  cylinder(avatar, 0.057, 0.080, 0.16, 14, 0, 1.15, 0, bronze);
  oval(head, lacquer, 0, 0, 0, 0.253, 0.208, 0.193);
  oval(head, bronze, 0, -0.012, 0.149, 0.213, 0.150, 0.092);
  oval(head, paper, 0, -0.011, 0.169, 0.183, 0.125, 0.083);
  const eyes = SIDES.map((side) => oval(head, eye, side * 0.078, 0.004, 0.246, 0.026, 0.039, 0.009, false));
  line(head, eye, [[-0.026, -0.049, 0.249], [0, -0.059, 0.253], [0.026, -0.049, 0.249]], 0.006);
  cylinder(head, 0.18, 0.23, 0.045, 24, 0, 0.133, 0, ink);
  const handle = ring(head, bronze, 0.064, 0.009, 0, 0.212, 0);
  handle.scale.y = 1.15;
  for (const [index, side] of SIDES.entries()) {
    oval(head, jade, side * 0.23, -0.015, 0, 0.042, 0.059, 0.055);
    const { arm, elbow } = arms[index];
    oval(arm, bronze, 0, 0, 0, 0.074, 0.074, 0.073);
    cylinder(arm, 0.039, 0.044, 0.16, 12, 0, -0.09, 0, ink);
    oval(elbow, jade, 0, -0.09, 0, 0.063, 0.104, 0.069);
    oval(elbow, bronze, 0, -0.187, 0.012, 0.053, 0.043, 0.058);
    const { hip, knee, foot } = legs[index];
    cylinder(hip, 0.052, 0.042, THIGH, 12, 0, -THIGH / 2, 0, lacquer);
    cylinder(knee, 0.036, 0.038, SHIN, 12, 0, -SHIN / 2, 0, ink);
    for (let i = 0; i < 5; i++) {
      cylinder(knee, 0.055, 0.055, 0.024, 12, 0, -0.045 - i * 0.054, 0, bronze, { cast: false });
    }
    oval(foot, jade, 0, -0.046, 0.043, 0.077, 0.044, 0.108);
  }
  return animateCharacter(avatar, {
    ...joints, scale: [1.15, 0.76, 1.15], gait: 1.2, jumpStyle: 1.4,
    blink(value) { eyes.forEach((eyePart) => { eyePart.scale.y = value ? 0.009 : 0.042; }); },
    accessories({ time, movement, air, impact }) {
      key.rotation.z = Math.sin(time * 2.1) * 0.17 + movement * time * 0.4 + air * 0.7;
      handle.rotation.x = -0.3 * air + impact * 0.5;
      paper.emissiveIntensity = 0.39 + air * 0.19;
    }
  });
}

function residentFace(head, skin, ink, hair, trim) {
  loft(head, skin, [[-0.145, 0.018, 0.04], [-0.115, 0.098, 0.096], [-0.064, 0.142, 0.125],
    [0.021, 0.155, 0.138], [0.101, 0.139, 0.118], [0.163, 0.082, 0.071], [0.18, 0.002, 0.002]], 32);
  oval(head, hair, 0, 0.054, -0.057, 0.164, 0.168, 0.125);
  strand(head, hair, [[-0.068, 0.189, 0.018, 0.043, 0.022], [-0.029, 0.165, 0.075, 0.051, 0.024],
    [0.042, 0.119, 0.114, 0.046, 0.022], [0.104, 0.088, 0.103, 0.004, 0.004]], { sides: 14 });
  const blush = material(0xde968d);
  const eyes = [];
  for (const side of SIDES) {
    const eyeSocket = group(head, side * 0.060, -0.006, 0.128);
    eyeSocket.rotation.y = side * 0.36;
    eyes.push(eyeSocket);
    oval(eyeSocket, trim, 0, 0, 0, 0.032, 0.033, 0.012, false);
    oval(eyeSocket, ink, 0.002, 0, 0.010, 0.017, 0.026, 0.005, false);
    oval(eyeSocket, trim, -0.004, 0.011, 0.014, 0.006, 0.008, 0.004, false);
    line(eyeSocket, hair, [[-0.030, 0.010, 0.005], [-0.015, 0.028, 0.008], [0.015, 0.030, 0.008], [0.034, 0.015, 0.002]], 0.0045);
    const cheek = oval(head, blush, side * 0.099, -0.045, 0.101, 0.022, 0.009, 0.005, false);
    cheek.rotation.y = side * 0.66;
    strand(head, hair, [[side * 0.058, 0.166, 0.058, 0.027, 0.02], [side * 0.112, 0.116, 0.105, 0.041, 0.025],
      [side * 0.142, 0.034, 0.098, 0.027, 0.024], [side * 0.124, -0.078, 0.078, 0.002, 0.002]]);
  }
  line(head, material(0x945763), [[-0.018, -0.075, 0.121], [0, -0.081, 0.127], [0.018, -0.075, 0.121]], 0.0038);
  return (closed) => { eyes.forEach((eyeSocket) => { eyeSocket.scale.y = closed ? 0.16 : 1; }); };
}

function createResident(keeper, seated = false) {
  const avatar = new THREE.Group();
  const joints = rig(avatar, 1.08, 0.079);
  const { head, arms, legs } = joints;
  const silk = material(keeper ? 0xd9dbe8 : 0x79b2a3);
  const deep = material(keeper ? 0x3b3c60 : 0x254c54);
  const trim = material(keeper ? 0xf2e2bf : 0xd3e1c0);
  const gold = material(0xc69959, { roughness: 0.58, metalness: 0.16 });
  const hair = material(keeper ? 0x30324c : 0x243f46);
  const skin = material(keeper ? 0xf0c5ad : 0xe3b795);
  const blink = residentFace(head, skin, deep, hair, trim);
  oval(avatar, skin, 0, 1.185, 0, 0.056, 0.096, 0.054);
  loft(avatar, silk, [[0.70, 0.141, 0.095], [0.81, 0.113, 0.085], [0.94, 0.156, 0.106],
    [1.07, 0.16, 0.091], [1.151, 0.073, 0.067]]);
  loft(avatar, deep, [[0.76, 0.135, 0.096], [0.79, 0.137, 0.099], [0.823, 0.117, 0.09]]);
  for (const side of SIDES) {
    line(avatar, trim, [[side * 0.058, 1.155, 0.048], [side * 0.070, 1.08, 0.075],
      [0, 0.991, 0.113], [-side * 0.062, 0.927, 0.103]], 0.012);
  }
  const cloth = group(avatar, 0, 0.79, -0.012);
  if (keeper) {
    oval(head, hair, 0, 0.134, -0.113, 0.115, 0.098, 0.102);
    line(head, gold, [[-0.128, 0.119, -0.13], [0, 0.154, -0.152], [0.122, 0.187, -0.16]], 0.008);
    oval(head, trim, 0.119, 0.19, -0.16, 0.019, 0.023, 0.016, false);
    if (seated) {
      oval(avatar, deep, 0, 0.57, 0.09, 0.28, 0.128, 0.28);
    } else {
      for (const side of SIDES) {
        strand(cloth, deep, [[side * 0.065, 0, -0.073, 0.083, 0.023], [side * 0.088, -0.25, -0.117, 0.101, 0.021],
          [side * 0.109, -0.427, -0.127, 0.091, 0.016], [side * 0.121, -0.564, -0.13, 0.067, 0.004]]);
        line(cloth, gold, [[side * 0.058, -0.065, -0.094], [side * 0.118, -0.254, -0.148],
          [side * 0.161, -0.441, -0.15], [side * 0.144, -0.557, -0.135]], 0.0045);
      }
    }
  } else {
    const bamboo = material(0xa48e57);
    const hat = loft(head, bamboo, [[0.097, 0.236, 0.212], [0.115, 0.237, 0.21], [0.19, 0.142, 0.132], [0.234, 0.013, 0.013]], 36);
    hat.rotation.z = 0.13;
    const brim = ring(head, trim, 0.231, 0.009, 0, 0.105, 0);
    brim.rotation.x = Math.PI / 2;
    brim.rotation.y = -0.13;
    brim.scale.y = 0.88;
    for (const side of SIDES) {
      strand(cloth, silk, [[side * 0.074, 0.341, -0.056, 0.1, 0.02], [side * 0.092, 0.187, -0.119, 0.131, 0.024],
        [side * 0.118, 0.035, -0.139, 0.115, 0.017], [side * 0.157, -0.09, -0.16, 0.039, 0.006]]);
    }
    const kit = group(avatar, 0.036, 0.86, -0.168);
    kit.rotation.z = -0.26;
    box(kit, 0.26, 0.30, 0.103, 0, 0, 0, deep);
    box(kit, 0.267, 0.065, 0.116, 0, 0.113, 0, gold);
    box(kit, 0.221, 0.177, 0.014, 0, -0.018, -0.057, silk, { cast: false });
    ring(kit, trim, 0.042, 0.006, 0, -0.012, -0.07);
    line(avatar, gold, [[-0.114, 1.102, 0.058], [-0.053, 1.022, 0.104], [0.054, 0.897, 0.113], [0.126, 0.793, 0.065]], 0.012);
  }

  const charm = group(avatar, 0.127, 0.788, 0.082);
  for (let i = 0; i < 3; i++) {
    const y = -0.054 - i * 0.033;
    line(charm, trim, [[0, 0, 0], [0.032 - i * 0.021, y, 0.021]], 0.0045, 5);
    oval(charm, gold, 0.032 - i * 0.021, y, 0.021, 0.016, 0.02, 0.015, false);
  }
  for (const [index, side] of SIDES.entries()) {
    const { arm, elbow } = arms[index];
    loft(arm, silk, [[-0.185, 0.047, 0.05], [-0.063, 0.06, 0.059], [0.025, 0.057, 0.055]], 16);
    loft(elbow, keeper ? silk : deep, [[-0.198, 0.049, 0.053], [-0.165, 0.077, 0.064],
      [-0.072, 0.068, 0.056], [0.026, 0.046, 0.048]], 18);
    oval(elbow, trim, 0, -0.184, 0, 0.053, 0.016, 0.055);
    oval(elbow, skin, 0, -0.224, 0.005, 0.034, 0.048, 0.031);
    arm.rotation.z = side * 0.25;
    if (seated) {
      arm.rotation.x = -0.49;
      elbow.rotation.x = -1.12;
      continue;
    }
    const { hip, knee, foot } = legs[index];
    oval(hip, deep, 0, -0.128, 0, 0.071, 0.202, 0.067);
    loft(knee, silk, [[-0.325, 0.047, 0.051], [-0.219, 0.051, 0.049], [-0.105, 0.052, 0.054], [0.05, 0.045, 0.044]], 16);
    line(knee, trim, [[-0.025, -0.13, 0.047], [0.027, -0.17, 0.05], [-0.026, -0.21, 0.047], [0.025, -0.25, 0.047]], 0.005, 8);
    oval(foot, trim, 0, -0.066, 0.048, 0.062, 0.024, 0.103);
    oval(foot, deep, 0, -0.034, 0.047, 0.061, 0.043, 0.104);
  }

  if (seated) {
    avatar.position.y = -0.43;
    const root = new THREE.Group();
    root.add(avatar);
    return { root, update(time) {
      head.rotation.z = Math.sin(time * 0.56) * 0.034;
      blink(time % 4.2 > 4.07);
    } };
  }
  return animateCharacter(avatar, {
    ...joints, blink, scale: keeper ? [0.96, 1.11, 0.96] : [0.92, 1.035, 0.92],
    gait: keeper ? 0.95 : 1.04, jumpStyle: keeper ? 0.8 : 1.12,
    accessories({ sway, step, movement, air, impact }) {
      cloth.rotation.x = movement * 0.14 + air * 0.21 - impact * 0.10;
      cloth.rotation.z = sway * 0.33 + step * movement * 0.03;
      charm.rotation.x = -step * movement * 0.18 - air * 0.37 + impact * 0.31;
    }
  });
}

export function createSeatedKeeper() {
  return createResident(true, true);
}
