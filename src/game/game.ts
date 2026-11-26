import { Skip, Populate } from '../utility/save-system';
import { Global } from '../global/global';
import copy from 'fast-copy';
import { computed, ComputedRef } from 'vue';

import type { MarkHit, QuestStep } from './systems/contentGraph';
import { DungeonSystem, DungeonLine, SceneAsset, SceneContext, ScenePlayOptions, SceneGradeState, SceneAmbientState, ShadowDungeonDefinition, type RoomInfo, type TravelSpot, type CharacterLocation } from './systems/dungeonSystem';
import { DungeonData } from './core/dungeon/dungeonData';
import { ActionObject, AspectRenderer, LogicSystem, PoolSettings, PoolDrawResult, CollectionSettings } from './systems/logicSystem';
import { NarrativeSystem } from './systems/narrativeSystem';
import { CharacterSystem, StatComputerFunction, type StatGroupResolverFunction } from './systems/characterSystem';
import { ItemSystem, PARTY_INVENTORY_ID } from './systems/itemSystem';
import { CoreSystem, type EmitterMap, type CustomComponent, type SaveOptions, type SaveMigrationOptions } from './systems/coreSystem';
import type { DebugSettingsType } from './data/debugSettings';
import { AccoladeSystem } from './systems/accoladeSystem';
import { ScenePointSystem, type ScenePointInfo } from './systems/scenePointSystem';
import { gameLogger } from './utils/logger';
import { preloadCharacterAssets, type PreloadCharacterAssetsOptions } from './utils/assetPreloader';
import { Character } from './core/character/character';
import { Inventory } from './core/character/inventory';
import { Item } from './core/character/item';
import { Status } from './core/character/status';
import { ItemSlot } from './core/character/itemSlot';
import { Choice } from './core/content/choice';
import type { DungeonEncounter } from './core/dungeon/dungeonEncounter';
import { PoolEntryObject } from '../schemas/poolEntrySchema';
import { ManifestObject } from '../schemas/manifestSchema';
import { closePopupsByKey } from './views/popups/popupStore';
import type { CallEntry } from '../utility/contentVocabulary';
export class Game {

  // ============================================
  // GAME SYSTEMS
  // ============================================

  /**
   * Core infrastructure system handling music, sound, game lifecycle events, components,
   * state management, save/load, and other engine utilities.
   * @internal - For internal engine use. External scripts should use the public API methods.
   */
  @Populate(CoreSystem, { mode: 'update' })
  public coreSystem = new CoreSystem();

  /**
   * Dungeon system - manages dungeons, rooms, scenes, and exploration state.
   */
  @Populate(DungeonSystem, { mode: 'update' })
  public dungeonSystem = new DungeonSystem();

  /**
   * Character system - manages characters, stats, properties, and party.
   */
  @Populate(CharacterSystem, { mode: 'update' })
  public characterSystem = new CharacterSystem();

  /**
   * Item system - manages items, inventories, and equipment.
   */
  @Populate(ItemSystem, { mode: 'update' })
  public itemSystem = new ItemSystem();

  /**
   * Logic system - handles conditions, actions, and placeholder resolution.
   */
  @Skip()
  public logicSystem = new LogicSystem();

  /**
   * Scene point system - point layouts on the scene's picture, point-bound choices and the zoom toward them.
   */
  @Skip()
  public scenePointSystem = new ScenePointSystem();

  /**
   * Narrative system - data-driven component selection for narrative slots.
   */
  @Populate(NarrativeSystem, { mode: 'update' })
  public narrativeSystem = new NarrativeSystem();

  /**
   * Accolade system - achievements: per-entry progress, unlock notification, tab.
   */
  @Populate(AccoladeSystem, { mode: 'update' })
  public accoladeSystem = new AccoladeSystem();

  /**
   * Service registry - cross-script utility sharing for plugins and game scripts.
   */
  @Skip()
  private serviceRegistry = new Map<string, any>();

  // ============================================
  // PUBLIC API: Game Lifecycle
  // ============================================

  public createUid(): string {
    return this.coreSystem.uidGenerator.rnd();
  }

  @Skip()
  public isNewGame = true;

  public async saveGame(saveName: string, options?: SaveOptions) {
    await this.coreSystem.saveGame(this, saveName, options);
  }

  public saveGameToFile(saveName: string): void {
    this.coreSystem.saveGameToFile(this, saveName);
  }

  public loadGame(saveName: string) {
    Global.getInstance().loadGameSlot(this.coreSystem.gameId, saveName);
  }

  public isSaveDisabled(): boolean {
    return this.coreSystem.isSaveDisabled();
  }

  /**
   * Open the engine menu, optionally on a specific tab.
   * @param menuState - 'main' | 'saves' | 'engine_settings' | 'game_settings' (default 'main')
   */
  public openMenu(menuState?: string): void {
    Global.getInstance().openMenu(menuState);
  }

  /**
   * Close the engine menu. Needed before opening a popup from a `menu-before` / `menu-after`
   * slot: the menu paints above the popup layer, so a popup opened from inside it is invisible
   * until the menu goes away.
   */
  public closeMenu(): void {
    Global.getInstance().closeMenu();
  }

  /** Returns the current game's manifest (id, name, author, version, etc.). Read-only. */
  public getManifest(): ManifestObject {
    return this.coreSystem.gameManifest;
  }

  /** Returns the current game's id (shorthand for `getManifest().id`). */
  public getId(): string {
    return this.coreSystem.gameManifest?.id || '';
  }

  /** Returns the manifests of all active mods, in load order. Empty array if no mods are loaded. */
  public getMods(): ManifestObject[] {
    return this.coreSystem.modsManifests;
  }

  /** Returns the merged manifest (`_core` + all active mods, last-wins by load order). Use when you want a manifest field a mod might override. */
  public getMergedManifest(): ManifestObject {
    return this.coreSystem.mergedManifest ?? this.coreSystem.gameManifest;
  }

  /** Returns the current game's manifest.version, or '0' if unset. */
  public getGameVersion(): string {
    return this.coreSystem.gameManifest?.version || '0';
  }

  /**
   * Returns the current `(game + mods)` versions map — keyed by source id (`_core` for the game, mod id for mods).
   * Each entry is `{ name, version }`. Mirrors the shape stamped into saves at `saveMeta.versions`.
   */
  public getVersions(): Record<string, { name: string; version: string }> {
    return this.coreSystem.getVersions();
  }

  /**
   * Returns the versions map stamped on the save that was just loaded, or `null` for a new game.
   * Each entry is `{ name, version }`.
   */
  public getLoadedSaveVersions(): Record<string, { name: string; version: string }> | null {
    return this.coreSystem.loadedSaveVersions ? { ...this.coreSystem.loadedSaveVersions } : null;
  }

  /**
   * Returns true if the loaded save was made on a previous `(game + mods)` version.
   * False for new games, or when the loaded save's versions match the current ones.
   * Useful for retroactive migration hooks in `game_initiated` listeners.
   */
  public isOldSave(): boolean {
    return this.coreSystem.isOldSave();
  }

