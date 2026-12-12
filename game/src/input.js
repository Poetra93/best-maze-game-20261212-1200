// Keyboard, mouse and touch. Movement is a smooth vector (WASD / arrows),
// Shift dashes, Space or C drops chalk, a click chalks the clicked floor,
// and on touch screens a floating thumb-stick appears where you press.

export class Input {
  constructor(canvas, hooks) {
    this.canvas = canvas;
    this.hooks = hooks;
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, down: false };
    this.stick = null;         // { id, ox, oy, dx, dy }
    this.pressed = new Set();  // one-shot actions this frame
    this.bind();
  }

  bind() {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (!e.repeat) this.pressed.add(k);
      this.keys.add(k);
      this.hooks.onAnyInput?.();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.stick = null; });

    this.canvas.addEventListener('pointermove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      if (this.stick && e.pointerId === this.stick.id) {
        this.stick.dx = e.clientX - this.stick.ox;
        this.stick.dy = e.clientY - this.stick.oy;
      }
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      this.hooks.onAnyInput?.();
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      this.mouse.down = true;
      if (e.pointerType === 'touch') {
        this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
      } else {
        this.hooks.onClick?.(e.clientX, e.clientY, e.button);
      }
    });
    const release = (e) => {
      this.mouse.down = false;
      if (this.stick && e.pointerId === this.stick.id) {
        // A short tap (barely moved) chalks that spot instead of steering.
        if (Math.hypot(this.stick.dx, this.stick.dy) < 14) {
          this.hooks.onClick?.(this.stick.ox, this.stick.oy, 0);
        }
        this.stick = null;
      }
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // Movement vector in [-1,1]^2, normalised when it would exceed 1.
  moveVector() {
    let x = 0, y = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    if (this.stick) {
      const dead = 10, full = 56;
      const len = Math.hypot(this.stick.dx, this.stick.dy);
      if (len > dead) {
        const scale = Math.min(1, (len - dead) / (full - dead)) / len;
        x += this.stick.dx * scale;
        y += this.stick.dy * scale;
      }
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y, magnitude: Math.min(1, len) };
  }

  get dashing() {
    return this.keys.has('shift') || this.keys.has('x');
  }

  consume(key) {
    if (!this.pressed.has(key)) return false;
    this.pressed.delete(key);
    return true;
  }

  endFrame() { this.pressed.clear(); }
}
