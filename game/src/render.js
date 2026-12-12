// Rendering: a torch-lit top-down vault. Walls are raised stone with a lit
// top edge, the lantern throws a warm pool of light that fades into fog,
// the exit glows through the dark as a beacon, and the corner map fills in
// only where the delver has actually walked. Everything is drawn with
// canvas paths — no images, no fonts to download.

import { LEVELS, TILE } from './config.js';
import { clamp, lerp } from './rng.js';
import { cellCenter } from './world.js';

const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

function cellHash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >> 13), 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camera = { x: 0, y: 0 };
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  snapCamera(game) {
    if (game.player) { this.camera.x = game.player.x; this.camera.y = game.player.y; }
  }

  screenToWorld(sx, sy) {
    return {
      x: sx - this.width / 2 + this.camera.x,
      y: sy - this.height / 2 + this.camera.y,
    };
  }

  draw(game, input, difficulties) {
    const { ctx, width: W, height: H } = this;
    const level = LEVELS[game.levelIndex];
    const pal = level.palette;
    ctx.fillStyle = '#070a14';
    ctx.fillRect(0, 0, W, H);
    if (!game.vault) return;

    // Camera: follow with a little look-ahead toward the facing.
    const p = game.player;
    const lookX = p.x + Math.cos(p.facing) * 46;
    const lookY = p.y + Math.sin(p.facing) * 46;
    const mazeW = game.vault.maze.cols * TILE;
    const mazeH = game.vault.maze.rows * TILE;
    const tx = mazeW <= W ? mazeW / 2 : clamp(lookX, W / 2 - 60, mazeW - W / 2 + 60);
    const ty = mazeH <= H ? mazeH / 2 : clamp(lookY, H / 2 - 60, mazeH - H / 2 + 60);
    this.camera.x = lerp(this.camera.x, tx, 0.085);
    this.camera.y = lerp(this.camera.y, ty, 0.085);
    const shakeX = game.shake ? (Math.random() - 0.5) * game.shake : 0;
    const shakeY = game.shake ? (Math.random() - 0.5) * game.shake : 0;
    const ox = W / 2 - this.camera.x + shakeX;
    const oy = H / 2 - this.camera.y + shakeY;

    ctx.save();
    ctx.translate(ox, oy);
    this.drawFloor(game, pal, ox, oy);
    this.drawChalk(game);
    this.drawTraps(game);
    this.drawPickups(game);
    this.drawExit(game, pal);
    this.drawSentries(game);
    this.drawPlayer(game);
    this.drawParticles(game);
    this.drawFloaters(game);
    ctx.restore();

    this.drawFog(game, pal, ox, oy);
    this.drawObjectiveArrow(game, ox, oy);
    if (game.screen !== 'title') { this.drawHud(game, pal, difficulties); this.drawMinimap(game, pal); }
    if (input.stick) this.drawStick(input.stick);
    if (game.screen === 'title') this.drawTitle(game, difficulties);
    if (game.screen === 'paused') this.drawOverlay(game, 'PAUSED', [
      'P / Esc — resume        R — relight this vault',
      'Q — abandon run        M — sound on/off',
      '',
      'WASD / arrows move · Shift dash · C or click chalk',
      'Find the brass key, then the glowing exit, before the oil dies.',
    ]);
    if (game.screen === 'clear') this.drawClear(game, false);
    if (game.screen === 'victory') this.drawClear(game, true);
    if (game.screen === 'over') this.drawGameOver(game);
    this.drawMessage(game);
  }

  visibleCells(game, ox, oy) {
    const maze = game.vault.maze;
    return {
      x0: clamp(Math.floor(-ox / TILE) - 1, 0, maze.cols - 1),
      x1: clamp(Math.floor((this.width - ox) / TILE) + 1, 0, maze.cols - 1),
      y0: clamp(Math.floor(-oy / TILE) - 1, 0, maze.rows - 1),
      y1: clamp(Math.floor((this.height - oy) / TILE) + 1, 0, maze.rows - 1),
    };
  }

  drawFloor(game, pal, ox, oy) {
    const { ctx } = this;
    const maze = game.vault.maze;
    const v = this.visibleCells(game, ox, oy);
    for (let y = v.y0; y <= v.y1; y++) {
      for (let x = v.x0; x <= v.x1; x++) {
        ctx.fillStyle = (x + y) % 2 ? pal.floorA : pal.floorB;
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        // Stone speckle and the odd crack, fixed per cell.
        const h1 = cellHash(x, y, 1), h2 = cellHash(x, y, 2);
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        ctx.beginPath();
        ctx.arc(x * TILE + 8 + h1 * 28, y * TILE + 8 + h2 * 28, 1.6, 0, 6.29);
        ctx.arc(x * TILE + 30 - h2 * 18, y * TILE + 32 - h1 * 18, 1.2, 0, 6.29);
        ctx.fill();
        if (h1 > 0.86) {
          ctx.strokeStyle = 'rgba(0,0,0,0.28)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          const cx = x * TILE + 10 + h2 * 20, cy = y * TILE + 8;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + 6 - h1 * 10, cy + 14);
          ctx.lineTo(cx + 2, cy + 28);
          ctx.stroke();
        }
      }
    }
    // Walls: shadow pass, body, lit top edge. Drawn as segments so corners
    // join into one continuous stone mass.
    const segments = [];
    for (let y = v.y0; y <= v.y1; y++) {
      for (let x = v.x0; x <= v.x1; x++) {
        const c = maze.cells[y][x];
        const x0 = x * TILE, y0 = y * TILE, x1 = x0 + TILE, y1 = y0 + TILE;
        if (c.walls.n) segments.push([x0, y0, x1, y0]);
        if (c.walls.w) segments.push([x0, y0, x0, y1]);
        if (y === maze.rows - 1 && c.walls.s) segments.push([x0, y1, x1, y1]);
        if (x === maze.cols - 1 && c.walls.e) segments.push([x1, y0, x1, y1]);
      }
    }
    ctx.lineCap = 'square';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 15;
    ctx.beginPath();
    for (const [a, b, c, d] of segments) { ctx.moveTo(a, b + 5); ctx.lineTo(c, d + 5); }
    ctx.stroke();
    ctx.strokeStyle = pal.wall;
    ctx.lineWidth = 12;
    ctx.beginPath();
    for (const [a, b, c, d] of segments) { ctx.moveTo(a, b); ctx.lineTo(c, d); }
    ctx.stroke();
    ctx.strokeStyle = pal.wallTop;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const [a, b, c, d] of segments) { ctx.moveTo(a, b - 3); ctx.lineTo(c, d - 3); }
    ctx.stroke();
    // Wall studs at junctions catch the lantern light.
    ctx.fillStyle = pal.wallTop;
    for (let y = v.y0; y <= v.y1 + 1; y++) {
      for (let x = v.x0; x <= v.x1 + 1; x++) {
        if (cellHash(x, y, 7) > 0.55) continue;
        ctx.beginPath();
        ctx.arc(x * TILE, y * TILE, 3.2, 0, 6.29);
        ctx.fill();
      }
    }
  }

  drawChalk(game) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(245,240,220,0.92)';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    for (const mark of game.chalk) {
      const r = 9;
      ctx.beginPath();
      ctx.moveTo(mark.x - r, mark.y - r); ctx.lineTo(mark.x + r, mark.y + r);
      ctx.moveTo(mark.x + r, mark.y - r); ctx.lineTo(mark.x - r, mark.y + r);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mark.x, mark.y, 14, 0, 6.29);
      ctx.strokeStyle = 'rgba(245,240,220,0.35)';
      ctx.stroke();
      ctx.strokeStyle = 'rgba(245,240,220,0.92)';
    }
  }

  drawTraps(game) {
    const { ctx } = this;
    for (const trap of game.vault.traps) {
      const sprung = game.time - trap.sprung < 0.55;
      ctx.fillStyle = sprung ? '#5a2430' : '#3a4152';
      ctx.strokeStyle = sprung ? '#ff7a7a' : '#8a94a8';
      ctx.lineWidth = 2;
      const s = TILE * 0.72;
      ctx.beginPath();
      ctx.roundRect(trap.x - s / 2, trap.y - s / 2, s, s, 5);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = sprung ? '#e8eefc' : '#aab6cc';
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const px = trap.x + i * 10, py = trap.y + j * 10;
          const h = sprung ? 8 : 4.5;
          ctx.beginPath();
          ctx.moveTo(px - 3.4, py + 3);
          ctx.lineTo(px, py - h);
          ctx.lineTo(px + 3.4, py + 3);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }

  drawPickups(game) {
    const { ctx } = this;
    const t = game.time;
    // Gems: spinning teal diamonds with a halo.
    for (const gem of game.vault.gems) {
      if (gem.taken) continue;
      const bob = Math.sin(t * 2.6 + gem.phase) * 3;
      const glow = ctx.createRadialGradient(gem.x, gem.y + bob, 2, gem.x, gem.y + bob, 26);
      glow.addColorStop(0, 'rgba(126,240,201,0.5)');
      glow.addColorStop(1, 'rgba(126,240,201,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(gem.x, gem.y + bob, 26, 0, 6.29); ctx.fill();
      ctx.save();
      ctx.translate(gem.x, gem.y + bob);
      ctx.rotate(Math.sin(t * 2 + gem.phase) * 0.35);
      ctx.fillStyle = '#2ee6a8';
      ctx.strokeStyle = '#d8fff2';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(8, 0); ctx.lineTo(0, 12); ctx.lineTo(-8, 0);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(8, 0); ctx.lineTo(0, 0);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // Oil flasks.
    for (const oil of game.vault.oils) {
      if (oil.taken) continue;
      const bob = Math.sin(t * 2.2 + oil.x) * 2.4;
      const glow = ctx.createRadialGradient(oil.x, oil.y + bob, 2, oil.x, oil.y + bob, 30);
      glow.addColorStop(0, 'rgba(255,179,92,0.55)');
      glow.addColorStop(1, 'rgba(255,179,92,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(oil.x, oil.y + bob, 30, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#b85c1e';
      ctx.strokeStyle = '#ffd9a8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(oil.x - 8, oil.y - 6 + bob, 16, 19, 5);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7a3c12';
      ctx.fillRect(oil.x - 3.5, oil.y - 13 + bob, 7, 8);
      ctx.fillStyle = '#ffe2b0';
      ctx.font = `bold 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('OIL', oil.x, oil.y + 8 + bob);
    }
    // The brass key, big and unmistakable, ringed with light.
    if (!game.hasKey) {
      const k = cellCenter(game.vault.key);
      const bob = Math.sin(t * 2.4) * 3.5;
      const pulse = 34 + Math.sin(t * 3.4) * 6;
      const glow = ctx.createRadialGradient(k.x, k.y + bob, 2, k.x, k.y + bob, pulse + 22);
      glow.addColorStop(0, 'rgba(255,209,102,0.65)');
      glow.addColorStop(1, 'rgba(255,209,102,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(k.x, k.y + bob, pulse + 22, 0, 6.29); ctx.fill();
      ctx.strokeStyle = 'rgba(255,209,102,0.8)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(k.x, k.y + bob, pulse, 0, 6.29); ctx.stroke();
      ctx.save();
      ctx.translate(k.x, k.y + bob);
      ctx.rotate(-0.6 + Math.sin(t * 1.8) * 0.14);
      ctx.strokeStyle = '#ffd166';
      ctx.fillStyle = '#ffd166';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(-11, 0, 8.5, 0, 6.29); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(19, 0); ctx.stroke();
      ctx.fillRect(11, 0, 4.6, 9);
      ctx.fillRect(18, 0, 4.6, 12);
      ctx.restore();
      ctx.fillStyle = '#ffe9b0';
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('BRASS KEY', k.x, k.y + 34 + bob);
    }
  }

  drawExit(game, pal) {
    const { ctx } = this;
    const e = cellCenter(game.vault.exit);
    const t = game.time;
    const open = game.hasKey;
    const pulse = 0.75 + Math.sin(t * 3) * 0.25;
    const glow = ctx.createRadialGradient(e.x, e.y, 4, e.x, e.y, 92);
    glow.addColorStop(0, open ? `rgba(126,240,201,${0.62 * pulse})` : `rgba(255,122,122,${0.4 * pulse})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(e.x, e.y, 92, 0, 6.29); ctx.fill();
    // Stone arch with a door: chained shut, or thrown open onto daylight.
    ctx.fillStyle = '#232a3d';
    ctx.strokeStyle = open ? '#7ef0c9' : '#ff9a9a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(e.x - 19, e.y + 20);
    ctx.lineTo(e.x - 19, e.y - 8);
    ctx.arc(e.x, e.y - 8, 19, Math.PI, 0);
    ctx.lineTo(e.x + 19, e.y + 20);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    if (open) {
      const light = ctx.createLinearGradient(e.x, e.y - 26, e.x, e.y + 20);
      light.addColorStop(0, '#fff7d6');
      light.addColorStop(1, '#7ef0c9');
      ctx.fillStyle = light;
      ctx.beginPath();
      ctx.moveTo(e.x - 13, e.y + 20);
      ctx.lineTo(e.x - 13, e.y - 8);
      ctx.arc(e.x, e.y - 8, 13, Math.PI, 0);
      ctx.lineTo(e.x + 13, e.y + 20);
      ctx.closePath(); ctx.fill();
    } else {
      ctx.strokeStyle = '#c9d4e8';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(e.x - 16, e.y - 14); ctx.lineTo(e.x + 16, e.y + 14);
      ctx.moveTo(e.x + 16, e.y - 14); ctx.lineTo(e.x - 16, e.y + 14);
      ctx.stroke();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(e.x, e.y, 6.5, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#5a3c08';
      ctx.beginPath(); ctx.arc(e.x, e.y - 1.4, 2.6, 0, 6.29); ctx.fill();
      ctx.fillRect(e.x - 1.4, e.y - 1, 2.8, 5.4);
    }
    ctx.fillStyle = open ? '#b8ffe4' : '#ffc4c4';
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(open ? 'EXIT — GO!' : 'EXIT · SEALED', e.x, e.y + 38);
    void pal;
  }

  drawSentries(game) {
    const { ctx } = this;
    const t = game.time;
    for (const s of game.sentries) {
      const stunned = t < s.stunUntil;
      const chase = s.state === 'chase' && !stunned;
      const hover = Math.sin(t * 3.1 + s.phase) * 3;
      // Shadow, then the hooded wraith: dark cloak, pale mask, burning eyes.
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(s.x, s.y + 17, 15, 5.5, 0, 0, 6.29);
      ctx.fill();
      const glow = ctx.createRadialGradient(s.x, s.y + hover, 2, s.x, s.y + hover, 44);
      glow.addColorStop(0, chase ? 'rgba(255,70,70,0.42)' : 'rgba(150,120,255,0.28)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(s.x, s.y + hover, 44, 0, 6.29); ctx.fill();

      ctx.save();
      ctx.translate(s.x, s.y + hover);
      if (stunned) ctx.rotate(Math.sin(t * 9 + s.phase) * 0.16);
      ctx.fillStyle = chase ? '#3d1220' : '#241a3d';
      ctx.strokeStyle = chase ? '#ff7a7a' : '#9a86d9';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -20);
      ctx.quadraticCurveTo(16, -14, 14, 4);
      ctx.quadraticCurveTo(17, 16, 9, 13);
      ctx.quadraticCurveTo(4, 19, 0, 13);
      ctx.quadraticCurveTo(-5, 19, -10, 13);
      ctx.quadraticCurveTo(-17, 16, -14, 3);
      ctx.quadraticCurveTo(-16, -14, 0, -20);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Pale mask.
      ctx.fillStyle = '#e8e2d4';
      ctx.beginPath();
      ctx.ellipse(0, -8, 7.6, 9.4, 0, 0, 6.29);
      ctx.fill();
      const lookX = Math.cos(s.facing) * 2.2, lookY = Math.sin(s.facing) * 1.6;
      ctx.fillStyle = stunned ? '#555' : chase ? '#ff2222' : '#7a4ae0';
      ctx.beginPath();
      ctx.arc(-3 + lookX, -9 + lookY, 2.1, 0, 6.29);
      ctx.arc(3 + lookX, -9 + lookY, 2.1, 0, 6.29);
      ctx.fill();
      ctx.strokeStyle = '#8a7f68';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, -2.4, 3, 0.25, Math.PI - 0.25);
      ctx.stroke();
      ctx.restore();
      if (chase) {
        ctx.fillStyle = '#ff9a9a';
        ctx.font = `bold 15px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('!', s.x, s.y - 30 + hover);
      }
      if (stunned) {
        ctx.fillStyle = '#ffe27a';
        ctx.font = `bold 13px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('✦ ✦', s.x, s.y - 28 + hover);
      }
    }
  }

  drawPlayer(game) {
    const { ctx } = this;
    const p = game.player;
    const t = game.time;
    const flicker = game.invulnerable > 0 && Math.floor(t * 14) % 2 === 0;
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 16, 14, 5, 0, 0, 6.29);
    ctx.fill();
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.globalAlpha = flicker ? 0.45 : 1;
    const bob = Math.abs(Math.sin(p.walkPhase)) * 2.6 * Math.min(1, p.moving);
    ctx.translate(0, -bob);
    // Cloak.
    ctx.fillStyle = '#14532d';
    ctx.strokeStyle = '#7ef0c9';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.quadraticCurveTo(14, -13, 12.5, 5);
    ctx.quadraticCurveTo(13, 16, 6, 15);
    ctx.lineTo(-6, 15);
    ctx.quadraticCurveTo(-13, 16, -12.5, 5);
    ctx.quadraticCurveTo(-14, -13, 0, -19);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Hood and face.
    ctx.fillStyle = '#1d7a44';
    ctx.beginPath(); ctx.arc(0, -11, 9.6, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#f2c99a';
    ctx.beginPath(); ctx.arc(Math.cos(p.facing) * 2.4, -10 + Math.sin(p.facing) * 1.6, 6.4, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#24303d';
    const ex = Math.cos(p.facing) * 3.4, ey = Math.sin(p.facing) * 2.2;
    ctx.beginPath();
    ctx.arc(-2.4 + ex, -11 + ey, 1.25, 0, 6.29);
    ctx.arc(2.4 + ex, -11 + ey, 1.25, 0, 6.29);
    ctx.fill();
    // Scarf in the level accent.
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(-6, -3.4);
    ctx.quadraticCurveTo(0, -0.6, 6, -3.4);
    ctx.stroke();
    // The lantern, held out toward the facing, swinging as you walk.
    const swing = Math.sin(p.walkPhase) * 0.22 * Math.min(1, p.moving);
    const lx = Math.cos(p.facing + swing) * 17;
    const ly = 2 + Math.sin(p.facing + swing) * 13;
    ctx.strokeStyle = '#8a6a3e';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(p.facing) * 7, 1);
    ctx.lineTo(lx, ly - 7);
    ctx.stroke();
    const flame = 0.82 + Math.sin(t * 11) * 0.1 + Math.sin(t * 23.7) * 0.08;
    const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 40 * flame);
    glow.addColorStop(0, 'rgba(255,220,140,0.85)');
    glow.addColorStop(0.4, 'rgba(255,170,70,0.35)');
    glow.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(lx, ly, 40 * flame, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#3a2c14';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(lx - 5.4, ly - 7, 10.8, 14, 3);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.ellipse(lx, ly + 0.6, 3.1, 4.6 * flame, 0, 0, 6.29);
    ctx.fill();
    ctx.restore();
  }

  drawParticles(game) {
    const { ctx } = this;
    for (const pt of game.particles) {
      const age = (game.time - pt.born) / pt.life;
      ctx.globalAlpha = Math.max(0, 1 - age);
      ctx.fillStyle = pt.colour;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (1 - age * 0.5), 0, 6.29);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawFloaters(game) {
    const { ctx } = this;
    ctx.font = `bold 16px ${FONT}`;
    ctx.textAlign = 'center';
    for (const f of game.floaters) {
      const age = (game.time - f.born) / f.life;
      ctx.globalAlpha = Math.max(0, 1 - age * age);
      ctx.fillStyle = '#0b0e1a';
      ctx.fillText(f.text, f.x + 1.6, f.y - age * 38 + 1.6);
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText(f.text, f.x, f.y - age * 38);
    }
    ctx.globalAlpha = 1;
  }

  // Fog: darkness beyond the lantern, warm light inside it. The exit and
  // key beacons punch a faint hole so the goal is always worth finding.
  drawFog(game, pal, ox, oy) {
    const { ctx, width: W, height: H } = this;
    if (game.screen === 'title') return;
    const level = LEVELS[game.levelIndex];
    const p = game.player;
    const px = p.x + ox, py = p.y + oy;
    const oilFrac = clamp(game.oil / game.oilMax, 0, 1);
    const radius = TILE * level.lantern * (0.72 + oilFrac * 0.38) *
      (1 + Math.sin(game.time * 7.3) * 0.018);
    const fog = ctx.createRadialGradient(px, py, radius * 0.2, px, py, radius);
    fog.addColorStop(0, `rgba(${pal.fog},0)`);
    fog.addColorStop(0.45, `rgba(${pal.fog},0.07)`);
    fog.addColorStop(0.75, `rgba(${pal.fog},0.36)`);
    fog.addColorStop(1, `rgba(${pal.fog},0.72)`);
    ctx.fillStyle = fog;
    ctx.fillRect(0, 0, W, H);
    // Warm tint in the lit pool.
    const warm = ctx.createRadialGradient(px, py, 8, px, py, radius * 0.8);
    warm.addColorStop(0, 'rgba(255,190,90,0.14)');
    warm.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, W, H);
    // Danger vignette.
    if (game.danger > 0.25 && game.screen === 'playing') {
      const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34, W / 2, H / 2, Math.max(W, H) * 0.72);
      v.addColorStop(0, 'rgba(255,30,30,0)');
      v.addColorStop(1, `rgba(255,30,30,${0.34 * game.danger})`);
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // Edge arrow toward the current objective: gold for the key, green exit.
  drawObjectiveArrow(game, ox, oy) {
    if (game.screen !== 'playing' && game.screen !== 'paused') return;
    const { ctx, width: W, height: H } = this;
    const target = game.hasKey ? cellCenter(game.vault.exit) : cellCenter(game.vault.key);
    const tx = target.x + ox, ty = target.y + oy;
    const margin = 54;
    if (tx > margin && tx < W - margin && ty > margin && ty < H - margin) return;
    let cx = clamp(tx, margin, W - margin);
    const cy = clamp(ty, margin + 34, H - margin);
    if (cx > W - 286 && cy < 300) cx = W - 286; // keep clear of the map panel
    const angle = Math.atan2(ty - (game.player.y + oy), tx - (game.player.x + ox));
    const dist = Math.round(Math.hypot(target.x - game.player.x, target.y - game.player.y) / TILE);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = game.hasKey ? '#2ee6a8' : '#ffd166';
    ctx.strokeStyle = '#0b0e1a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(17, 0); ctx.lineTo(-9, -11); ctx.lineTo(-3, 0); ctx.lineTo(-9, 11);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = game.hasKey ? '#b8ffe4' : '#ffe9b0';
    ctx.font = `bold 12.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(game.hasKey ? `EXIT ${dist}` : `KEY ${dist}`, cx, cy + 27);
  }

  drawHud(game, pal, difficulties) {
    const { ctx, width: W } = this;
    const level = LEVELS[game.levelIndex];
    ctx.fillStyle = 'rgba(7,10,20,0.78)';
    ctx.fillRect(0, 0, W, 58);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(0, 58, W, 2.4);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f5f0dc';
    ctx.font = `bold 17px ${FONT}`;
    ctx.fillText(level.name, 16, 24);
    ctx.font = `12.5px ${FONT}`;
    ctx.fillStyle = '#aebad2';
    const mins = Math.floor(game.elapsed / 60);
    const secs = Math.floor(game.elapsed % 60).toString().padStart(2, '0');
    ctx.fillText(
      `${difficulties[game.difficulty].name} · time ${mins}:${secs} · steps ${Math.round(game.steps)} · seed ${game.seed}`,
      16, 45);
    // Oil bar: the clock you can see draining.
    const barX = Math.min(W * 0.36, 430), barW = Math.min(300, W * 0.3);
    const frac = clamp(game.oil / game.oilMax, 0, 1);
    ctx.fillStyle = '#f5f0dc';
    ctx.font = `bold 12.5px ${FONT}`;
    ctx.fillText('LANTERN OIL', barX, 20);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(barX, 26, barW, 15, 7); ctx.fill();
    const oilColour = frac > 0.42 ? '#ffb35c' : frac > 0.2 ? '#ff8a3c' : '#ff4a4a';
    ctx.fillStyle = oilColour;
    if (frac > 0.01) {
      ctx.beginPath(); ctx.roundRect(barX + 2, 28, (barW - 4) * frac, 11, 5.5); ctx.fill();
    }
    ctx.fillStyle = '#0b0e1a';
    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.ceil(game.oil)}s`, barX + barW / 2, 38.5);
    // Stamina (dash) sliver under the oil.
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(barX, 45, barW, 6, 3); ctx.fill();
    ctx.fillStyle = '#7ef0c9';
    ctx.beginPath(); ctx.roundRect(barX + 1, 46, (barW - 2) * game.stamina, 4, 2); ctx.fill();
    // Score, gems, key — left of the minimap.
    const rightX = W - 252;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe9a8';
    ctx.font = `bold 21px ${FONT}`;
    ctx.fillText(`${game.score.toLocaleString('en-US')}`, rightX, 27);
    ctx.font = `bold 13.5px ${FONT}`;
    ctx.fillStyle = '#7ef0c9';
    ctx.fillText(`◆ ${game.gemsTaken}/${game.vault.gems.length} gems`, rightX, 47);
    ctx.fillStyle = game.hasKey ? '#ffd166' : '#7a8499';
    ctx.fillText(game.hasKey ? 'KEY HELD — EXIT OPEN' : '○ key not found', rightX - 138, 47);
    // Bottom hint strip.
    ctx.textAlign = 'center';
    ctx.font = `12.5px ${FONT}`;
    ctx.fillStyle = 'rgba(220,228,245,0.82)';
    ctx.fillText('WASD/arrows move · Shift dash · C or click chalk · P pause · R relight · M sound',
      W / 2, this.height - 13);
  }

  // The map that fills as you go: explored cells draw their walls, the rest
  // is blank parchment. Player, key and exit appear once discovered.
  drawMinimap(game, pal) {
    const { ctx, width: W } = this;
    const maze = game.vault.maze;
    const panelW = 228;
    const scale = Math.min((panelW - 22) / maze.cols, 148 / maze.rows);
    const mapW = maze.cols * scale, mapH = maze.rows * scale;
    const px = W - panelW - 14, py = 72;
    ctx.fillStyle = 'rgba(10,13,24,0.86)';
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(px, py, panelW, mapH + 46, 10);
    ctx.fill(); ctx.stroke();
    const total = maze.cols * maze.rows;
    const pct = Math.round((game.explored.size / total) * 100);
    ctx.fillStyle = '#f5f0dc';
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`MAP — ${pct}% explored`, px + 12, py + 20);
    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = '#aebad2';
    ctx.fillText(game.hasKey ? 'exit open: follow green' : 'find the gold key', px + 12, py + 36);
    const mx = px + (panelW - mapW) / 2, my = py + 42;
    ctx.fillStyle = 'rgba(245,240,220,0.07)';
    ctx.fillRect(mx, my, mapW, mapH);
    ctx.strokeStyle = 'rgba(245,240,220,0.85)';
    ctx.lineWidth = Math.max(1.1, scale * 0.24);
    ctx.beginPath();
    for (const key of game.explored) {
      const [x, y] = key.split(',').map(Number);
      const c = maze.cells[y][x];
      const x0 = mx + x * scale, y0 = my + y * scale, x1 = x0 + scale, y1 = y0 + scale;
      if (c.walls.n) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); }
      if (c.walls.w) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); }
      if (c.walls.s) { ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); }
      if (c.walls.e) { ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); }
    }
    ctx.stroke();
    const dot = (cell, colour, r, label) => {
      const cx = mx + (cell.x + 0.5) * scale, cy = my + (cell.y + 0.5) * scale;
      ctx.fillStyle = colour;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.29); ctx.fill();
      if (label) {
        ctx.font = `bold 10px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(label, cx, cy - r - 2.5);
      }
    };
    if (!game.hasKey && game.explored.has(`${game.vault.key.x},${game.vault.key.y}`)) {
      dot(game.vault.key, '#ffd166', 4.4, 'KEY');
    }
    if (game.explored.has(`${game.vault.exit.x},${game.vault.exit.y}`) || game.hasKey) {
      dot(game.vault.exit, game.hasKey ? '#2ee6a8' : '#ff9a9a', 4.8, 'EXIT');
    }
    for (const mark of game.chalk) {
      const cx = mx + (mark.x / TILE) * scale, cy = my + (mark.y / TILE) * scale;
      ctx.fillStyle = 'rgba(245,240,220,0.75)';
      ctx.fillRect(cx - 1.4, cy - 1.4, 2.8, 2.8);
    }
    const pcx = mx + (game.player.x / TILE) * scale;
    const pcy = my + (game.player.y / TILE) * scale;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(pcx, pcy, 4.6, 0, 6.29); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(pcx, pcy);
    ctx.lineTo(pcx + Math.cos(game.player.facing) * 9, pcy + Math.sin(game.player.facing) * 9);
    ctx.stroke();
  }

  drawStick(stick) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(245,240,220,0.55)';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 52, 0, 6.29); ctx.stroke();
    const len = Math.hypot(stick.dx, stick.dy);
    const cap = len > 52 ? 52 / len : 1;
    ctx.fillStyle = 'rgba(255,209,102,0.85)';
    ctx.beginPath();
    ctx.arc(stick.ox + stick.dx * cap, stick.oy + stick.dy * cap, 21, 0, 6.29);
    ctx.fill();
  }

  panel(x, y, w, h, accent = '#ffd166') {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(8,11,22,0.88)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    ctx.fill(); ctx.stroke();
  }

  drawTitle(game, difficulties) {
    const { ctx, width: W, height: H } = this;
    ctx.fillStyle = 'rgba(5,8,16,0.55)';
    ctx.fillRect(0, 0, W, H);
    const w = Math.min(760, W - 48), h = Math.min(560, H - 48);
    const x = (W - w) / 2, y = (H - h) / 2;
    this.panel(x, y, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd166';
    ctx.font = `bold ${Math.min(52, w / 13)}px ${FONT}`;
    ctx.fillText('LANTERN OF THE', W / 2, y + 74);
    ctx.fillText('SUNKEN VAULT', W / 2, y + 128);
    ctx.fillStyle = '#7ef0c9';
    ctx.font = `bold 16.5px ${FONT}`;
    ctx.fillText('Five generated mazes. One brass key each. Oil that never stops draining.', W / 2, y + 162);
    ctx.fillStyle = '#e6ecf8';
    ctx.font = `15.5px ${FONT}`;
    const lines = [
      'Explore by lantern-light — the map fills only where you have walked.',
      'Gems hide in dead ends. Chalk marks your route. Sentries hunt your light.',
      'Spike plates and sentry hits spill oil: your timer is your health.',
      '',
      'WASD / arrows — move        Shift — dash (stamina)',
      'C or click — chalk mark     P — pause     R — relight vault',
      'Touch: drag to steer, tap to chalk.',
    ];
    lines.forEach((line, i) => ctx.fillText(line, W / 2, y + 202 + i * 25));
    // Difficulty picker.
    const bw = 196, bh = 58, gap = 16;
    const startX = W / 2 - (bw * 3 + gap * 2) / 2;
    difficulties.forEach((d, i) => {
      const bx = startX + i * (bw + gap), by = y + h - 148;
      const chosen = game.difficulty === i;
      ctx.fillStyle = chosen ? 'rgba(255,209,102,0.22)' : 'rgba(255,255,255,0.06)';
      ctx.strokeStyle = chosen ? '#ffd166' : '#5a6a86';
      ctx.lineWidth = chosen ? 2.6 : 1.6;
      ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 10); ctx.fill(); ctx.stroke();
      ctx.fillStyle = chosen ? '#ffe9a8' : '#c9d4e8';
      ctx.font = `bold 16px ${FONT}`;
      ctx.fillText(`${i + 1} · ${d.name}`, bx + bw / 2, by + 24);
      ctx.font = `12px ${FONT}`;
      ctx.fillStyle = '#aebad2';
      ctx.fillText(`oil ×${d.oil} · score ×${d.score}`, bx + bw / 2, by + 43);
    });
    const pulse = 0.72 + Math.sin(game.time * 3.2) * 0.28;
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillText('Press ENTER or click to descend', W / 2, y + h - 48);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#8a94a8';
    ctx.font = `12.5px ${FONT}`;
    ctx.fillText(`seed ${game.seed} · N for a new seed · every vault generated fresh`, W / 2, y + h - 22);
  }

  drawOverlay(game, title, lines) {
    const { ctx, width: W, height: H } = this;
    ctx.fillStyle = 'rgba(5,8,16,0.62)';
    ctx.fillRect(0, 0, W, H);
    const w = Math.min(640, W - 48), h = 120 + lines.length * 30;
    const x = (W - w) / 2, y = (H - h) / 2;
    this.panel(x, y, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd166';
    ctx.font = `bold 40px ${FONT}`;
    ctx.fillText(title, W / 2, y + 64);
    ctx.fillStyle = '#e6ecf8';
    ctx.font = `15.5px ${FONT}`;
    lines.forEach((line, i) => ctx.fillText(line, W / 2, y + 108 + i * 30));
    void game;
  }

  statsRows(game, stats) {
    const mins = Math.floor(stats.time / 60);
    const secs = Math.floor(stats.time % 60).toString().padStart(2, '0');
    return [
      ['Time in the vault', `${mins}:${secs}`],
      ['Steps counted', `${stats.steps}`],
      ['Gems recovered', `${stats.gems} / ${stats.gemsTotal}`],
      ['Map explored', `${stats.map}%`],
      ['Oil remaining', `${stats.oilLeft}s`],
      ...(stats.oilBonus !== undefined ? [['Escape + oil + map bonus', `+${1000 + stats.oilBonus + stats.mapBonus}`]] : []),
      ['Score', stats.score.toLocaleString('en-US')],
    ];
  }

  drawClear(game, victory) {
    const { ctx, width: W, height: H } = this;
    const stats = game.lastStats ?? {};
    ctx.fillStyle = 'rgba(5,12,10,0.58)';
    ctx.fillRect(0, 0, W, H);
    const w = Math.min(620, W - 48), h = Math.min(540, H - 48);
    const x = (W - w) / 2, y = (H - h) / 2;
    this.panel(x, y, w, h, '#2ee6a8');
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7ef0c9';
    ctx.font = `bold 42px ${FONT}`;
    ctx.fillText(victory ? 'YOU ESCAPED THE VAULT!' : 'VAULT CLEARED!', W / 2, y + 66);
    ctx.fillStyle = '#f5f0dc';
    ctx.font = `bold 16px ${FONT}`;
    ctx.fillText(victory
      ? `All five vaults, one lantern. Total time ${Math.floor(game.totalTime / 60)}:${Math.floor(game.totalTime % 60).toString().padStart(2, '0')} · ${game.totalGems} gems · ${game.totalSteps} steps`
      : `${stats.level ?? ''} — the door swings shut behind you.`, W / 2, y + 98);
    const rows = this.statsRows(game, stats);
    rows.forEach(([label, value], i) => {
      const ry = y + 146 + i * 36;
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.09)';
      ctx.beginPath(); ctx.roundRect(x + 56, ry - 24, w - 112, 32, 7); ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#c9d4e8';
      ctx.font = `15px ${FONT}`;
      ctx.fillText(label, x + 76, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffe9a8';
      ctx.font = `bold 16px ${FONT}`;
      ctx.fillText(value, x + w - 76, ry);
    });
    ctx.textAlign = 'center';
    const pulse = 0.72 + Math.sin(game.time * 3.2) * 0.28;
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 19px ${FONT}`;
    ctx.fillText(victory ? 'ENTER — back to the surface' : `ENTER — descend to ${LEVELS[game.levelIndex + 1]?.name ?? 'the deep'}`, W / 2, y + h - 34);
    ctx.globalAlpha = 1;
  }

  drawGameOver(game) {
    const { ctx, width: W, height: H } = this;
    const stats = game.lastStats ?? {};
    ctx.fillStyle = 'rgba(14,5,8,0.66)';
    ctx.fillRect(0, 0, W, H);
    const w = Math.min(620, W - 48), h = Math.min(500, H - 48);
    const x = (W - w) / 2, y = (H - h) / 2;
    this.panel(x, y, w, h, '#ff7a7a');
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff9a9a';
    ctx.font = `bold 42px ${FONT}`;
    ctx.fillText('THE LANTERN DIES', W / 2, y + 66);
    ctx.fillStyle = '#f5f0dc';
    ctx.font = `15.5px ${FONT}`;
    ctx.fillText(stats.reason ?? 'The dark keeps its secrets.', W / 2, y + 98);
    ctx.fillText('A wrong turn costs oil. Chalk, dash, and watch the map fill.', W / 2, y + 124);
    const rows = this.statsRows(game, stats).filter(([l]) => l !== 'Oil remaining');
    rows.forEach(([label, value], i) => {
      const ry = y + 170 + i * 36;
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.09)';
      ctx.beginPath(); ctx.roundRect(x + 56, ry - 24, w - 112, 32, 7); ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#c9d4e8';
      ctx.font = `15px ${FONT}`;
      ctx.fillText(label, x + 76, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffe9a8';
      ctx.font = `bold 16px ${FONT}`;
      ctx.fillText(value, x + w - 76, ry);
    });
    ctx.textAlign = 'center';
    const pulse = 0.72 + Math.sin(game.time * 3.2) * 0.28;
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 19px ${FONT}`;
    ctx.fillText('ENTER — relight and retry this vault', W / 2, y + h - 34);
    ctx.globalAlpha = 1;
  }

  drawMessage(game) {
    if (!game.message || game.time > game.messageUntil) return;
    if (game.screen === 'title') return;
    const { ctx, width: W, height: H } = this;
    ctx.font = `bold 16.5px ${FONT}`;
    const w = Math.min(W - 60, ctx.measureText(game.message).width + 44);
    const x = (W - w) / 2, y = H - 92;
    ctx.fillStyle = 'rgba(8,11,22,0.88)';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.roundRect(x, y, w, 42, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.textAlign = 'center';
    ctx.fillText(game.message, W / 2, y + 27);
  }
}
