// Lantern of the Sunken Vault — game state and rules.
//
// You are a delver with a lantern that is always drinking its oil. Each
// vault is a freshly generated maze: find the brass key (a real detour),
// then reach the sealed exit before the oil — your timer and your health
// in one — runs dry. Gems reward dead ends, chalk marks your route, dash
// spends stamina, spike traps and lantern-hunting sentries tax your oil,
// and the map in the corner fills in only where you have actually been.

import { LEVELS, TILE, PLAYER_RADIUS, PLAYER_SPEED, DASH_SPEED, SCORE } from './config.js';
import { makeRng, hashSeed, clamp, dist2 } from './rng.js';
import { buildVault, cellCenter, collideCircle } from './world.js';
import { bfsDistances, findPath } from './maze-generators.js';
import { Input } from './input.js';
import { VaultAudio } from './audio.js';
import { Renderer } from './render.js';
import { applyShotScene } from './shots.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const audio = new VaultAudio();
const renderer = new Renderer(canvas);

const DIFFICULTIES = [
  { name: 'Wanderer', oil: 1.35, sentrySpeed: 0.82, sentrySight: 5, score: 1 },
  { name: 'Delver', oil: 1.0, sentrySpeed: 1.0, sentrySight: 6, score: 1.5 },
  { name: 'Nightmare', oil: 0.78, sentrySpeed: 1.16, sentrySight: 7, score: 2.25 },
];

export const game = {
  screen: 'title',           // title | playing | paused | clear | over | victory
  difficulty: 1,
  seed: 20261212,
  levelIndex: 0,
  score: 0,
  scoreAtLevelStart: 0,
  totalTime: 0,
  totalSteps: 0,
  totalGems: 0,
  vault: null,
  player: null,
  sentries: [],
  explored: new Set(),
  chalk: [],
  particles: [],
  floaters: [],
  oil: 0, oilMax: 1,
  elapsed: 0,
  steps: 0,
  gemsTaken: 0,
  hasKey: false,
  stamina: 1,
  invulnerable: 0,
  shake: 0,
  message: '',
  messageUntil: 0,
  combo: 0, comboUntil: 0,
  danger: 0,
  heartbeatAt: 0,
  lastStats: null,
  time: 0,
  shot: null,
};

const input = new Input(canvas, {
  onAnyInput: () => audio.unlock(),
  onClick: (sx, sy) => {
    if (game.screen === 'title') { startRun(); return; }
    if (game.screen === 'playing') chalkAtScreen(sx, sy);
    else if (game.screen === 'clear' || game.screen === 'over' || game.screen === 'victory') advance();
  },
});

function announce(text) { statusEl.textContent = text; }

function say(text, seconds = 3.2) {
  game.message = text;
  game.messageUntil = game.time + seconds;
  announce(text);
}

export function loadLevel(index, seed = game.seed) {
  const level = LEVELS[index];
  const rng = makeRng(seed + index * 7919);
  game.levelIndex = index;
  game.vault = buildVault(level, seed + index * 7919, rng);
  const start = cellCenter(game.vault.start);
  game.player = {
    x: start.x, y: start.y, vx: 0, vy: 0,
    facing: -Math.PI / 2, walkPhase: 0, moving: 0, dashing: false,
  };
  game.sentries = game.vault.sentrySpawns.map((cell, i) => {
    const p = cellCenter(cell);
    return {
      x: p.x, y: p.y, anchor: cell, path: [], pathIndex: 0,
      repathAt: 0, state: 'patrol', stunUntil: 0, phase: i * 1.7,
      facing: 0, speedSeed: 0.92 + (i % 3) * 0.07,
    };
  });
  game.explored = new Set();
  game.chalk = [];
  game.particles = [];
  game.floaters = [];
  const diff = DIFFICULTIES[game.difficulty];
  game.oilMax = Math.round(level.oilSeconds * diff.oil);
  game.oil = game.oilMax;
  game.elapsed = 0;
  game.steps = 0;
  game.gemsTaken = 0;
  game.hasKey = false;
  game.stamina = 1;
  game.invulnerable = 0;
  game.combo = 0;
  game.scoreAtLevelStart = game.score;
  markExplored();
  renderer.snapCamera(game);
}

export function startRun() {
  audio.unlock();
  game.score = 0;
  game.totalTime = 0;
  game.totalSteps = 0;
  game.totalGems = 0;
  loadLevel(0);
  game.screen = 'playing';
  say(`${LEVELS[0].name}. ${LEVELS[0].lesson}`, 4.5);
  audio.uiClick();
}

