// Controllers: reading one, and the names and shapes of its buttons.
// What each button does is in padplay.js.

// Standard layout: 0 bottom face button (✕ / A), 1 right (○ / B), 2 left (□ / X), 3 top (△ / Y),
// 6 and 7 L2 and R2, 8 Create / View, 9 Options / Menu, 12 to 15 the d-pad.
const DPAD = { 12: 'U', 13: 'D', 14: 'L', 15: 'R' };
const DEAD = 0.25, FULL = 0.95;                 // a stick: nothing below, everything above
const CURVE = 1.3;                              // a little softer near the middle, so gentle pushes are gentle
const PUSH = 0.5, LET_GO = 0.35;                // as a direction (pipes, menus): how far counts as a push, and as let go
const REPEAT_WAIT = 0.35, REPEAT = 0.12;        // seconds, moving through menus with a direction held

// y up is positive, as the game's own touch stick has it
function analog(x, y) {
  const len = Math.hypot(x, y);
  if (len < DEAD) return [0, 0];
  const k = Math.min(1, (len - DEAD) / (FULL - DEAD)) ** CURVE / len;
  return [x * k, -y * k];
}
function stickDir(x, y, was) {
  const ax = Math.abs(x), ay = Math.abs(y), len = Math.hypot(x, y);
  if (len < (was ? LET_GO : PUSH)) return null;
  const d = ax > ay ? (x > 0 ? 'R' : 'L') : (y > 0 ? 'D' : 'U');
  // near a diagonal, keep the direction already pushed
  if (was && d !== was && Math.max(ax, ay) < 1.25 * Math.min(ax, ay)) return was;
  return d;
}

