/// <reference path="./dtypes.d.ts" />

import { FishingScreen } from './components/FishingScreen.mjs';
import { session, setSession } from './fishing-session.mjs';
import { toPoints, area } from './fishing-geometry.mjs';
import './components/DebugFishing.mjs';

const { game } = window.engine;
const { computed } = window.engine.vue;

// ── Emitters ──
// Emitter: fishing_start
// Fired before the fishing screen opens.
// Args: (spot: string)
// Return false to keep the screen closed.
game.registerEmitter('fishing_start');
// Emitter: fish_hooked
// Fired when a fish takes the hook and the fight starts.
// Args: (itemId: string, spot: string)
// Informational – return values are ignored.
game.registerEmitter('fish_hooked');
// Emitter: fish_caught
// Fired when a fish is landed, before the item goes into the party bag.
// Args: (item: Item, spot: string)
// Return false to keep the item out of the bag (the catch still counts against the spot).
game.registerEmitter('fish_caught');
// Emitter: fish_lost
// Fired when a hooked fish gets away: the line snapped, it ran off, or the player stopped mid-fight.
// Args: (itemId: string, spot: string, reason: 'snap' | 'escape')
// Informational – return values are ignored.
game.registerEmitter('fish_lost');
// Emitter: fishing_end
// Fired after the fishing screen closes and the game state is restored, before a scene goes on.
// Args: (spot: string, result: FishingResult)
// Informational – return values are ignored.
game.registerEmitter('fishing_end');

// ── Saved state ──
// spot id → { stock, caught, lost }: the fish still in the spot (rolled from its pool on the first
// visit; one that gets away stays), the ones landed there and how many escapes there were. Absent = the
// spot was never fished.
game.registerState('fishing_spots', {});
// Item ids landed at least once, anywhere: a catch not in it shows New!
game.registerState('fishing_caught_kinds', []);
// True once the coached first fish played, so it coaches once per save.
game.registerState('fishing_coached', false);

game.addComponent({ id: 'fishing', slot: 'game_state', component: FishingScreen });

/** @type {RefSpec} */
const SPOT = { ref: 'plugins_data/fishing/spots', label: 'Fishing spot' };

/** @returns {FishingConfig} */
function config() {
  try {
    return game.getData('plugins_data/fishing/config') || {};
  } catch (e) {
    return {};
  }
}

/** @param {string} id @returns {FishingSpot | null} */
function getSpot(id) {
  try {
    return game.getData('plugins_data/fishing/spots', true)?.get(id) || null;
  } catch (e) {
    return null;
  }
}

/** @returns {Record<string, FishingSpotUse>} */
function spots() {
  return game.getState('fishing_spots') || {};
}

/** Fish the spot has left, or null when it was never fished (its pool is not rolled yet). @param {string} id */
function fishLeft(id) {
  const use = spots()[id];
  return use ? use.stock.length : null;
}

/** @param {string} id @param {FishingSpotUse} use */
function saveSpot(id, use) {
  game.setState('fishing_spots', { ...spots(), [id]: use });
}

