/// <reference path="./types/vue.d.ts" />
/// <reference path="./types/@vueuse/core.d.ts" />
/// <reference path="./types/@floating-ui/vue.d.ts" />
/// <reference path="./types/gsap.d.ts" />
/// <reference path="./types/fast-copy.d.ts" />

// Import 3rd party types
import type * as VueTypes from './types/vue';
import type * as VueUseTypes from './types/@vueuse/core';
import type * as FloatingUiTypes from './types/@floating-ui/vue';
import type * as GsapTypes from './types/gsap';
import type * as FastCopyTypes from './types/fast-copy';

/**
 * Dryad Engine - Type Definitions for Devs
 *
 * This file provides TypeScript type definitions for the game engine API.
 * It enables IntelliSense, autocomplete, and type checking in VS Code for JavaScript files.
 *
 */

// ============================================
// Game API Types
// ============================================

/**
 * Core Engine Event Signatures
 *
 * These events are built into the engine and have fully typed callback parameters.
 * You can also register custom events using game.registerEmitter() - those will accept any parameters.
 *
 * Event callbacks can return:
 * - false: cancel the event; the listeners after this one are skipped
 * - anything else (true, undefined…): ignored; the next listener runs
 */
interface GameEvents {
  // Lifecycle & Save Events
  /** Triggered when the game finishes initialization (after all data is loaded) */
  game_initiated: () => boolean | void;
  /** Triggered when the game is being saved */
  game_save: (saveName: string) => boolean | void;
  /**
   * Triggered with the raw save JSON immediately before deserialization (`loadSave`).
   * Listeners may mutate `saveData` in place to migrate old-shape data — useful for
   * schema changes that the engine doesn't auto-handle. Return `false` to abort the load.
   *
   * @example
   * game.on('save_load_before', (saveData) => {
   *   if (saveData?.saveMeta?.engineVersion === '0.9.0') {
   *     // rewrite an old field shape on every character
   *     for (const id in saveData.characters || {}) {
   *       const c = saveData.characters[id];
   *       if (c?.oldField !== undefined) { c.newField = c.oldField; delete c.oldField; }
   *     }
   *   }
   * });
   */
  save_load_before: (saveData: any) => boolean | void;
  /**
   * Triggered inside the save-migration pass (`registerSaveMigration`), after every declared section
   * has synced and every `item_migrate` has fired, before the engine re-binds equip statuses and puts
   * resource pools back. Fires on an old save, or any load in dev mode — even when no migration is
   * registered. The place for whole-save repairs the generic pass can't express — states, stores, flags.
   * Character writes made here are not recorded in `coreWrites`: the hook runs again on every pass.
   *
   * @example
   * game.on('save_migrated', () => {
   *   const flags = game.getState('story_flags');
   *   if (flags.chapter >= 3 && !flags.met_smith) flags.met_smith = true;
   * });
   */
  save_migrated: () => boolean | void;
  /** Triggered when the game HTML mounts to the DOM */
  html_mount: () => boolean | void;

  // State Events
  /** Triggered when a state value changes */
  state_change: (stateId: string, newValue: any, oldValue: any) => boolean | void;
  /** Triggered when a game setting changes — through `setGameSetting` or the Game Settings menu.
   *  Muted during a save load, so a restored value never reads as a change (a Vue watch on
   *  `getGameSetting` would fire mid-load, on half-restored state). */
  game_setting_change: (key: string, newValue: any, oldValue: any) => boolean | void;

  // Dungeon Events
  /** Triggered when a dungeon is created */
  dungeon_create: (dungeon: any) => boolean | void;
  /** Triggered before a cross-dungeon entry, before any dungeon state mutates. Return false to abort the entry. Room-to-room movement fires room_enter_before instead. */
  dungeon_enter_before: (dungeonId: string, roomId: string) => boolean | void;
  /** Triggered when entering a dungeon */
  dungeon_enter_after: (dungeonId: string, roomId: string) => boolean | void;
  /** Triggered before entering a room. fromRoomId / fromDungeonId name where the player came from ('' on the first entry), across dungeons too. Return false to abort. On an entry into another dungeon it fires before the dungeon is switched, so a refusal leaves the player where they were. */
  room_enter_before: (roomId: string, dungeonId: string, fromRoomId: string, fromDungeonId: string) => boolean | void;
  /** Triggered after entering a room. fromRoomId / fromDungeonId name where the player came from ('' on the first entry). */
  room_enter_after: (roomId: string, dungeonId: string, fromRoomId: string, fromDungeonId: string) => boolean | void;
  /** Triggered when the player picks a room on a travel map or a room bar, after the room's own lock passed and before anything moves. `room` is "dungeon_id.room_id". Return false to refuse the travel. */
  travel_before: (room: string) => boolean | void;
  /** Triggered when a character standing in the room (its `location` is this room) is clicked while no scene is running. Return false to handle the click yourself: the scene of its `dialogue` trait does not play. */
  actor_click: (character: Character) => boolean | void;
  /** Triggered when an encounter is selected — clicked on the map / screen, or cycled to with the toolbar (props never fire). Return false to block the selection. */
  encounter_selected: (encounterId: string, dungeonId: string) => boolean | void;
  /** Triggered once when a hidden `{discover: "perception#6"}` encounter is revealed */
  encounter_discovered: (encounterId: string, dungeonId: string) => boolean | void;
  /** Triggered when a collectable encounter is collected. `itemSpec` is add_item grammar (e.g. `"berry#2"`) */
  encounter_collected: (encounterId: string, itemSpec: string, dungeonId: string) => boolean | void;
  /** Triggered during dungeon creation (so also on save load) for every collectable encounter with a
   *  `collect_pool`. A listener claims the request by setting `request.itemId` to an item template id;
   *  listeners must skip requests that already carry one. An unanswered request degrades the encounter
   *  to a plain one with a logged error. The experience plugin answers pool `"gather"` with a
   *  tier-weighted, environment-filtered roll locked per spot in the `gather_spots` state. */
  collectable_resolve: (request: { dungeonId: string, encounterId: string, pool: string, itemId: string | null }) => boolean | void;
  /** Triggered before a scene plays (gate — return false to block) */
  scene_play_before: (sceneId: string, dungeonId: string, isRootScene: boolean, anchor: string) => boolean | void;
  /** Triggered when a committed scene is about to run its paragraph actions (after gates/redirects,
   *  before the actions/assets). The place to stage default actors so they precede the scene's assets. */
  scene_play: (sceneId: string, dungeonId: string, isRootScene: boolean, anchor: string) => boolean | void;
  /** Triggered after a scene plays */
  scene_play_after: (sceneId: string, dungeonId: string, isRootScene: boolean, anchor: string) => boolean | void;
  /**
   * Triggered when an event is about to end, before the engine clears anything: its actors and assets
   * are still there to read. An event is the whole flow in the dialogue box, from the scene that opens it
   * through every paragraph and `{scene}` jump; `scene_play_*` fire per paragraph inside it.
   * Return false to cancel the exit — e.g. to play a close animation first and re-call
   * `game.exitEvent()` afterward. `skipEvents` is the flag the exit was requested with.
   * An event torn down another way, such as an `{enter}` from inside it, fires this too, but that
   * teardown cannot be cancelled. Give a listener that must not run for a cancelled exit a high order.
   */
  event_exit_before: (skipEvents: boolean) => boolean | void;
  /**
   * Triggered once an event has ended, however it ended (last click, `{exit}`, `{enter}`, a battle, a
   * replay closing), after the engine has cleared its stage. A replay closing is the exception: it
   * returns to the gallery with the stage still up. Cannot be cancelled. Every exit that fired
   * `event_exit_before` and was not cancelled gets exactly one of these. The place to undo state that
   * only lasts for the event: looks, poses, scene-only flags. `sceneId` is the paragraph that was on
   * screen (`''` when the exit had no event open).
   */
  event_exit_after: (sceneId: string) => boolean | void;
  /**
   * Triggered when the story is about to move on – right before the actions that move the flow
   * (`scene`, `exit`, `enter`, `battle`, `loot`…) run. A paragraph holds its own until the continue
   * click, so in a scene this is the moment the player leaves a paragraph; on the map, a choice or a
   * room's enter actions that move. A choice that moves nothing (only sets a flag) fires nothing.
   * `actions` holds the moving actions keyed by action id; any others in the same batch have already
   * run. Return false to hold the flow where it is – none of them run.
   *
   * @example
   * game.on('flow_advance_before', (actions) => {
   *   if (actions.battle && game.getCharacter('mc').getResource('health') <= 0) return false;
   * });
   */
  flow_advance_before: (actions: Record<string, any>) => boolean | void;
  /**
   * Triggered when a gallery replay is about to play its scene: the game is already saved for the
   * replay and `replay_mode` is on, so whatever a listener changes is undone when the player leaves
   * replay mode. The stage is already cleared. The place to put characters into the look the scene
   * expects. Not cancellable.
   */
  scene_replay_before: (sceneId: string, dungeonId: string) => boolean | void;
  /**
   * Triggered whenever the dialogue box has just been reset and nothing is playing: after an event ends
   * (right after `event_exit_after`) and on every map move between rooms, event or not. The place to
   * start a follow-up event. Not triggered when a replay closes.
   */
  event_idle: () => boolean | void;

  // Character Events
  /** Triggered when a character is created */
  character_create: (character: Character) => boolean | void;
  /** Triggered when a character's resource (HP, MP, etc.) changes */
  character_resource_change: (character: Character, statId: string, oldValue: number, newValue: number) => boolean | void;
  /** Triggered after a character's trait value changes through `setTrait` – the `{trait}` action and scripts alike.
   *  Not cancellable, and silent while a save loads or migrates. */
  character_trait_change: (character: Character, traitId: string, oldValue: any, newValue: any) => boolean | void;
  /** Triggered when a character is deleted */
  character_delete: (character: Character) => boolean | void;
  /** Triggered when a character joins the party */
  character_join_party: (character: Character) => boolean | void;
  /** Triggered when a character leaves the party */
  character_leave_party: (character: Character) => boolean | void;
  /** Triggered when a character's render layers are built. Listeners can reassign character.renderedLayers to filter layers. */
  character_render: (character: Character) => boolean | void;

  // Render Events
  /** Triggered when an asset is staged or updated. Listeners can modify asset properties before display. */
  asset_render: (asset: Asset) => boolean | void;
  /**
   * Triggered when a staged asset starts leaving the stage: its exit animation begins, or it is
   * dropped outright (`{asset: "!id"}`, `clear` / `false` / `reset`, a solo sweep, the scene ending,
   * a replaced stage). Once per exit. Not cancellable, not fired on load. The asset stays in
   * `game.getAssets()` while its exit animation plays; in a solo swap the incoming asset's
   * `asset_render` fires first, before it is added to `game.getAssets()`.
   */
  asset_exit: (asset: Asset) => boolean | void;
  /**
   * Triggered when a staged spine asset's animation passes an event key authored in the rig —
   * every loop pass, at the animation's playing speed. `data` carries the key's int/float/string values.
   * @example
   * game.on('spine_event', (asset, name) => {
   *   if (name === 'hit') game.playSounds(asset.meta?.hit_sound || 'impact');
   * });
   */
  spine_event: (asset: Asset, name: string, data: { int: number; float: number; string: string }) => boolean | void;
  /**
   * Triggered while an asset's image layers are built, on every render path — the staged
   * scene, the gallery, the fullscreen overlay, the editor preview. Listeners get a throwaway
   * copy and may filter/reorder `asset.layers`, or swap an entry for `{ file, classes }` to
   * add css classes to one plate. Must be PURE: it runs inside a computed, so writing
   * reactive state risks a render loop, and the copy is never staged or saved.
   */
  asset_resolve: (asset: Asset) => boolean | void;
  /**
   * Triggered once, the first time the gallery shows an asset, with a throwaway copy and the
   * skins and animations the player has seen on it. The gallery never stages an asset, so a look
   * `asset_render` gives it in a scene never reaches the gallery: set the starting look here
   * (`skins`, `animation`, `slot_colors`). The gallery's pickers show it as selected, and the
   * player's own picks replace it.
   * @example
   * game.on('gallery_asset_preview', (asset, seen) => {
   *   if (!asset.tags?.includes('hero')) return;
   *   asset.skins = ['default', 'hair/hair' + game.getCharacter('hero')?.getAttribute('hairstyle')];
   *   const outfit = seen.skins.find((s) => s.startsWith('outfit/'));
   *   if (outfit) asset.skins.push(outfit);
   * });
   */
  gallery_asset_preview: (asset: Asset, seen: { skins: string[]; animations: string[] }) => boolean | void;

  // Item Events
  /** Triggered when an item is created */
  item_create: (item: Item) => boolean | void;
  /**
   * Triggered for every inventory item the save-migration pass visits, right after its template-owned
   * fields were reset (per the declared scopes), with a copy of its template. Saved items are
   * deserialized, so `item_create` never fires for them on load — whatever a listener derived per
   * INSTANCE at creation (level scaling, a runtime-added choice) is put back here.
   *
   * @example
   * game.on('item_migrate', (item) => {
   *   if (item.traits.engraved && !item.choices.includes('read_engraving')) item.choices.push('read_engraving');
   * });
   */
  item_migrate: (item: Item, template: any) => boolean | void;
  /**
   * Fired for every status the save-migration pass recreates from its definition (the `statuses`
   * section), before the fresh copy is added back, with the instance it replaces. Put back what was
   * derived per instance when the status was applied — `previous` is discarded once this returns.
   * @example
   * game.on('status_migrate', (character, status, previous) => {
   *   if (previous.meta?.item_level) status.meta = { ...status.meta, item_level: previous.meta.item_level };
   * });
   */
  status_migrate: (character: Character, status: Status, previous: Status) => boolean | void;
  /** Triggered before an item is discarded via the `discard_item` action (return false to cancel) */
  item_discard_before: (item: Item, character: Character) => boolean | void;
  /**
   * Triggered to decide whether a discard affordance renders for an item — the item card's Drop
   * choice and the experience plugin's reward-panel trash button both ask. Return false to hide it.
   * This is the GAME's veto for its own protected kinds; the engine's own rules (equipped gear,
   * quest rarity, the `no_discard` trait) live in `item.isDiscardable()`, which those UIs check alongside it.
   * Pure predicate: it runs on every render, so listeners must only return, never act.
   */
  item_discard_render: (item: Item, character?: Character) => boolean | void;
  /**
   * Fired whenever the engine works out the stats an item grants (`game.getItemStats()`): when it
   * is equipped, on its item card, and for both sides of a comparison. `stats` is a COPY of the
   * item's own stats: rewrite it to make them depend on where the item sits. `slot` and `character`
   * are where it sits (or would sit), both null for a loose item.
   * Pure: it runs on every render, so listeners may only edit the copy.
   */
  item_stats: (item: Item, stats: Record<string, number>, slot: ItemSlot | null, character: Character | null) => boolean | void;
  /** Triggered before an item is equipped (return false to cancel) */
  item_equip_before: (item: Item, character: Character) => boolean | void;
  /** Triggered after an item is equipped */
  item_equip_after: (item: Item, character: Character) => boolean | void;
  /** Triggered before an item is unequipped (return false to cancel) */
  item_unequip_before: (item: Item, character: Character) => boolean | void;
  /** Triggered after an item is unequipped */
  item_unequip_after: (item: Item, character: Character) => boolean | void;
  /** Triggered before an item is consumed (return false to cancel) */
  item_consume_before: (item: Item, character: Character) => boolean | void;
  /** Triggered after an item is consumed */
  item_consume_after: (item: Item, character: Character) => boolean | void;

  // Inventory Events
  /** Triggered when an exchange window opens; `mode` says whether it is a loot or a trade window */
  inventory_open: (inventory: Inventory, mode: 'loot' | 'trade') => boolean | void;
  /** Triggered when an inventory is closed */
  inventory_close: (inventory: Inventory) => boolean | void;
  /** Triggered when inventory changes are applied */
  inventory_apply: (inventory: Inventory) => boolean | void;
  /** Triggered when items are transferred between inventories */
  inventory_transfer: (inventory: Inventory, targetInventory: Inventory, item: Item, quantity: number, isTrade: boolean) => boolean | void;
  /** Triggered after items moved between inventories — post-mutation counterpart of inventory_transfer; `item` is the live target-side stack (possibly a pre-existing stack the transfer merged into). Informational. */
  inventory_transfer_after: (inventory: Inventory, targetInventory: Inventory, item: Item, quantity: number, isTrade: boolean) => boolean | void;
  /** Triggered after a trade moved currency in or out of an inventory (negative delta = paid, positive = received). Fires once per currency id, only for genuine is_currency templates. Informational. */
  currency_change: (inventory: Inventory, currencyId: string, delta: number) => boolean | void;
  /** Triggered after a recipe was crafted — inputs consumed, outputs added. Informational. */
  inventory_craft: (inventory: Inventory, recipe: any) => boolean | void;
  /** Triggered after a quest log line landed (deduped — repeats of the same log don't fire). Informational. */
  quest_updated: (questId: string, goalId: string, result: { isNewQuest: boolean, wasQuestCompleted: boolean, isQuestCompletedNow: boolean, questTitle: string }, dungeonId: string) => boolean | void;
  /** Triggered when an achievement's progress reaches its target. The engine scores the points and shows the notification; grant any in-game reward from a listener. Informational. */
  accolade_completed: (accoladeId: string, points: number) => boolean | void;

  // Trade & Recipe Events
  /** Triggered when a trade is initiated */
  trade_init: (traderInventory: Inventory, item: Item) => boolean | void;
  /** Triggered when a recipe is learned */
  recipe_learned: (recipeId: string) => boolean | void;
  /** Triggered once per save when an item is discovered (recipe learned from its scroll, book read
   *  to the last page, painting viewed). Drives the item-card check mark. */
  item_discovered: (itemId: string) => boolean | void;
  /** Triggered when a key item was auto-used on a locked room or inventory. targetId is
   *  "dungeonId.roomId" for rooms, the inventory id for chests. Informational — the unlock already happened. */
  key_used: (keyItemId: string, targetId: string) => boolean | void;

  // Skill Events
  /** Triggered when a skill is learned */
  skill_learned: (skillTreeId: string, skillId: string, level: number) => boolean | void;
  /** Triggered when a skill is unlearned */
  skill_unlearned: (skillTreeId: string, skillId: string) => boolean | void;

  // Status Events
  /**
   * Fired while a status card shows a status that is NOT applied — a `[[status:id]]` link in an item's
   * text, an item's consume list — with a COPY of the status template's stats and what the card was
   * opened from (`context.item`). Rewrite the copy to show the numbers the player will actually get.
   * Pure: it runs on every render, so listeners may only edit the copy.
   */
  status_preview: (statusId: string, stats: Record<string, number>, context: { item?: Item; character?: Character }) => boolean | void;
}

// ============================================
// Component & Action Types
// ============================================

/**
 * CustomComponent - Configuration for registering UI components in slots.
 *
 * @example
 * game.addComponent({
 *   id: 'combat-ui',
 *   slot: 'state',
 *   component: CombatComponent,
 *   order: 1
 * });
 */
interface CustomComponent {
  /** Unique identifier for this component */
  id: string;
  /** Slot where the component will be rendered */
  slot: string;
  /** The Vue component to render */
  component: any;
  /**
   * Optional tab title (components with titles render as tabs). Resolved at render time as a
   * locale key - the game's own locale first, then the engine's - so a title given as a key
   * follows a language switch. Text that matches no key is shown as written. The debug panel is
   * the exception: it renders `title` verbatim, since it never ships to a player.
   */
  title?: string;
  /** Render order (lower numbers render first) */
  order?: number;
  /** Optional props to pass to the component, e.g. { layout: 'row' } */
  props?: Record<string, any>;
  /** Popup slot only: backdrop behind the popup. Omit = default dim, false = none, or a CSS color (e.g. 'rgba(0,0,0,0.3)'). */
  mask?: string | boolean;
}

/**
 * ActionObject - Configuration for registered actions.
 *
 * @example
 * game.registerAction('heal_party', {
 *   action: (amount) => {
 *     game.getParty().forEach(c => c.addResource('health', amount));
 *   },
 *   delayed: true
 * });
 */
interface ActionObject {
  /** The function to execute when the action is triggered */
  action?: Function;
  /** If provided, modifies choices that reference this action's ID in their params */
  choiceModifier?: Function;
  /** If true, action runs on game load (save restoration) */
  onGameLoad?: boolean;
  /** If true, action is deferred until after the current event/scene transition */
  eventDelayed?: boolean;
  /**
   * Moves the story (scene, enter, exit, battle…). Among a click's delayed actions these run
   * last, and wait while a window opened by one of the others holds the flow (game.holdFlow()).
   */
  movesFlow?: boolean;
  /**
   * Runs before the paragraph renders and before ANY of its actions fire.
   * Return a scene id to abort the paragraph — its prose is never shown, its sibling
   * actions never run, and the reader jumps to that scene instead. Return false or
   * undefined to let the paragraph proceed normally.
   *
   * Gates only run in scene paragraphs. A gated action placed on a choice is dispatched
   * through `action` like any other and aborts nothing.
   *
   * @example
   * // A stat check: pass and the paragraph plays out; fail and the reader is sent to
   * // the next block in the same row instead ("shift:1"), never seeing this paragraph.
   * game.registerAction('check', {
   *   gate: (spec, ctx) => {
   *     const mc = game.getCharacter('mc');
   *     if (mc.getStat('strength') >= 6) return false;      // pass — carry on
   *     return game.resolveSceneId('shift:1').sceneId;      // fail — go to the next block
   *   }
   * });
   */
  gate?: (value: any, ctx: GateContext) => string | false | null | undefined;
  /**
   * One line the editor shows beside the action's name. Without it, the comment right above the
   * registerAction call is used.
   */
  help?: string;
  /**
   * What the action's value is. The content editor checks and completes `{id: …}` from it: an id
   * that is not in its data file gets a "did you mean" fix. Write it as a literal (or a `const`):
   * the editor reads scripts without running them. Omit it to leave the value unchecked.
   * @example
   * game.registerAction('battle', {
   *   help: 'Start a battle by id.',
   *   value: { ref: 'plugins_data/my_plugin/battles', label: 'Battle' },
   *   action: (id) => startBattle(id),
   * });
   */
  value?: ValueSpec;
  /**
   * Ways to write the action, as content would. The editor shows them beside the help line.
   * @example
   * examples: ['{battle: "goblin_camp"}', '{battle: {battleId: "ambush", allies: ["scout"]}}']
   */
  examples?: string[];
}

/**
 * What an action's value (or a condition's / placeholder's argument) is, for the content editor.
 * - `'any'` (not checked), `'text'`, `'number'`, `'boolean'`
 * - `'condition'` — the condition grammar: `flag = 1, _cond(x) > 2`
 * - `'scene'` — a scene id, `&anchor`, `next` or `shift:N`; the editor shows each one as a link to its scene
 * - a {@link RefSpec} for an id, or a list / pair / ops / targeted / oneOf / fields shape
 * @example
 * value: { list: { ref: 'item_templates' } }                     // "sword, potion"
 * value: { pair: [{ ref: 'character' }, { ref: 'item_slots' }] } // "alice->ring"
 * value: { words: ['left', 'right', 'both'] }                     // one of these words, checked
 * value: { ops: { target: { ref: 'character' }, key: { ref: 'character_stats' } } } // "alice.brawn += 2"
 * value: { oneOf: [{ ref: 'records' }, { fields: { id: { ref: 'records' } } }] }     // "x" or { id: "x" }
 */
type ValueSpec =
  | 'any' | 'text' | 'number' | 'boolean' | 'condition' | 'scene'
  | RefSpec
  | { words: string[] }
  | { list: ValueSpec; words?: string[]; prefix?: string }
  | { pair: [ValueSpec, ValueSpec]; sep?: string; optional?: boolean }
  | { ops: { target?: ValueSpec; key?: ValueSpec; typed?: Record<string, ValueSpec>; value?: ValueSpec | 'of' } }
  | { targeted: ValueSpec; target?: ValueSpec; bareRemove?: boolean }
  | { oneOf: ValueSpec[] }
  | { fields: Record<string, ValueSpec> };

/**
 * An id. `ref` names where the ids live: a game data file (`'assets'`, `'item_templates'`,
 * `'plugins_data/my_plugin/battles'`), or `'character'`, `'character_template'`, `'room'`
 * (`room` or `dungeon.room`), `'dungeon'`, `'flag'`, `'state'`, `'quest_log'`, `'attribute'`.
 */
interface RefSpec {
  ref: string;
  /** How messages name the id, e.g. `'Battle'`. */
  label?: string;
  /** Words accepted instead of an id, e.g. `['false', 'clear']`. */
  words?: string[];
  /** A leading `!` (remove) is allowed; the id after it is checked. */
  remove?: boolean;
  /** A leading `!` stops it; what follows is not an id. */
  stop?: boolean;
  /** A literal the id must start with, e.g. `'^'`. */
  prefix?: string;
  /** A `#N` count may follow the id. */
  count?: boolean;
  /** A `(key = value)` tail may follow; a list names its keys, so typos are reported. */
  props?: true | string[];
  /** A value with a `/` is a file path, not an id. */
  paths?: boolean;
  /** Only the part before the first `.` is the id. */
  root?: boolean;
  /** An unknown id stops the game with an error (reported as an error, not a warning). */
  fatal?: boolean;
  /** An unknown id is fine when the `(…)` tail sets one of these keys. */
  newWith?: string[];
}

/** Help and arguments of a condition or placeholder, for the content editor. */
interface CallInfo {
  /** One line the editor shows beside the name; defaults to the comment above the call. */
  help?: string;
  /** What each `(…)` argument is, in order. */
  args?: ValueSpec[];
  /** Ways to write it, e.g. `_won(goblin_camp) = 1` or `|stat(strength)|`. */
  examples?: string[];
}

/** Context handed to an {@link ActionObject.gate} — the paragraph being gated. */
interface GateContext {
  /** Full id of the paragraph the gate is deciding on, e.g. `#room.scene.1.1.1` */
  sceneId: string;
  /** Dungeon the paragraph belongs to */
  dungeonId: string;
}

