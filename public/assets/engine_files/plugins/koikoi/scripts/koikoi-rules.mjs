/// <reference path="./dtypes.d.ts" />

// Koi-Koi rules: pure, with no page and no engine, so a script can play thousands of hands headless.
// The rules are fixed (the deal, the turn, matching by suit, stop or play on, doubling, the dealer's
// point); a game supplies the deck, its scoring sets and its opponents as data.

/** @type {KoikoiRank[]} */
export const RANKS = ['bright', 'animal', 'ribbon', 'chaff'];
/** @type {Record<KoikoiRank, number>} */
export const RANK_POINTS = { bright: 20, animal: 10, ribbon: 5, chaff: 1 };

/** @type {KoikoiRules} */
export const DEFAULT_RULES = {
  handsPerMatch: 12,
  continueRule: 'every_new_set',
  doubleAt: 7,
  doubleAfterContinue: true,
  dealerPoint: 1,
  dealtWins: true,
  dealtPoints: 6,
};

const num = (/** @type {unknown} */ v, fallback = 0) => (v === '' || v == null || isNaN(Number(v)) ? fallback : Number(v));
const hasTag = (/** @type {KoikoiCard} */ c, /** @type {string} */ tag) => !!tag && (c.tags || []).includes(tag);
const ofRank = (/** @type {KoikoiCard} */ c, /** @type {string} */ rank) => c.rank === rank || c.also_rank === rank;

/**
 * The cards a count set counts in a pile: its rank (or tag), minus any card with its exclude_tag.
 * @param {KoikoiSet} set
 * @param {KoikoiCard[]} owned
 */
function counted(set, owned) {
  let pool = owned.filter((c) => (set.tag ? hasTag(c, set.tag) : ofRank(c, set.rank)));
  if (set.exclude_tag) pool = pool.filter((c) => !hasTag(c, set.exclude_tag));
  return pool;
}

/**
 * How far a pile is toward a set, for the progress tray.
 * @param {KoikoiSet} set
 * @param {KoikoiCard[]} owned
 * @param {Set<string>} ids
 * @returns {{ have: number, need: number }}
 */
export function setProgress(set, owned, ids) {
  if (set.kind === 'all') {
    const need = set.cards || [];
    return { have: need.filter((id) => ids.has(id)).length, need: need.length };
  }
  const min = Math.max(1, num(set.min, 1));
  const pool = counted(set, owned);
  const required = set.require_tag && !owned.some((c) => hasTag(c, set.require_tag) && (set.tag ? hasTag(c, set.tag) : ofRank(c, set.rank)));
  return { have: required ? Math.min(pool.length, min - 1) : pool.length, need: min };
}

/**
 * Points one set scores for a pile, 0 when it is not made.
 * @param {KoikoiSet} set
 * @param {KoikoiCard[]} owned
 * @param {Set<string>} ids
 */
function setPoints(set, owned, ids) {
  if (set.kind === 'all') {
    const need = set.cards || [];
    return need.length && need.every((id) => ids.has(id)) ? num(set.points) : 0;
  }
  const pool = counted(set, owned);
  if (set.require_tag && !pool.some((c) => hasTag(c, set.require_tag))) return 0;
  const min = Math.max(1, num(set.min, 1));
  if (pool.length < min) return 0;
  return num(set.points) + (pool.length - min) * num(set.per_extra);
}

/**
 * A scorer for one deck: the sets a pile makes, after a made set drops the ones it replaces.
 * @param {KoikoiCard[]} cards
 * @param {KoikoiSet[]} sets
 * @returns {(pile: string[]) => KoikoiScore}
 */
export function createScorer(cards, sets) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  return (pile) => {
    const ids = new Set(pile);
    const owned = pile.map((id) => byId.get(id)).filter(Boolean);
    const made = [];
    for (const set of sets) {
      const points = setPoints(set, owned, ids);
      if (points > 0) made.push({ set, points });
    }
    const replaced = new Set(made.flatMap((m) => m.set.replaces || []));
    const list = made.filter((m) => !replaced.has(m.set.id)).map((m) => ({ id: m.set.id, name: m.set.name || m.set.id, points: m.points }));
    return { sets: list, total: list.reduce((s, x) => s + x.points, 0) };
  };
}

