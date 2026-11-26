import { Global } from "../global/global";
import { ManifestObject, ManifestSchema } from "../schemas/manifestSchema";
import { mergeObjectArraySequentially } from "../functions/mergeById";
import { Observable, Subject, BehaviorSubject, takeUntil, filter, firstValueFrom, of } from 'rxjs';
import { Schema, Schemable, SchemaToType, dropHiddenFields, getFileExtensions, isFieldShown } from "../utility/schema";
import { EditorMap } from "./editorMap";
import { debounceTime, switchMap, startWith, catchError, map, tap } from 'rxjs/operators';
import { ref, reactive, Ref, watch, nextTick, computed, Component } from "vue";
import { writeContentParsed, refreshStaleContent } from "../services/contentFreshness";
import { DevEncountersDefaultObject, DevEncountersDefaultSchema } from "../schemas/devEncountersDefaultSchema";
import ShortUniqueId from 'short-unique-id';
import { EDITOR_TABS, EditorTab, registerEditorCustomComponents } from "./editorTabs";
import { PluginManager } from "./pluginManager";
import { DungeonConfigObject, DungeonType } from "../schemas/dungeonConfigSchema";
import { showConfirm, showAlert } from "../services/dialogService";
import { FilterPresetManager, FILTER_PRESETS_FILE } from "./filterPresets";
import { DevSettingsObject } from "../schemas/devSettings";
import { jsonrepair } from 'jsonrepair';
import { setHideEmpty } from './hideEmptyTabs';
import { enableFirstSteps } from './firstSteps';
import { EditorHistory } from './editorHistory';
import { DungeonRefIndex } from './dungeonRefIndex';
import { parseDungeonRef } from '../utility/dungeonRef';

export type DungeonConfigBonus = {
  map_width?: number;
  map_height?: number;
  /** Each room picture's size by its path, measured when the content was parsed. */
  picture_sizes?: Record<string, { width: number; height: number }>;
}
export type DungeonConfigParsed = DungeonConfigObject & DungeonConfigBonus;

// Custom component type for editor popups
export type EditorCustomComponent = {
  id: string;
  name: string;
  component: Component;
}

// Props interface that all custom popup components should receive
export interface EditorCustomPopupProps {
  item: any;
  coreItem?: any;
  schema?: Schema;
  subtabId: string;
}

// Define the structure for the persistent state
interface EditorState {
  selectedGame: string | null; // Use null instead of undefined for JSON compatibility
  selectedMod: string | null;
  selectedMainTab: string;
  selectedDungeon?: string | null; // TODO
  selectedSubTabs: { [mainTabId: string]: string }; // Stores the active subtab for each main tab
}

// Define the structure for file search trigger
interface FileSearchCriteria {
  searchTerm: string;
  fileType: string;
}

/** Order in which array files are written: `order` first, then id with numbers compared by value ("4.x" < "40.x"). */
export function compareFileEntries(a: any, b: any): number {
  const orderA = a.order ?? 0;
  const orderB = b.order ?? 0;
  if (orderA !== orderB) return orderA - orderB;
  return a.id.localeCompare(b.id, undefined, { numeric: true });
}

export class Editor {
  private static instance: Editor;
  private global: Global;
  public pluginManager: PluginManager;
  public filterPresets: FilterPresetManager;
  /** Back / Forward over the tabs, subtabs and dungeons visited. */
  public readonly history: EditorHistory = new EditorHistory(this);
  test: string = "editor test";
  public map: EditorMap;

  public devSettings: Ref<DevSettingsObject | null> = ref(null);
  // _core's asset_folders, merged into a mod's file search at runtime. Never written into the
  // mod's own dev_settings — asset_folders also drives export, and a mod must not bundle _core.
  private coreAssetFolders: string[] = [];

  // Single localStorage key for the entire state
  private readonly EDITOR_STATE_KEY = 'dryadEditor_state';

  // Store original main tab before plugin restoration
  private originalSavedMainTab: string | null = null;
  // test
  // --- State Management ---
  public state: EditorState = reactive({
    selectedGame: null,
    selectedMod: null,
    selectedMainTab: 'general', // Default value
    selectedDungeon: null,
    selectedSubTabs: {}
  });

  private switchTimeout: ReturnType<typeof setTimeout> | null = null;

  public hasUnsavedChanges: Ref<boolean> = ref(false); // Flag to track explicit changes

  // The loaded tab's entries as they are on disk (JSON by entryKey), taken at load and refreshed by
  // every write, for a tab with plugin save hooks only: a hook runs on the entries a save changes.
  private savedEntries = new Map<string, string>();
  // The save in progress: saves run one at a time (see saveActiveObject).
  private saving: Promise<boolean> | null = null;

  // --- File Search Properties ---
  private fileSearchSubject = new Subject<FileSearchCriteria>();
  public filteredFileResults$: Observable<string[]> = of([]);
  public isSearchingFiles: Ref<boolean> = ref(false);
  private allFilesCache: { [key: string]: string[] } = {};
  // --- End File Search Properties ---

  /** Dungeons, rooms and scenes the dungeonRoom / dungeonScene fields offer. */
  public dungeonRefs = new DungeonRefIndex(this);

  // --- WebP Conversion Settings ---
  public webpAutoConvert: Ref<boolean> = ref(false);
  public webpBackupOriginal: Ref<boolean> = ref(true);
  public webpQuality: Ref<number> = ref(95);
  public webpLossless: Ref<boolean> = ref(false);
  // --- End WebP Conversion Settings ---

  // --- Schema Key Filter ---
  // Stores filter text per schema field key (persists across array items)
  public schemaKeyFilters: Ref<Record<string, string>> = ref({});
  // --- End Schema Key Filter ---

  // --- Shared ID Filter (Dbookmarks search box <-> Dsearch "ID contains") ---
  public idFilter: Ref<string> = ref('');
  // --- End Shared ID Filter ---

  // --- Active Bookmark (scrollspy) ---
  public activeBookmarkId: Ref<string | null> = ref(null);
  public activeItemUids: Ref<Set<string>> = ref(new Set());
  public pendingNestedRenders: Ref<number> = ref(0);
  // --- End Active Bookmark ---

  // --- Custom Component Registry ---
  private editorCustomComponents = new Map<string, EditorCustomComponent>();
  // --- End Custom Component Registry ---

  // Function to stop the current activeObject watcher
  private stopActiveObjectWatcher: (() => void) | null = null;

  private constructor() {
    this.global = Global.getInstance();
    this.pluginManager = new PluginManager();
    this.filterPresets = new FilterPresetManager(this);


    // Assign the instance *before* potentially creating dependents like EditorMap
    // Although getInstance handles this, being explicit can help clarity.
    // Editor.instance = this; // Not strictly needed if getInstance is used correctly

    //this.loadState(); // Load state from localStorage on initialization
    this.map = new EditorMap(this); // Pass 'this' (the current Editor instance)

    // --- Initialize File Search ---
    this.setupFileSearch();
    // --- End Initialize File Search ---

    // --- Initialize WebP Settings ---
    this.loadWebPSettings();
    this.watchWebPSettings();
    // --- End Initialize WebP Settings ---
  }

  public static getInstance(): Editor {
    if (!Editor.instance) {
      // Create the instance FIRST
      const newInstance = new Editor();
      // Assign it to the static property
      Editor.instance = newInstance;
      // Register custom components after instance is created
      registerEditorCustomComponents(newInstance);
      // THEN return it
      return newInstance;
    }
    return Editor.instance;
  }

  public async init(): Promise<void> {


    this.loadState(); // Load state from localStorage on initialization


    // init active plugins
    //console.warn('INIT ACTIVE PLUGINS');
    //await this.pluginManager.initActivePlugins(this.selectedGame ?? '', this.selectedMod ?? '');
    //console.log('PLUGIN LIST:', this.pluginManager.pluginList.value);
    //console.log('ACTIVE PLUGINS:', this.pluginManager.plugins.value);
    //console.log('PLUGIN TABS:', this.pluginManager.pluginTabs.value);

    //this.loadState(); // we need to load the state again after initializing the plugins

    await this.loadGames();
    const gameToSelect = this.state.selectedGame || this.games[0]?.id || '';
    await this.setGame(gameToSelect, true);
    //await this.loadGames();
    //await this.loadActiveObject();
    //await this.loadDungeons();


  }

  public getAllTabs(): EditorTab[] {
    // console.log('GET ALL TABS:', [...EDITOR_TABS, ...this.pluginManager.pluginTabs.value]);
    return [...EDITOR_TABS, ...this.pluginManager.pluginTabs.value];
  }


  public async fetchDevSettings(): Promise<void> {
    const devSettings = await this.global.readJson(`games_files/${this.selectedGame}/${this.selectedMod}/dev/dev_settings.json`) as DevSettingsObject;
    this.devSettings.value = devSettings;

    this.coreAssetFolders = [];
    if (this.selectedMod && this.selectedMod !== '_core') {
      const core = await this.global.readJson(`games_files/${this.selectedGame}/_core/dev/dev_settings.json`) as DevSettingsObject | null;
      this.coreAssetFolders = core?.asset_folders ?? [`${this.selectedGame}/_core`];
    }
  }

  /** Folders the narrowed file search covers: the mod's own, _core's (when editing a mod) and the active plugins'. */
  public getSearchAssetFolders(): string[] {
    const folders = new Set([...(this.devSettings.value?.asset_folders ?? []), ...this.coreAssetFolders]);
    for (const plugin of this.pluginManager.plugins.value) {
      for (const f of plugin.asset_folders ?? []) folders.add(f);
    }
    return [...folders];
  }



  private loadState(): void {
    const savedState = localStorage.getItem(this.EDITOR_STATE_KEY);
    let loadedState: Partial<EditorState> = {};

    if (savedState) {
      try {
        loadedState = JSON.parse(savedState) || {};
        // Store the original main tab before it gets overwritten
        this.originalSavedMainTab = loadedState.selectedMainTab || null;
      } catch (e) {
        console.error("Error parsing editor state from localStorage, resetting to defaults.", e);
        loadedState = {}; // Reset on error
      }
    }

    // Initialize selectedSubTabs from saved state or as an empty object
    const selectedSubTabs = loadedState.selectedSubTabs || {};
    const defaultMainTab = 'start'; // A fresh editor opens on the Start page

    // Ensure default subtabs are set for all main tabs
    this.getAllTabs().forEach(tab => {
      if (tab.subtabs.length > 0) {
        const currentSubTab = selectedSubTabs[tab.id];
        // If no subtab is saved for this main tab, or the saved one is no longer valid, set the default
        if (!currentSubTab || !tab.subtabs.some(subtab => subtab.id === currentSubTab)) {
          selectedSubTabs[tab.id] = tab.subtabs[0].id;
        }
      }
    });

    // --- Update the *existing* reactive state object ---
    this.state.selectedGame = loadedState.selectedGame ?? null;
    this.state.selectedMod = loadedState.selectedMod ?? null;
    // Don't validate plugin tabs here as they haven't been loaded yet
    // Plugin tab validation will be handled later in restorePluginTabStates()
    const staticTabs = [...EDITOR_TABS];
    this.state.selectedMainTab = (loadedState.selectedMainTab && staticTabs.some(t => t.id === loadedState.selectedMainTab))
      ? loadedState.selectedMainTab
      : (loadedState.selectedMainTab ? loadedState.selectedMainTab : defaultMainTab);
    this.state.selectedDungeon = loadedState.selectedDungeon ?? null;
    this.state.selectedSubTabs = selectedSubTabs; // Assign the processed subtabs
    // --- End state update ---
  }

  // Restore plugin-specific tab states after plugins are loaded
  private restorePluginTabStates(): void {
    const savedState = localStorage.getItem(this.EDITOR_STATE_KEY);
    if (!savedState) return;

    try {
      const loadedState: Partial<EditorState> = JSON.parse(savedState) || {};
      const savedSubTabs = loadedState.selectedSubTabs || {};

      // Store current main tab before processing plugin tabs
      const currentMainTab = this.state.selectedMainTab;

      // Only process plugin tabs (tabs that weren't available during initial state load)
      this.pluginManager.pluginTabs.value.forEach(pluginTab => {
        const savedSubTab = savedSubTabs[pluginTab.id];
        if (savedSubTab && pluginTab.subtabs.some(subtab => subtab.id === savedSubTab)) {
          // Restore the saved subtab for this plugin
          this.state.selectedSubTabs[pluginTab.id] = savedSubTab;
        } else if (pluginTab.subtabs.length > 0) {
          // Set default if no valid saved state
          this.state.selectedSubTabs[pluginTab.id] = pluginTab.subtabs[0].id;
        }
      });

      // Only restore main tab if:
      // 1. The current main tab is not valid anymore (not in available tabs), OR
      // 2. The current main tab is valid AND it's a plugin tab that exists in the new plugin list
      const allAvailableTabs = this.getAllTabs();
      const isCurrentMainTabValid = allAvailableTabs.some(tab => tab.id === currentMainTab);
      const isCurrentMainTabPlugin = this.pluginManager.pluginTabs.value.some(tab => tab.id === currentMainTab);

      if (!isCurrentMainTabValid) {
        // Current main tab is no longer valid, try to restore from saved state
        if (this.originalSavedMainTab && allAvailableTabs.some(tab => tab.id === this.originalSavedMainTab)) {
          this.state.selectedMainTab = this.originalSavedMainTab;
        } else {
          // Fallback to 'general' tab instead of first tab
          this.state.selectedMainTab = 'general';
        }
      } else if (isCurrentMainTabValid && !isCurrentMainTabPlugin) {
        // Current main tab is valid and not a plugin tab, keep it
        // No change needed
      } else if (isCurrentMainTabValid && isCurrentMainTabPlugin) {
        // Current main tab is valid and is a plugin tab, keep it (it's already in the new plugin list)
        // No change needed
      }
    } catch (e) {
      console.error("Error restoring plugin tab states:", e);
    }
  }

