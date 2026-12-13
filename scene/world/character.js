import * as THREE from "three";
import { cylinder, makeRadialTexture, material } from "./props.js?v=4";

const TAU = Math.PI * 2;
const HIP = 0.707;
const THIGH = 0.302;
const SHIN = 0.317;
const ANKLE = 0.09;
const ball = new THREE.SphereGeometry(1, 16, 12);

function group(parent, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

function mesh(parent, geometry, surface, castShadow = true) {
  const node = new THREE.Mesh(geometry, surface);
  node.castShadow = castShadow;
  parent.add(node);
  return node;
}

function oval(parent, surface, x, y, z, rx, ry, rz, castShadow = true) {
  const node = mesh(parent, ball, surface, castShadow);
  node.position.set(x, y, z);
  node.scale.set(rx, ry, rz);
  return node;
}

function surfaceGeometry(rows, sides, sample) {
  const positions = [], uvs = [], colors = [], indices = [];
  for (let row = 0; row <= rows; row++) {
    for (let side = 0; side <= sides; side++) {
      const u = side / sides;
      const t = row / rows;
      const { x, y, z, uv = [u, t], color } = sample(t, u * TAU);
      positions.push(x, y, z);
      uvs.push(...uv);
      if (color) colors.push(color.r, color.g, color.b);
      if (row < rows && side < sides) {
        const a = row * (sides + 1) + side;
        const b = a + sides + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (colors.length) geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const normal = geometry.attributes.normal;
  for (let row = 0; row <= rows; row++) {
    const first = row * (sides + 1);
    const last = first + sides;
    const joined = new THREE.Vector3().fromBufferAttribute(normal, first)
      .add(new THREE.Vector3().fromBufferAttribute(normal, last)).normalize();
    normal.setXYZ(first, joined.x, joined.y, joined.z);
    normal.setXYZ(last, joined.x, joined.y, joined.z);
  }
  return geometry;
}

// Profiles run from bottom to top. Strands have an elliptical section with a tapered tip.
function loft(parent, mat, rings, sides = 24, projectFace = false) {
  const profile = new THREE.CatmullRomCurve3(rings.map(([y, rx, rz]) => new THREE.Vector3(rx, y, rz)));
  return mesh(parent, surfaceGeometry(rings.length * 3, sides, (t, a) => {
    const { x: rx, y, z: rz } = profile.getPoint(t);
    const front = Math.cos(a);
    const x = Math.max(0.0002, rx) * Math.sin(a);
    const nose = projectFace ? 0.009 * Math.exp(-((x / 0.025) ** 2 + ((y + 0.048) / 0.026) ** 2)) : 0;
    const z = (Math.max(0.0002, rz) + nose) * front;
    const uv = projectFace ? [front > 0 ? 0.5 + x / 0.42 : 0, 0.5 + y / 0.42] : undefined;
    return { x, y, z, uv };
  }), mat);
}

function strand(parent, mat, points, { sides = 10, rows = 16, color, twist = 0, ridge = 0, shadow = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const forward = new THREE.Vector3(0, 0, 1);
  return mesh(parent, surfaceGeometry(rows, sides, (t, a) => {
    const center = curve.getPoint(t);
    const tangent = curve.getTangent(t);
    const across = new THREE.Vector3().crossVectors(forward, tangent).normalize();
    const depth = new THREE.Vector3().crossVectors(across, tangent).normalize();
    const index = Math.min(points.length - 2, Math.floor(t * (points.length - 1)));
    const weight = t * (points.length - 1) - index;
    const width = THREE.MathUtils.lerp(points[index][3], points[index + 1][3], weight);
    const thickness = THREE.MathUtils.lerp(points[index][4], points[index + 1][4], weight);
    const lobe = Math.cos(3 * a + t * twist);
    const radius = 1 + ridge * lobe;
    center.addScaledVector(across, Math.sin(a) * width * radius);
    center.addScaledVector(depth, Math.cos(a) * thickness * radius);
    return { x: center.x, y: center.y, z: center.z, color: color?.(t, lobe) };
  }), mat, shadow);
}

function line(parent, mat, points, radius, rows = 14) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return mesh(parent, new THREE.TubeGeometry(curve, rows, radius, 5, false), mat, false);
}

function faceTexture(blink) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  const skin = "#ffdbc9";
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, 512, 512);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(256 + side * 89, 268);
    ctx.scale(side, 1);

    ctx.save();
    ctx.translate(39, 53);
    ctx.scale(1, 0.48);
    const blush = ctx.createRadialGradient(0, 0, 1, 0, 0, 42);
    blush.addColorStop(0, "#eb789780");
    blush.addColorStop(1, "#f292a600");
    ctx.fillStyle = blush;
    ctx.fillRect(-42, -42, 84, 84);
    ctx.restore();

    ctx.strokeStyle = "#96465b";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-36, -48);
    ctx.quadraticCurveTo(0, -65, 36, -52);
    ctx.stroke();

    if (!blink) {
      ctx.beginPath();
      ctx.moveTo(-45, 7);
      ctx.bezierCurveTo(-29, -43, 25, -45, 47, -18);
      ctx.bezierCurveTo(52, 29, 3, 48, -33, 28);
      ctx.quadraticCurveTo(-41, 23, -45, 7);
      ctx.fillStyle = "#fff8fb";
      ctx.fill();
      ctx.save();
      ctx.clip();
      const iris = ctx.createLinearGradient(0, -34, 0, 36);
      iris.addColorStop(0, "#34234c");
      iris.addColorStop(0.55, "#795196");
      iris.addColorStop(1, "#e8a9f1");
      ctx.beginPath();
      ctx.ellipse(4, 2, 32, 37, 0, 0, TAU);
      ctx.fillStyle = iris;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#573766";
      ctx.stroke();
      ctx.fillStyle = "#3b225a";
      ctx.beginPath();
      ctx.ellipse(5, 0, 12, 22, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#fffaff";
      ctx.beginPath();
      ctx.arc(-9, -15, 9, 0, TAU);
      ctx.arc(20, 19, 4.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    ctx.strokeStyle = "#482737";
    ctx.lineWidth = blink ? 7 : 8;
    ctx.beginPath();
    ctx.moveTo(-44, 8);
    if (blink) ctx.bezierCurveTo(-17, 24, 18, 20, 47, 3);
    else ctx.bezierCurveTo(-28, -42, 25, -45, 47, -18);
    ctx.lineTo(57, blink ? -4 : -27);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = "#da8e87";
  ctx.beginPath();
  ctx.ellipse(256, 317, 5, 3, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#a55b64";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(238, 345);
  ctx.quadraticCurveTo(256, 357, 274, 345);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createHead(parent, palette) {
  const head = group(parent, 0, 1.349);
  const open = faceTexture(false);
  const closed = faceTexture(true);
  const face = new THREE.MeshStandardMaterial({ map: open, roughness: 0.91 });
  loft(head, face, [
    [-0.157, 0.001, 0.008], [-0.142, 0.07, 0.076], [-0.104, 0.128, 0.117],
    [-0.046, 0.167, 0.148], [0.014, 0.174, 0.153], [0.088, 0.162, 0.14],
    [0.149, 0.124, 0.101], [0.181, 0.055, 0.049], [0.189, 0.001, 0.001]
  ], 40, true);

  const hair = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const coral = new THREE.Color(0xcf5773);
  const pink = new THREE.Color(0xff9fa9);
  const hairColor = (t, lobe) => coral.clone().lerp(pink, 0.52 + 0.23 * lobe + 0.18 * Math.sin(t * Math.PI));
  mesh(head, surfaceGeometry(24, 48, (t, a) => {
    const front = Math.cos(a);
    const rim = 2.40 - 1.22 * THREE.MathUtils.smoothstep(front, 0.18, 0.88);
    const p = (1 - t) * rim;
    const ripple = 1 + 0.019 * Math.cos(a * 11) * Math.sin(p);
    return {
      x: 0.188 * Math.sin(p) * Math.sin(a) * ripple,
      y: 0.018 + 0.191 * Math.cos(p),
      z: -0.015 + 0.18 * Math.sin(p) * front * ripple,
      color: hairColor(1 - t, Math.cos(a * 11))
    };
  }), hair);

  const bangs = [
    [[-0.09, 0.161, 0.078, 0.027, 0.019], [-0.123, 0.126, 0.137, 0.046, 0.026], [-0.132, 0.055, 0.152, 0.035, 0.025], [-0.156, 0.011, 0.126, 0.001, 0.001]],
    [[-0.044, 0.185, 0.060, 0.028, 0.019], [-0.063, 0.139, 0.141, 0.052, 0.021], [-0.058, 0.071, 0.161, 0.036, 0.018], [-0.095, 0.030, 0.149, 0.001, 0.001]],
    [[0.009, 0.193, 0.048, 0.025, 0.02], [0.015, 0.133, 0.145, 0.048, 0.023], [0.006, 0.059, 0.163, 0.04, 0.018], [0.035, 0.017, 0.155, 0.001, 0.001]],
    [[0.052, 0.182, 0.052, 0.027, 0.016], [0.081, 0.120, 0.138, 0.043, 0.027], [0.1, 0.069, 0.145, 0.032, 0.02], [0.123, 0.028, 0.135, 0.001, 0.001]]
  ];
  for (const points of bangs) strand(head, hair, points, { color: hairColor, ridge: 0.06 });
  strand(head, hair, [
    [0.012, 0.183, -0.004, 0.012, 0.012], [0.004, 0.227, -0.002, 0.012, 0.01],
    [0.019, 0.273, 0.005, 0.016, 0.011], [0.05, 0.274, 0.012, 0.015, 0.009], [0.051, 0.245, 0.017, 0.001, 0.001]
  ], { color: hairColor });

  const horn = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
  const ivory = new THREE.Color(0xffe3ba);
  const jade = new THREE.Color(0x47bfb1);
  const ink = new THREE.Color(0x32253c);
  const braids = [];
  for (const side of [-1, 1]) {
    const locks = [
      [side * 0.134, 0.131, 0.055, 0.033, 0.022], [side * 0.174, 0.054, 0.078, 0.037, 0.031],
      [side * 0.165, -0.078, 0.087, 0.039, 0.029], [side * 0.105, -0.135, 0.105, 0.002, 0.002]
    ];
    strand(head, hair, locks, { color: hairColor, ridge: 0.08 });
    strand(head, palette.jade, [
      [side * 0.116, 0.158, 0.092, 0.004, 0.004], [side * 0.155, 0.074, 0.109, 0.012, 0.006],
      [side * 0.163, -0.053, 0.117, 0.009, 0.005], [side * 0.138, -0.102, 0.12, 0.001, 0.001]
    ], { shadow: false });
    strand(head, palette.ink, [
      [side * 0.152, -0.028, -0.036, 0.041, 0.028], [side * 0.205, 0.005, -0.057, 0.048, 0.036],
      [side * 0.249, 0.022, -0.063, 0.002, 0.002]
    ]);
    strand(head, palette.rose, [
      [side * 0.179, -0.012, -0.027, 0.022, 0.013], [side * 0.215, 0.008, -0.028, 0.026, 0.011],
      [side * 0.236, 0.018, -0.04, 0.001, 0.001]
    ], { shadow: false });

    const height = side < 0 ? 0.019 : 0;
    strand(head, horn, [
      [side * 0.125, 0.118, -0.038, 0.039, 0.036], [side * 0.206, 0.162, -0.033, 0.056, 0.043],
      [side * 0.238, 0.228, -0.021, 0.045, 0.033], [side * 0.211, 0.287 + height, -0.014, 0.018, 0.014],
      [side * 0.224, 0.345 + height, 0.006, 0.001, 0.001]
    ], { sides: 14, rows: 32, color(t) {
      if (t > 0.86) return ink;
      if (t > 0.76) return jade;
      return ivory;
    } });
    oval(head, side < 0 ? palette.gold : palette.ink, side * 0.153, 0.133, -0.034, 0.051, 0.025, 0.046).rotation.z = side * 0.55;
    braids.push(createBraid(head, side, palette, hair, hairColor));
  }

  const pin = group(head, 0.126, 0.118, 0.124);
  pin.rotation.z = -0.42;
  oval(pin, palette.jade, 0, 0, 0, 0.041, 0.011, 0.01, false);
  oval(pin, palette.jade, 0, 0, 0.003, 0.011, 0.037, 0.01, false);
  for (const [x, y, z] of [[-0.048, 0.146, 0.150], [0.012, 0.148, 0.154], [0.073, 0.132, 0.158]]) {
    const shine = oval(head, palette.hairShine, x, y, z, 0.009, 0.004, 0.0025, false);
    shine.rotation.z = -0.35;
  }

  return { head, braids, blink: (value) => { face.map = value ? closed : open; } };
}

function createBraid(head, side, palette, hair, color) {
  let joint = group(head, side * 0.127, -0.102, -0.121);
  const joints = [];
  const lengths = [0.16, 0.156, 0.136];
  const widths = [0.072, 0.065, 0.051];
  const offsets = [0.083, 0.032, 0.022];
  oval(joint, palette.jade, 0, -0.009, 0, 0.052, 0.02, 0.049);
  for (let i = 0; i < lengths.length; i++) {
    const length = lengths[i], width = widths[i], dx = side * offsets[i];
    joints.push(joint);
    strand(joint, hair, [
      [0, 0.012, 0, width * 0.51, width * 0.49], [dx * 0.25, -length * 0.27, -0.024, width, width * 0.8],
      [dx * 0.75, -length * 0.68, -0.026, width * 0.88, width * 0.70], [dx, -length - 0.01, -0.017, width * 0.42, width * 0.40]
    ], { sides: 15, color, twist: side * 5, ridge: 0.18 });
    strand(joint, palette.jade, [
      [0, 0.003, -width * 0.54, 0.004, 0.003], [dx * 0.2 - side * width * 0.49, -length * 0.29, -width * 0.95, 0.009, 0.004],
      [dx * 0.75, -length * 0.69, -width - 0.032, 0.009, 0.004], [dx, -length + 0.012, -width * 0.66, 0.003, 0.003]
    ], { rows: 10, sides: 6, shadow: false });
    joint = group(joint, dx, -length, -0.017);
  }
  joints.push(joint);
  oval(joint, palette.jade, 0, -0.016, 0, 0.037, 0.036, 0.034);
  oval(joint, palette.gold, 0, -0.048, 0, 0.029, 0.012, 0.024);
  for (let i = -1; i <= 1; i++) {
    strand(joint, i === 0 ? palette.jade : palette.lightJade, [
      [i * 0.009, -0.047, 0, 0.011, 0.009], [i * 0.023, -0.108, -0.004, 0.017, 0.008],
      [i * 0.038, -0.147 + Math.abs(i) * 0.015, -0.015, 0.010, 0.004]
    ], { rows: 8, sides: 6 });
  }
  return joints;
}

function createOutfit(parent, palette) {
  loft(parent, palette.cream, [
    [0.72, 0.149, 0.088], [0.82, 0.124, 0.078], [0.92, 0.138, 0.088],
    [1.025, 0.164, 0.107], [1.097, 0.157, 0.087], [1.15, 0.075, 0.063]
  ]);
  oval(parent, palette.skin, 0, 1.174, 0.001, 0.063, 0.084, 0.059);
  loft(parent, palette.ink, [
    [0.861, 0.128, 0.088], [0.912, 0.14, 0.098], [0.998, 0.166, 0.115],
    [1.055, 0.163, 0.105], [1.089, 0.151, 0.092]
  ]);
  loft(parent, palette.gold, [[0.851, 0.128, 0.087], [0.858, 0.131, 0.09], [0.872, 0.131, 0.09]]);
  const collar = oval(parent, palette.cream, 0, 1.099, 0.001, 0.129, 0.041, 0.106);
  collar.rotation.x = 0.16;

  for (const side of [-1, 1]) {
    line(parent, palette.gold, [
      [side * 0.119, 1.076, 0.066], [side * 0.070, 1.023, 0.107], [0, 0.958, 0.116],
      [-side * 0.061, 0.916, 0.09]
    ], 0.004);
    const knot = oval(parent, side < 0 ? palette.jade : palette.rose, side * 0.034, 1.056, 0.109, 0.043, 0.022, 0.017);
    knot.rotation.z = side * 0.32;
  }
  oval(parent, palette.gold, 0, 1.053, 0.126, 0.017, 0.020, 0.009, false);
  oval(parent, palette.jade, 0, 1.083, -0.106, 0.047, 0.018, 0.009, false);
  line(parent, palette.gold, [[-0.063, 1.096, -0.101], [0, 1.029, -0.118], [0.063, 1.096, -0.101]], 0.006);

  const skirt = group(parent, 0, 0.802, 0);
  const skirtMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.92 });
  const shadow = new THREE.Color(0x2c253a);
  const cloth = new THREE.Color(0x574453);
  mesh(skirt, surfaceGeometry(12, 96, (t, a) => {
    const flare = 1 - t;
    const pleat = 1 - Math.abs(((a * 12 / TAU + 0.3) % 1) * 2 - 1);
    const fold = 0.03 * pleat * flare;
    return {
      x: (0.148 + 0.07 * flare + fold) * Math.sin(a),
      y: -0.19 * flare + 0.008 * pleat * flare,
      z: (0.089 + 0.06 * flare + fold) * Math.cos(a),
      color: shadow.clone().lerp(cloth, 0.16 + pleat * 0.58 + 0.16 * t)
    };
  }), skirtMaterial);
  oval(parent, palette.ink, 0, 0.716, 0, 0.164, 0.072, 0.094);
  loft(parent, palette.ink, [[0.762, 0.153, 0.094], [0.776, 0.158, 0.098], [0.806, 0.148, 0.089]]);

  const sash = group(parent, 0.106, 0.768, 0.093);
  sash.rotation.y = 0.36;
  sash.rotation.z = 0.18;
  oval(sash, palette.gold, 0, 0, 0, 0.059, 0.042, 0.014);
  oval(sash, palette.ink, -0.018, 0.007, 0.014, 0.023, 0.022, 0.009);
  oval(sash, palette.cream, 0.019, -0.008, 0.014, 0.021, 0.021, 0.009);
  for (const side of [-1, 1]) {
    strand(sash, side < 0 ? palette.jade : palette.rose, [
      [side * 0.02, -0.021, 0.006, 0.014, 0.007], [side * 0.022, -0.085, 0.021, 0.017, 0.005],
      [side * 0.034, -0.136, 0.028, 0.013, 0.002]
    ], { sides: 8, rows: 10 });
  }

  return skirt;
}

function createArm(parent, side, palette) {
  const arm = group(parent, side * 0.158, 1.064, 0.003);
  const elbow = group(arm, 0, -0.151, 0);
  const wrist = group(elbow, 0, -0.203, 0.014);
  oval(arm, palette.skin, 0, -0.061, 0, 0.055, 0.111, 0.056);
  oval(arm, palette.ink, 0, 0, -0.005, 0.062, 0.053, 0.060);
  loft(arm, side < 0 ? palette.rose : palette.jade, [[-0.133, 0.055, 0.056], [-0.116, 0.057, 0.056], [-0.105, 0.054, 0.052]], 16);

  loft(elbow, palette.cream, [
    [-0.204, 0.038, 0.040], [-0.18, 0.045, 0.046], [-0.134, 0.074, 0.060],
    [-0.066, 0.072, 0.059], [-0.012, 0.054, 0.050], [0.036, 0.047, 0.043]
  ], 20);
  loft(elbow, palette.gold, [[-0.203, 0.04, 0.042], [-0.192, 0.044, 0.045], [-0.18, 0.045, 0.046]], 16);
  for (const direction of [-1, 1]) {
    line(elbow, palette.gold, [
      [direction * 0.036, 0.012, 0.037], [direction * 0.052, -0.074, 0.045],
      [direction * 0.055, -0.131, 0.044], [direction * 0.03, -0.184, 0.037]
    ], 0.0027);
  }

  oval(wrist, palette.skin, 0, -0.026, 0, 0.035, 0.046, 0.024);
  oval(wrist, palette.skin, -side * 0.025, -0.021, 0.014, 0.013, 0.025, 0.013).rotation.z = side * 0.32;
  oval(wrist, palette.jade, 0, -0.007, 0.002, 0.036, 0.010, 0.025, false);
  return { arm, elbow, wrist };
}

function createLantern(wrist, palette) {
  const lantern = group(wrist, 0.039, -0.046, 0.026);
  line(lantern, palette.gold, [[-0.017, -0.063, 0], [0, -0.003, 0], [0.017, -0.063, 0]], 0.0035);
  const paper = material(0xffc56b, { emissive: 0xffa044, emissiveIntensity: 0.45 });
  oval(lantern, paper, 0, -0.12, 0, 0.063, 0.057, 0.061);
  cylinder(lantern, 0.034, 0.041, 0.015, 12, 0, -0.066, 0, palette.ink);
  cylinder(lantern, 0.039, 0.028, 0.014, 12, 0, -0.173, 0, palette.ink);
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    line(lantern, palette.gold, [0.032, 0.061, 0.062, 0.033].map((r, j) => [r * Math.sin(a), -0.07 - j * 0.034, r * Math.cos(a)]), 0.002, 8);
  }
  return lantern;
}

function createLeg(parent, side, palette) {
  const hip = group(parent, side * 0.076, HIP, 0);
  const knee = group(hip, 0, -THIGH, 0);
  const foot = group(knee, 0, -SHIN, 0);
  loft(hip, palette.skin, [[-0.331, 0.031, 0.035], [-0.291, 0.046, 0.049],
    [-0.18, 0.059, 0.056], [-0.063, 0.072, 0.063], [0.034, 0.054, 0.052]], 20);
  oval(knee, palette.skin, 0, -0.055, 0.002, 0.048, 0.111, 0.046);
  if (side < 0) {
    loft(knee, palette.rose, [[-0.099, 0.052, 0.052], [-0.072, 0.055, 0.056],
      [-0.019, 0.051, 0.054], [0.031, 0.047, 0.052]], 20);
    line(knee, palette.gold, [[-0.027, -0.03, 0.048], [0, -0.008, 0.058], [0.027, -0.03, 0.048]], 0.0025);
  }
  loft(knee, palette.cream, [[-0.325, 0.056, 0.063], [-0.282, 0.058, 0.061], [-0.216, 0.05, 0.05],
    [-0.13, 0.054, 0.052], [-0.081, 0.052, 0.052]], 20);
  loft(knee, side < 0 ? palette.rose : palette.jade, [[-0.115, 0.053, 0.052],
    [-0.096, 0.058, 0.055], [-0.071, 0.055, 0.053]], 20);
  for (const direction of [-1, 1]) {
    const x = direction * 0.023;
    line(knee, palette.gold, [[x, -0.12, 0.048], [x, -0.213, 0.046], [x, -0.304, 0.058]], 0.0028);
  }
  const stitch = group(knee, side * 0.012, side < 0 ? -0.199 : -0.238, 0.051);
  stitch.rotation.z = side * 0.34;
  const trim = side < 0 ? palette.jade : palette.rose;
  oval(stitch, trim, 0, 0, 0, 0.020, 0.005, 0.004, false);
  oval(stitch, trim, 0, 0, 0.001, 0.005, 0.020, 0.004, false);

  oval(foot, palette.cream, 0, -0.064, 0.041, 0.065, 0.026, 0.108);
  oval(foot, palette.ink, 0, -0.034, 0.04, 0.061, 0.042, 0.101);
  oval(foot, palette.rose, 0, -0.011, 0.105, 0.038, 0.022, 0.035, false);
  const strap = oval(foot, palette.gold, 0, 0.001, 0.059, 0.051, 0.01, 0.018, false);
  strap.rotation.z = side * 0.16;
  return { hip, knee, foot };
}

// Solve the hip and knee angles for the desired ankle position in the sagittal plane.
function poseLeg({ hip, knee, foot }, hipHeight, stride, lift, roll) {
  const height = hipHeight - ANKLE - lift;
  const reach = Math.min(Math.hypot(height, stride), THIGH + SHIN - 0.0001);
  const kneeBend = Math.PI - Math.acos(THREE.MathUtils.clamp(
    (THIGH ** 2 + SHIN ** 2 - reach ** 2) / (2 * THIGH * SHIN), -1, 1
  ));
  const thighBend = Math.acos(THREE.MathUtils.clamp(
    (THIGH ** 2 + reach ** 2 - SHIN ** 2) / (2 * THIGH * reach), -1, 1
  ));
  hip.rotation.x = -Math.atan2(stride, height) - thighBend;
  knee.rotation.x = kneeBend;
  foot.rotation.x = roll - hip.rotation.x - kneeBend;
}

export function createCharacter() {
  const avatar = new THREE.Group();
  const palette = {
    skin: material(0xffdbc9), cream: material(0xf6e0b1), ink: material(0x352c3b), gold: material(0xbb8951),
    jade: material(0x34b7a9), lightJade: material(0x83d3bc), rose: material(0xcf6478), hairShine: material(0xf5b6b6)
  };
  const skirt = createOutfit(avatar, palette);
  const { head, braids, blink } = createHead(avatar, palette);
  const arms = [-1, 1].map((side) => createArm(avatar, side, palette));
  const legs = [-1, 1].map((side) => createLeg(avatar, side, palette));
  const lantern = createLantern(arms[1].wrist, palette);
  return animateCharacter(avatar, {
    head, arms, legs, blink,
    accessories({ phase, movement, running, idle, step, sway, air, impact }) {
      skirt.rotation.z = step * movement * 0.027 + sway * 0.1;
      lantern.rotation.x = -arms[1].arm.rotation.x - arms[1].elbow.rotation.x + step * movement * 0.12 + air * 0.12;
      lantern.rotation.z = -arms[1].arm.rotation.z + 0.15 + idle * 0.08 - sway * 0.5 + impact * 0.21;
      braids.forEach((joints, side) => {
        joints.forEach((joint, index) => {
          const wave = Math.sin(phase * TAU - index * 0.6 + side * 0.8);
          joint.rotation.x = movement * (0.09 + 0.04 * running + wave * 0.045) + idle * 0.02 + air * 0.16 - impact * 0.11;
          joint.rotation.z = sway * 0.31 + (wave * movement * 0.035 + idle * 0.016) * (side === 0 ? -1 : 1);
        });
      });
    }
  });
}

function animateCharacter(avatar, { head, arms, legs, blink, accessories, gait = 1, jumpStyle = 1, scale = [1, 1, 1] }) {
  const root = new THREE.Group();
  const body = group(root);
  body.scale.set(...scale);
  body.add(avatar);

  const shadow = mesh(root, new THREE.PlaneGeometry(0.84, 0.84), new THREE.MeshBasicMaterial({
    map: makeRadialTexture("rgba(20,12,8,0.35)", "rgba(20,12,8,0)"), transparent: true, depthWrite: false
  }), false);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.011;

  let time = 0;
  let phase = 0;
  let movement = 0;
  let running = 0;
  let stride = 0;
  let sway = 0;

  function update(dt, speed, turn = 0, reduceMotion = false, jump) {
    time += dt;
    const follow = 1 - Math.exp(-dt * 12);
    movement += (THREE.MathUtils.smoothstep(speed, 0.05, 1.3) - movement) * follow;
    running += (THREE.MathUtils.smoothstep(speed, 4.3, 6.65) - running) * follow;
    sway += (THREE.MathUtils.clamp(turn, -0.18, 0.18) - sway) * follow;
    const cycles = THREE.MathUtils.lerp(2.05, 2.7, running) * gait;
    const stance = THREE.MathUtils.lerp(0.5, 0.29, movement);
    const maxStride = THREE.MathUtils.lerp(0.61, 0.76, running);
    // During ground contact the foot travels backward at the avatar's forward speed.
    stride += (Math.min(maxStride, speed * stance / cycles) - stride) * follow;
    phase = (phase + dt * cycles * THREE.MathUtils.smoothstep(speed, 0, 1.2)) % 1;
    const step = Math.sin(phase * TAU);
    const airborne = jump && !jump.grounded;
    const air = airborne ? THREE.MathUtils.clamp(1 - Math.abs(jump.velocity) / 6, 0, 1) : 0;
    const impact = jump?.impact ?? 0;
    const hipOffset = (airborne ? -0.045 : -movement * (0.075 + 0.075 * running) + step ** 2 * movement * 0.023)
      - impact * 0.11 * jumpStyle;
    avatar.position.y = hipOffset;
    const height = jump?.height ?? 0;
    shadow.position.y = 0.011 - height;
    shadow.scale.setScalar(1 + height * 0.40);
    shadow.material.opacity = 1 / (1 + height * 1.85);
    const idle = reduceMotion ? 0 : Math.sin(time * 2.05) * (1 - movement);
    head.rotation.x = 0.032 * idle + 0.08 * running - air * 0.084 + impact * 0.09;
    head.rotation.y = 0.065 * idle + sway * 0.37;

    legs.forEach((leg, index) => {
      if (airborne) {
        const stagger = speed > 1 ? 0.08 : 0.024;
        poseLeg(leg, HIP + hipOffset, (index ? -stagger : stagger) * air,
          air * (index ? 0.11 : 0.17) * jumpStyle, -0.15 * air);
        return;
      }
      const cycle = (phase + index * 0.5) % 1;
      const swing = Math.max(0, (cycle - stance) / (1 - stance));
      const travel = cycle < stance ? 0.5 - cycle / stance : -0.5 + THREE.MathUtils.smoothstep(swing, 0, 1);
      const lift = Math.sin(swing * Math.PI) * (0.085 + running * 0.09) * movement;
      const roll = -Math.sin(swing * TAU) * 0.14 * movement;
      poseLeg(leg, HIP + hipOffset, stride * travel, lift, roll);
    });

    arms.forEach(({ arm, elbow }, index) => {
      const side = index === 0 ? -1 : 1;
      const swing = -Math.cos(phase * TAU) * movement * side;
      arm.rotation.z = side * (0.29 + 0.10 * running) + idle * 0.01;
      arm.rotation.x = swing * (index === 0 ? 0.34 + 0.22 * running : 0.16) - (index === 1 ? 0.17 : 0.04);
      elbow.rotation.x = -0.10 - 0.36 * running - 0.10 * Math.max(0, swing);
      if (airborne) {
        arm.rotation.z += side * air * 0.24 * jumpStyle;
        arm.rotation.x = -air * (index ? 0.32 : 0.66);
        elbow.rotation.x = -0.26 - air * 0.48;
      }
    });
    accessories?.({ time, phase, movement, running, idle, step, sway, air, impact });
    blink?.(!reduceMotion && (time + 0.8) % 4.7 > 4.58);
  }

  update(0, 0);
  return { root, update };
}

export { animateCharacter, group, line, loft, mesh, oval, strand, HIP, THIGH, SHIN };