/**
 * Asset - A visual element displayed in the scene.
 * Assets can be images, videos, or Spine animations.
 *
 * @example
 * game.on('asset_render', (asset) => {
 *   if (asset.id === 'hero') {
 *     asset.x = 50; // Modify position before render (percentage)
 *   }
 * });
 */
interface Asset {
  /** Unique identifier for this asset instance */
  uid: string;
  /** Asset template ID */
  id: string;
  /** Type of asset: 'image', 'video', or 'spine' */
  type: 'image' | 'video' | 'spine';
  /** Path to image file (for image type) */
  file_image?: string;
  /**
   * Extra image plates stacked on top of `file_image`, in order (image type). Every plate
   * shares the asset's fit mode, position, scale, opacity and filters, so author them
   * pre-registered at the same canvas size. An `asset_resolve` listener may filter this list
   * or replace an entry with an object to say more about one plate:
   *
   * - `classes` — css classes for that plate alone, e.g. a recolor.
   * - `fade` — crossfade the plate as it comes and goes instead of appearing on one frame.
   *   Only for a plate that ADDS to a finished picture, like an overlay on transparency. A
   *   plate that is one of several mutually exclusive options must not set it: fading between
   *   two of them leaves both in the stack, and whatever they cover shows through the pair for
   *   the length of the fade. Alternatives swap on a single frame, which is the default. Keep
   *   fading plates at the top of the stack.
   */
  layers?: (string | { file: string; classes?: string; fade?: boolean })[];
  /** Path to video file (for video type) */
  file_video?: string;
  /** Tags for categorizing and filtering */
  tags?: string[];
  /** Custom fields defined in the Asset Meta editor tab, read by game or plugin scripts */
  meta?: Record<string, any>;
  /** How the asset fits within its container */
  fit_mode?: 'cover' | 'contain' | 'fill' | 'scale-down' | 'none';
  /** X position as percentage (0-100) */
  x: number;
  /** Y position as percentage (0-100) */
  y: number;
  /** Z-index for layering (higher = on top) */
  z: number;
  /** Uniform scale factor (1.0 = original size) */
  scale?: number;
  /** Horizontal scale factor */
  xscale?: number;
  /** Vertical scale factor */
  yscale?: number;
  /** Rotation angle in degrees */
  rotation?: number;
  /** Opacity (0.0 = transparent, 1.0 = opaque) */
  alpha?: number;
  /** Blur amount in pixels */
  blur?: number;
  /** Brightness multiplier (1 = as authored) */
  brightness?: number;
  /** Contrast multiplier (1 = as authored) */
  contrast?: number;
  /** Saturation multiplier (1 = as authored, 0 = grayscale) */
  saturate?: number;
  /** Sepia tone (0 = none, 1 = full) */
  sepia?: number;
  /** Hue rotation in degrees (0 = as authored) */
  hue?: number;
  /** Seconds taken to glide to new values when an already-staged asset is re-staged with changes (default 0.5). 0 = snap. Covers position, scale, rotation, opacity and every filter. No effect on first staging. */
  tween?: number;
  /** Easing for the property glide (default 'power2.out') */
  tween_ease?: string;
  /** Enter transition effect */
  enter?: string;
  /** Enter transition duration in seconds */
  enter_duration?: number;
  /** Exit transition effect */
  exit?: string;
  /** Exit transition duration in seconds */
  exit_duration?: number;
  /** Idle/looping animation effect */
  idle?: string;
  /** Spine animation name (for spine type) */
  animation?: string;
  /** Spine skin names (for spine type) */
  skins?: string[];
  /** Whether to loop Spine animation */
  loop?: boolean;
  /** Runtime slot tints (spine type): RGB multipliers into the slot color (x brightness, may exceed 1 to re-brighten dark art, e.g. recolor red-based hair). Re-applied after skin changes. */
  slot_colors?: { slot: string; r?: number; g?: number; b?: number; alpha?: number; brightness?: number }[];
  /** Slot names whose attachment is cleared/hidden (spine type). */
  slot_remove?: string[];
  /** How the spine's 16:9 frame is fitted when the screen is not 16:9 (spine type).
   *  'contain' (default) letterboxes it and never shows anything outside the frame;
   *  'cover' grows it past the screen edges so it always fills, keeping the same left/right
   *  framing and cropping more off the top and bottom; 'full' matches the screen and reveals
   *  whatever the rig has outside its 16:9 composition. Identical on a 16:9 screen. */
  aspect_fit?: 'contain' | 'cover' | 'full';
}

/**
 * SceneContext - Opaque snapshot of the live scene state, returned by
 * game.captureSceneContext() and consumed by game.restoreSceneContext().
 * Hold it and pass it back — never build or mutate one yourself.
 */
interface SceneContext {
  /** Full id of the captured scene paragraph, or null if no scene was active */
  sceneId: string | null;
}

/** Resolved colour grade. Read from game.getGrade(); build one with game.setGrade() instead. */
interface SceneGrade {
  /** Brightness multiplier. 1 = unchanged */
  brightness: number;
  /** Saturation multiplier. 1 = unchanged, 0 = greyscale */
  saturate: number;
  /** Contrast multiplier. 1 = unchanged */
  contrast: number;
  /** Hue rotation in degrees. 0 = unchanged */
  hue: number;
  /** Tint red channel, 0-255 */
  r: number;
  /** Tint green channel, 0-255 */
  g: number;
  /** Tint blue channel, 0-255 */
  b: number;
  /** Tint opacity, 0-1 */
  tint_amount: number;
  /** Split toning: shadow colour (0-255 per channel) that dark tones lean toward */
  shadow_r: number;
  shadow_g: number;
  shadow_b: number;
  /** Split toning: how strongly dark tones lean toward the shadow colour, 0-1 */
  shadow_amount: number;
  /** Split toning: highlight colour (0-255 per channel) that bright tones lean toward. Also tints the light rays */
  highlight_r: number;
  highlight_g: number;
  highlight_b: number;
  /** Split toning: how strongly bright tones lean toward the highlight colour, 0-1 */
  highlight_amount: number;
  /** Sky gradient over scene backgrounds (soft-light): top, middle and bottom stops, 0-255 per channel. 128 grey = no change */
  sky_top_r: number;
  sky_top_g: number;
  sky_top_b: number;
  sky_mid_r: number;
  sky_mid_g: number;
  sky_mid_b: number;
  sky_bottom_r: number;
  sky_bottom_g: number;
  sky_bottom_b: number;
  /** Sky gradient opacity, 0-1 */
  sky_amount: number;
  /** Darkened edges over scene backgrounds, 0-1 */
  vignette: number;
  /** Animated light rays over scene backgrounds, 0-1 */
  rays: number;
  /** Light ray angle in degrees. 0 = vertical, negative leans the source to the left */
  rays_angle: number;
  /** Kaleidoscope over scene backgrounds, 0-1: rainbow wedges that recolour the plate's hues and keep its light */
  prism: number;
  /** Share of the grade characters take, 0-1 (default 0.5), so actors stay readable over the graded plate */
  actor_strength: number;
}

/** The active grade plus the crossfade length that produced it. */
interface SceneGradeState {
  grade: SceneGrade;
  /** Crossfade length in seconds. 0 = applied instantly */
  duration: number;
}

/** Object form accepted by game.setGrade(). Explicit fields override the preset. */
interface SceneGradeInput {
  /** Preset id — `night`, `sunlit`, `infernal`, `noir`, `none`… see ->dungeons.grades for the full table */
  preset?: string;
  /** Preset strength, 0-1. Default 1 */
  amount?: number;
  /** Crossfade length in seconds. Default 0.8 */
  duration?: number;
  brightness?: number;
  saturate?: number;
  contrast?: number;
  hue?: number;
  /** Tint colour as hex, e.g. '#16264f' */
  tint?: string;
  /** Tint opacity, 0-1 */
  tint_amount?: number;
  /** Split-toning shadow colour as hex */
  shadow?: string;
  shadow_amount?: number;
  /** Split-toning highlight colour as hex (also tints the light rays) */
  highlight?: string;
  highlight_amount?: number;
  /** Sky gradient stops as hex, over scene backgrounds only. '#808080' = no change */
  sky_top?: string;
  sky_mid?: string;
  sky_bottom?: string;
  sky_amount?: number;
  vignette?: number;
  rays?: number;
  rays_angle?: number;
  /** Kaleidoscope rainbow wedges over scene backgrounds, 0-1 */
  prism?: number;
  /** Share of the grade characters take, 0-1. Default 0.5 */
  actor_strength?: number;
}

/** Saved ambient particle layer. Read from game.getAmbient(). */
interface SceneAmbientState {
  /** Which particles drift over the scene backgrounds */
  kind: 'fireflies' | 'motes' | 'embers';
  /** Count multiplier. 1 = the kind's default */
  density: number;
}

/**
 * DungeonLine - A single line/scene entry in a dungeon.
 * Line IDs use prefixes: # (scenes), ~ (choices), @ (encounters), ! (encounter choices), $ (templates)
 */
interface DungeonLine {
  /** Line identifier with type prefix (e.g., "#room1.greetings.1.1.1", "$dungeon_name") */
  id: string;
  /** The content/text of the line */
  val: string;
  /** Optional parameters for the line */
  params?: Record<string, any>;
  /** Optional anchor point */
  anchor?: string;
}

/**
 * DungeonData - Runtime data for a dungeon instance.
 * Tracks visited rooms, events, flags, and other state.
 */
interface DungeonData {
  /** Set of visited room IDs */
  visitedRooms: Set<string>;
  /** Set of visible room IDs */
  visibleRooms: Set<string>;
  /** Set of visited event IDs */
  visitedEvents: Set<string>;
  /** Set of viewed event IDs */
  viewEvents: Set<string>;
  /** Set of visited inventory IDs */
  visitedInventories: Set<string>;
  /** Set of visited choice IDs */
  visitedChoices: Set<string>;
  /** Map of flag names to values */
  flags: Map<string, number>;
  /** Set a flag value */
  setFlag(id: string, value: number): void;
  /** Get a flag value (returns 0 if not set) */
  getFlag(id: string): number;
  /** Add to a flag value */
  addFlag(id: string, value: number): void;
  /** Remove a flag */
  removeFlag(id: string): boolean;
  /** Check if a room has been visited */
  isRoomVisited(roomId: string): boolean;
  /** Check if a room is visible */
  isRoomVisible(roomId: string): boolean;
  /** Check if an event has been visited */
  isEventVisited(eventId: string): boolean;
}

interface SaveOptions {
  /** Exclude from save list UI */
  hidden?: boolean;
  /** Bypass isSaveDisabled() check (for autosave) */
  forceSave?: boolean;
  /** Suppress "Game saved" notification toast */
  noNotification?: boolean;
}

/**
 * One save-migration section: `true` = the whole section, `false` = skip it entirely,
 * `{ only }` = the only ids to sync, `{ skip }` = ids to leave as the save has them.
 * Both lists can appear together — allowed ids are `only` minus `skip`.
 */
type MigrationScope = boolean | { only?: string[]; skip?: string[] };

/** Options for `game.registerSaveMigration()`. Every section it can touch has its own key. */
interface SaveMigrationOptions {
  /**
   * What the sections nobody names do. Omitted, every section syncs except `itemTraits`; `opt-out`
   * syncs `itemTraits` too; `opt-in` syncs only what a declaration turns on with `true` or `only`.
   * Only honored on the `_core` declaration.
   */
  mode?: 'opt-in' | 'opt-out';
  /** Stat ids. */
  stats?: MigrationScope;
  /** Trait ids. */
  traits?: MigrationScope;
  /** Attribute ids. */
  attributes?: MigrationScope;
  /** Ability ids. */
  abilities?: MigrationScope;
  /** Skin layer ids. */
  skinLayers?: MigrationScope;
  /** View ids (`_default` for the default view) — spine atlas/skeleton and their placement. */
  spine?: MigrationScope;
  /** View ids (`_default` for the default view) — static (non-spine) art_dx / art_dy / art_scale placement. */
  staticArt?: MigrationScope;
  /** Template item-slot ids. Backfills missing slots and repositions existing ones — never removes. */
  itemSlots?: MigrationScope;
  /** Skill tree ids. */
  skillTrees?: MigrationScope;
  /** Learned-skill (tree slot) ids. */
  learnedSkills?: MigrationScope;
  /** Status ids. */
  statuses?: MigrationScope;
  /** Item trait ids — reset every inventory item's traits to its template, purge stale ids. */
  itemTraits?: MigrationScope;
  /**
   * Item template ids — rebuild every other template-owned field of each inventory item from its
   * template: equip-status object, price, consume payloads, slots, category, tags, actions, choices.
   * Identity, quantity, the equipped flag and trade prices are the instance's own and never move.
   */
  items?: MigrationScope;
}

interface Game {
  /**
   * Will be set to false when a game is loaded from a save file.
   */
  isNewGame: boolean;

  // ============================================
  // Systems (Advanced Usage)
  // ============================================

  /** Core system - handles components, events, state, audio, stores */
  coreSystem: any;

  /** Dungeon system - handles dungeons, rooms, scenes, quests */
  dungeonSystem: any;

  /** Character system - handles characters, stats, party management */
  characterSystem: any;

  /** Item system - handles items, inventories, recipes, trading */
  itemSystem: any;

  /** Logic system - handles conditions, actions, placeholders */
  logicSystem: any;

  // ============================================
  // Game Lifecycle
  // ============================================

  /**
   * Create a unique ID.
   * @returns A unique string identifier
   */
  createUid(): string;

  /**
   * Save the current game state to IndexedDB.
   * @param saveName - Name of the save file
   * @param options - Optional save options (e.g., hidden to hide from save list)
   */
  saveGame(saveName: string, options?: SaveOptions): Promise<void>;

  /**
   * Save the current game state to a downloadable JSON file.
   * @param saveName - Name of the save file
   */
  saveGameToFile(saveName: string): void;

  /**
   * Load a saved game from IndexedDB.
   * @param saveName - Name of the save file to load
   */
  loadGame(saveName: string): void;

  /**
   * Check if saving is currently disabled.
   * Saving is disabled in replay mode or when disable_saves state is true.
   * @returns true if saving is disabled
   * @example
   * if (!game.isSaveDisabled()) {
   *   game.saveGame('checkpoint');
   * }
   */
  isSaveDisabled(): boolean;

  /**
   * Open the engine menu, optionally on a specific tab.
   * @param menuState - Tab to open: 'main' | 'saves' | 'engine_settings' | 'game_settings' (default 'main')
   * @example
   * game.openMenu('saves'); // open the menu directly on the save/load list
   */
  openMenu(menuState?: string): void;

  /**
   * Close the engine menu. Needed before opening a popup from a `menu-before` / `menu-after`
   * slot: the menu paints above the popup layer, so a popup opened from inside the menu stays
   * invisible until the menu closes.
   * @example
   * game.closeMenu();
   * game.openPopup('my_popup');
   */
  closeMenu(): void;

  /**
   * Returns the current game's manifest — includes id, name, author, version, description, etc.
   * Read-only; to edit the manifest, use the engine editor.
   * @example
   * const manifest = game.getManifest();
   * console.log(manifest.id, manifest.version);
   */
  getManifest(): { id: string; name?: string; author?: string; version?: string; description?: string;[key: string]: any };

  /**
   * Returns the current game's id. Shorthand for `getManifest().id`.
   * @example
   * fetch(`/api/games/${game.getId()}/status`);
   */
  getId(): string;

  /**
   * Returns the current game's manifest.version, or '0' if unset.
   */
  getGameVersion(): string;

  /**
   * Returns the current `(game + mods)` versions map — keyed by source id.
   * `_core` is the game itself; remaining keys are mod ids. Each entry is `{ name, version }`.
   * Mirrors the shape stamped into saves at `saveMeta.versions`.
   * @example
   * game.getVersions();
   * // {
   * //   _core: { name: 'My Game', version: '0.3.0' },
   * //   foo_mod: { name: 'Foo', version: '1.0.0' }
   * // }
   */
  getVersions(): Record<string, { name: string; version: string }>;

  /**
   * Returns the versions map stamped on the save that was just loaded, or `null` for a new game.
   * Each entry is `{ name, version }`.
   * @example
   * game.on('game_initiated', () => {
   *   const saved = game.getLoadedSaveVersions();
   *   const current = game.getVersions();
   *   // compare and react
   * });
   */
  getLoadedSaveVersions(): Record<string, { name: string; version: string }> | null;

  /**
   * Returns true if the loaded save was made on a previous `(game + mods)` version.
   * False for new games, or when the loaded save's versions match the current ones.
   * Useful for retroactive migration hooks in `game_initiated` listeners.
   * @example
   * game.on('game_initiated', () => {
   *   if (game.isOldSave()) {
   *     // run one-off retroactive setup
   *   }
   * });
   */
  isOldSave(): boolean;

  /**
   * Tune the save restoration pass. Without any declaration the engine already runs it on save load, right
   * before `game_initiated`, whenever the loaded save's `(gameVersion, mods)` signature differs from the
   * current one — in dev mode on every load, so template edits reach dev saves without a version bump. It
   * rebuilds every character from its template and replays what the game wrote on top (see
   * `Character.coreWrites`), and re-syncs every item's template-owned fields.
   *
   * Declare it once at script-load time (module top level, not inside a listener). Every section takes `true`
   * (sync the whole section), `false` (skip it), `{ only: [ids] }` or `{ skip: [ids] }`; when both lists appear
   * the allowed ids are `only` minus `skip`. A section nobody names follows `mode`: omitted, every section syncs
   * except `itemTraits`; `opt-out` syncs `itemTraits` too; `opt-in` syncs only what `true` or `only` turns on.
   *
   * The game registers as `_core`; mods and plugins register under their own id. The merge is restrictive, so
   * a mod can only make the pass do less: a `false` or a `skip` from any source always wins, `only` lists from
   * different sources union, `true` widens a section to every id, and `mode` is honored on `_core` alone.
   * A `skip` never turns a section on, and only the game's own `only` narrows a section the mode already
   * syncs. Registering the same source twice replaces its earlier declaration.
   *
   * What each section does:
   * - `stats`, `traits`, `attributes` — back to the template value with the game's writes replayed on top,
   *   purge ids that no longer exist. A skipped id keeps the save's value.
   * - `abilities`, `skinLayers` — the template's set plus what the game turned on, minus what it turned off
   *   (status- and item-granted entries live on their own statuses and re-accumulate on reevaluate).
   * - `spine`, `staticArt` — rebuild the core-status spine views and the static (non-spine) art_dx / art_dy /
   *   art_scale views from the template, keyed by view id (`_default` for the default view); per-view overrides
   *   from other statuses re-accumulate. A character can carry both — spine for one view, static art for another.
   * - `itemSlots` — backfill template slots the character is missing and reposition the ones that exist
   *   (x/y only; the slot's type and its equipped item are left alone). Never removes a slot.
   * - `skillTrees`, `learnedSkills` — backfill template trees, purge deleted ones, and rebuild learned-skill
   *   statuses from current definitions; levels are preserved, clamped to the new max.
   * - `statuses` — re-apply every held definition-backed status (stack counts preserved) so stat-grants
   *   pick up new definitions. Runtime statuses (item, plugin, hand-rolled) are always left alone.
   * - `itemTraits` — same reset/purge for every item in every inventory, keyed by trait id, so the
   *   traits an instance owns (charges, wear) can be skipped while the rest catch up.
   * - `items` — rebuild every other template-owned field of each inventory item from its template:
   *   equip-status object, price, consume payloads, slots, category, tags, actions, choices. Keyed by
   *   item template id. Identity, quantity, the equipped flag and trade prices never move.
   *
   * A saved item is a snapshot of its template at creation, and `item_create` does not fire on load, so
   * anything derived per instance at creation is gone after the reset. The pass fires `item_migrate(item,
   * template)` for every item it visits and `save_migrated` once at the end — plugins and games put their
   * derivations back there (the experience plugin re-applies level scaling from the stamped `item_level`).
   * Both fire before the engine re-binds every worn item's status from its status object and puts
   * resource pools back.
   *
   * Resource pools are never touched — snapshot at the start, restored verbatim at the end, so a stats
   * sync or a status reapply can't clamp or refill them. Characters whose template no longer exists are
   * skipped entirely.
   * @param source `_core` for the game itself, otherwise the mod or plugin id.
   * @example
   * // Item traits too, keeping what an item instance owns
   * game.registerSaveMigration('_core', {
   *   mode: 'opt-out',
   *   itemTraits: { skip: ['charges', 'durability'] },
   * });
   * @example
   * // Surgical: re-push art calibration from the editor, touch nothing else
   * game.registerSaveMigration('_core', {
   *   mode: 'opt-in',
   *   traits: { only: ['face_shift_x', 'face_shift_y', 'face_shift_scale'] },
   *   spine: true,
   *   staticArt: true,
   *   skinLayers: true,
   * });
   * @example
   * // A mod keeping its own trait out of the game's pass
   * game.registerSaveMigration('my_mod', {
   *   traits: { skip: ['mod_journal'] },
   * });
   */
  registerSaveMigration(source: string, options: SaveMigrationOptions): void;

  /**
   * Run a one-off migration pass from an explicit options object, ignoring every registered declaration.
   * Same sections, same guards (new game, version match, dev mode) as `registerSaveMigration()`.
   * Reach for it only when a pass has to run at a moment the engine's own — just before `game_initiated` —
   * doesn't cover.
   */
  runDefaultSaveMigration(options?: SaveMigrationOptions): void;

  /**
   * Go to the next paragraph, or end the event if there's none.
   * `instant` applies only to that fallback exit: it closes immediately instead of the graceful
   * actor fade-out. Pass true when the whole screen is already changing (e.g. battle end), so a
   * cast the player never saw doesn't linger through the close animation.
   */
  nextScene(instant?: boolean): void;

  /**
   * Keep the story on the current paragraph while a window the player must close is open (a
   * rewards popup, a shop, a mini-game). Call it from the delayed action that opens the window:
   * the moves clicked with it (`scene`, `enter`, `exit`, `battle`…) wait instead of playing under
   * it. Pair with resumeFlow() when the window closes. The hold is saved with the game.
   * @example
   * game.registerAction('shop', {
   *   eventDelayed: true,
   *   action: (id) => { game.openPopup('my_shop'); game.holdFlow(); },
   * });
   * // the shop's close button:
   * game.closePopup('my_shop');
   * game.resumeFlow();
   */
  holdFlow(): void;

  /**
   * The window that called holdFlow() closed: play the moves it held, or the next paragraph when
   * none were clicked with it. `instant` as in nextScene(). Also call it when the window refuses to
   * open (no key, no rod), so the story goes on.
   */
  resumeFlow(instant?: boolean): void;

  /**
   * End the current event (the whole flow in the dialogue box) and return to exploration. Runs a short graceful close
   * first — the dialogue fades out and staged actors leave with their slot exit
   * animations — then tears down.
   * @param skipEvents - If true, room events don't fire after the exit
   * @param instant - Skip the close animation and tear down immediately
   */
  exitEvent(skipEvents?: boolean, instant?: boolean): void;

  // ============================================
  // Event System
  // ============================================

  /**
   * Register a custom event emitter.
   * Allows external scripts to create their own event types.
   * @param name - Name of the event type to register
   * @example
   * game.registerEmitter("custom_event");
   * game.on("custom_event", () => console.log("Event fired!"));
   * game.trigger("custom_event");
   */
  registerEmitter(name: string): void;

  /**
   * Register a callback for a core engine event (with full type checking).
   * @param type - Event type (autocomplete available for core events)
   * @param callback - Function to call when event is triggered
   * @param order - Execution order (lower numbers run first, default: 0)
   * Return false to cancel the event (e.g. user input): the listeners after this one are skipped.
   * Any other return value is ignored, so returning early from a listener never affects the others.
   * @example
   * game.on("dungeon_enter_after", (dungeonId, roomId) => {
   *   console.log(`Entered dungeon: ${dungeonId}, room: ${roomId}`);
   * });
   */
  on<K extends keyof GameEvents>(type: K, callback: GameEvents[K], order?: number): void;
  /**
   * Register a callback for a custom event (flexible typing).
   * @param type - Custom event name
   * @param callback - Event callback with any parameters
   * @param order - Execution order (lower numbers run first, default: 0)
   * @example
   * game.registerEmitter("my_custom_event");
   * game.on("my_custom_event", (data) => {
   *   console.log("Custom event triggered", data);
   * });
   */
  on(type: string, callback: (...args: any[]) => boolean | void, order?: number): void;

  /**
   * Trigger an event, calling all registered callbacks in order.
   * @param type - Event type to trigger
   * @param args - Arguments to pass to event callbacks
   * @returns false if any callback returned false (stopped propagation), true otherwise
   * @example
   * game.trigger("dungeon_enter_after", "forest_dungeon", "entrance");
   */
  trigger<K extends keyof GameEvents>(type: K, ...args: Parameters<GameEvents[K]>): boolean;
  /**
   * Trigger a custom event (flexible typing).
   * @param type - Custom event name
   * @param args - Event arguments
   * @returns false if any callback cancelled, true otherwise
   */
  trigger(type: string, ...args: any[]): boolean;

  // ============================================
  // Component Registration
  // ============================================

  /**
   * Add a component to a slot. Components with a title are rendered as tabs,
   * components without a title are injected into the container.
   * If a component with the same id already exists, it will be replaced.
   *
   * @param component - Component configuration
   * @example
   * // Add a game state component
   * game.addComponent({
   *   id: 'combat',
   *   slot: 'state',
   *   component: CombatComponent
   * });
   *
   * @example
   * // Add a progression tab
   * game.addComponent({
   *   id: 'custom-skills',
   *   slot: 'progression-tabs',
   *   title: 'Skills',
   *   component: SkillsTab,
   *   order: 3
   * });
   *
   * @example
   * // Add a character sheet tab
   * game.addComponent({
   *   id: 'custom-talents',
   *   slot: 'character-tabs',
   *   title: 'Talents',
   *   component: TalentsTab,
   *   order: 2
   * });
   *
   * @example
   * // Inject a component into character face (no title)
   * game.addComponent({
   *   id: 'face-overlay',
   *   slot: 'character-face',
   *   component: CustomOverlay,
   *   order: 1
   * });
   *
   * @example
   * // A popup with no backdrop dimming (popup slot only)
   * game.addComponent({
   *   id: 'tutorial_hint',
   *   slot: 'popup',
   *   component: TutorialModal,
   *   mask: false // omit = default dim, false = none, or a CSS color
   * });
   */
  addComponent(component: CustomComponent): void;

