/// <reference path="./dtypes.d.ts" />

import { KoikoiScreen } from './components/KoikoiScreen.mjs';
import { KoikoiCard } from './components/KoikoiCard.mjs';
import { session, setSession } from './koikoi-session.mjs';
import { createScorer, checkDeck as deckProblems } from './koikoi-rules.mjs';
import { config, getOpponent, getDeck, defaultDeckId, rules, opponentName, opponentImage } from './koikoi-data.mjs';
import './components/DebugKoikoi.mjs';

const { game } = window.engine;
const { computed } = window.engine.vue;

// ── Emitters ──
// Emitter: koikoi_start
// Fired before a match opens.
// Args: (opponent: string)
// Return false to keep the screen closed.
game.registerEmitter('koikoi_start');
// Emitter: koikoi_set_made
// Fired when a side's scoring sets grow (a new set, or one worth more), before it stops or plays on.
// Args: (who: 'player' | 'opponent', sets: KoikoiScoredSet[], total: number, opponent: string)
// Informational – return values are ignored.
game.registerEmitter('koikoi_set_made');
// Emitter: koikoi_hand_end
// Fired when a hand ends, with its winner and score.
// Args: (hand: { handNo, winner: 'player' | 'opponent', points, reason, sets, totals: { player, opponent } }, opponent: string)
// Informational – return values are ignored.
game.registerEmitter('koikoi_hand_end');
// Emitter: koikoi_end
// Fired after the screen closes and the game state is restored, before a scene goes on.
// Args: (opponent: string, result: KoikoiResult)
// Informational – return values are ignored.
game.registerEmitter('koikoi_end');

// ── Saved state ──
// opponent id → { played, won, lost, drawn, last }. Absent = never played.
game.registerState('koikoi_records', {});
// True once the coached first match played, so it coaches once per save.
game.registerState('koikoi_coached', false);

game.addComponent({ id: 'koikoi', slot: 'game_state', component: KoikoiScreen });
game.registerComponent('Koikoi_Card', KoikoiCard);

/** @type {RefSpec} */
const OPPONENT = { ref: 'plugins_data/koikoi/opponents', label: 'Koi-Koi opponent' };

/** @returns {Record<string, KoikoiRecord>} */
function records() {
  return game.getState('koikoi_records') || {};
}

/** @param {string} id @returns {KoikoiRecord} */
function getRecord(id) {
  return { played: 0, won: 0, lost: 0, drawn: 0, last: '', ...(records()[id] || {}) };
}

/** @param {string} id @param {KoikoiOutcome} outcome */
function addRecord(id, outcome) {
  const r = getRecord(id);
  r.played++;
  if (outcome === 'won') r.won++;
  else if (outcome === 'lost') r.lost++;
  else r.drawn++;
  r.last = outcome;
  game.setState('koikoi_records', { ...records(), [id]: r });
}

/** The items that let the player play: [] when none is needed. */
function unlockIds() {
  return config().unlock_items || [];
}

function unlocked() {
  const ids = unlockIds();
  return !ids.length || ids.some((id) => (game.getPartyInventory()?.getItemQuantity(id) ?? 0) > 0);
}

function unlockHint() {
  const id = unlockIds()[0];
  const name = game.getData('item_templates', true)?.get(id)?.traits?.name || id;
  return game.getLine('koikoi.need_item', { item: name });
}

/** Why the last start() did not open, as a line for the player, or ''. */
let refusal = '';

/**
 * Open a match.
 * @param {KoikoiStartOptions} opts
 * @returns {Promise<boolean>} false when it did not open
 */
async function start(opts) {
  refusal = '';
  if (session.value) return false;
  const opp = getOpponent(opts.opponent);
  if (!opp) {
    console.error(`[koikoi] no opponent "${opts.opponent}"`);
    return false;
  }
  const { deck, cards, sets } = getDeck(opp.deck);
  if (!deck) {
    console.error(`[koikoi] no deck "${opp.deck || defaultDeckId()}"`);
    return false;
  }
  const problems = deckProblems(deck, cards, sets);
  if (problems.length) {
    console.error(`[koikoi] deck "${deck.id}" cannot be played:\n  ${problems.join('\n  ')}`);
    return false;
  }
  if (!unlocked()) {
    refusal = unlockHint();
    return false;
  }
  if (!game.trigger('koikoi_start', opp.id)) return false;

  const c = config();
  setSession({
    opponent: opp,
    name: opponentName(opp),
    image: opponentImage(opp),
    deck,
    cards,
    sets,
    rules: rules(),
    coach: !game.getState('koikoi_coached') && c.coach_first_match !== false,
    background: c.background || '',
    sceneId: opts.resume ? game.getCurrentSceneId() : null,
    prev: {
      disableSaves: game.getState('disable_saves'),
      blockInventory: game.getState('block_party_inventory'),
      hideEvents: game.getState('hide_events'),
      gameState: game.getState('game_state'),
      showCharacterList: game.getState('show_character_list'),
    },
  });
  game.setState('disable_saves', true);
  // The party's portraits would sit on the opponent's corner; the player's own setting comes back at the end.
  game.setState('show_character_list', false);
  game.setState('block_party_inventory', true);
  game.setState('hide_events', true);
  game.setState('game_state', 'koikoi');
  return true;
}

