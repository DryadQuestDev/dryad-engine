/// <reference path="../dtypes.d.ts" />

// The match screen, in the game_state slot: the opponent's seat across the top, the deck and the
// table in the middle, the player's pile, positions tray and hand at the bottom. The rules live in
// koikoi-rules.mjs; this file asks them for moves, paces the opponent's turns and shows the result.
//
// Every move is animated by measuring each card before the rules change and gliding it from there to
// where it lands (FLIP): a capture passes over the card it takes on its way to the pile, a card from
// the deck or the opponent's hand flips face up in flight, and a deal flies out of the deck. With
// setSpeed(0) (tests) or the OS asking for reduced motion, cards jump instead. Looping glows and
// the thinking dots go still at Graphics Low. Styles in css/koikoi.css.

import { session } from '../koikoi-session.mjs';
import { createMatch, aiPlay, aiPick, aiDecide, setProgress, RANKS } from '../koikoi-rules.mjs';
import { KoikoiCard } from './KoikoiCard.mjs';

const { game, vue } = window.engine;
const { defineComponent, ref, reactive, computed, watch, nextTick, onMounted, onBeforeUnmount } = vue;

/** @param {string} key @param {Record<string, any>} [params] */
const line = (key, params) => game.getLine(`koikoi.${key}`, params);

const EASE = 'cubic-bezier(.2, .8, .2, 1)';

/** "1 point", "5 points". @param {number} n */
const pts = (n) => line(n === 1 ? 'points_one' : 'points_many', { n });