  /**
   * Remove a component by id.
   * @param id - Component id to remove
   * @returns true if component was found and removed, false otherwise
   * @example
   * game.removeComponent('custom-skills');
   */
  removeComponent(id: string): boolean;

  /**
   * Clear all registered components from a slot.
   * @param slot - Slot to clear
   * @example
   * game.clearComponentSlot('debug-tabs');
   */
  clearComponentSlot(slot: string): void;

  /**
   * Register a reusable component to window.engine.components.
   * Allows plugins to share components with other plugins and game scripts.
   * @param name - Component name (used as key in window.engine.components)
   * @param component - The Vue component to register
   * @example
   * // In plugin main.mjs
   * const MyGrid = defineComponent({ ... });
   * game.registerComponent('MyGrid', MyGrid);
   *
   * // Other scripts can now use it
   * const { MyGrid } = window.engine.components;
   */
  registerComponent(name: string, component: any): void;

  /**
   * Get a registered component by name.
   * @param name - Component name
   * @returns The Vue component or undefined if not found
   * @example
   * const CharacterFace = game.getComponent('CharacterFace');
   */
  getComponent(name: string): any;

  // ============================================
  // Service Registry
  // ============================================

  /**
   * Register a named service for cross-script sharing.
   * Plugins use this to expose utilities to game scripts.
   * @example
   * game.registerService('my_service', { greet: (name) => `Hello ${name}` });
   */
  registerService(id: string, service: any): void;

  /**
   * Get a registered service by ID. Returns undefined if not found.
   * @example
   * const { greet } = game.getService('my_service');
   */
  getService(id: string): any;

  /**
   * Whether a plugin is installed (its plugin.json was loaded). Reliable at any plugin-script load
   * time regardless of plugin order — use it to gate optional cross-plugin wiring (listeners on
   * another plugin's emitters, components for another plugin's slots).
   * @example
   * if (game.hasPlugin('rpg_battler')) { game.on('battle_start', onBattle); }
   */
  hasPlugin(pluginId: string): boolean;

  // ============================================
  // State Management
  // ============================================

  /**
   * Register a new UI state with a default value.
   * States registered here are saved/loaded automatically.
   * @param key - State key (use snake_case)
   * @param defaultValue - Default value for the state
   * @throws Error if state is already registered
   * @example
   * game.registerState('custom_mode', false);
   * game.registerState('active_tab', 'skills');
   */
  registerState<T>(key: string, defaultValue: T): void;

  /**
   * Get the value of a registered UI state.
   * @param key - State key
   * @returns The state value
   * @throws Error with available states if key is not registered
   * @example
   * const mode = game.getState<string>('game_state');
   * const isVisible = game.getState<boolean>('show_character_list');
   */
  getState<T>(key: string): T;

  /**
   * Whether a state key has been registered. Use it before `getState` for a state a MOD owns —
   * `getState` throws on an unregistered key, so a base-game code path that reads a mod's state
   * must ask first.
   * @example
   * const on = game.hasState('mod_flag') && game.getState<boolean>('mod_flag');
   */
  hasState(key: string): boolean;

  /**
   * Set the value of a registered UI state.
   * @param key - State key
   * @param value - New value
   * @throws Error if state is not registered
   * @example
   * game.setState('game_state', 'exploration');
   * game.setState('show_character_list', true);
   */
  setState<T>(key: string, value: T): void;

  /**
   * Open one or more popups by their registered `popup`-slot component id.
   * Popups stack (rendered on top of each other); ids already open are ignored.
   * @example game.openPopup('my_popup');
   */
  openPopup(...ids: string[]): void;

  /**
   * Close one or more specific popups, leaving the rest of the stack open.
   * @example game.closePopup('my_popup');
   */
  closePopup(...ids: string[]): void;

  /** Close every open popup. */
  closeAllPopups(): void;

  /** The currently open popup ids, bottom-to-top (last = topmost). */
  getOpenPopups(): string[];

  /** Whether a given popup id is currently open. */
  isPopupOpen(id: string): boolean;

  /**
   * Get the type of the current dungeon.
   * @returns "map" | "screen" | "text" | "travel"
   */
  getDungeonType(): "map" | "screen" | "text" | "travel";

  /**
   * The currently loaded dungeon object (dungeons are built lazily — only the active one exists).
   * Exposes config-driven fields like `traits` — custom dungeon traits defined in the
   * dungeon_traits file (e.g. `level_group`).
   * @example
   * const group = game.getCurrentDungeon()?.traits?.level_group;
   */
  getCurrentDungeon(): { id: string; dungeon_type: string; traits: Record<string, any>; pooledInventories: { id: string; pool: string; type: 'loot' | 'trade' }[] } | null;

  /**
   * Get a flag value by ID.
   * @param id - Flag ID (can be "flagName" for current dungeon or "dungeonId.flagName" for specific dungeon)
   * @returns The flag value (number)
   * @example
   * const progress = game.getFlag('quest_progress');
   * const otherDungeonFlag = game.getFlag('forest.explored');
   */
  getFlag(id: string): number;

  /**
   * Set a flag value by ID.
   * @param id - Flag ID (can be "flagName" for current dungeon or "dungeonId.flagName" for specific dungeon)
   * @param value - The value to set
   * @example
   * game.setFlag('quest_progress', 2);
   * game.setFlag('forest.explored', 1);
   */
  setFlag(id: string, value: number): void;

  /**
   * Enter a dungeon room or dungeon.
   * @param val - Room ID (e.g., "room1") or dungeon.room (e.g., "forest.entrance")
   * @example
   * game.enter('tavern'); // Enter room in current dungeon
   * game.enter('forest.entrance'); // Enter specific dungeon and room
   * @returns false when the move was refused (a lock, a listener, an overweight bag): nothing has changed then.
   * An empty room of a travel dungeon (one that only leads to others) is never entered: the player goes on
   * to the room it leads to, or the travel map opens on it when it leads to several.
   * @example
   * if (!game.enter('town.market')) game.showNotification('The gate is shut.');
   */
  enter(val: string): boolean;

  /**
   * A room's name, picture, lock and where its travel map spot leads, for any dungeon, loaded or not.
   * `shown` is its `if`, `open` its `active`, `hint` its `active_hint` (set on the room's line in the content).
   * @param room - Room ID for the current dungeon, or dungeon.room
   * @example
   * const library = game.getRoom('school.library');
   * if (!library.open) game.showNotification(library.hint);
   */
  getRoom(room: string): RoomInfo;

  /**
   * Every room of a dungeon (the current one by default): id, name, picture, visited, lock.
   * @example
   * const unvisited = game.getRooms('town').filter((room) => room.shown && !room.visited);
   */
  getRooms(dungeonId?: string): RoomInfo[];

  /**
   * A travel dungeon's map as the player gets it: each spot, and the rooms listed under a spot that
   * leads to several. Hidden rooms are left out.
   */
  getTravelSpots(dungeonId?: string): TravelSpot[];

  /**
   * Open a travel dungeon's map over the game (the current dungeon's by default), optionally zoomed on one spot.
   * @returns false when that dungeon has no travel map or a scene is running
   * @example
   * game.openTravelMap();
   * game.openTravelMap('town', 'inn');
   */
  openTravelMap(dungeonId?: string, spotId?: string): boolean;

  /** Close the travel map. */
  closeTravelMap(): void;

  /** Whether a travel map is on screen. */
  isTravelMapOpen(): boolean;

  /**
   * Travel to a room the way a travel map does: the room's lock is asked, then the cancellable
   * `travel_before` emitter fires, then the player moves.
   * @param room - Room ID for the current dungeon, or dungeon.room
   * @returns false when the travel did not happen
   */
  travel(room: string): boolean;

  /**
   * The characters whose `location` trait is this room. Party members are left out.
   * @param room - Room ID for the current dungeon, or dungeon.room
   * @example
   * const here = game.getCharactersAt('school.great_hall');
   */
  getCharactersAt(room: string): Character[];

  /**
   * Start a conversation with a character: the first talk event waiting for them, or else the scene
   * their `dialogue` trait names.
   * @returns false when they have nothing to say
   */
  talkTo(character: Character | string): boolean;

  /**
   * The marks a room carries right now: its waiting events, and the marked choices and quest logs its encounters lead to.
   * `dim` means the room is shut or the choice is locked.
   * @param room - Room ID for the current dungeon, or dungeon.room
   */
  getRoomMarks(room: string): MarkHit[];

  /**
   * The marks of an encounter right now: the marked choices and the quest logs not in the journal it leads to.
   * `dim` means the choice that leads there is locked.
   * @param encounter - The encounter or its id (`room_id.encounter_id`)
   * @param dungeonId - Defaults to the current dungeon
   * @example
   * if (game.getEncounterMarks('3.old_well').some(m => m.id === 'quest')) { ... }
   */
  getEncounterMarks(encounter: { id: string } | string, dungeonId?: string): MarkHit[];

  /** The marks a character carries right now: a waiting marked talk event, and the marked choices and quest logs their conversation leads to. */
  getCharacterMarks(character: Character | string): MarkHit[];

  /** What a choice on screen shows in front of it: its own mark, or, with none, the quest marks of what it leads to. */
  getChoiceMarks(choice: Choice): MarkHit[];

  /**
   * Where a quest's next step is right now: the room, and what starts the step there (`event`: a room
   * event that fires on entering the room; `encounter`: an encounter to select; `character`: someone to
   * talk to). Found the way the quest marks are, so it points where the quest mark does; unlike the marks
   * it ignores an author's own mark, a `mark: false` log and the switch that hides quest marks.
   * Null when nothing reachable leads there.
   * @param quest `dungeon_id.quest_id`
   * @example
   * const step = game.findQuestStep('village.lost_ring');
   * if (step && game.travel(`${step.dungeonId}.${step.roomId}`) && step.kind === 'encounter') game.selectEncounter(step.id);
   */
  findQuestStep(quest: string): QuestStep | null;

  /**
   * Select an encounter of the room the player stands in, as clicking it does: its text and choices show,
   * and its own actions run. Returns false when the room has no such encounter or it is hidden.
   * @param encounterId `room_id.encounter_id`
   */
  selectEncounter(encounterId: string): boolean;

  /**
   * Where a character is, read from its `location` trait (`dungeon_id.room_id@slot`). Null when it has none.
   * @example
   * if (game.getCharacterLocation('mira')?.key === 'school.library') { ... }
   */
  getCharacterLocation(character: Character | string): CharacterLocation | null;

  /**
   * Id of the room the player is standing in. Null only before the first room loads.
   * @example
   * const here = game.getCurrentRoomId();
   */
  getCurrentRoomId(): string | null;

  /**
   * Id of the dungeon whose rooms the player is in — the player is always in one.
   * This does NOT change while a cross-dungeon scene plays (e.g. a shared scene from
   * a "global" dungeon): it is where the player physically stands, not where the
   * running scene's lines live. Null only before the first dungeon loads.
   * @example
   * const dungeon = game.getCurrentDungeonId();
   */
  getCurrentDungeonId(): string | null;

  /**
   * Id of the dungeon whose content is playing: the running scene's dungeon, else the one the
   * player stands in. A flag named without a dungeon (`visits`, not `dungeon2.visits`) belongs
   * to this dungeon.
   * @example
   * const owner = key.includes('.') ? key.split('.')[0] : game.getActiveDungeonId();
   */
  getActiveDungeonId(): string | null;

  /**
   * Advance every collected collectable's regrow countdown by `turns`, across all
   * dungeons, or only those `include` accepts. Countdowns that reach 0 are cleared — the
   * node becomes visible and collectable again; entries without regrow are untouched.
   * Called by time-system plugins (turn_system ticks each timeline's dungeons with that
   * timeline's time); the engine never ticks itself.
   * @example
   * game.on('turn_advanced', (_t, elapsed) => game.tickCollectables(elapsed));
   * game.tickCollectables(2, (dungeonId) => dungeonId !== 'dream_world');
   */
  tickCollectables(turns: number, include?: (dungeonId: string) => boolean): void;

  /**
   * Clear a collectable encounter's collected latch immediately — it regrows on the spot.
   * @example
   * game.uncollectEncounter('entry.berry_bush');
   */
  uncollectEncounter(encounterId: string, dungeonId?: string | null): void;

  /**
   * Has this collectable encounter been taken (and not yet regrown)?
   * @example
   * if (game.isEncounterCollected('entry.berry_bush')) { ... }
   */
  isEncounterCollected(encounterId: string, dungeonId?: string | null): boolean;

  /**
   * Re-run the `discover` checks on the current room, revealing any hidden encounter the party
   * now meets the threshold for. The engine scans on room entry and scene exit already — call
   * this after anything else that can move a stat while the player stands still.
   * @example
   * // a time plugin: waiting out a buff can uncover something
   * game.scanDiscoverableEncounters();
   */
  scanDiscoverableEncounters(): void;

  /**
   * Play a specific scene in a dungeon. Accepts shorthand that is resolved internally.
   * @param sceneId - The scene ID (shorthand like "room.scene" or full "#room.scene.1.1.1"), or null to exit
   * @param dungeonId - Optional dungeon ID (uses current dungeon if null)
   * @param options - Pass { root: false } to play as a cutaway: no root-scene staging (default dungeon/room assets, dungeon music, scene_play default actors)
   * @example
   * game.playScene('room1.greetings'); // Shorthand, resolved to #room1.greetings.1.1.1
   * game.playScene('room1.intro', 'forest_dungeon'); // With specific dungeon
   * game.playScene('&my_anchor'); // Jump to anchor
   * game.playScene(null); // End the current event
   */
  playScene(sceneId: string | null, dungeonId?: string | null, options?: { root?: boolean }): void;

  /**
   * The characters in the current scene: the staged actors (mid-exit ones included — they are
   * still on screen), followed by any `panel_actor` listed without art. Empty outside a scene.
   * @example
   * // hand back scene-only state when the scene closes: the cast is still on stage before the exit,
   * // and a high order keeps this out of an exit that another listener cancels
   * game.on('event_exit_before', () => {
   *   for (const actor of game.getActors()) actor.setAttribute('face', 'normal');
   * }, 9999);
   */
  getActors(): Character[];

  /**
   * Ask the player to click one of these characters: on stage, or in the portrait rail for somebody listed
   * with no body. A candidate glows while the pointer is over her, and a click on her starts no talk and opens no sheet.
   * Resolves with the character picked, or with null when the pick is cancelled. Escape cancels it. Nothing
   * else ends a pick by itself: cancel it when its moment has passed (the story moved on).
   * @param characterIds - Who may be picked.
   * @param tone - Adds the css class `actor-pick-<tone>` to every candidate; set `--actor-pick-color` on it
   * to color the glow.
   * @example
   * const ids = game.getActors().map(a => a.id);
   * const target = await game.pickActor(ids, 'spell');
   * if (target) target.addStatus(game.createStatus('charmed'));
   */
  pickActor(characterIds: string[], tone?: string): Promise<Character | null>;

  /** End a pending pickActor: its promise resolves with null. Safe to call when none is pending. */
  cancelActorPick(): void;

  /** Whether a pickActor is waiting for the player's click. Reactive. */
  isPickingActor(): boolean;

  /**
   * The points of the scene point layout in force ({inspect}), with where each sits on screen now in viewport
   * pixels: mapped through the layout's reference picture as drawn (fitted, zoomed, moved), or the scene view
   * when that picture isn't on stage. `choice` is the visible choice bound to the point ({point}) while its
   * marker shows on the menu up now. Empty with no layout in force.
   * @example
   * for (const p of game.getScenePoints()) console.log(p.id, p.x, p.y, p.character);
   */
  getScenePoints(): ScenePointInfo[];

  /**
   * A staged actor's on-screen box in viewport pixels: the character's 1:1 doll frame, the box the
   * face_shift_x / face_shift_y / face_shift_scale traits are measured in (mirror x when `mirrored`).
   * Null when the character isn't drawn. `hidden` while the body is staged but not shown (a scene point
   * layout's hide_actors fade, a plate that hides actors): the box is still there, nobody sees it.
   * @example
   * const r = game.getActorRect('alice');
   * if (r && !r.hidden) { const side = 14.2857 / (alice.getTrait('face_shift_scale') || 1); }
   */
  getActorRect(characterId: string): { left: number; top: number; width: number; height: number; mirrored: boolean; hidden: boolean } | null;

  /**
   * Instantly remove every staged actor — no exit animations, pending removals canceled.
   * @param keepExiting - Leave mid-exit actors alone: they finish their exit animations,
   * and a following scene re-staging the same character revives them in place (exit killed early)
   * @example
   * game.clearActors();       // full instant clear
   * game.clearActors(true);   // keep actors that are animating out
   */
  clearActors(keepExiting?: boolean): void;

  /**
   * Full id of the currently playing scene paragraph, or null when no scene is active.
   * @example
   * if (game.getCurrentSceneId() === null) { ... } // nothing playing
   */
  getCurrentSceneId(): string | null;

  /**
   * Snapshot the live scene state (current paragraph, text, choices, actors, assets, delayed
   * actions) so an interrupting scene can play and the interrupted one be put back afterward.
   * Treat the returned SceneContext as opaque — hold it and pass it to restoreSceneContext().
   * Used by battle systems for mid-battle cutaway scenes.
   * @example
   * const ctx = game.captureSceneContext();
   * game.playScene('1.battle_bark');
   * game.on('event_idle', () => game.restoreSceneContext(ctx));
   */
  captureSceneContext(): SceneContext;

  /**
   * Restore a context captured with captureSceneContext() WITHOUT replaying the paragraph —
   * no actions re-run, no enter animations. Safe to call synchronously from an `event_idle`
   * listener to hand control straight back to the interrupted scene.
   */
  restoreSceneContext(ctx: SceneContext): void;

  /**
   * Resolve a shorthand scene reference to a full scene ID and dungeon ID.
   * Useful when you need to resolve the scene before calling playScene, e.g., to validate or modify.
   * @param value - The scene reference (shorthand or full ID)
   * @returns Object with resolved sceneId and dungeonId (dungeonId is null if not specified in reference)
   * @example
   * // Resolve dungeon.room.scene format
   * const { sceneId, dungeonId } = game.resolveSceneId('factions.goblins.scouts');
   * // sceneId: '#goblins.scouts.1.1.1', dungeonId: 'factions'
   * game.playScene(sceneId, dungeonId);
   *
   * // Resolve room.scene format (uses current dungeon)
   * const resolved = game.resolveSceneId('tavern.greeting');
   * // sceneId: '#tavern.greeting.1.1.1', dungeonId: null
   *
   * // Resolve anchor format
   * const anchor = game.resolveSceneId('&my_anchor');
   * // Returns the scene ID where the anchor is defined
   */
  resolveSceneId(value: string): { sceneId: string | null, dungeonId: string | null };

  /**
   * Get the current dungeon ID.
   * @param dungeonId - Optional dungeon ID to return (uses current if null)
   * @returns The dungeon ID
   * @example
   * const id = game.getDungeonId(); // Get current dungeon ID
   * const id = game.getDungeonId('forest'); // Returns 'forest'
   */
  getDungeonId(dungeonId?: string | null): string;

  /**
   * Get a dungeon line by its exact ID. Does not resolve shorthand.
   * @param lineId - The exact line ID (e.g., "#room1.greetings.1.1.1", "$dungeon_name")
   * @param dungeonId - Optional dungeon ID (uses current if null)
   * @returns The DungeonLine object
   * @example
   * const line = game.getLineByDungeonId('#room1.greetings.1.1.1');
   * const name = game.getLineByDungeonId('$dungeon_name');
   */
  getLineByDungeonId(lineId: string, dungeonId?: string | null): DungeonLine;

  /**
   * Find lines by the start of their id, in every loaded dungeon. Use it for content gathered by a naming
   * convention: a pool of templates that share a prefix, each with its own `if`.
   * @param prefix - The start of the line id, with its sigil (e.g. "$bark_guard_")
   * @returns The matches in file order, each with the dungeon that holds it
   * @example
   * for (const { dungeonId, id } of game.findLineIds('$bark_guard_')) {
   *   const text = game.resolveString('|$' + dungeonId + '.' + id.slice(1) + '|', true).output; // '' when its `if` fails
   * }
   */
  findLineIds(prefix: string): { dungeonId: string; id: string }[];

  /**
   * Get dungeon runtime data by ID.
   * @param id - The dungeon ID
   * @returns The DungeonData object with visited rooms, flags, etc.
   * @throws If no runtime data exists for the id (a dungeon that was never entered).
   * @example
   * const data = game.getDungeonDataById('forest');
   * console.log(data.visitedRooms); // Set of visited room IDs
   * console.log(data.getFlag('boss_defeated')); // Get flag value
   */
  getDungeonDataById(id: string): DungeonData;

  /**
   * Add assets to the current scene.
   * @param data - Asset ID(s) as string, comma-separated string, array, or Asset object(s)
   * @example
   * // By ID
   * game.addAssets('background_forest');
   * game.addAssets('tree1, tree2, rock');
   * game.addAssets(['npc_merchant', 'stall']);
   *
   * // With asset properties
   * game.addAssets({ id: 'hero', x: 50, y: 30, animation: 'idle' });
   * game.addAssets({ id: 'spine_char', skins: ['default', 'armor'], animation: 'walk' });
   *
   * // "false", "clear" and "reset" are fake asset ids. false removes EVERY asset
   * // (including the dungeon/room defaults); clear sweeps away every non-default
   * // asset (the backdrop is kept); reset hard-clears the stage and re-stages the
   * // defaults fresh. Real ids alongside them still stage after.
   * game.addAssets('false');
   * game.addAssets('false, forest, pic1');
   * game.addAssets('clear, batgirl_sex_1');
   * game.addAssets('reset');
   */
  addAssets(data: string | string[] | Partial<Asset> | Partial<Asset>[]): void;

  /**
   * Remove assets from the current scene.
   * @param data - Asset ID(s) as string, comma-separated string, or array
   * @example
   * game.removeAssets('background_forest');
   * game.removeAssets(['tree1', 'tree2']);
   */
  removeAssets(data: string[] | string): void;

  /**
   * Get a copy of the assets currently in the scene.
   * Useful for snapshotting before clearing/replacing them (e.g. entering a battle).
   * @example
   * const prev = game.getAssets();
   * game.clearAssets();
   * // ...later...
   * game.setAssets(prev); // restore
   */
  getAssets(): Asset[];

  /**
   * Replace all scene assets with the given list (the existing assets are discarded).
   * Pass full Asset objects (e.g. from a previous getAssets() snapshot) to restore them as-is.
   * @param assets - The assets to make the current scene assets.
   */
  setAssets(assets: Asset[]): void;

  /**
   * Remove all assets from the current scene immediately (no exit animations).
   */
  clearAssets(): void;

  /**
   * Remove every staged asset except the dungeon/room defaults (the backdrop).
   * Removed assets honor their own exit animations. This is what the "clear"
   * keyword in an asset directive triggers, e.g. {asset: "clear"}.
   */
  clearTransientAssets(): void;

  /**
   * Hard-clear the stage (no exit animations) and re-stage the dungeon/room
   * default assets fresh from their templates — restoring the event-start
   * backdrop. This is what the "reset" keyword triggers, e.g. {asset: "reset"}.
   */
  resetToDefaultAssets(): void;

  /**
   * Add a flash text effect to the current scene.
   * Flash text appears briefly on screen for emphasis.
   * @param flash - The flash text to display
   * @example
   * game.addFlash('Critical Hit!');
   */
  addFlash(flash: string): void;

  /**
   * Set the map zoom factor for the dungeon map view.
   * @param factor - Zoom factor (0.3 to 2.0)
   * @example
   * game.setMapZoomFactor(1.5); // Zoom in
   * game.setMapZoomFactor(0.5); // Zoom out
   */
  setMapZoomFactor(factor: number): void;

  // ============================================
  // Quest System
  // ============================================

  /**
   * Get the display name of a dungeon.
   * @param dungeonId - The dungeon ID
   * @returns The dungeon's display name (from $dungeon_name line) or the ID if not found
   * @example
   * const name = game.getDungeonName('forest'); // "Dark Forest"
   */
  getDungeonName(dungeonId: string): string;

  /**
   * Get a dungeon's parsed `_config_` data by id. Works for any dungeon, not just the current one
   * (unlike getCurrentDungeon, which only reflects the dungeon you are in).
   * @param dungeonId - The dungeon ID
   * @returns The dungeon config (id, dungeon_type, traits, actions, ...) or undefined if unknown
   * @example
   * const group = game.getDungeonConfig('forest')?.traits?.level_group;
   */
  getDungeonConfig(dungeonId: string): { id: string; dungeon_type: string; traits: Record<string, any>; actions?: Record<string, any>; [key: string]: any } | undefined;

  /**
   * Get the title of a quest.
   * @param dungeonId - The dungeon ID where the quest is defined
   * @param questId - The quest ID
   * @returns The quest title
   * @example
   * const title = game.getQuestTitle('forest', 'rescue_villager');
   */
  getQuestTitle(dungeonId: string, questId: string): string;

  /**
   * Get the title of a quest goal.
   * @param dungeonId - The dungeon ID where the quest is defined
   * @param questId - The quest ID
   * @param goalId - The goal ID
   * @returns The goal title
   * @example
   * const goal = game.getGoalTitle('forest', 'rescue_villager', 'find_key');
   */
  getGoalTitle(dungeonId: string, questId: string, goalId: string): string;

  /**
   * Add a log entry to a quest goal.
   * Creates the quest/goal if they don't exist.
   * @param dungeonId - The dungeon ID where the quest is defined
   * @param questId - The quest ID
   * @param goalId - The goal ID
   * @param logId - The log entry ID
   * @example
   * game.addQuestLog('forest', 'rescue_villager', 'find_key', 'found_clue');
   */
  addQuestLog(dungeonId: string, questId: string, goalId: string, logId: string): void;

  // ============================================
  // Character System
  // ============================================

