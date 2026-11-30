// Online game driver: one human (seat 0) plays with 1 or 2 bots. Uses the simulator's engine and the
// "human" AI preset (own hand + public information only). No DOM here – the page (play.js) drives it,
// test/game.test.js runs it headless.
//
// Talking is player-centred: the bots say their word first (from their own hands), the human hears
// them and decides – flee or fight, and who starts.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const sim = '../../../simulation/src/';
    module.exports = factory(require(sim + 'config'), require(sim + 'engine'), require(sim + 'ai'));
  } else root.ErrGame = factory(root.Errantry.config, root.Errantry.engine, root.Errantry.ai);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (config, engine, ai) {
  'use strict';
  const { T, series } = config;
  const HUMAN = 0;

  const STD = () => [...series('enemy', 2, 14, 4), ...series('heal', 2, 10, 2), ...series('weapon', 2, 10, 2)];
  const VARIANTS = {
    tutorial: () => [...series('enemy', 2, 10, 4), ...series('heal', 2, 8, 2), ...series('weapon', 2, 8, 2)],
    standard: STD,
    expansion: () => STD().concat([{ type: 'thief', value: 0, count: 4 }]),
  };
  // website action names ↔ engine option numbers (see engine.applyResolution)
  const OPT_NUM = { weapon: 1, fist: 0, steal: 1, hurt: 0, drink: 0, discard: 1, equip: 0 };
  const WEB_OPT = { [T.ENEMY]: ['fist', 'weapon'], [T.THIEF]: ['hurt', 'steal'], [T.HEAL]: ['drink', 'discard'], [T.WEAPON]: ['equip', 'discard'] };

  function create(opt) {
    const nP = opt.players === 3 ? 3 : 2;
    const variant = VARIANTS[opt.variant] ? opt.variant : 'standard';
    const cfg = { players: nP, hp: 20, thiefDamage: 10, fleeBlockDeck: 5, cards: VARIANTS[variant]() };
    const seed = opt.seed == null ? Math.floor(Math.random() * 2 ** 31) : opt.seed;
    const g = engine.newGame(cfg, 'human', seed, {});

    // every engine card gets a real playing card to show: enemies alternate ♠/♣, jokers red/black
    const disp = new Map();
    let e = 0, j = 0;
    for (const c of g.cards) {
      if (c.t === T.ENEMY) disp.set(c.id, { s: e++ % 2 ? 'C' : 'S', r: c.v });
      else if (c.t === T.HEAL) disp.set(c.id, { s: 'H', r: c.v });
      else if (c.t === T.WEAPON) disp.set(c.id, { s: 'D', r: c.v });
      else if (c.t === T.THIEF) disp.set(c.id, { s: 'J', r: 0, red: j++ % 2 === 0 });
      else disp.set(c.id, { s: 'S', r: c.v }); // magic/smith never occur in these variants
    }

    const G = {
      g, nP, variant, seed, human: HUMAN, P: g.policy,
      phase: 'idle', turn: 0, result: null, log: [],
      disp: (c) => disp.get(c.id),
      isBot: (p) => p !== HUMAN,
    };

    const allDone = () => g.deck.length === 0 && g.players.every((pl) => pl.hand.length === 0);
    const finish = (win) => {
      g.result = G.result = { win, round: g.round, hp: g.players.map((pl) => pl.hp), death: g.deathInfo, progress: g.resolvedCount / g.total };
      G.phase = 'over';
      return G.result;
    };

    // ---------------------------------------------------------------- round start
    G.newRound = () => {
      g.round++;
      engine.draw(g);
      if (allDone()) return { over: finish(true) };
      g.lastHand = g.deck.length === 0;
      g.ctx = ai.makeCtx(g);
      g.signals = { flee: null, start: null, round: g.round };
      G.canFlee = engine.canFlee(g);
      G.phase = G.canFlee ? 'flee' : 'start';
      return { canFlee: G.canFlee, lastHand: g.lastHand };
    };

    // ---------------------------------------------------------------- flee: bots speak, the human decides
    G.fleeWords = () => g.players.map((_, p) => (p === HUMAN ? null : ai.fleeLevel(G.P, ai.fleeDelta(g, p))));
    G.fleeHint = () => { // what the bots' model would say with your hand, and what the table would do
      const mine = ai.fleeLevel(G.P, ai.fleeDelta(g, HUMAN));
      const words = G.fleeWords(); words[HUMAN] = mine;
      return { word: mine, flee: words.reduce((a, l) => a + ai.SIGNAL_NUM[l], 0) > 0 };
    };
    G.decideFlee = (flee, words) => {
      if (!G.canFlee) flee = false;
      if (flee) {
        engine.doFlee(g); // hands go under the deck, next round starts with fresh hands
        G.phase = 'fled';
        return true;
      }
      g.fledLast = false;
      g.st.fights++;
      if (words) g.signals.flee = { flee: false, first: words, final: words, rounds: [words] };
      G.phase = 'start';
      return false;
    };

    // ---------------------------------------------------------------- who starts: bots say how keen they are, the human picks
    G.startWords = () => g.players.map((pl, p) => (p === HUMAN ? null : ai.startLevel(G.P, ai.startImpact(g, pl.hand))));
    G.startHint = () => {
      const lv = G.startWords(); lv[HUMAN] = ai.startLevel(G.P, ai.startImpact(g, g.players[HUMAN].hand));
      let best = -1, s = 0;
      for (let k = 1; k <= nP; k++) { const p = (g.lastStart + k + nP) % nP; if (lv[p] > best) { best = lv[p]; s = p; } }
      return { word: lv[HUMAN], start: s };
    };
    // The human said "you start": the keenest bot starts; a tie is settled with a die.
    G.botStarter = (words) => {
      const bots = [];
      for (let p = 0; p < nP; p++) if (p !== HUMAN) bots.push(p);
      const best = Math.max(...bots.map((p) => words[p]));
      const tied = bots.filter((p) => words[p] === best);
      if (tied.length === 1) return { seat: tied[0], dice: null };
      // both roll a d6 until one is higher
      for (;;) {
        const dice = tied.map(() => 1 + g.aiRng.int(6));
        const top = Math.max(...dice);
        if (dice.filter((d) => d === top).length === 1) return { seat: tied[dice.indexOf(top)], dice: tied.map((p, i) => ({ p, d: dice[i] })) };
      }
    };
    G.decideStart = (seat, words) => {
      g.signals.start = { start: seat, levels: words, rounds: [words] };
      g.signals.round = g.round;
      g.lastStart = seat;
      g.st.startSeat[seat]++;
      engine.beginPlay(g);
      G.turn = seat;
      G.phase = 'play';
    };

    // ---------------------------------------------------------------- playing cards
    const active = (p) => g.players[p].hand.length > 0 && !g.passed[p];
    G.nextActor = () => {
      for (let k = 0; k < nP; k++) { const p = (G.turn + k) % nP; if (active(p)) { G.turn = p; return p; } }
      G.phase = 'resolve';
      return -1;
    };
    G.botMove = (p) => {
      const mv = ai.choosePlay(g, p);
      engine.applyPlay(g, p, mv);
      G.turn = (p + 1) % nP;
      return mv;
    };
    // may this card go to that player? (enemies/thieves only to someone with the fewest so far)
    G.canTarget = (card, t) => {
      if (!(card.t === T.ENEMY || card.t === T.THIEF)) return true;
      return g.badCount[t] === Math.min(...g.badCount);
    };
    G.canKeep = () => g.players[HUMAN].hand.length === 1 && !g.lastHand;
    G.humanMove = (mv) => {
      if (mv.pass) { if (!G.canKeep()) throw new Error('cannot keep'); }
      else if (g.players[HUMAN].hand.indexOf(mv.card) < 0 || !G.canTarget(mv.card, mv.target)) throw new Error('illegal move');
      engine.applyPlay(g, HUMAN, mv);
      G.turn = (HUMAN + 1) % nP;
    };
    G.playHint = () => ai.choosePlay(g, HUMAN);

    // ---------------------------------------------------------------- resolving
    G.pile = (p) => g.piles[p];
    G.botActions = (p) => ai.resolveActions(g, p); // engine actions, not yet applied
    G.applyBot = (p, actions) => engine.applyResolution(g, p, actions);
    // actions as the website resolver gives them: [{ i: index in the pile, opt: 'weapon' | 'drink' | … }]
    G.applyHuman = (webActions) => engine.applyResolution(g, HUMAN, webActions.map((a) => ({ card: g.piles[HUMAN][a.i], opt: OPT_NUM[a.opt] })));
    G.toWeb = (c, opt) => WEB_OPT[c.t][opt];
    G.lose = () => finish(false);
    G.endRound = () => {
      g.piles = null;
      if (g.deadSeats.length) return { over: finish(false) };
      if (allDone()) return { over: finish(true) };
      G.phase = 'idle';
      return {};
    };
    return G;
  }

  return { create, VARIANTS, OPT_NUM, HUMAN };
});
