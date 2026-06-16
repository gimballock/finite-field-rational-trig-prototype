const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const form = document.getElementById("configForm");
const statusOutput = document.getElementById("statusOutput");
const focusButton = document.getElementById("focusButton");

const inputs = {
  width: document.getElementById("widthInput"),
  height: document.getElementById("heightInput"),
  seed: document.getElementById("seedInput"),
  radius: document.getElementById("radiusInput"),
  topology: document.getElementById("topologyInput"),
  feature: document.getElementById("featureInput"),
  motion: document.getElementById("motionInput"),
  prime: document.getElementById("primeInput"),
};

const terrain = { floor: 0, wall: 1, water: 2, mana: 3, feature: 4 };
const terrainColors = {
  [terrain.floor]: "#102233",
  [terrain.wall]: "#40556b",
  [terrain.water]: "#145aa0",
  [terrain.mana]: "#5a2bb7",
  [terrain.feature]: "#c48a2b",
};

const directions = {
  ArrowUp: { dx: 0, dy: -1, label: "forward" },
  ArrowDown: { dx: 0, dy: 1, label: "back" },
  ArrowLeft: { dx: -1, dy: 0, label: "left" },
  ArrowRight: { dx: 1, dy: 0, label: "right" },
};

const viewportTiles = { columns: 41, rows: 29 };
const edges = ["N", "E", "S", "W"];
const oppositeEdge = { N: "S", E: "W", S: "N", W: "E" };
const edgeVector = { N: { dx: 0, dy: -1 }, E: { dx: 1, dy: 0 }, S: { dx: 0, dy: 1 }, W: { dx: -1, dy: 0 } };

let state = null;
let runtimeTimer = null;

function clampInt(value, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return min;
  return Math.max(min, Math.min(max, parsed));
}

function mod(n, m) {
  return ((n % m) + m) % m;
}