function advance() {
  audio.unlock();
  if (game.screen === 'clear') {
    if (game.levelIndex + 1 >= LEVELS.length) { game.screen = 'victory'; return; }
    loadLevel(game.levelIndex + 1);
    game.screen = 'playing';
    say(`${LEVELS[game.levelIndex].name}. ${LEVELS[game.levelIndex].lesson}`, 4.5);
  } else if (game.screen === 'over') {
    game.score = game.scoreAtLevelStart;
    loadLevel(game.levelIndex);
    game.screen = 'playing';
    say('The lantern is relit. Again — and mind the sentries.', 3.5);
  } else if (game.screen === 'victory') {
    game.screen = 'title';
    loadLevel(0);
  }
}

function markExplored() {
  const p = game.player;
  const radius = 2.85 - game.levelIndex * 0.14; // map memory, tighter than the light
  const cx = Math.floor(p.x / TILE), cy = Math.floor(p.y / TILE);
  const r = Math.ceil(radius);
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= game.vault.maze.cols || y >= game.vault.maze.rows) continue;
      if (Math.hypot(x - p.x / TILE + 0.5, y - p.y / TILE + 0.5) <= radius) {
        game.explored.add(`${x},${y}`);
      }
    }
  }
}

export function mapPercent() {
  const { cols, rows } = game.vault.maze;
  return Math.round((game.explored.size / (cols * rows)) * 100);
}

function addScore(points, x, y, label) {
  const diff = DIFFICULTIES[game.difficulty];
  const gained = Math.round(points * diff.score);
  game.score += gained;
  if (x !== undefined) {
    game.floaters.push({ x, y, text: label ?? `+${gained}`, born: game.time, life: 1.15 });
  }
  return gained;
}

function burst(x, y, colour, count = 16, speed = 130) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    game.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 26,
      born: game.time, life: 0.45 + Math.random() * 0.55,
      colour, size: 2 + Math.random() * 3.4,
    });
  }
}

function chalkAtScreen(sx, sy) {
  const world = renderer.screenToWorld(sx, sy);
  const cellX = Math.floor(world.x / TILE), cellY = Math.floor(world.y / TILE);
  if (cellX < 0 || cellY < 0 || cellX >= game.vault.maze.cols || cellY >= game.vault.maze.rows) return;
  // Chalk only reaches as far as your arm and lantern plausibly do.
  if (dist2(world.x, world.y, game.player.x, game.player.y) > (TILE * 3.4) ** 2) {
    say('Too far to chalk. Step closer.', 1.6);
    return;
  }
  dropChalk((cellX + 0.5) * TILE, (cellY + 0.5) * TILE);
}

function dropChalk(x, y) {
  const existing = game.chalk.findIndex((c) => Math.abs(c.x - x) < 4 && Math.abs(c.y - y) < 4);
  if (existing >= 0) { game.chalk.splice(existing, 1); audio.chalk(); return; }
  if (game.chalk.length >= 60) game.chalk.shift();
  game.chalk.push({ x, y, born: game.time });
  audio.chalk();
  burst(x, y, '#f5f0dc', 6, 55);
}

function hurtOil(seconds, reason) {
  game.oil = Math.max(0, game.oil - seconds);
  say(reason, 2.6);
  if (game.oil <= 0) gameOver('The lantern guttered out in the dark.');
}

function gameOver(reason) {
  game.screen = 'over';
  game.lastStats = { reason, ...levelStats() };
  audio.gameOver();
  audio.setDanger(0);
  announce(`Game over. ${reason}`);
}

function levelStats() {
  return {
    level: LEVELS[game.levelIndex].name,
    time: game.elapsed,
    steps: Math.round(game.steps),
    gems: game.gemsTaken,
    gemsTotal: game.vault.gems.length,
    map: mapPercent(),
    oilLeft: Math.ceil(game.oil),
    score: game.score,
  };
}

function escapeVault() {
  const oilBonus = Math.ceil(game.oil) * SCORE.oilSecondBonus;
  const mapBonus = mapPercent() * SCORE.mapPercentBonus;
  addScore(SCORE.escapeBase + oilBonus + mapBonus);
  game.totalTime += game.elapsed;
  game.totalSteps += Math.round(game.steps);
  game.totalGems += game.gemsTaken;
  const exitPos = cellCenter(game.vault.exit);
  burst(exitPos.x, exitPos.y, '#ffe27a', 70, 240);
  burst(exitPos.x, exitPos.y, '#7ef0c9', 40, 170);
  game.lastStats = {
    ...levelStats(), oilBonus: Math.round(oilBonus * DIFFICULTIES[game.difficulty].score),
    mapBonus: Math.round(mapBonus * DIFFICULTIES[game.difficulty].score),
    final: game.levelIndex + 1 >= LEVELS.length,
  };
  game.screen = game.lastStats.final ? 'victory' : 'clear';
  audio.doorOpen();
  audio.levelClear();
  audio.setDanger(0);
  announce(game.lastStats.final ? 'You escaped the Sunken Vault!' : 'Vault cleared!');
}

