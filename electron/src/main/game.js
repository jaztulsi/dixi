// Game mode, by voice: "follow this player", "follow the one in red", "walk forward for 3 seconds", "jump",
// "stop following". For casual games (Roblox, Minecraft…) as a hands-free aid: plain key presses only.
// Following works like this: Claude finds the player once; then a small local tracker (template matching on a
// tiny gray frame, no AI) keeps it in view and steers with the arrow keys while W is held. Claude looks again
// only when the tracker loses it. Games with anti-cheat get no automated keys at all, and nothing here aims or
// shoots. Every exit path lets go of every key.

// Casual games where pressing keys for you is fine. ANTI_CHEAT: competitive games, where it could cost your account.
const GAMES = /^(?:roblox|robloxplayer|minecraft|stardew valley|terraria|among us|fall guys|rocket league|the sims ?\d*|animal crossing)\b/i;
const ANTI_CHEAT = /\b(?:valorant|fortnite|counter-?strike|cs2|apex|overwatch|call of duty|warzone|league of legends|rust|pubg|rainbow six|siege|battlefield|dota|marvel rivals|the finals|escape from tarkov|destiny)\b/i;

export const isGame = (app = {}) => GAMES.test(app.name ?? '') || /^com\.roblox\.|minecraft|mojang/i.test(app.bundle ?? '');
/** 'on' for a casual game, 'off' (with why) for one with anti-cheat, null when no game is in front. */
export function gameMode(app = {}) {
  const name = String(app.name ?? '');
  if (ANTI_CHEAT.test(name)) return { mode: 'off', why: `${name} uses anti-cheat, so I won't press keys in it. Automated input could get your account banned.` };
  return isGame(app) ? { mode: 'on' } : null;
}

import { GAME } from '../renderer/core/everywhere-words.js';
export { GAME };

const DIRS = { forward: 'w', forwards: 'w', ahead: 'w', back: 's', backward: 's', backwards: 's', left: 'a', right: 'd' };

/** Words → { verb: 'follow'|'move'|'jump'|'stop', target?, key?, secs? }, or null. */
export function gameIntent(text) {
  const t = String(text ?? '').trim().replace(/[.!?]+$/, '');
  if (!GAME.test(t)) return null;
  if (/^(?:please\s+)?stop\b/i.test(t)) return { verb: 'stop' };
  if (/^(?:please\s+)?jump\b/i.test(t)) return { verb: 'jump' };
  const f = t.match(/^(?:please\s+)?(?:follow|chase|go after|track)\s+(.+)$/i);
  if (f) {
    // "this player" means the other player nearest the middle (yours is the one the camera follows); "the guy in red" as said.
    const target = f[1].replace(/^(?:this|that)\s+(?:player|guy|person|one|character|dude|girl|kid)$/i, '').trim();
    return { verb: 'follow', target: target || 'the other player nearest the middle of the screen' };
  }
  if (/^(?:keep walking|keep going)$/i.test(t)) return { verb: 'move', key: 'w', secs: 10 };
  const m = t.match(/(forwards?|ahead|backwards?|back|left|right)\b(?:.*?\b(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?))?/i);
  return { verb: 'move', key: DIRS[m[1].toLowerCase()], secs: Math.min(10, Math.max(0.2, Number(m[2]) || 2)) };
}

// ---- the local tracker: normalized cross-correlation on gray frames { w, h, data: Uint8Array } ----
/** The patch of a frame inside box { x, y, w, h } (frame pixels). */
export function crop(f, b) {
  const out = new Float32Array(b.w * b.h);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) out[y * b.w + x] = f.data[(b.y + y) * f.w + b.x + x];
  return { w: b.w, h: b.h, data: out };
}
function ncc(f, t, ox, oy, tMean, tNorm) {
  let sum = 0;
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) sum += f.data[(oy + y) * f.w + ox + x];
  const mean = sum / (t.w * t.h);
  let num = 0, den = 0;
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
    const a = f.data[(oy + y) * f.w + ox + x] - mean;
    num += a * (t.data[y * t.w + x] - tMean); den += a * a;
  }
  return den && tNorm ? num / Math.sqrt(den * tNorm) : 0;
}
/** Best match of template t in frame f within `radius` px of box `near` → { x, y, w, h, score }. */
export function match(f, t, near, radius = 16) {
  let tMean = 0;
  for (const v of t.data) tMean += v;
  tMean /= t.data.length;
  let tNorm = 0;
  for (const v of t.data) tNorm += (v - tMean) ** 2;
  let best = { score: -1 };
  // ponytail: a full search window every frame; fine at 160×100 and a few fps, add a coarse-to-fine pass if it lags
  for (let y = Math.max(0, near.y - radius); y <= Math.min(f.h - t.h, near.y + radius); y++) {
    for (let x = Math.max(0, near.x - radius); x <= Math.min(f.w - t.w, near.x + radius); x++) {
      const s = ncc(f, t, x, y, tMean, tNorm);
      if (s > best.score) best = { x, y, w: t.w, h: t.h, score: s };
    }
  }
  return best;
}
const diff = (a, b) => { let d = 0; for (let i = 0; i < a.data.length; i++) d += Math.abs(a.data[i] - b.data[i]); return d / a.data.length; };