/** How many fish a spot's pool rolls: between its own min and max, else the Config tab's, else 3 to 5. @param {FishingSpot} spot */
function fishCount(spot) {
  const c = config();
  const num = (/** @type {unknown} */ v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
  const min = Math.max(1, Math.round(num(spot.fish_min) ?? num(c.fish_min) ?? 3));
  const max = Math.max(min, Math.round(num(spot.fish_max) ?? num(c.fish_max) ?? 5));
  return min + Math.floor(Math.random() * (max - min + 1));
}

/**
 * The spot's fish, rolled once, shuffled. That roll is everything that swims there. The pool rolls in
 * weight mode, once per fish: each fish picks one row by its weight (a rarity tier, junk, one named
 * fish) and that row adds its count of items matching its filters. The bonus pool, if any, then rolls
 * once in chance mode on top: extras that are guaranteed (chance 100) or lucky.
 * @param {FishingSpot} spot
 * @returns {string[]}
 */
function rollStock(spot) {
  const ids = [];
  /** @param {ReturnType<Game['drawFromPool']>} draws */
  const add = (draws) => {
    for (const r of draws) for (let i = 0; i < r.quantity; i++) ids.push(r.id);
  };
  add(game.drawFromPool(spot.pool, { type: 'weight', draws: fishCount(spot) }));
  if (spot.bonus_pool) add(game.drawFromPool(spot.bonus_pool, { type: 'chance' }));
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

/**
 * Roll a spot's pool now if it was never fished, as its first visit does.
 * @param {string} id
 * @returns {string[] | null} the fish the spot has, or null for an unknown spot or one with no pool
 */
function rollSpot(id) {
  const use = spots()[id];
  if (use) return [...use.stock];
  const spot = getSpot(id);
  if (!spot?.pool) return null;
  const stock = rollStock(spot);
  // An empty roll is a broken pool: left unsaved so the spot rolls again once the pool is fixed.
  if (stock.length) saveSpot(id, { stock, caught: [], lost: 0 });
  return [...stock];
}

/** The items that count as a rod: [] when none is needed. Unset = the plugin's own. */
function rodIds() {
  const c = config();
  if (c.rod_required === false) return [];
  return c.rods?.length ? c.rods : ['fishing_rod'];
}

/** The items that count as bait, in the order they are used: [] when none is needed. */
function baitIds() {
  const c = config();
  if (c.bait_required === false) return [];
  return c.bait?.length ? c.bait : ['fishing_bait'];
}

/** @param {string} id */
function carried(id) {
  return game.getPartyInventory()?.getItemQuantity(id) ?? 0;
}

/** True when the party carries a rod, or none is needed. */
function hasRod() {
  const rods = rodIds();
  return !rods.length || rods.some((id) => carried(id) > 0);
}

/** Bait the party carries, all kinds together. */
function baitCount() {
  return baitIds().reduce((n, id) => n + carried(id), 0);
}

/** True when the party carries bait, or none is needed. */
function hasBait() {
  return !baitIds().length || baitCount() > 0;
}

/** Use up one bait, the first kind the party carries. @returns {boolean} false when there is none */
function useBait() {
  const bag = game.getPartyInventory();
  for (const id of baitIds()) {
    const item = bag?.getFirstItemById(id);
    if (!item) continue;
    bag.reduceItemQuantity(item, 1);
    if (session.value) session.value.baitUsed++;
    return true;
  }
  return false;
}

/** The icon of the bait the next cast uses, for the screen's counter. */
function baitImage() {
  const id = baitIds().find((b) => carried(b) > 0) || baitIds()[0];
  return id ? game.getData('item_templates', true)?.get(id)?.traits?.image || '' : '';
}

/** @param {string} url @returns {Promise<{ w: number, h: number }>} */
function imageSize(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error(`[fishing] cannot load ${url}`));
    img.src = url;
  });
}

/**
 * The background asset a spot is drawn on: its own, else the room's default asset, else the
 * dungeon's (the same fallback a battle uses).
 * @param {FishingSpot} spot
 */
function backgroundAsset(spot) {
  const assets = game.getData('assets', true);
  if (spot.background) return assets?.get(spot.background) || null;
  const dungeonId = game.getCurrentDungeonId();
  const roomId = game.getCurrentRoomId();
  if (dungeonId && roomId) {
    try {
      const id = game.getData(`dungeons/${dungeonId}/rooms`, true)?.get?.(roomId)?.default_assets?.[0];
      if (id) return assets?.get(id) || null;
    } catch (e) { /* no rooms */ }
  }
  if (dungeonId) {
    try {
      const id = game.getData(`dungeons/${dungeonId}/content_parsed`, true)?.get?.('_config_')?.params?.default_assets?.[0];
      if (id) return assets?.get(id) || null;
    } catch (e) { /* no parsed content */ }
  }
  return null;
}

/** @param {string} id @returns {FishingCatchEntry | null} */
function entryFor(id) {
  const tpl = game.getData('item_templates', true)?.get(id);
  if (!tpl) {
    console.error(`[fishing] no item "${id}"`);
    return null;
  }
  return { id, weight: 1, rarity: tpl.traits?.rarity || 'common', junk: !!tpl.traits?.fishing_junk };
}

/** Why the last start() did not open, as a locale key, or ''. */
let refusal = '';
/** @param {string} key */
function refuse(key) {
  refusal = key;
  return false;
}

/**
 * Open the fishing screen.
 * @param {FishingStartOptions} opts
 * @returns {Promise<boolean>} false when it did not open
 */
