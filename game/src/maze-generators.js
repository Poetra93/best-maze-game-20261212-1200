// Maze generation. A maze is a grid of cells; each cell knows which of its
// four walls stand. Four classic algorithms give the five vaults different
// textures: long winding corridors, bushy galleries, even lattices, and
// uniform random trees. Braiding then knocks out extra walls to make loops,
// so a wrong turn can be escaped — at the price of more ways for a sentry
// to reach you.

export const DIRS = [
  { dx: 0, dy: -1, wall: 'n', opposite: 's' },
  { dx: 1, dy: 0, wall: 'e', opposite: 'w' },
  { dx: 0, dy: 1, wall: 's', opposite: 'n' },
  { dx: -1, dy: 0, wall: 'w', opposite: 'e' },
];

export function emptyGrid(cols, rows) {
  const cells = [];
  for (let y = 0; y < rows; y++) {
    const row = [];
    for (let x = 0; x < cols; x++) {
      row.push({ x, y, walls: { n: true, e: true, s: true, w: true }, visited: false });
    }
    cells.push(row);
  }
  return cells;
}

const inside = (maze, x, y) => x >= 0 && y >= 0 && x < maze.cols && y < maze.rows;

function carve(maze, a, dir) {
  const b = maze.cells[a.y + dir.dy][a.x + dir.dx];
  a.walls[dir.wall] = false;
  b.walls[dir.opposite] = false;
  return b;
}

function neighbours(maze, cell, onlyUnvisited) {
  const out = [];
  for (const dir of DIRS) {
    const x = cell.x + dir.dx, y = cell.y + dir.dy;
    if (!inside(maze, x, y)) continue;
    const next = maze.cells[y][x];
    if (onlyUnvisited && next.visited) continue;
    out.push({ dir, cell: next });
  }
  return out;
}

// Recursive backtracker: deep, river-like corridors with long dead ends.
export function generateBacktracker(maze, rng) {
  const stack = [maze.cells[0][0]];
  stack[0].visited = true;
  while (stack.length) {
    const current = stack[stack.length - 1];
    const options = neighbours(maze, current, true);
    if (!options.length) { stack.pop(); continue; }
    const { dir, cell } = rng.pick(options);
    carve(maze, current, dir);
    cell.visited = true;
    stack.push(cell);
  }
}

// Randomised Prim: grows like frost, many short branches off a bushy core.
export function generatePrim(maze, rng) {
  const start = maze.cells[rng.int(0, maze.rows - 1)][rng.int(0, maze.cols - 1)];
  start.visited = true;
  let frontier = neighbours(maze, start, true).map((n) => ({ from: start, ...n }));
  while (frontier.length) {
    const i = rng.int(0, frontier.length - 1);
    const edge = frontier[i];
    frontier.splice(i, 1);
    if (edge.cell.visited) continue;
    carve(maze, edge.from, edge.dir);
    edge.cell.visited = true;
    frontier = frontier.concat(
      neighbours(maze, edge.cell, true).map((n) => ({ from: edge.cell, ...n })));
  }
}

// Randomised Kruskal: shuffle every internal wall, keep the ones that join
// two separate regions. Even, lattice-like, few long corridors.
export function generateKruskal(maze, rng) {
  const parent = new Map();
  const key = (c) => c.y * maze.cols + c.x;
  const find = (c) => {
    let root = key(c);
    while (parent.get(root) !== root) root = parent.get(root);
    let k = key(c);
    while (parent.get(k) !== root) { const n = parent.get(k); parent.set(k, root); k = n; }
    return root;
  };
  for (const row of maze.cells) for (const c of row) { parent.set(key(c), key(c)); c.visited = true; }
  const edges = [];
  for (const row of maze.cells) for (const c of row) {
    for (const dir of DIRS.slice(0, 2)) {           // n and e cover each wall once
      const x = c.x + dir.dx, y = c.y + dir.dy;
      if (inside(maze, x, y)) edges.push({ from: c, dir, cell: maze.cells[y][x] });
    }
  }
  rng.shuffle(edges);
  for (const edge of edges) {
    const a = find(edge.from), b = find(edge.cell);
    if (a === b) continue;
    parent.set(a, b);
    carve(maze, edge.from, edge.dir);
  }
}