  /**
   * Tune how old saves are restored. The engine runs one pass on save load, right before `game_initiated`,
   * whenever the save's `(game + mods)` versions differ from the current ones (in dev mode on every load),
   * declared or not: every character is rebuilt from its template with what the game wrote replayed on
   * top, and every item's template-owned fields re-sync. Call this once at script-load time (module top
   * level, not inside a listener) to narrow or widen that pass.
   *
   * Each section — stats, traits, attributes, abilities, skinLayers, spine, staticArt, itemSlots, skillTrees,
   * learnedSkills, statuses, itemTraits, items — takes `true` (whole
   * section), `false` (skip it), `{ only: [ids] }` or `{ skip: [ids] }`. Sections nobody names follow `mode`:
   * omitted, every section syncs except `itemTraits`; `opt-out` syncs `itemTraits` too; `opt-in` syncs only
   * what `true` or `only` turns on. A `skip` never turns a section on.
   *
   * The pass fires `item_migrate(item, template)` for every inventory item it visits,
   * `status_migrate(character, status, previous)` for every status it recreates, and `save_migrated`
   * once at the end, before equip statuses are re-bound and resource pools put back — plugins and games
   * restore what they derive per instance there (level scaling, runtime-added choices).
   *
   * The game, each mod and each plugin register their own declaration and the merge is restrictive, so a mod
   * can only make the pass do less: a `false` or a `skip` from any source always wins, `only` lists union
   * (only the game's own `only` narrows a section the mode already syncs), and `mode` is honored on the
   * `_core` declaration alone. Re-registering a source replaces its declaration.
   *
   * Resource pools are never touched: snapshot at the start, restored verbatim at the end, so a stats sync or
   * status reapply can't clamp or refill them. Item slots are backfilled and repositioned — never removed.
   * @param source `_core` for the game itself, otherwise the mod or plugin id.
   */
  public registerSaveMigration(source: string, options: SaveMigrationOptions): void {
    this.coreSystem.registerSaveMigration(source, options);
  }

  /**
   * Run a one-off migration pass from an explicit options object, ignoring what was registered.
   * Same sections and guards as `registerSaveMigration()` — reach for it only when a pass has to run
   * at a moment the engine's own (just before `game_initiated`) doesn't cover.
   */
  public runDefaultSaveMigration(options: SaveMigrationOptions = {}): void {
    this.coreSystem.runDefaultSaveMigration(options);
  }

  // ============================================
  // PUBLIC API: Event System
  // ============================================

  public registerEmitter<K extends keyof EmitterMap>(name: K): void {
    this.coreSystem.registerEmitter(name);
  }

  public on<K extends keyof EmitterMap>(
    type: K,
    callback: NonNullable<EmitterMap[K]>,
    order = 0
  ) {
    this.coreSystem.on(type, callback, order);
  }

  public trigger<K extends keyof EmitterMap>(
    type: K,
    ...args: Parameters<NonNullable<EmitterMap[K]>>
  ): boolean {
    return this.coreSystem.trigger(type, ...args);
  }

  // ============================================
  // PUBLIC API: Component Registration
  // ============================================

  public addComponent(component: CustomComponent): void {
    this.coreSystem.addComponent(component);
  }

  public removeComponent(id: string): boolean {
    return this.coreSystem.removeComponent(id);
  }

  public clearComponentSlot(slot: string): void {
    this.coreSystem.clearComponentSlot(slot);
  }

  public registerComponent(name: string, component: any): void {
    if ((window as any).engine.components[name]) {
      gameLogger.overwrite(`registerComponent: '${name}' already exists and will be overwritten`);
    }
    (window as any).engine.components[name] = component;
    gameLogger.info(`registerComponent: '${name}'`);
  }

  public getComponent(name: string): any {
    const comp = (window as any).engine.components[name];
    if (!comp) {
      gameLogger.error(`getComponent: '${name}' not found. Make sure it was registered with game.registerComponent() or is a built-in engine component.`);
    }
    return comp;
  }

  // ============================================
  // PUBLIC API: Service Registry
  // ============================================

  /**
   * Register a named service (utility object/function) for cross-script sharing.
   */
  public registerService(id: string, service: any): void {
    if (this.serviceRegistry.has(id)) {
      gameLogger.overwrite(`Service "${id}" already exists - overwriting`);
    }
    this.serviceRegistry.set(id, service);
  }

  /**
   * Get a registered service by ID.
   */
  public getService(id: string): any {
    const svc = this.serviceRegistry.get(id);
    if (!svc) {
      gameLogger.error(`Service "${id}" not found. Register it with game.registerService().`);
    }
    return svc;
  }

  /**
   * Whether a plugin is installed (its plugin.json was loaded). Reliable at any plugin-script
   * load time regardless of plugin order — configs load in a pass before any script runs.
   */
  public hasPlugin(pluginId: string): boolean {
    return this.coreSystem.pluginConfigs.has(pluginId);
  }

  // ============================================
  // PUBLIC API: State Management
  // ============================================

  public registerState<T>(key: string, defaultValue: T): void {
    this.coreSystem.registerState(key, defaultValue);
  }

  public getState<T>(key: string): T {
    return this.coreSystem.getState<T>(key);
  }

  /**
   * Whether a state key has been registered. Use before getState() for a state a mod owns —
   * getState() throws on an unregistered key.
   * @example if (game.hasState('mod_flag') && game.getState('mod_flag')) { ... }
   */
  public hasState(key: string): boolean {
    return this.coreSystem.hasState(key);
  }

  public setState<T>(key: string, value: T): void {
    this.coreSystem.setState(key, value);
  }

  // ============================================
  // PUBLIC API: Popups (the `popup_state` stack)
  // ============================================

  /** Open one or more popups (by registered `popup`-slot component id). Pushed on top; ids already open are ignored. */
  public openPopup(...ids: string[]): void {
    // Floating popover cards render above the modal layer (z 10000+ vs 500+), so drop them
    // before a modal takes over — otherwise they float on top of it and its mask.
    closePopupsByKey();
    const open = [...this.getOpenPopups()];
    for (const id of ids) if (id && !open.includes(id)) open.push(id);
    this.setState('popup_state', open);
    gameLogger.info(`[popup] Popup stack: [${open.join(', ')}]`);
  }

  /** Close one or more specific popups, leaving the rest of the stack open. */
  public closePopup(...ids: string[]): void {
    const open = this.getOpenPopups().filter(p => !ids.includes(p));
    this.setState('popup_state', open);
    gameLogger.info(`[popup] Popup stack: [${open.join(', ')}]`);
  }

  /** Close every open popup. */
  public closeAllPopups(): void {
    this.setState('popup_state', []);
    gameLogger.info('[popup] Closed all popups');
  }

  /** The currently open popup ids, bottom-to-top (last = topmost). */
  public getOpenPopups(): string[] {
    return this.getState<string[]>('popup_state') || [];
  }

  /** Whether a given popup id is currently open. */
  public isPopupOpen(id: string): boolean {
    return this.getOpenPopups().includes(id);
  }

  public getDungeonType(): "map" | "screen" | "text" | "travel" {
    return this.dungeonSystem.currentDungeon.value?.dungeon_type as "map" | "screen" | "text" | "travel";
  }