async function start(opts) {
  refusal = '';
  if (session.value) return false;
  const spot = getSpot(opts.spot);
  if (!spot) {
    console.error(`[fishing] no fishing spot "${opts.spot}"`);
    return false;
  }
  const polygon = toPoints(spot.water_area);
  if (polygon.length < 3 || area(polygon) <= 0) {
    console.error(`[fishing] spot "${spot.id}" has no water area: draw it in the Water Editor`);
    return false;
  }
  if (!spot.pool) {
    console.error(`[fishing] spot "${spot.id}" has no pool to draw its fish from`);
    return false;
  }
  if (fishLeft(spot.id) === 0) return false;
  if (!hasRod()) return refuse('fishing.need_rod');
  if (!hasBait()) return refuse('fishing.need_bait');
  if (!game.trigger('fishing_start', spot.id)) return false;

  const asset = backgroundAsset(spot);
  const url = asset?.file_image || '';
  let size = { w: 16, h: 9 };
  if (url) {
    game.setScreenLoading(true);
    try {
      size = await imageSize(url);
    } catch (e) {
      console.error(e);
    } finally {
      game.setScreenLoading(false);
    }
  }

  rollSpot(spot.id);
  const use = spots()[spot.id];
  if (!use) {
    console.warn(`[fishing] the pool "${spot.pool}" rolled no fish for spot "${spot.id}"`);
    return false;
  }
  const stock = use.stock.map(entryFor).filter(Boolean);
  const coach = !game.getState('fishing_coached') && config().coach_first_fish !== false;

  setSession({
    spot: spot.id,
    coach,
    polygon,
    background: url,
    imageWidth: size.w,
    imageHeight: size.h,
    stock,
    maxFish: use.stock.length + use.caught.length,
    bait: baitIds().length > 0,
    baitUsed: 0,
    caught: [],
    lost: 0,
    sceneId: opts.resume ? game.getCurrentSceneId() : null,
    prev: {
      disableSaves: game.getState('disable_saves'),
      blockInventory: game.getState('block_party_inventory'),
      hideEvents: game.getState('hide_events'),
      gameState: game.getState('game_state'),
    },
  });
  game.setState('disable_saves', true);
  game.setState('block_party_inventory', true);
  game.setState('hide_events', true);
  game.setState('game_state', 'fishing');
  return true;
}

/** A landed fish leaves its spot for the catch list; one that got away stays in the spot. */
function takeFish(spotId, id, landed) {
  const use = spotId && spots()[spotId];
  if (!use) return;
  if (!landed) {
    saveSpot(spotId, { ...use, lost: use.lost + 1 });
    return;
  }
  const stock = [...use.stock];
  const at = stock.indexOf(id);
  if (at >= 0) stock.splice(at, 1);
  saveSpot(spotId, { ...use, stock, caught: [...use.caught, id] });
}

/** Every fish landed at the session's spot, on this visit and before. */
function spotCaught() {
  const s = session.value;
  return (s && spots()[s.spot]?.caught) || [];
}

/** @param {string} id the item caught @returns {{ item: Item | null, isNew: boolean }} */
function land(id) {
  const s = session.value;
  if (s) s.caught.push(id);
  return landAt(s?.spot || '', id);
}

/** @param {string} spotId @param {string} id @returns {{ item: Item | null, isNew: boolean }} */
function landAt(spotId, id) {
  const kinds = game.getState('fishing_caught_kinds') || [];
  const isNew = !kinds.includes(id);
  if (isNew) game.setState('fishing_caught_kinds', [...kinds, id]);
  let item = null;
  try {
    item = game.createItem(id);
  } catch (e) {
    console.error(`[fishing] cannot create "${id}"`, e);
  }
  takeFish(spotId, id, true);
  if (!item) return { item: null, isNew };
  if (game.trigger('fish_caught', item, spotId)) {
    const bag = game.getPartyInventory();
    try {
      bag?.addItem(item, 1);
    } catch (e) {
      // a full bag never loses a fish the player landed
      bag?.addItem(item, 1, true);
    }
  }
  return { item, isNew };
}

/**
 * Land one fish of a spot with no fight, as if the player had reeled it in: it leaves the spot, fires
 * fish_caught and goes into the bag. With the screen open on that spot it leaves the water too.
 * A spot never fished rolls its pool first.
 * @param {string} spotId
 * @param {string} [itemId] which fish; unset = the next one in the spot
 * @returns {Item | null} the fish landed, or null when the spot has no such fish (or it is on the hook)
 */
function catchFish(spotId, itemId) {
  const stock = rollSpot(spotId);
  const id = itemId || stock?.[0];
  if (!id || !stock?.includes(id)) return null;
  const s = session.value;
  if (s && s.spot === spotId) {
    let item = null;
    const taken = session.screen?.take(id, () => {
      s.caught.push(id);
      item = landAt(spotId, id).item;
    });
    return taken ? item : null;
  }
  return landAt(spotId, id).item;
}