  /**
   * Get a character by ID.
   * @param id - Character ID
   * @returns The character or null if not found
   * @example
   * const character = game.getCharacter('mc');
   */
  getCharacter(id: string): Character | null;

  /**
   * Get all characters in the party.
   * @returns Array of party members
   */
  getParty(): Character[];

  /**
   * Get all characters in the game.
   * @returns Array of all characters
   */
  getAllCharacters(): Character[];

  /**
   * Create a character from a template object or registered template ID.
   * @param characterId - Unique ID for the new character
   * @param template - Template object with character properties OR a template ID string. Leave it out when
   *                   characterId is a template's declared instance: its template and overrides are used.
   * @param skipEvents - If true, skip triggering creation events (for gallery previews, etc.)
   * @returns The created character
   * @throws Error if template ID string is provided but not found, or if it is left out and no template
   *         declares an instance with this id
   * @example
   * // From a registered template ID
   * const npc = game.createCharacter('shopkeeper', 'shopkeeper_template');
   * game.addCharacter(npc);
   *
   * // A declared instance of the `guard` template (Characters > Templates > Instances)
   * game.addCharacter(game.createCharacter('guard1'));
   *
   * // From a custom template object
   * const customNpc = game.createCharacter('custom_npc', {
   *   traits: { name: 'Custom NPC' },
   *   stats: { health: 100, strength: 10 },
   *   attributes: { sex: 'male' }
   * });
   * game.addCharacter(customNpc);
   */
  createCharacter(characterId: string, template?: any | string, skipEvents?: boolean): Character;

  /**
   * Create a status from a template object or registered template ID.
   * @param template - Status template object OR a template ID string
   * @returns The created status
   * @throws Error if template ID string is provided but not found
   * @example
   * // From a registered template ID
   * const buff = game.createStatus('strength_buff');
   * character.addStatus(buff);
   *
   * // From a custom template object
   * const customStatus = game.createStatus({
   *   id: 'custom_buff',
   *   stats: { strength: 10 },
   *   maxStacks: 3
   * });
   * character.addStatus(customStatus);
   */
  createStatus(template: any | string): Status;

  /**
   * @returns true if character is in the party
   * @example
   * if (game.isCharacterInParty('alice')) {
   *   console.log('Alice is in the party');
   * }
   */
  isCharacterInParty(character: Character | string): boolean;

  /**
   * Warms the browser cache with every image a character may render (skin-layer
   * frames, masks, face_static) so attribute swaps never fetch mid-animation.
   * Accepts a live Character, a live character id, or a character TEMPLATE id
   * (for not-yet-spawned characters like ability summons).
   * `simulateAttributes` adds extra attribute values to the character's current
   * ones when enumerating skin-layer image keys; `statuses` also warms the look
   * each listed status would give it (its attributes, skin layers, face_static
   * and spine rigs), beside the current look; `spine: true` also warms spine
   * atlas/skeleton assets. The returned promise never rejects.
   * @example
   * await game.preloadCharacterAssets('alice', {
   *   simulateAttributes: { battle_state: ['idle', 'attack', 'hit'] },
   *   statuses: ['petrified'],
   *   spine: true,
   * });
   */
  preloadCharacterAssets(target: Character | string, options?: {
    simulateAttributes?: Record<string, string[]>;
    statuses?: string[];
    spine?: boolean;
  }): Promise<void>;

  /**
   * Shows/hides a full-screen "Loading" overlay (same visual as the initial game
   * load) WITHOUT unmounting the game — wrap asset preloading with it.
   * @example
   * game.setScreenLoading(true);
   * try { await game.preloadCharacterAssets('boss'); }
   * finally { game.setScreenLoading(false); }
   */
  setScreenLoading(value: boolean): void;

  /**
   * Add a character to the party.
   * Triggers character_join_party event.
   * @param character - Character instance or character ID string
   * @example
   * game.addToParty('alice');
   * // or
   * const npc = game.getCharacter('alice');
   * game.addToParty(npc);
   */
  addToParty(character: Character | string): void;

  /**
   * Remove a character from the party.
   * Triggers character_leave_party event.
   * @param character - Character instance or character ID string
   * @example
   * game.removeFromParty('alice');
   * // or
   * const npc = game.getCharacter('alice');
   * game.removeFromParty(npc);
   */
  removeFromParty(character: Character | string): void;

  /**
   * Reorder the party without join/leave side effects. `orderedIds` must contain exactly the
   * current party members in their new order (same ids, different sequence) — anything else is
   * rejected with an error log. Party order drives the HUD face list and default battle rosters.
   * @example
   * game.reorderParty(['mc', 'sprout_fire_abc', 'sprout_earth_def']);
   */
  reorderParty(orderedIds: string[]): void;

  /**
   * Delete a character from the game entirely.
   * Also removes their private inventory and removes them from the party.   * Add a character to the game.
   * @param character - The character to add
   * @param isParty - Whether to also add the character to the party (default: false)
   * @throws Error if character with same ID already exists
   * @example
   * const npc = game.createCharacter('merchant', 'merchant_template');
   * game.addCharacter(npc); // Add without joining party
   * game.addCharacter(npc, true); // Add and join party
   */
  addCharacter(character: Character, isParty?: boolean): void;

  /**
   * Check if a character is in the party.
   * @param character - Character instance or character ID string

   * Triggers character_delete event.
   * @param character - Character instance or character ID string
   * @example
   * game.deleteCharacter('temporary_npc');
   * // or
   * const npc = game.getCharacter('temporary_npc');
   * game.deleteCharacter(npc);
   */
  deleteCharacter(character: Character | string): void;

  /**
   * Rebuild a character from a template under the same id — narratively a fresh entity in
   * the same role. Party membership is kept; statuses, resources, the private inventory and
   * learned skills are discarded. Triggers character_delete then character_create.
   * A declared template instance is rebuilt with its overrides. When no character with that id
   * is live, it is created from its instance declaration, or else the id is treated as a template
   * id, so content can guarantee a pristine character without knowing whether one exists yet.
   * Throws when there is neither a live character, an instance nor a template.
   * @param character - Character instance or character ID string
   * @param templateId - optional template to rebuild from, overriding the character's own
   *                     templateId (and the id-as-template-id fallback). Throws if unknown
   * @returns the rebuilt (or newly created) character
   * @example
   * // the narrative reuses the `orc` actor for a different orc
   * game.resetCharacter('orc');
   *
   * // same actor id, tougher creature — works whether or not `orc` is live
   * game.resetCharacter('orc', 'orc_veteran');
   */
  resetCharacter(character: Character | string, templateId?: string): Character;

  /**
   * Parse a generic `id<op>value` specification into a typed list of ops.
   * Pure string parsing — no characters, stats, or game data are touched.
   * Plugins use this to avoid hand-rolling regex when accepting the common
   * `"id += 5, id2 = 3"` shorthand syntax. The same primitive backs the `char`
   * content action.
   *
   * String form: comma-separated `"<id> <op> <value>"` where op is `=` (set), `+=` (add)
   * or `-=` (subtract). Whitespace around the operator is optional. The id may contain dots
   * (e.g. `alice.stat.brawn`). Returned `value` is the trimmed string after
   * the operator — consumers coerce as needed.
   *
   * Object form: `{ id: any }`. For numeric values, sign infers the op
   * (positive `+=`, negative `-=`, zero `=`) and `value` is the absolute
   * magnitude. For non-numeric values, op is `=` and the raw value passes
   * through.
   *
   * Invalid specs are logged and skipped.
   *
   * @example
   * game.parseOpsSpec("alice += 5, bob = 3");
   * // [{ id: 'alice', op: '+=', value: '5' }, { id: 'bob', op: '=', value: '3' }]
   * game.parseOpsSpec({ alice: 5, bob: -2 });
   * // [{ id: 'alice', op: '+=', value: 5 }, { id: 'bob', op: '-=', value: 2 }]
   */
  parseOpsSpec(data: string | Record<string, any>): Array<{ id: string; op: '=' | '+=' | '-='; value: any }>;

  /**
   * Parse a `targetId->item & item & ..., targetId->!item, ...` specification
   * into a typed list of per-target add/remove operations. Pure string parsing
   * — no characters, statuses, or game data are touched. Backs the `status`,
   * `skin`, and `item_slot` content actions; available to plugins
   * authoring similar `caster->X & Y, caster->!Z` sugar.
   *
   * Format: comma-separates per-target specs; each spec is `id->item & item`,
   * each item optionally prefixed with `!` to mark it for removal. Specs with
   * no `->` are logged and skipped. An empty item list (e.g. `"alice->"`) is
   * skipped silently.
   *
   * @example
   * game.parseTargetedSpec("alice->buff1 & buff2, bob->!debuff");
   * // [
   * //   { characterId: 'alice', items: [{ name: 'buff1', remove: false }, { name: 'buff2', remove: false }] },
   * //   { characterId: 'bob', items: [{ name: 'debuff', remove: true }] },
   * // ]
   */
  parseTargetedSpec(data: string): Array<{ characterId: string; items: Array<{ name: string; remove: boolean }> }>;

  // ============================================
  // Item System
  // ============================================

  /**
   * Add a recipe to the player's learned recipes.
   * If already learned, does nothing.
   * Triggers recipe_learned event.
   * @param recipeId - The recipe ID to learn
   * @example
   * game.addLearnedRecipe('iron_sword_recipe');
   */
  addLearnedRecipe(recipeId: string): void;

  /**
   * Get all learned recipe IDs.
   * @returns Set of learned recipe IDs
   * @example
   * const recipes = game.getLearnedRecipes();
   * if (recipes.has('iron_sword_recipe')) {
   *   console.log('Player can craft iron swords');
   * }
   */
  getLearnedRecipes(): Set<string>;

  // ============================================
  // Accolades (achievements)
  // ============================================

  /**
   * Add to an accolade's progress (default +1). Accolades are defined in the editor's
   * Accolades tab; completion is progress >= target, and crossing the target queues the
   * unlock notification. Writes are ignored during gallery replay and while the
   * `accolades_frozen` state is set (debug seeding).
   * The GAME does all tracking itself — listen to emitters, keep your own stores for
   * distinct counts, and call this API.
   * @example game.progressAccolade('anal_slut');
   */
  progressAccolade(id: string, delta?: number): void;

  /**
   * Set an accolade's progress to an absolute value — only ever raises, never lowers.
   * Use for set-size tracking ("outfits worn so far") and best-of values ("biggest hit").
   * @example game.setAccoladeProgress('well_dressed', wornOutfits.length);
   */
  setAccoladeProgress(id: string, value: number): void;

  /**
   * Supply the target for an accolade authored with target 0/empty — computed from data at
   * script load. Until a target exists the accolade cannot complete.
   * @example game.setAccoladeTarget('well_dressed', outfitTemplateCount);
   */
  setAccoladeTarget(id: string, target: number): void;

  /** Current progress of an accolade (0 if untouched). */
  getAccoladeProgress(id: string): number;

  /** Effective target — the runtime-set value if any, else the data row's; 0 = no target yet. */
  getAccoladeTarget(id: string): number;

  /** Whether an accolade is completed (progress >= target; disabled rows never complete). */
  isAccoladeCompleted(id: string): boolean;

  /** Reward points an achievement is worth: its own `points`, else its tier's default. */
  getAccoladePoints(id: string): number;

  /** Reward points earned so far — the sum over completed achievements. */
  getEarnedPoints(): number;

  /** Reward points on offer across the whole catalog. */
  getTotalPoints(): number;

  /** Ids of every accolade carrying the tag (empty array for unknown tags). */
  getAccoladesByTag(tag: string): string[];

  /**
   * progressAccolade for every accolade carrying the tag — one call advances a whole tier
   * family (tag "seed_ass" on Backdoor Open / Anal Slut / Bottomless).
   * @example game.progressAccoladesByTag('seed_' + reservoir);
   */
  progressAccoladesByTag(tag: string, delta?: number): void;

  /** setAccoladeProgress for every accolade carrying the tag. */
  setAccoladeProgressByTag(tag: string, value: number): void;

  /**
   * Define (or replace) a SHADOW DUNGEON — a runtime-constructed dungeon the whole engine treats
   * exactly like an authored one: enterable, scene-playable, cross-referenceable from content.
   * The id MUST start with "_" (authored ids never do). Definitions persist in saves and are
   * re-materialized on load, so saving inside a shadow dungeon is safe. Re-defining an id
   * replaces its content but keeps its dungeon data (flags, visited rooms) — use a fresh id for
   * a fresh state. Content may only reference pre-registered assets/battles/items.
   * @param definition.config   Dungeon config (`_config_` params); dungeon_type defaults to "text".
   * @param definition.content  Raw DryadScript document (parsed with the real content parser), or a
   *                            pre-parsed line array for machine-generated content.
   * @param definition.rooms    Room objects (rooms.json shape).
   * @param definition.encounters Encounter objects (encounters.json shape).
   * @example
   * game.addShadowDungeon('_dream', {
   *   config: { dungeon_type: 'text' },
   *   rooms: [{ id: 'mist', uid: 'mist', x: 500, y: 500, doors: [] }],
   *   content: `^mist\n\n@description\nA place that exists only tonight.\n\n#voice\n1\n%\nSomething speaks.\n{flag: "dream_heard = 1"}`,
   * });
   * game.playScene('_dream.mist.voice');
   */
  addShadowDungeon(id: string, definition?: { config?: Record<string, any>; content?: string | { id: string; val?: string; params?: Record<string, any> }[]; rooms?: any[]; encounters?: any[] }): void;

  /**
   * Remove a shadow dungeon (refused while the player is inside it).
   * @returns true if it existed and was removed
   */
  removeShadowDungeon(id: string): boolean;

  /**
   * Mark an item template as discovered (recipe learned from its scroll, readable opened, painting
   * viewed). Idempotent; unknown ids log an error. Fires the item_discovered emitter and puts the
   * check mark on the item's card.
   * @example
   * game.discoverItem('painting_ane');
   */
  discoverItem(itemId: string): void;

  /**
   * Whether an item template has been discovered.
   * @example
   * if (game.isItemDiscovered('book_eilfiel')) { ... }
   */
  isItemDiscovered(itemId: string): boolean;

  /**
   * All discovered item ids.
   */
  getDiscoveredItems(): Set<string>;

  /**
   * Open an item's `readable` text, as the inventory's Read choice does: a Book or Scroll in the
   * reader (marking the item read at once), a Scene in the dialogue box from its bookmark (marked
   * read on its last page). Takes a live item or an item template id; an id need not be carried.
   * @returns false when the item has no readable source
   * @example
   * game.readItem('old_diary');
   */
  readItem(itemOrId: Item | string): boolean;

  /**
   * Create an inventory, optionally populated from a template.
   * @param id - Unique identifier for the inventory
   * @param template - Optional template object or template ID string to populate the inventory
   * @returns The created inventory
   * @throws Error if inventory with same ID already exists, or if template ID not found
   * @example
   * // Create empty inventory
   * const chest = game.createInventory('treasure_chest_1');
   *
   * // Create from template ID
   * const shop = game.createInventory('shop_1', 'blacksmith_shop');
   *
   * // Create from custom template object
   * const custom = game.createInventory('custom_inv', {
   *   items: [{ item_id: 'gold', quantity: 100 }],
   *   max_size: 20,
   *   recipes: ['sword_recipe']
   * });
   */
  createInventory(id: string, template?: any | string): Inventory;

  /**
   * Add an existing inventory instance to the game.
   * @param inventory - The inventory to add
   * @example
   * const inventory = new Inventory();
   * inventory.id = 'custom_inventory';
   * game.addInventory(inventory);
   */
  addInventory(inventory: Inventory): void;

  /**
   * Remove an inventory from the game.
   * @param inventory - Inventory instance or inventory ID string
   * @returns true if inventory was found and removed
   * @example
   * game.removeInventory('temporary_chest');
   * // or
   * game.removeInventory(chestInventory);
   */
  removeInventory(inventory: string | Inventory): boolean;

  /**
   * Open an exchange UI (loot or trade) with an inventory.
   * Sets up trade prices if in trade mode.
   * @param inventoryId - The inventory ID to exchange with
   * @param state - 'loot' for free taking, 'trade' for buying/selling
   * @throws Error if inventory not found
   * @example
   * game.openExchange('merchant_inventory', 'trade');
   * game.openExchange('treasure_chest', 'loot');
   */
  openExchange(inventoryId: string, state: 'loot' | 'trade'): void;

  /**
   * Create an item from a template object or registered template ID.
   * @param template - Item template object OR a template ID string
   * @returns The created item
   * @throws Error if template ID string is provided but not found
   * @example
   * // From a registered template ID
   * const sword = game.createItem('iron_sword');
   * inventory.addItem(sword);
   *
   * // From a custom template object
   * const customItem = game.createItem({
   *   id: 'custom_sword',
   *   traits: { name: 'Custom Sword', damage: 25 },
   *   slots: ['weapon_slot'],
   *   tags: ['weapon', 'sword']
   * });
   */
  createItem(template: any | string): Item;

  /**
   * Get an inventory by ID.
   * @param id - The inventory ID
   * @returns The inventory or null if not found
   * @example
   * const inventory = game.getInventory('party_inventory');
   * if (inventory) {
   *   console.log(`Inventory has ${inventory.items.length} items`);
   * }
   */
  getInventory(id: string): Inventory | null;

  /**
   * Get the party's shared inventory — the main party bag every party member draws from.
   * @returns The party inventory, or null if it has not been created yet.
   * @example
   * const scarves = game.getPartyInventory()?.getItemQuantity('scarf_ghost') ?? 0;
   */
  getPartyInventory(): Inventory | null;

  /**
   * The stats an item grants where it sits, after the game's `item_stats` listeners: what its
   * item card shows and what equipping it gives. Read item stats through this rather than
   * `item.statusObject.stats`, which holds them before any listener. With no slot, a worn item
   * resolves in the slot it is in and a loose one in none; pass a slot (null for none) and its
   * character to ask how it would be there instead.
   * @returns A fresh copy, safe to edit.
   * @example
   * const stats = game.getItemStats(item);
   * const inSlot = game.getItemStats(item, character.getItemSlots()[0], character);
   */
  getItemStats(item: Item, slot?: ItemSlot | null, character?: Character | null): Record<string, number>;

  /**
   * Check if item usage is currently allowed.
   * Returns false when party inventory is blocked (e.g., during exchanges).
   * @returns true if items can be used
   * @example
   * if (game.canUseItems()) {
   *   // Show use item button
   * }
   */
  canUseItems(): boolean;

  /**
   * Close the exchange UI and proceed to the next scene.
   * Triggers inventory_close event.
   * @param exchangeInventory - The exchange inventory being closed
   * @example
   * const merchant = game.getInventory('merchant_shop');
   * game.closeExchangeInventory(merchant);
   */
  closeExchangeInventory(exchangeInventory: Inventory): void;

  /**
   * Move an item across the open exchange, exactly as clicking it there does: in a trade the
   * receiving side pays the item's trade price × quantity and the giving side is paid. A refused
   * move (buyer short of currency, no room, an `inventory_transfer` listener) changes nothing.
   * @param item - The item to move (a stack in `source`)
   * @param source - The inventory giving the item
   * @param target - The inventory receiving it — in a trade, the buyer
   * @param quantity - How many of the stack to move
   * @param silent - Suppress the failure notifications, for batch moves that report once at the end
   * @returns true if the item moved
   * @example
   * // Sell a whole stack to the open merchant
   * const party = game.getPartyInventory();
   * if (game.exchangeItem(item, party, merchant, item.quantity, true)) sold++;
   */
  exchangeItem(item: Item, source: Inventory, target: Inventory, quantity: number, silent?: boolean): boolean;

  // ============================================
  // Music & Sound
  // ============================================

  /**
   * Set the currently playing music track. The outgoing track fades out (1 s by default) and the
   * new one starts; an inline tail on the id overrides the track's own fields for this play:
   * `fade_out` (how the outgoing track leaves), `fade_in`, `volume` (0–1, on top of the slider)
   * and `shuffle`.
   * @param val - Music ID, with optional `(prop=val)` tail; `"!"` or `"!(fade_out=N)"` stops the
   * music; `false` returns to the current dungeon's default music
   * @param disableTransition - When true, switch instantly: no fade-out, no fade-in
   * @example
   * game.setMusic('battle_theme');
   * game.setMusic('battle_theme(fade_in=3, volume=0.6)');
   * game.setMusic('!(fade_out=4)');  // stop with a 4 s fade
   * game.setMusic('battle_theme', true); // instant switch
   * game.setMusic(false); // Use current dungeon's music
   */
  setMusic(val: string | false, disableTransition?: boolean): void;

  /**
   * Play sound effect(s). Each id takes an inline tail overriding the sound's own `volume`,
   * `fade_in`, `fade_out` and `delay` for this play. Sounds flagged `loop` in the editor repeat
   * their whole file sequence until stopped; playing one that is already running leaves it running
   * (a new `volume` still applies). A loop started inside a scene ends with that scene; one started
   * from a room or dungeon enter action follows the player across the map. Loops are saved with the
   * run and resume on load. Sounds sharing a `channel` replace each other: starting one stops the
   * others on that channel, each over its own `fade_out`. A sound flagged `random` plays ONE of its
   * files, picked at random, instead of the whole sequence (a random loop shuffles its files). An audio file's path works in place of an id (what a
   * `file` field with `fileType: 'audio'` stores): that one file plays with the default settings.
   * @param val - Sound ID(s) or audio file path(s) - comma-separated string or array, each with optional `(prop=val)` tail
   * @example
   * game.playSounds('door_open');
   * game.playSounds('rain(volume=0.4, fade_in=2)');
   * game.playSounds(['sword_swing', 'enemy_hit(delay=0.3)']);
   * game.playSounds('assets/games_assets/my_game/_core/sounds/arrow_hit.mp3');
   */
  playSounds(val: string | string[]): void;

  /**
   * Stop sound(s) by id, looping or not. Scene sounds also stop automatically when the scene exits,
   * each over its own `fade_out`.
   * @param val - Sound ID(s) to stop - comma-separated string or array, each with optional
   * `(fade_out=N)` tail. Omit to stop everything playing.
   * @param fadeOut - Seconds to fade every matched sound, unless its id carries its own tail
   * @example
   * game.stopSounds('rain');
   * game.stopSounds('rain(fade_out=3)');
   * game.stopSounds(undefined, 2); // fade everything out over 2 s
   */
  stopSounds(val?: string | string[], fadeOut?: number): void;

  // ============================================
  // Scene Grade
  // ============================================

  /**
   * Set the scene colour grade — a day-for-night pass over the backgrounds, the staged actors and
   * the exploration map art. UI stays at full brightness. Crossfades by default.
   * Presets cover time of day (`dawn` `dusk` `night` `moonlit` `sunlit` `bright`), weather and place
   * (`overcast` `stormy` `foggy` `underwater`), elemental and magical (`candlelit` `infernal`
   * `frozen` `arcane` `void`), state of mind (`sickly` `bloodied` `dream` `prismatic` `nightmare`), and utility
   * (`memory` `noir`), plus `none` for daylight. Full table in ->dungeons.grades.
   * @param val - Preset id, preset with strength (`"night#0.5"`), `false`/`"none"` to clear, or an object
   * @param instant - When true, apply with no crossfade
   * @example
   * game.setGrade('night');
   * game.setGrade('night#0.5');        // half strength
   * game.setGrade(false);              // back to daylight
   * game.setGrade('night', true);      // no crossfade
   * game.setGrade({ preset: 'night', amount: 0.5, duration: 2 });
   * game.setGrade({ brightness: 0.5, saturate: 0.6, tint: '#16264f', tint_amount: 0.25, duration: 1.5 });
   */
  setGrade(val: string | boolean | SceneGradeInput | null, instant?: boolean): void;

  /** Get the active scene grade, or null when the scene is at daylight. */
  getGrade(): SceneGradeState | null;

  /**
   * Ambient particles drifting over the scene backgrounds, below the actors: `fireflies`, `motes`
   * (dust in a light shaft) or `embers`. Independent of the grade. Persists across rooms and saves
   * until changed. Kinds and examples in ->dungeons.grades.
   * @param val - Kind, kind with a density multiplier (`"fireflies#0.5"`), or `false`/`"none"` to clear
   * @example
   * game.setAmbient('fireflies');
   * game.setAmbient('embers#1.5');     // half again as many
   * game.setAmbient(false);
   */
  setAmbient(val: string | boolean | null): void;

  /** Get the active ambient particle layer, or null when none is up. */
  getAmbient(): SceneAmbientState | null;

  // ============================================
  // Store System
  // ============================================

  /**
   * Create a new named store (key-value storage).
   * @param id - Unique ID for the store
   * @returns The created store Map
   * @example
   * const myStore = game.createStore('my_data');
   * myStore.set('key', 'value');
   */
  createStore(id: string): Map<string, any>;

  /**
   * Get an existing store by ID.
   * @param id - Store ID
   * @returns The store Map Object - use .get(key), .set(key, value), .has(key), .delete(key) to access values
   * @throws Error if store doesn't exist
   * @example
   * const store = game.getStore('my_store');
   * store.set('player_name', 'Alice');
   * const name = store.get('player_name');
   * if (store.has('score')) { ... }
   * store.delete('old_key');
   * for (const [key, value] of store) { console.log(key, value); }
   */
  getStore(id: string): Map<string, any>;

  /**
   * Check if a store exists.
   * @param id - Store ID
   * @returns true if store exists
   */
  hasStore(id: string): boolean;

  /**
   * Delete a store by ID.
   * @param id - Store ID to delete
   * @example
   * game.deleteStore('temporary_data');
   */
  deleteStore(id: string): void;

  /**
   * Get a reactive computed reference to store data.
   * Use this in Vue components instead of getStore() to maintain reactivity.
   * @param id - The store ID
   * @param key - Optional key to get a specific item from the store
   * @returns A computed ref that reactively tracks the store data
   * @example
   * // Get reactive ref to specific item - automatically updates when store changes
   * const run = game.useStore("runs", runUid);
   * // Access with .value in setup, automatic in template
   * console.log(run.value?.turn);
   *
   * // No need to wrap in computed() - it's already reactive
   * const faction = computed(() => run.value?.factions[factionId]); // Still need computed for derived values
   */
  useStore<T = any>(id: string, key?: string): import('vue').ComputedRef<T | undefined>;