// ---- sentries -------------------------------------------------------------

function sentryTargetCell(sentry, playerCell, playerDist) {
  const maze = game.vault.maze;
  const cell = {
    x: clamp(Math.floor(sentry.x / TILE), 0, maze.cols - 1),
    y: clamp(Math.floor(sentry.y / TILE), 0, maze.rows - 1),
  };
  const distToPlayer = playerDist[cell.y]?.[cell.x] ?? Infinity;
  const sight = DIFFICULTIES[game.difficulty].sentrySight;
  const sees = distToPlayer <= sight && game.invulnerable <= 0;
  sentry.state = sees ? 'chase' : 'patrol';
  if (sees) return playerCell;
  // Patrol: wander cells near the anchor, preferring ones not just visited.
  const rng = Math.random;
  for (let tries = 0; tries < 12; tries++) {
    const x = clamp(sentry.anchor.x + Math.round((rng() * 2 - 1) * 5), 0, maze.cols - 1);
    const y = clamp(sentry.anchor.y + Math.round((rng() * 2 - 1) * 5), 0, maze.rows - 1);
    if (x !== cell.x || y !== cell.y) return maze.cells[y][x];
  }
  return sentry.anchor;
}

function updateSentries(dt, playerCell) {
  const maze = game.vault.maze;
  const playerDist = bfsDistances(maze, playerCell);
  const diff = DIFFICULTIES[game.difficulty];
  let nearest = Infinity;
  for (const sentry of game.sentries) {
    nearest = Math.min(nearest, Math.hypot(sentry.x - game.player.x, sentry.y - game.player.y));
    if (game.time < sentry.stunUntil) continue;
    const cell = {
      x: clamp(Math.floor(sentry.x / TILE), 0, maze.cols - 1),
      y: clamp(Math.floor(sentry.y / TILE), 0, maze.rows - 1),
    };
    const needPath = !sentry.path.length || sentry.pathIndex >= sentry.path.length;
    if (needPath || game.time >= sentry.repathAt) {
      const target = sentryTargetCell(sentry, playerCell, playerDist);
      sentry.path = findPath(maze, maze.cells[cell.y][cell.x], target);
      sentry.pathIndex = sentry.path.length > 1 ? 1 : 0;
      sentry.repathAt = game.time + (sentry.state === 'chase' ? 0.45 : 2.2);
    }
    const waypoint = sentry.path[sentry.pathIndex];
    if (!waypoint) continue;
    const goal = sentry.state === 'chase' && sentry.pathIndex >= sentry.path.length - 1
      ? { x: game.player.x, y: game.player.y }
      : cellCenter(waypoint);
    const dx = goal.x - sentry.x, dy = goal.y - sentry.y;
    const len = Math.hypot(dx, dy);
    const speed = (sentry.state === 'chase' ? 152 : 84) * diff.sentrySpeed * sentry.speedSeed;
    if (len < 6) { sentry.pathIndex++; continue; }
    sentry.facing = Math.atan2(dy, dx);
    sentry.x += (dx / len) * speed * dt;
    sentry.y += (dy / len) * speed * dt;
    collideCircle(maze, sentry, 12);

    if (game.invulnerable <= 0 &&
        dist2(sentry.x, sentry.y, game.player.x, game.player.y) < (PLAYER_RADIUS + 15) ** 2) {
      // Caught: oil spills, you are thrown back, the sentry recoils stunned.
      const away = Math.atan2(game.player.y - sentry.y, game.player.x - sentry.x);
      game.player.x += Math.cos(away) * TILE * 0.9;
      game.player.y += Math.sin(away) * TILE * 0.9;
      collideCircle(maze, game.player, PLAYER_RADIUS);
      sentry.stunUntil = game.time + 2.4;
      sentry.path = [];
      game.invulnerable = 2.2;
      game.shake = Math.max(game.shake, 9);
      game.combo = 0;
      addScore(-SCORE.sentryPenalty, game.player.x, game.player.y - 24, `-${Math.round(SCORE.sentryPenalty * diff.score)}`);
      burst(game.player.x, game.player.y, '#ff7a7a', 22, 180);
      audio.sentryHit();
      hurtOil(10, 'A sentry doused your lantern! −10s of oil.');
    }
  }
  game.danger = clamp(1 - (nearest / TILE - 1.2) / 6, 0, 1);
  audio.setDanger(game.screen === 'playing' ? game.danger : 0);
  if (game.danger > 0.55 && game.time >= game.heartbeatAt) {
    audio.heartbeat();
    game.heartbeatAt = game.time + 0.95 - game.danger * 0.4;
  }
}