  /**
   * The currently loaded dungeon object (dungeons are built lazily — only the active one exists).
   * Exposes config-driven fields like `traits` (dungeon_traits values, e.g. level_group).
   */
  public getCurrentDungeon() {
    return this.dungeonSystem.currentDungeon.value || null;
  }

  /**
   * Advance to the next scene. `instant` applies only when there is no next scene: the fallback
   * exit closes immediately instead of the graceful actor fade-out. Pass true when the whole
   * screen is already changing (e.g. battle end), so a restored cast the player never saw doesn't
   * linger through the close animation.
   */
  public nextScene(instant: boolean = false) {
    this.dungeonSystem.nextScene(instant);
  }

  /**
   * Keep the story on the current paragraph while a window the player must close is open (a
   * rewards popup, a shop, a mini-game). Call it from the delayed action that opens the window:
   * the moves clicked with it (`scene`, `enter`, `exit`, `battle`…) wait instead of playing under
   * it. Pair with resumeFlow() when the window closes. The hold is saved with the game.
   */
  public holdFlow() {
    this.dungeonSystem.holdFlow();
  }

  /**
   * The window that called holdFlow() closed: play the moves it held, or the next paragraph when
   * none were clicked with it. `instant` as in nextScene(). Also call it when the window refuses to
   * open (no key, no rod), so the story goes on.
   */
  public resumeFlow(instant: boolean = false) {
    this.dungeonSystem.resumeFlow(instant);
  }

  /**
   * End the current event: the whole flow of paragraphs and scenes in the dialogue box, not just the
   * paragraph on screen. Runs a short graceful close first — the dialogue fades out and staged actors
   * leave with their slot exit animations — then tears down.
   * @param skipEvents - When true, room events don't fire after the exit
   * @param instant - Skip the close animation and tear down immediately
   */
  public exitEvent(skipEvents: boolean = false, instant: boolean = false) {
    this.dungeonSystem.exitEvent(skipEvents, instant);
  }

  public getFlag(id: string): number {
    return this.dungeonSystem.getFlag(id);
  }

  public setFlag(id: string, value: number): void {
    this.dungeonSystem.processFlagAction(`${id} = ${value}`);
  }

  /**
   * Move the player to a room: `room_id` in the current dungeon, or `dungeon_id.room_id`.
   * Returns false when the move was refused (a lock, a listener, an overweight bag): nothing has changed then.
   * An empty room of a travel dungeon (one that only leads to others) is never entered: the player
   * goes on to the room it leads to, or the travel map opens on it when it leads to several.
   * @example if (!game.enter('town.market')) game.showNotification('The gate is shut.');
   */
  public enter(val: string): boolean {
    return this.dungeonSystem.enter(val);
  }

  /**
   * A room's name, picture, lock and where its travel map spot leads, for any dungeon, loaded or not.
   * `shown` is its `if`, `open` its `active`, `hint` its `active_hint` (all set on the room's line in the content).
   * @param room `room_id` for the current dungeon, or `dungeon_id.room_id`
   */
  public getRoom(room: string): RoomInfo {
    return this.dungeonSystem.getRoomInfo(room);
  }

  /** Every room of a dungeon (the current one by default): id, name, picture, visited, lock. */
  public getRooms(dungeonId?: string): RoomInfo[] {
    return this.dungeonSystem.getRooms(dungeonId);
  }

  /**
   * A travel dungeon's map as the player gets it: each spot, and the rooms listed under a spot that
   * leads to several. Hidden rooms are left out.
   */
  public getTravelSpots(dungeonId?: string): TravelSpot[] {
    return this.dungeonSystem.getTravelSpots(dungeonId);
  }

  /**
   * Open a travel dungeon's map over the game (the current dungeon's by default), optionally zoomed
   * on one spot. Returns false when that dungeon has no travel map or a scene is running.
   */
  public openTravelMap(dungeonId?: string, spotId?: string): boolean {
    return this.dungeonSystem.openTravelMap(dungeonId, spotId);
  }

  public closeTravelMap(): void {
    this.dungeonSystem.closeTravelMap();
  }

  /** Whether a travel map is on screen. */
  public isTravelMapOpen(): boolean {
    return !!this.dungeonSystem.travelMap.value;
  }

  /**
   * Travel to a room the way a travel map does: the room's lock is asked, then the cancellable
   * `travel_before` emitter fires, then the player moves. Returns false when the travel did not happen.
   * @param room `room_id` for the current dungeon, or `dungeon_id.room_id`
   */
  public travel(room: string): boolean {
    return this.dungeonSystem.travel(room);
  }

  /**
   * The characters whose `location` trait is this room. Party members are left out.
   * @param room `room_id` for the current dungeon, or `dungeon_id.room_id`
   */
  public getCharactersAt(room: string): Character[] {
    return this.dungeonSystem.getCharactersAt(room);
  }

  /**
   * Start a conversation with a character: the first talk event waiting for them, or else the scene
   * their `dialogue` trait names. Returns false when they have nothing to say.
   */
  public talkTo(character: Character | string): boolean {
    const found = typeof character === 'string' ? this.getCharacter(character) : character;
    return found ? this.dungeonSystem.talkTo(found) : false;
  }

  /**
   * The marks a room carries right now: its waiting events, and the marked choices and quest logs its
   * encounters lead to. `dim` means the room is shut or the choice is locked.
   * @param room `room_id` for the current dungeon, or `dungeon_id.room_id`
   */
  public getRoomMarks(room: string): MarkHit[] {
    return this.dungeonSystem.getRoomMarks(room);
  }

  /**
   * The marks of an encounter right now: the marked choices and the quest logs not in the journal it
   * leads to. `dim` means the choice that leads there is locked.
   * @param encounter the encounter or its id (`room_id.encounter_id`)
   * @param dungeonId defaults to the current dungeon
   */
  public getEncounterMarks(encounter: DungeonEncounter | string, dungeonId?: string): MarkHit[] {
    return this.dungeonSystem.getEncounterMarks(encounter, dungeonId ?? null);
  }

  /** The marks a character carries right now: a waiting marked talk event, and the marked choices and quest logs their conversation leads to. */
  public getCharacterMarks(character: Character | string): MarkHit[] {
    return this.dungeonSystem.getCharacterMarks(character);
  }

  /** What a choice on screen shows in front of it: its own mark, or, with none, the quest marks of what it leads to. */
  public getChoiceMarks(choice: Choice): MarkHit[] {
    return this.dungeonSystem.getChoiceMarks(choice);
  }

  /**
   * Where a quest's next step is right now: the room, and what starts the step there (a room event that
   * fires on entry, an encounter to select, or a character to talk to), found the way the quest marks
   * are, so it points where the quest mark does. Unlike the marks it ignores an author's own mark, a
   * `mark: false` log and the switch that hides quest marks. Null when nothing reachable leads there.
   * @param quest `dungeon_id.quest_id`
   */
  public findQuestStep(quest: string): QuestStep | null {
    return this.dungeonSystem.contentGraph.findQuestStep(quest);
  }

