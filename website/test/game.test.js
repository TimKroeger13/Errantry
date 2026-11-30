'use strict';
// The online game driver (website/src/js/game.js) runs whole games headless: the human seat is played
// either by the same AI (sanity: win rates like the simulator) or at random (robustness).
const test = require('node:test');
const assert = require('node:assert');
const Game = require('../src/js/game');
const ai = require('../../simulation/src/ai');

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function playGame(opt, mode, r) {
  const G = Game.create(opt), g = G.g;
  for (let guard = 0; guard < 400; guard++) {
    const st = G.newRound();
    if (st.over) return st.over;
    if (G.canFlee) {
      const words = G.fleeWords();
      assert.strictEqual(words[0], null);
      const flee = mode === 'ai' ? G.fleeHint().flee : r() < 0.2;
      if (G.decideFlee(flee, words)) continue;
    } else G.decideFlee(false, null);
    const sw = G.startWords();
    G.decideStart(mode === 'ai' ? G.startHint().start : Math.floor(r() * G.nP), sw);
    for (let p = G.nextActor(); p >= 0; p = G.nextActor()) {
      if (G.isBot(p)) { G.botMove(p); continue; }
      let mv;
      if (mode === 'ai') mv = G.playHint();
      else {
        const hand = g.players[0].hand;
        if (G.canKeep() && r() < 0.3) mv = { pass: true };
        else {
          const c = hand[Math.floor(r() * hand.length)];
          const ts = [...Array(G.nP).keys()].filter((t) => G.canTarget(c, t));
          mv = { card: c, target: ts[Math.floor(r() * ts.length)] };
        }
      }
      G.humanMove(mv);
    }
    // human resolves like the AI would (converted to the website's action format)
    const pile = G.pile(0);
    const web = ai.resolveActions(g, 0).map((a) => ({ i: pile.indexOf(a.card), opt: G.toWeb(a.card, a.opt) }));
    let alive = G.applyHuman(web);
    for (let p = 1; p < G.nP && alive; p++) alive = G.applyBot(p, G.botActions(p));
    if (!alive) return G.lose();
    const end = G.endRound();
    if (end.over) return end.over;
  }
  throw new Error('game did not end');
}

test('online game driver: whole games end properly (AI and random human, 2 and 3 players, all variants)', () => {
  const r = rng(5);
  let n = 0;
  for (const players of [2, 3]) for (const variant of ['tutorial', 'standard', 'expansion']) for (const mode of ['ai', 'random']) {
    for (let i = 0; i < 3; i++) {
      const res = playGame({ players, variant, seed: 1000 + n++ }, mode, r);
      assert.ok(res && typeof res.win === 'boolean');
      if (res.win) assert.ok(res.hp.every((h) => h > 0));
    }
  }
});

test('online game driver: with the AI in the human seat the team still wins most Tutorial games', () => {
  let wins = 0;
  for (let i = 0; i < 12; i++) if (playGame({ players: 2, variant: 'tutorial', seed: 77 + i }, 'ai', rng(i)).win) wins++;
  assert.ok(wins >= 7, 'tutorial wins: ' + wins + '/12');
});