// ---- pickups, traps, exit -------------------------------------------------

function updatePickups() {
  const p = game.player;
  const near = (o, r) => dist2(p.x, p.y, o.x, o.y) < r * r;

  if (!game.hasKey) {
    const keyPos = cellCenter(game.vault.key);
    if (near(keyPos, 30)) {
      game.hasKey = true;
      addScore(SCORE.key, keyPos.x, keyPos.y - 18, 'BRASS KEY!');
      burst(keyPos.x, keyPos.y, '#ffd166', 30, 190);
      audio.key();
      say('Brass key taken. Now — the glowing exit, before the oil dies.', 3.6);
    }
  }
  for (const gem of game.vault.gems) {
    if (gem.taken || !near(gem, 26)) continue;
    gem.taken = true;
    game.gemsTaken++;
    game.combo = game.time < game.comboUntil ? game.combo + 1 : 1;
    game.comboUntil = game.time + 4;
    const bonus = SCORE.gem + (game.combo - 1) * 40;
    addScore(bonus, gem.x, gem.y - 14, game.combo > 1 ? `+${Math.round(bonus * DIFFICULTIES[game.difficulty].score)} ×${game.combo}` : undefined);
    burst(gem.x, gem.y, '#7ef0c9', 14, 130);
    audio.gem(game.combo);
  }
  for (const oil of game.vault.oils) {
    if (oil.taken || !near(oil, 28)) continue;
    oil.taken = true;
    game.oil = Math.min(game.oilMax, game.oil + 25);
    game.floaters.push({ x: oil.x, y: oil.y - 16, text: '+25s OIL', born: game.time, life: 1.3 });
    burst(oil.x, oil.y, '#ffb35c', 18, 140);
    audio.oil();
    say('Oil flask! The lantern flares brighter.', 2.2);
  }
  for (const trap of game.vault.traps) {
    trap.cooldown = Math.max(0, trap.cooldown - 1 / 60);
    if (!near(trap, 17) || trap.cooldown > 0 || game.invulnerable > 0) continue;
    trap.sprung = game.time;
    trap.cooldown = 2.5;
    game.invulnerable = 1.1;
    game.shake = Math.max(game.shake, 6);
    addScore(-SCORE.trapPenalty, trap.x, trap.y - 20, `-${Math.round(SCORE.trapPenalty * DIFFICULTIES[game.difficulty].score)}`);
    burst(trap.x, trap.y, '#c9d4e8', 16, 160);
    audio.trap();
    hurtOil(6, 'Spike plate! −6s of oil. Watch the floor plates.');
  }

  const exitPos = cellCenter(game.vault.exit);
  if (near(exitPos, 34)) {
    if (game.hasKey) escapeVault();
    else if (game.time - (game.lockedWarnAt ?? -9) > 2.4) {
      game.lockedWarnAt = game.time;
      audio.doorLocked();
      game.shake = Math.max(game.shake, 3);
      say('Sealed. The brass key is somewhere in the dark — follow the gold arrow.', 3);
    }
  }
}

// ---- main update ----------------------------------------------------------