  /**
   * Select an encounter of the room the player stands in, as clicking it does: its text and choices
   * show, and its own actions run. Returns false when the room has no such encounter or it is hidden.
   * @param encounterId `room_id.encounter_id`
   */
  public selectEncounter(encounterId: string): boolean {
    const encounter = this.dungeonSystem.currentDungeon.value?.encounters.get(encounterId);
    if (!encounter || !encounter.getVisibilityState()) return false;
    this.dungeonSystem.selectEncounter(encounter);
    return true;
  }

  /** Where a character is, read from its `location` trait (`dungeon_id.room_id@slot`). Null when it has none. */
  public getCharacterLocation(character: Character | string): CharacterLocation | null {
    return this.dungeonSystem.getCharacterLocation(character);
  }

  /** Id of the room the player is standing in. Null only before the first room loads. */
  public getCurrentRoomId(): string | null {
    return this.dungeonSystem.currentRoomId.value;
  }

  /**
   * Id of the dungeon whose rooms the player is in — the player is always in one.
   * This does NOT change while a cross-dungeon scene plays (e.g. a shared scene from
   * a "global" dungeon): it is where the player physically stands, not where the
   * running scene's lines live. Null only before the first dungeon loads.
   */
  public getCurrentDungeonId(): string | null {
    return this.dungeonSystem.currentDungeonId.value;
  }

  /**
   * Id of the dungeon whose content is playing: the running scene's dungeon, else the one the
   * player stands in. A flag named without a dungeon (`visits`, not `dungeon2.visits`) belongs
   * to this dungeon.
   */
  public getActiveDungeonId(): string | null {
    return this.dungeonSystem.activeDungeonId.value || this.dungeonSystem.currentDungeonId.value;
  }

  /**
   * Advance every collected collectable's regrow countdown by `turns`, across all
   * dungeons. Countdowns that reach 0 are cleared — the node becomes visible and
   * collectable again; entries without regrow are untouched. Called by time-system
   * plugins (turn_system wires it to `turn_advanced`); the engine never ticks itself.
   */
  public tickCollectables(turns: number, include?: (dungeonId: string) => boolean): void {
    this.dungeonSystem.tickCollectables(turns, include);
  }

  /** Clear a collectable's collected latch immediately — it regrows on the spot. */
  public uncollectEncounter(encounterId: string, dungeonId: string | null = null): void {
    this.dungeonSystem.uncollectEncounter(encounterId, dungeonId);
  }

  /** Has this collectable encounter been taken (and not yet regrown)? */
  public isEncounterCollected(encounterId: string, dungeonId: string | null = null): boolean {
    return this.dungeonSystem.isEncounterCollected(encounterId, dungeonId);
  }

  /**
   * Re-run the `discover` checks on the current room, revealing any hidden encounter the party
   * now meets the threshold for. The engine already scans on room entry and scene exit — call
   * this after anything else that can move a stat while the player stands still (time-system
   * plugins call it when the clock advances).
   */
  public scanDiscoverableEncounters(): void {
    this.dungeonSystem.scanDiscoverableEncounters();
  }

  /**
   * Plays a scene, resolving friendly id forms the same way the `scene` action does:
   * `scene`, `room.scene`, `dungeon.room.scene` (each optionally `#`-prefixed),
   * `&anchor`, `&dungeon.anchor`, `next`, `shift:x`, or a full `#room.scene.1.1.1` id.
   * Pass `{ root: false }` to play it as a cutaway — no root-scene staging (default
   * dungeon/room assets, dungeon music, `scene_play` default actors).
   */
  public playScene(sceneId: string | null, dungeonId: string | null = null, options?: ScenePlayOptions): void {
    this.dungeonSystem.playSceneResolver(sceneId, dungeonId, options);
  }

  public resolveSceneId(value: string): { sceneId: string | null, dungeonId: string | null } {
    return this.dungeonSystem.resolveSceneId(value);
  }

  /** Full id of the currently playing scene paragraph, or null when no scene is active. */
  public getCurrentSceneId(): string | null {
    return this.dungeonSystem.currentSceneId.value;
  }

  /**
   * The points of the scene point layout in force ({inspect}), with where each sits on screen now in viewport
   * pixels (mapped through the reference picture as drawn: fitted, zoomed, moved). `choice` is the visible
   * choice bound to the point on the menu up now ({point}), while its marker shows. Empty with no layout.
   * @example
   * for (const p of game.getScenePoints()) console.log(p.id, p.x, p.y, p.character);
   */
  public getScenePoints(): ScenePointInfo[] {
    return this.scenePointSystem.getScenePoints();
  }

  /**
   * A staged actor's on-screen box (the character's 1:1 doll frame) in viewport pixels, or null when the
   * character isn't drawn on stage. Pair it with the face_shift traits to find the face (mirror x when
   * `mirrored`). `hidden` while the body is staged but not shown (a scene point layout's hide_actors fade,
   * a plate that hides actors): its box is still there, nobody sees it.
   * @example
   * const r = game.getActorRect('alice'); if (r && !r.hidden) console.log(r.left + r.width / 2);
   */
  public getActorRect(characterId: string): { left: number; top: number; width: number; height: number; mirrored: boolean; hidden: boolean } | null {
    return this.scenePointSystem.getActorRect(characterId);
  }

  /**
   * The characters in the current scene: the staged actors (mid-exit ones included — they are
   * still on screen), followed by any `panel_actor` listed without art. Empty outside a scene.
   */
  public getActors(): Character[] {
    return this.dungeonSystem.getActors();
  }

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
  public pickActor(characterIds: string[], tone: string = ''): Promise<Character | null> {
    return this.dungeonSystem.pickActor(characterIds, tone);
  }

  /** End a pending pickActor: its promise resolves with null. Safe to call when none is pending. */
  public cancelActorPick(): void {
    this.dungeonSystem.cancelActorPick();
  }

  /** Whether a pickActor is waiting for the player's click. Reactive. */
  public isPickingActor(): boolean {
    return !!this.dungeonSystem.actorPick.value;
  }

  /**
   * Instantly remove every staged actor — no exit animations, pending removals canceled.
   * @param keepExiting - Leave mid-exit actors alone: they finish their exit animations,
   * and a following scene re-staging the same character revives them in place.
   */
  public clearActors(keepExiting: boolean = false): void {
    this.dungeonSystem.clearActors(keepExiting);
  }

  /**
   * Snapshot the live scene state (current paragraph, text, choices, actors, assets,
   * delayed actions) so an interrupting scene can play and the interrupted one be put
   * back afterward. Pair with {@link restoreSceneContext}. Used by battle systems for
   * mid-battle cutaway scenes.
   */
  public captureSceneContext(): SceneContext {
    return this.dungeonSystem.captureSceneContext();
  }

  /**
   * Restore a context captured with {@link captureSceneContext} WITHOUT replaying the
   * paragraph — no actions re-run, no enter animations. Safe to call synchronously
   * from an `event_idle` listener to hand control straight back to the interrupted scene.
   */
  public restoreSceneContext(ctx: SceneContext): void {
    this.dungeonSystem.restoreSceneContext(ctx);
  }

