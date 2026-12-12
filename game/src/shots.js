// Deterministic screenshot scenes (?shot=cover|title|play|end&seed=...).
// Each scene puts the real game into a real mid-run state — the player
// partway along the solution path, the map filled where they walked, chalk
// down, gems taken, a sentry closing in — so the screenshots are honest
// renders of the game itself, reproducible from the seed.

import { TILE } from './config.js';
import { findPath } from './maze-generators.js';
import { cellCenter } from './world.js';

function exploreAround(game, cell, radius = 2.6) {
  for (let y = cell.y - 3; y <= cell.y + 3; y++) {
    for (let x = cell.x - 3; x <= cell.x + 3; x++) {
      if (x < 0 || y < 0 || x >= game.vault.maze.cols || y >= game.vault.maze.rows) continue;
      if (Math.hypot(x - cell.x, y - cell.y) <= radius) game.explored.add(`${x},${y}`);
    }
  }
}

// Walk the player along the true route start -> key -> exit, stopping at
// `fraction` of the way, leaving explored map, chalk and taken gems behind.
function walkRoute(game, fraction, wantKey = null) {
  const maze = game.vault.maze;
  const toKey = findPath(maze, game.vault.start, game.vault.key);
  const toExit = findPath(maze, game.vault.key, game.vault.exit);
  const route = toKey.concat(toExit.slice(1));
  let stop = Math.max(2, Math.floor(route.length * fraction));
  if (wantKey !== null) {
    // Screenshot framing: stop at a central cell in the wanted key state,
    // so the delver, the sentry and the maze all share the frame.
    let best = -Infinity;
    for (let i = 8; i < route.length - 4; i++) {
      const hasKey = i >= toKey.length - 1;
      if (hasKey !== wantKey) continue;
      const c = route[i];
      const centrality = -Math.abs(c.x / maze.cols - 0.46) - Math.abs(c.y / maze.rows - 0.52);
      const progress = -Math.abs(i / route.length - fraction) * 0.7;
      if (centrality + progress > best) { best = centrality + progress; stop = i; }
    }
  }
  for (let i = 0; i <= stop && i < route.length; i++) {
    exploreAround(game, route[i]);
    if (i % 5 === 2) {
      const c = cellCenter(route[i]);
      game.chalk.push({ x: c.x, y: c.y, born: 0 });
    }
  }
  const here = route[Math.min(stop, route.length - 1)];
  const next = route[Math.min(stop + 1, route.length - 1)];
  const pos = cellCenter(here);
  game.player.x = pos.x;
  game.player.y = pos.y;
  game.player.facing = Math.atan2(next.y - here.y, next.x - here.x);
  game.player.moving = 1;
  game.player.walkPhase = 2.2;
  game.hasKey = stop >= toKey.length - 1;
  game.steps = stop;
  game.elapsed = stop * 0.92;
  // Gems near the walked route count as taken; a couple stay shining nearby.
  let taken = 0;
  for (const gem of game.vault.gems) {
    if (game.explored.has(`${gem.cell.x},${gem.cell.y}`) && taken < 4) {
      gem.taken = true;
      taken++;
    }
  }
  game.gemsTaken = taken;
  return { route, stop, here };
}

function placeSentryNear(game, route, stop, behind = 4) {
  if (!game.sentries.length) return;
  const cell = route[Math.max(0, stop - behind)];
  const pos = cellCenter(cell);
  const sentry = game.sentries[0];
  sentry.x = pos.x;
  sentry.y = pos.y;
  sentry.state = 'chase';
  sentry.facing = Math.atan2(game.player.y - pos.y, game.player.x - pos.x);
  game.danger = 0.45;
}

export function applyShotScene(game, shot, helpers) {
  game.time = 12.4;
  if (shot === 'title' || shot === 'start') {
    helpers.loadLevel(0);
    game.screen = 'title';
    // A little explored map behind the title panel.
    walkRoute(game, 0.3);
    game.hasKey = false;
    game.screen = 'title';
    return;
  }
  if (shot === 'cover' || shot === 'play') {
    helpers.loadLevel(2);
    game.screen = 'playing';
    game.score = 2450;
    const { route, stop } = walkRoute(game, 0.66, true);
    placeSentryNear(game, route, stop, 6);
    game.oil = Math.round(game.oilMax * 0.68);
    game.stamina = 0.72;
    helpers.say('Brass key taken. Now — the glowing exit, before the oil dies.', 999);
    game.messageUntil = 9999;
    return;
  }
  if (shot === 'deep') {
    helpers.loadLevel(4);
    game.screen = 'playing';
    game.score = 9875;
    const { route, stop } = walkRoute(game, 0.42, false);
    placeSentryNear(game, route, stop, 6);
    game.oil = Math.round(game.oilMax * 0.41);
    game.stamina = 0.45;
    helpers.say('A sentry has your lantern-light. Dash — Shift!', 999);
    game.messageUntil = 9999;
    return;
  }
  if (shot === 'end' || shot === 'victory') {
    helpers.loadLevel(4);
    game.screen = 'playing';
    game.score = 21480;
    walkRoute(game, 0.97);
    game.oil = Math.round(game.oilMax * 0.36);
    game.totalTime = 388;
    game.totalSteps = 302;
    game.totalGems = 41;
    helpers.escapeVault();
    game.time = 12.4;
    return;
  }
  // Unknown scene: a plain playing state rather than a blank page.
  helpers.loadLevel(0);
  game.screen = 'playing';
  walkRoute(game, 0.3);
  void TILE;
}