/** A box in 0–1 screen fractions → frame pixels, kept inside the frame and at least 4×4. */
export function toFrame(box, f) {
  const w = Math.max(4, Math.min(f.w, Math.round(box.w * f.w))), h = Math.max(4, Math.min(f.h, Math.round(box.h * f.h)));
  return { x: Math.max(0, Math.min(f.w - w, Math.round(box.x * f.w))), y: Math.max(0, Math.min(f.h - h, Math.round(box.y * f.h))), w, h };
}

/**
 * Follows a player until stopped. deps:
 *   grab() → gray frame | null; locate(target) → box in 0–1 screen fractions | null (one Claude look);
 *   keys { keyDown, keyUp, releaseAll }; inGame() → still the game in front?; signal; say; now; sleep.
 * Returns why it stopped: 'stopped' | 'left the game' | 'lost' | 'time' | 'no screen'.
 */
export async function follow({ target, grab, locate, keys, inGame, signal, say = () => {}, maxMs = 600000, fps = 6,
  now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const t0 = now();
  let tpl = null, box = null, misses = 0, lastLook = 0, lastApp = 0, prev = null, stillSince = now(), walking = false, turn = null;
  const set = async (key, on) => { if (on) await keys.keyDown(key); else await keys.keyUp(key); };
  const steer = async (want) => { if (want === turn) return; if (turn) await set(turn, false); turn = want; if (want) await set(want, true); };
  const walk = async (on) => { if (on !== walking) { walking = on; await set('w', on); } };
  const relocate = async () => {
    const f = await grab();
    if (!f) return null;
    const b = await locate(target);
    lastLook = now();
    if (!b) return null;
    box = toFrame(b, f); tpl = crop(f, box); misses = 0;
    return f;
  };
  try {
    if (!(await relocate())) { say(`I can't see ${target}.`); return tpl ? 'lost' : 'no screen'; }
    say('Following. Say “stop following” to stop.');
    while (!signal?.aborted) {
      if (now() - t0 > maxMs) { say('I stopped following: that was ten minutes.'); return 'time'; }
      if (now() - lastApp > 1000) { lastApp = now(); if (!(await inGame())) return 'left the game'; }
      const f = await grab();
      if (!f) return 'no screen';
      const m = match(f, tpl, box);
      // Lost it, or time for a fresh look (the tracker drifts): Claude finds it again. Three misses in a row = stop.
      if (m.score < 0.5 || now() - lastLook > 12000) {
        await walk(false); await steer(null);
        if (!(await relocate())) { if (++misses >= 3) { say(`I lost ${target}.`); return 'lost'; } continue; }
        continue;
      }
      box = m;
      if (m.score > 0.75) for (let i = 0; i < tpl.data.length; i++) tpl.data[i] = tpl.data[i] * 0.85 + f.data[(m.y + Math.floor(i / tpl.w)) * f.w + m.x + (i % tpl.w)] * 0.15;
      // Steer: turn the camera toward it, walk while it's far, stop when it's close.
      const off = (m.x + m.w / 2) / f.w - 0.5;
      await steer(off < -0.12 ? 'left' : off > 0.12 ? 'right' : null);
      await walk(m.h / f.h < 0.35);
      // Walking but the picture isn't changing: stuck on something, so jump.
      if (prev && walking && diff(prev, f) > 2) stillSince = now();
      if (!walking) stillSince = now();
      if (now() - stillSince > 1500) { await keys.keyDown('space'); await sleep(80); await keys.keyUp('space'); stillSince = now(); }
      prev = f;
      await sleep(1000 / fps);
    }
    return 'stopped';
  } finally {
    await keys.releaseAll();
  }
}

/** "walk forward for 3 seconds", "jump": one key, held, then let go (also when stopped). */
export async function press({ key, secs = 0.1 }, { keys, signal, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  try {
    await keys.keyDown(key);
    const end = Date.now() + Math.min(10, secs) * 1000;
    while (!signal?.aborted && Date.now() < end) await sleep(Math.min(100, end - Date.now()));
  } finally { await keys.keyUp(key); }   // only this key: "jump" while following keeps W held
}
