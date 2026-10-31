import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameIntent, gameMode, isGame, match, crop, follow, press } from '../../src/main/game.js';
import { keyDown, keyUp, releaseAll, heldKeys, setKeyPump } from '../../src/main/input.js';

test('game words, and only game words', () => {
  assert.deepEqual(gameIntent('follow this player'), { verb: 'follow', target: 'the other player nearest the middle of the screen' });
  assert.equal(gameIntent('Follow the guy in red.').target, 'the guy in red');
  assert.deepEqual(gameIntent('stop following'), { verb: 'stop' });
  assert.deepEqual(gameIntent('jump'), { verb: 'jump' });
  assert.deepEqual(gameIntent('walk forward for 3 seconds'), { verb: 'move', key: 'w', secs: 3 });
  assert.equal(gameIntent('go left').key, 'a');
  assert.equal(gameIntent('run forward for 60 seconds').secs, 10);
  for (const s of ['follow up on that email', 'move this window left', 'jump to the next page', 'what is this', 'stop']) assert.equal(gameIntent(s), null, s);
});

test('casual games yes, anti-cheat games no (and says why)', () => {
  assert.equal(gameMode({ name: 'Roblox' }).mode, 'on');
  assert.equal(isGame({ name: 'RobloxPlayer', bundle: 'com.roblox.RobloxPlayer' }), true);
  const v = gameMode({ name: 'VALORANT' });
  assert.equal(v.mode, 'off'); assert.match(v.why, /anti-cheat/);
  assert.equal(gameMode({ name: 'Safari' }), null);
});

const frame = (w, h, at) => {   // a bright 6×6 square with a dark dot, on noise
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37) % 50;
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) data[(at.y + y) * w + at.x + x] = x === 2 && y === 3 ? 20 : 220;
  return { w, h, data };
};

test('the tracker finds the player after it moves', () => {
  const a = frame(160, 100, { x: 50, y: 40 }), b = frame(160, 100, { x: 58, y: 44 });
  const t = crop(a, { x: 50, y: 40, w: 6, h: 6 });
  const m = match(b, t, { x: 50, y: 40 });
  assert.deepEqual([m.x, m.y], [58, 44]);
  assert.ok(m.score > 0.9);
});

const fakeKeys = () => { const held = new Set(); return { held, keyDown: async (k) => held.add(k), keyUp: async (k) => held.delete(k), releaseAll: async () => held.clear() }; };

test('following lets go of every key when stopped or when the game is no longer in front', async () => {
  for (const how of ['abort', 'app']) {
    const keys = fakeKeys(), ac = new AbortController();
    let n = 0, sawW = false;
    const why = await follow({
      target: 'the player', keys, signal: ac.signal, fps: 1000, sleep: async () => {},
      grab: async () => frame(160, 100, { x: 20, y: 40 }),   // far off to the left: walks and turns
      locate: async () => ({ x: 20 / 160, y: 40 / 100, w: 6 / 160, h: 6 / 100 }),
      inGame: async () => how !== 'app' || n < 20,
      now: () => { n++; if (keys.held.has('w')) sawW = true; if (how === 'abort' && n > 30) ac.abort(); return n * 400; },
    });
    assert.equal(why, how === 'abort' ? 'stopped' : 'left the game');
    assert.equal(sawW, true);
    assert.equal(keys.held.size, 0, how);
  }
});

test('a timed move lets go too', async () => {
  const keys = fakeKeys(), ac = new AbortController();
  setTimeout(() => ac.abort(), 20);
  await press({ key: 'w', secs: 5 }, { keys, signal: ac.signal });
  assert.equal(keys.held.size, 0);
});

test('held keys: only game keys, and releaseAll lets go of all of them, any number of times', async () => {
  const lines = [];
  setKeyPump((l) => lines.push(l));
  await keyDown('w'); await keyDown('left'); await keyDown('space');
  await assert.rejects(keyDown('cmd'));
  assert.deepEqual(heldKeys().sort(), ['left', 'space', 'w']);
  await keyUp('left');
  await releaseAll(); await releaseAll();
  assert.deepEqual(heldKeys(), []);
  assert.deepEqual(lines, ['1 13 0', '1 123 0', '1 49 0', '0 123 0', '0 13 0', '0 49 0']);
  setKeyPump(null);
});