  public getDungeonId(dungeonId: string | null = null): string {
    return this.dungeonSystem.getDungeonId(dungeonId);
  }

  public getLineByDungeonId(lineId: string, dungeonId: string | null = null): DungeonLine {
    return this.dungeonSystem.getLineByDungeonId(lineId, dungeonId);
  }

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
  public findLineIds(prefix: string): { dungeonId: string; id: string }[] {
    return this.dungeonSystem.findLineIds(prefix);
  }

  public getDungeonDataById(id: string): DungeonData {
    return this.dungeonSystem.getDungeonDataById(id);
  }

  public addAssets(data: string[] | string): void {
    this.dungeonSystem.addAssets(data);
  }

  public removeAssets(data: string[] | string): void {
    this.dungeonSystem.removeAssets(data);
  }

  public getAssets(): SceneAsset[] {
    return this.dungeonSystem.getAssets();
  }

  public setAssets(assets: SceneAsset[]): void {
    this.dungeonSystem.setAssets(assets);
  }

  public clearAssets(): void {
    this.dungeonSystem.clearAssets();
  }

  /** Remove every staged asset except the dungeon/room defaults (the backdrop). */
  public clearTransientAssets(): void {
    this.dungeonSystem.clearTransientAssets();
  }

  /** Hard-clear the stage and re-stage the dungeon/room default assets fresh. */
  public resetToDefaultAssets(): void {
    this.dungeonSystem.resetToDefaultAssets();
  }

  public addFlash(flash: string): void {
    this.dungeonSystem.addFlash(flash);
  }

  public setMapZoomFactor(factor: number): void {
    this.dungeonSystem.setMapZoomFactor(factor);
  }

  public getDungeonName(dungeonId: string): string {
    return this.dungeonSystem.getDungeonName(dungeonId);
  }

  public getDungeonConfig(dungeonId: string) {
    return this.dungeonSystem.getDungeonConfig(dungeonId);
  }

  public addShadowDungeon(id: string, definition?: ShadowDungeonDefinition): void {
    this.dungeonSystem.addShadowDungeon(id, definition);
  }

  public removeShadowDungeon(id: string): boolean {
    return this.dungeonSystem.removeShadowDungeon(id);
  }

  public getQuestTitle(dungeonId: string, questId: string): string {
    return this.dungeonSystem.getQuestTitle(dungeonId, questId);
  }

  public getGoalTitle(dungeonId: string, questId: string, goalId: string): string {
    return this.dungeonSystem.getGoalTitle(dungeonId, questId, goalId);
  }

  public addQuestLog(dungeonId: string, questId: string, goalId: string, logId: string): void {
    this.dungeonSystem.addQuestLog(dungeonId, questId, goalId, logId);
  }

  // ============================================
  // PUBLIC API: Character System
  // ============================================

  public getCharacter(id: string): Character | null {
    return this.characterSystem.getCharacter(id);
  }

  public getParty(): Character[] {
    return this.characterSystem.party.value;
  }

  public getAllCharacters(): Character[] {
    return Array.from(this.characterSystem.characters.value.values());
  }

  /**
   * Create a character from a template (an id or a template object). The template can be left out when
   * `characterId` is one of a template's declared instances: the instance's template and overrides are used.
   * The character is not added to the game until `addCharacter()`.
   * @example game.addCharacter(game.createCharacter('guard1'));
   */
  public createCharacter(characterId: string, template?: any, skipEvents: boolean = false): Character {
    return this.characterSystem.createCharacter(characterId, template, skipEvents);
  }

  public createStatus(template: any | string): Status {
    return this.characterSystem.createStatus(template);
  }

  public addCharacter(character: Character, isParty: boolean = false): void {
    this.characterSystem.addCharacter(character, isParty);
  }

  public isCharacterInParty(character: Character | string): boolean {
    return this.characterSystem.isCharacterInParty(character);
  }

  /**
   * Warms the browser cache with every image a character may render (skin-layer
   * frames, masks, face) so attribute swaps never fetch mid-animation. Accepts a
   * live Character, a live character id, or a character TEMPLATE id (for
   * not-yet-spawned characters like ability summons). Never rejects.
   */
  public preloadCharacterAssets(target: Character | string, options?: PreloadCharacterAssetsOptions): Promise<void> {
    return preloadCharacterAssets(target, options);
  }

  /**
   * Shows/hides a full-screen "Loading" overlay (same visual as the initial game
   * load) WITHOUT unmounting the game — use around asset preloading.
   */
  public setScreenLoading(value: boolean): void {
    this.coreSystem.screenLoading.value = value;
  }

  public addToParty(character: Character | string): void {
    this.characterSystem.addToParty(character);
  }

  public removeFromParty(character: Character | string): void {
    this.characterSystem.removeFromParty(character);
  }

  /**
   * Reorder the party without join/leave side effects. `orderedIds` must contain exactly the
   * current party members in their new order; anything else is rejected with an error log.
   */
  public reorderParty(orderedIds: string[]): void {
    this.characterSystem.reorderParty(orderedIds);
  }

  public deleteCharacter(character: Character | string): void {
    this.characterSystem.deleteCharacter(character);
  }

  /**
   * Destroy a character and rebuild it from its template under the same id; party membership is kept.
   * A declared template instance is rebuilt with its overrides, and is created when it does not exist yet.
   * Pass templateId to rebuild as a different template.
   */
  public resetCharacter(character: Character | string, templateId?: string): Character {
    return this.characterSystem.resetCharacter(character, templateId);
  }

  /**
   * Parse a generic `id<op>value` specification into a typed list of ops.
   */
  public parseOpsSpec(data: string | Record<string, any>): Array<{ id: string; op: '=' | '+=' | '-='; value: any }> {
    return this.logicSystem.parseOpsSpec(data);
  }

  /**
   * Parse a `targetId->item & item & ..., targetId->!item, ...` specification
   * into a typed list of per-target add/remove operations.
   * See {@link LogicSystem.parseTargetedSpec} for behaviour.
   */
  public parseTargetedSpec(data: string): Array<{ characterId: string; items: Array<{ name: string; remove: boolean }> }> {
    return this.logicSystem.parseTargetedSpec(data);
  }

  // ============================================
  // PUBLIC API: Item System
  // ============================================

  public addLearnedRecipe(recipeId: string): void {
    this.itemSystem.addLearnedRecipe(recipeId);
  }

  public getLearnedRecipes(): Set<string> {
    return this.itemSystem.getLearnedRecipes();
  }

  public discoverItem(itemId: string): void {
    this.itemSystem.discoverItem(itemId);
  }

  public isItemDiscovered(itemId: string): boolean {
    return this.itemSystem.isItemDiscovered(itemId);
  }

  /**
   * Open an item's `readable` text, as the inventory's Read choice does. Takes a live item or an item
   * template id; an id need not be carried. Returns false when the item has no readable source.
   */
  public readItem(itemOrId: Item | string): boolean {
    return this.itemSystem.readItem(itemOrId);
  }

  public getDiscoveredItems(): Set<string> {
    return this.itemSystem.getDiscoveredItems();
  }