  // ============================================
  // Settings
  // ============================================

  /**
   * Get an engine-level setting value. These are shared across all games and persisted to browser localStorage.
   * Built-in keys: music_volume, sound_volume, font_size, typing_speed, interactive_tooltips, visual_effects.
   * `visual_effects` is `'full'`, `'reduced'` or `'minimal'` (players see Graphics: High / Medium / Low); while reduced or
   * minimal, `<body>` carries the class `reduced-effects`, and minimal (idle loops held still) adds `minimal-effects`.
   * @param key - Setting ID
   * @example
   * const volume = game.getEngineSetting('music_volume');
   */
  getEngineSetting(key: string): any;

  /**
   * Set an engine-level setting value. Automatically persisted to browser localStorage.
   * @param key - Setting ID
   * @param value - New value
   * @example
   * game.setEngineSetting('music_volume', 50);
   */
  setEngineSetting(key: string, value: any): void;

  /**
   * Get a per-game setting value. Game settings are defined in game_settings.json via the editor.
   * @param key - Setting ID
   * @example
   * const difficulty = game.getGameSetting('difficulty');
   */
  getGameSetting(key: string): any;

  /**
   * Set a per-game setting value. Persisted in save files. Fires `game_setting_change`.
   * @param key - Setting ID
   * @param value - New value
   * @example
   * game.setGameSetting('difficulty', 'hard');
   */
  setGameSetting(key: string, value: any): void;

  /**
   * Get a debug option's value (the Debug tab of the options menu). Always `false` outside dev mode, so a
   * dev-only extra can hang on it safely. Reactive: read it inside a computed to follow the toggle.
   * Built-in keys: ids_on_map, show_hidden_stats, reveal_all, events_zone, disable_fog.
   * @param key - Debug option ID
   * @example
   * const showIds = computed(() => game.getDebugSetting('show_hidden_stats'));
   */
  getDebugSetting(key: string): any;

  // ============================================
  // Plugin System
  // ============================================

  /** Get the resolved base path for a plugin (e.g. "games_files/my_game/_core/plugins/my_plugin"). Returns null if not found. */
  getPluginPath(pluginId: string): string | null;

  // ============================================
  // Data Access
  // ============================================

  /**
   * Get game data by file path. Provides centralized access to all game data.
   * Returns a deep copy by default. Pass `noCopy: true` for read-only access without copying.
   * @param filePath - File path identifier (e.g., "character_stats", "dungeons/my_dungeon/content_parsed", "plugins_data/my_plugin/my_schema")
   * @param noCopy - If true, returns original data (read-only, do not mutate)
   * @returns Map of data indexed by ID.
   * @throws Error if data not found
   * @example
   * // Core data (returns copy, safe to modify)
   * const stats = game.getData("character_stats");
   *
   * // Read-only access (no copy, better performance)
   * const stats = game.getData("character_stats", true);
   *
   * // Get a specific item from the Map
   * const healthStat = game.getData("character_stats")?.get("health");
   *
   * // Nested path
   * const dungeonLines = game.getData("dungeons/dungeon_id/content_parsed");
   *
   * // Get Dungeon Document's value by its id
   * const specificContent = game.getData("dungeons/dungeon_id/content_parsed")?.get("line_id").val;
   *
   * // Plugin data
   * const pluginData = game.getData("plugins_data/my_plugin/my_schema");
   *
   * // Meta/trait key definitions (stat_meta, status_meta, asset_meta,
   * // dungeon_traits, inventory_traits) - the type/default/description of a key,
   * // where the value itself sits on the entity (status.meta.power_scaling)
   * const metaDef = game.getData("status_meta")?.get("power_scaling");
   */
  getData(filePath: string, noCopy?: boolean): any;

  /**
   * Get a global property by ID.
   * @param id - Property ID
   * @returns Property object
   * @throws Error if property not found
   */
  getProperty(id: string): Property;

  // ============================================
  // Pool System (Weighted Random Selection)
  // ============================================

  /**
   * Draw items from a pool using weighted random selection.
   * Pools are configured in the editor with filter-based entity groups.
   *
   * @param entry - Pool entry ID (string) or custom entry object
   * @param settings - Optional draw settings
   * @returns Array of { id, quantity } results — duplicates are stacked
   *
   * @example
   * // Basic usage - draw from a predefined pool entry
   * const results = game.drawFromPool('common_loot');
   * for (const r of results) {
   *   console.log(r.id, r.quantity); // e.g. 'iron_sword', 2
   * }
   *
   * @example
   * // Multiple draws with unique results
   * const rewards = game.drawFromPool('boss_drops', {
   *   draws: 3,
   *   unique: true  // No duplicate items
   * });
   *
   * @example
   * // Chance mode - each entity has weight% chance to win
   * const bonusLoot = game.drawFromPool('rare_rewards', {
   *   type: 'chance'  // weight is 0-100% probability
   * });
   *
   * @example
   * // Custom runtime entry (no need to define in editor)
   * const custom = game.drawFromPool({
   *   pool: 'item_pool',
   *   entities: [
   *     { weight: 80, count: 2, filters_include: { 'traits.rarity': ['common'] } },
   *     { weight: 20, count: 1, filters_include: { 'traits.rarity': ['rare'] } }
   *   ]
   * });
   *
   * @example
   * // Using $all for AND logic in filters
   * const weapons = game.drawFromPool({
   *   pool: 'item_pool',
   *   entities: [{
   *     weight: 1,
   *     count: 1,
   *     filters_include: {
   *       'tags': { $all: ['weapon', 'melee'] },  // Must have BOTH tags
   *       'traits.rarity': ['common', 'uncommon']  // Either rarity (OR)
   *     }
   *   }]
   * });
   */
  drawFromPool(entry: string | PoolEntry, settings?: PoolSettings): PoolDrawResult[];

  /**
   * Draw items from a collection based on random selection.
   * Accepts Array, Map, or Record as input and always returns an array of drawn items.
   *
   * @param data - Collection to draw from (Array, Map, or Record)
   * @param settings - Optional draw settings
   * @returns Array of drawn items
   *
   * @example
   * // Get regions data and draw 3 weighted random regions
   * const regions = game.getData('plugins_data/my_plugin/regions');
   * const selected = game.drawFromCollection(regions, { type: 'weight', count: 3 });
   *
   * @example
   * // Uniform random selection from an array
   * const enemies = [{ id: 'goblin' }, { id: 'orc' }, { id: 'troll' }];
   * const spawned = game.drawFromCollection(enemies, { type: 'uniform', count: 2 });
   *
   * @example
   * // Chance-based selection (each item rolled independently)
   * const loot = game.drawFromCollection(items, { type: 'chance', count: 1 });
   * // May return 0 or more items based on each item's 'chance' field
   */
  drawFromCollection<T>(
    data: T[] | Map<string, T> | Record<string, T>,
    settings?: CollectionSettings
  ): T[];

  /**
   * Convert a Record to an array of objects with id and value fields.
   * Useful for preparing data for drawFromCollection.
   *
   * @param data - Record to convert
   * @param valueField - Name for the value field (e.g., 'weight', 'amount', 'chance')
   * @returns Array of objects with id and the specified value field
   *
   * @example
   * // Convert faction weights to array for weighted drawing
   * const weights = { goblins: 50, orcs: 30, satyrs: 20 };
   * const pool = game.toEntries(weights, 'weight');
   * // Result: [{ id: 'goblins', weight: 50 }, { id: 'orcs', weight: 30 }, { id: 'satyrs', weight: 20 }]
   * const drawn = game.drawFromCollection(pool, { type: 'weight', count: 2 });
   *
   * @example
   * // Use for resource amounts
   * const resources = { gold: 100, wood: 50 };
   * const list = game.toEntries(resources, 'amount');
   * // Result: [{ id: 'gold', amount: 100 }, { id: 'wood', amount: 50 }]
   */
  toEntries<T>(data: Record<string, T>, valueField: string): { id: string;[key: string]: T | string }[];

  // ============================================
  // Logic System (Conditions, Actions, Placeholders)
  // ============================================

  /**
   * Register a custom condition function.
   * Conditions are used in logic checks throughout the game.
   * @param id - Unique ID for the condition
   * @param func - Function that returns a boolean
   * @example
   * game.registerCondition("has_gold", (amount) => {
   *   return game.getProperty('gold').currentValue >= amount;
   * });
   * @param info - Help and argument types for the content editor
   * @example
   * game.registerCondition("_won", (id) => wonBattles.has(id) ? 1 : 0, {
   *   help: 'Whether a battle was won: _won(goblin_camp) = 1.',
   *   args: [{ ref: 'plugins_data/my_plugin/battles', label: 'Battle' }],
   * });
   */
  registerCondition(id: string, func: Function, info?: CallInfo): void;

  /**
   * Register a custom action.
   * Actions can be triggered from game data files or scripts.
   * @param id - Unique ID for the action
   * @param actionObject - Action configuration object or a simple function
   * @example
   * // Simple function
   * game.registerAction("gain_gold", (amount) => {
   *   game.getProperty('gold').addCurrentValue(amount);
   * });
   *
   * // With delayed execution (runs after scene transition)
   * game.registerAction("delayed_heal", {
   *   action: (amount) => character.addResource('health', amount),
   *   eventDelayed: true
   * });
   *
   * // Described for the content editor: {give: "alice->sword"} is checked as you type
   * game.registerAction("give", {
   *   help: 'Give an item to a character: "alice->sword".',
   *   value: { pair: [{ ref: 'character' }, { ref: 'item_templates' }] },
   *   action: (spec) => giveItem(spec),
   * });
   */
  registerAction(id: string, actionObject: ActionObject | Function): void;

  /**
   * Register a custom placeholder for text substitution.
   * Placeholders are replaced in game text (e.g., |player_name|).
   * @param id - Placeholder ID (used as |id| in text)
   * @param func - Function that returns the replacement text
   * @example
   * game.registerPlaceholder("player_name", () => {
   *   return game.characterSystem.getPartyLeader().name;
   * });
   * @param info - Help and argument types for the content editor
   */
  registerPlaceholder(id: string, func: Function, info?: CallInfo): void;

  /**
   * Register a custom `[name]…[/name]` text effect for prose and choice labels.
   * Every letter inside becomes an `.fx-char` span carrying `fx-<name>` — style it from your
   * CSS — plus the classes of each `base` effect it builds on (built-in or registered earlier).
   * Inline icons inside the tags move with the letters.
   * @param name - Lowercase tag name; cannot reuse a built-in tag (`spooky`, `color`, `w`…)
   * @param base - Effects whose look it extends, e.g. `['spooky']`
   * @example
   * game.registerTextEffect('void', ['spooky']);
   * // CSS: .fx-char.fx-void { color: #c084fc; text-shadow: 0 0 6px #c084fcbf; }
   * // Text: [void]Succumb...[/void]
   */
  registerTextEffect(name: string, base?: string[]): void;

  /**
   * Returns the current resolve context passed to `resolveString()`. Use inside custom placeholder functions to access context like `character`.
   * @example
   * game.registerPlaceholder("hp", () => {
   *   const char = game.getResolveContext().character;
   *   return char ? String(char.getResource('health')) : "";
   * });
   */
  getResolveContext(): Record<string, any>;

  /**
   * Register a narrative state evaluator. States are defined in the editor
   * (Narrative > States). Each state has a mode: **gate** (hard filter — mismatch
   * eliminates the segment) or **identity** (soft preference — match adds specificity).
   *
   * @param id - State ID (must match a state defined in the editor)
   * @param evaluator - Function that returns the current state value.
   *   Return type depends on the state type:
   *   - boolean: return boolean
   *   - number: return number (exact match)
   *   - range: return number (checked against segment's min/max)
   *   - chooseOne: return string (exact match)
   *   - chooseMany: return string[] (gate: must include ALL; identity: per-overlap scoring)
   *
   * @example
   * // Boolean state — segment shows only when there's a leader
   * game.registerNarrativeState("has_leader", () => leaderId != null);
   *
   * // Range state — segment's min/max checked against this value
   * game.registerNarrativeState("troop_size", () => troopIds.length);
   *
   * // chooseMany state — identity mode scores per overlapping tag
   * game.registerNarrativeState("faction_culture", () => {
   *     const faction = factionsData.get(currentFactionId);
   *     return faction?.culture_tags || [];
   * });
   */
  registerNarrativeState(id: string, evaluator: Function): void;

  /** Returns a record by id, or undefined if not found. Records are authored under Narrative > Records in the editor. */
  getRecord(id: string): { id: string; title: string; summary?: string; content?: string; image?: string; auto_discovery?: boolean; parent_record?: string; character?: string; reveal?: 'talk' | 'appear'; tags?: string[] } | undefined;

  /** Marks a record as discovered (persists in save). No-op if already discovered or id is unknown. */
  discoverRecord(id: string): void;

  /** Returns true if the record is discovered (or has auto_discovery=true). */
  isRecordDiscovered(id: string): boolean;

  /**
   * Returns discovered child records of `parentId` (records whose `parent_record` field equals `parentId`),
   * in discovery order. Used to render layered encyclopedia / popover entries that grow as the story
   * unfolds — e.g. an NPC's record gains addendum sections as the player lives more scenes with them.
   */
  getDiscoveredChildren(parentId: string): { id: string; title: string; summary?: string; content?: string; image?: string; parent_record?: string; tags?: string[] }[];

  /** Returns all encyclopedia trees, sorted by `order` ascending. */
  /** The encyclopedia's tabs in order. A `debug` tree (writer notes) is listed only in dev mode. */
  getEncyclopediaTrees(): { id: string; tab: string; order?: number; hide_undiscovered_groups?: boolean; debug?: boolean; groups?: { name: string; records?: { record: string }[] }[] }[];
  /** True if the record is a writer note: listed in a `debug` encyclopedia tree, shown only in dev mode. */
  isDebugRecord(id: string): boolean;

  /** Returns true if the record is referenced by any encyclopedia tree (i.e., has a full entry to "open"). */
  isRecordInEncyclopedia(id: string): boolean;

  /** Switches the progression UI to the Encyclopedia tab and selects the given record. No-op if the record isn't in any tree. */
  openEncyclopediaForRecord(recordId: string): void;

  /**
   * Returns the id of the first discovered encyclopedia record whose `character` field is this
   * character template, or null. A record only counts once it is listed in an encyclopedia tree.
   * @example
   * const recordId = game.getCharacterRecordId('alice');
   * if (recordId) game.openEncyclopediaForRecord(recordId);
   */
  getCharacterRecordId(templateId: string): string | null;

  /** Returns true if the character template sits in a character gallery and the player has met the character. */
  isCharacterInGallery(templateId: string): boolean;

  /**
   * Opens the progression UI on the tab registered under this id in the 'progression-tabs' slot
   * (a built-in tab such as 'quests' or 'encyclopedia', or one a game or plugin added). No-op if no tab has that id.
   * @example
   * game.addComponent({ id: 'journal', slot: 'progression-tabs', title: 'Journal', component: JournalTab, order: 5 });
   * game.openProgressionTab('journal');
   */
  openProgressionTab(id: string): void;

  /** Switches the progression UI to the Gallery's Characters tab with the given character selected. No-op if `isCharacterInGallery()` is false. */
  openGalleryForCharacter(templateId: string): void;

  /**
   * Register a stat computer function.
   * Stat computers calculate derived stat values based on other stats.
   * @param key - Stat property key
   * @param computer - Function that computes the stat value
   * @example
   * game.registerStatComputer("damage", (character) => {
   *   return character.getStat('power') * 10;
   * });
   */
  registerStatComputer(key: string, computer: Function): void;

  /**
   * Get a registered stat computer function.
   * @param key - Stat computer key
   * @returns The stat computer function or undefined if not found
   * @example
   * const damageComputer = game.getStatComputer("damage");
   * if (damageComputer) {
   *   const damage = damageComputer(character);
   * }
   */
  getStatComputer(key: string): Function | undefined;

  /**
   * Register a function that overrides the character sheet's stat groups per character.
   * By default the sheet uses the Stat Groups tab: each stat names its group through its
   * `group` field, groups appear in their `order`, and ungrouped stats fall into the built-in
   * Resources / Stats split. A resolver replaces that layout: it receives a character and
   * returns stat TAG names; the engine builds one group per tag, sorts by order, and names
   * it from locale key `group.{tag}`. Only needed for per-character layouts.
   * @param resolver - Function that receives a Character and returns stat tag names to display
   * @example
   * game.registerStatGroupResolver((character) => {
   *   const tags = ['combat', 'survival'];
   *   if (character.tags.includes('mc')) tags.push('breeding');
   *   return tags;
   * });
   */
  registerStatGroupResolver(resolver: (character: Character) => string[]): void;

  /**
   * Execute a list of actions.
   * @param params - Action ID or object with action parameters
   * @param skipDelayed - Whether to skip delayed actions
   * @example
   * game.execute({ gain_gold: 10 });
   */
  execute(params: Record<string, any> | string, skipDelayed?: boolean): void;

  /**
   * Create a custom choice programmatically.
   * Useful for dynamically generating choices at runtime.
   * @param params - Choice configuration object
   * @returns The created Choice object
   * @example
   * const choice = game.createCustomChoice({
   *   id: 'attack_enemy',
   *   name: 'Attack',
   *   params: { damage: 10, target: 'enemy' }
   * });
   * choice.do(); // Execute the choice
   */
  createCustomChoice(params: { id: string; name?: string; params?: string | Record<string, any> }): Choice;

  /**
   * Resolve a text string with placeholders, conditionals, and inline actions.
   * Processes |placeholder|, if{} blocks, templates, and {action} objects.
   *
   * Built-in placeholders: |flag(id)|, |property(id)|, |item(uid, invId)|,
   * |from(localeId)| — fetches a locale entry and resolves it through the full pipeline.
   * |pick(baseId)| — like from(), but randomly selects from numbered variants (baseId, baseId_2, baseId_3, ...).
   * Both support inline params with key->value syntax: |from(greeting, name->Alice)|
   *
   * Narrative slots: |@slotId| — resolves a narrative slot by selecting the best matching segment.
   *
   * @param input - The text string to resolve
   * @param noExecuteActions - If true, parses but doesn't execute inline actions
   * @returns Object with resolved output string and accumulated actions
   * @example
   * const result = game.resolveString('Hello |player_name|! if{gold > 100}You are rich!fi{}');
   * console.log(result.output); // "Hello Alice! You are rich!"
   *
   * // Compose from locale templates
   * const { output } = game.resolveString('|from(breed_scene, faction->Fae)|');
   *
   * // Parse without executing
   * const { output, actions } = game.resolveString('{heal: 10} You feel better.', true);
   *
   * // Resolve a narrative slot
   * const text = game.resolveString("|@approach|").output;
   */
  resolveString(input: string, noExecuteActions?: boolean, context?: Record<string, any>): { output: string; actions: Record<string, any> };

  /**
   * Build auto-generated description lines for an ability's effects.
   * Uses ingame_description templates from ability definitions.
   * [v] = aspect value, [other_id] = sibling aspect value in same effect.
   * Values from fromFile definitions are resolved to display names via ingame_description_ref.
   * @param abilityIdOrData - Ability template ID, or raw { meta, effects } data object
   * @param characterId - Optional character ID to get merged ability data (with modifiers). Ignored when raw data is passed.
   * @param isFlat - If true, returns a flat string[] instead of grouped objects
   * @returns Array of effect objects with name and lines, or flat string[] if isFlat=true
   * @example
   * // Grouped by effect (default)
   * const effects = game.buildAbilityEffectsDescription("fireball", "player");
   * // [
   * //   { name: "Fire Strike", lines: ["Deal 50 fire damage"] },
   * //   { name: "Burn", lines: ["30% chance", "Deal 10 fire damage", "Apply Burning"] }
   * // ]
   *
   * // Flat list (names dropped)
   * const flat = game.buildAbilityEffectsDescription("fireball", "player", true);
   * // ["Deal 50 fire damage", "30% chance", "Deal 10 fire damage", "Apply Burning"]
   */
  buildAbilityEffectsDescription(abilityIdOrData: string | { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> }, characterId?: string, isFlat?: boolean, baseData?: { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> }): { name?: string, lines: string[] }[] | string[];

  /**
   * Build player-facing description lines for an ability's meta fields (range, charges, requirements).
   * Only includes meta fields that have `ingame_description` defined in ability_definitions.
   * @param abilityIdOrData - Ability template ID, or raw { meta, effects } data object
   * @param characterId - Optional character ID to get merged ability data (with modifiers). Ignored when raw data is passed.
   * @returns Array of HTML description lines
   * @example
   * const meta = game.buildAbilityMetaDescription("fireball", "player");
   * // ["Range: <b>3</b>", "Charges: <b>2</b>"]
   */
  buildAbilityMetaDescription(abilityIdOrData: string | { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> }, characterId?: string, baseData?: { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> }): string[];

  /**
   * Register a custom renderer for an ability aspect's `[v]` (and sibling `[id]`) substitution.
   * The renderer's return value (HTML string) replaces the default `<b>value</b>` wrap used by
   * `buildAbilityEffectsDescription` / `buildAbilityMetaDescription`.
   *
   * Use this to surface derived values (e.g. "20% of power (60)" instead of just "20") for
   * scaled aspects. The renderer is called with `{ value, aspects, character, ability }`:
   * - `value` — the aspect's literal authored value
   * - `aspects` — sibling aspects in the same effect (e.g. to read `damage_type`, `status_apply`)
   * - `character` — present when the tooltip is built with a `characterId`; use it to compute
   *   scaled values and append them in parens
   * - `ability` — the merged ability data (`{ meta, effects }`); useful to branch on
   *   `meta.costs`, `meta.cd`, etc.
   *
   * Renderers return already-formatted HTML (with `<b>` etc.); the engine doesn't add wrapping.
   * @example
   * game.registerAspectRenderer('damage', ({ value, character }) => {
   *   let txt = `<b>${value}% of power</b>`;
   *   if (character) txt += ` <b>(${Math.round(character.getStat('power') * value / 100)})</b>`;
   *   return txt;
   * });
   */
  registerAspectRenderer(aspectId: string, fn: (input: { value: any, aspects: Record<string, any>, character: Character | undefined, ability: { meta?: Record<string, any>, effects?: Record<string, any> } | undefined }) => string): void;

  /**
   * Register a provider that decides whether a character can currently use an ability (e.g. a battle
   * system). The fn returns true=usable / false=blocks. Multiple systems may register; an ability is
   * usable only if every checker passes. UI (e.g. AbilityCard) uses isAbilityUsable() to grey out
   * abilities the active gameplay system reports as unusable.
   */
  registerAbilityUsabilityChecker(fn: (characterId: string, abilityId: string) => boolean): void;

  /** True unless some registered usability checker blocks the ability. No checkers → usable. */
  isAbilityUsable(characterId: string, abilityId: string): boolean;

  /**
   * Merge two ability data objects (base + modifier) using type-aware logic.
   * Numbers are summed, chooseMany arrays are concatenated and deduped, other fields use last-wins.
   * @param base - Base ability data (e.g., from ability template)
   * @param modifier - Modifier data (e.g., from a status's ability_modifiers)
   * @returns Merged ability data with { meta, effects } shape
   */
  mergeAbilityData(base: any, modifier: any): { meta: Record<string, any>, effects: Record<string, Record<string, any>> };

  /**
   * Get a localized string by ID with placeholder substitution.
   * Looks up locale entry and replaces |placeholder| tokens with provided params.
   * Returns [lineId] if no locale entry found.
   * @param lineId - Locale entry ID
   * @param params - Placeholder values (e.g., { count: 5 } replaces |count|)
   * @example
   * game.getLine('welcome_message', { playerName: 'Alice' })
   */
  getLine(lineId: string, params?: Record<string, any>): string;

  // ============================================
  // Miscellaneous
  // ============================================

  /**
   * Show a notification.
   * @param message - Message to show
   * @example
   * game.showNotification("Hello, world!");
   */
  showNotification(message: string): void;

  /**
   * Check if dev mode is enabled.
   * Dev mode is enabled when localStorage has 'devMode' set to 'true'.
   * @returns true if dev mode is enabled
   * @example
   * if (game.isDevMode()) {
   *   console.log('Debug info:', someData);
   * }
   */
  isDevMode(): boolean;
}

/**
 * CharacterSkinLayerObject - Represents a skin layer for character rendering.
 *
 * Skin layers are image layers that compose a character's visual appearance.
 * They can be filtered or modified during the character_render event.
 */
interface CharacterSkinLayerObject {
  /** Unique identifier for the skin layer */
  uid: string;

  /** Skin layer ID used to reference this layer */
  id: string;

  /** The z-index of the skin layer. Higher values are rendered on top of lower values. */
  z_index?: number;

  /** Character attributes that determine which images to use for this layer */
  attributes?: string[];

  /** Images of the skin layer, dynamically built based on attributes */
  images?: Record<string, any>;

  /** Clip all image layers below this layer inside this mask boundaries */
  masks?: Record<string, any>;

  /** Custom css classes to apply to the skin layer by default */
  styles?: string[];

  /** Used for categorizing and filtering */
  tags?: string[];
}

/**
 * Character - Represents a game character with stats, traits, abilities, and equipment.
 *
 * @example
 * // Get a character and read their stats
 * const mc = game.getCharacter('mc');
 * const health = mc.getStat('health');
 * const currentHp = mc.getResource('health');
 *
 * @example
 * // Modify character traits
 * const mc = game.getCharacter('mc');
 * mc.setTrait('mood', 'happy');
 * mc.setAttribute('hair_color', 'blonde');
 */
interface Character {
  /** Unique identifier for this character instance */
  id: string;

  /** Template ID this character was created from */
  templateId: string;

  /** Tags for this character */
  tags: string[];

  /** Custom actions registered on this character */
  actions: Record<string, any>;

  /** Set of skill tree IDs available to this character */
  skillTrees: Set<string>;

  /** Array of skills this character has learned */
  learnedSkills: Array<{ skillTreeId: string; id: string; level: number }>;

  /** Equipment slots on this character */
  itemSlots: ItemSlot[];

  /** Status effects currently applied to this character. Use getStatuses() to iterate. */
  statuses: Map<string, Status>;