/** @param {string} id @param {'snap' | 'escape'} reason */
function lose(id, reason) {
  const s = session.value;
  if (s) s.lost++;
  takeFish(s?.spot || '', id, false);
  game.trigger('fish_lost', id, s?.spot || '', reason);
}

function hooked(id) {
  game.trigger('fish_hooked', id, session.value?.spot || '');
}

function coached() {
  game.setState('fishing_coached', true);
}

/** Close the screen, restore the game and let a scene that opened it go on. */
function end() {
  const s = session.value;
  if (!s) return;
  setSession(null);
  game.setState('disable_saves', s.prev.disableSaves);
  game.setState('block_party_inventory', s.prev.blockInventory);
  game.setState('game_state', s.prev.gameState);
  game.setState('hide_events', s.prev.hideEvents);
  /** @type {FishingResult} */
  const result = {
    caught: [...s.caught],
    lost: s.lost,
    fishLeft: fishLeft(s.spot) ?? 0,
    baitUsed: s.baitUsed,
  };
  game.trigger('fishing_end', s.spot, result);
  if (s.sceneId) game.resumeFlow(true);
}

// The screen calls back into these (FishingScreen imports nothing from main.mjs).
session.hooks = { land, lose, hooked, coached, end, hasBait, useBait, baitCount, baitImage, spotCaught };

/**
 * The fish-on-a-hook badge before the label, like a fight's swords or a loot chest (css/fishing.css).
 * @param {Choice} choice
 */
function markFishChoice(choice) {
  const label = choice.nameComputed;
  choice.nameComputed = computed(() =>
    `<span class="fishing-badge"><span class="fishing-icon"></span></span> ${label ? label.value : choice.name}`);
  choice.className = 'fishing-choice';
}

// ── Action: fish ──
// {fish: "village_pier"} — fish that spot; its fish are there once
game.registerAction('fish', {
  help: 'Open the fishing screen on a fishing spot; each spot gives its fish once.',
  value: SPOT,
  examples: ['{fish: "village_pier"}'],
  eventDelayed: true,
  /** @param {Choice} choice @param {string} value */
  choiceModifier(choice, value) {
    // A paragraph's {fish} rides the scene's synthetic Continue: locking or hiding that would park
    // the scene. The action itself says why it cannot open and moves the scene on.
    if (choice.id === 'delayed_action') return;
    const spot = String(value ?? '').trim();
    choice.addRequirement(hasRod, () => game.getLine('fishing.need_rod'));
    choice.addRequirement(hasBait, () => game.getLine('fishing.need_bait'));
    // A fished-out spot drops its choice; a spot never fished still has everything its pool rolls.
    const shown = choice.isVisible;
    choice.isVisible = computed(() => shown.value && fishLeft(spot) !== 0);
    markFishChoice(choice);
  },
  /** @param {string} value */
  action(value) {
    const inScene = !!game.getCurrentSceneId();
    // Held now, not once the screen opens: start() resolves after this click's moves would have run.
    if (inScene) game.holdFlow();
    start({ spot: String(value ?? '').trim(), resume: true }).then((opened) => {
      if (opened) return;
      // A paragraph's {fish} that cannot open (no rod or bait, the spot fished out) must not leave
      // the scene parked on it: say why, and go on as if the player had stopped fishing at once.
      if (refusal) game.showNotification(game.getLine(refusal));
      if (inScene) game.resumeFlow(true);
    });
  },
});

// ── Conditions ──
game.registerCondition('_fished', (/** @type {string} */ spot) => {
  return fishLeft(String(spot ?? '').trim()) === 0;
}, {
  help: 'Whether a fishing spot is fished out.',
  args: [SPOT],
  examples: ['_fished(village_pier) = true'],
});

// ── Service ──
game.registerService('fishing', {
  start,
  isActive: () => !!session.value,
  stop: () => session.screen?.leave(),
  getFishLeft: fishLeft,
  getSpots: () => ({ ...spots() }),
  rollSpot,
  catchFish,
  resetSpot: (spot) => {
    const all = { ...spots() };
    delete all[spot];
    game.setState('fishing_spots', all);
  },
  hasRod,
  hasBait,
  getBaitCount: baitCount,
  getSpot,
});