/**
 * Whether a deck can be played: every suit holds exactly four cards (the rules take a suit's last
 * card with the three on the table). Returns the problems, [] when it is fine.
 * @param {KoikoiDeck} deck
 * @param {KoikoiCard[]} cards
 * @param {KoikoiSet[]} sets
 */
export function checkDeck(deck, cards, sets) {
  const problems = [];
  const suits = (deck?.suits || []).map((s) => s.id);
  if (suits.length < 2) problems.push(`deck "${deck?.id}" has ${suits.length} suits`);
  const bySuit = new Map(suits.map((s) => [s, 0]));
  for (const c of cards) {
    if (!bySuit.has(c.suit)) problems.push(`card "${c.id}" has suit "${c.suit}", which deck "${deck?.id}" does not list`);
    else bySuit.set(c.suit, bySuit.get(c.suit) + 1);
    if (!RANK_POINTS[c.rank]) problems.push(`card "${c.id}" has rank "${c.rank}"`);
  }
  for (const [suit, n] of bySuit) if (n !== 4) problems.push(`suit "${suit}" has ${n} cards, not 4`);
  if (cards.length < 40) problems.push(`deck "${deck?.id}" has ${cards.length} cards: it needs at least 40 (8 to each hand, 8 on the table, 16 to flip)`);
  const ids = new Set(cards.map((c) => c.id));
  const setIds = new Set(sets.map((s) => s.id));
  for (const s of sets) {
    for (const id of s.cards || []) if (!ids.has(id)) problems.push(`set "${s.id}" needs card "${id}", which the deck does not have`);
    for (const id of s.replaces || []) if (!setIds.has(id)) problems.push(`set "${s.id}" replaces "${id}", which is not a set of this deck`);
  }
  return problems;
}

/** @param {string[]} a @param {() => number} rng */
function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** @param {KoikoiSide} w @returns {KoikoiSide} */
export const other = (w) => (w === 'p' ? 'a' : 'p');

/**
 * One match of Koi-Koi between the player ('p') and an opponent ('a'). The controller only moves when
 * told: play a hand card, flip the deck's card, pick a target, stop or play on, deal the next hand.
 * Each call returns false when the move is not allowed now.
 * @param {KoikoiMatchOptions} opts
 * @returns {KoikoiMatch}
 */