function hashString(text, seed) {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hash2(x, y, seed) {
  let n = x * 374761393 + y * 668265263 + seed * 362437;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}

function residue(x, y, prime, seed) {
  return mod(x * x + 3 * x * y + 2 * y * y + seed, prime);
}

function readConfig() {
  const width = clampInt(inputs.width.value, 16, 120);
  const height = clampInt(inputs.height.value, 16, 90);
  const radius = clampInt(inputs.radius.value, 2, 40);
  const seed = clampInt(inputs.seed.value, 0, 999999);
  const prime = clampInt(inputs.prime.value, 3, 97);
  inputs.width.value = width;
  inputs.height.value = height;
  inputs.radius.value = radius;
  inputs.seed.value = seed;
  inputs.prime.value = prime;
  return { width, height, radius, seed, prime, topology: inputs.topology.value, feature: inputs.feature.value, motion: inputs.motion.value };
}

function patchSeed(id) {
  return hashString(id, state.config.seed);
}

function insideHalfPlane(x, y, ax, ay, bx, by) {
  return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
}

function insideTriangle(x, y, radius) {
  return insideHalfPlane(x, y, 0, -radius, -radius, radius) && insideHalfPlane(x, y, -radius, radius, radius, radius) && insideHalfPlane(x, y, radius, radius, 0, -radius);
}

function insideHexagon(x, y, radius) {
  return Math.abs(x) <= radius && Math.abs(y) <= radius && Math.abs(x + y) <= radius;
}

function conicFeature(localX, localY, idSeed, mode) {
  const cx = 8 + (idSeed % Math.max(9, state.config.width - 16));
  const cy = 8 + ((idSeed >>> 8) % Math.max(9, state.config.height - 16));
  const dx = localX - cx;
  const dy = localY - cy;
  const r = 4 + (idSeed % 9);
  const pick = mode === "conics" ? idSeed % 3 : idSeed % 5;
  if (pick === 0) {
    const a = r + 4;
    const b = Math.max(3, Math.floor((r * 2) / 3));
    const value = dx * dx * b * b + dy * dy * a * a;
    const target = a * a * b * b;
    return Math.abs(value - target) <= target / Math.max(8, r);
  }
  if (pick === 1) {
    const shiftedY = dy + r;
    if (shiftedY < 0 || shiftedY > r * 3) return false;
    return Math.abs(dx * dx - 4 * r * shiftedY) <= r * r;
  }
  if (pick === 2) {
    const a = Math.max(2, Math.floor(r / 2));
    const b = Math.max(2, Math.floor(r / 3));
    const value = dx * dx * b * b - dy * dy * a * a;
    return value >= a * a * b * b && value <= a * a * b * b + r * r * b;
  }
  return false;
}

function polygonFeature(localX, localY, idSeed, mode) {
  const cx = 8 + ((idSeed >>> 5) % Math.max(9, state.config.width - 16));
  const cy = 8 + ((idSeed >>> 13) % Math.max(9, state.config.height - 16));
  const dx = localX - cx;
  const dy = localY - cy;
  const r = 4 + ((idSeed >>> 3) % 8);
  const pick = mode === "polygons" ? idSeed % 2 : idSeed % 4;
  if (pick === 0) return insideTriangle(dx, dy, r);
  if (pick === 1) return insideHexagon(dx, dy, r);
  return false;
}

function featureAt(x, y, patchId) {
  const idSeed = patchSeed(patchId);
  const mode = state.config.feature;
  if (mode === "sparse" && idSeed % 3 !== 0) return false;
  if (mode === "residue") return residue(x + idSeed, y, state.config.prime, state.config.seed) === 0;
  if (mode === "conics") return conicFeature(x, y, idSeed, mode);
  if (mode === "polygons") return polygonFeature(x, y, idSeed, mode);
  return conicFeature(x, y, idSeed, mode) || polygonFeature(x, y, idSeed, mode) || residue(x + idSeed, y, state.config.prime, state.config.seed) === 1;
}

function buildPatch(id) {
  const cells = [];
  const idSeed = patchSeed(id);
  for (let y = 0; y < state.config.height; y += 1) {
    const row = [];
    for (let x = 0; x < state.config.width; x += 1) {
      const h = hash2(x, y, idSeed);
      const r = residue(x + idSeed, y, state.config.prime, state.config.seed);
      const border = x === 0 || y === 0 || x === state.config.width - 1 || y === state.config.height - 1;
      let value = terrain.floor;
      if (!border && featureAt(x, y, id)) value = terrain.feature;
      else if (!border && (r === 0 || r === 1)) value = terrain.mana;
      else if (!border && (h % 37 === 0 || h % 41 === 0)) value = terrain.wall;
      else if (!border && (h % 23 === 0 || r === 3)) value = terrain.water;
      row.push({ terrain: value, solid: value === terrain.wall });
    }
    cells.push(row);
  }
  return { id, cells };
}

function getPatch(id) {
  if (!state.patches.has(id)) state.patches.set(id, buildPatch(id));
  return state.patches.get(id);
}

function trailKey(patchId, x, y) {
  return `${patchId}|${x},${y}`;
}

function trailColor(index) {
  return `hsla(${(index * 37) % 360}, 92%, 62%, 0.46)`;
}

function markTrail() {
  const player = state.player;
  const key = trailKey(player.patchId, player.x, player.y);
  if (!state.trails.has(key)) {
    state.trailIndex += 1;
    state.trails.set(key, state.trailIndex);
  }
}

function finiteId(prefix, x, y) {
  return `${prefix}:${x},${y}`;
}

function parseFiniteId(id) {
  const [prefix, rest] = id.split(":");
  const [x, y] = rest.split(",").map((value) => Number.parseInt(value, 10));
  return { prefix, x, y };
}

function gridTransition(id, edge, cols, rows, prefix, options = {}) {
  const parsed = parseFiniteId(id);
  const vector = edgeVector[edge];
  let nx = parsed.x + vector.dx;
  let ny = parsed.y + vector.dy;
  let flip = false;
  if (options.boundaryY && (ny < 0 || ny >= rows)) return null;
  if (nx < 0 || nx >= cols) flip = Boolean(options.flipXWrap);
  if (ny < 0 || ny >= rows) flip = Boolean(options.flipYWrap);
  nx = mod(nx, cols);
  ny = mod(ny, rows);
  if (options.genus) {
    if ((edge === "E" || edge === "W") && parsed.y < 2) ny = mod(ny + 2, rows);
    if ((edge === "N" || edge === "S") && parsed.x > 1) nx = mod(nx + 2, cols);
    flip = flip || (edge === "E" && parsed.y >= 2) || (edge === "W" && parsed.y < 2);
  }
  return { destination: finiteId(prefix, nx, ny), enter: oppositeEdge[edge], flip };
}

function planeTransition(id, edge) {
  const parsed = parseFiniteId(id);
  const vector = edgeVector[edge];
  return { destination: finiteId("plane", parsed.x + vector.dx, parsed.y + vector.dy), enter: oppositeEdge[edge], flip: false };
}

function sphereTransition(id, edge) {
  const face = id.slice("sphere:".length);
  const table = {
    F: { E: ["R", "W", false], W: ["L", "E", false], N: ["U", "S", false], S: ["D", "N", false] },
    R: { E: ["B", "W", false], W: ["F", "E", false], N: ["U", "E", false], S: ["D", "E", true] },
    B: { E: ["L", "W", false], W: ["R", "E", false], N: ["U", "N", true], S: ["D", "S", true] },
    L: { E: ["F", "W", false], W: ["B", "E", false], N: ["U", "W", true], S: ["D", "W", false] },
    U: { S: ["F", "N", false], E: ["R", "N", false], W: ["L", "N", true], N: ["B", "N", true] },
    D: { N: ["F", "S", false], E: ["R", "S", true], W: ["L", "S", false], S: ["B", "S", true] },
  };
  const result = table[face][edge];
  return { destination: `sphere:${result[0]}`, enter: result[1], flip: result[2] };
}

function hyperbolicTransition(id, edge) {
  const key = `${id}|${edge}`;
  if (state.hyperTransitions.has(key)) return state.hyperTransitions.get(key);
  const h = hashString(key, state.config.seed);
  const enter = edges[mod(edges.indexOf(oppositeEdge[edge]) + (h % 3) - 1, 4)];
  const destination = `hyper:${state.nextHyperId}`;
  state.nextHyperId += 1;
  const forward = { destination, enter, flip: h % 2 === 0 };
  const reverse = { destination: id, enter: edge, flip: forward.flip };
  state.hyperTransitions.set(key, forward);
  state.hyperTransitions.set(`${destination}|${enter}`, reverse);
  return forward;
}

function getTransition(id, edge) {
  const topology = state.config.topology;
  if (topology === "plane") return planeTransition(id, edge);
  if (topology === "torus") return gridTransition(id, edge, 2, 2, "torus");
  if (topology === "mobius") return gridTransition(id, edge, 4, 2, "mobius", { boundaryY: true, flipXWrap: true });
  if (topology === "klein") return gridTransition(id, edge, 2, 2, "klein", { flipXWrap: true });
  if (topology === "genus2") return gridTransition(id, edge, 4, 4, "genus2", { genus: true });
  if (topology === "sphere") return sphereTransition(id, edge);
  if (topology === "hyperbolic") return hyperbolicTransition(id, edge);
  return null;
}

function tangentComponent(edge, vx, vy) {
  return edge === "E" || edge === "W" ? vy : vx;
}

function normalComponent(edge, vx, vy) {
  if (edge === "E") return vx;
  if (edge === "W") return -vx;
  if (edge === "S") return vy;
  return -vy;
}

function inwardVector(edge) {
  if (edge === "W") return { x: 1, y: 0 };
  if (edge === "E") return { x: -1, y: 0 };
  if (edge === "N") return { x: 0, y: 1 };
  return { x: 0, y: -1 };
}

function tangentVector(edge, flip) {
  const sign = flip ? -1 : 1;
  if (edge === "W" || edge === "E") return { x: 0, y: sign };
  return { x: sign, y: 0 };
}

function applyDphi(edge, enter, flip, vx, vy) {
  const n = normalComponent(edge, vx, vy);
  const t = tangentComponent(edge, vx, vy);
  const inward = inwardVector(enter);
  const tangent = tangentVector(enter, flip);
  return { vx: n * inward.x + t * tangent.x, vy: n * inward.y + t * tangent.y };
}

function transformFrame(edge, enter, flip, frame) {
  const xAxis = applyDphi(edge, enter, flip, frame.xx, frame.yx);
  const yAxis = applyDphi(edge, enter, flip, frame.xy, frame.yy);
  return { xx: xAxis.vx, xy: yAxis.vx, yx: xAxis.vy, yy: yAxis.vy };
}

function frameVector(frame, dx, dy) {
  return { dx: frame.xx * dx + frame.xy * dy, dy: frame.yx * dx + frame.yy * dy };
}

function transitionDepth(edge, x, y) {
  if (edge === "E") return x - state.config.width;
  if (edge === "W") return -x - 1;
  if (edge === "S") return y - state.config.height;
  return -y - 1;
}

function positionFromEntry(enter, t, depth) {
  if (enter === "W") return { x: depth, y: t };
  if (enter === "E") return { x: state.config.width - 1 - depth, y: t };
  if (enter === "N") return { x: t, y: depth };
  return { x: t, y: state.config.height - 1 - depth };
}

function transitionPosition(id, edge, x, y, frame) {
  const transition = getTransition(id, edge);
  if (!transition) return null;
  const oldMaxT = edge === "E" || edge === "W" ? state.config.height - 1 : state.config.width - 1;
  const newMaxT = transition.enter === "E" || transition.enter === "W" ? state.config.height - 1 : state.config.width - 1;
  let t = edge === "E" || edge === "W" ? y : x;
  t = Math.max(0, Math.min(oldMaxT, t));
  if (transition.flip) t = oldMaxT - t;
  const mappedT = oldMaxT === 0 ? 0 : Math.round((t * newMaxT) / oldMaxT);
  const depth = Math.max(0, transitionDepth(edge, x, y));
  const position = positionFromEntry(transition.enter, mappedT, depth);
  const transformedFrame = transformFrame(edge, transition.enter, transition.flip, frame);
  return { patchId: transition.destination, x: position.x, y: position.y, frame: transformedFrame, crossed: true };
}

function normalizePosition(patchId, x, y, frame) {
  let current = { patchId, x, y, frame, crossed: false };
  for (let i = 0; i < 24; i += 1) {
    let edge = null;
    if (current.x < 0) edge = "W";
    else if (current.x >= state.config.width) edge = "E";
    else if (current.y < 0) edge = "N";
    else if (current.y >= state.config.height) edge = "S";
    if (!edge) return current;
    const moved = transitionPosition(current.patchId, edge, current.x, current.y, current.frame);
    if (!moved) return null;
    current = { ...moved, crossed: true };
  }
  return null;
}

function startPatchId(topology) {
  if (topology === "plane") return "plane:0,0";
  if (topology === "torus") return "torus:0,0";
  if (topology === "mobius") return "mobius:0,0";
  if (topology === "klein") return "klein:0,0";
  if (topology === "genus2") return "genus2:1,1";
  if (topology === "sphere") return "sphere:F";
  return "hyper:0";
}

function findSpawn(patchId) {
  const patch = getPatch(patchId);
  const centerX = Math.floor(state.config.width / 2);
  const centerY = Math.floor(state.config.height / 2);
  let best = { x: centerX, y: centerY, q: Number.MAX_SAFE_INTEGER };
  for (let y = 1; y < state.config.height - 1; y += 1) {
    for (let x = 1; x < state.config.width - 1; x += 1) {
      if (patch.cells[y][x].solid) continue;
      const dx = x - centerX;
      const dy = y - centerY;
      const q = dx * dx + dy * dy;
      if (q < best.q) best = { x, y, q };
    }
  }
  return { patchId, x: best.x, y: best.y, vx: 0, vy: 0, frame: { xx: 1, xy: 0, yx: 0, yy: 1 }, facing: { dx: 0, dy: 1 } };
}

function tileSize() {
  const byWidth = Math.floor(1040 / viewportTiles.columns);
  const byHeight = Math.floor(720 / viewportTiles.rows);
  return Math.max(8, Math.min(24, byWidth, byHeight));
}

function resizeCanvas() {
  const tile = tileSize();
  canvas.width = viewportTiles.columns * tile;
  canvas.height = viewportTiles.rows * tile;
}

function regenerate() {
  const config = readConfig();
  state = { config, patches: new Map(), hyperTransitions: new Map(), nextHyperId: 1, ticks: 0, lastEvent: "atlas generated", player: null, trails: new Map(), trailIndex: 0, graphLayout: new Map() };
  state.player = findSpawn(startPatchId(config.topology));
  markTrail();
  resizeCanvas();
  render();
  canvas.focus();
}

function getCellAt(position) {
  return getPatch(position.patchId).cells[position.y][position.x];
}

function clampVelocity(value) {
  return Math.max(-4, Math.min(4, value));
}

function symplecticVelocityStep(player) {
  let vx = player.vx;
  let vy = player.vy;
  const centerX = Math.floor(state.config.width / 2);
  const centerY = Math.floor(state.config.height / 2);
  const localX = player.frame.xx * (player.x - centerX) + player.frame.yx * (player.y - centerY);
  const localY = player.frame.xy * (player.x - centerX) + player.frame.yy * (player.y - centerY);
  if (state.config.motion === "shear") vx = clampVelocity(vx + Math.sign(localY));
  if (state.config.motion === "vortex") {
    vx = clampVelocity(vx - Math.sign(localY));
    vy = clampVelocity(vy + Math.sign(localX));
  }
  player.vx = vx;
  player.vy = vy;
}

function tryMove(dx, dy, label) {
  const player = state.player;
  const localStep = frameVector(player.frame, dx, dy);
  const moved = normalizePosition(player.patchId, player.x + localStep.dx, player.y + localStep.dy, player.frame);
  player.facing = { dx: Math.sign(dx), dy: Math.sign(dy) };
  if (!moved) {
    state.lastEvent = "blocked by atlas boundary";
    render();
    return false;
  }
  const cell = getCellAt(moved);
  if (cell.solid) {
    player.vx = 0;
    player.vy = 0;
    state.lastEvent = `wall blocks ${label}`;
    render();
    return false;
  }
  player.patchId = moved.patchId;
  player.x = moved.x;
  player.y = moved.y;
  player.frame = moved.frame;
  markTrail();
  state.ticks += 1;
  state.lastEvent = moved.crossed ? `transitioned to ${player.patchId}` : `moved ${label}`;
  render();
  return true;
}

function movePlayer(dx, dy, label) {
  const player = state.player;
  if (state.config.motion === "step") {
    player.vx = dx;
    player.vy = dy;
    tryMove(dx, dy, label);
    player.vx = 0;
    player.vy = 0;
    return;
  }
  player.vx = clampVelocity(player.vx + dx);
  player.vy = clampVelocity(player.vy + dy);
  symplecticVelocityStep(player);
  const sx = Math.sign(player.vx);
  const sy = Math.sign(player.vy);
  if (sx === 0 && sy === 0) {
    state.lastEvent = "momentum is zero";
    render();
    return;
  }
  tryMove(sx, sy, `${label}; v=(${player.vx},${player.vy})`);
}

function coastPlayer() {
  const player = state.player;
  if (state.config.motion === "step") {
    state.lastEvent = "coast only applies to momentum modes";
    render();
    return;
  }
  symplecticVelocityStep(player);
  const sx = Math.sign(player.vx);
  const sy = Math.sign(player.vy);
  if (sx === 0 && sy === 0) {
    state.lastEvent = "momentum is zero";
    render();
    return;
  }
  tryMove(sx, sy, `coasted; v=(${player.vx},${player.vy})`);
}

function stopMomentum() {
  state.player.vx = 0;
  state.player.vy = 0;
  state.lastEvent = "momentum cleared";
  render();
}

function autoMomentumTick() {
  if (!state) return;
  if (state.config.motion === "step") {
    render();
    return;
  }
  const player = state.player;
  if (player.vx === 0 && player.vy === 0) {
    render();
    return;
  }
  coastPlayer();
}

function viewport() {
  return { columns: viewportTiles.columns, rows: viewportTiles.rows, centerX: Math.floor(viewportTiles.columns / 2), centerY: Math.floor(viewportTiles.rows / 2) };
}

function screenToWorld(sx, sy) {
  const view = viewport();
  const dx = sx - view.centerX;
  const dy = sy - view.centerY;
  const offset = frameVector(state.player.frame, dx, dy);
  return normalizePosition(state.player.patchId, state.player.x + offset.dx, state.player.y + offset.dy, state.player.frame);
}

function drawGrid(tile) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const view = viewport();
  const r2 = state.config.radius * state.config.radius;
  for (let sy = 0; sy < view.rows; sy += 1) {
    for (let sx = 0; sx < view.columns; sx += 1) {
      const dx = sx - view.centerX;
      const dy = sy - view.centerY;
      const visible = dx * dx + dy * dy <= r2;
      const pos = visible ? screenToWorld(sx, sy) : null;
      const cell = pos ? getCellAt(pos) : null;
      ctx.fillStyle = visible && cell ? terrainColors[cell.terrain] : "#02070c";
      ctx.fillRect(sx * tile, sy * tile, tile, tile);
      if (visible && pos) {
        const trail = state.trails.get(trailKey(pos.patchId, pos.x, pos.y));
        if (trail) {
          ctx.fillStyle = trailColor(trail);
          ctx.fillRect(sx * tile, sy * tile, tile, tile);
        }
      }
      if (visible && pos && pos.crossed) {
        ctx.fillStyle = "rgba(104, 216, 255, 0.12)";
        ctx.fillRect(sx * tile, sy * tile, tile, tile);
      }
      if (visible && cell && cell.terrain === terrain.feature) {
        ctx.fillStyle = "rgba(255, 214, 116, 0.28)";
        ctx.fillRect(sx * tile, sy * tile, tile, tile);
      }
      ctx.strokeStyle = visible ? "rgba(116, 165, 205, 0.09)" : "rgba(116, 165, 205, 0.025)";
      ctx.lineWidth = 1;
      ctx.strokeRect(sx * tile + 0.5, sy * tile + 0.5, tile, tile);
    }
  }
}

