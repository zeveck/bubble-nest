// What a controller does: swimming, the action button, and every menu.
import { pad, padKind } from './gamepad.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { progress } from './progress.js';

const LOOK_YAW = 2.6, LOOK_PITCH = 1.5;          // radians a second, right stick all the way
const PX = 0.005;                                // the game turns look pixels into radians (its sensitivity comes on top)

export function makePadplay(g) {                 // g: main.js's side of things (ui, ctx, fb, and what's going on)
  const { ui, ctx, fb } = g;
  let wasMode = null, hold = false, holdDir = null;   // a stick held through a wipe doesn't steer the next place
  let el = null, rect = null, node = null, shownAt = 0, clock = 0, navHold = false;
  let mem = {};                                  // which button each open menu was left on
  let lastKind = '', lastTitle = '';

  // ---------- keys or controller: whichever was used last ----------
  function use(on) {
    if (pad.active === on) return;
    pad.active = on;
    if (!on) { paint(null); node = null; disconnected(false); }
    prompts();
  }
  function prompts() {
    const k = padKind(); if (k === lastKind) return;
    lastKind = k;
    ui.padChanged();
  }
  addEventListener('keydown', () => use(false), true);
  addEventListener('pointerdown', () => use(false), true);
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) use(false); }, true);

  // sound needs a key or a click first (a browser rule): until then, making it would only save up the noise
  audio.blocked = () => pad.active && !!navigator.userActivation && !navigator.userActivation.hasBeenActive;

  // ---------- "Controller disconnected" ----------
  function disconnected(on) {
    document.querySelector('.padlost')?.remove();
    if (!on) return;
    const h2 = ui.isOpen && ui.screen.querySelector('.panel h2');
    if (h2) { const p = document.createElement('p'); p.className = 'padlost'; p.textContent = 'Controller disconnected'; h2.after(p); }
  }

  // ---------- menus ----------
  const menuOpen = () => ui.isOpen && !ui.screen.querySelector('.worldcard, .loading');
  const items = () => [...ui.screen.querySelectorAll('button, input, a[href]')].filter(e => !e.disabled && e.getClientRects().length);
  const menuName = () => { const s = ui.screen; if (s.querySelector('.q')) return 'confirm'; if (s.querySelector('.fishcard')) return 'fish'; return s.querySelector('h2')?.firstChild.textContent.trim() || 'title'; };
  const keyOf = (e) => ['a', 'f', 'w', 't', 'k', 'go', 'become'].map(k => e.dataset[k] && k + e.dataset[k]).find(Boolean) || e.getAttribute('href');
  function paint(e) {
    el?.classList.remove('padfocus');
    el = e || null;
    if (!el) return;
    el.classList.add('padfocus');
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    rect = el.getBoundingClientRect();
    if (menuName() !== 'confirm') mem[menuName()] = keyOf(el);
  }
  function ensure() {
    const now = ui.screen.firstElementChild;
    if (now !== node) {                          // a new screen (or the same one drawn again)
      node = now; shownAt = clock; el = null; navHold = true;
      const list = items(), s = ui.screen;
      paint(list.find(e => mem[menuName()] && keyOf(e) === mem[menuName()])
        || (/erase/i.test(s.querySelector('.q')?.textContent || '') && s.querySelector('[data-a=no]'))
        || (menuName() === 'Collection' && s.querySelector('.card.current'))
        || s.querySelector('.btn.primary') || list[0]);
      return;
    }
    if (el && el.isConnected && el.getClientRects().length) { if (!el.classList.contains('padfocus')) el.classList.add('padfocus'); return; }
    paint(nearest(items(), rect));
  }
  function nearest(list, r) {
    if (!r) return list[0];
    let best = null, bd = Infinity;
    for (const e of list) { const b = e.getBoundingClientRect(), d = Math.hypot(b.x + b.width / 2 - r.x - r.width / 2, b.y + b.height / 2 - r.y - r.height / 2); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  // the closest one that way, counting sideways distance extra
  function closest(list, from, d) {
    const a = from.getBoundingClientRect();
    const gap = (lo, hi, lo2, hi2) => Math.max(0, lo2 - hi, lo - hi2);
    let best = null, score = Infinity;
    for (const e of list) {
      if (e === from) continue;
      const b = e.getBoundingClientRect();
      const x = b.x + b.width / 2 - a.x - a.width / 2, y = b.y + b.height / 2 - a.y - a.height / 2;
      const up = d === 'U' || d === 'D', along = { U: -y, D: y, L: -x, R: x }[d];
      if (along <= 4) continue;
      const aside = up ? gap(a.left, a.right, b.left, b.right) : gap(a.top, a.bottom, b.top, b.bottom);
      const s = along + aside * (up ? 1 : 2.5) + Math.abs(up ? x : y) * 0.3;
      if (!up && aside > 0 && aside > along) continue;   // not really that way
      if (s < score) { score = s; best = e; }
    }
    return best;
  }
  function nav(d) {
    if (!el) return;
    if (el.type === 'range' && (d === 'L' || d === 'R')) {
      if (d === 'R') el.stepUp(); else el.stepDown();
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const to = closest(items(), el, d);
    if (to) paint(to);
    else if (d === 'U' || d === 'D') scrollBy(d === 'D' ? 90 : -90);   // nothing more that way: long text moves instead
  }
  function back() {
    const b = ['back', 'no', 'resume', 'ok'].map(a => ui.screen.querySelector(`[data-a=${a}]`)).find(Boolean);
    b?.click();
  }
  function scrollBy(y) {
    const box = [...ui.screen.querySelectorAll('.panel, .panel *'), ui.screen].find(e => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY));
    if (box) box.scrollTop += y;
  }
  function menu(now, dt) {
    ensure();
    if (pad.ry) scrollBy(-pad.ry * 700 * dt);
    if (!pad.dir) navHold = false;               // a stick held as the menu opened moves nothing until it's let go
    // a card that pops up by itself isn't put away by a press meant for something else
    const early = ui.screen.querySelector('.celebrate') && clock - shownAt < 0.7;
    if (now.nav && !navHold) nav(now.nav);
    for (const b of now.pressed) {
      if (b === 0 && el && !early) { el.click(); return; }
      if (b === 1 && !early) { back(); return; }
      if (b === 9 && !early) {
        if (ui.screen.querySelector('.celebrate')) back();
        else if (menuName() === 'title') ui.screen.querySelector('.btn.primary')?.click();
        else if (g.paused()) g.resume();
        return;
      }
      if (b === 8 && !early && g.paused() && !ui.screen.querySelector('.celebrate')) { g.resume(); return; }
    }
  }

  // ---------- "Report a bug" ----------
  let noteEl = null;
  function note(on) {
    if (on && !noteEl) { noteEl = document.createElement('div'); noteEl.className = 'padnote'; document.body.appendChild(noteEl); }
    if (noteEl) { noteEl.hidden = !on; if (on) noteEl.innerHTML = ui.padNote(); }
  }
  addEventListener('gh-feedback:close', () => note(false));
  function report(now) {
    note(true);
    const list = [...(fb.shadowRoot?.querySelectorAll('.popup a[href], .popup button:not([disabled]), .popup input:not([disabled]), .popup textarea:not([disabled])') || [])].filter(e => e.getClientRects().length);
    const cur = list.includes(fb.shadowRoot?.activeElement) ? fb.shadowRoot.activeElement : null;
    if (now.nav) { const to = cur ? closest(list, cur, now.nav) : list[0]; to?.focus(); to?.scrollIntoView({ block: 'nearest' }); }
    for (const b of now.pressed) {
      if (b === 1) { fb.close(); node = null; return; }
      if (b === 0 && cur && !cur.matches('input:not([type=checkbox]), textarea')) { cur.click(); return; }
    }
  }

  // ---------- swimming ----------
  function play(now, dt) {
    const mode = g.mode(), name = g.modeName(), p = input.pad;
    if (g.busy() || mode !== wasMode) { hold = true; holdDir = pad.dir; wasMode = mode; }
    if (hold && ((!pad.x && !pad.y && !pad.dir) || (!g.busy() && (name === 'pipe' ? pad.dir !== holdDir : !mode.arriving)))) hold = false;
    if (g.busy()) return;
    if (!hold) {
      p.x = pad.x; p.y = pad.y; p.dir = pad.dir;
      if (now.nav && input.enabled && name === 'pipe') input.dirQueue = now.nav;
    }
    p.rise = progress.s.settings.invert ? -pad.rise : pad.rise;
    if (pad.rx || pad.ry) {
      input.look.dx += pad.rx * LOOK_YAW * dt / PX; input.look.dy -= pad.ry * LOOK_PITCH * dt / PX;
      input.look.lastAt = performance.now();
    }
    for (const b of now.pressed) {
      if (b === 9) { g.pause(); return; }
      if (b === 8) { ctx.openMap(); return; }
      if (!input.enabled) continue;
      if (name === 'pipe') { if (b === 0) ctx.flare(); continue; }
      if (b === 0 && ui.action) { if (ui.action.disabled) audio.sfx('deny'); else ctx.doAction(ui.action.id); }
      if (name !== 'tank' || mode.partyT > 0) continue;
      if (b === 3) { if (mode.tubeLocked()) ctx.toast('Eat the floating bites first!', 'bite'); else mode.goTube(); }
      if (b === 2 && mode.leafScreen()) mode.goLeaf();
    }
  }

  // ---------- once an update ----------
  function update(dt) {
    clock += dt;
    const now = pad.poll(dt), p = input.pad;
    p.x = p.y = p.rise = 0; p.dir = null;
    if (now.lost && pad.active) { if (!g.paused() && !ui.isOpen) g.pause(); disconnected(true); }
    if (now.found) disconnected(false);
    if (now.used) use(true);
    prompts();                                   // another controller, with other button names
    if (pad.active) {
      if (!audio.ctx && navigator.userActivation?.hasBeenActive) audio.unlock();
      const t = pad.active + '|' + !!audio.ctx;
      if (t !== lastTitle) { lastTitle = t; ui.titleNote(); }
    }
    if (!ui.isOpen) { mem = {}; if (el) paint(null); node = null; }
    if (!pad.active || !pad.connected) return;
    if (fb?.isOpen) report(now);
    else if (menuOpen()) menu(now, dt);
    else if (g.mode()) { play(now, dt); return; }
    hold = true; holdDir = pad.dir;
  }
  return { update };
}