  /** Character traits (key-value pairs for custom data) */
  traits: Record<string, any>;

  /** Character attributes (string key-value pairs, e.g., hair_color, eye_color) */
  attributes: Record<string, string>;

  /** Set of skin layer IDs currently active on this character */
  skinLayers: Set<string>;

  /** Set of ability IDs this character has */
  abilities: Set<string>;

  /** Modifiers applied to abilities from statuses */
  abilityModifiers: Record<string, any>;

  /** CSS classes applied to specific skin layers */
  skinLayerStyles: Map<string, string[]>;

  /** Runtime clip-path polygon per skin layer id (e.g. hair trimmed under a hat). Set from a character_render listener; not persisted (re-derived each render). */
  skinLayerClips: Map<string, string>;

  /**
   * Rendered skin layers for display. Set during character_render event.
   * Can be reassigned in character_render listeners to filter/modify displayed layers.
   */
  renderedLayers: CharacterSkinLayerObject[];

  // ============================================
  // ID Methods
  // ============================================

  /**
   * Get the character's ID.
   * @returns The character ID
   * @example
   * const id = character.getId();
   */
  getId(): string;

  /**
   * Set the character's ID.
   * Also updates the private inventory ID to match.
   * @param id - The new character ID
   * @example
   * character.setId('new_character_id');
   */
  setId(id: string): void;

  // ============================================
  // Skill Tree Methods
  // ============================================

  /**
   * Add a skill tree to this character's available skill trees.
   * @param skillTreeId - The skill tree ID to add
   * @example
   * character.addSkillTree('combat_skills');
   */
  addSkillTree(skillTreeId: string): void;

  /**
   * Remove a skill tree from this character's available skill trees.
   * @param skillTreeId - The skill tree ID to remove
   * @example
   * character.removeSkillTree('combat_skills');
   */
  removeSkillTree(skillTreeId: string): void;

  /**
   * Learn a skill from a skill tree.
   * If the skill is already learned, increases its level (up to max).
   * @param skillTreeId - The skill tree ID
   * @param id - The skill slot ID (unique ID in the tree)
   * @param level - Number of levels to learn (default: 1)
   * @example
   * character.learnSkill('combat_skills', 'fireball', 1);
   */
  learnSkill(skillTreeId: string, id: string, level?: number): void;

  /**
   * Unlearn a skill, removing it from the character.
   * Refunds currency if the skill tree has a refund_factor set.
   * @param skillTreeId - The skill tree ID
   * @param id - The skill slot ID
   * @example
   * character.unlearnSkill('combat_skills', 'fireball');
   */
  unlearnSkill(skillTreeId: string, id: string): void;

  /**
   * Generate a status ID for a skill.
   * @param skillTreeId - The skill tree ID
   * @param skillSlotId - The skill slot ID
   * @returns Status ID in format: _skill_[skillTreeId]_[skillSlotId]
   */
  getSkillStatusId(skillTreeId: string, skillSlotId: string): string;

  // ============================================
  // Inventory Methods
  // ============================================

  /**
   * Set the character's private inventory.
   * @param inventory - Inventory ID string or Inventory instance
   * @example
   * character.setPrivateInventory('mc_backpack');
   */
  setPrivateInventory(inventory: string | Inventory): void;

  /**
   * Get the character's private inventory.
   * @returns The private inventory or null if not set
   */
  getPrivateInventory(): Inventory | null;

  /**
   * Get the inventory to use for equipping items.
   * Returns party inventory if character is in party, otherwise private inventory.
   * @returns The relevant inventory or null
   */
  getPartyInventory(): Inventory | null;

  /**
   * Get all items currently equipped by this character.
   * @returns Array of equipped items
   */
  getEquippedItems(): Item[];

  /**
   * Equip an item to this character.
   * If the item is already equipped, logs an error and does nothing.
   * If the item is not in the character's inventory, it is automatically added first.
   * @param item - The item to equip (Item instance or uid string)
   * @param slotId - Optional: specific slot type to equip to
   * @param slotIndex - Optional: specific slot index (when multiple slots of same type exist)
   * @example
   * character.equipItem("item_uid_123");           // Auto-find slot
   * character.equipItem(swordItem);                // Using Item instance
   * character.equipItem("item_uid_123", "weapon"); // Specific slot type
   * character.equipItem("item_uid_123", "ring", 1); // Specific slot index
   *
   * // Item not in inventory? It's added automatically
   * const sword = game.createItem("iron_sword");
   * character.equipItem(sword); // Added to inventory and equipped
   */
  equipItem(item: Item | string, slotId?: string, slotIndex?: number): void;

  /**
   * Unequip an item from this character.
   * @param item - The item to unequip (Item instance or uid string)
   * @example
   * character.unequipItem("item_uid_123");
   * character.unequipItem(swordItem);
   */
  unequipItem(item: Item | string): void;

  // ============================================
  // Status Methods
  // ============================================

  /**
   * Get the core status (first status, contains base character data).
   * @returns The core status
   */
  getCoreStatus(): Status;

  /**
   * Every write the game made to the core status, in the form it was written — what save restoration
   * replays after rebuilding the character from its template. Filled by `setStat` / `update` (as
   * `statPins`), `addStat` (as `stats`), `setTrait`, `setAttribute`, `addSkinLayers` / `removeSkinLayers`
   * and `addAbility` / `removeAbility`. Writes made inside the restoration pass and its hooks are not
   * recorded. Read-only: write through those methods.
   */
  readonly coreWrites: {
    statPins: Record<string, number>;
    stats: Record<string, number>;
    traits: Record<string, any>;
    attributes: Record<string, string>;
    skinLayers: Record<string, boolean>;
    abilities: Record<string, boolean>;
  };

  /**
   * Add a status effect to the character.
   * If status already exists, calls applyInstance (refresh single-stack / append multi-stack).
   * @param status - The status to add (typically from game.createStatus(id))
   * @param applyArgs - Optional stacks / duration / source overrides for this apply
   * @example
   * character.addStatus(game.createStatus('poison'), { stacks: 3, duration: 5, source: caster.id });
   */
  addStatus(status: Status, applyArgs?: { stacks?: number; duration?: number; source?: string }): void;

  /**
   * Tick one status's duration by `amount` and drop expired instances.
   * Removes the whole status if no instances remain. Fires `status_expired` per expired instance.
   * @example
   * character.tickStatusDuration('poison', 1);
   */
  tickStatusDuration(id: string, amount?: number): void;

  /**
   * Remove a status effect by ID.
   * @param id - The status ID to remove
   * @example
   * character.removeStatus('poison');
   */
  removeStatus(id: string): void;

  /**
   * Get a status by ID, or undefined if the character doesn't have it.
   * @param id - The status ID
   * @returns The status, or undefined if not present
   * @example
   * const stacks = character.getStatus('poison')?.currentStacks ?? 0;
   * if (!character.hasStatus('haste')) { ... }
   */
  getStatus(id: string): Status | undefined;

  /**
   * The live status an equipped item is granting this character, or undefined when the item
   * grants none or is not equipped. Mutate it in place (stats, abilityModifiers, …) and call
   * reevaluate() to apply the change — no need to rebuild the status.
   * @example
   * const status = character.getItemStatus(gem);
   * for (const mod of status.abilityModifiers) mod.requires_status = 'chosen_pussy';
   * character.reevaluate();
   */
  getItemStatus(item: Item | string): Status | undefined;

  /**
   * Recompute everything derived from this character's statuses — stats, traits, abilities,
   * ability modifiers, skin layers. Called automatically whenever a status is added, removed
   * or restacked; call it yourself only after mutating a status object by hand.
   */
  reevaluate(): void;

  /** Check if the character has a status with the given ID. */
  hasStatus(id: string): boolean;

  /**
   * Get all status effects on this character.
   * @returns Array of statuses
   * @example
   * const statuses = character.getStatuses();
   * const boons = statuses.filter(s => s.tags?.includes('boon'));
   */
  getStatuses(): Status[];

  /**
   * Set a status's stack count with proper resource adjustment.
   * Use this instead of direct `status.currentStacks` assignment when you need
   * replenishable resources (like health) to adjust with the stat change.
   * @param statusId - The status ID
   * @param newStacks - The new stack count
   * @throws Error if status doesn't exist
   * @example
   * character.setStatusStacks("power_buff", 3);
   */
  setStatusStacks(statusId: string, newStacks: number): void;

  /**
   * Add stacks to a status with proper resource adjustment.
   * Use this instead of `status.addStacks()` when you need replenishable
   * resources (like health) to adjust with the stat change.
   * @param statusId - The status ID
   * @param amount - Number of stacks to add (default: 1)
   * @returns true if stacks were added successfully
   * @throws Error if status doesn't exist
   * @example
   * character.addStatusStacks("poison", 2);
   */
  addStatusStacks(statusId: string, amount?: number): boolean;

  /**
   * Remove stacks from a status (longest-remaining-duration instances first; permanent counts as longest) with proper resource adjustment.
   * Removes the status entirely if it drops to 0 stacks. Use this instead of reaching into
   * the Status object — status mutation is engine-level.
   * @param statusId - The status ID
   * @param amount - Number of stacks to remove (default: 1)
   * @returns the number of stacks actually removed (0 if the status isn't present)
   * @example
   * character.removeStatusStacks("stagger", 2);
   */
  removeStatusStacks(statusId: string, amount?: number): number;

  // ============================================
  // Trait & Attribute Methods
  // ============================================

  /**
   * Get a trait value by key.
   * @param key - The trait key
   * @returns The trait value or null if not set
   * @throws Error if trait key doesn't exist in schema
   * @example
   * const mood = character.getTrait('mood');
   */
  getTrait(key: string): any | null;

  /**
   * Set a trait value on the character's core status.
   * @param key - The trait key
   * @param value - The value to set
   * @throws Error if trait key doesn't exist in schema
   * @example
   * character.setTrait('mood', 'happy');
   */
  setTrait(key: string, value: any): void;

  /**
   * Get an attribute value by key.
   * @param key - The attribute key
   * @returns The attribute value or null if not set
   * @throws Error if attribute key doesn't exist in schema
   * @example
   * const hairColor = character.getAttribute('hair_color');
   */
  getAttribute(key: string): string | null;

  /**
   * Set an attribute value on the character's core status.
   * @param key - The attribute key
   * @param value - The value to set
   * @throws Error if attribute key doesn't exist in schema
   * @example
   * character.setAttribute('hair_color', 'blonde');
   */
  setAttribute(key: string, value: string): void;

  // ============================================
  // Spine Animation Methods
  // ============================================

  /** Whether this character has a default spine config (no view). */
  isSpineCharacter(): boolean;

  /** Check if a spine config exists for the given view name. _default and '' are equivalent. */
  isSpineForView(view: string): boolean;

  /** Get the default spine config (no view). Returns null if not defined. */
  getDefaultSpine(): { atlas: string, skeleton: string, artDx: number, artDy: number, artScale: number } | null;

  /**
   * Get spine config for a specific view. Returns null if no config exists for that view.
   * Each spine entry carries its own art_dx/art_dy/art_scale tuning.
   * @param view - View name (e.g. "back", "side"). _default and '' are equivalent.
   * @returns Spine config or null
   */
  getSpineForView(view: string): { atlas: string, skeleton: string, artDx: number, artDy: number, artScale: number } | null;

  /**
   * Get the per-spine art offset for the given view. Reads only from the spine entry's
   * own art_dx/art_dy/art_scale fields — no fallback to character traits.
   * @param view - View name. _default and '' are equivalent.
   */
  getSpineArtOffset(view?: string): { dx: number, dy: number, scale: number };

  /**
   * Get the static (non-spine) art placement for the given view, resolved from the
   * template's/statuses' `static_art: [{view, art_dx, art_dy, art_scale}]` entries
   * (merged per view, last status wins per field). No cross-view fallback — a view
   * without an entry is neutral (dx 0, dy 0, scale 1). Tuned in the Art Manager.
   * @param view - View name. _default and '' are equivalent.
   */
  getStaticArtOffset(view?: string): { dx: number, dy: number, scale: number };

  /**
   * The part of the body that takes clicks in a view, in % of the body's square in its slot
   * (set per view in the Art Manager's Hit Area tab). It is centred on the square's middle line.
   */
  getHitArea(view?: string): { y: number, width: number, height: number };

  /**
   * Set/patch the static art placement for a view at runtime. Unset fields keep
   * their current value. Writes to the core status, so the change persists in
   * saves; statuses with their own static_art for the same view still override.
   * @example
   * character.setStaticArtOffset({ scale: 0.5 }, 'back');
   */
  setStaticArtOffset(offset: { dx?: number; dy?: number; scale?: number }, view?: string): void;

  /** Spine configs keyed by view ('' = default, 'back' = back view, etc.). Accumulated from statuses, last wins per view. */
  spineViews: Map<string, { atlas: string, skeleton: string, artDx: number, artDy: number, artScale: number }>;

  /** Static art placement keyed by view, same key scheme as spineViews. Accumulated from statuses, last wins per field per view. */
  staticArtViews: Map<string, { artDx?: number, artDy?: number, artScale?: number }>;

  /**
   * Get image layers filtered by requested view. _default and '' are equivalent.
   * @param view - Optional view name to filter by
   */
  getImageLayersForView(view?: string): any[];

  /** Whether this character has art authored for a view — a spine entry or skin layers tagged with it. */
  hasArtForView(view: string): boolean;

  /**
   * The view this character is staged with in scenes, from the `scene_view` trait
   * (chooseOne over Characters > Views). A view the character has no art for falls
   * back to the default. Returns '' for the default view.
   */
  getSceneView(): string;

  /**
   * Get the list of Spine skin names derived from the character's current attributes.
   * Convention-based: each attribute value becomes a Spine skin name.
   * @returns Array of Spine skin names to combine
   */
  getSpineSkins(): string[];

  /**
   * Check if a spine animation name exists for the given view.
   * Populated by CharacterDollSpine on load. Returns false if spine hasn't loaded yet.
   * @param animation - Animation name to check (e.g. 'attack', 'hit', 'idle_wounded')
   * @param view - Optional view name (default: '' for default spine)
   */
  hasSpineAnimation(animation: string, view?: string): boolean;

  /**
   * Get the current track-to-animation mapping based on character attributes.
   * Animations are grouped by underscore prefix (e.g. belly_0, face_idle).
   * Track 0 = base animation (no underscore), Tracks 1+ = attribute-driven groups.
   * @param view - Optional view name (default: '' for default spine)
   * @returns Map of track number to animation name
   */
  getSpineTrackAnimations(view?: string): Map<number, string>;

  /**
   * Register available spine animation names for a view. Called by CharacterDollSpine on load.
   * Also builds animation groups for attribute-driven multi-track playback.
   * @param view - View name ('' for default)
   * @param names - Array of animation names from the skeleton data
   */
  setAvailableSpineAnimations(view: string, names: string[]): void;

  // ============================================
  // Stat & Resource Methods
  // ============================================

  /**
   * Get a stat's computed value directly as a number.
   * Works reactively in Vue templates and computed properties.
   * @param name - The stat name
   * @returns The stat value
   * @throws Error if stat doesn't exist in schema
   * @example
   * const maxHealth = character.getStat('health');
   */
  getStat(name: string): number;

  /**
   * Base value of a stat: the sum of its `stats` contributions across the character's statuses,
   * WITHOUT running any stat computers.
   *
   * Use this inside a `registerStatComputer` callback instead of getStat — getStat invokes every
   * computer for the requested stat, so calling it from within a computer recurses infinitely.
   * getBaseStat is computer-free and safe; for a stat no computer contributes to (e.g. a primary
   * attribute) it equals getStat, and it still includes item/buff contributions (an equipped item's
   * stats live on its own status).
   * @param name - The stat name
   * @returns Summed base value across statuses (0 if nothing contributes)
   * @example
   * game.registerStatComputer('attributes', (character) => ({
   *   dodge: character.getBaseStat('agility'),   // NOT getStat — would recurse
   * }));
   */
  getBaseStat(name: string): number;

  /**
   * Check if the character has a stat defined in any of their statuses
   * (core/template stats, starting statuses, buffs, equipment, etc.).
   * @param statId - The stat name
   * @example
   * if (character.hasStat('rage')) { ... }
   */
  hasStat(statId: string): boolean;

  /**
   * Stat ids of one character-sheet group (a Stat Groups entry) that this character carries,
   * in stat order. A stat counts when a status defines it or a computer gives it a non-zero
   * value — the same rule the sheet uses. Pass `_ungrouped` for stats with no group, and
   * `_resources` / `_stats` for the built-in split of those.
   * @param groupId - The stat group id
   * @param includeHidden - Also return hidden stats (default false)
   * @example
   * for (const statId of character.getStatsByGroup('combat')) {
   *   console.log(statId, character.getStat(statId));
   * }
   */
  getStatsByGroup(statGroupId: string, includeHidden?: boolean): string[];

  /**
   * Values of one stat group as `{ statId: value }`, same membership as getStatsByGroup.
   * @example
   * const combat = character.getStatValuesByGroup('combat'); // { power: 40, speed: 105 }
   */
  getStatValuesByGroup(groupId: string, includeHidden?: boolean): Record<string, number>;

  /**
   * Set the base value of a stat on the character's core status.
   * Save restoration keeps this exact value even after the template's changes — use `addStat`
   * for a change relative to the template.
   * @param name - The stat name
   * @param value - The value to set
   * @throws Error if stat doesn't exist in schema
   * @example
   * character.setStat('semen_collected_potency', 42);
   */
  setStat(name: string, value: number): void;

  /**
   * Add to a stat's base value on the character's core status (a negative amount subtracts).
   * Save restoration puts the amount back on top of the template's current value, so a retuned
   * template still reaches the save. The `stat` action's `+=` / `-=` use it.
   * @param name - The stat name
   * @param amount - How much to add
   * @throws Error if stat doesn't exist in schema
   * @example
   * character.addStat('charisma', 1);
   */
  addStat(name: string, amount: number): void;

  /**
   * Get a stat's reactive ComputedRef.
   * Use when you need the ref itself (e.g., for watch() or storing).
   * @param name - The stat name
   * @returns Reactive ref that updates when stat changes
   * @throws Error if stat doesn't exist in schema
   * @example
   * const healthRef = character.getStatRef('health');
   * watch(healthRef, (newVal) => console.log('Health changed:', newVal));
   */
  getStatRef(name: string): { value: number };

  /**
   * Get the current value of a resource (e.g., current HP).
   * @param name - The resource/stat name
   * @returns The current resource value
   * @throws Error if stat doesn't exist or isn't a resource
   * @example
   * const currentHp = character.getResource('health');
   */
  getResource(name: string): number;

  /**
   * Add to a resource value (can be negative to subtract).
   * Value is clamped between 0 and the stat's max value.
   * @param name - The resource/stat name
   * @param value - Amount to add (negative to subtract)
   * @throws Error if stat doesn't exist or isn't a resource
   * @example
   * character.addResource('health', -10); // Take 10 damage
   * character.addResource('health', 20);  // Heal 20
   */
  addResource(name: string, value: number): void;

  /**
   * Set a resource to a specific value.
   * Value is clamped between 0 and the stat's max value.
   * @param name - The resource/stat name
   * @param value - The value to set
   * @throws Error if stat doesn't exist or isn't a resource
   * @example
   * character.setResource('health', 50);
   */
  setResource(name: string, value: number): void;

  /**
   * Get the ratio of current resource to max stat value.
   * @param name - The resource/stat name
   * @returns Ratio between 0 and 1
   * @throws Error if stat doesn't exist or isn't a resource
   * @example
   * const healthPercent = character.getResourceRatio('health'); // 0.75 = 75%
   */
  getResourceRatio(name: string): number;

  // ============================================
  // Skin Layer Methods
  // ============================================

  /**
   * Add skin layers to the character.
   * @param layers - Array of skin layer IDs to add
   * @throws Error if any skin layer doesn't exist
   * @example
   * character.addSkinLayers(['armor_plate', 'helmet']);
   */
  addSkinLayers(layers: string[]): void;

  /**
   * Remove skin layers from the character.
   * @param layers - Array of skin layer IDs to remove
   * @example
   * character.removeSkinLayers(['armor_plate', 'helmet']);
   */
  removeSkinLayers(layers: string[]): void;

  /**
   * Put the character's look – attributes and skin layers – back to its template's, keeping
   * everything else (stats, statuses, traits, inventory). Does nothing for a character with no template.
   * @example
   * game.getCharacter('guard')?.resetLooksToTemplate();
   */
  resetLooksToTemplate(): void;

  /**
   * Add an ability to the character's core status (persists through reevaluate and save/load).
   * @param abilityId - The ability template ID to add
   * @throws Error if the ability template doesn't exist
   * @example
   * character.addAbility('fireball');
   */
  addAbility(abilityId: string): void;

  /**
   * Remove an ability from the character's core status.
   * @param abilityId - The ability template ID to remove
   * @example
   * character.removeAbility('fireball');
   */
  removeAbility(abilityId: string): void;

  /**
   * Get the set of active skin layer IDs.
   * @returns Set of skin layer IDs
   */
  getSkinLayers(): Set<string>;

  /**
   * Set (overwrite) the CSS style classes for a specific skin layer.
   * @param layerId - The skin layer ID
   * @param styles - Array of CSS class names or a single class name
   * @throws Error if skin layer not found on character
   * @example
   * character.setSkinLayerStyle('face', ['blushing', 'sweating']);
   */
  setSkinLayerStyle(layerId: string, styles: string | string[]): void;

  /**
   * Add a CSS style class to a specific skin layer (won't add duplicates).
   * @param layerId - The skin layer ID
   * @param styleClass - The CSS class name to add
   * @throws Error if skin layer not found on character
   * @example
   * character.addSkinLayerStyle('face', 'blushing');
   */
  addSkinLayerStyle(layerId: string, styleClass: string): void;

  /**
   * Remove a CSS style class from a specific skin layer.
   * @param layerId - The skin layer ID
   * @param styleClass - The CSS class name to remove
   * @throws Error if skin layer not found on character
   * @example
   * character.removeSkinLayerStyle('face', 'blushing');
   */
  removeSkinLayerStyle(layerId: string, styleClass: string): void;

  /**
   * Clip a skin layer to a polygon at render time (keep-inside clip-path, image-space
   * coordinates — same contract as skin-layer keep masks). Typically called from a
   * character_render listener; the reactive map re-renders the doll immediately.
   * @param layerId - The skin layer ID (e.g. 'hair_front')
   * @param polygon - A CSS polygon string, e.g. "polygon(10% 10%, 90% 10%, 50% 90%)"
   * @throws Error if skin layer not found on character
   * @example
   * character.setSkinLayerClip('hair_front', hatClipPolygon);
   */
  setSkinLayerClip(layerId: string, polygon: string): void;

  /**
   * Remove a skin layer's runtime clip (see setSkinLayerClip).
   * @param layerId - The skin layer ID
   * @example
   * character.clearSkinLayerClip('hair_front');
   */
  clearSkinLayerClip(layerId: string): void;

  // ============================================
  // Ability Methods
  // ============================================

  /**
   * Get all final computed abilities (base + modifiers merged).
   * @returns Reactive computed object of abilities
   * @example
   * const abilities = character.getAbilities();
   * // Returns:
   * // {
   * //   fireball: {
   * //     meta: { name: "Fireball", icon: "path/to/icon.png", cooldown_base: 3 },
   * //     effects: {
   * //       main_damage: { damage: 50, damage_type: "fire" },
   * //       burn: { damage: 10, damage_type: "fire" }
   * //     }
   * //   },
   * //   water_splash: { meta: {...}, effects: {...} }
   * // }
   */
  getAbilities(): Record<string, { meta: Record<string, any>; effects: Record<string, Record<string, any>> }>;

  /**
   * Get a specific final computed ability by ID.
   * @param abilityId - The ability ID
   * @returns The ability object or undefined if not found
   * @example
   * const fireball = character.getAbility('fireball');
   * // Returns:
   * // {
   * //   meta: { name: "Fireball", icon: "path/to/icon.png", cooldown_base: 3 },
   * //   effects: {
   * //     main_damage: { damage: 50, damage_type: "fire" },
   * //     burn: { damage: 10, damage_type: "fire" }
   * //   }
   * // }
   *
   * // Access effect data:
   * for (const effectId in fireball.effects) {
   *   const aspects = fireball.effects[effectId];
   *   console.log(effectId, aspects.damage); // "main_damage" 50
   * }
   */
  getAbility(abilityId: string): { meta: Record<string, any>; effects: Record<string, Record<string, any>> } | undefined;

  /**
   * Returns abilities organized by ability_groups data.
   * If no abilities have a group assigned, returns useGroups: false with all ability IDs in a single flat group.
   * If any ability has a group, returns useGroups: true with sorted groups and their ability IDs.
   */
  getGroupedAbilities(): { useGroups: boolean; groups: { id: string; name: string; abilityIds: string[] }[] };

  // ============================================
  // Item Slot Methods
  // ============================================

  /**
   * Add an equipment slot to the character.
   * @param id - Unique ID for this slot instance
   * @param slotId - The slot type ID (from item_slots schema)
   * @param x - X position for UI
   * @param y - Y position for UI
   * @returns The created ItemSlot
   * @throws Error if slot type doesn't exist
   * @example
   * character.addItemSlot('main_hand_1', 'weapon_slot', 100, 200);
   */
  addItemSlot(id: string, slotId: string, x: number, y: number): ItemSlot;

  /**
   * Get an item slot by its unique ID.
   * @param id - The slot's unique ID
   * @returns The ItemSlot or null if not found
   */
  getItemSlotById(id: string): ItemSlot | null;

  /**
   * Get all item slots on this character.
   * @returns Array of ItemSlots
   */
  getItemSlots(): ItemSlot[];

  /**
   * The item equipped in a slot instance, or null when the slot is empty.
   * @param slotId - The slot instance id (as declared in the character's item_slots)
   * @example
   * const gem = character.getItemInSlot('insert_pussy');
   */
  getItemInSlot(slotId: string): Item | null;

  /**
   * Remove an item slot from the character.
   * @param slot - The ItemSlot to remove
   */
  removeItemSlot(slot: ItemSlot): void;