function drawPlayer(tile) {
  const view = viewport();
  const player = state.player;
  const cx = view.centerX * tile + tile / 2;
  const cy = view.centerY * tile + tile / 2;
  ctx.fillStyle = "#fff174";
  ctx.beginPath();
  ctx.arc(cx, cy, tile * 0.37, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#070b10";
  ctx.lineWidth = Math.max(2, tile / 8);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + player.facing.dx * tile * 0.42, cy + player.facing.dy * tile * 0.42);
  ctx.stroke();
  if (player.vx !== 0 || player.vy !== 0) {
    ctx.strokeStyle = "#49ffb4";
    ctx.lineWidth = Math.max(2, tile / 10);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sign(player.vx) * tile * 0.62, cy + Math.sign(player.vy) * tile * 0.62);
    ctx.stroke();
  }
}

function patchLabel(id) {
  if (id.startsWith("sphere:")) return id.slice("sphere:".length);
  if (id.startsWith("hyper:")) return id.slice("hyper:".length);
  const parsed = parseFiniteId(id);
  return `${parsed.x},${parsed.y}`;
}

function graphNodeLayout() {
  const current = state.player.patchId;
  const ids = new Set(state.patches.keys());
  ids.add(current);

  if (state.config.topology === "sphere") {
    return [
      { id: "sphere:U", gx: 1, gy: 0 },
      { id: "sphere:L", gx: 0, gy: 1 },
      { id: "sphere:F", gx: 1, gy: 1 },
      { id: "sphere:R", gx: 2, gy: 1 },
      { id: "sphere:B", gx: 3, gy: 1 },
      { id: "sphere:D", gx: 1, gy: 2 },
    ];
  }

  if (state.config.topology === "hyperbolic") {
    const loaded = [...ids].sort((a, b) => Number.parseInt(a.slice(6), 10) - Number.parseInt(b.slice(6), 10));
    return loaded.map((id, index) => {
      if (id === "hyper:0") return { id, gx: 0, gy: 0 };
      const angle = index * 2.399963229728653;
      const ring = Math.sqrt(index) * 1.35;
      return { id, gx: Math.cos(angle) * ring, gy: Math.sin(angle) * ring };
    });
  }

  return [...ids].map((id) => {
    const parsed = parseFiniteId(id);
    return { id, gx: parsed.x, gy: parsed.y };
  });
}