export const KoikoiScreen = defineComponent({
  components: { KoikoiCard },
  setup() {
    const s = session.value;
    const stage = ref(null), deckEl = ref(null);
    const ui = reactive({
      tick: 0,
      cardH: 90,
      sel: /** @type {string | null} */ (null),
      msg: '',
      /** '' | 'decide' | 'hand' | 'match' | 'leave' */
      panel: '',
      /** The panel the leave question covers, shown again on Keep playing. */
      under: '',
      busy: false,
      thinking: false,
      reveal: false,
      log: '',
      banner: /** @type {{ side: KoikoiSide, title: string, sub: string, key: number } | null} */ (null),
      bump: /** @type {string[]} */ ([]),
      shown: { p: 0, a: 0 },
    });
    let speed = 1;
    let timers = [];
    let observer = null;
    let alive = true;
    /** Bumped to cancel a flow in progress (forced hand, leave). */
    let flow = 0;
    let coachedHint = !s?.coach;
    let forfeited = false;
    let bannerKey = 0;
    /** @type {KoikoiEvent[]} */
    let events = [];
    /** Each side's sets as last announced, so a banner names only what is new. @type {Record<KoikoiSide, string[]>} */
    let lastSets = { p: [], a: [] };

    const deck = s?.deck || null;
    const byId = new Map((s?.cards || []).map((c) => [c.id, c]));
    const suitIndex = new Map((deck?.suits || []).map((x, i) => [x.id, i]));
    const name = s?.name || '';
    const cardName = (/** @type {string} */ id) => byId.get(id)?.name || id;
    const names = (/** @type {string[]} */ ids) => ids.map(cardName).join(', ');
    const stopLabel = deck?.stop_label || 'Stop';
    const continueLabel = deck?.continue_label || 'Koi-Koi';
    const setsLabel = deck?.sets_label || 'Sets';

    // ── timing ──
    /** @param {number} ms @param {() => void} fn */
    function later(ms, fn) {
      const t = setTimeout(() => {
        timers = timers.filter((x) => x !== t);
        fn();
      }, ms * speed);
      timers.push(t);
    }
    const pause = (/** @type {number} */ ms) => new Promise((r) => later(ms, () => r(undefined)));
    const motion = () => speed > 0 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const minimal = () => game.getEngineSetting?.('visual_effects') === 'minimal';
    const pace = (/** @type {number} */ ms) => ms * speed * (minimal() ? 0.7 : 1);

    function cancelFlow() {
      flow++;
      timers.forEach(clearTimeout);
      timers = [];
    }

    // ── rules events: sounds, the log line, banners ──
    /** @param {KoikoiEvent} e */
    function onEvent(e) {
      events.push(e);
      session.hooks?.event(e);
      const you = 'who' in e && e.who === 'p';
      if (e.type === 'play') {
        session.hooks?.sound(e.took?.length ? 'take' : 'play');
        ui.log = e.took?.length
          ? line(you ? 'log_take_you' : 'log_take_them', { name, card: cardName(e.card), cards: names(e.took) })
          : line(you ? 'log_lay_you' : 'log_lay_them', { name, card: cardName(e.card) });
      } else if (e.type === 'flip' && e.took) {
        session.hooks?.sound(e.took.length ? 'take' : 'play');
        ui.log = e.took.length
          ? line(you ? 'log_flip_take_you' : 'log_flip_take_them', { name, card: cardName(e.card), cards: names(e.took) })
          : line(you ? 'log_flip_lay_you' : 'log_flip_lay_them', { name, card: cardName(e.card) });
      } else if (e.type === 'sets') {
        if (you) session.hooks?.sound('set');
        const fresh = e.sets.filter((x) => !(lastSets[e.who] || []).includes(x.id + ':' + x.points));
        lastSets[e.who] = e.sets.map((x) => x.id + ':' + x.points);
        const list = fresh.length ? fresh : e.sets;
        showBanner(e.who, list.map((x) => x.name).join(' + '), line('banner_points', { points: pts(e.total) }));
      } else if (e.type === 'continue' && !you) {
        showBanner('a', line('called', { name, label: continueLabel }), '');
      } else if (e.type === 'hand-end') {
        session.hooks?.sound(e.winner === 'p' ? 'win' : 'lose');
      } else if (e.type === 'deal') {
        lastSets = { p: [], a: [] };
      }
    }
    /** @param {KoikoiSide} side @param {string} title @param {string} sub */
    function showBanner(side, title, sub) {
      const key = ++bannerKey;
      ui.banner = { side, title, sub, key };
      setTimeout(() => {
        if (ui.banner?.key === key) ui.banner = null;
      }, speed ? 1700 : 0);
    }

    const match = s ? createMatch({ cards: s.cards, sets: s.sets, rules: s.rules, onEvent }) : null;
    const st = match?.state;
    /** The rules move the phase inside calls, so read it fresh (a narrowed st.phase would go stale). */
    const phase = () => st.phase;
    const refresh = () => { ui.tick++; };

    // ── views (ui.tick re-reads the rules' plain state) ──
    const order = (/** @type {string} */ id) => {
      const c = byId.get(id);
      return (suitIndex.get(c?.suit) ?? 99) * 10 + RANKS.indexOf(c?.rank);
    };
    const groups = (/** @type {string[]} */ ids) => RANKS
      .map((r) => ({ rank: r, ids: ids.filter((id) => byId.get(id)?.rank === r) }))
      .filter((g) => g.ids.length);

    const view = computed(() => {
      void ui.tick;
      if (!st) return null;
      return {
        hand: [...st.hand.p].sort((a, b) => order(a) - order(b)),
        oppHand: [...st.hand.a],
        table: [...st.table],
        pileP: groups(st.pile.p),
        pileA: groups(st.pile.a),
        scoreP: match.score(st.pile.p),
        scoreA: match.score(st.pile.a),
        deckLeft: st.deck.length,
        pickCard: st.phase === 'pick' ? st.flipped : null,
        handNo: st.handNo,
        hands: st.hands,
        continued: { ...st.continued },
        turn: st.turn,
        phase: st.phase,
      };
    });

    const myTurn = computed(() => {
      void ui.tick;
      return !!st && st.turn === 'p' && !ui.busy && !ui.panel && (st.phase === 'play' || st.phase === 'pick');
    });
    const theirTurn = computed(() => {
      void ui.tick;
      return !!st && st.turn === 'a' && !['hand-over', 'match-over', 'idle'].includes(st.phase);
    });

    /** Table cards that glow: the selected hand card's suit, or the flipped card's when the player must pick. */
    const hits = computed(() => {
      void ui.tick;
      if (!st || !myTurn.value) return new Set();
      const from = st.phase === 'play' ? ui.sel : st.phase === 'pick' ? st.flipped : null;
      return new Set(from ? match.matches(from) : []);
    });
    /** Hand cards that can take something now. */
    const takers = computed(() => {
      void ui.tick;
      if (!st || !myTurn.value || st.phase !== 'play') return new Set();
      return new Set(st.hand.p.filter((id) => match.matches(id).length));
    });

    const tray = computed(() => {
      void ui.tick;
      if (!st) return [];
      const owned = st.pile.p.map((id) => byId.get(id)).filter(Boolean);
      const ids = new Set(st.pile.p);
      return s.sets.filter((x) => x.in_tray !== false).map((x) => {
        const p = setProgress(x, owned, ids);
        const have = Math.min(p.have, p.need);
        return { id: x.id, name: x.name || x.id, have, need: p.need, done: p.have >= p.need, pct: Math.round((have / p.need) * 100) };
      });
    });
    watch(tray, (now, old) => {
      if (!old?.length) return;
      const grew = now.filter((t) => t.have > (old.find((o) => o.id === t.id)?.have ?? 0)).map((t) => t.id);
      if (!grew.length) return;
      ui.bump = grew;
      setTimeout(() => { ui.bump = []; }, speed ? 900 : 0);
    });

    const decideInfo = computed(() => {
      void ui.tick;
      if (!st || ui.panel !== 'decide') return null;
      const v = match.stopValue();
      const notes = [];
      if (v.doubled.includes('worth')) notes.push(line('doubled_worth', { at: s.rules.doubleAt }));
      if (v.doubled.includes('continued')) notes.push(line('doubled_continued', { name }));
      return { sets: v.sets, points: v.points, notes };
    });

    const handInfo = computed(() => {
      void ui.tick;
      const last = st?.last;
      if (!last) return null;
      const you = last.winner === 'p';
      const p = { name, points: pts(last.points), sets: last.sets.map((x) => x.name).join(', ') };
      let title = '';
      if (last.reason === 'stop') title = line(you ? 'stop_you' : 'stop_them', p);
      else if (last.reason === 'out') title = line('out', p);
      else if (last.reason === 'dealt') {
        const set = last.dealt === 'four_pairs' ? deck?.four_pairs_name || 'Kuttsuki' : deck?.four_of_a_suit_name || 'Teshi';
        title = line(you ? 'dealt_you' : 'dealt_them', { ...p, set });
      } else title = line(you ? 'forced_you' : 'forced_them', p);
      const notes = [];
      if (last.doubled.includes('worth')) notes.push(line('doubled_worth', { at: s.rules.doubleAt }));
      if (last.doubled.includes('continued')) notes.push(line('doubled_continued', { name: you ? name : line('you') }));
      return { you, title, sets: last.sets, notes, points: last.points };
    });

    const matchInfo = computed(() => {
      void ui.tick;
      if (!st?.result) return null;
      const { p, a } = st.totals;
      if (forfeited) return { kind: 'lost', title: line('result_lost', { name }), sub: line('forfeit', { name }) };
      if (st.result === 'won') return { kind: 'won', title: line('result_won'), sub: line('won', { a: p, b: a }) };
      if (st.result === 'lost') return { kind: 'lost', title: line('result_lost', { name }), sub: line('lost', { name, a, b: p }) };
      return { kind: 'draw', title: line('result_draw'), sub: line('draw', { a: p, b: a }) };
    });

    // ── move animations (FLIP) ──
    /** Where every face-up card and every card back is now. */
    function snapshot() {
      const cards = new Map(), backs = new Map();
      for (const el of stage.value?.querySelectorAll('[data-card]') || []) cards.set(el.dataset.card, el.getBoundingClientRect());
      for (const el of stage.value?.querySelectorAll('[data-back]') || []) backs.set(el.dataset.back, el.getBoundingClientRect());
      return { cards, backs, deck: deckEl.value?.getBoundingClientRect() || null };
    }

    /** @param {DOMRect} r */
    const center = (r) => [r.left + r.width / 2, r.top + r.height / 2];

    /** A transform that puts an element laid out at F where R is, turned by deg. @param {DOMRect} R @param {DOMRect} F @param {number} deg */
    function at(R, F, deg = 0) {
      const [rx, ry] = center(R), [fx, fy] = center(F);
      return `translate(${rx - fx}px, ${ry - fy}px) scale(${R.width / F.width}, ${R.height / F.height}) perspective(900px) rotateY(${deg}deg)`;
    }

    /**
     * Glide every card from where it was to where it is now, as the plan says.
     * @param {ReturnType<typeof snapshot>} first
     * @param {KoikoiMovePlan} plan
     */
    async function glide(first, plan) {
      await nextTick();
      if (!alive || !stage.value) return;
      const runs = [];
      const deckRect = deckEl.value?.getBoundingClientRect() || first.deck;
      /** @param {Element} el @param {Keyframe[]} frames @param {number} duration @param {number} delay */
      const run = (el, frames, duration, delay) => {
        const h = /** @type {HTMLElement} */ (el);
        h.style.zIndex = '40';
        const a = h.animate(frames, { duration: pace(duration), delay: pace(delay), easing: EASE, fill: 'backwards' });
        runs.push(a.finished.catch(() => {}).then(() => { h.style.zIndex = ''; }));
      };
      for (const el of stage.value.querySelectorAll('[data-card]')) {
        const id = el.dataset.card;
        const F = el.getBoundingClientRect();
        if (!F.width) continue;
        let from = first.cards.get(id);
        let turn = false;
        if (!from) {
          from = plan.origin?.(id) || deckRect;
          turn = true;
        }
        if (!from) continue;
        const via = plan.via?.(id) || null;
        const hold = plan.hold?.(id) || 0;
        const delay = plan.delay?.(id) || 0;
        const moved = Math.abs(from.left - F.left) > 1 || Math.abs(from.top - F.top) > 1 || Math.abs(from.width - F.width) > 1;
        if (!moved && !turn && !via) continue;
        const flipDeg = turn ? 180 : 0;
        let frames;
        if (via) {
          frames = [
            { transform: at(from, F, flipDeg), offset: 0 },
            { transform: at(via, F, 0), offset: 0.48 },
            { transform: at(via, F, 0), offset: 0.62 },
            { transform: at(F, F, 0), offset: 1 },
          ];
        } else if (hold) {
          frames = [{ transform: at(from, F), offset: 0 }, { transform: at(from, F), offset: hold }, { transform: at(F, F), offset: 1 }];
        } else {
          frames = [{ transform: at(from, F, flipDeg) }, { transform: at(F, F, 0) }];
        }
        run(el, frames, plan.duration?.(id) ?? (via || hold ? 820 : turn ? 520 : 380), delay);
      }
      if (plan.backs && deckRect) {
        let i = 0;
        for (const el of stage.value.querySelectorAll('[data-back]')) {
          const F = el.getBoundingClientRect();
          if (F.width) run(el, [{ transform: at(deckRect, F) }, { transform: at(F, F) }], 380, plan.backDelay?.(i++) || 0);
        }
      }
      await Promise.all(runs);
    }

    /** The plan for a play or a flip: the card glides (or flips in) to the table, or over its target into the pile. */
    function movePlan(first) {
      const e = /** @type {KoikoiMoveEvent | undefined} */ ([...events].reverse().find((x) => x.type === 'play' || x.type === 'flip'));
      if (!e) return {};
      const took = e.took || [];
      const target = took.length ? first.cards.get(took[took.length === 3 ? 1 : 0]) : null;
      const fromDeck = e.type === 'flip';
      return {
        origin: (id) => (id === e.card ? (fromDeck ? first.deck : first.backs.get(id) || null) : null),
        via: (id) => (id === e.card && target ? target : null),
        hold: (id) => (took.includes(id) ? 0.6 : 0),
      };
    }

    /** The deal: the hand, then the table, then her cards fly out of the deck one after another. */
    function dealPlan() {
      const seq = [...view.value.hand, ...view.value.table];
      return {
        origin: () => null,
        delay: (id) => Math.max(0, seq.indexOf(id)) * 55,
        backs: true,
        backDelay: (i) => (seq.length + i) * 40,
      };
    }

    /** Change the rules' state, then animate the cards into their new places. @param {() => any} mutate @param {(first: any) => KoikoiMovePlan} plan */
    async function step(mutate, plan) {
      const first = motion() ? snapshot() : null;
      events = [];
      mutate();
      refresh();
      await nextTick();
      if (first) await glide(first, plan(first));
    }

    // ── flow ──
    function after() {
      refresh();
      if (!st || !alive) return;
      const token = flow;
      if (st.phase === 'decide') {
        if (st.turn === 'p') {
          ui.busy = true;
          ui.msg = '';
          later(ui.banner ? 650 : 0, () => {
            if (token !== flow) return;
            ui.busy = false;
            showPanel('decide');
          });
          return;
        }
        ui.busy = true;
        later(900, () => {
          if (token !== flow) return;
          match.decide(aiDecide(match, s.opponent));
          ui.busy = false;
          after();
        });
        return;
      }
      if (st.phase === 'hand-over' || st.phase === 'match-over') {
        ui.busy = true;
        ui.msg = '';
        ui.thinking = false;
        later(ui.banner ? 900 : 450, () => {
          if (token !== flow) return;
          ui.busy = false;
          countUp();
          showPanel(st.phase === 'hand-over' ? 'hand' : 'match');
        });
        return;
      }
      if (st.phase === 'play') {
        if (st.turn === 'a') return opponentTurn();
        ui.msg = !coachedHint ? line('coach_start') : line('your_turn');
        coachedHint = true;
      }
    }

    /** @param {string} p */
    function showPanel(p) {
      if (ui.panel === 'leave') ui.under = p;
      else ui.panel = p;
    }

    async function opponentTurn() {
      const token = flow;
      ui.busy = true;
      ui.thinking = true;
      ui.sel = null;
      ui.msg = line('their_turn', { name });
      await pause(750);
      if (token !== flow) return;
      const mv = aiPlay(match, s.opponent, s.sets);
      await step(() => match.play(mv.card, mv.target), movePlan);
      if (token !== flow) return;
      await pause(220);
      if (token !== flow) return;
      await step(() => match.flip(), movePlan);
      if (token !== flow) return;
      if (st.phase === 'pick') {
        await pause(380);
        if (token !== flow) return;
        await step(() => match.pick(aiPick(match, s.opponent, s.sets)), movePlan);
        if (token !== flow) return;
      }
      ui.thinking = false;
      ui.busy = false;
      ui.msg = '';
      after();
    }

    /** @param {string} id @param {string} [target] */
    async function playCard(id, target) {
      if (!myTurn.value || st.phase !== 'play') return;
      const token = flow;
      ui.busy = true;
      ui.sel = null;
      ui.msg = '';
      await step(() => match.play(id, target), movePlan);
      if (token !== flow) return;
      await pause(180);
      if (token !== flow) return;
      await step(() => match.flip(), movePlan);
      if (token !== flow) return;
      ui.busy = false;
      if (phase() === 'pick') {
        ui.msg = line('pick_flip', { card: cardName(st.flipped) });
        refresh();
        return;
      }
      after();
    }

    /** @param {string} id */
    function clickHand(id) {
      if (!myTurn.value || st.phase !== 'play') return;
      const m = match.matches(id);
      if (ui.sel !== id) {
        ui.sel = id;
        ui.msg = line(['select_none', 'select_one', 'select_two', 'select_three'][m.length] || 'select_one');
        return;
      }
      if (m.length === 2) {
        ui.msg = line('select_two');
        return;
      }
      playCard(id, m[0]);
    }

    /** @param {string} id */
    async function clickTable(id) {
      if (!myTurn.value) return;
      if (st.phase === 'play' && ui.sel && hits.value.has(id)) return playCard(ui.sel, id);
      if (st.phase === 'pick' && hits.value.has(id)) {
        const token = flow;
        ui.busy = true;
        await step(() => match.pick(id), movePlan);
        if (token !== flow) return;
        ui.busy = false;
        after();
      }
    }

    /** A tap on the felt lays down a selected card that matches nothing. */
    function clickFelt() {
      if (!myTurn.value || st.phase !== 'play' || !ui.sel) return;
      if (!match.matches(ui.sel).length) playCard(ui.sel);
    }

    /** @param {'stop' | 'continue'} choice */
    function decide(choice) {
      if (ui.panel !== 'decide') return;
      ui.panel = '';
      ui.msg = '';
      if (choice === 'continue') showBanner('p', line('called', { name: line('you'), label: continueLabel }), '');
      match.decide(choice);
      after();
    }

    async function nextHand() {
      if (ui.panel !== 'hand') return;
      ui.panel = '';
      ui.log = '';
      ui.busy = true;
      const token = flow;
      await step(() => match.deal(), dealPlan);
      if (token !== flow) return;
      ui.busy = false;
      after();
    }

    function close() {
      if (!st || st.phase !== 'match-over') return;
      if (s.coach) session.hooks?.coached();
      session.hooks?.end({ result: st.result, player: st.totals.p, opponent: st.totals.a, hands: st.handNo, forfeit: forfeited });
    }

    function leave() {
      if (!st) return;
      if (st.phase === 'match-over') return close();
      if (ui.panel === 'leave') return keepPlaying();
      ui.under = ui.panel;
      ui.panel = 'leave';
    }

    function confirmLeave() {
      cancelFlow();
      forfeited = true;
      match.forfeit();
      close();
    }

    function keepPlaying() {
      ui.panel = ui.under;
      ui.under = '';
    }

    /** @param {KoikoiSide} winner */
    function force(winner) {
      cancelFlow();
      ui.busy = false;
      ui.thinking = false;
      ui.panel = '';
      ui.under = '';
      ui.sel = null;
      if (match.forceHand(winner, 1)) after();
    }

    /** Tick the shown totals up to the real ones. */
    function countUp() {
      const to = { ...st.totals };
      if (!motion()) {
        ui.shown = to;
        return;
      }
      const from = { ...ui.shown }, t0 = performance.now(), dur = 700;
      const frame = (now) => {
        if (!alive) return;
        const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        ui.shown = { p: Math.round(from.p + (to.p - from.p) * e), a: Math.round(from.a + (to.a - from.a) * e) };
        if (k < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }

    // ── keyboard: 1–8 pick a hand card, ←/→ move the pick, Enter plays it or presses the panel's button, Esc asks to leave ──
    /** @param {KeyboardEvent} e */
    function onKey(e) {
      if (!st) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        return leave();
      }
      if (ui.panel === 'hand' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        return nextHand();
      }
      if (ui.panel === 'match' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        return close();
      }
      if (ui.panel || !myTurn.value || st.phase !== 'play') return;
      const hand = view.value.hand;
      const i = hand.indexOf(ui.sel);
      if (/^[1-9]$/.test(e.key) && hand[Number(e.key) - 1]) clickHand(hand[Number(e.key) - 1]);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const n = i < 0 ? 0 : (i + (e.key === 'ArrowRight' ? 1 : hand.length - 1)) % hand.length;
        clickHand(hand[n]);
      } else if ((e.key === 'Enter' || e.key === ' ') && ui.sel) clickHand(ui.sel);
      else return;
      e.preventDefault();
    }

    function layout() {
      const el = stage.value;
      if (!el) return;
      const w = el.clientWidth, h = el.clientHeight;
      ui.cardH = Math.max(44, Math.floor(Math.min(h / 5.5, w / 9)));
    }

    onMounted(async () => {
      if (!match) return;
      session.screen = {
        match,
        force,
        leave,
        reveal: (on) => { ui.reveal = !!on; },
        revealed: () => ui.reveal,
      };
      if (game.isDevMode()) {
        /** @type {any} */ (window).__koikoi = {
          match, clickHand, clickTable, clickFelt, decide, nextHand, close, leave, confirmLeave, force,
          ui, setSpeed: (/** @type {number} */ x) => { speed = x; },
        };
      }
      observer = new ResizeObserver(layout);
      observer.observe(stage.value);
      layout();
      stage.value.focus({ preventScroll: true });
      ui.busy = true;
      await step(() => match.start(), dealPlan);
      ui.busy = false;
      after();
    });

    onBeforeUnmount(() => {
      alive = false;
      cancelFlow();
      observer?.disconnect();
      if (session.screen?.match === match) session.screen = null;
      if (/** @type {any} */ (window).__koikoi?.match === match) delete /** @type {any} */ (window).__koikoi;
    });

    return {
      s, deck, ui, view, myTurn, theirTurn, hits, takers, tray, decideInfo, handInfo, matchInfo,
      stage, deckEl, line, pts, name, stopLabel, continueLabel, setsLabel, byId,
      clickHand, clickTable, clickFelt, decide, nextHand, close, leave, confirmLeave, keepPlaying, onKey,
    };
  },
  template: `
    <div v-if="s && view" class="koikoi-screen" ref="stage" tabindex="0" @keydown="onKey"
      :style="{ '--koikoi-card-h': ui.cardH + 'px', backgroundImage: s.background ? 'url(' + s.background + ')' : null }">

      <div class="koikoi-top">
        <div class="koikoi-seat" :class="{ 'koikoi-active': theirTurn, 'koikoi-thinking': ui.thinking }">
          <div class="koikoi-portrait">
            <img v-if="s.image" :src="s.image" alt="" draggable="false">
            <span v-else>{{ name.slice(0, 1) }}</span>
          </div>
          <div class="koikoi-seat-text">
            <span class="koikoi-seat-name">{{ name }}</span>
            <span class="koikoi-score">{{ ui.shown.a }}</span>
            <span v-if="ui.thinking" class="koikoi-dots"><i></i><i></i><i></i></span>
            <span v-else-if="view.continued.a" class="koikoi-tag">{{ continueLabel }}</span>
          </div>
        </div>
        <div class="koikoi-opp-hand">
          <template v-if="ui.reveal">
            <KoikoiCard v-for="id in view.oppHand" :key="id" :card="byId.get(id)" :deck="deck" mini />
          </template>
          <template v-else>
            <KoikoiCard v-for="id in view.oppHand" :key="id" :deck="deck" back mini :data-back="id" />
          </template>
        </div>
        <div class="koikoi-pile koikoi-pile-a">
          <div v-for="g in view.pileA" :key="g.rank" class="koikoi-pile-group">
            <KoikoiCard v-for="id in g.ids" :key="id" :card="byId.get(id)" :deck="deck" mini />
            <span v-if="g.ids.length > 1" class="koikoi-count">{{ g.ids.length }}</span>
          </div>
          <div v-if="view.scoreA.sets.length" class="koikoi-chips">
            <span v-for="x in view.scoreA.sets" :key="x.id" class="koikoi-chip done">{{ x.name }} {{ x.points }}</span>
          </div>
        </div>
      </div>

      <div class="koikoi-middle" @click.self="clickFelt">
        <div class="koikoi-deck" ref="deckEl" :title="line('deck_left')" :style="{ '--depth': Math.min(6, Math.ceil(view.deckLeft / 4)) }">
          <KoikoiCard :deck="deck" back />
          <span class="koikoi-deck-count">{{ view.deckLeft }}</span>
        </div>
        <div class="koikoi-flip-slot">
          <KoikoiCard v-if="view.pickCard" class="koikoi-new" :card="byId.get(view.pickCard)" :deck="deck" />
        </div>
        <div class="koikoi-table" :class="{ 'koikoi-table-active': myTurn && !!ui.sel && !hits.size }" @click.self="clickFelt">
          <KoikoiCard v-for="id in view.table" :key="id" :card="byId.get(id)" :deck="deck"
            :class="{ 'koikoi-hit': hits.has(id) }" @click="clickTable(id)" />
        </div>
        <div class="koikoi-hud">
          <span class="koikoi-hand-no">{{ line('hand_of', { n: view.handNo, total: view.hands }) }}</span>
        </div>
      </div>

      <div class="koikoi-bar">
        <span class="koikoi-msg" :class="{ 'koikoi-msg-turn': myTurn }">{{ ui.msg }}</span>
        <span v-if="ui.log" class="koikoi-log">{{ ui.log }}</span>
      </div>

      <div class="koikoi-mine">
        <div class="koikoi-me" :class="{ 'koikoi-active': myTurn }">
          <span class="koikoi-seat-name">{{ line('you') }}</span>
          <span class="koikoi-score">{{ ui.shown.p }}</span>
          <span v-if="view.continued.p" class="koikoi-tag">{{ continueLabel }}</span>
        </div>
        <div class="koikoi-pile">
          <div v-for="g in view.pileP" :key="g.rank" class="koikoi-pile-group">
            <KoikoiCard v-for="id in g.ids" :key="id" :card="byId.get(id)" :deck="deck" mini />
            <span v-if="g.ids.length > 1" class="koikoi-count">{{ g.ids.length }}</span>
          </div>
        </div>
        <div class="koikoi-tray" :aria-label="setsLabel">
          <span v-for="t in tray" :key="t.id" class="koikoi-chip" :class="{ done: t.done, bump: ui.bump.includes(t.id) }"
            :style="{ '--pct': t.pct + '%' }">{{ t.name }} <b>{{ t.have }}/{{ t.need }}</b></span>
        </div>
      </div>

      <div class="koikoi-hand" :class="{ 'koikoi-active': myTurn }">
        <KoikoiCard v-for="(id, i) in view.hand" :key="id" :card="byId.get(id)" :deck="deck"
          :class="{ 'koikoi-sel': ui.sel === id, 'koikoi-can': takers.has(id), 'koikoi-idle': !myTurn }"
          :style="{ '--arc': Math.abs(i - (view.hand.length - 1) / 2) }" @click="clickHand(id)" />
      </div>

      <button class="koikoi-ui koikoi-leave" type="button" :title="line('leave')" @click="leave">✕</button>

      <div v-if="ui.banner" :key="ui.banner.key" class="koikoi-banner" :class="'koikoi-banner-' + ui.banner.side">
        <span class="koikoi-banner-title">{{ ui.banner.title }}</span>
        <span v-if="ui.banner.sub" class="koikoi-banner-sub">{{ ui.banner.sub }}</span>
      </div>

      <div v-if="ui.panel" class="koikoi-veil" :class="'koikoi-veil-' + ui.panel">
        <div class="koikoi-panel" :key="ui.panel">
          <template v-if="ui.panel === 'decide' && decideInfo">
            <p class="koikoi-panel-kicker">{{ setsLabel }}</p>
            <div class="koikoi-chips koikoi-chips-big">
              <span v-for="x in decideInfo.sets" :key="x.id" class="koikoi-chip done">{{ x.name }} <b>{{ x.points }}</b></span>
            </div>
            <p v-if="decideInfo.notes.length" class="koikoi-notes"><span v-for="(n, i) in decideInfo.notes" :key="i">×2 · {{ n }}</span></p>
            <div class="koikoi-choices">
              <button class="koikoi-choice koikoi-stop" type="button" @click="decide('stop')">
                <span class="koikoi-choice-label">{{ stopLabel }} <b>+{{ decideInfo.points }}</b></span>
                <span class="koikoi-choice-desc">{{ line('stop_desc', { points: pts(decideInfo.points) }) }}</span>
              </button>
              <button class="koikoi-choice koikoi-continue" type="button" @click="decide('continue')">
                <span class="koikoi-choice-label">{{ continueLabel }}</span>
                <span class="koikoi-choice-desc">{{ line('continue_desc', { name }) }}</span>
              </button>
            </div>
          </template>
          <template v-else-if="ui.panel === 'hand' && handInfo">
            <p class="koikoi-panel-kicker">{{ line('hand_of', { n: view.handNo, total: view.hands }) }}</p>
            <p class="koikoi-panel-title" :class="handInfo.you ? 'koikoi-good' : 'koikoi-bad'">{{ handInfo.title }}</p>
            <div v-if="handInfo.sets.length" class="koikoi-chips koikoi-chips-big">
              <span v-for="x in handInfo.sets" :key="x.id" class="koikoi-chip done">{{ x.name }} <b>{{ x.points }}</b></span>
            </div>
            <p v-if="handInfo.notes.length" class="koikoi-notes"><span v-for="(n, i) in handInfo.notes" :key="i">×2 · {{ n }}</span></p>
            <div class="koikoi-totals">
              <span><small>{{ line('you') }}</small><b>{{ ui.shown.p }}</b></span>
              <span><small>{{ name }}</small><b>{{ ui.shown.a }}</b></span>
            </div>
            <div class="koikoi-panel-btns"><button class="koikoi-ui koikoi-primary" type="button" @click="nextHand">{{ line('next_hand') }}</button></div>
          </template>
          <template v-else-if="ui.panel === 'match' && matchInfo">
            <p v-if="handInfo" class="koikoi-panel-sub">{{ handInfo.title }}</p>
            <p class="koikoi-result" :class="'koikoi-result-' + matchInfo.kind">{{ matchInfo.title }}</p>
            <p class="koikoi-panel-sub">{{ matchInfo.sub }}</p>
            <div class="koikoi-totals">
              <span><small>{{ line('you') }}</small><b>{{ ui.shown.p }}</b></span>
              <span><small>{{ name }}</small><b>{{ ui.shown.a }}</b></span>
            </div>
            <div class="koikoi-panel-btns"><button class="koikoi-ui koikoi-primary" type="button" @click="close">{{ line('close') }}</button></div>
          </template>
          <template v-else-if="ui.panel === 'leave'">
            <p class="koikoi-panel-title">{{ line('leave_ask') }}</p>
            <div class="koikoi-panel-btns">
              <button class="koikoi-ui koikoi-danger" type="button" @click="confirmLeave">{{ line('leave') }}</button>
              <button class="koikoi-ui koikoi-primary" type="button" @click="keepPlaying">{{ line('keep_playing') }}</button>
            </div>
          </template>
        </div>
      </div>
    </div>
  `,
});