  // ============================================
  // PUBLIC API: Accolades (achievements)
  // ============================================

  /**
   * Add to an accolade's progress (default +1). Completion is progress >= target; crossing the
   * target queues the unlock notification. Writes are ignored during gallery replay and while
   * the `accolades_frozen` state is set.
   * @example game.progressAccolade('anal_slut');
   */
  public progressAccolade(id: string, delta: number = 1): void {
    this.accoladeSystem.progressAccolade(id, delta);
  }

  /**
   * Set an accolade's progress to an absolute value — only ever raises, never lowers.
   * Use for set-size style tracking ("outfits worn so far") and best-of values.
   * @example game.setAccoladeProgress('well_dressed', wornOutfits.length);
   */
  public setAccoladeProgress(id: string, value: number): void {
    this.accoladeSystem.setAccoladeProgress(id, value);
  }

  /**
   * Supply the target for an accolade authored with target 0/empty — computed from data at
   * script load (e.g. "wear every outfit" counts outfit templates). Until a target exists the
   * accolade cannot complete.
   * @example game.setAccoladeTarget('well_dressed', outfitCount);
   */
  public setAccoladeTarget(id: string, target: number): void {
    this.accoladeSystem.setAccoladeTarget(id, target);
  }

  /** Current progress of an accolade (0 if untouched). */
  public getAccoladeProgress(id: string): number {
    return this.accoladeSystem.getAccoladeProgress(id);
  }

  /** Effective target of an accolade — the runtime-set value if any, else the data row's; 0 = no target yet. */
  public getAccoladeTarget(id: string): number {
    return this.accoladeSystem.getAccoladeTarget(id);
  }

  /** Whether an accolade is completed (progress >= target; disabled rows never complete). */
  public isAccoladeCompleted(id: string): boolean {
    return this.accoladeSystem.isAccoladeCompleted(id);
  }

  /** Reward points an achievement is worth: its own `points`, else its tier's default. */
  public getAccoladePoints(id: string): number {
    return this.accoladeSystem.getAccoladePoints(id);
  }

  /** Reward points earned so far — the sum over completed achievements. */
  public getEarnedPoints(): number {
    return this.accoladeSystem.getEarnedPoints();
  }

  /** Reward points on offer across the whole catalog. */
  public getTotalPoints(): number {
    return this.accoladeSystem.getTotalPoints();
  }

  /** Ids of every accolade carrying the tag (empty array for unknown tags). */
  public getAccoladesByTag(tag: string): string[] {
    return this.accoladeSystem.getAccoladesByTag(tag);
  }

  /**
   * progressAccolade for every accolade carrying the tag — one call advances a whole tier
   * family ("seed_ass" on Backdoor Open / Anal Slut / Bottomless).
   * @example game.progressAccoladesByTag('seed_' + reservoir);
   */
  public progressAccoladesByTag(tag: string, delta: number = 1): void {
    this.accoladeSystem.progressAccoladesByTag(tag, delta);
  }

  /** setAccoladeProgress for every accolade carrying the tag. */
  public setAccoladeProgressByTag(tag: string, value: number): void {
    this.accoladeSystem.setAccoladeProgressByTag(tag, value);
  }

  public createInventory(id: string, template?: any | string): Inventory {
    return this.itemSystem.createInventory(id, template);
  }

  public addInventory(inventory: Inventory): void {
    this.itemSystem.addInventory(inventory);
  }

  public removeInventory(inventory: string | Inventory): boolean {
    return this.itemSystem.removeInventory(inventory);
  }

  public openExchange(inventoryId: string, state: 'loot' | 'trade'): void {
    this.itemSystem.openExchange(inventoryId, state);
  }

  public createItem(template: any | string): Item {
    return this.itemSystem.createItem(template);
  }

  public getInventory(id: string): Inventory | null {
    return this.itemSystem.getInventory(id);
  }

  /**
   * Get the party's shared inventory — the main party bag every party member draws from.
   * @returns The party inventory, or null if it has not been created yet.
   * @example
   * const scarves = game.getPartyInventory()?.getItemQuantity('scarf_ghost') ?? 0;
   */
  public getPartyInventory(): Inventory | null {
    return this.itemSystem.getInventory(PARTY_INVENTORY_ID);
  }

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
  public getItemStats(item: Item, slot?: ItemSlot | null, character?: Character | null): Record<string, number> {
    return this.itemSystem.getItemStats(item, slot, character);
  }

  public canUseItems(): boolean {
    return this.itemSystem.canUseItems();
  }

  public closeExchangeInventory(exchangeInventory: Inventory): void {
    this.itemSystem.closeExchangeInventory(exchangeInventory);
  }

  /**
   * Move an item across the open exchange, exactly as clicking it there does: in a trade the
   * receiving side pays the item's trade price × quantity and the giving side is paid.
   * @param silent - Suppress the failure notifications, for batch moves that report once at the end.
   * @returns true if the item moved; a refused move changes nothing.
   * @example
   * const party = game.getPartyInventory();
   * game.exchangeItem(item, party, merchant, item.quantity);
   */
  public exchangeItem(item: Item, source: Inventory, target: Inventory, quantity: number, silent: boolean = false): boolean {
    return this.itemSystem.exchangeItem(item, source, target, quantity, silent);
  }

  // ============================================
  // PUBLIC API: Music & Sound
  // ============================================

  /**
   * Play music by id, `"!"` to stop it, or `false` to fall back to the current dungeon's music.
   * The id takes an inline tail: `forest(fade_in=3, volume=0.6, fade_out=2, shuffle=false)`.
   * `fade_out` is how the outgoing track leaves; the rest describe the incoming one. Unset values
   * come from the track's own fields, then the engine defaults (1 s fade-out, no fade-in).
   * @param disableTransition - When true, switch instantly: no fade-out and no fade-in.
   */
  public setMusic(val: string | false, disableTransition: boolean = false) {
    this.coreSystem.setMusic(val, false, disableTransition);
  }

  /**
   * Play sound effect(s) by id. Each id takes an inline tail, `rain(volume=0.4, fade_in=2, delay=0.5)`,
   * overriding the sound's own `volume`, `fade_in`, `fade_out` and `delay` for this play. Sounds
   * flagged `loop` in the editor repeat their whole file sequence until stopped, or until the scene exits;
   * playing a loop that is already running leaves it running. Sounds sharing a `channel` replace each other.
   * An audio file's path works in place of an id (`assets/.../hit.mp3`, as a `file` field with
   * `fileType: 'audio'` stores it): that one file plays with the default settings, tail overrides apply.
   */
  public playSounds(val: string | string[]) {
    this.coreSystem.playSounds(val);
  }

  /**
   * Stop sound(s) by id, looping or not. Omit `val` to stop every sound currently playing.
   * @param fadeOut - Seconds to fade instead of cutting. An id's own `(fade_out=N)` tail wins over it;
   * with neither, the sound's `fade_out` field applies.
   */
  public stopSounds(val?: string | string[], fadeOut?: number) {
    this.coreSystem.stopSounds(val, { fadeOut });
  }