  // Save the current state object to localStorage
  private saveState(): void {
    try {
      // Prune subtabs for disabled main tabs before saving (optional, but good practice)
      const stateToSave = { ...this.state };
      stateToSave.selectedSubTabs = { ...this.state.selectedSubTabs }; // Clone subtabs object
      localStorage.setItem(this.EDITOR_STATE_KEY, JSON.stringify(stateToSave));
    } catch (e) {
      console.error("Error saving editor state to localStorage", e);
    }
  }

  // --- Getters for state properties ---
  get selectedGame(): string | null {
    return this.state.selectedGame;
  }

  get selectedMod(): string | null {
    return this.state.selectedMod;
  }

  get selectedDungeon(): string | null {
    return this.state.selectedDungeon ?? null;
  }

  get mainTab(): string {
    return this.state.selectedMainTab;
  }

  get secondaryTab(): string | undefined {
    // Return the selected subtab for the *current* main tab
    return this.state.selectedSubTabs[this.state.selectedMainTab];
  }



  public games: ManifestObject[] = [];
  public filteredGames: Ref<string[]> = ref([]);

  public mods: ManifestObject[] = [];
  public filteredMods: Ref<string[]> = ref([]);

  /**
   * Bumped whenever a manifest is saved (and `games`/`mods` reloaded).
   * Vue computeds that read manifest data should touch this ref to track
   * manifest edits — `games` and `mods` are plain arrays, not reactive on
   * their own, so reactivity needs an explicit signal.
   */
  public manifestRevision: Ref<number> = ref(0);

  /**
   * Writes a single field on the currently active manifest file (the selected
   * game's `_core/manifest.json`, or `<selectedMod>/manifest.json` when a mod
   * is selected). Updates the in-memory copy and bumps `manifestRevision` so
   * Vue computeds re-evaluate. No-op when the value is unchanged.
   */
  public async setActiveManifestField<K extends keyof ManifestObject>(
    field: K,
    value: ManifestObject[K],
  ): Promise<void> {
    if (!this.selectedGame) return;
    const modId = this.selectedMod || '_core';
    const manifestPath = `games_files/${this.selectedGame}/${modId}/manifest.json`;
    let manifest: ManifestObject;
    try {
      manifest = await this.global.readJson(manifestPath) as ManifestObject;
    } catch (e) {
      console.error(`[Editor] Failed to read manifest at ${manifestPath}:`, e);
      return;
    }
    if (manifest[field] === value) return;
    manifest[field] = value;
    try {
      await this.global.writeJson(manifestPath, manifest);
    } catch (e) {
      console.error(`[Editor] Failed to write manifest at ${manifestPath}:`, e);
      return;
    }
    if (modId === '_core') {
      const idx = this.games.findIndex(g => g.id === this.selectedGame);
      if (idx >= 0) (this.games[idx] as any)[field] = value;
    } else {
      const idx = this.mods.findIndex(m => m.id === modId);
      if (idx >= 0) (this.mods[idx] as any)[field] = value;
    }
    this.manifestRevision.value++;
  }

  /**
   * Returns the merged manifest for the editor's current selection: `_core` of
   * the selected game, with the currently selected mod's manifest merged on
   * top (when one is selected and isn't `_core` itself). Mirrors how dev mode
   * runs a game in the engine with a single mod active. Use this in editor
   * previews when you need a manifest field a mod might override.
   */
  public getMergedManifest(): Partial<ManifestObject> | null {
    // Touch the revision ref so Vue computeds calling this method re-evaluate
    // when a manifest is edited via the form.
    void this.manifestRevision.value;
    const game = this.games.find(g => g.id === this.selectedGame);
    if (!game) return null;
    const modId = this.selectedMod;
    if (!modId || modId === '_core') return game;
    const mod = this.mods.find(m => m.id === modId);
    if (!mod) return game;
    return mergeObjectArraySequentially<ManifestObject>([game, mod]);
  }

  public dungeonsList: DungeonConfigObject[] = [];
  public filteredDungeons: Ref<string[]> = ref([]);

  async loadGames(): Promise<void> {
    const gameFolders = await this.global.listFolders('games_files');
    this.games = [];
    for (const gameFolder of gameFolders) {
      try {
        const gameManifest = await this.global.readJson(`games_files/${gameFolder}/_core/manifest.json`) as ManifestObject;
        this.games.push(gameManifest);
      } catch (error) {
        console.error(`Failed to load manifest for game: ${gameFolder}`, error);
      }
    }

    this.setFilteredGames("");

    if (this.selectedGame) {
      await this.loadMods();
    }

  }
  async loadMods(): Promise<void> {
    this.mods = [];
    if (!this.selectedGame) {
      console.error("No game selected when selecting mods");
      return;
    }

    try {
      const modFolders = await this.global.listFolders(`games_files/${this.selectedGame}`);
      console.log("Mod folders found:", modFolders);
      for (const modFolder of modFolders) {
        try {
          const manifestPath = `games_files/${this.selectedGame}/${modFolder}/manifest.json`;
          const modManifest = await this.global.readJson(manifestPath) as ManifestObject;
          const modManifestCopy = { ...modManifest };
          // Assign ID based on folder name, crucial for '_core'
          modManifestCopy.id = modFolder;
          this.mods.push(modManifestCopy);
        } catch (manifestError) {
          console.error(`Failed to load manifest for mod: ${modFolder} in game ${this.selectedGame}`, manifestError);
        }
      }
      this.mods.sort((a, b) => (a.load_order || 0) - (b.load_order || 0));
      // Clear file state when mods are reloaded
    } catch (listError) {
      console.error(`Failed to list mods for game: ${this.selectedGame}`, listError);
      this.mods = []; // Ensure mods list is empty on error
    }

    this.setFilteredMods("");

  }
  async loadDungeons(): Promise<void> {
    if (!this.selectedGame || !this.selectedMod) {
      return;
    }

    this.dungeonsList = [];
    try {
      const dungeonFolders = await this.global.listFolders(`games_files/${this.selectedGame}/${this.selectedMod}/dungeons`);
      for (const dungeonFolder of dungeonFolders) {
        const dungeonConfig = await this.global.readJson(`games_files/${this.selectedGame}/${this.selectedMod}/dungeons/${dungeonFolder}/config.json`) as DungeonConfigObject;
        this.dungeonsList.push(dungeonConfig);
      }
      //this.dungeonsList.sort((a, b) => (a.order || 0) - (b.order || 0));

      if (!this.dungeonsList) {
        this.dungeonsList = [];
      }
      this.setFilteredDungeons('');
      if (!this.dungeonsList.find(d => d.id === this.state.selectedDungeon)) {
        this.state.selectedDungeon = this.dungeonsList[0].id ?? null;
      }
      console.log('[Editor] Dungeons list loaded:' + this.dungeonsList);
    } catch (error) {
      console.warn(`[Editor] Failed to load dungeons list for ${this.selectedGame}/${this.selectedMod}:`, error);
      this.dungeonsList = []; // Set to empty array on error
      this.setFilteredDungeons('');
      this.state.selectedDungeon = null;
    }

    this.saveState();

    // otherwise load the dungeons
  }

  public addGame(game: ManifestObject): void {
    this.games.push(game);
    this.setGame(game.id);
    this.setFilteredGames("");
  }
  public addMod(mod: ManifestObject): void {
    this.mods.push(mod);
    this.mods.sort((a, b) => (a.load_order || 0) - (b.load_order || 0));
    this.setMod(mod.id);
    this.setFilteredMods("");
  }
  public async addDungeon(dungeon: DungeonConfigObject): Promise<void> {
    this.dungeonsList.push(dungeon);
    this.dungeonsList.sort((a, b) => (a.order || 0) - (b.order || 0));
    await this.setDungeon(dungeon.id);
    this.setFilteredDungeons("");
  }

  public setGame(game: string, onLoad: boolean = false): Promise<void> {
    return this.history.track(() => this.switchGame(game, onLoad));
  }

  private async switchGame(game: string, onLoad: boolean): Promise<void> {

    // `onLoad` is the initial editor boot — skip the prompt then.
    if (!onLoad && !(await this.isProceedUnsavedChanges())) return;

    this.state.selectedGame = game;
    this.saveState();
    this.clearFileCache();

    await this.loadMods();
    if (onLoad) {
      await this.setMod(this.state.selectedMod || this.mods[0]?.id || '', true);
    } else {
      await this.setMod(this.mods[0].id, true);
    }

    // Text edited outside the editor (an AI, VS Code, a Docs pipeline) leaves its parsed file stale.
    refreshStaleContent(game, this.mods.map(mod => mod.id)).then((updated) => {
      if (updated.length) this.global.addNotification(`Updated ${updated.length} ${updated.length === 1 ? 'dungeon' : 'dungeons'} changed outside the editor`);
    }).catch((error) => console.error('[Editor] Refreshing parsed content failed:', error));


  }
  public setMod(mod: string, skipUnsavedPrompt: boolean = false): Promise<void> {
    return this.history.track(() => this.switchMod(mod, skipUnsavedPrompt));
  }

  private async switchMod(mod: string, skipUnsavedPrompt: boolean): Promise<void> {
    if (!skipUnsavedPrompt && !(await this.isProceedUnsavedChanges())) return;

    this.state.selectedMod = mod;
    // this.saveState();

    await this.fetchDevSettings();
    await this.filterPresets.load();
    this.clearFileCache();


    // we need to load plugins and the state again after initializing the plugins

    //this.loadState();
    await this.pluginManager.initActivePlugins(this.state.selectedGame ?? '', this.state.selectedMod ?? '');

    // Plugins may add asset_folders, so the file cache built before they loaded is stale
    this.clearFileCache();

    // Restore plugin-specific tab states after plugins are initialized
    this.restorePluginTabStates();

    // Additional check: ensure we don't end up with an invalid main tab
    // But only if it's actually invalid (not just a plugin tab that no longer exists)
    const allTabs = this.getAllTabs();
    const currentTab = this.state.selectedMainTab;
    const isValidTab = allTabs.some(tab => tab.id === currentTab);

    // Only fallback if the current tab is truly invalid AND it's not handled by restorePluginTabStates
    if (!isValidTab) {
      this.state.selectedMainTab = 'general';
    }

    console.log('PLUGIN LIST:', this.pluginManager.pluginList.value);
    console.log('ACTIVE PLUGINS:', this.pluginManager.plugins.value);
    console.log('PLUGIN TABS:', this.pluginManager.pluginTabs.value);

    await this.loadDungeons();
    this.setFilteredDungeons('');
    await this.setDungeon(this.state.selectedDungeon ?? '', true);

    // If we restored a plugin main tab, ensure the UI reflects it properly
    if (this.pluginManager.pluginTabs.value.some(tab => tab.id === this.state.selectedMainTab)) {
      await this.loadActiveObject();
    }

    //this.saveState();

  }

  public setDungeon(dungeon: string, skipUnsavedPrompt: boolean = false): Promise<void> {
    return this.history.track(() => this.switchDungeon(dungeon, skipUnsavedPrompt));
  }

  private async switchDungeon(dungeon: string, skipUnsavedPrompt: boolean): Promise<void> {
    if (!skipUnsavedPrompt && !(await this.isProceedUnsavedChanges())) return;
    // If the selection hasn't actually changed, do nothing
    this.state.selectedDungeon = dungeon;
    this.saveState();
    await this.loadActiveObject();

    if (this.mainTab === 'dungeons' && !this.selectedDungeon) {
      this.global.addNotificationId('create_dungeon_first');
      this.state.selectedMainTab = 'new';
      this.state.selectedSubTabs[this.state.selectedMainTab] = 'new_dungeon';
      this.saveState();
      this.setMainTab('new');
      return;
    }

    if (this.showMap.value) {
      await this.loadMap();
    }

  }

  // Check for unsaved changes before switching
  public async isProceedUnsavedChanges(): Promise<boolean> {
    if (this.hasUnsavedChanges.value) {
      const proceed = await showConfirm({
        message: "You have unsaved changes. Are you sure you want to proceed? Any unsaved changes will be lost.",
        header: "Unsaved Changes"
      });
      if (!proceed) {
        return false; // Abort tab switch
      }
    }
    this.hasUnsavedChanges.value = false;
    return true;
  }

  /**
   * Switch the main tab. `subtab` jumps straight to that subtab instead of
   * restoring the one last used on this tab (the main tab's hover menu passes it).
   */
  public setMainTab(tab: string, subtab?: string): Promise<void> {
    return this.history.track(() => this.switchMainTab(tab, subtab));
  }

  private async switchMainTab(tab: string, subtab?: string): Promise<void> {

    if (!(await this.isProceedUnsavedChanges())) {
      return;
    }

    if (tab === 'dungeons' && !this.selectedDungeon) {
      this.global.addNotificationId('create_dungeon_first');
      this.state.selectedMainTab = 'new';
      this.state.selectedSubTabs[this.state.selectedMainTab] = 'new_dungeon';
      this.saveState();
      this.setMainTab('new');
      return;
    }

    console.log("Setting main tab: ", tab);
    this.state.selectedMainTab = tab;
    this.saveState();

    this.setSecondaryTab(subtab ?? this.state.selectedSubTabs[tab]);


  }

  public setSecondaryTab(tab: string): Promise<void> {
    return this.history.track(() => this.switchSecondaryTab(tab));
  }

  private async switchSecondaryTab(tab: string): Promise<void> {

    if (!(await this.isProceedUnsavedChanges())) {
      console.log("Unsaved changes, aborting");
      return;
    }

    console.log("Setting secondary tab: ", tab);
    this.state.selectedSubTabs[this.state.selectedMainTab] = tab;
    this.saveState();
    await this.loadActiveObject();

    if (this.showMap.value) {
      await this.loadMap();
    }
  }