function relaxGraphLayout(nodes, links) {
  const layout = state.graphLayout;
  const base = graphNodeLayout();
  for (const node of nodes) {
    if (!layout.has(node.id)) layout.set(node.id, { x: node.gx, y: node.gy, vx: 0, vy: 0 });
  }
  for (const id of [...layout.keys()]) {
    if (!nodes.some((node) => node.id === id)) layout.delete(id);
  }
  const baseById = new Map(base.map((node) => [node.id, node]));
  const linked = links.map((link) => ({ from: layout.get(link.from), to: layout.get(link.to), fromId: link.from, toId: link.to })).filter((link) => link.from && link.to);
  for (let step = 0; step < 8; step += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      const a = layout.get(nodes[i].id);
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = layout.get(nodes[j].id);
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = Math.max(0.04, dx * dx + dy * dy);
        const force = 0.035 / d2;
        a.vx += dx * force;
        a.vy += dy * force;
        b.vx -= dx * force;
        b.vy -= dy * force;
      }
    }
    for (const link of linked) {
      const dx = link.to.x - link.from.x;
      const dy = link.to.y - link.from.y;
      const dist = Math.max(0.01, Math.hypot(dx, dy));
      const force = (dist - 1.35) * 0.018;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      link.from.vx += fx;
      link.from.vy += fy;
      link.to.vx -= fx;
      link.to.vy -= fy;
    }
    for (const link of linked) {
      const ax = link.from.x;
      const ay = link.from.y;
      const bx = link.to.x;
      const by = link.to.y;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = Math.max(0.01, dx * dx + dy * dy);
      for (const node of nodes) {
        if (node.id === link.fromId || node.id === link.toId) continue;
        const p = layout.get(node.id);
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / len2));
        const px = ax + dx * t;
        const py = ay + dy * t;
        const ox = p.x - px;
        const oy = p.y - py;
        const d2 = Math.max(0.04, ox * ox + oy * oy);
        if (d2 > 0.55) continue;
        const force = 0.018 / d2;
        p.vx += ox * force;
        p.vy += oy * force;
      }
    }
    for (const node of nodes) {
      const p = layout.get(node.id);
      const target = baseById.get(node.id);
      if (target) {
        p.vx += (target.gx - p.x) * 0.003;
        p.vy += (target.gy - p.y) * 0.003;
      }
      p.vx *= 0.78;
      p.vy *= 0.78;
      p.x += p.vx;
      p.y += p.vy;
    }
  }
  return nodes.map((node) => {
    const p = layout.get(node.id);
    return { id: node.id, gx: p.x, gy: p.y };
  });
}