  public setGrade(val: string | boolean | Record<string, any> | null, instant: boolean = false) {
    this.dungeonSystem.setGrade(val, instant);
  }

  public getGrade(): SceneGradeState | null {
    return this.dungeonSystem.getGrade();
  }

  /**
   * Ambient particles over the scene backgrounds: "fireflies", "motes" or "embers", with an optional
   * density multiplier ("fireflies#0.5"). false/"none" clears. Persists across rooms and saves.
   */
  public setAmbient(val: string | boolean | null) {
    this.dungeonSystem.setAmbient(val);
  }

  public getAmbient(): SceneAmbientState | null {
    return this.dungeonSystem.getAmbient();
  }

  // ============================================
  // PUBLIC API: Store System
  // ============================================

  public createStore(id: string): Map<string, any> {
    return this.coreSystem.createStore(id);
  }

  public getStore(id: string): Map<string, any> {
    return this.coreSystem.getStore(id);
  }

  public hasStore(id: string): boolean {
    return this.coreSystem.hasStore(id);
  }

  public deleteStore(id: string): void {
    this.coreSystem.deleteStore(id);
  }

  /**
   * Get a reactive computed reference to store data.
   * Use this in Vue components instead of getStore() to maintain reactivity.
   * @param id - The store ID
   * @param key - Optional key to get a specific item from the store
   * @returns A computed ref that reactively tracks the store data
   * @example
   * // Get reactive ref to entire store
   * const runsStore = game.useStore("runs");
   *
   * // Get reactive ref to specific item
   * const run = game.useStore("runs", runUid);
   */
  public useStore<T = any>(id: string, key?: string): ComputedRef<T | undefined> {
    if (key) {
      return computed(() => this.coreSystem.getStore(id)?.get(key) as T | undefined);
    }
    return computed(() => this.coreSystem.getStore(id) as unknown as T | undefined);
  }

  // ============================================
  // PUBLIC API: Settings
  // ============================================

  /**
   * Get an engine-level setting value (persisted to browser, shared across all games).
   */
  public getEngineSetting(key: string): any {
    return Global.getInstance().userSettings.value[key];
  }

  /**
   * Set an engine-level setting value. Automatically persisted to browser localStorage.
   */
  public setEngineSetting(key: string, value: any): void {
    Global.getInstance().userSettings.value[key] = value;
  }

  /**
   * Get a per-game setting value (defined in game_settings.json, shown in Game Settings menu).
   */
  public getGameSetting(key: string): any {
    return this.coreSystem.settings.value[key];
  }

  /**
   * Set a per-game setting value. Persisted in save files. Fires `game_setting_change`.
   */
  public setGameSetting(key: string, value: any): void {
    const oldValue = this.coreSystem.settings.value[key];
    this.coreSystem.settings.value[key] = value;
    this.trigger('game_setting_change', key, value, oldValue);
  }

  /**
   * Get a debug option's value (the Debug tab of the options menu). Always `false` outside dev mode.
   * Reactive: read it inside a computed to follow the toggle.
   */
  public getDebugSetting(key: string): any {
    return this.coreSystem.getDebugSetting(key as keyof DebugSettingsType);
  }

  // ============================================
  // PUBLIC API: Plugin System
  // ============================================

  public getPluginPath(pluginId: string): string | null {
    return this.coreSystem.pluginPaths.get(pluginId) || null;
  }

  // ============================================
  // PUBLIC API: Data Access
  // ============================================

  public getData(filePath: string, noCopy?: boolean): Map<string, any> | Record<string, any> {
    const data = this.coreSystem.dataRegistry.get(filePath);
    if (!data) {
      throw new Error(`Data does not exist for path: ${filePath}`);
    }
    return noCopy ? data : copy(data);
  }

  public getProperty(id: string) {
    let property = this.coreSystem.getProperty(id);
    if (!property) {
      throw new Error(`Property not found for id: ${id}`);
    }
    return property;
  }

  // ============================================
  // PUBLIC API: Logic System (Conditions, Actions, Placeholders)
  // ============================================

  public registerCondition(id: string, func: Function, info?: CallEntry) {
    this.logicSystem.registerCondition(id, func, info);
  }

  public registerAction(id: string, actionObject: ActionObject | Function) {
    if (typeof actionObject === 'function') {
      this.logicSystem.registerAction(id, { action: actionObject });
    } else {
      this.logicSystem.registerAction(id, actionObject);
    }
  }

  public registerPlaceholder(id: string, func: Function, info?: CallEntry) {
    this.logicSystem.registerPlaceholder(id, func, info);
  }

  /**
   * Register a `[name]…[/name]` text effect. Each wrapped letter carries `fx-<name>` for the
   * game's CSS to style, plus the classes of the `base` effects it builds on.
   */
  public registerTextEffect(name: string, base: string[] = []) {
    this.logicSystem.registerTextEffect(name, base);
  }

  /**
   * Register a custom renderer for an ability aspect's `[v]` (and sibling `[id]`) substitution.
   * The renderer's return value (HTML string) replaces the default `<b>value</b>` wrap.
   *
   * Use this to surface derived values (e.g. "20% of power (60)" instead of just "20") in
   * auto-generated ability tooltips. Renderers receive `{ value, aspects, character? }` —
   * `character` is present when the tooltip is built with a `characterId`.
   */
  public registerAspectRenderer(aspectId: string, fn: AspectRenderer) {
    this.logicSystem.registerAspectRenderer(aspectId, fn);
  }

  @Skip()
  private _abilityUsabilityCheckers: ((characterId: string, abilityId: string) => boolean)[] = [];
  /**
   * Register a provider that decides whether a character can currently use an ability (e.g. a battle
   * system). Each returns true=usable / false=blocks. Multiple systems can register; an ability is
   * usable only if every checker passes. Used by UI (e.g. AbilityCard) to grey out unusable abilities.
   */
  public registerAbilityUsabilityChecker(fn: (characterId: string, abilityId: string) => boolean): void {
    this._abilityUsabilityCheckers.push(fn);
  }
  /** True unless some registered checker blocks the ability. No checkers registered → usable. */
  public isAbilityUsable(characterId: string, abilityId: string): boolean {
    return this._abilityUsabilityCheckers.every(fn => typeof fn !== 'function' || fn(characterId, abilityId));
  }

  /** Returns the current resolve context set by `resolveString(input, noExecute, context)`. Use inside custom placeholders. */
  public getResolveContext(): Record<string, any> {
    return this.logicSystem.resolveContext;
  }

  // ============================================
  // PUBLIC API: Narrative System
  // ============================================

  public registerNarrativeState(id: string, evaluator: Function) {
    this.narrativeSystem.registerState(id, evaluator);
  }

  /** Returns a record by id, or undefined if not found. */
  public getRecord(id: string) {
    return this.narrativeSystem.getRecord(id);
  }

  /** Marks a record as discovered. No-op if already discovered or unknown id. */
  public discoverRecord(id: string): void {
    this.narrativeSystem.discoverRecord(id);
  }

  /** Returns true if the record is discovered (or has auto_discovery=true). */
  public isRecordDiscovered(id: string): boolean {
    return this.narrativeSystem.isRecordDiscovered(id);
  }