/** Close the screen, restore the game, record the match and let a scene that opened it go on. @param {KoikoiResult} result */
function end(result) {
  const s = session.value;
  if (!s) return;
  setSession(null);
  game.setState('disable_saves', s.prev.disableSaves);
  game.setState('block_party_inventory', s.prev.blockInventory);
  game.setState('game_state', s.prev.gameState);
  game.setState('hide_events', s.prev.hideEvents);
  game.setState('show_character_list', s.prev.showCharacterList);
  addRecord(s.opponent.id, result.result);
  game.trigger('koikoi_end', s.opponent.id, result);
  if (s.sceneId) game.resumeFlow(true);
}

/** @param {KoikoiSide} w */
const sideName = (w) => (w === 'p' ? 'player' : 'opponent');

/** The screen's rules events, passed on as emitters. @param {KoikoiEvent} e */
function event(e) {
  const opp = session.value?.opponent.id || '';
  if (e.type === 'sets') game.trigger('koikoi_set_made', sideName(e.who), e.sets, e.total, opp);
  else if (e.type === 'hand-end') {
    const totals = session.screen?.match.state.totals || { p: 0, a: 0 };
    game.trigger('koikoi_hand_end', {
      handNo: e.handNo,
      winner: sideName(e.winner),
      points: e.points,
      reason: e.reason,
      sets: e.sets,
      totals: { player: totals.p, opponent: totals.a },
    }, opp);
  }
}

/** @param {'play' | 'take' | 'set' | 'win' | 'lose'} key */
function sound(key) {
  const id = config()[`sound_${key}`];
  if (id && game.getData('sounds', true)?.has(id)) game.playSounds(id);
}

// The screen calls back into these (KoikoiScreen imports nothing from main.mjs).
session.hooks = { end, event, sound, coached: () => game.setState('koikoi_coached', true) };

/**
 * The two-cards badge before the label, like a fight's swords or a loot chest (css/koikoi.css).
 * @param {Choice} choice
 */
function markChoice(choice) {
  const label = choice.nameComputed;
  choice.nameComputed = computed(() =>
    `<span class="koikoi-badge"><span class="koikoi-icon"></span></span> ${label ? label.value : choice.name}`);
  choice.className = 'koikoi-choice';
}

// ── Action: koikoi ──
// {koikoi: "rival"} — play a match against that opponent
game.registerAction('koikoi', {
  help: 'Open a Koi-Koi match against an opponent; the lines after it play when the match ends.',
  value: OPPONENT,
  examples: ['{koikoi: "rival"}'],
  eventDelayed: true,
  /** @param {Choice} choice */
  choiceModifier(choice) {
    // A paragraph's {koikoi} rides the scene's synthetic Continue: locking that would park the scene.
    if (choice.id === 'delayed_action') return;
    if (unlockIds().length) choice.addRequirement(unlocked, unlockHint);
    markChoice(choice);
  },
  /** @param {string} value */
  action(value) {
    const inScene = !!game.getCurrentSceneId();
    // Held now, not once the screen opens: start() resolves after this click's moves would have run.
    if (inScene) game.holdFlow();
    start({ opponent: String(value ?? '').trim(), resume: true }).then((opened) => {
      if (opened) return;
      // A match that cannot open must not leave the scene parked on it: say why and go on.
      if (refusal) game.showNotification(refusal);
      if (inScene) game.resumeFlow(true);
    });
  },
});

// ── Conditions ──
game.registerCondition('_koikoi_won', (/** @type {string} */ opp) => getRecord(String(opp ?? '').trim()).last === 'won', {
  help: 'Whether the player won the last Koi-Koi match against this opponent.',
  args: [OPPONENT],
  examples: ['_koikoi_won(rival) = true'],
});
game.registerCondition('_koikoi_wins', (/** @type {string} */ opp) => getRecord(String(opp ?? '').trim()).won, {
  help: 'How many Koi-Koi matches the player has won against this opponent.',
  args: [OPPONENT],
  examples: ['_koikoi_wins(rival) >= 1'],
});

// ── Service ──
/** @type {KoikoiService} */
const service = {
  start,
  isActive: () => !!session.value,
  stop: () => session.screen?.leave(),
  getRecord,
  getRecords: () => ({ ...records() }),
  resetRecord: (id) => {
    if (!id) return game.setState('koikoi_records', {});
    const all = { ...records() };
    delete all[id];
    game.setState('koikoi_records', all);
  },
  getOpponent,
  getDeck,
  score: (pile, deckId) => {
    const d = getDeck(deckId);
    return createScorer(d.cards, d.sets)(pile);
  },
  checkDeck: (id) => {
    const d = getDeck(id);
    return d.deck ? deckProblems(d.deck, d.cards, d.sets) : [`no deck "${id || defaultDeckId()}"`];
  },
};
game.registerService('koikoi', service);