  public setMapState(): void {
    this.map.currentStates.value = this.map.mapStates.find(state => state.tab === this.secondaryTab)?.states ?? [];
    this.map.currentStates.value = this.map.currentStates.value.map(state => this.secondaryTab + '.' + state);
    this.map.activeState.value = this.map.currentStates.value[0];
  }

  public setFilteredGames(term: string): void {
    //console.log("this.games:", this.games);
    if (!this.games || this.games.length === 0) { // Add check for undefined/null
      this.filteredGames.value = []; // Assign to .value
      return;
    }
    if (!term) {
      this.filteredGames.value = this.games.map(game => game.id); // Assign to .value
      //console.log("Filtered games:", this.filteredGames);
      return;
    }
    const searchTermLower = term.toLowerCase();

    this.filteredGames.value = this.games.filter(game => game && game.id.toLowerCase().includes(searchTermLower)).map(game => game.id); // Assign to .value

  }

  public setFilteredMods(term: string): void {
    if (!this.mods || this.mods.length === 0) { // Add check for undefined/null
      this.filteredMods.value = []; // Assign to .value
      return;
    }
    if (!term) {
      this.filteredMods.value = this.mods.map(mod => mod.id); // Assign to .value
      return;
    }
    const searchTermLower = term.toLowerCase();

    this.filteredMods.value = this.mods.filter(mod => mod && mod.id.toLowerCase().includes(searchTermLower)).map(mod => mod.id); // Assign to .value
  }

  public setFilteredDungeons(term: string): void {
    if (!this.dungeonsList || this.dungeonsList.length === 0) {
      this.filteredDungeons.value = []; // Assign to .value
      return;
    }
    if (!term) {
      this.filteredDungeons.value = this.dungeonsList.sort((a, b) => (a.order || 0) - (b.order || 0)).map(dungeon => dungeon.id); // Assign to .value
      console.log("Filtered dungeons:", this.filteredDungeons.value);
      return;
    }
    const searchTermLower = term.toLowerCase();

    this.filteredDungeons.value = this.dungeonsList.sort((a, b) => (a.order || 0) - (b.order || 0)).filter(dungeon => dungeon && dungeon.id.toLowerCase().includes(searchTermLower)).map(dungeon => dungeon.id); // Assign to .value
  }

  // Represents the currently active object being edited (e.g., a dungeon config, item template)
  public activeObject: Ref<any | null> = ref(null);

  coreObject: Ref<any | null> = ref(null);
  customPopups: Ref<string[] | null> = ref(null);
  // The current subtab's `view` and `hideFields` (see EditorTab), published with its schema.
  view: Ref<string | null> = ref(null);
  hideFields: Ref<string[]> = ref([]);

  pluginObjects: Ref<any | null> = ref(null);

  skinAttributes: Ref<any | null> = ref(null); // only for character_skin_layers

  isShowForm: string | boolean = false;

  schema: Ref<Schema | null> = ref(null);
  filePath: string = '';
  private isLoadingActiveObject = false;
  // Claim token for loadActiveObject: overlapping loads (fast dungeon/tab
  // switching) finish in arbitrary order, so only the call holding the latest
  // generation may publish its results or clear the loading flag.
  private loadGeneration = 0;
  private activeObjectDungeon: string | null = null;
  fileName: string = '';
  fileNameOriginal: string = '';
  isArray: Ref<boolean> = ref(false);
  disableId: Ref<boolean> = ref(false);
  title: Ref<string> = ref('');
  create: 'game' | 'mod' | 'dungeon' | null = null;
  requiresDungeon: boolean = false;
  showMap: Ref<boolean> = ref(false);
  dungeonConfig: Ref<DungeonConfigObject | null> = ref(null);
  ignoreDefaultValues: boolean = false;
  public async loadActiveObject(): Promise<void> {
    const gen = ++this.loadGeneration;
    // Stale means a newer loadActiveObject started while this one was parked
    // on an await. The stale call must stop publishing editor state — if it
    // lands last it pairs the OLD dungeon's data/filePath with the NEW
    // selection, which is what the id-vs-folder save block guards against.
    const isStale = () => gen !== this.loadGeneration;
    this.isLoadingActiveObject = true;
    // A tab opened after rooms or content were saved elsewhere lists them as they are now.
    this.dungeonRefs.clear();
    try {
    if (this.switchTimeout) {
      clearTimeout(this.switchTimeout);
    }
    // Stop any previous watcher before loading new data
    if (this.stopActiveObjectWatcher) {
      //console.log("[Editor] Stopping previous activeObject watcher.");
      this.stopActiveObjectWatcher();
      this.stopActiveObjectWatcher = null;
    }

    //console.log("[loadActiveObject()]Loading activeObject");
    //console.warn('ALL TABS:', this.getAllTabs());
    let settings = this.getAllTabs().find(tab => tab.id === this.mainTab)?.subtabs.find(subtab => subtab.id === this.secondaryTab)
    let fileName = settings?.file ?? '';
    this.fileNameOriginal = fileName;
    this.requiresDungeon = settings?.requiresDungeon ?? false;


    this.isShowForm = this.setShowForm();
    this.ignoreDefaultValues = settings?.ignoreDefaultValues ?? false;
    this.showMap.value = settings?.showMap ?? false;
    if (!this.selectedGame && !settings?.create) {
      this.view.value = null;
      this.hideFields.value = [];
      return;
    }

    // Special handling for plugins tab
    if (settings?.isPlugins && this.selectedGame && this.selectedMod) {
      this.view.value = null;
      this.hideFields.value = [];
      await this.loadPluginsTab(isStale);
      return;
    }

    // Snapshot the dungeon this load is FOR — `this.selectedDungeon` may point
    // at a different dungeon by the time the awaits below resolve.
    const dungeonAtLoad = this.selectedDungeon;
    if (settings?.requiresDungeon) {
      if (!dungeonAtLoad) {
        return;
      } else {
        fileName = fileName.replace('[dungeon]', 'dungeons/' + dungeonAtLoad);
      }
    }



    if (!fileName && !settings?.create) {
      console.warn(`No file associated with mainTab: ${this.mainTab}, secondaryTab: ${this.secondaryTab}`);
      this.schema.value = settings?.schema ?? null;
      this.view.value = settings?.view ?? null;
      this.hideFields.value = settings?.hideFields ?? [];
      this.title.value = settings?.name ?? Global.getInstance().getString(settings?.title ?? '');
      this.create = settings?.create ?? null;
      this.activeObject.value = null;
      return;
    }

    // Unmount the previous form in one wave before reloading skin attributes,
    // so build_images watchers never recompute stale items against new-mod data
    this.activeObject.value = null;
    await nextTick();
    if (isStale()) return;

    // load attributes
    const skinAttributes = settings?.loadSkinAttributes
      ? await this.loadFullData('character_attributes')
      : null;
    if (isStale()) return;
    this.skinAttributes.value = skinAttributes;

    //console.error("skinAttributes:", this.skinAttributes.value);



    let filePath = `games_files/${this.selectedGame}/${this.selectedMod}/${fileName}.json`;
    console.log("Reading file:", filePath);
    // try {

    let file = await this.global.readJson(filePath);
    if (isStale()) return;

    // load plugin objects
    this.pluginObjects.value = this.pluginManager.getPluginDataList(fileName);
    // console.warn("Active plugins:", this.pluginManager.plugins.value);
    // console.warn("Plugin objects:", this.pluginObjects.value);

    // load dungeon config
    await this.setDungeonConfig(isStale);
    if (isStale()) return;
    //console.warn("Dungeon config:", this.dungeonConfig.value);


    // load original game object
    let coreObject: any | null = null;
    if (this.selectedMod !== '_core' && this.selectedGame && fileName) { // Ensure selectedGame and fileName are valid
      try {
        const coreData = await this.global.readJson(`games_files/${this.selectedGame}/_core/${fileName}.json`);
        if (typeof coreData === 'object' && coreData !== null) {
          coreObject = coreData;
        } else {
          console.warn(`[Editor] Core object loaded from games_files/${this.selectedGame}/_core/${fileName}.json is not an object, received:`, coreData);
        }
      } catch (e) {
        console.warn(`[Editor] Failed to load core object from games_files/${this.selectedGame}/_core/${fileName}.json:`, e);
      }
    }
    if (isStale()) return;
    this.coreObject.value = coreObject;

    // Process schema for fromFile properties before assigning
    let currentSchema = settings?.schema ?? null;
    if (currentSchema && this.selectedGame && this.selectedMod) {
      const basePath = `games_files/${this.selectedGame}/${this.selectedMod}`;
      try {
        // Make a deep copy of the schema before processing if it's shared or might be mutated elsewhere unexpectedly
        // For EDITOR_TABS, schemas are typically static, but caution is good.
        const schemaToProcess = JSON.parse(JSON.stringify(currentSchema));
        currentSchema = await this.processSchemaFromFileProperties(schemaToProcess, basePath) as Schema;
      } catch (e) {
        console.error("[Editor] Error processing schema for fromFile properties:", e);
        // Decide if you want to fall back to original schema or nullify
        // currentSchema = settings?.schema ?? null; // Fallback to original if processing fails
      }
    }

    // process schema for isFromPlugins properties

    const basePath = `games_files/${this.selectedGame}/${this.selectedMod}`;
    currentSchema = await this.pluginManager.processSchema(currentSchema, basePath);
    if (isStale()) return;

    this.schema.value = currentSchema;
    // Set here, not with showMap above: activeObject is already null, so a view that stays
    // (the same subtab of another dungeon) never sees the previous tab's object.
    this.view.value = settings?.view ?? null;
    this.hideFields.value = settings?.hideFields ?? [];
    this.isArray.value = settings?.isArray ?? false;
    this.disableId.value = settings?.disableId ?? false;
    this.title.value = settings?.name ?? Global.getInstance().getString(settings?.title ?? '');
    this.create = settings?.create ?? null;
    this.fileName = fileName;
    this.filePath = filePath;


    if (!file) {
      if (this.isArray.value) {
        file = [];
      } else {
        file = {};
      }
    }

    // Load external-file fields (e.g. `dungeon_content` ← `content_raw.txt`)
    // BEFORE publishing `activeObject` so consumers (popups bound to it via
    // `props.item`) see a complete object on their first reaction. Otherwise
    // their non-deep watchers fire once with the field still undefined and
    // never re-fire when the async load finally lands.
    if (!this.isArray.value && file && typeof file === 'object' && !Array.isArray(file)) {
      await this.loadExternalFieldsInto(file);
      if (isStale()) return;
    }

    this.activeObject.value = file;
    this.savedEntries = this.pluginManager.getSaveHooks(settings?.file).length ? Editor.entriesByKey(file) : new Map();
    // Stamp the dungeon captured at load start, not the live selection — a
    // stale load stamping the CURRENT selection is exactly what let the
    // stale-save guard pass while activeObject held another dungeon's config.
    this.activeObjectDungeon = this.mainTab === 'dungeons' ? dungeonAtLoad : null;


    // set Default values
    if (!this.isArray.value) {
      // Defaults for single object
      if (this.schema.value && this.activeObject.value && typeof this.activeObject.value === 'object' && this.activeObject.value !== null) {
        this.applyDefaultValuesRecursive(this.activeObject.value, this.schema.value);
        // The form drops a hidden field's value as it renders. Dropped here first, the object a
        // popup copies on open is already the one the form will hold, so it opens unchanged.
        dropHiddenFields(this.activeObject.value, this.schema.value, this.coreObject.value);
      }
    } else {
      // For arrays, we use another watcher
      //  this.populateNewItemWithDefaults();
    }


    // set fromFile options and object



    console.log("devSettings:", this.devSettings);


    // Reset unsaved changes flag after loading new data
    //setTimeout(() => {
    this.hasUnsavedChanges.value = false;
    //  }, 1000);

    // set custom popups
    this.customPopups.value = [
      ...(settings?.customPopups ?? []),
      ...(this.secondaryTab ? this.pluginManager.getPopupsForTab(this.secondaryTab) : []),
    ];

    // Start watching for changes *after* the object is loaded
    console.log("[Editor] Starting new activeObject watcher.");

    this.switchTimeout = setTimeout(() => {
      this.stopActiveObjectWatcher = watch(this.activeObject, (newValue, oldValue) => {
        // This watcher only runs AFTER the initial load for this object is complete.
        // Any change detected here IS a user modification.
        //console.log("[Editor Watcher] User modification detected, setting hasUnsavedChanges to true");
        this.hasUnsavedChanges.value = true;
      }, { deep: true });
    }, 1000);

    //console.log("[loadActiveObject()]Loaded activeObject: ", file);
    //  } catch (error) {
    //      console.warn(`Failed to load: ${this.filePath}`, error);
    //       this.activeObject.value = null;
    //   }
    } finally {
      // Only the latest call may clear the flag — a stale call finishing
      // early would re-enable saving while the real load is still in flight.
      if (!isStale()) {
        this.isLoadingActiveObject = false;
      }
    }
  }