export function createMatch(opts) {
  const rules = { ...DEFAULT_RULES, ...(opts.rules || {}) };
  const rng = opts.rng || Math.random;
  const cards = opts.cards;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const score = createScorer(cards, opts.sets);
  const emit = (/** @type {KoikoiEvent} */ e) => opts.onEvent?.(e);
  const suit = (/** @type {string} */ id) => byId.get(id)?.suit;

  /** @type {KoikoiMatchState} */
  const s = {
    handNo: 0,
    hands: Math.max(1, Math.round(num(rules.handsPerMatch, 12))),
    dealer: opts.firstDealer || 'p',
    turn: 'p',
    phase: 'idle',
    hand: { p: [], a: [] },
    table: [],
    deck: [],
    pile: { p: [], a: [] },
    continued: { p: 0, a: 0 },
    best: { p: 0, a: 0 },
    totals: { p: 0, a: 0 },
    flipped: null,
    last: null,
    result: null,
  };

  const matches = (/** @param {string} id */ id) => s.table.filter((t) => suit(t) === suit(id));

  /** @param {string[]} ids @returns {string | null} the dealt win in these cards */
  function dealtWin(ids) {
    const n = new Map();
    for (const id of ids) n.set(suit(id), (n.get(suit(id)) || 0) + 1);
    const v = [...n.values()];
    if (v.some((x) => x === 4)) return 'four_of_a_suit';
    if (ids.length === 8 && v.length === 4 && v.every((x) => x === 2)) return 'four_pairs';
    return null;
  }

  function deal() {
    if (s.phase !== 'idle' && s.phase !== 'hand-over') return false;
    s.handNo++;
    let deck;
    do {
      deck = shuffle(cards.map((c) => c.id), rng);
      s.hand = { p: deck.splice(0, 8), a: deck.splice(0, 8) };
      s.table = deck.splice(0, 8);
    } while (dealtWin(s.table));
    Object.assign(s, { deck, pile: { p: [], a: [] }, continued: { p: 0, a: 0 }, best: { p: 0, a: 0 }, flipped: null, turn: s.dealer, phase: 'play' });
    emit({ type: 'deal', handNo: s.handNo, dealer: s.dealer });
    if (rules.dealtWins) {
      for (const w of [s.dealer, other(s.dealer)]) {
        const win = dealtWin(s.hand[w]);
        if (win) {
          endHand(w, num(rules.dealtPoints, 6), 'dealt', [], win);
          return true;
        }
      }
    }
    return true;
  }

  /**
   * Take with a card: none matching lays it on the table, three take all of them, two need a target.
   * @param {KoikoiSide} w @param {string} id @param {string | null} target
   * @returns {string[] | null} the table cards taken, null when a target is needed and missing
   */
  function take(w, id, target) {
    const m = matches(id);
    if (!m.length) {
      s.table.push(id);
      return [];
    }
    let got;
    if (m.length === 2) {
      if (!target || !m.includes(target)) return null;
      got = [target];
    } else got = m;
    s.table = s.table.filter((t) => !got.includes(t));
    s.pile[w].push(id, ...got);
    return got;
  }

  /** @param {string} id @param {string} [target] */
  function play(id, target) {
    if (s.phase !== 'play' || !s.hand[s.turn].includes(id)) return false;
    const w = s.turn;
    const m = matches(id);
    if (m.length === 2 && (!target || !m.includes(target))) return false;
    s.hand[w] = s.hand[w].filter((x) => x !== id);
    const got = take(w, id, target || null);
    emit({ type: 'play', who: w, card: id, took: got });
    s.phase = 'flip';
    return true;
  }

  function flip() {
    if (s.phase !== 'flip') return false;
    const d = s.deck.pop();
    s.flipped = d;
    if (matches(d).length === 2) {
      s.phase = 'pick';
      emit({ type: 'flip', who: s.turn, card: d, took: null });
      return true;
    }
    resolveFlip(take(s.turn, d, null));
    return true;
  }

  /** @param {string} target */
  function pick(target) {
    if (s.phase !== 'pick') return false;
    const got = take(s.turn, s.flipped, target);
    if (!got) return false;
    resolveFlip(got);
    return true;
  }

  /** @param {string[]} got */
  function resolveFlip(got) {
    const d = s.flipped;
    s.flipped = got.length ? null : d;
    emit({ type: 'flip', who: s.turn, card: d, took: got });
    afterTurn();
  }

  function afterTurn() {
    const w = s.turn;
    const sc = score(s.pile[w]);
    if (sc.total > s.best[w]) {
      emit({ type: 'sets', who: w, sets: sc.sets, total: sc.total });
      const forced = !s.hand[w].length || (rules.continueRule === 'once_per_hand' && s.continued[w] > 0);
      if (forced) return stopNow(w);
      s.phase = 'decide';
      return;
    }
    nextTurn();
  }

  function nextTurn() {
    if (!s.hand.p.length && !s.hand.a.length) return endHand(s.dealer, num(rules.dealerPoint, 1), 'out', []);
    s.turn = other(s.turn);
    s.phase = 'play';
  }

  /** What stopping now would pay the side to move, with the doublings that apply. */
  function stopValue() {
    const w = s.turn;
    const sc = score(s.pile[w]);
    let points = sc.total;
    const doubled = [];
    if (num(rules.doubleAt) > 0 && sc.total >= num(rules.doubleAt)) {
      points *= 2;
      doubled.push('worth');
    }
    if (rules.doubleAfterContinue && s.continued[other(w)] > 0) {
      points *= 2;
      doubled.push('continued');
    }
    return { sets: sc.sets, total: sc.total, points, doubled };
  }

  /** @param {KoikoiSide} w */
  function stopNow(w) {
    s.turn = w;
    const v = stopValue();
    endHand(w, v.points, 'stop', v.sets, null, v.doubled);
  }

  /** @param {'stop' | 'continue'} choice */
  function decide(choice) {
    if (s.phase !== 'decide') return false;
    const w = s.turn;
    if (choice === 'stop') {
      stopNow(w);
      return true;
    }
    s.continued[w]++;
    s.best[w] = score(s.pile[w]).total;
    emit({ type: 'continue', who: w, total: s.best[w] });
    nextTurn();
    return true;
  }

  /**
   * @param {KoikoiSide} winner @param {number} points @param {KoikoiHandEnd['reason']} reason
   * @param {KoikoiScoredSet[]} sets @param {string | null} [dealt] @param {string[]} [doubled]
   */
  function endHand(winner, points, reason, sets, dealt = null, doubled = []) {
    s.totals[winner] += points;
    s.last = { handNo: s.handNo, winner, points, reason, sets, dealt, doubled };
    s.dealer = winner;
    s.phase = s.handNo >= s.hands ? 'match-over' : 'hand-over';
    emit({ type: 'hand-end', ...s.last });
    if (s.phase === 'match-over') finish();
  }

  function finish() {
    const { p, a } = s.totals;
    s.result = p > a ? 'won' : p < a ? 'lost' : 'draw';
    emit({ type: 'match-end', result: s.result, totals: { ...s.totals } });
  }

  /** End the hand at once with this winner and points: the debug tab's win and lose buttons. */
  function forceHand(/** @type {KoikoiSide} */ winner, points = 1) {
    if (['idle', 'hand-over', 'match-over'].includes(s.phase)) return false;
    endHand(winner, points, 'forced', []);
    return true;
  }

  /** Leave mid-match: it counts as a loss whatever the score. */
  function forfeit() {
    if (s.phase === 'match-over') return false;
    s.phase = 'match-over';
    s.result = 'lost';
    emit({ type: 'match-end', result: 'lost', totals: { ...s.totals }, forfeit: true });
    return true;
  }

  return {
    state: s,
    rules,
    score,
    matches,
    stopValue,
    start: deal,
    deal,
    play,
    flip,
    pick,
    decide,
    forceHand,
    forfeit,
    card: (id) => byId.get(id),
  };
}

