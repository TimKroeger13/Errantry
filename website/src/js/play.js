// The online table: you + 1 or 2 bots. Drives game.js step by step, shows everything and animates cards.
(function (root) {
  'use strict';
  const T = root.T, D = root.ErrDeck, R = root.ErrRules, P = root.ErrPhysics, Game = root.ErrGame;
  const $ = (s, el) => (el || document).querySelector(s);
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduced = () => root.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NAMES = [T('You', 'Du'), 'Bot 1', 'Bot 2'];
  const BACK = 'url("' + D.src({ back: true }) + '")';
  document.querySelectorAll('.deckstack, .arrive-deck').forEach((e) => { e.style.backgroundImage = BACK; });
  const WORD = [T('No', 'Nein'), T('Open', 'Offen'), T('Want', 'Ja'), T('Must', 'Unbedingt')];
  const FLEE_WORD = [T('Fight', 'Kämpfen'), T('Either', 'Offen'), T('Flee', 'Fliehen'), T('Must flee', 'Unbedingt fliehen')];
  const FLEE_SAY = [T('I want to fight.', 'Ich will kämpfen.'), T('Either way.', 'Mir ist es gleich.'), T('I would flee.', 'Ich wäre fürs Fliehen.'), T('We must flee!', 'Wir müssen fliehen!')];
  const START_SAY = [T('Let someone else start.', 'Fangt lieber ohne mich an.'), T('Either way.', 'Mir ist es gleich.'), T('I would like to start.', 'Ich würde gern anfangen.'), T('I must start!', 'Ich muss anfangen!')];

  // ================================================================== language pill
  const ls = $('.lang-switch');
  ls.addEventListener('click', () => root.ErrI18n.set(root.ErrI18n.lang === 'de' ? 'en' : 'de'));

  // ================================================================== arrival from the rules page
  const arrive = $('.arrive');
  let came = false;
  try { came = sessionStorage.getItem('errantry-arrive') === '1'; sessionStorage.removeItem('errantry-arrive'); } catch (e) { /* ignore */ }
  if (came && !reduced()) { arrive.classList.add('on'); requestAnimationFrame(() => setTimeout(() => arrive.classList.add('out'), 80)); }
  setTimeout(() => arrive.remove(), 1400);

  // ================================================================== setup
  const KEY = 'errantry-play';
  let opts = { players: 2, variant: 'tutorial' };
  try { opts = Object.assign(opts, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ignore */ }
  const VNOTE = {
    tutorial: T('Enemies 2–10, potions and weapons 2–8. The gentle start.', 'Gegner 2–10, Heiltränke und Waffen 2–8. Der sanfte Einstieg.'),
    standard: T('Enemies 2–Ace, potions and weapons 2–10.', 'Gegner 2–Ass, Heiltränke und Waffen 2–10.'),
    expansion: T('Standard plus 4 thieves. For seasoned travellers.', 'Standard plus 4 Diebe. Für erfahrene Reisende.'),
  };
  function showOpts() {
    document.querySelectorAll('[data-players]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.players === opts.players));
    document.querySelectorAll('[data-variant]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.variant === opts.variant));
    $('#vnote').textContent = VNOTE[opts.variant];
  }
  $('#setup').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.players) opts.players = +b.dataset.players;
    if (b.dataset.variant) opts.variant = b.dataset.variant;
    try { localStorage.setItem(KEY, JSON.stringify(opts)); } catch (err) { /* ignore */ }
    showOpts();
  });
  // the little fan on the setup card
  document.querySelectorAll('[data-cards]').forEach((row) => row.dataset.cards.split(/\s+/).forEach((c) => {
    const card = D.parse(c.replace('*', '')); if (c.endsWith('*')) card.red = true;
    const w = h('div', 'hold'); w.appendChild(D.el(card, { focus: false })); row.appendChild(w);
  }));
  showOpts();
  $('#startGame').addEventListener('click', () => newGame());

  // ================================================================== state + rendering
  let G = null, gameId = 0, override = null, abortTurn = null; // override: shown state of a bot while it resolves
  const elBots = $('#bots'), elMe = $('#me'), elHand = $('#hand'), elDeck = $('#deck'), elPrompt = $('#prompt'), elChoices = $('#choices'), elLog = $('#log');

  function cardEl(c, opt) {
    const d = G.disp(c);
    const el = D.el(d, Object.assign({ tag: true }, opt || {}));
    el.dataset.id = c.id;
    el.card = c;
    return el;
  }
  function seatEl(p) {
    const s = h('div', 'pseat' + (p === 0 ? ' me' : ''));
    s.dataset.p = p;
    s.innerHTML = `<div class="pwho"><b>${NAMES[p]}</b><span class="d20 sm"></span><span class="backs"></span><span class="turnmark">◀</span></div>
      <div class="sayb"></div>
      <div class="prow"><div class="gear"></div><div class="ppile"></div></div>`;
    return s;
  }
  function buildSeats() {
    elBots.innerHTML = ''; elMe.innerHTML = '';
    for (let p = 1; p < G.nP; p++) elBots.appendChild(seatEl(p));
    elMe.appendChild(seatEl(0));
    elBots.classList.toggle('two', G.nP === 3);
    $('#table').classList.toggle('three', G.nP === 3);
    $('#table').classList.toggle('duo', G.nP === 2);
  }
  const seat = (p) => document.querySelector('.pseat[data-p="' + p + '"]');

  function render() {
    const g = G.g;
    for (let p = 0; p < G.nP; p++) {
      const s = seat(p), pl = g.players[p], o = override && override.p === p ? override : null;
      const hp = o ? o.hp : pl.hp, d20 = $('.d20', s);
      d20.textContent = hp;
      d20.classList.toggle('danger', hp <= 5);
      d20.classList.toggle('hurt', hp > 5 && hp <= 10);
      // weapon with the beaten enemies on it
      const w = o ? o.weapon : pl.weapon, gear = $('.gear', s);
      gear.innerHTML = '';
      if (w) {
        const stack = h('div', 'wstack');
        stack.appendChild(D.el({ s: 'D', r: w.v }, { focus: false }));
        w.kills.forEach((v, k) => { const e = D.el({ s: k % 2 ? 'C' : 'S', r: v }, { focus: false }); e.classList.add('kill'); e.style.setProperty('--k', k + 1); stack.appendChild(e); });
        stack.style.setProperty('--n', w.kills.length);
        gear.appendChild(stack);
        const reach = w.kills.length ? w.kills[w.kills.length - 1] - 1 : null;
        gear.appendChild(h('span', 'reach', reach === null ? T('fresh', 'frisch') : (reach > 0 ? T('blocks ≤ ', 'blockt ≤ ') + reach : T('worn out', 'verbraucht'))));
      } else gear.appendChild(h('span', 'noweap', T('no weapon', 'keine Waffe')));
      // hand of a bot: backs only
      const backs = $('.backs', s);
      if (p !== 0) { backs.innerHTML = ''; for (let i = 0; i < pl.hand.length; i++) { const b = h('i', 'back'); b.style.backgroundImage = BACK; backs.appendChild(b); } }
      // cards played to this player
      const pile = $('.ppile', s);
      const want = g.piles ? g.piles[p] : [];
      if (pile.dataset.sig !== want.map((c) => c.id).join(',')) {
        pile.innerHTML = '';
        want.forEach((c) => pile.appendChild(cardEl(c, { focus: false })));
        pile.dataset.sig = want.map((c) => c.id).join(',');
      }
      s.classList.toggle('passed', !!(g.passed && g.passed[p]));
    }
    // your hand
    const mine = g.players[0].hand;
    if (elHand.dataset.sig !== mine.map((c) => c.id).join(',')) {
      elHand.innerHTML = '';
      mine.forEach((c) => elHand.appendChild(cardEl(c)));
      elHand.dataset.sig = mine.map((c) => c.id).join(',');
    }
    $('.handbox').classList.toggle('empty', !mine.length);
    // deck
    $('#deckn').textContent = g.deck.length;
    elDeck.classList.toggle('empty', !g.deck.length);
    const st = [T('Round ', 'Runde ') + g.round];
    if (g.lastHand) st.push(T('last hand', 'letzte Hand'));
    else if (G.phase === 'flee' || G.phase === 'start') st.push(G.canFlee ? '' : T('no fleeing', 'kein Fliehen'));
    $('#status').textContent = st.filter(Boolean).join(' · ');
  }

  // a short shake/glow of the die and a floating number (−4 / +5)
  function lifeFx(p, delta) {
    if (!delta) return;
    const s = seat(p), d20 = $('.d20', s);
    d20.classList.remove('hit', 'heal'); void d20.offsetWidth; d20.classList.add(delta < 0 ? 'hit' : 'heal');
    const f = h('div', 'float ' + (delta < 0 ? 'dmg' : 'hp'), (delta > 0 ? '+' : '−') + Math.abs(delta));
    const sr = s.getBoundingClientRect(), dr = d20.getBoundingClientRect();
    f.style.left = dr.left - sr.left + dr.width / 2 + 'px';
    f.style.top = dr.top - sr.top - 6 + 'px';
    s.appendChild(f);
    setTimeout(() => f.remove(), 1400);
  }

  function setTurn(p) { document.querySelectorAll('.pseat').forEach((s) => s.classList.toggle('turn', +s.dataset.p === p)); }
  function log(html) { const li = h('li', '', html); elLog.appendChild(li); }
  // a note at a seat goes below the name and life die, never over them
  function sayAt(p, html, kind, sticky) { const s = seat(p), head = $('.pwho', s); root.ErrSay(s, html, { kind, sticky, at: { x: s.clientWidth / 2, y: head.offsetTop + head.offsetHeight + 6 } }); }
  // what a bot is doing right now, in its speech bubble under the name
  function note(p, html, kind) {
    const b = $('.sayb', seat(p));
    b.innerHTML = html ? `<span class="bub note ${kind || ''}">${html}</span>` : '';
  }
  function bubble(p, text, level, words) {
    words = words || WORD;
    const b = $('.sayb', seat(p));
    b.innerHTML = text ? `<span class="bub">${text}${level != null ? ` <b class="w${level === 3 ? ' hot' : ''}">${words[level]}</b>` : ''}</span>` : '';
  }
  const clearBubbles = () => { for (let p = 0; p < G.nP; p++) bubble(p, ''); };

  // ================================================================== flights (FLIP with the physics of the rules page)
  function flyTo(el, from, opt) {
    opt = opt || {};
    if (!el || reduced()) return Promise.resolve();
    const to = el.getBoundingClientRect();
    if (!from || !to.width) return Promise.resolve();
    const ghost = el.cloneNode(true);
    ghost.classList.add('ghost-fly');
    if (opt.back) { ghost.innerHTML = '<div class="face"><img alt="" src="' + D.src({ back: true }) + '"></div>'; }
    Object.assign(ghost.style, { position: 'fixed', left: '0px', top: '0px', width: to.width + 'px', margin: 0, zIndex: 3000, pointerEvents: 'none' });
    document.body.appendChild(ghost);
    el.style.visibility = 'hidden';
    const b = P.bodyAt(from.left + (from.width - to.width) / 2, from.top + (from.height - to.height) / 2);
    b.scale = 1; b.tilt = 0;
    const goal = { x: to.left, y: to.top };
    return new Promise((res) => {
      let last = performance.now(), delay = opt.delay || 0;
      const step = (now) => {
        let dt = Math.min(0.1, (now - last) / 1000); last = now;
        if (delay > 0) { delay -= dt; requestAnimationFrame(step); paint(); return; }
        let arrived = false;
        while (dt > 0 && !arrived) { const s = Math.min(P.STEP_S, dt); arrived = P.weightStep(b, goal, s, opt.speed || 1700); dt -= s; }
        paint();
        if (arrived) { ghost.remove(); el.style.visibility = ''; res(); } else requestAnimationFrame(step);
      };
      const paint = () => { ghost.style.transform = `translate3d(${b.x}px,${b.y}px,0) rotate(${b.tilt}deg) scale(${b.scale})`; };
      paint();
      requestAnimationFrame(step);
    });
  }
  const rectOf = (el) => (el ? el.getBoundingClientRect() : null);

  // ================================================================== asking the player
  let pending = null;
  function ask(prompt, buttons, hint) {
    const old = $('.tipline'); if (old) old.remove();
    elPrompt.innerHTML = prompt;
    elChoices.innerHTML = '';
    return new Promise((res) => {
      pending = res;
      for (const bt of buttons) {
        const b = h('button', 'btn' + (bt.cls ? ' ' + bt.cls : ''), bt.label);
        b.addEventListener('click', () => { if (pending !== res) return; pending = null; res(bt.value); });
        elChoices.appendChild(b);
      }
      if (hint) {
        const b = h('button', 'btn small ghost hintb', '💡 ' + T('Hint', 'Tipp'));
        b.addEventListener('click', hint);
        elChoices.appendChild(b);
      }
    });
  }
  // the hint: one short recommendation right under the buttons
  function tip(html) {
    let t = $('.tipline', elChoices.parentNode);
    if (!t) { t = h('p', 'tipline'); elChoices.after(t); }
    t.innerHTML = '💡 ' + html;
    t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop');
  }
  function promptOnly(html) { const old = $('.tipline'); if (old) old.remove(); elPrompt.innerHTML = html; elChoices.innerHTML = ''; }

  // ================================================================== back to the table setup (bots, variant)
  const toSetupBtn = $('#toSetup');
  let confirmTimer = null;
  function resetToSetupBtn() {
    clearTimeout(confirmTimer);
    toSetupBtn.classList.remove('confirm');
    toSetupBtn.innerHTML = '⚙ <span class="lbl">' + T('New table', 'Neuer Tisch') + '</span>';
  }
  toSetupBtn.addEventListener('click', () => {
    const running = G && !G.result;
    if (running && !toSetupBtn.classList.contains('confirm')) {
      toSetupBtn.classList.add('confirm');
      toSetupBtn.innerHTML = T('End this game?', 'Partie beenden?');
      confirmTimer = setTimeout(resetToSetupBtn, 3500);
      return;
    }
    toSetup();
  });
  function toSetup() {
    gameId++; // the running game loop stops at its next step
    if (abortTurn) abortTurn();
    pending = null;
    resetToSetupBtn();
    toSetupBtn.hidden = true;
    ['#over', '#reveal', '#resolveHost', '#table'].forEach((sel) => { $(sel).hidden = true; });
    $('#resolveHost').innerHTML = ''; $('#reveal').innerHTML = '';
    $('#me').hidden = false;
    const hb = $('.handbox'); if (hb) hb.style.visibility = '';
    document.querySelectorAll('.ghost-fly, .toast').forEach((e) => e.remove());
    $('#setup').hidden = false;
    window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
  }

  // ================================================================== game flow
  async function newGame() {
    const id = ++gameId;
    $('#over').hidden = true;
    $('#setup').hidden = true;
    $('#table').hidden = false;
    resetToSetupBtn(); $('#toSetup').hidden = false;
    G = Game.create({ players: opts.players, variant: opts.variant });
    elLog.innerHTML = ''; elHand.dataset.sig = '';
    buildSeats();
    render();
    log(T(`New game: ${opts.variant}, ${G.nP} players.`, `Neues Spiel: ${opts.variant}, ${G.nP} Personen.`));
    window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    try { await loop(id); } catch (e) { console.error(e); if (root.__errs) root.__errs.push(String(e && e.stack || e)); promptOnly(T('Something went wrong. Please start a new game.', 'Da ist etwas schiefgelaufen. Bitte starte ein neues Spiel.')); }
  }
  const alive = (id) => id === gameId;

  async function loop(id) {
    const g = G.g;
    for (;;) {
      const before = new Set(g.players[0].hand.map((c) => c.id));
      const st = G.newRound();
      clearBubbles(); setTurn(-1);
      render();
      if (st.over) return gameOver();
      log('<b>' + T('Round ', 'Runde ') + g.round + '</b> · ' + T('deck ', 'Deck ') + g.deck.length);
      // new cards fly from the deck into your hand
      const deckR = rectOf(elDeck);
      await Promise.all([...elHand.children].filter((e) => !before.has(+e.dataset.id)).map((e, i) => flyTo(e, deckR, { delay: i * 0.08 })));
      if (!alive(id)) return;

      // ---------------------------------------------------- flee?
      if (G.canFlee) {
        const words = G.fleeWords();
        for (let p = 1; p < G.nP; p++) { bubble(p, FLEE_SAY[words[p]], words[p], FLEE_WORD); await sleep(350); }
        const flee = await ask(T('<b>Flee or fight?</b>', '<b>Fliehen oder kämpfen?</b>'),
          [{ label: '⚔ ' + T('Fight', 'Kämpfen'), value: false, cls: 'fight' }, { label: T('Flee', 'Fliehen'), value: true, cls: 'flee' }],
          () => tip(G.fleeHint().flee ? T('Flee.', 'Flieht.') : T('Fight.', 'Kämpft.')));
        if (!alive(id)) return;
        if (flee) {
          clearBubbles();
          await fleeReveal(id);
          if (!alive(id)) return;
          G.decideFlee(true, words);
          render();
          await sleep(400);
          continue;
        }
        G.decideFlee(false, words);
        log(T('You fight.', 'Ihr kämpft.'));
      } else {
        G.decideFlee(false, null);
        promptOnly(T('No fleeing this round.', 'Diese Runde kann nicht geflohen werden.'));
        await sleep(700);
      }
      clearBubbles();

      // ---------------------------------------------------- who starts?
      const sw = G.startWords();
      for (let p = 1; p < G.nP; p++) { bubble(p, START_SAY[sw[p]], sw[p]); await sleep(300); }
      const meFirst = await ask(T('<b>Who starts?</b>', '<b>Wer beginnt?</b>'),
        [{ label: T('I start', 'Ich fange an'), value: true }, { label: G.nP === 2 ? T('Bot 1 starts', 'Bot 1 fängt an') : T('Let the bots decide', 'Die Bots machen es aus'), value: false, cls: 'ghost' }],
        () => tip(G.startHint().start === 0 ? T('Start yourself.', 'Fang an.') : T('Let the bots start.', 'Lass die Bots anfangen.')));
      if (!alive(id)) return;
      let starter = 0;
      if (!meFirst) {
        const r = G.botStarter(sw);
        starter = r.seat;
        if (r.dice) await rollDice(r.dice);
      }
      clearBubbles();
      G.decideStart(starter, sw);
      log(NAMES[starter] + T(' starts.', starter === 0 ? ' fängst an.' : ' fängt an.'));
      bubble(starter, starter === 0 ? T('You start.', 'Du fängst an.') : T('I start.', 'Ich fange an.'));
      await sleep(600);
      bubble(starter, '');
      render();

      // ---------------------------------------------------- playing cards
      for (let p = G.nextActor(); p >= 0; p = G.nextActor()) {
        if (!alive(id)) return;
        setTurn(p);
        if (G.isBot(p)) {
          promptOnly(NAMES[p] + T(' is thinking…', ' überlegt …'));
          await sleep(420);
          const from = rectOf($('.backs', seat(p)));
          const mv = G.botMove(p);
          render();
          if (mv.pass) { bubble(p, T('I keep my last card.', 'Ich behalte meine letzte Karte.')); log(NAMES[p] + T(' keeps the last card.', ' behält die letzte Karte.')); await sleep(800); bubble(p, ''); }
          else {
            log(NAMES[p] + ': ' + D.short(G.disp(mv.card)) + ' → ' + NAMES[mv.target]);
            await flyTo($('.ppile [data-id="' + mv.card.id + '"]', seat(mv.target)), from);
          }
        } else {
          await humanTurn(id);
        }
        render();
      }
      setTurn(-1);
      if (!alive(id)) return;

      // ---------------------------------------------------- resolving
      const okMe = await humanResolve(id);
      if (!alive(id)) return;
      if (!okMe) { G.lose(); render(); return gameOver(T('You fell.', 'Du bist gefallen.')); }
      for (let p = 1; p < G.nP; p++) {
        const ok = await botResolve(p);
        if (!alive(id)) return;
        if (!ok) { render(); G.endRound(); return gameOver(NAMES[p] + T(' fell.', ' ist gefallen.')); }
      }
      const end = G.endRound();
      render();
      if (end.over) return gameOver();
      await sleep(400);
    }
  }

  // Fleeing: every hand is shown face up in the middle; you look at them, then shuffle them under the deck.
  async function fleeReveal(id) {
    const g = G.g, rv = $('#reveal');
    rv.innerHTML = '';
    rv.hidden = false;
    const flights = [];
    const handRects = [...elHand.children].map(rectOf);
    for (let p = 0; p < G.nP; p++) {
      const grp = h('div', 'rgroup', '<b>' + NAMES[p] + '</b><div class="rcards"></div>');
      const row = $('.rcards', grp);
      g.players[p].hand.forEach((c) => row.appendChild(cardEl(c, { focus: false })));
      rv.appendChild(grp);
    }
    // the cards come from the hands: yours from below, the bots' from their backs
    const backs = {};
    for (let p = 1; p < G.nP; p++) { backs[p] = rectOf($('.backs', seat(p))); $('.backs', seat(p)).classList.add('away'); }
    $('.handbox').style.visibility = 'hidden';
    [...rv.querySelectorAll('.rgroup')].forEach((grp, p) => {
      [...grp.querySelectorAll('.card')].forEach((el, i) => flights.push(flyTo(el, p === 0 ? handRects[i] : backs[p], { delay: (p * 3 + i) * 0.05 })));
    });
    rv.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    await Promise.all(flights);
    log(T('You flee. Under the deck: ', 'Ihr flieht. Unter das Deck: ') + g.players.map((pl) => pl.hand.map((c) => D.short(G.disp(c))).join(' ')).join(' · '));
    await ask(T('<b>You flee.</b> These cards go under the deck.', '<b>Ihr flieht.</b> Diese Karten kommen unter das Deck.'),
      [{ label: T('Shuffle under the deck ↓', 'Unter das Deck mischen ↓'), value: true }]);
    if (!alive(id)) return;
    promptOnly(T('Shuffling…', 'Wird gemischt …'));
    await sweepToDeck([...rv.querySelectorAll('.card')]);
    rv.hidden = true;
    rv.innerHTML = '';
    $('.handbox').style.visibility = '';
    for (let p = 1; p < G.nP; p++) $('.backs', seat(p)).classList.remove('away');
  }

  // cards fly onto the deck, which shuffles
  async function sweepToDeck(els) {
    const deckR = rectOf(elDeck);
    if (reduced()) return;
    const ghosts = els.map((el, i) => {
      const r = el.getBoundingClientRect();
      const gEl = el.cloneNode(true);
      Object.assign(gEl.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', margin: 0, zIndex: 3000, pointerEvents: 'none',
        transition: `transform .6s cubic-bezier(.4,.1,.3,1) ${i * 0.04}s, opacity .25s ${0.5 + i * 0.04}s` });
      document.body.appendChild(gEl);
      el.style.visibility = 'hidden';
      return { gEl, r };
    });
    requestAnimationFrame(() => ghosts.forEach(({ gEl, r }) => {
      const s = deckR.width / r.width;
      gEl.style.transformOrigin = '0 0';
      gEl.style.transform = `translate(${deckR.left - r.left}px, ${deckR.top - r.top}px) scale(${s}) rotate(${Math.random() * 16 - 8}deg)`;
      gEl.style.opacity = '0';
    }));
    await sleep(500);
    elDeck.classList.add('shuffle');
    await sleep(600 + els.length * 40);
    ghosts.forEach(({ gEl }) => gEl.remove());
    elDeck.classList.remove('shuffle');
  }

  async function rollDice(dice) {
    const box = $('#dice');
    box.innerHTML = dice.map((d) => `<div class="die-wrap"><span class="die rolling">⚀</span><small>${NAMES[d.p]}</small></div>`).join('');
    const faces = '⚀⚁⚂⚃⚄⚅';
    const els = [...box.querySelectorAll('.die')];
    for (let k = 0; k < 10; k++) { els.forEach((e) => { e.textContent = faces[Math.floor(Math.random() * 6)]; }); await sleep(70 + k * 12); }
    els.forEach((e, i) => { e.textContent = faces[dice[i].d - 1]; e.classList.remove('rolling'); });
    await sleep(900);
    box.innerHTML = '';
  }

  // ---------------------------------------------------- your turn: tap or drag a card onto a player
  function humanTurn(id) {
    return new Promise((res) => {
      let sel = null;
      const g = G.g;
      const hint = () => {
        const mv = G.playHint();
        if (mv.pass) return tip(T('Keep your last card.', 'Behalte deine letzte Karte.'));
        const el = $('[data-id="' + mv.card.id + '"]', elHand);
        if (el) { el.classList.remove('hinted'); void el.offsetWidth; el.classList.add('hinted'); }
        tip(T('Play ', 'Spiel ') + '<b>' + D.short(G.disp(mv.card)) + '</b>' + T(' to ', ' zu ') + '<b>' + (mv.target === 0 ? T('yourself', 'dir') : NAMES[mv.target]) + '</b>.');
      };
      const buttons = G.canKeep() ? [{ label: T('Keep my last card', 'Letzte Karte behalten'), value: 'keep', cls: 'ghost' }] : [];
      ask(T('<b>Your turn.</b> Drag or tap a card onto a player.', '<b>Du bist dran.</b> Zieh oder tipp eine Karte auf eine Person.') + (g.lastHand ? T(' Last hand: play everything.', ' Letzte Hand: Alles ausspielen.') : ''), buttons, hint)
        .then((v) => { if (v === 'keep') finish({ pass: true }); });

      const marks = (c) => document.querySelectorAll('.pseat').forEach((s) => {
        s.classList.toggle('can', !!c && G.canTarget(c, +s.dataset.p));
        s.classList.toggle('no', !!c && !G.canTarget(c, +s.dataset.p));
      });
      const select = (el) => {
        elHand.querySelectorAll('.selected').forEach((e) => e.classList.remove('selected'));
        sel = el; if (el) el.classList.add('selected');
        marks(el ? el.card : null);
      };
      const tryPlay = (el, t, fromR) => {
        const c = el.card;
        if (!G.canTarget(c, t)) {
          const min = Math.min(...g.badCount);
          const who = [...Array(G.nP).keys()].filter((q) => g.badCount[q] === min).map((q) => NAMES[q]).join(T(' or ', ' oder '));
          sayAt(t, T('An enemy must go to someone with the <b>fewest</b> this round: <b>', 'Ein Gegner muss zu jemandem mit den <b>wenigsten</b> in dieser Runde: <b>') + who + '</b>.', 'bad');
          return false;
        }
        finish({ card: c, target: t }, fromR || rectOf(el));
        return true;
      };
      async function finish(mv, fromR) {
        cleanup();
        if (pending) { pending = null; }
        G.humanMove(mv);
        log(NAMES[0] + ': ' + (mv.pass ? T('keeps the last card', 'behält die letzte Karte') : D.short(G.disp(mv.card)) + ' → ' + NAMES[mv.target]));
        render();
        if (!mv.pass) await flyTo($('.ppile [data-id="' + mv.card.id + '"]', seat(mv.target)), fromR);
        res();
      }
      // ---- tap
      const onClick = (e) => {
        const c = e.target.closest('.hand .card');
        if (c) { select(sel === c ? null : c); return; }
        const s = e.target.closest('.pseat');
        if (s && sel) tryPlay(sel, +s.dataset.p);
      };
      // ---- drag with a springy ghost
      let drag = null;
      const onDown = (e) => {
        const c = e.target.closest('.hand .card');
        if (!c || e.button > 0) return;
        drag = { el: c, x0: e.clientX, y0: e.clientY, r: c.getBoundingClientRect(), on: false, id: e.pointerId };
      };
      const onMove = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.on) {
          if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
          drag.on = true;
          select(drag.el);
          const gh = drag.el.cloneNode(true);
          gh.classList.add('ghost-fly', 'dragging');
          Object.assign(gh.style, { position: 'fixed', left: '0px', top: '0px', width: drag.r.width + 'px', zIndex: 3000, pointerEvents: 'none' });
          document.body.appendChild(gh);
          drag.gh = gh; drag.body = P.bodyAt(drag.r.left, drag.r.top);
          drag.off = { x: drag.x0 - drag.r.left, y: drag.y0 - drag.r.top };
          drag.el.style.visibility = 'hidden';
          drag.last = performance.now();
          const tick = (now) => {
            if (!drag || !drag.gh) return;
            const dt = Math.min(0.05, (now - drag.last) / 1000); drag.last = now;
            P.springStep(drag.body, { x: drag.tx, y: drag.ty, scale: 1.08 }, dt);
            drag.gh.style.transform = P.transformOf(drag.body, 0);
            requestAnimationFrame(tick);
          };
          drag.tx = drag.r.left; drag.ty = drag.r.top;
          requestAnimationFrame(tick);
          try { drag.el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        }
        e.preventDefault();
        drag.tx = e.clientX - drag.off.x; drag.ty = e.clientY - drag.off.y;
        const over = document.elementFromPoint(e.clientX, e.clientY);
        document.querySelectorAll('.pseat').forEach((s) => s.classList.toggle('over', !!over && s.contains(over)));
      };
      const onUp = (e) => {
        if (!drag) return;
        const d = drag; drag = null;
        if (!d.on) return; // a tap – handled by click
        document.querySelectorAll('.pseat.over').forEach((s) => s.classList.remove('over'));
        const gr = d.gh.getBoundingClientRect();
        d.gh.remove();
        d.el.style.visibility = '';
        const over = document.elementFromPoint(e.clientX, e.clientY);
        const s = over && over.closest('.pseat');
        if (!(s && tryPlay(d.el, +s.dataset.p, gr))) flyTo(d.el, gr, { speed: 2200 });
        const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);
      };
      const tbl = $('#table');
      tbl.addEventListener('click', onClick);
      elHand.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      abortTurn = cleanup;
      function cleanup() {
        abortTurn = null;
        tbl.removeEventListener('click', onClick);
        elHand.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        select(null);
        elChoices.innerHTML = '';
      }
    });
  }

  // ---------------------------------------------------- resolving your cards: your place at the table turns into the resolving table
  function humanResolve(id) {
    const g = G.g, pile = g.piles[0], pl = g.players[0];
    if (!pile.length) { promptOnly(T('No cards in front of you this round.', 'Diese Runde liegt nichts vor dir.')); return sleep(600).then(() => { G.applyHuman([]); return true; }); }
    promptOnly(T('<b>Resolve your cards</b> in the order you like. You can step back until you confirm.', '<b>Handle deine Karten ab</b>, in beliebiger Reihenfolge. Bis du bestätigst, kannst du zurückgehen.'));
    const host = $('#resolveHost'), mine = $('#me');
    const hpBefore = pl.hp;
    host.innerHTML = '';
    mine.hidden = true;
    host.hidden = false;
    host.classList.remove('leave');
    return new Promise((res) => {
      let once = false;
      new root.ErrResolver(host, {
        badge: NAMES[0], title: T('Resolve your cards', 'Deine Karten abhandeln'),
        player: { hp: pl.hp, maxHp: pl.maxHp, weapon: pl.weapon ? { v: pl.weapon.v, kills: pl.weapon.kills.slice() } : null },
        cards: pile.map((c) => G.disp(c)),
        solution: false,
        intro: T('Drag each card onto <b>You</b>, your <b>Weapon</b> or <b>Discard</b>. Or tap it.', 'Zieh jede Karte auf <b>Du</b>, deine <b>Waffe</b> oder die <b>Ablage</b>. Oder tipp sie an.'),
        onComplete: async (actions, dead) => {
          if (once) return;
          once = true;
          if (!alive(id)) return res(false);
          if (dead) { host.hidden = true; mine.hidden = false; return res(false); }
          const ok = G.applyHuman(actions);
          log(T('You resolve your cards: ', 'Du handelst ab: ') + pl.hp + T(' life.', ' Leben.'));
          host.classList.add('leave');
          await sleep(reduced() ? 0 : 260);
          host.hidden = true; host.innerHTML = '';
          mine.hidden = false;
          render();
          lifeFx(0, pl.hp - hpBefore);
          res(ok);
        },
      });
      host.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    });
  }

  // ---------------------------------------------------- a bot resolves, step by step
  async function botResolve(p) {
    const g = G.g, pile = g.piles[p], pl = g.players[p];
    if (!pile.length) return G.applyBot(p, []);
    promptOnly(NAMES[p] + T(' resolves the cards.', ' handelt die Karten ab.'));
    const acts = G.botActions(p);
    let st = { hp: pl.hp, maxHp: pl.maxHp, weapon: pl.weapon ? { v: pl.weapon.v, kills: pl.weapon.kills.slice() } : null }, healUsed = false;
    seat(p).scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    for (const a of acts) {
      const web = G.toWeb(a.card, a.opt);
      const r = R.step(st, healUsed, { card: G.disp(a.card), opt: web });
      if (r.ok) { st = r.player; healUsed = r.healUsed; }
      override = { p, hp: st.hp, weapon: st.weapon };
      const el = $('.ppile [data-id="' + a.card.id + '"]', seat(p));
      if (el) el.classList.add('resolving');
      render();
      note(p, r.msg, r.dmg ? 'bad' : r.heal ? 'good' : '');
      if (r.dmg || r.heal) lifeFx(p, r.heal - r.dmg);
      await sleep(reduced() ? 450 : 850);
      if (el) el.classList.add('done');
    }
    override = null;
    note(p, '');
    const ok = G.applyBot(p, acts);
    log(NAMES[p] + T(' resolves: ', ' handelt ab: ') + pl.hp + T(' life.', ' Leben.'));
    render();
    return ok;
  }

  // ---------------------------------------------------- end of the game
  function gameOver(why) {
    const g = G.g, res = G.result || { win: false };
    setTurn(-1); clearBubbles();
    promptOnly('');
    const o = $('#over');
    const hp = g.players.map((pl, p) => `<span><b>${NAMES[p]}</b> <span class="d20 sm">${Math.max(0, pl.hp)}</span></span>`).join('');
    const pct = Math.round(100 * g.resolvedCount / g.total);
    o.innerHTML = `<div class="overcard ${res.win ? 'win' : 'lose'}">
      <p class="big">${res.win ? T('The deck is crossed!', 'Das Deck ist durchquert!') : T('The journey ends here.', 'Hier endet die Fahrt.')}</p>
      <p>${res.win ? T(`You won together after ${g.round} rounds.`, `Ihr habt gemeinsam gewonnen, nach ${g.round} Runden.`) : (why || '') + ' ' + T(`You came ${pct}% of the way.`, `Ihr seid ${pct} % des Weges gekommen.`)}</p>
      <p class="hps">${hp}</p>
      <div class="rbtns"><button class="btn" data-a="again">${T('Play again', 'Nochmal spielen')}</button><button class="btn ghost" data-a="setup">${T('Change table', 'Tisch ändern')}</button><a class="btn ghost" href="../index.html">${T('Rules', 'Regeln')}</a></div>
    </div>`;
    o.hidden = false;
    o.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'again') newGame();
      if (b.dataset.a === 'setup') toSetup();
    };
    log('<b>' + (res.win ? T('Victory.', 'Sieg.') : T('Defeat.', 'Niederlage.')) + '</b>');
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