  /**
   * Returns child records of `parentId` that the player has discovered, in discovery order.
   * Used to render layered encyclopedia / popover entries that grow as the story unfolds.
   */
  public getDiscoveredChildren(parentId: string) {
    return this.narrativeSystem.getDiscoveredChildren(parentId);
  }

  /** Returns all encyclopedia trees, sorted by `order`. */
  /** The encyclopedia's tabs in order. A `debug` tree (writer notes) is listed only in dev mode. */
  public getEncyclopediaTrees() {
    const dev = this.isDevMode();
    return [...this.narrativeSystem.encyclopediaTreesMap.values()]
      .filter(tree => dev || !tree.debug)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  /** True if the record is a writer note: listed in a `debug` encyclopedia tree, shown only in dev mode. */
  public isDebugRecord(id: string): boolean {
    return this.narrativeSystem.isDebugRecord(id);
  }

  /** Returns true if the record is referenced by any encyclopedia tree (i.e., has a full entry to "open"). */
  public isRecordInEncyclopedia(id: string): boolean {
    return this.narrativeSystem.isRecordInEncyclopedia(id);
  }

  /** Switches the progression UI to the Encyclopedia tab and selects the given record. No-op if the record isn't in any tree. */
  public openEncyclopediaForRecord(recordId: string): void {
    this.narrativeSystem.openInEncyclopedia(recordId);
    this.coreSystem.setState('progression_state', 'encyclopedia');
  }

  /** Returns the id of the first discovered encyclopedia record whose `character` is this template, or null. */
  public getCharacterRecordId(templateId: string): string | null {
    return this.narrativeSystem.getCharacterRecordId(templateId);
  }

  /** Returns true if the character template sits in a character gallery and the player has met the character. */
  public isCharacterInGallery(templateId: string): boolean {
    const galleryId = this.characterSystem.templatesMap.get(templateId)?.gallery?.gallery_id;
    if (!galleryId || this.coreSystem.galleriesMap.get(galleryId)?.type !== 'characters') return false;
    return this.coreSystem.isCharacterDiscovered(templateId);
  }

  /**
   * Opens the progression UI on the tab registered under this id in the 'progression-tabs' slot
   * (a built-in tab such as 'quests' or 'encyclopedia', or one a game or plugin added). No-op if no tab has that id.
   */
  public openProgressionTab(id: string): void {
    if (!this.coreSystem.getComponentsBySlot('progression-tabs').some((tab) => tab.id === id)) return;
    this.coreSystem.setState('progression_state', id);
  }

  /** Switches the progression UI to the Gallery's Characters tab with the given character selected. No-op if `isCharacterInGallery()` is false. */
  public openGalleryForCharacter(templateId: string): void {
    if (!this.isCharacterInGallery(templateId)) return;
    this.coreSystem.galleryFocusCharacterId.value = templateId;
    this.coreSystem.setState('gallery_tab', 'characters');
    this.coreSystem.setState('progression_state', 'gallery');
  }

  public registerStatComputer(key: string, computer: StatComputerFunction): void {
    this.characterSystem.registerStatComputer(key, computer);
  }

  public getStatComputer(key: string): StatComputerFunction | undefined {
    return this.characterSystem.getStatComputer(key);
  }

  public registerStatGroupResolver(resolver: StatGroupResolverFunction): void {
    this.characterSystem.registerStatGroupResolver(resolver);
  }

  public execute(params: Record<string, any> | string, skipDelayed: boolean = false) {
    this.logicSystem.resolveActions(params, skipDelayed);
  }

  public createCustomChoice(params: { id: string; name?: string; params?: string | Record<string, any> }): Choice {
    return this.logicSystem.createCustomChoice(params);
  }

  public resolveString(input: string, noExecuteActions: boolean = false, context?: Record<string, any>): { output: string; actions: Record<string, any> } {
    return this.logicSystem.resolveString(input, noExecuteActions, context);
  }

  public buildAbilityEffectsDescription(
    abilityIdOrData: string | { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> },
    characterId?: string, isFlat?: boolean,
    baseData?: { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> }
  ): { name?: string, lines: string[] }[] | string[] {
    return this.logicSystem.buildAbilityEffectsDescription(abilityIdOrData, characterId, isFlat, baseData);
  }

  public buildAbilityMetaDescription(
    abilityIdOrData: string | { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> },
    characterId?: string,
    baseData?: { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> }
  ): string[] {
    return this.logicSystem.buildAbilityMetaDescription(abilityIdOrData, characterId, baseData);
  }

  public mergeAbilityData(base: any, modifier: any): { meta: Record<string, any>, effects: Record<string, Record<string, any>> } {
    return this.characterSystem.mergeAbilityData(base, modifier);
  }

  public getLine(lineId: string, params: Record<string, any> = {}): string {
    return this.logicSystem.getLine(lineId, params);
  }

  // ============================================
  // POOL SYSTEM
  // ============================================

  /**
   * Draw templates from a pool based on weighted random selection.
   * @param entry Pool entry ID or custom entry object
   * @param settings Optional draw settings (type: 'weight'|'chance', draws: number, unique: boolean)
   * @returns Array of { id, quantity } results drawn from the pool
   */
  public drawFromPool(entry: string | PoolEntryObject, settings?: PoolSettings): PoolDrawResult[] {
    return this.logicSystem.drawFromPool(entry, settings);
  }

  /**
   * Draw items from a collection based on random selection.
   * @param data Collection to draw from (Array, Map, or Record)
   * @param settings Draw settings (type: 'uniform'|'weight'|'chance', count, unique)
   * @returns Array of drawn items
   */
  public drawFromCollection<T>(
    data: T[] | Map<string, T> | Record<string, T>,
    settings?: CollectionSettings
  ): T[] {
    return this.logicSystem.drawFromCollection(data, settings);
  }

  /**
   * Convert a Record to an array of objects with id and value fields.
   * @param data Record to convert (e.g., { goblins: 50, orcs: 30 })
   * @param valueField Name for the value field (e.g., 'weight', 'amount', 'chance')
   * @returns Array of objects (e.g., [{ id: 'goblins', weight: 50 }, ...])
   */
  public toEntries<T>(data: Record<string, T>, valueField: string): { id: string;[key: string]: T | string }[] {
    return this.logicSystem.toEntries(data, valueField);
  }

  // ============================================
  // MISCELLANEOUS
  // ============================================

  public showNotification(message: string) {
    Global.getInstance().addNotification(message);
  }

  public isDevMode(): boolean {
    return localStorage.getItem('devMode') === 'true';
  }


  // ============================================
  // SINGLETON PATTERN
  // ============================================

  private constructor() {
    // Private constructor for singleton pattern
  }

  private static instance: Game | null = null;

  /**
   * Get the singleton instance of the Game class.
   * @returns The Game instance
   */
  public static getInstance(): Game {
    if (!Game.instance) {
      Game.instance = new Game();
    }
    return Game.instance;
  }

  /**
   * Reset the singleton instance (used for testing or restarting).
   */
  public static resetInstance() {
    Game.instance = null;
  }
}