function graphEdges(nodeIds) {
  const links = [];
  const seen = new Set();

  if (state.config.topology === "hyperbolic") {
    for (const [key, transition] of state.hyperTransitions.entries()) {
      const from = key.split("|")[0];
      const to = transition.destination;
      if (!nodeIds.has(from) || !nodeIds.has(to)) continue;
      const edgeKey = [from, to].sort().join("->");
      if (seen.has(edgeKey)) continue;
      seen.add(edgeKey);
      links.push({ from, to });
    }
    return links;
  }

  for (const id of nodeIds) {
    for (const edge of edges) {
      const transition = getTransition(id, edge);
      if (!transition || !nodeIds.has(transition.destination)) continue;
      const edgeKey = [id, transition.destination].sort().join("->");
      if (seen.has(edgeKey)) continue;
      seen.add(edgeKey);
      links.push({ from: id, to: transition.destination });
    }
  }

  return links;
}

function drawOverviewMap() {
  let nodes = graphNodeLayout();
  if (nodes.length === 0) return;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const links = graphEdges(nodeIds);
  nodes = relaxGraphLayout(nodes, links);
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const width = Math.min(260, Math.max(188, canvas.width * 0.28));
  const height = Math.min(190, Math.max(136, canvas.height * 0.28));
  const x = canvas.width - width - 12;
  const y = 12;
  const pad = nodes.length > 18 ? 24 : 18;
  const minX = Math.min(...nodes.map((node) => node.gx));
  const maxX = Math.max(...nodes.map((node) => node.gx));
  const minY = Math.min(...nodes.map((node) => node.gy));
  const maxY = Math.max(...nodes.map((node) => node.gy));
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const blink = 0.45 + 0.55 * ((Math.sin(Date.now() / 180) + 1) / 2);
  const nodeRadius = Math.max(2.4, Math.min(4.5, 10 / Math.sqrt(nodes.length)));
  const showAllLabels = nodes.length <= 18;

  function sx(gx) {
    return x + pad + ((gx - minX) / spanX) * (width - pad * 2);
  }

  function sy(gy) {
    return y + pad + ((gy - minY) / spanY) * (height - pad * 2);
  }

  ctx.save();
  ctx.fillStyle = "rgba(3, 9, 16, 0.82)";
  ctx.strokeStyle = "rgba(154, 218, 255, 0.5)";
  ctx.lineWidth = 1;
  ctx.fillRect(x, y, width, height);
  ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);

  ctx.fillStyle = "rgba(214, 239, 255, 0.86)";
  ctx.font = "11px system-ui, sans-serif";
  ctx.fillText("patch graph", x + 10, y + 14);

  ctx.strokeStyle = "rgba(122, 188, 230, 0.5)";
  for (const link of links) {
    const from = nodeById.get(link.from);
    const to = nodeById.get(link.to);
    if (!from || !to) continue;
    ctx.beginPath();
    ctx.moveTo(sx(from.gx), sy(from.gy));
    ctx.lineTo(sx(to.gx), sy(to.gy));
    ctx.stroke();
  }

  for (const node of nodes) {
    const current = node.id === state.player.patchId;
    const px = sx(node.gx);
    const py = sy(node.gy);
    ctx.fillStyle = current ? `rgba(255, 241, 116, ${blink})` : "rgba(90, 170, 220, 0.85)";
    ctx.beginPath();
    ctx.arc(px, py, current ? nodeRadius + 2 : nodeRadius, 0, Math.PI * 2);
    ctx.fill();
    if (showAllLabels || current) {
      ctx.fillStyle = current ? "#fff7aa" : "rgba(214, 239, 255, 0.78)";
      ctx.font = "10px system-ui, sans-serif";
      ctx.fillText(patchLabel(node.id), px + nodeRadius + 3, py + 3);
    }
  }
  ctx.restore();
}