// Aldous–Broder: a blind random walk that carves on first entry. Slow to
// finish, perfectly uniform — no algorithm fingerprint to learn.
export function generateAldousBroder(maze, rng) {
  let current = maze.cells[rng.int(0, maze.rows - 1)][rng.int(0, maze.cols - 1)];
  current.visited = true;
  let remaining = maze.cols * maze.rows - 1;
  let guard = maze.cols * maze.rows * 400;
  while (remaining > 0 && guard-- > 0) {
    const { dir, cell } = rng.pick(neighbours(maze, current, false));
    if (!cell.visited) {
      carve(maze, current, dir);
      cell.visited = true;
      remaining--;
    }
    current = cell;
  }
  if (remaining > 0) generateBacktracker(maze, rng); // never ship a sealed vault
}

const GENERATORS = {
  backtracker: generateBacktracker,
  prim: generatePrim,
  kruskal: generateKruskal,
  aldous: generateAldousBroder,
};

// Knock out a fraction of remaining internal walls, preferring dead ends,
// so loops appear where a player most wants a second way out.
export function braidMaze(maze, rng, fraction) {
  if (fraction <= 0) return 0;
  const candidates = [];
  for (const row of maze.cells) for (const c of row) {
    const open = DIRS.filter((d) => !c.walls[d.wall]).length;
    for (const dir of DIRS) {
      const x = c.x + dir.dx, y = c.y + dir.dy;
      if (!inside(maze, x, y) || !c.walls[dir.wall]) continue;
      candidates.push({ from: c, dir, weight: open <= 1 ? 3 : 1 });
    }
  }
  rng.shuffle(candidates);
  candidates.sort((a, b) => b.weight - a.weight);
  // Fraction is of cells, scaled down: a handful of loops in the first
  // vault, a lattice of escape routes by the last — never an open field.
  const count = Math.max(2, Math.floor(maze.cols * maze.rows * fraction * 0.22));
  let carved = 0;
  for (const edge of candidates) {
    if (carved >= count) break;
    if (!edge.from.walls[edge.dir.wall]) continue; // already opened from the far side
    carve(maze, edge.from, edge.dir);
    carved++;
  }
  return carved;
}

export function generateMaze(cols, rows, algorithm, braid, rng) {
  const maze = { cols, rows, cells: emptyGrid(cols, rows), algorithm };
  (GENERATORS[algorithm] ?? generateBacktracker)(maze, rng);
  maze.loops = braidMaze(maze, rng, braid);
  return maze;
}

// Breadth-first distances over open passages. `blocked` is an optional Set of
// "x,y" cells treated as sealed (the locked exit door, for instance).
export function bfsDistances(maze, start, blocked = null) {
  const dist = Array.from({ length: maze.rows }, () => new Array(maze.cols).fill(Infinity));
  const queue = [start];
  dist[start.y][start.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    for (const dir of DIRS) {
      if (cell.walls[dir.wall]) continue;
      const x = cell.x + dir.dx, y = cell.y + dir.dy;
      if (!inside(maze, x, y) || dist[y][x] !== Infinity) continue;
      if (blocked && blocked.has(`${x},${y}`)) continue;
      dist[y][x] = dist[cell.y][cell.x] + 1;
      queue.push(maze.cells[y][x]);
    }
  }
  return dist;
}

// Shortest open path between two cells, as a list of cells (start first).
export function findPath(maze, start, goal, blocked = null) {
  const prev = new Map();
  const seen = new Set([`${start.x},${start.y}`]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    if (cell.x === goal.x && cell.y === goal.y) {
      const path = [cell];
      let k = `${cell.x},${cell.y}`;
      while (prev.has(k)) { const p = prev.get(k); path.unshift(p); k = `${p.x},${p.y}`; }
      return path;
    }
    for (const dir of DIRS) {
      if (cell.walls[dir.wall]) continue;
      const x = cell.x + dir.dx, y = cell.y + dir.dy;
      const k = `${x},${y}`;
      if (!inside(maze, x, y) || seen.has(k)) continue;
      if (blocked && blocked.has(k) && !(x === goal.x && y === goal.y)) continue;
      seen.add(k);
      prev.set(k, cell);
      queue.push(maze.cells[y][x]);
    }
  }
  return [];
}

export function deadEnds(maze) {
  const out = [];
  for (const row of maze.cells) for (const c of row) {
    if (DIRS.filter((d) => !c.walls[d.wall]).length === 1) out.push(c);
  }
  return out;
}