/**
 * How much the AI wants a card in its pile: its rank's points, more if a fixed set needs it or the
 * opponent prefers its rank or a tag.
 * @param {KoikoiCard} c @param {KoikoiOpponent} opp @param {Set<string>} wanted
 */
function worth(c, opp, wanted) {
  if (!c) return 0;
  let v = RANK_POINTS[c.rank] || 0;
  if (wanted.has(c.id)) v += 4;
  const prefers = opp?.prefers || [];
  if (prefers.includes(c.rank) || (c.tags || []).some((t) => prefers.includes(t))) v += 6;
  return v;
}

/**
 * The AI's move for the side to play: the hand card (and target) worth most, or with its mistakes
 * percent a random legal play. With no capture it lays down the card it values least.
 * @param {KoikoiMatch} m @param {KoikoiOpponent} opp @param {KoikoiSet[]} sets @param {() => number} [rng]
 * @returns {{ card: string, target?: string }}
 */
export function aiPlay(m, opp, sets, rng = Math.random) {
  const s = m.state;
  const wanted = new Set(sets.flatMap((x) => (x.kind === 'all' ? x.cards || [] : [])));
  const val = (/** @type {string} */ id) => worth(m.card(id), opp, wanted);
  const options = s.hand[s.turn].map((id) => {
    const t = m.matches(id);
    if (!t.length) return { card: id, v: -val(id) - 1 };
    if (t.length === 2) {
      const target = t.slice().sort((x, y) => val(y) - val(x))[0];
      return { card: id, target, v: val(id) + val(target) };
    }
    return { card: id, v: val(id) + t.reduce((n, x) => n + val(x), 0) };
  });
  if (rng() * 100 < num(opp?.mistakes)) {
    const o = options[Math.floor(rng() * options.length)];
    return { card: o.card, target: o.target };
  }
  const best = options.sort((x, y) => y.v - x.v)[0];
  return { card: best.card, target: best.target };
}

/** The AI's pick when the flipped card matches two: the one it values more. @param {KoikoiMatch} m @param {KoikoiOpponent} opp @param {KoikoiSet[]} sets */
export function aiPick(m, opp, sets) {
  const wanted = new Set(sets.flatMap((x) => (x.kind === 'all' ? x.cards || [] : [])));
  return m.matches(m.state.flipped).sort((x, y) => worth(m.card(y), opp, wanted) - worth(m.card(x), opp, wanted))[0];
}

/** The AI stops once its sets are worth its stop_at, else plays on. @param {KoikoiMatch} m @param {KoikoiOpponent} opp @returns {'stop' | 'continue'} */
export function aiDecide(m, opp) {
  return m.stopValue().total >= Math.max(1, num(opp?.stop_at, 1)) ? 'stop' : 'continue';
}
