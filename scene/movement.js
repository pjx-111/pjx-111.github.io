const PLAYER_RADIUS = 0.36;
const GROUND = 0.015;
const GRAVITY = 17.5;
const JUMP_SPEED = 5.3;
const STEP = 1 / 120;
const LANDING_TIME = 0.19;

export function createJump() {
  return { grounded: true, velocity: 0, ground: GROUND, impact: 0, height: 0, buffer: 0 };
}

export function requestJump(jump) {
  jump.buffer = 0.11;
}

function pushOut(pos, x, z, radius) {
  const dx = pos.x - x;
  const dz = pos.z - z;
  const distance = Math.hypot(dx, dz);
  if (distance >= radius) return;
  if (distance < 0.0001) {
    pos.x = x + radius;
    return;
  }
  pos.x = x + dx * radius / distance;
  pos.z = z + dz * radius / distance;
}

function resolveWalls(pos, footHeight, outside) {
  const b = outside.bounds;
  const x = pos.x - b.x;
  const z = pos.z - b.z;
  const distance = Math.hypot(x, z);
  if (distance > b.radius) {
    pos.x = b.x + x * b.radius / distance;
    pos.z = b.z + z * b.radius / distance;
  }

  for (const c of outside.colliders) {
    if (c.type === "circle") {
      pushOut(pos, c.x, c.z, c.r + PLAYER_RADIUS);
      continue;
    }
    if (c.type === "ellipse") {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const radial = Math.hypot(dx / (c.rx + PLAYER_RADIUS), dz / (c.rz + PLAYER_RADIUS));
      if (radial < 0.0001) pos.x = c.x + c.rx + PLAYER_RADIUS;
      else if (radial < 1) {
        pos.x = c.x + dx / radial;
        pos.z = c.z + dz / radial;
      }
      continue;
    }
    const left = pos.x - c.minX + PLAYER_RADIUS;
    const right = c.maxX + PLAYER_RADIUS - pos.x;
    const front = pos.z - c.minZ + PLAYER_RADIUS;
    const back = c.maxZ + PLAYER_RADIUS - pos.z;
    const edge = Math.min(left, right, front, back);
    if (edge <= 0) continue;
    if (edge === left) pos.x -= left;
    else if (edge === right) pos.x += right;
    else if (edge === front) pos.z -= front;
    else pos.z += back;
  }

  for (const stone of outside.platforms) {
    if (footHeight < stone.top - 0.001) pushOut(pos, stone.x, stone.z, stone.radius + PLAYER_RADIUS * 0.75);
  }
}

function groundAt(pos, ceiling, platforms) {
  let surface = GROUND;
  for (const stone of platforms) {
    if (stone.top <= ceiling && stone.top > surface &&
        Math.hypot(pos.x - stone.x, pos.z - stone.z) <= stone.radius + 0.045) {
      surface = stone.top;
    }
  }
  return surface;
}

export function movePlayer(pos, jump, vx, vz, dt, outside) {
  const steps = Math.max(1, Math.ceil(dt / STEP));
  const step = dt / steps;
  for (let i = 0; i < steps; i++) {
    if (jump.grounded && jump.buffer > 0) {
      jump.grounded = false;
      jump.velocity = JUMP_SPEED;
      jump.buffer = 0;
    }
    jump.buffer = Math.max(0, jump.buffer - step);
    jump.impact = Math.max(0, jump.impact - step / LANDING_TIME);
    const previousY = pos.y;
    if (!jump.grounded) {
      pos.y += (jump.velocity - GRAVITY * step * 0.5) * step;
      jump.velocity -= GRAVITY * step;
    }
    pos.x += vx * step;
    pos.z += vz * step;
    if (outside) resolveWalls(pos, Math.max(previousY, pos.y), outside);
    jump.ground = outside ? groundAt(pos, Math.max(previousY, pos.y) + 0.001, outside.platforms) : GROUND;
    if (jump.velocity <= 0 && pos.y <= jump.ground + 0.001) {
      if (!jump.grounded) jump.impact = Math.min(1, -jump.velocity / JUMP_SPEED);
      jump.grounded = true;
      jump.velocity = 0;
      pos.y = jump.ground;
    } else if (jump.grounded) {
      jump.grounded = false;
    }
    jump.height = Math.max(0, pos.y - jump.ground);
  }
}