  /**
   * Get all item slots of a specific slot type.
   * @param slotId - The slot type ID
   * @returns Array of ItemSlots matching the type
   * @example
   * const weaponSlots = character.getItemSlotsBySlotId('weapon_slot');
   */
  getItemSlotsBySlotId(slotId: string): ItemSlot[];

  /**
   * Get all slots where an item can be equipped.
   * @param item - The item to check
   * @returns Array of compatible ItemSlots
   */
  getAvailableSlotsForItem(item: Item): ItemSlot[];

  /**
   * What equipping an item would change: one entry per slot instance that accepts it, in the
   * character's slot order, each against whatever that slot holds now (`equipped: null` when empty).
   * Compares the stats each item grants in that slot (`game.getItemStats()`, so `item_stats`
   * applies), times the stacks each would hold. Empty for an equipped item or one no slot accepts.
   * @param item - The unequipped item to compare
   * @returns One comparison per compatible slot
   * @example
   * for (const c of character.compareItem(ring)) {
   *   console.log(c.slotName, c.equipped?.getName() ?? 'empty', c.stats); // { crit_chance: 2, dodge: -6 }
   * }
   */
  compareItem(item: Item): ItemComparison[];

  // ============================================
  // Update & Utility Methods
  // ============================================

  /**
   * Bulk update character data (stats, traits, attributes, skin_layers).
   * @param data - Object containing updates
   * @example
   * character.update({
   *   stats: { strength: 10 },
   *   traits: { mood: 'happy' },
   *   attributes: { hair_color: 'red' }
   * });
   */
  update(data: {
    stats?: Record<string, number>;
    traits?: Record<string, any>;
    attributes?: Record<string, string>;
    skin_layers?: Record<string, any>;
  }): void;

  /**
   * Get the character's display name (from 'name' trait).
   * @returns The character's name or "undefined" if not set
   */
  getName(): string;
}

/**
 * Property - A typed global variable with optional min/max bounds.
 * Properties can hold numbers, booleans, strings, or arrays.
 * Use properties for game-wide values like currencies, flags, settings, and counters.
 *
 * @example
 * // Track a value
 * const corruption = game.getProperty('corruption');
 * corruption.addCurrentValue(10); // Gain 10 corruption
 *
 * @example
 * // Track game progress
 * const questsCompleted = game.getProperty('quests_completed');
 * questsCompleted.addCurrentValue(1);
 *
 * @example
 * // Toggle a game setting
 * const hardMode = game.getProperty('hard_mode');
 * hardMode.switch(); // Toggle on/off
 */
interface Property {
  /** Unique identifier for this property */
  id: string;

  /** Display name of the property */
  name?: string;

  /** Data type of this property */
  type: 'number' | 'boolean' | 'string' | 'array' | 'object';

  /** Decimal precision for number types (e.g., 2 = two decimal places) */
  precision?: number;

  /** Whether negative values are allowed (for number types) */
  isNegative?: boolean;

  /** The default value this property was initialized with */
  defaultValue?: number | boolean | string | any[] | Record<string, any>;

  /** Whether the value can exceed maxValue (for number types) */
  canOverflow?: boolean;

  /**
   * Whether this property is constant and excluded from save files.
   * Constant properties cannot be modified at runtime - any attempt to change
   * the value will log a warning and be ignored.
   * Use this for game constants that modders can override in property definitions.
   */
  skipSave: boolean;

  /**
   * The current value of the property.
   * For number types, setting this value will automatically apply clamping and precision.
   * For constant properties (skipSave=true), attempting to set this will be ignored.
   * @example
   * const corruption = game.getProperty('corruption');
   * corruption.currentValue = 50;
   * console.log(corruption.currentValue); // 50
   */
  currentValue: any;

  // ============================================
  // Value Accessors
  // ============================================

  /**
   * Get the current value of the property.
   * @returns The current value
   * @example
   * const value = game.getProperty('corruption').getCurrentValue();
   */
  getCurrentValue(): number | boolean | string | any[] | Record<string, any> | undefined;

  /**
   * Set the current value of the property.
   * For number types, the value will be clamped to min/max bounds and precision applied.
   * For constant properties (skipSave=true), this will log a warning and be ignored.
   * @param value - The new value to set
   * @example
   * game.getProperty('corruption').setCurrentValue(100);
   */
  setCurrentValue(value: number | boolean | string | any[] | Record<string, any>): void;

  /**
   * Add a value to the current value (number types only).
   * The result will be clamped to min/max bounds.
   * @param valueToAdd - The amount to add (can be negative to subtract)
   * @example
   * // Increase corruption
   * game.getProperty('corruption').addCurrentValue(10);
   *
   * // Decrease corruption
   * game.getProperty('corruption').addCurrentValue(-5);
   */
  addCurrentValue(valueToAdd: number): void;

  // ============================================
  // Min/Max Value Management (Number Types Only)
  // ============================================

  /**
   * Get the minimum allowed value (number types only).
   * @returns The minimum value, or undefined if not set
   * @example
   * const minRep = game.getProperty('reputation').getMinValue(); // -100
   */
  getMinValue(): number | undefined;

  /**
   * Set the minimum allowed value (number types only).
   * If the current value is below the new minimum, it will be clamped.
   * @param value - The new minimum value, or undefined to remove the limit
   * @example
   * game.getProperty('reputation').setMinValue(-100);
   */
  setMinValue(value: number | undefined): void;

  /**
   * Add to the minimum value (number types only).
   * @param valueToAdd - The amount to add to the minimum
   * @example
   * game.getProperty('reputation').addMinValue(-50); // Lower the minimum reputation floor
   */
  addMinValue(valueToAdd: number): void;

  /**
   * Get the maximum allowed value (number types only).
   * @returns The maximum value, or undefined if not set
   * @example
   * const maxRep = game.getProperty('reputation').getMaxValue(); // 100
   */
  getMaxValue(): number | undefined;

  /**
   * Set the maximum allowed value (number types only).
   * If the current value exceeds the new maximum (and canOverflow is false), it will be clamped.
   * @param value - The new maximum value, or undefined to remove the limit
   * @example
   * game.getProperty('reputation').setMaxValue(150); // Raise the reputation cap
   */
  setMaxValue(value: number | undefined): void;

  /**
   * Add to the maximum value (number types only).
   * @param valueToAdd - The amount to add to the maximum
   * @example
   * game.getProperty('reputation').addMaxValue(20); // Increase max reputation by 20
   */
  addMaxValue(valueToAdd: number): void;

  // ============================================
  // Utility Methods
  // ============================================

  /**
   * Get the ratio of current value to maximum value (number types only).
   * Useful for progress bars, gauges, etc.
   * @returns A number between 0 and 1 (or greater if canOverflow is true). Returns 1 if maxValue is not set or is 0.
   * @example
   * const reputation = game.getProperty('reputation');
   * // reputation.currentValue = 75, reputation.maxValue = 100
   * console.log(reputation.getRatio()); // 0.75
   *
   * // Use for a progress bar width
   * const barWidth = reputation.getRatio() * 100 + '%';
   */
  getRatio(): number;

  /**
   * Toggle the value between true and false (boolean types only).
   * @example
   * const isVisible = game.getProperty('show_minimap');
   * isVisible.switch(); // Toggle visibility
   */
  switch(): void;
}

/**
 * An item's readable text. `book` and `scroll` open the reader on a `$template`
 * (`source` = dungeon id + template id); `scene` plays a scene in the dialogue box, one paragraph per page.
 */
interface ItemReadable {
  type: 'book' | 'scroll' | 'scene';
  source: string;
}

/**
 * Item - A game item that can be stored in inventories, equipped, traded, or used.
 * Items have traits (dynamic properties) and can be stacked.
 *
 * @example
 * // Get an item and check its properties
 * const sword = inventory.getFirstItemById('iron_sword');
 * console.log(sword.getName()); // "Iron Sword"
 * console.log(sword.getWeight()); // 5
 *
 * @example
 * // Check item trading
 * if (item.isTradable()) {
 *   const price = item.getPrice('gold');
 *   console.log(`Costs ${price} gold`);
 * }
 *
 * @example
 * // Work with item tags
 * if (item.hasTag('weapon')) {
 *   // Handle weapon-specific logic
 * }
 */
interface Item {
  /** Template ID this item was created from */
  id: string;

  /** Unique instance identifier for this specific item */
  uid: string;

  /** Dynamic properties of the item (e.g., name, damage, weight, rarity) */
  traits: Record<string, any>;

  /** Item category id (from item_categories) */
  category: string;

  /** Status effect data applied when item is equipped */
  statusObject: any;

  /** Action handlers for item events (e.g., item_equip_before, item_use) */
  actions: any;

  /** Choice IDs available when using this item */
  choices: string[];

  /**
   * The item's own copy of its readable definition. Read it through getReadable(): the registered
   * template's value wins, and this copy only counts for an item made from an inline template object.
   */
  readable: ItemReadable | null;

  /** What the Read choice opens: the template's readable, else the item's own; null when not readable. */
  getReadable(): ItemReadable | null;

  /**
   * Base price of the item in various currencies.
   * Format: { currency_id: amount }
   */
  price: Record<string, number>;

  /**
   * Trade prices used during active trades.
   * Set when trade opens, can be modified by 'trade_init' event.
   */
  tradePrice: {
    /** Price when player sells to trader */
    player: Record<string, number>;
    /** Price when player buys from trader */
    trader: Record<string, number>;
  };

  /** Whether this item is a currency (used for trading/crafting costs) */
  is_currency: boolean;

  /** Whether this item can be consumed for one-time effects */
  is_consumable: boolean;

  /** Duration in turns for the status applied on consume. -1 = permanent */
  consume_duration: number;

  /** Max stacks for the consume status. -1 = unlimited. Same item consumed again adds stacks */
  consume_max_stacks: number;

  /** Percentage of max resource to restore/reduce on consume. Keys are resource stat IDs */
  consume_percentage: Record<string, number>;

  /** Flat amount of resource to restore/reduce on consume. Keys are resource stat IDs */
  consume_absolute: Record<string, number>;

  /** Polarity of the consume status: 'positive', 'neutral', or 'negative' */
  consume_polarity: string;

  /** Equipment slot IDs this item can be equipped to */
  slots: string[];

  /** Tags for categorizing and filtering items */
  tags: string[];

  /** Whether this item is currently equipped */
  isEquipped: boolean;

  /** Current stack quantity */
  quantity: number;

  /** When this stack last gained units in its inventory (`Date.now()` ms; 0 = never stamped). Set by `addItem`; an unequip keeps the old value. Drives the inventory's Recent sort. */
  addedAt: number;

  // ============================================
  // Trading Methods
  // ============================================

  /**
   * Check if item has a price defined (is tradable).
   * @returns true if item has at least one price entry
   * @example
   * if (item.isTradable()) {
   *   console.log('This item can be bought/sold');
   * }
   */
  isTradable(): boolean;

  /**
   * Whether this item may be thrown away at all — the engine's own rule, shared by every discard UI
   * (the item card's Drop choice, the experience plugin's reward-panel trash button). Equipped gear
   * is unequipped rather than discarded, and anything of quest rarity is never throwable. Check it
   * alongside the `item_discard_render` emitter, which carries the game's own protected kinds, when
   * adding a discard button of your own.
   * @example
   * const canDiscard = item.isDiscardable() && game.trigger('item_discard_render', item, character);
   */
  isDiscardable(): boolean;

  /**
   * Get the price of the item.
   * @param currency - Optional specific currency to get price for
   * @returns Price for specific currency (number), or all prices (Record)
   * @example
   * // Get gold price
   * const goldCost = item.getPrice('gold'); // 100
   *
   * // Get all prices
   * const allPrices = item.getPrice(); // { gold: 100, gems: 5 }
   */
  getPrice(currency?: string): number | Record<string, number>;

  // ============================================
  // Tag Methods
  // ============================================

  /**
   * Get all tags on this item.
   * @returns Array of tag strings
   */
  getTags(): string[];

  /**
   * Check if item has a specific tag.
   * @param tag - Tag to check for
   * @returns true if item has the tag
   * @example
   * if (item.hasTag('consumable')) {
   *   // Show use button
   * }
   */
  hasTag(tag: string): boolean;

  // ============================================
  // Stacking Methods
  // ============================================

  /**
   * Get the maximum stack size for this item.
   * @returns Max stack size. 1 = non-stackable, -1 = unlimited stacking
   * @example
   * if (item.maxStack() > 1) {
   *   console.log('This item is stackable');
   * }
   */
  maxStack(): number;

  // ============================================
  // Trait Methods
  // ============================================

  /**
   * Get a trait value by key.
   * If trait is marked as persistent, returns template value instead.
   * @param key - The trait key
   * @returns The trait value or null if not set
   * @throws Error if trait key doesn't exist in schema
   * @example
   * const damage = item.getTrait('damage'); // 25
   * const name = item.getTrait('name'); // "Iron Sword"
   */
  getTrait(key: string): any | null;

  /**
   * CSS class names for the item's rarity tier; empty when unset.
   * @returns Array of CSS class names
   * @example
   * const classes = item.getRarityClasses(); // ["rarity_legendary"]
   */
  getRarityClasses(): string[];

  // ============================================
  // Convenience Trait Accessors
  // ============================================

  /**
   * Get the item's display name.
   * @returns Item name from 'name' trait, or id if not set
   */
  getName(): string;

  /**
   * Get the item's image path.
   * @returns Image path from 'image' trait, or empty string
   */
  getImage(): string;

  /**
   * Get the item's description.
   * @returns Description from 'description' trait, or empty string
   */
  getDescription(): string;

  /**
   * Get the item's rarity.
   * @returns Rarity from 'rarity' trait, or empty string
   */
  getRarity(): string;

  /**
   * Get the item's type.
   * @returns Type from 'type' trait, or empty string
   */
  getType(): string;

  /**
   * Get the item's weight (multiplied by quantity).
   * @returns Weight value from 'weight' trait, or 0
   */
  getWeight(): number;
}

/**
 * Inventory - A container for items with optional size and weight limits.
 * Supports item stacking, equipment management, crafting, and currency operations.
 *
 * @example
 * // Get a character's inventory and add an item
 * const inventory = character.getPrivateInventory();
 * const sword = game.createItem('iron_sword');
 * inventory.addItem(sword);
 *
 * @example
 * // Check inventory capacity
 * const slots = inventory.getAvailableSlots();
 * const weight = inventory.getAvailableWeight();
 * if (slots !== null && slots > 0) {
 *   console.log(`${slots} slots available`);
 * }
 *
 * @example
 * // Work with currencies
 * const goldAmount = inventory.getItemQuantity('gold');
 * if (inventory.canAffordPrice({ gold: 100 })) {
 *   inventory.deductCurrency({ gold: 100 });
 * }
 */
interface Inventory {
  /** Unique identifier for this inventory instance */
  id: string;

  /** Display name of the inventory */
  name: string;

  /**
   * Maximum number of items (stacks) in the inventory.
   * 0 or undefined means unlimited capacity.
   */
  maxSize: number;

  /**
   * Maximum total weight the inventory can hold.
   * 0 or undefined means unlimited weight capacity.
   */
  maxWeight: number;

  /**
   * When true, addItem may exceed BOTH the slot (maxSize) and weight (maxWeight) limits —
   * isOverCapacity() still reports the overage (for movement gating / display), but pickup is not
   * blocked. Undefined = the party inventory allows over-capacity, every other inventory hard-blocks;
   * an explicit false forces even the party bag to hard-block.
   */
  allowOverCapacity?: boolean;

  /**
   * The apply button's type (CSS class + `apply_button.<type>` locale label), copied from the
   * template. Read only for an inventory with no JSON template: a templated inventory reads its
   * template's value. Use `getApplyButton()` for the resolved type.
   */
  interactive: string;

  /**
   * Set of recipe IDs that can be crafted in this inventory.
   */
  recipes: Set<string>;

  /**
   * Currently selected recipe ID for crafting.
   */
  selectedRecipeId: string;

  /**
   * Array of items in this inventory.
   */
  items: Item[];

  // ============================================
  // Recipe Methods
  // ============================================

  /**
   * Add a recipe to this inventory's available recipes.
   * @param recipeId - The recipe ID to add
   * @example
   * inventory.addRecipe('iron_sword_recipe');
   */
  addRecipe(recipeId: string): void;

  /**
   * Get all available recipes for this inventory.
   * @returns Set of recipe IDs
   */
  getRecipes(): Set<string>;

  /**
   * The apply button's type, also its CSS class. In order: the template's `interactive`, the
   * `button_class` of the first recipe group in `group_recipes` that defines a button, `'craft'` for
   * any recipe-bearing inventory, else `''` (no apply button).
   * @returns Button type (e.g. `'craft'`, `'brew'`), or `''` when there is no apply button
   * @example
   * game.on('inventory_open', (inv) => {
   *   if (inv.getApplyButton()) console.log('this inventory has an apply action');
   * });
   */
  getApplyButton(): string;

  /**
   * The apply button's label, resolved like `getApplyButton()`: the recipe group's `button_name`,
   * else the locale key `apply_button.<type>` (game locale first), else `apply_button`.
   * @returns Label (e.g. `'Craft'`, `'Brew'`), or `''` when there is no apply button
   */
  getApplyButtonName(): string;

  // ============================================
  // Capacity Methods
  // ============================================

  /**
   * Calculate total weight of unequipped items.
   * Equipped items don't count toward weight limit.
   * @returns Total weight of unequipped items
   * @example
   * const weight = inventory.getTotalWeight();
   * console.log(`Carrying ${weight} units of weight`);
   */
  getTotalWeight(): number;

  /**
   * Get all equipped items in the inventory.
   * @returns Array of equipped items
   */
  getEquippedItems(): Item[];

  /**
   * Get all unequipped items (items that occupy inventory slots).
   * @returns Array of unequipped items
   */
  getUnequippedItems(): Item[];

  /**
   * Get the number of available inventory slots.
   * @returns Number of available slots, or null if unlimited
   * @example
   * const available = inventory.getAvailableSlots();
   * if (available === null) {
   *   console.log('Unlimited inventory');
   * } else {
   *   console.log(`${available} slots free`);
   * }
   */
  getAvailableSlots(): number | null;

  /**
   * Get the available weight capacity.
   * @returns Available weight, or null if unlimited
   */
  getAvailableWeight(): number | null;

  /**
   * Check if inventory is overflowing (more unequipped items than maxSize).
   * @returns true if overflowing
   */
  isOverflowing(): boolean;

  /**
   * Check if inventory is overweight (total weight exceeds maxWeight).
   * @returns true if overweight
   */
  isOverweight(): boolean;

  /**
   * Over capacity by EITHER restriction — too many slots used (isOverflowing) or too heavy
   * (isOverweight). The union used for encumbrance gating (movement block, over-encumbered banner,
   * enc_sensitive). False when neither a size nor a weight cap is set.
   * @returns true if over the slot or weight limit
   */
  isOverCapacity(): boolean;

  // ============================================
  // Item Management Methods
  // ============================================

  /**
   * Add items to inventory with intelligent stacking.
   * Automatically fills existing stacks before creating new ones.
   * @param item - Item to add (used as template for new items)
   * @param quantity - How many to add (defaults to item.quantity if not provided)
   * @param skipValidation - Skip inventory space/weight validation (for currency payments, etc.)
   * @returns Array of items created or modified
   * @throws Error if inventory is full and cannot accommodate the items
   * @example
   * // Add a single item
   * inventory.addItem(sword);
   *
   * // Add multiple stackable items
   * inventory.addItem(potion, 5);
   *
   * // Add without validation (e.g., for currency rewards)
   * inventory.addItem(goldCoin, 100, true);
   */
  addItem(item: Item, quantity?: number, skipValidation?: boolean): Item[];

  /**
   * Deep clone an item with a new UID.
   * The cloned item will not be equipped.
   * @param item - Item to clone
   * @returns A new Item instance with unique UID
   */
  cloneItem(item: Item): Item;

  /**
   * Remove an item from the inventory.
   * @param item - The item instance to remove
   */
  removeItem(item: Item): void;

  /**
   * Reduce item quantity by amount. Removes item if quantity reaches 0. When the item is
   * equipped and `character` is provided, the granted "item_<uid>" status's stacks are
   * kept in sync with the new quantity; at quantity 0 the slot is fully unequipped
   * (clears slot.itemUid, removes the granted status, fires item_unequip events).
   * @param item - The item instance
   * @param amount - Amount to reduce (default: 1)
   * @param character - Optional. When the item is equipped, pass the character to keep
   *                   the granted equip-status synced and fully unequip the slot at 0.
   * @returns Actual amount reduced
   */
  reduceItemQuantity(item: Item, amount?: number, character?: Character): number;

  /**
   * Remove all unequipped items from the inventory.
   * Equipped items are not affected.
   * @example
   * inventory.clear();
   */
  clear(): void;

  /**
   * Get the first item matching the given template ID.
   * @param id - Item template ID
   * @returns The first matching item or null
   */
  getFirstItemById(id: string): Item | null;

  /**
   * Get all items matching the given template ID.
   * @param id - Item template ID
   * @returns Array of matching items
   * @example
   * const potions = inventory.getItemsById('health_potion');
   * console.log(`You have ${potions.length} health potion stacks`);
   */
  getItemsById(id: string): Item[];

  /**
   * Get an item by its unique instance ID (UID).
   * If uid is not provided, uses the 'active_item' state.
   * @param uid - The item's unique instance ID
   * @returns The item or null if not found
   */
  getItemByUid(uid: string): Item | null;

  /**
   * Get all items that have a specific trait defined.
   * @param trait - The trait key to search for
   * @returns Array of items with the trait
   * @example
   * const weapons = inventory.getItemsByTrait('damage');
   */
  getItemsByTrait(trait: string): Item[];

  // ============================================
  // Equipment Methods
  // ============================================

  /**
   * Equip an item to a slot.
   * Unequips any existing item in the slot first.
   * Triggers item_equip_before and item_equip_after events.
   * @param slot - The equipment slot
   * @param item - The item to equip
   * @param character - The character to equip on
   * @returns true if equip succeeded, false if cancelled by event
   */
  equipSlot(slot: ItemSlot, item: Item, character: Character): boolean;

  /**
   * Unequip an item from a slot.
   * Triggers item_unequip_before and item_unequip_after events.
   * @param slot - The equipment slot
   * @param character - The character to unequip from
   * @returns true if unequip succeeded, false if cancelled by event
   */
  unequipSlot(slot: ItemSlot, character: Character): boolean;

  // ============================================
  // Transfer Methods
  // ============================================

  /**
   * Transfer items from this inventory to another.
   * Validates source has the item and target has capacity.
   * Triggers inventory_transfer event.
   * @param target - Target inventory
   * @param item - Item to transfer
   * @param quantity - Quantity to transfer
   * @param silentFail - If true, suppress error notifications (for batch operations)
   * @returns true if successful, false otherwise
   * @example
   * const success = playerInventory.transferTo(chestInventory, sword, 1);
   */
  transferTo(target: Inventory, item: Item, quantity: number, silentFail?: boolean): boolean;

  // ============================================
  // Currency Methods
  // ============================================

  /**
   * Check if this inventory can afford an item's price.
   * @param item - Item to check (must have price defined)
   * @returns true if affordable, false otherwise
   * @example
   * if (playerInventory.canAfford(shopItem)) {
   *   // Show buy button
   * }
   */
  canAfford(item: Item): boolean;

  /**
   * Get the total quantity of a specific item in this inventory.
   * Only counts unequipped items.
   * @param itemId - The item template ID
   * @returns Total quantity of unequipped items with this ID
   * @example
   * const goldAmount = inventory.getItemQuantity('gold');
   * const potionCount = inventory.getItemQuantity('health_potion');
   */
  getItemQuantity(itemId: string): number;

  /**
   * Check if this inventory can afford a specific price.
   * @param price - Price object mapping currency IDs to amounts
   * @returns true if affordable, false otherwise
   * @example
   * if (inventory.canAffordPrice({ gold: 100, gems: 5 })) {
   *   // Player has enough currency
   * }
   */
  canAffordPrice(price: Record<string, number>): boolean;

  /**
   * Deduct currency from this inventory.
   * Shows notification if not enough currency.
   * @param price - Currency requirements { currency_id: amount }
   * @returns true if successful, false if not enough currency
   * @example
   * const paid = inventory.deductCurrency({ gold: 100 });
   * if (paid) {
   *   console.log('Payment successful');
   * }
   */
  deductCurrency(price: Record<string, number>): boolean;

  /**
   * Get all currencies in this inventory.
   * @returns Record of currency_id to total_quantity
   * @example
   * const currencies = inventory.getCurrencies();
   * // { gold: 150, gems: 20 }
   */
  getCurrencies(): Record<string, number>;

  // ============================================
  // Crafting Methods
  // ============================================

  /**
   * Apply the inventory's interactive action or craft.
   * If interactive is set, executes that action.
   * Otherwise, attempts to craft using available recipes.
   * Triggers inventory_apply event.
   */
  apply(): void;

  /**
   * Attempt to craft using a recipe.
   * Uses selectedRecipeId if no recipe specified.
   * Checks for learned recipes, ingredients, and output space.
   * @param selectedRecipeId - Optional specific recipe to craft
   * @returns true if crafting succeeded, false otherwise
   * @example
   * inventory.selectedRecipeId = 'iron_sword_recipe';
   * inventory.craft();
   */
  craft(selectedRecipeId?: string): boolean;
}

/**
 * Status - A status effect or buff/debuff applied to a character.
 * Statuses can modify stats, traits, attributes, skin layers, and abilities.
 * Supports stacking and expiration mechanics.
 *
 * @example
 * // Create and add a status to a character
 * const poisonStatus = new Status();
 * poisonStatus.id = 'poison';
 * poisonStatus.stats = { health: -5 };
 * poisonStatus.maxStacks = 3;
 * character.addStatus(poisonStatus);
 *
 * @example
 * // Read stacks (mutate via character.addStatusStacks / setStatusStacks / removeStatusStacks)
 * const stacks = character.getStatus('poison')?.currentStacks ?? 0;
 */
interface Status {
  /** Unique identifier for this status instance */
  id: string;

  /** Display name of the status effect */
  name: string;

  /** Rich text description */
  description: string;