function geometryMetricAtPlayer() {
  const player = state.player;
  return `patch=${player.patchId} | residue=${residue(player.x + patchSeed(player.patchId), player.y, state.config.prime, state.config.seed)} mod ${state.config.prime}`;
}

function render() {
  if (!state) return;
  const tile = tileSize();
  if (canvas.width !== viewportTiles.columns * tile || canvas.height !== viewportTiles.rows * tile) resizeCanvas();
  drawGrid(tile);
  drawPlayer(tile);
  drawOverviewMap();
  const player = state.player;
  statusOutput.value = `pos=(${player.x},${player.y}) | v=(${player.vx},${player.vy}) | topology=${state.config.topology} | motion=${state.config.motion} | features=${state.config.feature} | patches=${state.patches.size} | trail=${state.trails.size} | ${geometryMetricAtPlayer()} | ${state.lastEvent}`;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  regenerate();
});

canvas.addEventListener("keydown", (event) => {
  if (event.key === " " || event.key === ".") {
    event.preventDefault();
    coastPlayer();
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    stopMomentum();
    return;
  }
  const direction = directions[event.key];
  if (!direction) return;
  event.preventDefault();
  movePlayer(direction.dx, direction.dy, direction.label);
});

focusButton.addEventListener("click", () => canvas.focus());
window.addEventListener("resize", render);
regenerate();
runtimeTimer = window.setInterval(autoMomentumTick, 250);
