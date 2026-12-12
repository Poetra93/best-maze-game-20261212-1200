// Building one playable vault from a generated maze: where the player
// starts, where the sealed exit waits, and where the key, gems, oil, traps
// and sentries go. Placement is distance-aware — the key is never on the
// way to the exit, gems reward dead ends, and sentries start far away.

import { generateMaze, bfsDistances, deadEnds } from './maze-generators.js';
import { TILE } from './config.js';

export const cellCenter = (cell) => ({
  x: (cell.x + 0.5) * TILE,
  y: (cell.y + 0.5) * TILE,
});

function farthestCell(maze, dist, rng, jitter = 0) {
  let best = null, bestScore = -Infinity;
  for (const row of maze.cells) for (const c of row) {
    if (!Number.isFinite(dist[c.y][c.x])) continue;
    const score = dist[c.y][c.x] + (jitter ? rng.range(0, jitter) : 0);
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

export function buildVault(level, seed, rng) {
  const maze = generateMaze(level.cols, level.rows, level.algorithm, level.braid, rng);
  const start = maze.cells[level.rows - 1][0];
  const fromStart = bfsDistances(maze, start);
  const exit = farthestCell(maze, fromStart, rng, 2);
  const fromExit = bfsDistances(maze, exit);

  // The key: far from both start and exit, ideally in a dead end, so taking
  // it is a real detour rather than a step on the solution path.
  const taken = new Set([`${start.x},${start.y}`, `${exit.x},${exit.y}`]);
  const claim = (c) => taken.add(`${c.x},${c.y}`);
  const free = (c) => !taken.has(`${c.x},${c.y}`);

  let key = null, keyScore = -Infinity;
  const ends = new Set(deadEnds(maze).map((c) => `${c.x},${c.y}`));
  for (const row of maze.cells) for (const c of row) {
    if (!free(c)) continue;
    const dS = fromStart[c.y][c.x], dE = fromExit[c.y][c.x];
    if (!Number.isFinite(dS) || !Number.isFinite(dE)) continue;
    // Detour value: going start -> key -> exit versus start -> exit.
    const detour = dS + dE - fromStart[exit.y][exit.x];
    const score = detour * 2 + Math.min(dS, dE) + (ends.has(`${c.x},${c.y}`) ? 14 : 0) + rng.range(0, 4);
    if (score > keyScore) { keyScore = score; key = c; }
  }
  claim(key);

  // Gems: dead ends first (the reward for exploring a wrong turn), then
  // scattered cells a few steps from anything else.
  const gemCells = [];
  const shuffledEnds = rng.shuffle(deadEnds(maze).filter(free));
  for (const c of shuffledEnds) {
    if (gemCells.length >= Math.ceil(level.gems * 0.65)) break;
    gemCells.push(c); claim(c);
  }
  let guard = 4000;
  while (gemCells.length < level.gems && guard-- > 0) {
    const c = maze.cells[rng.int(0, level.rows - 1)][rng.int(0, level.cols - 1)];
    if (!free(c) || fromStart[c.y][c.x] < 4) continue;
    if (gemCells.some((g) => Math.abs(g.x - c.x) + Math.abs(g.y - c.y) < 3)) continue;
    gemCells.push(c); claim(c);
  }

  // Oil flasks: two per vault, mid-distance, a lifeline worth detouring for.
  const oilCells = [];
  guard = 4000;
  while (oilCells.length < 2 && guard-- > 0) {
    const c = maze.cells[rng.int(0, level.rows - 1)][rng.int(0, level.cols - 1)];
    const d = fromStart[c.y][c.x];
    if (!free(c) || d < level.cols * 0.35) continue;
    oilCells.push(c); claim(c);
  }

  // Spike traps: on through-routes (2+ openings), never beside the start,
  // never on the key or exit, and visible once your lantern reaches them.
  const trapCells = [];
  guard = 6000;
  while (trapCells.length < level.traps && guard-- > 0) {
    const c = maze.cells[rng.int(0, level.rows - 1)][rng.int(0, level.cols - 1)];
    const openings = ['n', 'e', 's', 'w'].filter((w) => !c.walls[w]).length;
    if (!free(c) || openings < 2 || fromStart[c.y][c.x] < 6) continue;
    if (trapCells.some((t) => Math.abs(t.x - c.x) + Math.abs(t.y - c.y) < 3)) continue;
    trapCells.push(c); claim(c);
  }

  // Sentries: far from the start, spread apart, each with a patrol anchor.
  const sentryCells = [];
  guard = 6000;
  while (sentryCells.length < level.sentries && guard-- > 0) {
    const c = maze.cells[rng.int(0, level.rows - 1)][rng.int(0, level.cols - 1)];
    if (fromStart[c.y][c.x] < level.cols * 0.55) continue;
    if (sentryCells.some((s) => Math.abs(s.x - c.x) + Math.abs(s.y - c.y) < 6)) continue;
    sentryCells.push(c);
  }

  const solution = fromStart[exit.y][exit.x];
  return {
    level, seed, maze, start, exit, key,
    gems: gemCells.map((c) => ({ cell: c, ...cellCenter(c), taken: false, phase: rng.range(0, 6.28) })),
    oils: oilCells.map((c) => ({ cell: c, ...cellCenter(c), taken: false })),
    traps: trapCells.map((c) => ({ cell: c, ...cellCenter(c), sprung: 0, cooldown: 0 })),
    sentrySpawns: sentryCells,
    solutionSteps: solution,
    keyDetour: fromStart[key.y][key.x] + fromExit[key.y][key.x] - solution,
  };
}

// Is a world point inside a wall? Walls are thick segments on cell edges;
// collision tests the circle against every nearby wall segment.
export const WALL_HALF = 5;

export function wallSegmentsNear(maze, x, y) {
  const cx = Math.floor(x / TILE), cy = Math.floor(y / TILE);
  const segs = [];
  for (let gy = cy - 1; gy <= cy + 1; gy++) {
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      if (gx < 0 || gy < 0 || gx >= maze.cols || gy >= maze.rows) {
        // Outside the vault is solid rock.
        segs.push({ x1: gx * TILE, y1: gy * TILE, x2: (gx + 1) * TILE, y2: (gy + 1) * TILE, block: true });
        continue;
      }
      const c = maze.cells[gy][gx];
      const x0 = gx * TILE, y0 = gy * TILE, x1 = x0 + TILE, y1 = y0 + TILE;
      if (c.walls.n) segs.push({ x1: x0, y1: y0, x2: x1, y2: y0 });
      if (c.walls.w) segs.push({ x1: x0, y1: y0, x2: x0, y2: y1 });
      if (gy === maze.rows - 1 && c.walls.s) segs.push({ x1: x0, y1: y1, x2: x1, y2: y1 });
      if (gx === maze.cols - 1 && c.walls.e) segs.push({ x1: x1, y1: y0, x2: x1, y2: y1 });
    }
  }
  return segs;
}

// Push a circle out of every wall it overlaps. Returns true if it touched.
export function collideCircle(maze, body, radius, extraBlockers = []) {
  let touched = false;
  for (let pass = 0; pass < 3; pass++) {
    for (const seg of wallSegmentsNear(maze, body.x, body.y)) {
      if (seg.block) {
        const nx = Math.max(seg.x1, Math.min(body.x, seg.x2));
        const ny = Math.max(seg.y1, Math.min(body.y, seg.y2));
        const dx = body.x - nx, dy = body.y - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 < radius * radius && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          body.x = nx + (dx / d) * radius;
          body.y = ny + (dy / d) * radius;
          touched = true;
        }
        continue;
      }
      const vx = seg.x2 - seg.x1, vy = seg.y2 - seg.y1;
      const len2 = vx * vx + vy * vy;
      const t = Math.max(0, Math.min(1, ((body.x - seg.x1) * vx + (body.y - seg.y1) * vy) / len2));
      const nx = seg.x1 + vx * t, ny = seg.y1 + vy * t;
      const dx = body.x - nx, dy = body.y - ny;
      const reach = radius + WALL_HALF;
      const d2 = dx * dx + dy * dy;
      if (d2 < reach * reach && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        body.x = nx + (dx / d) * reach;
        body.y = ny + (dy / d) * reach;
        touched = true;
      }
    }
    for (const b of extraBlockers) {
      const dx = body.x - b.x, dy = body.y - b.y;
      const reach = radius + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 < reach * reach && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        body.x = b.x + (dx / d) * reach;
        body.y = b.y + (dy / d) * reach;
        touched = true;
      }
    }
  }
  return touched;
}