let stepDistance = 0;
function updatePlaying(dt) {
  const p = game.player;
  const move = input.moveVector();
  const wantDash = input.dashing && move.magnitude > 0.1 && game.stamina > 0.12;
  p.dashing = wantDash;
  if (wantDash) {
    if (!game.wasDashing) audio.dash();
    game.stamina = Math.max(0, game.stamina - dt * 0.55);
  } else {
    game.stamina = Math.min(1, game.stamina + dt * 0.34);
  }
  game.wasDashing = wantDash;

  const speed = (wantDash ? DASH_SPEED : PLAYER_SPEED) * move.magnitude;
  const accel = 1 - Math.exp(-dt * 14);          // answers at once, settles smooth
  p.vx += (move.x * speed - p.vx) * accel;
  p.vy += (move.y * speed - p.vy) * accel;
  const beforeX = p.x, beforeY = p.y;
  p.x += p.vx * dt;
  p.y += p.vy * dt;

  // The sealed exit door is a solid blocker until the key turns.
  const blockers = [];
  if (!game.hasKey) {
    const e = cellCenter(game.vault.exit);
    blockers.push({ x: e.x, y: e.y, r: 17 });
  }
  const touched = collideCircle(game.vault.maze, p, PLAYER_RADIUS, blockers);
  if (touched && Math.hypot(p.vx, p.vy) > 150 && game.time - (game.bumpAt ?? -9) > 0.35) {
    game.bumpAt = game.time;
    audio.bump();
  }

  const travelled = Math.hypot(p.x - beforeX, p.y - beforeY);
  game.steps += travelled / TILE;
  p.moving = clamp(Math.hypot(p.vx, p.vy) / PLAYER_SPEED, 0, 2.4);
  if (move.magnitude > 0.1) p.facing = Math.atan2(move.y, move.x);
  p.walkPhase += travelled * 0.055;
  stepDistance += travelled;
  if (stepDistance > TILE * 0.62 && travelled > 0) {
    stepDistance = 0;
    audio.footstep(wantDash);
  }
  if (wantDash && Math.random() < 0.55) {
    game.particles.push({
      x: p.x, y: p.y + 8, vx: -p.vx * 0.12, vy: 12,
      born: game.time, life: 0.4, colour: '#ffd166', size: 3,
    });
  }

  game.elapsed += dt;
  game.oil -= dt;
  game.invulnerable = Math.max(0, game.invulnerable - dt);
  if (game.oil <= 0) {
    game.oil = 0;
    gameOver('The lantern guttered out in the dark.');
    return;
  }
  if (game.oil < 20 && Math.ceil(game.oil) !== game.lastOilSecond) {
    game.lastOilSecond = Math.ceil(game.oil);
    if (game.lastOilSecond % 5 === 0) say(`Only ${game.lastOilSecond}s of oil left!`, 1.8);
  }

  markExplored();
  const playerCell = game.vault.maze.cells[
    clamp(Math.floor(p.y / TILE), 0, game.vault.maze.rows - 1)][
    clamp(Math.floor(p.x / TILE), 0, game.vault.maze.cols - 1)];
  updateSentries(dt, playerCell);
  if (game.screen === 'playing') updatePickups();

  if (input.consume('c') || input.consume(' ')) dropChalk(p.x, p.y);
  if (input.consume('p') || input.consume('escape')) {
    game.screen = 'paused';
    audio.setDanger(0);
  }
  if (input.consume('r')) {
    game.score = game.scoreAtLevelStart;
    loadLevel(game.levelIndex);
    say('Vault relit from the entrance.', 2);
  }
}

function updateGlobalKeys() {
  if (input.consume('m')) {
    const muted = audio.toggleMute();
    say(muted ? 'Sound off.' : 'Sound on.', 1.4);
  }
  if (game.screen === 'title') {
    if (input.consume('1')) game.difficulty = 0;
    if (input.consume('2')) game.difficulty = 1;
    if (input.consume('3')) game.difficulty = 2;
    if (input.consume('enter') || input.consume(' ')) startRun();
    if (input.consume('n')) {
      game.seed = (Math.random() * 1e9) >>> 0;
      loadLevel(0);
      say(`New seed ${game.seed}. Every vault regenerated.`, 2.4);
    }
  } else if (game.screen === 'paused') {
    if (input.consume('p') || input.consume('escape') || input.consume('enter')) game.screen = 'playing';
    if (input.consume('q')) { game.screen = 'title'; loadLevel(0); }
  } else if (game.screen === 'clear' || game.screen === 'over' || game.screen === 'victory') {
    if (input.consume('enter') || input.consume(' ')) advance();
  }
}

// ---- boot -----------------------------------------------------------------

const params = new URLSearchParams(location.search);
if (params.has('seed')) { const raw = params.get('seed'); game.seed = /^\d+$/.test(raw) ? Number(raw) : hashSeed(raw); }
if (params.has('difficulty')) game.difficulty = clamp(Number(params.get('difficulty')) || 0, 0, 2);
loadLevel(0);
game.shot = params.get('shot');
if (game.shot) { applyShotScene(game, game.shot, { loadLevel, startRun, escapeVault, say, burst, addScore }); renderer.snapCamera(game); }

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!game.shot) game.time += dt;
  else game.time += dt * 0.25;      // screenshots: gentle, deterministic-ish motion
  updateGlobalKeys();
  if (game.screen === 'playing') updatePlaying(dt);
  game.particles = game.particles.filter((pt) => game.time - pt.born < pt.life);
  for (const pt of game.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 190 * dt; }
  game.floaters = game.floaters.filter((f) => game.time - f.born < f.life);
  game.shake = Math.max(0, game.shake - dt * 26);
  renderer.draw(game, input, DIFFICULTIES);
  input.endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
announce('Lantern of the Sunken Vault. Press Enter to begin.');