export const pad = {
  active: false,           // the controller was used last (its button names show)
  seen: false, connected: false, id: '', family: 'xbox', standard: true,
  x: 0, y: 0, rx: 0, ry: 0, rise: 0, dir: null,
  held: [], stick: null, nextRepeat: 0, t: 0,

  setId(id) {
    this.id = id;
    // Xbox first: "Xbox Wireless Controller" also has PlayStation's "wireless controller" in it
    this.family = /045e|xbox|xinput/i.test(id) ? 'xbox'
      : /057e|pro controller|joy-con/i.test(id) ? 'nintendo'
      : /054c|dualsense|dualshock|playstation|wireless controller/i.test(id) ? 'ps' : 'xbox';
  },
  // The one in use: the last with a button down or a stick moved. Some computers list a controller
  // twice, the first a copy that never changes.
  index: null, axes: {},
  read() {
    let pads = [];
    try { pads = [...(navigator.getGamepads?.() || [])].filter((p) => p?.connected); } catch { /* not allowed here */ }
    // a stick counts when it moves, not where it rests (one can rest off-center)
    const used = pads.find((p) => p.buttons.some((b) => b.pressed)
      || p.axes.some((a, i) => Math.abs(a - (this.axes[p.index]?.[i] ?? a)) > 0.5));
    for (const p of pads) if (!this.axes[p.index] || p === used) this.axes[p.index] = [...p.axes];
    if (used) this.index = used.index;
    return pads.find((p) => p.index === this.index) || pads[0] || null;
  },
  // Once an update. What's new: pressed buttons, the direction to move a menu's focus, whether it
  // was used at all, and whether the controller has just gone.
  poll(dt) {
    const out = { pressed: [], nav: null, used: false, lost: false, found: false };
    this.t += dt;
    const p = this.read();
    if (!p) {
      out.lost = this.connected;
      this.connected = false; this.held = []; this.stick = this.dir = null;
      this.x = this.y = this.rx = this.ry = this.rise = 0;
      return out;
    }
    const fresh = out.found = !this.connected;
    this.connected = true;
    if (p.id !== this.id) this.setId(p.id);
    this.standard = p.mapping === 'standard';
    const held = Array.from(p.buttons, b => b.pressed), ax = (i) => p.axes[i] || 0;
    const val = (i) => { const b = p.buttons[i]; const v = b ? Math.max(b.value || 0, b.pressed && !b.value ? 1 : 0) : 0; return v < 0.1 ? 0 : v; };
    const stick = stickDir(ax(0), ax(1), fresh ? null : this.stick);
    [this.x, this.y] = analog(ax(0), ax(1));
    const dx = (held[15] ? 1 : 0) - (held[14] ? 1 : 0), dy = (held[12] ? 1 : 0) - (held[13] ? 1 : 0);
    if (dx || dy) { const m = Math.hypot(dx, dy); this.x = dx / m; this.y = dy / m; }
    // without the standard layout, the right stick and triggers could be anything (and some rest at full)
    [this.rx, this.ry] = this.standard ? analog(ax(2), ax(3)) : [0, 0];
    this.rise = this.standard ? val(7) - val(6) : 0;
    let nav = null;
    if (fresh) { out.used = held.some(Boolean); this.nextRepeat = this.t + REPEAT_WAIT; }   // the press that shows the browser a controller only says "I'm here"
    else {
      held.forEach((h, i) => {
        if (!h || this.held[i]) return;
        out.used = true;
        if (DPAD[i]) nav = DPAD[i]; else out.pressed.push(i);
      });
      if (!nav && stick && stick !== this.stick) nav = stick;
      if (this.x || this.y || this.rx || this.ry) out.used = true;
    }
    const dpad = held[12] ? 'U' : held[13] ? 'D' : held[14] ? 'L' : held[15] ? 'R' : null;
    // the d-pad's newest press wins over one still held
    this.dir = dpad ? (nav && held[{ U: 12, D: 13, L: 14, R: 15 }[nav]] ? nav : held[{ U: 12, D: 13, L: 14, R: 15 }[this.dir]] ? this.dir : dpad) : stick;
    if (nav) { out.nav = nav; this.nextRepeat = this.t + REPEAT_WAIT; }
    else if (this.dir && !fresh && this.t >= this.nextRepeat) { out.nav = this.dir; this.nextRepeat = this.t + REPEAT; }
    this.held = held; this.stick = stick;
    if (out.used) this.seen = true;
    return out;
  },
  rumble(strength, ms) {
    try { this.read()?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength / 2 })?.catch?.(() => { }); } catch { /* no rumble */ }
  },
};

// ---------- button names and shapes ----------
const NAMES = {
  ps: { l2: 'L2', r2: 'R2', create: 'Create', options: 'Options' },
  xbox: { bottom: 'A', right: 'B', left: 'X', top: 'Y', l2: 'LT', r2: 'RT', create: 'View', options: 'Menu' },
  nintendo: { bottom: 'B', right: 'A', left: 'Y', top: 'X', l2: 'ZL', r2: 'ZR', create: '−', options: '+' },
};
// PlayStation's symbols are drawn as shapes: fonts often lack them
const SHAPE = {
  bottom: ['Cross', '<path d="M7.6 7.6l8.8 8.8M16.4 7.6l-8.8 8.8"/>'],
  right: ['Circle', '<circle cx="12" cy="12" r="5.2"/>'],
  left: ['Square', '<path d="M7.4 7.4h9.2v9.2H7.4z"/>'],
  top: ['Triangle', '<path d="M12 6.4l5.4 9.2H6.6z"/>'],
};
// HTML for one button, on the player's own controller
export function btn(pos) {
  const name = NAMES[pad.family][pos];
  if (!name) return `<span class="pbtn" role="img" aria-label="${SHAPE[pos][0]}"><svg viewBox="0 0 24 24" aria-hidden="true">${SHAPE[pos][1]}</svg></span>`;
  return `<span class="pbtn${name.length > 1 ? ' wide' : ''}">${name}</span>`;
}
// what the prompts show now: changes when the player swaps between keys and a controller, or controllers
export const padKind = () => (pad.active ? pad.family : '');