  private applyDefaultValuesRecursive(dataNode: any, currentSchema: Schema | Schemable): void {
    if (!dataNode || !currentSchema) {
      return;
    }

    if (this.ignoreDefaultValues) {
      console.log("ignoreDefaultValues:", this.ignoreDefaultValues);
      return;
    }

    // Only apply defaults for _core game, not for mods
    // Exception: always apply defaults when creating a new game
    const isCore = this.selectedMod === '_core' || this.mainTab === 'new';

    // Case 1: currentSchema is a Schema object (a collection of field definitions for dataNode which is an object)
    // Check that it's NOT a Schemable by verifying 'type' is not a string property
    // (Schemas can have a field named 'type', but Schemables have 'type' as a string value)
    const isNotSchemable = !((currentSchema as any).type && typeof (currentSchema as any).type === 'string');
    if (typeof dataNode === 'object' && dataNode !== null && !Array.isArray(dataNode) &&
      typeof currentSchema === 'object' && !Array.isArray(currentSchema) && isNotSchemable) {
      const objectSchema = currentSchema as Schema;
      // Unconditional fields first, so a `show` condition reads its field's own default. A field
      // the form hides gets no default: the form drops a hidden field's value, and an object
      // that gained it here would read as changed the moment the form renders.
      const keys = Object.keys(objectSchema).sort((a, b) => Number(!!objectSchema[a]?.show) - Number(!!objectSchema[b]?.show));
      for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(objectSchema, key)) {
          const fieldSchema = objectSchema[key] as Schemable;
          if (fieldSchema.show && !isFieldShown(fieldSchema.show, dataNode)) continue;
          let currentValue = dataNode[key];

          // Apply defaultValue if current value is undefined and an explicit defaultValue exists
          // Only apply defaults for core game, not for mods
          if (isCore && currentValue === undefined && fieldSchema.hasOwnProperty('defaultValue')) {
            // Deep clone default value if it's an object or array
            if (typeof fieldSchema.defaultValue === 'object' && fieldSchema.defaultValue !== null) {
              try {
                dataNode[key] = JSON.parse(JSON.stringify(fieldSchema.defaultValue));
              } catch (e) {
                console.error(`Error cloning default value for key ${key}:`, e);
                dataNode[key] = fieldSchema.defaultValue; // Fallback to shallow copy
              }
            } else {
              dataNode[key] = fieldSchema.defaultValue;
            }
            currentValue = dataNode[key]; // Update currentValue as it's now set by a default
          } else if (isCore && currentValue === undefined) {
            // No explicit defaultValue, and dataNode[key] is currently undefined.
            // Handle implicit creation for schema or schema[] (only for core game).
            if (fieldSchema.type === 'schema' && fieldSchema.objects) {
              const tempNestedObject = {};
              // Recursively apply defaults to this temporary object
              this.applyDefaultValuesRecursive(tempNestedObject, fieldSchema.objects);
              // Only assign it to dataNode[key] if the recursion actually added properties
              if (Object.keys(tempNestedObject).length > 0) {
                dataNode[key] = tempNestedObject;
                currentValue = dataNode[key]; // Update currentValue as it's now set
              }
              // If tempNestedObject remains empty, dataNode[key] stays undefined,
              // and currentValue also remains undefined for this key from this path.
            } else if (fieldSchema.type === 'schema[]' && fieldSchema.objects) {
              // For schema[], an empty array is generally fine as a default container.
              dataNode[key] = [];
              currentValue = dataNode[key]; // Update currentValue as it's now an empty array
            }
          }

          // Recurse for *existing* or *just-created* (and non-empty for 'schema' type) nested structures
          if (fieldSchema.type === 'schema' && fieldSchema.objects && typeof currentValue === 'object' && currentValue !== null && !Array.isArray(currentValue)) {
            this.applyDefaultValuesRecursive(currentValue, fieldSchema.objects);
          } else if (fieldSchema.type === 'schema[]' && fieldSchema.objects && Array.isArray(currentValue)) {
            const itemSchemaForArrayField = fieldSchema.objects as Schema;
            for (const item of currentValue) {
              if (typeof item === 'object' && item !== null) { // Ensure item is an object before recursing
                this.applyDefaultValuesRecursive(item, itemSchemaForArrayField);
              }
            }
          }
        }
      }
    }
    // Case 2: dataNode is an array, and currentSchema is a Schemable of type 'schema[]' defining the items.
    // This is primarily for when applyDefaultValuesRecursive is called on an array field that already exists 
    // or was populated by a defaultValue, and we need to process its items.
    else if (Array.isArray(dataNode) &&
      typeof currentSchema === 'object' && ('type' in currentSchema) &&
      (currentSchema as Schemable).type === 'schema[]' && (currentSchema as Schemable).objects) {
      const itemSchema = (currentSchema as Schemable).objects as Schema;
      for (const item of dataNode) {
        if (typeof item === 'object' && item !== null) {
          this.applyDefaultValuesRecursive(item, itemSchema);
        }
      }
    }
  }

  setShowForm(): string | boolean {
    if (!this.selectedGame) {
      return 'select_game_first';
    }

    if (this.requiresDungeon && !this.selectedDungeon) {
      return 'select_dungeon_first';
    }

    return true;
  }


  //mapContainer: Ref<HTMLDivElement> | null = null;
  public async loadMap(): Promise<void> {

    await this.map.init();
    console.warn('Map initialized:', this.map);
    this.setMapState();
    //if(this.mapRef) {
    // this.mapRef.detectChanges();
    // }
  }




  /**
* Validates an ID based on schema requirements (non-empty, format, uniqueness within array).
* @param id The ID value to validate.
* @param checkIndex The index of the item being validated (for uniqueness checks in arrays).
*                   If undefined or null, uniqueness is not checked against other items.
*                   Use -1 for "new item"
* @returns An object { isValid: boolean, message?: string }.
*/

  // --- Add Item Logic ---

  public newItem = ref<Record<string, any>>({});
  public addItem(): { success: boolean; uid?: string; message?: string } {
    if (this.isArray.value && Array.isArray(this.activeObject.value) && this.schema.value) {
      if (Object.keys(this.newItem.value).length === 0 && this.schema.value) {
        this.global.addNotificationId('invalid_id');
        return { success: false, message: 'invalid_id' };
      }

      const validationResult = this.validateItemId(this.newItem.value.id, false);
      if (!validationResult.isValid) {
        const message = validationResult.message ?? 'invalid_id';
        this.global.addNotificationId(message);
        return { success: false, message };
      }

      const uid = this.createUid();
      this.newItem.value.uid = uid;

      this.activeObject.value.push(this.newItem.value);
      this.populateNewItemWithDefaults();
      this.hasUnsavedChanges.value = true;
      return { success: true, uid };
    }
    return { success: false, message: 'not_array' };
  }

  public populateNewItemWithDefaults() {
    //console.warn("populateNewItemWithDefaults()");
    if (this.schema.value) {
      const newObjectWithDefaults = {}; // Create a temporary, non-reactive object
      // Populate this temporary object using the recursive function
      this.applyDefaultValuesRecursive(newObjectWithDefaults, this.schema.value);
      // Encounters carry a per-editor default scale, chosen next to the map zoom
      // and kept in localStorage. 1 stays implicit, like a hand-placed encounter.
      if (this.secondaryTab === 'encounters') {
        const scale = this.map?.defaultEncounterScale.value ?? 1;
        if (scale !== 1) (newObjectWithDefaults as Record<string, any>).scale = scale;
      }
      // Assign the fully populated object to the ref.
      // This triggers reactivity once, with the complete data.
      this.newItem.value = newObjectWithDefaults;
    } else {
      this.newItem.value = {}; // Fallback if no schema
      // console.warn("[Editor] Cannot populate newItem with defaults: Schema is not available.");
    }
  }

  public getMergedObject() {

  }

  /**
   * Save the active tab. Saves run one at a time: a plugin save hook awaits (an image read), its
   * changes flag the object dirty and re-enable the Save button mid-save, and a second click must
   * not write beside the first. Resolves true when the tab was written.
   */
  public async saveActiveObject(opts?: { silent?: boolean }): Promise<boolean> {
    while (this.saving) await this.saving;
    this.saving = this.saveActiveObjectNow(opts);
    try {
      return await this.saving;
    } finally {
      this.saving = null;
    }
  }

  /** An entry's key in savedEntries: its uid (its id without one); a single-object tab is ''. */
  private static entryKey(entry: any): string {
    return String(entry?.uid ?? entry?.id ?? '');
  }

  /** Each entry of a tab's data as JSON, by entryKey. */
  private static entriesByKey(obj: any): Map<string, string> {
    const out = new Map<string, string>();
    if (Array.isArray(obj)) {
      for (const entry of obj) if (entry && typeof entry === 'object') out.set(Editor.entryKey(entry), JSON.stringify(entry));
    } else if (obj && typeof obj === 'object') {
      out.set('', JSON.stringify(obj));
    }
    return out;
  }

  /**
   * Run the plugin save hooks of a tab's data file (plugin.json `editor_hooks`) on each entry of
   * `obj` that differs from what is on disk — new, or changed by this save — so a hook runs once
   * per changed entry whichever form or popup changed it. A failing hook is reported and the save
   * goes on with the entry as the hook left it.
   */
  private async runSaveHooks(file: string, obj: any, onDisk: Map<string, string>, ctx: { game: string; mod: string; schema: Schema | null; coreObject: any }) {
    const hooks = this.pluginManager.getSaveHooks(file);
    if (!hooks.length) return;
    const isArray = Array.isArray(obj);
    for (const entry of isArray ? obj : [obj]) {
      if (!entry || typeof entry !== 'object') continue;
      const key = isArray ? Editor.entryKey(entry) : '';
      if (onDisk.get(key) === JSON.stringify(entry)) continue;
      const coreEntry = Array.isArray(ctx.coreObject) ? ctx.coreObject.find((c: any) => c?.id === entry.id) ?? null
        : !isArray && ctx.coreObject && typeof ctx.coreObject === 'object' ? ctx.coreObject : null;
      for (const hook of hooks) {
        try {
          await hook.beforeSave(entry, {
            pluginId: hook.pluginId, tabId: file.split('/').pop() ?? '', file, game: ctx.game, mod: ctx.mod,
            schema: ctx.schema, coreEntry, isNew: !onDisk.has(key),
          });
        } catch (e) {
          console.error(`[Editor] Save hook ${hook.script} (plugin ${hook.pluginId}) failed on '${entry.id ?? key}':`, e);
          this.global.addNotification(`Save hook of plugin '${hook.pluginId}' failed on '${entry.id ?? key}': ${(e as Error)?.message ?? e}`);
        }
      }
    }
  }

  private async saveActiveObjectNow(opts?: { silent?: boolean }): Promise<boolean> {
    const silent = opts?.silent ?? false;
    // Check if this is the plugins tab
    const settings = this.getAllTabs().find(tab => tab.id === this.mainTab)?.subtabs.find(subtab => subtab.id === this.secondaryTab);
    if (settings?.isPlugins && this.selectedGame && this.selectedMod) {
      await this.savePluginsTab();
      return true;
    }

    if (!this.filePath) {
      console.error("[Editor] Cannot save: No file path defined.");
      return false;
    }
    if (!this.activeObject.value) {
      console.warn("[Editor] Nothing to save.");
      return false;
    }
    if (!this.hasUnsavedChanges.value) {
      console.warn("[Editor] No unsaved changes.");
      return false;
    }

    if (this.isLoadingActiveObject) {
      return false;
    }

    if (this.mainTab === 'dungeons' && this.activeObjectDungeon !== this.selectedDungeon) {
      if (!silent) {
        this.global.addNotificationId('dungeon_stale_save_blocked', {
          loaded: this.activeObjectDungeon ?? '',
          selected: this.selectedDungeon ?? '',
        });
      }
      return false;
    }

    if (this.isArray.value) {
      this.activeObject.value = this.activeObject.value.sort(compareFileEntries);
    }

    let selected_game = this.selectedGame ?? '';
    let selected_mod = this.selectedMod ?? '';
    let selected_dungeon = this.selectedDungeon ?? '';


    // Validate the active object id
    const validationResult = this.validateItemId(null, true);
    if (!validationResult.isValid) {
      this.global.addNotificationId(validationResult.message ?? 'invalid_id');
      return false;
    }
    this.clearEmptyValues();
    if (this.create) {
      const validationCreate = this.validateItemId(this.activeObject.value.id, false);
      if (!validationCreate.isValid) {
        await showAlert(validationCreate.message ?? 'invalid_id', 'Invalid ID');
        return false;
      }
    }

    this.hasUnsavedChanges.value = false;

    if (settings?.file === 'dev/dev_settings') {
      this.devSettings.value = this.activeObject.value as DevSettingsObject;
      this.clearFileCache();
    }

    if (this.create && this.global.isWebSite) {
      this.global.addNotification('Creating content is not available in the web demo. Download the app to edit games.');
      this.create = null;
      return false;
    }

    switch (this.create) {
      case 'game':
        await this.createGame();
        return true;
      case 'mod':
        await this.createMod();
        return true;
      case 'dungeon':
        await this.createDungeon();
        return true;
    }

    // Every subtab of the dungeon config file, not just 'config': the content tab saves it too.
    const isDungeonConfigSave = this.mainTab === 'dungeons' && settings?.file === '[dungeon]/config';
    if (isDungeonConfigSave && !this.create) {
      if (this.activeObject.value?.id !== this.selectedDungeon) {
        this.global.addNotificationId('dungeon_id_folder_mismatch', {
          id: this.activeObject.value?.id ?? '',
          folder: this.selectedDungeon ?? '',
        });
        return false;
      }
    }

    // Snapshot everything this save writes. The awaits below give a dungeon or
    // tab switch time to repoint filePath/activeObject/schema at the NEW
    // selection, and a live read mid-write would save this object into the
    // wrong dungeon's files.
    const saveFilePath = this.filePath;
    const saveObject = this.activeObject.value;
    const saveExternals = this.getExternalFileFields();
    const isManifestSave = this.mainTab === 'general' && this.secondaryTab === 'manifest';
    const saveFile = settings?.file ?? '';
    const saveOnDisk = this.savedEntries;
    const saveHookCtx = { game: selected_game, mod: selected_mod, schema: this.schema.value, coreObject: this.coreObject.value };

    try {

      // Subtab ids are only unique within their main tab — a plugin's tabs register as
      // mainTab=<plugin id>, secondaryTab=<tab id>, so a plugin tab named 'config',
      // 'encounters' or 'manifest' would otherwise trigger these dungeon/game saves and
      // write the plugin's form data over the real file.
      if (this.mainTab === 'dungeons' && this.secondaryTab === 'encounters') {

        let defaultIcons = await this.global.readJson(this.getModPath("dev/encounters_default")) as DevEncountersDefaultObject[];
        if (defaultIcons) {

          for (let encounter of saveObject) {
            if (encounter.image) {
              continue;
            }
            let name = encounter.id.split(".")[1];
            if (!name) {
              name = encounter.id;
            }
            let defaultIcon = defaultIcons.find(icon => icon.id === name);
            if (defaultIcon) {
              encounter.image = defaultIcon.image;
            }
          }
        }
      }

      if (this.global.isWebSite) {
        this.global.addNotification('Saving is not available in the web demo. Download the app to edit games.');
        return false;
      }

      // Plugin save hooks (plugin.json `editor_hooks`) on the entries this save changes: after the
      // validation and the sort, before the write, whichever form or popup made the change.
      const hooked = this.pluginManager.getSaveHooks(saveFile).length > 0;
      if (hooked) await this.runSaveHooks(saveFile, saveObject, saveOnDisk, saveHookCtx);
      const written = hooked ? Editor.entriesByKey(saveObject) : null;

      console.log(`[Editor] Saving tab: ${this.secondaryTab}`);
      console.log(`[Editor] Saving active object to: ${saveFilePath}`);
      await this.writeActiveObjectWithExternals(saveFilePath, saveObject, saveExternals);
      this.hasUnsavedChanges.value = false;
      if (written) {
        saveOnDisk.clear();
        written.forEach((json, key) => saveOnDisk.set(key, json));
      }
      // The Dev → Filter Presets tab edits the file the preset chips read from
      if (settings?.file === FILTER_PRESETS_FILE) await this.filterPresets.load();
      if (isDungeonConfigSave) {
        //console.log("saving config");
        await this.saveConfig(selected_game, selected_mod, selected_dungeon, saveObject);
      }

      if (isManifestSave) {
        await this.saveManifest(selected_game, selected_mod);
      }

      if (!silent) this.global.addNotificationId("save_success");
      return true;
    } catch (error) {
      console.error(`[Editor] Failed to save file: ${saveFilePath}`, error);
      this.global.addNotificationId("save_error");
      return false;
    }
  }

  private getExternalFileFields(): Array<{ key: string; fileName: string }> {
    const schema = this.schema.value;
    if (!schema || this.isArray.value) return [];
    const result: Array<{ key: string; fileName: string }> = [];
    for (const key in schema) {
      const fileName = (schema[key] as Schemable | undefined)?.externalFile;
      if (typeof fileName === 'string' && fileName.length > 0) {
        result.push({ key, fileName });
      }
    }
    return result;
  }

  private siblingPath(fileName: string, filePath: string = this.filePath): string {
    return filePath.replace(/[^/]+\.json$/, fileName);
  }

  // filePath/obj/externals are the caller's snapshot taken at save start —
  // reading them live here would follow a mid-save dungeon/tab switch and
  // write this object into the newly selected file.
  private async writeActiveObjectWithExternals(filePath: string, obj: any, externals: Array<{ key: string; fileName: string }>): Promise<void> {
    if (externals.length === 0 || !obj || typeof obj !== 'object' || Array.isArray(obj)) {
      await this.global.writeJson(filePath, obj);
      return;
    }
    const clone: Record<string, any> = JSON.parse(JSON.stringify(obj));
    for (const { key, fileName } of externals) {
      const value = typeof clone[key] === 'string' ? clone[key] : '';
      await this.global.writeText(this.siblingPath(fileName, filePath), value);
      delete clone[key];
    }
    await this.global.writeJson(filePath, clone);
  }

  private async loadExternalFieldsInto(target: Record<string, any>): Promise<void> {
    const externals = this.getExternalFileFields();
    for (const { key, fileName } of externals) {
      const text = await this.global.readText(this.siblingPath(fileName));
      if (text !== null) {
        target[key] = text;
      }
    }
  }

  private async saveManifest(selected_game: string, selected_mod: string): Promise<void> {
    // update the plugin tabs start
    //console.log(this.pluginManager.pluginTabs.value);
    await this.pluginManager.initActivePlugins(selected_game, selected_mod);
    //this.loadState();
    //console.log(this.pluginManager.pluginTabs.value);
    // update the plugin tabs end

    // Refresh in-memory manifest copies so consumers (spine previews, etc.)
    // see the saved values without an editor reload.
    await this.loadGames();
    this.manifestRevision.value++;
  }

  public async setDungeonConfig(isStale: () => boolean = () => false): Promise<void> {
    if (this.mainTab !== 'dungeons') {
      this.dungeonConfig.value = null;
      return;
    }
    let selectedMods = ["_core"]
    if (this.selectedMod !== '_core') {
      selectedMods.push(this.selectedMod!);
    }
    const config = await this.global.loadAndMergeSingleFile<DungeonConfigObject>(this.selectedGame!, `dungeons/${this.selectedDungeon}/config`, selectedMods);
    // A superseded loadActiveObject must not publish here either — this would
    // overwrite the winning load's dungeonConfig and could even yank the
    // subtab below based on the OLD dungeon's type.
    if (isStale()) return;
    this.dungeonConfig.value = config;

    // update the dungeon list for the changed config
    let index = this.dungeonsList.findIndex(dungeon => dungeon.id === this.dungeonConfig.value?.id);
    if (index !== -1) {
      this.dungeonsList[index] = this.dungeonConfig.value!;
    }
    this.setFilteredDungeons('');
    // if dungeon activeSabTab cannot be accessed then open the first subtab
    let mainTab = this.getAllTabs().find(tab => tab.id === this.mainTab);
    let activeSabTab = mainTab?.subtabs.find(subtab => subtab.id === this.secondaryTab);
    if (activeSabTab?.specificDungeonTypes && !activeSabTab.specificDungeonTypes.includes(this.dungeonConfig.value?.dungeon_type as DungeonType)) {
      this.setSecondaryTab(mainTab?.subtabs[0].id ?? '');
    }
  }

  // savedConfig is the snapshot captured at save start — the live
  // activeObject may already belong to another dungeon (or be null mid-load)
  // by the time the preceding writes' awaits resolve.
  private async saveConfig(selected_game: string, selected_mod: string, selected_dungeon: string, savedConfig: any): Promise<void> {

    await this.setDungeonConfig();
    //console.log("dungeonConfig:", this.dungeonConfig.value);


    await this.writeContentParsed(selected_game, selected_mod, selected_dungeon);
  }

  /**
   * Write a dungeon's content_parsed.json from its saved content_raw.txt and config.json, with
   * their hash (see contentFreshness.ts).
   */
  private async writeContentParsed(gameId: string, layer: string, dungeonId: string): Promise<void> {
    await writeContentParsed(gameId, layer, dungeonId, (image) => this.global.addNotification(`Image not found: ${image}`));
  }

  // Helper to check for "empty" values (null, '', {})
  // Note: Empty arrays [] are NOT considered empty, as they serve as valid default containers for schema[] fields
  private isEmpty(value: any): boolean {
    if (value === null || value === '' || value === '<p></p>') {
      return true;
    }
    // DON'T consider empty arrays as empty - they're valid containers for schema[]
    // This prevents the undefined → [] → undefined cycle that causes the hasUnsavedChanges bug
    // if (Array.isArray(value) && value.length === 0) {
    //   return true;
    // }
    // Check if it's an object (and not null, not an array) and has no own enumerable properties
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length === 0) {
      return true;
    }
    return false;
  }

  // Recursive function to clean the node in place
  private cleanNode(node: any): void {
    // If it's an object (and not null)
    if (typeof node === 'object' && node !== null) {
      if (Array.isArray(node)) {
        // Iterate backwards through the array for safe removal
        for (let i = node.length - 1; i >= 0; i--) {
          this.cleanNode(node[i]); // Clean the child node first
          // After cleaning the child, check if it has become empty
          if (this.isEmpty(node[i])) {
            node.splice(i, 1); // Remove the empty item from the array
          }
        }
      } else {
        // Iterate through the object keys
        for (const key in node) {
          // Ensure it's an own property before processing
          if (Object.prototype.hasOwnProperty.call(node, key)) {
            this.cleanNode(node[key]); // Clean the child node first
            // After cleaning the child, check if it has become empty
            if (this.isEmpty(node[key])) {
              delete node[key]; // Delete the key-value pair if the value is empty
            }
          }
        }
      }
    }
    // Primitives, null, etc., are left unchanged and don't need further action
  }

  private clearEmptyValues(): void {
    if (this.activeObject.value) {
      // Call the recursive cleaning function on the reactive object's value
      // The function modifies the object/array in place
      this.cleanNode(this.activeObject.value);
      // Vue's reactivity should pick up the mutations on the nested properties/array elements.
    } else {
      console.warn("[Editor] Cannot clear empty values: activeObject is null or undefined.");
    }
  }

  private async createGame(): Promise<void> {
    let data = this.activeObject.value;
    console.log("[Create] Create game active.");
    try {
      // Ensure game data has an ID
      if (!data || !data.id) {
        throw new Error("Game data is missing or does not contain an ID.");
      }
      const gameId = data.id;
      const gameMod = this.selectedMod ?? '_core';

      // Define paths
      const manifestPath = `games_files/${gameId}/_core/manifest.json`;
      const assetsPath = `games_assets/${gameId}/_core`;

      // Create directory structure first
      // Note: createDir might need to handle recursive creation or be called for intermediate dirs too


      await this.global.createDir(`games_files/${gameId}/_core`); // Ensure manifest folder exists
      await this.global.createDir(`games_files/${gameId}/_core/plugins`);
      await this.global.createDir(`games_files/${gameId}/_core/dungeons`);
      await this.global.createDir(`games_files/${gameId}/_core/dev`);
      await this.global.createDir(assetsPath);                     // Ensure assets folder exists

      // Write the manifest file
      console.log(`[WriteJson] ${manifestPath}`);
      await this.global.writeJson(manifestPath, data);

      // Create default dev_settings.json
      const devSettingsPath = `games_files/${gameId}/_core/dev/dev_settings.json`;
      const defaultDevSettings = {
        uid: `${gameId}_core_dev_settings`,
        asset_folders: [`${gameId}/_core`],
        narrow_file_search: true
      };
      console.log(`[WriteJson] ${devSettingsPath}`);
      await this.global.writeJson(devSettingsPath, defaultDevSettings);

      //await this.createDefault(gameId, '_core');
      console.log(`Game manifest created successfully at: ${manifestPath}`);

      // --- Update Editor State ---
      // const modManifest: any = { ...data, id: "_core" };
      this.addGame(data);

      // Notify user
      this.global.addNotificationId("game_created"); // Add a specific notification ID if desired

    } catch (error) {
      console.error("Error creating game:", error);
      this.global.addNotificationId("create_error"); // Use a general error notification
    }
  }

  /**
   * Create a game from a template in engine_files/examples (Quick Start). The copy owns its art:
   * every template_assets folder the template references is copied into the game's games_assets
   * and its paths are rewritten. Ends on the starting dungeon's Content tab, with Hide empty tabs and
   * the First steps banner on.
   */
  async createGameFromTemplate(opts: { templateId: string; gameId: string; gameName: string; author?: string; dungeonId: string; dungeonName: string }): Promise<boolean> {
    const { templateId, gameId, gameName, dungeonId, dungeonName } = opts;
    const author = opts.author?.trim();
    if (this.global.isWebSite) {
      this.global.addNotification('Creating content is not available in the web demo. Download the app to edit games.');
      return false;
    }

    try {
      if (await this.global.pathExists(`games_files/${gameId}`)) {
        this.global.addNotification(`Game "${gameId}" already exists.`);
        return false;
      }

      const result = await this.global.copyDir(`engine_files/examples/${templateId}`, `games_files/${gameId}`);
      if (!result.success) {
        this.global.addNotification(`Failed to copy template: ${result.error}`);
        return false;
      }
      // The template's catalog entry (order, you_get) is not part of the game.
      if (await this.global.pathExists(`games_files/${gameId}/template.json`)) {
        await this.global.deleteFile(`games_files/${gameId}/template.json`);
      }

      const manifestPath = `games_files/${gameId}/_core/manifest.json`;
      const manifest = await this.global.readJson(manifestPath) as ManifestObject;
      const start = manifest.starting_room ? parseDungeonRef(manifest.starting_room, 'room') : null;
      const oldDungeonId = start?.dungeon;
      manifest.id = gameId;
      manifest.name = gameName;
      if (author) manifest.author = author;
      else delete manifest.author;
      if (start?.room) manifest.starting_room = `${dungeonId}.${start.room}`;
      manifest.version = '0.1.0';
      // The template's catalog text and cover would become the new game's landing page.
      delete manifest.description;
      delete manifest.cover_assets;
      await this.global.writeJson(manifestPath, manifest);

      const dungeonBasePath = `games_files/${gameId}/_core/dungeons`;
      if (oldDungeonId && oldDungeonId !== dungeonId && await this.global.pathExists(`${dungeonBasePath}/${oldDungeonId}`)) {
        await this.global.copyDir(`${dungeonBasePath}/${oldDungeonId}`, `${dungeonBasePath}/${dungeonId}`);
        await this.global.deleteFile(`${dungeonBasePath}/${oldDungeonId}`, true);
        const configPath = `${dungeonBasePath}/${dungeonId}/config.json`;
        const config = await this.global.readJson(configPath);
        config.id = dungeonId;
        await this.global.writeJson(configPath, config);
        await this.renameDungeonRefs(`games_files/${gameId}/_core`, oldDungeonId, dungeonId);
      }

      await this.global.createDir(`games_assets/${gameId}/_core`);

      // Move scripts/ and css/ out of games_files into games_assets (matches production convention)
      for (const folder of ['scripts', 'css']) {
        const src = `games_files/${gameId}/_core/${folder}`;
        if (await this.global.pathExists(src)) {
          await this.global.copyDir(src, `games_assets/${gameId}/_core/${folder}`);
          await this.global.deleteFile(src, true);
        }
      }

      await this.copyTemplateAssets(templateId, gameId);

      // The typed dungeon name is its display name, the line under $dungeon_name.
      for (const dungeon of await this.global.listFolders(dungeonBasePath)) {
        const rawPath = `${dungeonBasePath}/${dungeon}/content_raw.txt`;
        let raw = await this.global.readText(rawPath);
        if (raw === null) continue;
        if (dungeon === dungeonId) raw = raw.replace(/^(\$dungeon_name[^\n]*\n)[^\n]*/m, (_, head) => head + dungeonName);
        await this.global.writeText(rawPath, raw);
        const config = await this.global.readJson(`${dungeonBasePath}/${dungeon}/config.json`);
        if (config) await this.writeContentParsed(gameId, '_core', dungeon);
      }

      const devSettingsPath = `games_files/${gameId}/_core/dev/dev_settings.json`;
      const devSettings = await this.global.readJson(devSettingsPath) ?? { uid: `${gameId}_core_dev_settings` };
      devSettings.asset_folders = [`${gameId}/_core`];
      devSettings.narrow_file_search = true;
      await this.global.writeJson(devSettingsPath, devSettings);

      this.games.push(manifest);
      this.setFilteredGames('');
      this.hasUnsavedChanges.value = false;
      await this.setGame(gameId, true);

      setHideEmpty(gameId, true);
      enableFirstSteps(gameId);
      await this.history.track(async () => {
        this.state.selectedSubTabs['dungeons'] = 'content';
        await this.setDungeon(dungeonId, true);
        await this.setMainTab('dungeons');
      });
      this.global.addNotificationId('game_created');
      return true;
    } catch (error) {
      console.error("Error creating game from template:", error);
      this.global.addNotificationId("create_error");
      return false;
    }
  }

  /**
   * Point a renamed dungeon's references in a game's data files at its new id: every value written
   * dungeon_id.room_id or dungeon_id.room_id.scene_id (a starting room, a character's location, a
   * talk scene), with or without an @slot. The parsed content is rebuilt from the text, so it is skipped.
   */
  private async renameDungeonRefs(root: string, oldId: string, newId: string): Promise<void> {
    const prefix = `${oldId}.`;
    const isRef = (value: string) => value.startsWith(prefix) && /^[\w-]+(\.[\w~&-]+){1,2}(@[\w-]+)?$/.test(value);
    const rename = (node: any): boolean => {
      let changed = false;
      if (Array.isArray(node) || (node && typeof node === 'object')) {
        for (const key of Object.keys(node)) {
          const value = node[key];
          if (typeof value === 'string' && isRef(value)) {
            node[key] = newId + value.slice(oldId.length);
            changed = true;
          } else if (value && typeof value === 'object' && rename(value)) {
            changed = true;
          }
        }
      }
      return changed;
    };
    const walk = async (dir: string) => {
      for (const name of await this.global.listFiles(dir)) {
        if (!name.endsWith('.json') || name === 'content_parsed.json') continue;
        const data = await this.global.readJson(`${dir}/${name}`).catch(() => null);
        if (data && rename(data)) await this.global.writeJson(`${dir}/${name}`, data);
      }
      for (const sub of await this.global.listFolders(dir)) await walk(`${dir}/${sub}`);
    };
    await walk(root);
  }

  /**
   * Copy into a new game the template_assets folders its files reference, and rewrite every
   * template-rooted path (template_assets and the template folder itself) to the game's own
   * games_assets folder.
   */
  private async copyTemplateAssets(templateId: string, gameId: string): Promise<void> {
    const sharedPrefix = 'assets/engine_files/template_assets/';
    const templatePrefix = `assets/engine_files/examples/${templateId}/`;
    const gamePrefix = `assets/games_assets/${gameId}/`;
    const root = `games_files/${gameId}`;

    const files: string[] = [];
    const walk = async (dir: string) => {
      for (const name of await this.global.listFiles(dir)) {
        if (/\.(json|txt)$/i.test(name)) files.push(`${dir}/${name}`);
      }
      for (const sub of await this.global.listFolders(dir)) await walk(`${dir}/${sub}`);
    };
    await walk(root);

    const folders = new Set<string>();
    // The folder of every referenced file: assets/engine_files/template_assets/<folder>/<file>
    const pathPattern = /assets\/engine_files\/template_assets\/([^"'\s\\]+)\/[^/"'\s\\]+/g;
    const texts = new Map<string, string>();
    for (const file of files) {
      const text = await this.global.readText(file);
      if (text === null) continue;
      texts.set(file, text);
      for (const m of text.matchAll(pathPattern)) folders.add(m[1]);
    }

    for (const folder of folders) {
      const res = await this.global.copyDir(`engine_files/template_assets/${folder}`, `games_assets/${gameId}/_core/${folder}`);
      if (!res.success) console.warn(`[Editor] Template asset folder ${folder} not copied: ${res.error}`);
    }

    for (const [file, text] of texts) {
      const rewritten = text.split(sharedPrefix).join(`${gamePrefix}_core/`).split(templatePrefix).join(gamePrefix);
      if (rewritten !== text) await this.global.writeText(file, rewritten);
    }
  }

  private async createMod(): Promise<void> {
    let data = this.activeObject.value;
    console.log("[Debug Dform] Create mod  active.");
    try {
      // Ensure the mod has an ID
      if (!data || !data.id) {
        throw new Error("Mod data is missing or does not contain an ID.");
      }
      const modId = data.id;
      const gameId = this.selectedGame;

      if (!gameId) {
        this.global.addNotificationId("create_mod_error");
        return;
      }

      const manifestPath = `games_files/${gameId}/${modId}/manifest.json`;
      const assetsPath = `games_assets/${gameId}/${modId}`;

      // Create directory first (optional, depends if writeJson creates dirs)
      await this.global.createDir(`games_files/${gameId}/${modId}`); // Ensure parent dir exists
      await this.global.createDir(`games_files/${gameId}/${modId}/plugins`);
      await this.global.createDir(`games_files/${gameId}/${modId}/dungeons`);
      await this.global.createDir(`games_files/${gameId}/${modId}/dev`);
      await this.global.writeJson(manifestPath, data);
      await this.global.createDir(assetsPath);

      // Create default dev_settings.json
      const devSettingsPath = `games_files/${gameId}/${modId}/dev/dev_settings.json`;
      const defaultDevSettings = {
        uid: `${gameId}_${modId}_dev_settings`,
        asset_folders: [`${gameId}/${modId}`],
        narrow_file_search: true
      };
      console.log(`[WriteJson] ${devSettingsPath}`);
      await this.global.writeJson(devSettingsPath, defaultDevSettings);

      //await this.createDefault(gameId, modId);
      this.global.addNotificationId("mod_created");
      this.addMod(data);
    } catch (error) {
      console.error("Error creating mod:", error);
      this.global.addNotificationId("create_error"); // Use a general error notification
    }
  }
  /*
    private async createDefault(gameId: string, modId: string): Promise<void> {
      // copy default encounters icons
      let encounters_default = await this.global.readJson(`engine_files/templates/encounters_default.json`);
      console.log(`[WriteJson] games_files/${gameId}/${modId}/dev/encounters_default.json`);
      await this.global.writeJson(`games_files/${gameId}/${modId}/dev/encounters_default.json`, encounters_default);
    }
  */
  public getModPath(fileName: string): string {
    return `games_files/${this.selectedGame}/${this.selectedMod}/${fileName}.json`;
  }
  public getDungeonPath(fileName: string): string {
    return `games_files/${this.selectedGame}/${this.selectedMod}/dungeons/${this.selectedDungeon}/${fileName}.json`;
  }


  private async createDungeon(): Promise<void> {

    if (!this.selectedGame || !this.selectedMod) {
      this.global.addNotificationId("create_dungeon_error");
      return;
    }

    let data = this.activeObject.value;
    console.log("[Debug Dform] Create dungeon  active.");

    try {
      // Ensure the dungeon has an ID
      if (!data || !data.id) {
        throw new Error("Mod data is missing or does not contain an ID.");
      }
      const dungeonId = data.id;
      const modId = this.selectedMod;
      const gameId = this.selectedGame;

      const configPath = `games_files/${gameId}/${modId}/dungeons/${dungeonId}/config.json`;

      if (await this.global.pathExists(configPath)) {
        this.global.addNotificationId('dungeon_already_exists', { id: dungeonId });
        return;
      }


      // Create directory first (optional, depends if writeJson creates dirs)
      let dungeonsFolderExists = await this.global.pathExists(`games_files/${gameId}/${modId}/dungeons`)
      if (!dungeonsFolderExists) {
        await this.global.createDir(`games_files/${gameId}/${modId}/dungeons`); // Ensure parent dir exists
      }

      await this.global.createDir(`games_files/${gameId}/${modId}/dungeons/${dungeonId}`); // Ensure parent dir exists
      //await this.global.writeJson(configPath, data);

      // create config.json file AND content_parsed.json file
      await this.global.writeJson(configPath, data);
      await this.saveConfig(gameId, modId, dungeonId, data);

      this.global.addNotificationId("dungeon_created");
      this.addDungeon(data);




    } catch (error) {
      console.error("Error creating mod:", error);
      this.global.addNotificationId("create_error"); // Use a general error notification
    }
  }


  public validateItemId(id: string | null | undefined, checkInsideArray: boolean = false): { isValid: boolean, message?: string } {
    // Check 0: Internal array duplicates (only if checkInsideArray is true)
    if (checkInsideArray) {
      if (this.activeObject.value && Array.isArray(this.activeObject.value)) {
        const ids = this.activeObject.value
          .map(item => item?.id) // Get all IDs
          .filter(itemId => itemId !== null && itemId !== undefined && itemId !== ''); // Filter out invalid IDs

        if (ids.length > 0) { // Only check if there are IDs to compare
          const uniqueIds = new Set(ids);
          if (ids.length !== uniqueIds.size) {
            // Find the first duplicate to report for a clearer message
            const counts: { [key: string]: number } = {};
            let firstDuplicate: string | null = null;
            for (const currentId of ids) {
              counts[currentId] = (counts[currentId] || 0) + 1;
              if (counts[currentId] > 1) {
                firstDuplicate = currentId;
                break;
              }
            }
            return { isValid: false, message: `Duplicate ID '${firstDuplicate}' found in the list.` };
          }
        }
      }
      // If checkInsideArray is true, we only perform the internal duplicate check.
      // If no duplicates were found (or the object is not an array), this specific check passes.
      return { isValid: true };
    }

    // --- The following checks run ONLY if checkInsideArray is false --- 

    // Check if schema requires an ID field (relevant when validating a specific 'id')
    if (!this.schema.value || !this.schema.value['id']) {
      return { isValid: true }; // No ID field in schema, so trivially valid
    }

    // 1. Check for Empty ID (for the passed 'id' parameter)
    if (id === null || id === undefined || id === '') {
      return { isValid: false, message: "ID cannot be empty." };
    }

    // 2. Check ID format (Regex) (for the passed 'id' parameter) for only creating game, mod and dungeon
    if (this.create) {
      const idString = String(id);
      const idRegex = /^[a-z0-9_-]*$/;
      if (!idRegex.test(idString)) {
        return {
          isValid: false,
          message: `ID '${idString}' is invalid. ID must contain only lowercase letters, numbers, hyphens (-), or underscores (_).\n e.g: my_id\n`
        };
      }
    }


    // 3. Check if the passed 'id' duplicates an existing ID in the list
    if (this.activeObject.value && Array.isArray(this.activeObject.value)) {
      // We should pass the index of the item being edited if available to exclude self-comparison
      // For now, assumes we are checking a new item or don't have the index.
      const index = this.activeObject.value.findIndex(item => item.id === id);
      if (index !== -1) {
        return { isValid: false, message: `ID '${id}' already exists in this list.` };
      }
    }

    return { isValid: true }; // Passed all checks for the specific ID
  }

  // --- File Search Methods ---

  /**
   * Initializes the file search observable pipeline.
   * Listens to the fileSearchSubject, fetches, filters, and caches file results.
   */
  private setupFileSearch(): void {
    this.filteredFileResults$ = this.fileSearchSubject.pipe(
      debounceTime(300),
      // Ensure searchTerm is always a string
      map(data => ({ ...data, searchTerm: data.searchTerm || '' })),
      // Filter short terms unless empty (to clear results)
      // filter(data => data.searchTerm.length >= 2 || data.searchTerm.length === 0),
      // Set loading state
      tap(() => this.isSearchingFiles.value = true),
      switchMap(async data => {
        // Clear results if search term is empty
        if (data.searchTerm.length === 0) return [];

        const searchTermLower = data.searchTerm.toLowerCase();
        const extensions = getFileExtensions(data.fileType);
        if (extensions.length === 0) {
          console.warn(`[Editor File Search] No extensions defined for fileType: ${data.fileType}`);
          return []; // No extensions means no files to find
        }

        try {
          // Use cache if available for the specific fileType
          if (!this.allFilesCache[data.fileType]) {
            //console.log(`[Editor File Search] Caching files for type: ${data.fileType}`);
            // Fetch all files (might need adjustment based on Global service capability)
            // Apply devSettings filters if narrow_file_search is enabled
            // getSearchAssetFolders returns a plain array, so it is safe to send over IPC
            const assetFolders = this.devSettings.value?.narrow_file_search
              ? this.getSearchAssetFolders()
              : undefined;
            const ignoreEngineAssets = this.devSettings.value?.ignore_engine_assets;

            const allFiles = await this.global.listFilesRecursively('', assetFolders, ignoreEngineAssets);
            this.allFilesCache[data.fileType] = allFiles
              .filter(filePath =>
                extensions.some(ext => filePath.toLowerCase().endsWith(`.${ext}`)) // Check extension properly
              )
              .map(filePath => `assets/${filePath}`); // Prepend 'assets/' prefix to all paths
          }

          const cachedFiles = this.allFilesCache[data.fileType] || [];
          // Filter cached files by search term
          return cachedFiles.filter(filePath =>
            filePath.toLowerCase().includes(searchTermLower)
          ).slice(0, 50); // Limit results
        } catch (error) {
          console.error('[Editor File Search] Error listing files recursively:', error);
          return []; // Return empty array on error
        }
      }),
      // Clear loading state
      tap(() => this.isSearchingFiles.value = false),
      catchError(error => {
        console.error('[Editor File Search] Error in file search pipe:', error);
        this.isSearchingFiles.value = false; // Ensure loading is false on error
        return of([]); // Return empty array on error
      }),
      startWith([]) // Initialize with empty array
    );
  }

  /**
   * Triggers a file search based on the provided term and type.
   * Pushes the criteria to the internal search subject.
   * @param searchTerm The string to search for in file paths.
   * @param fileType The category of file (e.g., 'image', 'video') used to determine extensions.
   */
  public searchFiles(searchTerm: string, fileType: string): void {
    // Normalize Windows backslashes to forward slashes
    const normalizedTerm = searchTerm.replace(/\\/g, '/');
    console.log(`[Editor] searchFiles called with term: '${normalizedTerm}', type: '${fileType}'`);
    this.fileSearchSubject.next({ searchTerm: normalizedTerm, fileType });
  }

  /**
   * Clears the file cache. Should be called when file structure might have changed.
   */
  public clearFileCache(): void {
    console.log("[Editor] Clearing file cache.");
    this.allFilesCache = {};
    this.dungeonRefs.clear();
  }

  /**
   * Updates a single file entry in the cache (e.g., when converting PNG to WebP).
   * More efficient than clearing the entire cache.
   */
  public updateFileCacheEntry(oldPath: string, newPath: string): void {
    console.log(`[Editor] Updating file cache entry: ${oldPath} -> ${newPath}`);
    // Iterate through all file type caches
    for (const fileType in this.allFilesCache) {
      const files = this.allFilesCache[fileType];
      const index = files.indexOf(oldPath);
      if (index !== -1) {
        // Replace old path with new path
        files[index] = newPath;
        console.log(`[Editor] Updated cache for file type '${fileType}'`);
      }
    }
  }

  // Method to recursively process schema for fromFile properties
  // Loads and merges data from _core (for mods) and plugins (for everyone)
  private async processSchemaFromFileProperties(currentSchema: Schema | Schemable, basePath: string): Promise<Schema | Schemable> {
    if (typeof currentSchema === 'object' && currentSchema !== null) {
      // Check if it's a Schemable by verifying 'type' is a string value (not an object)
      const isSchemable = 'type' in currentSchema && typeof (currentSchema as any).type === 'string';

      if (!Array.isArray(currentSchema) && !isSchemable) { // It's a Schema object
        const schemaObject = currentSchema as Schema;
        const processedSchema: Schema = {};
        for (const key in schemaObject) {
          if (Object.prototype.hasOwnProperty.call(schemaObject, key)) {
            processedSchema[key] = await this.processSchemaFromFileProperties(schemaObject[key], basePath) as Schemable;
          }
        }
        return processedSchema;
      } else if (isSchemable) { // It's a Schemable object
        const fieldSchema = { ...currentSchema } as Schemable; // Clone to avoid modifying original

        // Handle fromLogic for dynamic option generation
        if (fieldSchema.fromLogic) {
          console.log(`[Editor] Processing fromLogic '${fieldSchema.fromLogic}' with type '${fieldSchema.type}'`);
          try {
            const logicOptions = this.getFromLogicOptions(fieldSchema.fromLogic);
            if (fieldSchema.type === 'chooseOne' || fieldSchema.type === 'chooseMany') {
              fieldSchema.options = logicOptions;
            } else if (fieldSchema.type === 'schema' || fieldSchema.type === 'schema[]') {
              // Create objects from logic options with specified type or default to 'string'
              const newObjects: Schema = {};
              for (const id of logicOptions) {
                newObjects[id] = { type: fieldSchema.fromFileType || 'string' } as Schemable;
              }
              fieldSchema.objects = newObjects;
            }
          } catch (error) {
            console.warn(`[Editor] Could not get options for fromLogic: ${fieldSchema.fromLogic}`, error);
            if (fieldSchema.type === 'chooseOne' || fieldSchema.type === 'chooseMany') {
              fieldSchema.options = [];
            }
          }
        }

        if (fieldSchema.fromFile) {
          console.log(`[Editor] Processing fromFile '${fieldSchema.fromFile}' with type '${fieldSchema.type}'`);
          try {
            // Load and merge data from multiple sources
            let mergedData = await this.loadAndMergeFromFileData(fieldSchema.fromFile, basePath);

            // Apply fromFileTypeAnd and fromFileTypeOr filtering
            if (mergedData && Array.isArray(mergedData)) {
              mergedData = this.filterDataByTypeConditions(mergedData, fieldSchema);
            }

            if (mergedData && Array.isArray(mergedData)) {
              if (fieldSchema.type === 'chooseOne' || fieldSchema.type === 'chooseMany') {
                if (fieldSchema.fromFileType === 'values') {
                  fieldSchema.options = mergedData.flatMap((item: any) => item.values || []);
                } else {
                  fieldSchema.options = mergedData.map((item: any) => item.id).filter(id => id !== undefined);
                }
              } else if (fieldSchema.type === 'schema' || fieldSchema.type === 'schema[]') {
                const newObjects: Schema = {};
                for (let item of mergedData) {
                  if (item.id !== undefined) {
                    // Default to 'custom' which reads item.type from the data
                    const effectiveFieldSchema = fieldSchema.fromFileType
                      ? fieldSchema
                      : { ...fieldSchema, fromFileType: 'custom' as const };
                    let schemaRecord = this.getShemaRecord(effectiveFieldSchema, item);

                    // Copy ALL relevant Schemable properties from the loaded item
                    const propertiesToCopy = [
                      'options', 'values', 'fromFile', 'fromFileType', 'fromFileTypeAnd', 'fromFileTypeOr',
                      'description', 'order', 'fileType', 'objects'
                    ];

                    for (const prop of propertiesToCopy) {
                      if (item[prop] !== undefined) {
                        (schemaRecord as any)[prop] = item[prop];
                      }
                    }

                    // Explicitly set tooltip from description
                    // This way it won't be overwritten by recursive processing
                    if (item.description && !schemaRecord.tooltip) {
                      schemaRecord.tooltip = item.description;
                    }
                    if (item.tooltip) {
                      schemaRecord.tooltip = item.tooltip;  // Direct tooltip takes precedence
                    }

                    newObjects[item.id] = schemaRecord;
                  }
                };
                fieldSchema.objects = newObjects;

                // Recursively process the populated objects to handle their fromFile fields
                fieldSchema.objects = await this.processSchemaFromFileProperties(fieldSchema.objects, basePath) as Schema;
              }
            } else {
              console.warn(`[Editor] Merged data for fromFile '${fieldSchema.fromFile}' is not an array or is null.`);
              if (fieldSchema.type === 'chooseOne' || fieldSchema.type === 'chooseMany') {
                fieldSchema.options = [];
              }
            }
          } catch (error) {
            console.warn(`[Editor] Could not load and merge data for fromFile: ${fieldSchema.fromFile}`, error);
            if (fieldSchema.type === 'chooseOne' || fieldSchema.type === 'chooseMany') {
              fieldSchema.options = [];
            }
          }
        }

        // Recursively process for nested schemas (e.g., in fieldSchema.objects if type is 'schema' or 'schema[]')
        // Only process if objects weren't already populated via fromFile (prevent double-processing)
        if ((fieldSchema.type === 'schema' || fieldSchema.type === 'schema[]') && fieldSchema.objects && !fieldSchema.fromFile) {
          // Make sure objects is not the one we just created from fileData if it was meant to be the data itself.
          // This recursive call should process the *structure* of fieldSchema.objects if it itself contains fromFile.
          // The current logic for `fromFile` on `schema` or `schema[]` type redefines `fieldSchema.objects`
          // based on the *content* of the loaded file, not its schema.
          // If `fieldSchema.objects` itself could have `fromFile`, that would be a deeper level of recursion.
          // For now, assuming `fromFile` at one level populates based on file content.
          fieldSchema.objects = await this.processSchemaFromFileProperties(fieldSchema.objects, basePath) as Schema;
        }
        return fieldSchema;
      }
    }
    return currentSchema; // Return as is if not an object or null
  }

  /**
   * Gets a nested value from an object using dot notation (e.g., "someObject.is_currency")
   * @param obj The object to traverse
   * @param path The dot-separated path to the value
   * @returns The value at the path, or undefined if not found
   */
  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => {
      return current && typeof current === 'object' ? current[key] : undefined;
    }, obj);
  }

  /**
   * Filters data based on fromFileTypeAnd and fromFileTypeOr conditions
   * @param data The array of items to filter
   * @param fieldSchema The schema containing the filter conditions
   * @returns Filtered array of items
   */
  private filterDataByTypeConditions(data: any[], fieldSchema: Schemable): any[] {
    if (!data || data.length === 0) {
      return data;
    }

    // Parse fromFileTypeAnd if it's a string (from textarea input)
    let fromFileTypeAnd: Record<string, any> | undefined = fieldSchema.fromFileTypeAnd;
    if (typeof fromFileTypeAnd === 'string' && (fromFileTypeAnd as string).trim()) {
      try {
        const repaired = jsonrepair(fromFileTypeAnd as string);
        fromFileTypeAnd = JSON.parse(repaired);
      } catch (error) {
        console.warn('[Editor] Failed to parse fromFileTypeAnd:', error);
        fromFileTypeAnd = undefined;
      }
    }

    // Parse fromFileTypeOr if it's a string (from textarea input)
    let fromFileTypeOr: Record<string, any> | undefined = fieldSchema.fromFileTypeOr;
    if (typeof fromFileTypeOr === 'string' && (fromFileTypeOr as string).trim()) {
      try {
        const repaired = jsonrepair(fromFileTypeOr as string);
        fromFileTypeOr = JSON.parse(repaired);
      } catch (error) {
        console.warn('[Editor] Failed to parse fromFileTypeOr:', error);
        fromFileTypeOr = undefined;
      }
    }

    const hasAndCondition = fromFileTypeAnd && typeof fromFileTypeAnd === 'object';
    const hasOrCondition = fromFileTypeOr && typeof fromFileTypeOr === 'object';

    if (!hasAndCondition && !hasOrCondition) {
      return data;
    }

    return data.filter(item => {
      if (!item || typeof item !== 'object') {
        return false;
      }

      let passesAndCondition = true;
      let passesOrCondition = false;

      // Check fromFileTypeAnd - ALL specified key-value pairs must match
      if (hasAndCondition) {
        passesAndCondition = Object.entries(fromFileTypeAnd!).every(([key, expectedValue]) => {
          const actualValue = this.getNestedValue(item, key);
          // Support array-contains checks
          if (Array.isArray(actualValue)) {
            if (Array.isArray(expectedValue)) {
              // All expected values must be in actual array
              return expectedValue.every(v => actualValue.includes(v));
            }
            // Single expected value must be in actual array
            return actualValue.includes(expectedValue);
          }
          // Special sentinels for truthy/falsy checks
          if (expectedValue === '$truthy') return !!actualValue;
          if (expectedValue === '$falsy') return !actualValue;
          return actualValue === expectedValue;
        });
      }

      // Check fromFileTypeOr - AT LEAST ONE specified key-value pair must match
      if (hasOrCondition) {
        passesOrCondition = Object.entries(fromFileTypeOr!).some(([key, expectedValue]) => {
          const actualValue = this.getNestedValue(item, key);
          // Support array-contains checks
          if (Array.isArray(actualValue)) {
            if (Array.isArray(expectedValue)) {
              // At least one expected value must be in actual array
              return expectedValue.some(v => actualValue.includes(v));
            }
            // Single expected value must be in actual array
            return actualValue.includes(expectedValue);
          }
          // Support array values: check if actualValue is included in the array
          if (Array.isArray(expectedValue)) {
            return expectedValue.includes(actualValue);
          }
          // Special sentinels for truthy/falsy checks
          if (expectedValue === '$truthy') return !!actualValue;
          if (expectedValue === '$falsy') return !actualValue;
          return actualValue === expectedValue;
        });
      } else {
        // If there's no OR condition, it should pass by default (only AND matters)
        passesOrCondition = true;
      }

      // Both conditions must pass (if both are present, both must be satisfied)
      return passesAndCondition && passesOrCondition;
    });
  }

  public async loadFullData(fileName: string): Promise<any[]> {
    const basePath = `games_files/${this.selectedGame}/${this.selectedMod}`;
    return await this.loadAndMergeFromFileData(fileName, basePath);
  }

  /**
   * Process a raw schema the way loadActiveObject does for the active tab: deep-clone,
   * resolve fromFile options/objects, then apply plugin schema contributions. For editor
   * surfaces (popups, sifters) that work with entities of a DIFFERENT file than the
   * active tab — e.g. the ability picker sifting ability_templates from a character tab.
   */
  public async prepareSchema(rawSchema: Schema): Promise<Schema> {
    const basePath = `games_files/${this.selectedGame}/${this.selectedMod}`;
    let schema = JSON.parse(JSON.stringify(rawSchema)) as Schema;
    schema = await this.processSchemaFromFileProperties(schema, basePath) as Schema;
    schema = (await this.pluginManager.processSchema(schema, basePath)) ?? schema;
    return schema;
  }

  /**
   * Dungeon id list for `fromFile: "_dungeons"` fields: dungeon folder names from _core plus the
   * selected mod, deduped. Folder name is the dungeon id.
   */
  private async loadDungeonIdList(): Promise<any[]> {
    const seen = new Map<string, { id: string }>();
    const mods = this.selectedMod && this.selectedMod !== '_core' ? ['_core', this.selectedMod] : ['_core'];
    for (const mod of mods) {
      try {
        const folders = await this.global.listFolders(`games_files/${this.selectedGame}/${mod}/dungeons`);
        for (const folder of folders) seen.set(folder, { id: folder });
      } catch {
        // a mod without a dungeons folder is fine
      }
    }
    return [...seen.values()];
  }

  /**
   * Loads and merges data from multiple sources for fromFile properties in precedence order:
   * 1. Plugin data (lowest precedence)
   * 2. _core file (medium precedence, if mod is selected and not _core)
   * 3. Current mod file (highest precedence)
   */
  public async loadAndMergeFromFileData(fileName: string, basePath: string): Promise<any[]> {
    // '_'-prefixed names are special non-data-file sources, not JSON files. Handled here so every
    // fromFile path resolves them — engine-level schema fields, plugin-injected custom trait
    // definitions, and the pool-filter form all funnel through this method.
    if (fileName === '_dungeons') {
      return await this.loadDungeonIdList();
    }
    let mergedData: any[] = [];

    // 1. Start with plugin data (lowest precedence)
    const pluginData = this.pluginManager.getPluginDataList(fileName);
    if (pluginData && pluginData.length > 0) {
      mergedData = [...pluginData.flat()];
    }

    // 2. If a mod is selected (not _core), merge with _core file (medium precedence)
    if (this.selectedMod !== '_core' && this.selectedGame) {
      const coreFilePath = `games_files/${this.selectedGame}/_core/${fileName}.json`;
      try {
        const coreFileData = await this.global.readJson(coreFilePath) as any[];
        if (coreFileData && Array.isArray(coreFileData)) {
          // _core data overwrites plugin data
          mergedData = this.mergeArraysByProperty([...mergedData, ...coreFileData], 'id');
        }
      } catch (error) {
        console.log(`[Editor] Core file not found or invalid: ${coreFilePath}`);
      }
    }

    // 3. Finally, load current mod file (highest precedence)
    const currentFilePath = `${basePath}/${fileName}.json`;
    try {
      const currentFileData = await this.global.readJson(currentFilePath) as any[];
      if (currentFileData && Array.isArray(currentFileData)) {
        // Current mod data overwrites everything else
        mergedData = this.mergeArraysByProperty([...mergedData, ...currentFileData], 'id');
      }
    } catch (error) {
      console.log(`[Editor] Current mod file not found or invalid: ${currentFilePath}`);
    }

    // 4. Sort by 'order' field if it exists
    if (mergedData.length > 0 && mergedData.some(item => item && typeof item === 'object' && 'order' in item)) {
      mergedData.sort((a, b) => {
        const orderA = typeof a?.order === 'number' ? a.order : 0;
        const orderB = typeof b?.order === 'number' ? b.order : 0;
        return orderA - orderB;
      });
    }

    return mergedData;
  }

  /**
   * Merges arrays by a property (like 'id'), with later items taking precedence over earlier ones
   * Uses deep merge to combine properties from matching items rather than replacing entirely
   */
  private mergeArraysByProperty(arrays: any[], propertyKey: string): any[] {
    const seen = new Map();

    // Process items in order, with later items overriding earlier ones using deep merge
    for (const item of arrays) {
      if (item && typeof item === 'object' && item[propertyKey] !== undefined) {
        const key = item[propertyKey];
        if (seen.has(key)) {
          // Deep merge the existing item with the new item
          const existing = seen.get(key);
          const merged = this.deepMerge(existing, item);
          seen.set(key, merged);
        } else {
          // First time seeing this key, add a copy of the item
          seen.set(key, { ...item });
        }
      }
    }

    return Array.from(seen.values());
  }

  /**
   * Deep merge two objects, recursively merging nested objects
   * Later (source) values override earlier (target) values
   */
  private deepMerge(target: Record<string, any>, source: Record<string, any>): Record<string, any> {
    const result: Record<string, any> = { ...target };

    for (const key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        const sourceValue = source[key];
        const targetValue = result[key];

        if (
          sourceValue &&
          typeof sourceValue === 'object' &&
          !Array.isArray(sourceValue) &&
          targetValue &&
          typeof targetValue === 'object' &&
          !Array.isArray(targetValue)
        ) {
          // Both are objects (not arrays), recursively merge
          result[key] = this.deepMerge(targetValue, sourceValue);
        } else if (Array.isArray(targetValue) && Array.isArray(sourceValue)) {
          // Both are arrays, concatenate them
          result[key] = [...targetValue, ...sourceValue];
        } else {
          // Primitive value or null/undefined, source wins
          result[key] = sourceValue;
        }
      }
    }

    return result;
  }

  private getShemaRecord(fieldSchema: Schemable, item: any): Schemable {
    if (fieldSchema.fromFileType === 'custom') {
      let itemType = item.type;
      // 'number', 'string', 'textarea', 'htmlarea', 'boolean', 'color', 'date', 'image', 'array', 'dungeonRoom', 'dungeonScene'
      switch (itemType) {
        case 'number':
          return { type: 'number', };
        case 'string':
          return { type: 'string', };
        case 'textarea':
          return { type: 'textarea', };
        case 'htmlarea':
          return { type: 'htmlarea', };
        case 'boolean':
          return { type: 'boolean', };
        case 'color':
          return { type: 'color', };
        case 'date':
          return { type: 'date', };
        case 'image':
          return { type: 'file', fileType: 'image' };
        case 'video':
          return { type: 'file', fileType: 'video' };
        case 'chooseOne':
          return { type: 'chooseOne', options: item.values };
        case 'chooseMany':
          return { type: 'chooseMany', options: item.values };
        case 'schema':
          // Double-level fromFile: item itself defines a nested schema
          return {
            type: 'schema',
            fromFile: item.fromFile,
            fromFileType: item.fromFileType,
            fromFileTypeAnd: item.fromFileTypeAnd,
            fromFileTypeOr: item.fromFileTypeOr,
            objects: item.objects
          };
        case 'array':
          return { type: 'string[]', };
        case 'range':
          return { type: 'range' };
        case 'dungeonRoom':
          return { type: 'dungeonRoom' };
        case 'dungeonScene':
          return { type: 'dungeonScene' };
        default:
          console.warn(`[Editor] Unknown item.type '${itemType}' for custom fromFileType. Defaulting to 'string'.`);
          return { type: 'string' };
      }
    }

    if (fieldSchema.fromFileType === 'chooseOne' || fieldSchema.fromFileType === 'chooseMany') {
      return { type: fieldSchema.fromFileType, options: item.values };
    }

    return { type: fieldSchema.fromFileType as Schemable['type'] };

  }


  // --- End File Search Methods ---

  public uid = new ShortUniqueId({ length: 12 });
  public createUid(): string {
    return this.uid.rnd();
  }

  public getModList(modId: string): string[] {
    if (modId === '_core') {
      return [modId];
    }
    return ['_core', modId]
  }

  /**
   * Load plugins for the dev/plugins tab
   */
  private async loadPluginsTab(isStale: () => boolean = () => false): Promise<void> {
    console.log("[Editor] Loading plugins from plugins folder for dev/plugins tab");

    if (!this.selectedGame || !this.selectedMod) {
      console.warn("[Editor] Cannot load plugins: no game or mod selected");
      return;
    }

    this.pluginObjects.value = null;

    try {
      const plugins = await this.pluginManager.loadPluginsForDevTab(this.selectedGame, this.selectedMod);
      if (isStale()) return;

      // Set up the schema and file properties
      const settings = this.getAllTabs().find(tab => tab.id === this.mainTab)?.subtabs.find(subtab => subtab.id === this.secondaryTab);
      this.schema.value = settings?.schema ?? null;
      this.isArray.value = settings?.isArray ?? false;
      this.disableId.value = settings?.disableId ?? false;
      this.title.value = settings?.name ?? Global.getInstance().getString(settings?.title ?? '');
      this.create = settings?.create ?? null;
      this.fileName = '';
      this.filePath = ''; // No direct file path for plugins

      // Set the active object to the loaded plugins
      this.activeObject.value = plugins;

      // Reset unsaved changes flag
      this.hasUnsavedChanges.value = false;

      // Start watching for changes
      console.log("[Editor] Starting new activeObject watcher for plugins.");
      this.switchTimeout = setTimeout(() => {
        this.stopActiveObjectWatcher = watch(this.activeObject, (newValue, oldValue) => {
          this.hasUnsavedChanges.value = true;
        }, { deep: true });
      }, 1000);

      console.log("[Editor] Loaded plugins:", plugins);
    } catch (error) {
      console.error("[Editor] Failed to load plugins:", error);
      // A stale call's rejection must not clobber the winning load's object.
      if (isStale()) return;
      this.activeObject.value = [];
    }
  }

  /**
   * Save plugins from dev/plugins tab to plugin.json files
   */
  private async savePluginsTab(): Promise<void> {
    console.log("[Editor] Saving plugins to plugin.json files");

    if (!this.selectedGame || !this.selectedMod) {
      console.warn("[Editor] Cannot save plugins: no game or mod selected");
      return;
    }

    if (!this.activeObject.value || !Array.isArray(this.activeObject.value)) {
      console.warn("[Editor] Nothing to save or invalid data");
      return;
    }

    if (this.global.isWebSite) {
      this.global.addNotification('Saving is not available in the web demo. Download the app to edit games.');
      return;
    }

    try {
      await this.pluginManager.savePluginsFromDevTab(
        this.selectedGame,
        this.selectedMod,
        this.activeObject.value
      );

      this.hasUnsavedChanges.value = false;
      this.global.addNotificationId("save_success");

      // Reload active plugins to reflect changes
      await this.pluginManager.initActivePlugins(this.selectedGame, this.selectedMod);

      console.log("[Editor] Plugins saved successfully");
    } catch (error) {
      console.error("[Editor] Failed to save plugins:", error);
      this.global.addNotificationId("save_error");
    }
  }

  // --- WebP Conversion Methods ---
  private loadWebPSettings(): void {
    this.webpAutoConvert.value = localStorage.getItem('webp-auto-convert') === 'true';
    // Default to true if not set
    const backupSetting = localStorage.getItem('webp-backup-original');
    this.webpBackupOriginal.value = backupSetting === null ? true : backupSetting === 'true';
    this.webpQuality.value = parseInt(localStorage.getItem('webp-quality') || '95');
    this.webpLossless.value = localStorage.getItem('webp-lossless') === 'true';
  }

  private watchWebPSettings(): void {
    watch(this.webpAutoConvert, (val) => {
      localStorage.setItem('webp-auto-convert', val.toString());
    });
    watch(this.webpBackupOriginal, (val) => {
      localStorage.setItem('webp-backup-original', val.toString());
    });
    watch(this.webpQuality, (val) => {
      localStorage.setItem('webp-quality', val.toString());
    });
    watch(this.webpLossless, (val) => {
      localStorage.setItem('webp-lossless', val.toString());
    });
  }

  async convertPngToWebP(pngPath: string): Promise<{
    webpPath: string;
    originalSize: number;
    newSize: number;
  }> {
    return this.global.convertToWebP({
      pngPath,
      quality: this.webpQuality.value,
      lossless: this.webpLossless.value
    });
  }

  async backupFile(path: string): Promise<{ success: boolean; backupPath: string }> {
    return this.global.backupOriginalFile(path);
  }
  // --- End WebP Conversion Methods ---

  // --- fromLogic Options Methods ---
  /**
   * Get options for a fromLogic field based on the logic type
   * @param logicType - The type of logic to apply (e.g., 'available_sources')
   * @returns Array of option values
   */
  public getFromLogicOptions(logicType: string): string[] {
    switch (logicType) {
      case 'available_sources':
        return this.getAvailableSources();
      default:
        console.warn(`[Editor] Unknown fromLogic type: ${logicType}`);
        return [];
    }
  }

  /**
   * Get all available data sources (files with isArray: true) from editor tabs
   * Used for pool definitions to select which entity type to draw from
   */
  private getAvailableSources(): string[] {
    const sources: string[] = [];
    const allTabs = this.getAllTabs();

    for (const tab of allTabs) {
      for (const subtab of tab.subtabs) {
        // Only include array-type files that have a schema
        if (subtab.isArray && subtab.file && subtab.schema) {
          // Exclude pool-related files to prevent circular references
          // Exclude dev/ files (internal development tools)
          // Exclude [dungeon] files (dungeon-specific, not global templates)
          if (
            !subtab.file.includes('pool_') &&
            !subtab.file.startsWith('dev/') &&
            !subtab.file.includes('[dungeon]')
          ) {
            sources.push(subtab.file);
          }
        }
      }
    }

    return sources;
  }
  // --- End fromLogic Options Methods ---

  // --- Custom Component Registry Methods ---
  /**
   * Register a custom component for use in editor popups
   * @param config - The component configuration
   */
  registerCustomComponent(config: EditorCustomComponent): void {
    this.editorCustomComponents.set(config.id, config);
  }

  /**
   * Get a custom component by its ID
   * @param id - The component ID
   * @returns The component configuration or undefined if not found
   */
  getCustomComponent(id: string): EditorCustomComponent | undefined {
    return this.editorCustomComponents.get(id);
  }
  // --- End Custom Component Registry Methods ---

}