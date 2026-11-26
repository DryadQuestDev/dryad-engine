/// <reference path="./dtypes.d.ts" />

// Reading the plugin's tabs: shared by main.mjs, the screen and the debug tab.

import { DEFAULT_RULES } from './koikoi-rules.mjs';

const { game } = window.engine;

export const num = (/** @type {unknown} */ v, fallback = 0) => (v === '' || v == null || isNaN(Number(v)) ? fallback : Number(v));

/** @returns {KoikoiConfig} */
export function config() {
  try {
    return game.getData('plugins_data/koikoi/config') || {};
  } catch (e) {
    return {};
  }
}

/** @param {string} tab @returns {any[]} */
export function rows(tab) {
  try {
    return [...(game.getData(`plugins_data/koikoi/${tab}`, true)?.values() || [])];
  } catch (e) {
    return [];
  }
}

/** @param {string} id @returns {KoikoiOpponent | null} */
export function getOpponent(id) {
  try {
    return game.getData('plugins_data/koikoi/opponents', true)?.get(id) || null;
  } catch (e) {
    return null;
  }
}

/** The Config tab's deck id, else the plugin's flower cards. */
export function defaultDeckId() {
  return config().deck || 'hanafuda';
}

/** A deck with its cards and sets. @param {string} [id] unset = the Config tab's */
export function getDeck(id) {
  const deckId = id || defaultDeckId();
  let deck = null;
  try {
    deck = game.getData('plugins_data/koikoi/decks', true)?.get(deckId) || null;
  } catch (e) { /* no decks */ }
  return {
    deck: /** @type {KoikoiDeck | null} */ (deck),
    cards: /** @type {KoikoiCard[]} */ (rows('cards').filter((c) => c.deck === deckId)),
    sets: /** @type {KoikoiSet[]} */ (rows('sets').filter((s) => s.deck === deckId)),
  };
}

/** The rules a match plays by, from the Config tab. @returns {KoikoiRules} */
export function rules() {
  const c = config();
  return {
    handsPerMatch: Math.max(1, Math.round(num(c.hands_per_match, DEFAULT_RULES.handsPerMatch))),
    continueRule: c.continue_rule === 'once_per_hand' ? 'once_per_hand' : 'every_new_set',
    doubleAt: num(c.double_at, DEFAULT_RULES.doubleAt),
    doubleAfterContinue: c.double_after_continue !== false,
    dealerPoint: num(c.dealer_point, DEFAULT_RULES.dealerPoint),
    dealtWins: c.dealt_wins !== false,
    dealtPoints: num(c.dealt_points, DEFAULT_RULES.dealtPoints),
  };
}

/** @param {KoikoiOpponent} opp */
function template(opp) {
  return opp?.character ? game.getData('character_templates', true)?.get(opp.character) : null;
}

/** The opponent's name at the table: her own, else her character's. @param {KoikoiOpponent} opp */
export function opponentName(opp) {
  if (!opp) return '';
  return opp.name || template(opp)?.traits?.name || opp.id;
}

/** The picture at the table: her image, else her character's face. @param {KoikoiOpponent} opp */
export function opponentImage(opp) {
  if (!opp) return '';
  return opp.image || template(opp)?.traits?.face_static || '';
}