  /** Image/icon path for this status */
  image: string;

  /** Rarity tier for color coding */
  rarity: string;

  /**
   * Maximum stack count for this status.
   * 0, -1, or undefined = unlimited. 1 = single-stack non-stackable. >1 = capped.
   */
  maxStacks: number;

  /**
   * If true, each apply creates an independent instance with its own duration (DD-style).
   * If false (default), reapply refreshes the single instance.
   */
  multiStack: boolean;

  /**
   * Current stack count (read-only). Sums across all instances.
   * Mutate via character.addStatusStacks / setStatusStacks / removeStatusStacks.
   */
  readonly currentStacks: number;

  /** Whether this status is hidden from the UI */
  isHidden: boolean;

  /** Visual polarity: 'positive' (green), 'neutral' (gray), or 'negative' (red) border */
  polarity: string;

  /** Tags for categorizing and filtering. */
  tags: string[];

  /**
   * Metadata bag consumed by game or plugin scripts (e.g. power_scaling, dot_damage_type,
   * is_battle). Keys are defined in the status_meta editor tab. The engine doesn't read this.
   */
  meta: Record<string, any>;

  /**
   * Effective duration of the status.
   * For single-stack: the only instance's duration.
   * For multi-stack: the max remaining across all instances. -1 = permanent.
   * Setter throws on multi-stack statuses.
   */
  duration: number;

  /** Stats provided by this status (e.g., { health: 10, strength: 5 }) */
  stats: Record<string, number>;

  /**
   * Keys of the stat computers this status contributes through, from its `computed_stats` field.
   * A character template's own `computed_stats` land here on its core status.
   */
  readonly computedStatsKeys: string[];

  /** Traits provided by this status */
  traits: Record<string, any>;

  /** Attributes provided by this status */
  attributes: Record<string, string>;

  /** Skin layers added by this status */
  skinLayers: Set<string>;

  /** Abilities granted by this status */
  abilities: Set<string>;

  /** Modifiers applied to abilities from this status */
  abilityModifiers: any[];

  // ============================================
  // Setup Methods
  // ============================================

  /**
   * Set values from a status object (from template or schema).
   * Populates traits, attributes, skinLayers, abilities, stats, and abilityModifiers.
   * @param obj - Status object with properties to apply
   * @example
   * status.setValues({
   *   stats: { strength: 10 },
   *   traits: { name: 'Power Buff' },
   *   abilities: ['power_strike']
   * });
   */
  setValues(obj: any): void;

  // ============================================
  // Stack Methods
  // ============================================

  /**
   * Check if this status is stackable.
   * @returns true if maxStacks > 1 or maxStacks === -1 (unlimited)
   * @example
   * if (status.isStackable()) {
   *   console.log('This status can stack');
   * }
   */
  isStackable(): boolean;

  /**
   * Returns the per-instance internal storage (read-only).
   * For single-stack statuses length is always 1.
   * Mutate stacks via character.addStatusStacks / setStatusStacks / removeStatusStacks.
   */
  getInstances(): ReadonlyArray<{ stacks: number; duration: number; source?: string }>;

  // ============================================
  // Stat Methods
  // ============================================

  /**
   * Add a stat value to this status.
   * @param name - The stat name
   * @param value - The value to add
   * @throws Error if stat doesn't exist in schema
   * @example
   * status.addStat('strength', 5);
   */
  addStat(name: string, value: number): void;

  /**
   * Set computed stats key for dynamic stat calculation.
   * @param key - The stat computer key (registered via game.registerStatComputer)
   * @throws Error if stat computer is not registered
   * @example
   * status.setComputedStats('level_scaling');
   */
  setComputedStats(key: string): void;
}

/**
 * One slot an unequipped item could go into, and what equipping it there changes.
 * Returned by `character.compareItem()`.
 */
interface ItemComparison {
  /** The slot instance compared against */
  slot: ItemSlot;
  /** Display name, numbered when the character has several slots of one type ("Ring 2") */
  slotName: string;
  /** What sits in the slot now; null when it is empty */
  equipped: Item | null;
  /** Stat deltas (item minus equipped), zero deltas dropped. Keys the item gains come first. */
  stats: Record<string, number>;
}

/**
 * ItemSlot - An equipment slot on a character where items can be equipped.
 */
interface ItemSlot {
  /** Unique identifier for this slot instance */
  id: string;

  /** The slot type ID (from item_slots schema) */
  slotId: string;

  /** X position for UI rendering */
  x: number;

  /** Y position for UI rendering */
  y: number;

  /** UID of the currently equipped item (empty string if none) */
  itemUid: string;

  /**
   * Get the slot type definition object.
   * @returns The slot type object from schema
   */
  getSlotObject(): any;
}

/**
 * Choice - A selectable option in the game (dialogue choices, action buttons, etc.).
 * Choices have visibility/availability conditions and execute actions when selected.
 *
 * @example
 * // Create and execute a choice
 * const choice = game.createCustomChoice({
 *   id: 'buy_item',
 *   name: 'Buy Sword (100 gold)',
 *   params: { if: '_gold >= 100', deduct_gold: 100, add_item: 'sword' }
 * });
 *
 * if (choice.isChoiceAvailable()) {
 *   choice.do();
 * }
 */
/** A room as a travel map, a room bar or a script sees it. It can be read for any dungeon, loaded or not. */
interface RoomInfo {
  id: string;
  dungeonId: string;
  /** `dungeon_id.room_id`: what game.enter() and a character's location take. */
  key: string;
  /** The room's name, or its id when it has none. */
  name: string;
  image: string;
  x: number;
  y: number;
  /** Keys of the rooms this room's travel map spot leads to. Empty for a room the player can stand in. */
  leadsTo: string[];
  /** Its `if` holds: the room exists for the player. */
  shown: boolean;
  /** Its `active` holds: the room can be entered. */
  open: boolean;
  /** Its `active_hint`: why it is shut. */
  hint: string;
  visited: boolean;
  /** The player is standing in it. */
  current: boolean;
  /** False for a room id nothing defines. */
  exists: boolean;
}

/** Where a quest's next step is, from game.findQuestStep. `log` is the quest log it leads to (`dungeon.quest.goal.log`). */
interface QuestStep {
  dungeonId: string;
  roomId: string;
  kind: 'event' | 'encounter' | 'character';
  /** The room event's line id, the encounter (`room.encounter`), or the character id. */
  id: string;
  log: string;
}

/** A mark showing somewhere. `id` is a kind from the Marks data (`quest_new`, `quest` and `clue` come with Essentials); `dim`: what carries it is in sight but locked. */
interface MarkHit {
  id: string;
  dim: boolean;
}

/** A spot of a travel map: a room, and the rooms listed under it when it leads to others. */
interface TravelSpot {
  room: RoomInfo;
  /** The rooms the spot leads to, hidden ones left out. Empty: picking the spot enters `room`. */
  rooms: RoomInfo[];
  /** The player is in this spot's room, or in one of the rooms it leads to. */
  current: boolean;
}

/** Where a character is, read from its `location` trait. `key` is `dungeon_id.room_id`; `slot` is empty when none is named. */
interface CharacterLocation {
  dungeonId: string;
  roomId: string;
  key: string;
  slot: string;
}

/** A point of the scene point layout in force, as game.getScenePoints() returns it. */
interface ScenePointInfo {
  /** Point id, from the layout. */
  id: string;
  /** Layout id ({inspect}). */
  layout: string;
  /** Where the point is on screen now, in viewport pixels. */
  x: number;
  y: number;
  /** A square side around the point, scaled with the picture. */
  size: number;
  /** The character the layout says stands for the thing at this point, if any. */
  character: string | null;
  /** The visible choice bound to this point while its marker shows. */
  choice: Choice | null;
}

interface Choice {
  /** Unique identifier for this choice */
  id: string;

  /** Display name of the choice */
  name: string;

  /** Action parameters to execute when choice is selected */
  params: Record<string, any>;

  /** Reactive computed property for visibility (based on 'if' condition) */
  isVisible: { value: boolean };

  /**
   * Reactive computed property for availability: the 'active' condition AND every requirement
   * added with `addRequirement`. A modifier that assigns it outright replaces both, so prefer
   * `addRequirement`.
   */
  isAvailable: { value: boolean };

  /**
   * Lock the choice until `isMet` passes, on top of its 'active' condition and any other
   * requirement. When the player picks the locked choice, the hints of the unmet requirements show
   * as a notice (an `active_hint` param on the choice replaces them). Both are read at that moment,
   * so read live values inside them. Call it from a `choiceModifier`.
   * @example
   * game.registerAction('needs_torch', {
   *   choiceModifier: (choice) => {
   *     choice.addRequirement(
   *       () => (game.getPartyInventory()?.getItemQuantity('torch') ?? 0) > 0,
   *       () => 'Too dark to go on without a torch.',
   *     );
   *   },
   * });
   */
  addRequirement(isMet: () => boolean, hint?: () => string): void;

  /**
   * Why the choice is locked: its `active_hint` param, else the hints of the unmet requirements (one
   * per line). Empty when neither its 'active' condition nor a requirement is what locks it.
   */
  lockedHint(): string;

  /** Show `lockedHint()` as a notice, unless it is empty or already on screen. */
  notifyLocked(): void;

  /** Reactive computed property for the display name */
  nameComputed: { value: string };

  /**
   * Extra CSS class(es) on the choice's whole row — its number, hover arrow and label.
   * Set it in a `choiceModifier`; a computed keeps it live. Style `.choice-list .choice.my-class`
   * and its `:hover` — that matches the engine's own choice rules, and game CSS loads after them.
   * The number is `.choice-number`; the hover arrow is the row's `::before`.
   * @example
   * choice.className = computed(() => unlocked.value ? 'void-choice' : '');
   */
  className?: { value: string } | string;

  /**
   * Check if the choice is currently available (active condition passes).
   * @returns true if the choice can be selected
   * @example
   * if (choice.isChoiceAvailable()) {
   *   // Enable the choice button
   * }
   */
  isChoiceAvailable(): boolean;

  /**
   * Execute the choice's actions.
   * Will not execute if the choice is not available.
   * Records the choice as visited and adds to dialogue log if named.
   * @example
   * choice.do(); // Execute the choice
   */
  do(): void;

  /**
   * Set the action parameters for this choice.
   * @param params - Action parameters object
   * @example
   * choice.setParams({ heal: 10, next_scene: 'victory' });
   */
  setParams(params: Record<string, any> | undefined): void;
}

/**
 * PoolSettings - Configuration for pool drawing operations.
 *
 * @example
 * // Weight mode (default) - one entity wins based on relative weights
 * game.drawFromPool('loot_table', { type: 'weight' });
 *
 * @example
 * // Chance mode - each entity has weight% independent chance
 * game.drawFromPool('bonus_drops', { type: 'chance' });
 *
 * @example
 * // Multiple unique draws
 * game.drawFromPool('starter_pack', { draws: 5, unique: true });
 */
interface PoolDrawResult {
  /** Template ID */
  id: string;
  /** Number of times this template was drawn */
  quantity: number;
}

interface PoolSettings {
  /**
   * Selection mode for entities.
   * - 'weight': One entity wins based on weighted random (default)
   * - 'chance': Each entity has weight% chance to win independently (0+ winners)
   */
  type?: 'weight' | 'chance';

  /**
   * Number of times to draw from the pool.
   * Each draw selects winner(s) and draws their count of items.
   * @default 1
   */
  draws?: number;

  /**
   * If true, drawn items are removed from the pool for subsequent draws.
   * Prevents duplicate items across all draws.
   * @default false
   */
  unique?: boolean;

  /**
   * Use runtime data instead of the pool's configured source.
   * Accepts either a Map or an array of objects.
   * Arrays are auto-converted to Map using each item's `id` or `uid` property as key.
   */
  customData?: Map<string, any> | any[];
}

/**
 * CollectionSettings - Configuration for drawFromCollection operations.
 *
 * @example
 * // Weight mode - uses 'weight' field, always returns exactly count items
 * game.drawFromCollection(data, { type: 'weight', count: 3 });
 *
 * @example
 * // Uniform mode - equal probability, returns exactly count items
 * game.drawFromCollection(data, { type: 'uniform', count: 2 });
 *
 * @example
 * // Chance mode - uses 'chance' field (0-100%), may return 0 or more items
 * game.drawFromCollection(data, { type: 'chance', count: 1 });
 */
interface CollectionSettings {
  /**
   * Selection mode for items.
   * - 'uniform': Equal probability for all items (default)
   * - 'weight': Uses 'weight' field on items (default: 1)
   * - 'chance': Uses 'chance' field as percentage (default: 50%)
   */
  type?: 'uniform' | 'weight' | 'chance';

  /**
   * Number of items to draw.
   * For 'uniform' and 'weight': returns exactly this many items.
   * For 'chance': each item is rolled this many times independently.
   * @default 1
   */
  count?: number;

  /**
   * If true, drawn items cannot be selected again.
   * Only applies to 'uniform' and 'weight' modes.
   * @default false
   */
  unique?: boolean;
}

/**
 * PoolEntry - A pool entry definition for weighted random selection.
 * Can be created in the editor or constructed at runtime.
 */
interface PoolEntry {
  /** Reference to the pool definition ID */
  pool: string;

  /** Entity groups to draw from */
  entities?: PoolEntityGroup[];

  /** Tags for categorizing entries */
  tags?: string[];
}

/**
 * PoolEntityGroup - An entity group within a pool entry.
 * Each group has its own weight/chance, count, and filters.
 */
interface PoolEntityGroup {
  /** Optional identifier for the entity group */
  id?: string;

  /**
   * Relative weight for 'weight' mode selection.
   * Can be any positive number (e.g., 1, 10, 100, 10000).
   * Higher weight = higher probability of being selected.
   * @default 1
   */
  weight?: number;

  /**
   * Percentage chance (0-100) for 'chance' mode selection.
   * Each entity has an independent chance to be selected.
   * @default 50
   */
  chance?: number;

  /**
   * Number of items to draw when this entity wins.
   * @default 1
   */
  count?: number;

  /**
   * If true, drawn items from this entity group cannot repeat.
   * If false, explicitly allows duplicates even when draw-level unique is true.
   * When undefined, falls back to the draw-level unique setting.
   * @default undefined
   */
  unique?: boolean;

  /**
   * Include filters - items must match ALL specified criteria.
   * Filter formats:
   * - Array `['a', 'b']`: Item has ANY of these values (OR)
   * - Object `{ $all: ['a', 'b'] }`: Item has ALL values (AND)
   * - Range `{ min: 1, max: 10 }`: Numeric value in range
   * - Boolean/String: Exact match
   */
  filters_include?: Record<string, any>;

  /**
   * Exclude filters - items matching ANY criteria are excluded.
   * Same format as filters_include.
   */
  filters_exclude?: Record<string, any>;
}

// ============================================
// Global Type Aliases (for JSDoc: @param {Character} etc.)
// ============================================

type _GameEvents = GameEvents;
type _CustomComponent = CustomComponent;
type _ActionObject = ActionObject;
type _GateContext = GateContext;
type _ValueSpec = ValueSpec;
type _RefSpec = RefSpec;
type _CallInfo = CallInfo;
type _Asset = Asset;
type _DungeonLine = DungeonLine;
type _DungeonData = DungeonData;
type _SceneContext = SceneContext;
type _SceneGrade = SceneGrade;
type _SceneGradeState = SceneGradeState;
type _SceneGradeInput = SceneGradeInput;
type _Game = Game;
type _CharacterSkinLayerObject = CharacterSkinLayerObject;
type _Character = Character;
type _Property = Property;
type _Item = Item;
type _Inventory = Inventory;
type _Status = Status;
type _ItemSlot = ItemSlot;
type _Choice = Choice;
type _ScenePointInfo = ScenePointInfo;
type _RoomInfo = RoomInfo;
type _TravelSpot = TravelSpot;
type _MarkHit = MarkHit;
type _CharacterLocation = CharacterLocation;
type _PoolSettings = PoolSettings;
type _CollectionSettings = CollectionSettings;
type _PoolEntry = PoolEntry;
type _PoolEntityGroup = PoolEntityGroup;
type _SaveOptions = SaveOptions;
type _MigrationScope = MigrationScope;
type _SaveMigrationOptions = SaveMigrationOptions;

// ============================================
// Global Window Interface
// ============================================

declare global {
  // Expose engine types globally for game scripts
  type GameEvents = _GameEvents;
  type CustomComponent = _CustomComponent;
  type ActionObject = _ActionObject;
  type GateContext = _GateContext;
  type ValueSpec = _ValueSpec;
  type RefSpec = _RefSpec;
  type CallInfo = _CallInfo;
  type Asset = _Asset;
  type DungeonLine = _DungeonLine;
  type DungeonData = _DungeonData;
  type SceneContext = _SceneContext;
  type SceneGrade = _SceneGrade;
  type SceneGradeState = _SceneGradeState;
  type SceneGradeInput = _SceneGradeInput;
  interface Game extends _Game { }
  type CharacterSkinLayerObject = _CharacterSkinLayerObject;
  type Character = _Character;
  type Property = _Property;
  type Item = _Item;
  type Inventory = _Inventory;
  type Status = _Status;
  type ItemSlot = _ItemSlot;
  type Choice = _Choice;
  type ScenePointInfo = _ScenePointInfo;
  type RoomInfo = _RoomInfo;
  type TravelSpot = _TravelSpot;
  type MarkHit = _MarkHit;
  type CharacterLocation = _CharacterLocation;
  type PoolSettings = _PoolSettings;
  type CollectionSettings = _CollectionSettings;
  type PoolEntry = _PoolEntry;
  type PoolEntityGroup = _PoolEntityGroup;
  type MigrationScope = _MigrationScope;
  type SaveMigrationOptions = _SaveMigrationOptions;

  interface Window {
    engine: {
      game: Game;
      vue: typeof VueTypes;
      primeVue: any; // PrimeVue types are used in the templates, so keep them as any.
      vueUse: typeof VueUseTypes;
      floatingUi: typeof FloatingUiTypes;
      gsap: typeof GsapTypes.default;
      fastCopy: typeof FastCopyTypes;
      /** Show a styled confirmation dialog. Returns true if accepted, false if rejected. */
      showConfirm(options: { message: string; header?: string; icon?: string; acceptLabel?: string; rejectLabel?: string }): Promise<boolean>;
      /** Show a styled alert dialog. Resolves when closed. */
      showAlert(message: string, header?: string): Promise<void>;
      /** Hover/pinned popup control, e.g. close a lingering item card before opening a modal over it. */
      popups: {
        /** Close every hover popup (pinned ones stay). */
        closeAll(): void;
        /** Close popups whose key starts with `prefix` (e.g. 'item:'); no prefix closes everything, pinned included. */
        closePopupsByKey(prefix?: string): void;
      };
      /** Reusable Vue components for custom scripts */
      components: {
        // === General ===
        /** Renders all components registered to a slot. Props: slot (string), context? (object). Context props are merged into child components. */
        CustomComponentContainer: any;
        /** Generic animated progress bar for percentage-based values. Props: current (number), max (number), barColor?, bgColor?, width?, height?, hideMax? */
        ProgressBar: any;
        /**
         * Floating popover (Floating UI based). Usually consumed via the `v-popover` directive,
         * but exposed for direct use too.
         *
         * Props: anchor (HTMLElement|null — reference element), html? (string|null — rendered via v-script),
         * component? (Component|null — Vue component to render inside), componentProps? (object),
         * width? (number|string, default '300px'), placement? (Placement, default 'top'), open (boolean).
         * Emits: enter, leave (so external code can manage the hover-handoff debounce).
         *
         * Directive form (preferred):
         *   v-popover="'<b>html</b> [[lore_id]]'"               // string → v-script
         *   v-popover="{ html, width?, placement? }"
         *   v-popover="{ component, props?, width?, placement? }"
         *   Modifier sugar for placement: v-popover.top|.bottom|.left|.right
         *
         * Hover opens the card, a click pins it (click again or outside to unpin). A hover card is
         * a peek by default — pointer-transparent, so it never blocks what it overlaps; a pinned
         * card always catches the pointer, which is where scrolling, lore-links and buttons work.
         * Players can opt every hover card into catching the pointer with the Interactive Tooltips
         * setting, or the T key in-game; `interactive: true` forces it for one binding, which is
         * only worth doing where the card can never be pinned instead (`dismissOnClick` /
         * `disableClick` targets).
         */
        DPopover: any;

        /**
         * The engine's save/load list — the same one the menu renders. Lists every slot for the
         * game with its date, playtime and `(game + mods)` versions; clicking a row loads it,
         * and "Load from File" imports a downloaded save. Handy for a game-over screen that has
         * to offer a way back without sending the player through the menu.
         *
         * Props: gameId (string|null — normally `game.getId()`), isFromGame (boolean — true adds
         * the save-name field, "Save Locally" and "Save to File"; false leaves loading only).
         */
        Savelist: any;

        // === Characters ===
        /** Character face/portrait component. Props: character (Character), showName? (boolean), nameStyle? ("badge"|"overlay", default "badge"), size? (number, default 100), borderRadius? (string, default "50%"), borderColor? (string, default "rgb(174,174,174)"), overlaySlot? (string — extra component slot rendered inside the face shape) */
        CharacterFace: any;
        /** Full character doll with skin layers. Props: character (Character), view? (string — render a specific character view e.g. 'back', omit for default base rendering) */
        CharacterDoll: any;
        /** Default character sheet layout with statuses, stats, and abilities sections. Props: character (Character), viewerMode? (boolean) — read-only embed: hides the dismiss/rename controls */
        CharacterSheet: any;
        /** Displays character stats organized into groups. Props: character (Character), tags? (string[]) — filter by stat tags, noHeaders? (boolean) — hide group headers */
        CharacterStats: any;
        /** Displays equipped items and statuses as compact bricks with hover popups. Props: character (Character), showItems? (boolean, default true), showStatuses? (boolean, default true) */
        CharacterStatuses: any;
        /** Renders a character in a scene slot with animation support. Props: character (Character), slot (SceneSlot), showItemSlots?, enableAppear?, view? (string — character view override e.g. 'back'), interactive? (boolean — enables pointer-events for click handling), overlaySlot? (string — slot name for overlay injection, same pattern as CharacterFace) */
        CharacterSlot: any;
        /** Displays character doll with stats/statuses panel. Supports single or multiple characters with face switching; the face list pages at 10, following the selection. Props: characters (Character | Character[]), initialIndex? */
        CharacterViewer: any;
        /** Fullscreen popup overlay wrapping CharacterViewer. Teleports to body, handles overlay click-to-close. Props: characters (Character | Character[]), initialIndex? (number). Emits: close */
        CharacterViewerPopup: any;
        /** Inline character name editor with validation. Props: character (Character), maxLength? (number). Emits: rename(oldName, newName) */
        CharacterRename: any;
        /** Renders a single stat entry as resource bar or text. Props: character (Character), statId (string). Emits: statHover, statLeave */
        StatEntity: any;

        // === Items ===
        /** Displays an inventory with item grid. Props: inventory_id (string), character? (Character) — reference for the "equippable" filter, defaults to the selected character, maxHeight? (string, default '400px') — CSS max-height of the grid, 'none' fills the available height */
        InventoryComponent: any;
        /** Displays inventory header with count and weight stats. Props: inventory_id (string) */
        InventoryHeader: any;
        /** Renders a grid of items with popup support. Props: items ((Item | null)[]), disabled? (boolean), maxHeight? (string, default '400px') — CSS max-height of the scrolling grid, 'none' fills the available height */
        ItemGrid: any;
        /** Renders a single item slot with icon, quantity, durability. Props: item (Item). Emits: click, dragstart, hover */
        ItemSlot: any;
        /** Displays equipped item slots for a character. Props: character (Character), disabled? (boolean), layout? ('doll' | 'row' — default 'doll' positions slots over a portrait via x/y; 'row' renders a flex row for text-based dungeons) */
        ItemSlots: any;
        /** Displays detailed item information in a popup card. Props: item (Item), characterId? (string), compare? (boolean — stat deltas against characterId's gear), inSlot? (ItemSlot | null — show the stats as they would be in that slot of characterId's character; default: where the item sits) */
        ItemCard: any;
        /** Displays available actions/choices for an item. Props: item (Item) */
        ItemChoices: any;

        // === Skills ===
        /** Renders a skill tree with nodes, connections, and skill learning. Props: character (Character) */
        SkillTree: any;
        /** Renders a single skill node in a skill tree. Props: skill (any), character (Character), treeId (string), allSkills (any[]) */
        SkillSlot: any;

        // === Abilities ===
        /** Displays detailed ability information with icon, name, cooldown, resource costs (with stat colors), description, and auto-generated effect descriptions. Props: abilityId (string), characterId? (string), showDelta? (boolean) - with characterId shows base→merged transitions inline, improvementData? ({ meta, effects }) - external modifier delta shown inline, isGranted? (boolean) - shows "Granted" tag; "Modified" tag auto-shown when improvementData present */
        AbilityCard: any;
        /** Renders stats + abilities from a BaseStatusObject. Filters stat visibility, displays ability cards with modifier deltas. Props: data (BaseStatusObject), stacks? (number), multiplier? (number), isActive? (boolean) */
        StatusObjectDisplay: any;
        /** A single status "brick" (icon/name + polarity border) with a StatusCard hover popup. Works applied or unapplied. Props: status (string id | Status | def object), characterId? (string) - live stacks/duration + computed stats, statusInstanceIndex? (number), disableClick? (boolean) - click does nothing to the card (no pin) */
        StatusBrick: any;
        /** The full status detail card (title, description, stacks/duration, stat block) — what StatusBrick shows on hover, exposed for mounting as your own popover. Props: statusId (string), characterId? (string) - use that character's live instance, statusInstanceIndex? (number), titleChip? (string), stacksOverride? (number) */
        StatusCard: any;
        /** Lists character abilities as selectable items. Shows ability icons and names, with AbilityCard detail view for selected ability. Props: character (Character), showDelta? (boolean, default false) - whether to show base➜merged transitions */
        AbilitiesViewer: any;

        // === Assets ===
        /** Background asset component for rendering images/videos/spine with transitions. Props: asset (Asset) */
        BackgroundAsset: any;
      };
    };
  }
}

export { };
