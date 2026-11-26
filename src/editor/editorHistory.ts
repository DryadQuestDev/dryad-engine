import { computed, ref, shallowRef } from 'vue';
import type { Editor } from './editor';
import { seedTabFilter } from './editorJump';

/** One place in the editor's Back / Forward history. */
export type HistoryEntry = {
  game: string | null;
  mod: string | null;
  main: string;
  sub: string;
  /** The dungeon, on the tabs that edit one dungeon's files; null elsewhere. */
  dungeon: string | null;
  /** The tab's ID filter as it was left (form tabs only). */
  idFilter?: string;
  /** Where the open view was as it was left: the content editor's scroll. */
  view?: unknown;
};

/** A view that keeps its own position in the entries it shows (the dungeon content editor). */
export type HistoryView = {
  owns(entry: HistoryEntry): boolean;
  capture(): unknown;
};

type TrackOptions = {
  /** Make an entry even when the place is the same (a jump inside the open dungeon). */
  push?: boolean;
  /** Back / Forward: the entry being returned to. */
  target?: number;
};

const LIMIT = 100;

function samePlace(a: HistoryEntry, b: HistoryEntry): boolean {
  return a.game === b.game && a.mod === b.mod && a.main === b.main && a.sub === b.sub && a.dungeon === b.dungeon;
}

/**
 * Browser-style Back / Forward over the editor's tabs, subtabs and dungeons, and the jumps the
 * content editor makes inside a dungeon. Every tab, subtab and dungeon switch goes through
 * `track`, so whichever control made it, the place it lands on becomes an entry. Switching game
 * or mod starts a new history.
 */
export class EditorHistory {
  private readonly entries = shallowRef<HistoryEntry[]>([]);
  private readonly index = ref(-1);
  private depth = 0;
  /** The outermost call's options: a nested switch it starts without awaiting can finish last. */
  private opts: TrackOptions = {};
  private view: HistoryView | null = null;

  /** An entry Back / Forward just landed on, for its view to restore once it shows. */
  readonly pendingView = shallowRef<HistoryEntry | null>(null);

  readonly canBack = computed(() => this.index.value > 0);
  readonly canForward = computed(() => this.index.value < this.entries.value.length - 1);

  constructor(private readonly editor: Editor) {}

  /** The entry `delta` steps from the current one, or null. */
  peek(delta: number): HistoryEntry | null {
    return this.entries.value[this.index.value + delta] ?? null;
  }

  /** The open view registers while it is mounted, so leaving an entry keeps its position. */
  setView(view: HistoryView) {
    this.view = view;
  }

  clearView(view: HistoryView) {
    if (this.view === view) this.view = null;
  }

  /**
   * Run a navigation. The place it ends on becomes a new entry when it differs from the current
   * one, or always with `push` (a jump inside the same dungeon). Nested calls make one entry.
   */
  async track<T>(run: () => Promise<T>, opts: TrackOptions = {}): Promise<T> {
    if (this.depth === 0) {
      this.leave();
      this.opts = opts;
    }
    this.depth++;
    try {
      return await run();
    } finally {
      this.depth--;
      if (this.depth === 0) this.settle(this.opts);
    }
  }

  back(): Promise<void> {
    return this.go(-1);
  }

  forward(): Promise<void> {
    return this.go(1);
  }

  private async go(delta: number): Promise<void> {
    const target = this.index.value + delta;
    const entry = this.entries.value[target];
    if (!entry || this.depth) return;
    await this.track(() => this.apply(entry), { target });
  }

  private async apply(entry: HistoryEntry): Promise<void> {
    const editor = this.editor;
    if (entry.idFilter !== undefined) seedTabFilter(entry.main, entry.sub, entry.idFilter, true);
    if (entry.dungeon && entry.dungeon !== editor.selectedDungeon) {
      if (!(await editor.isProceedUnsavedChanges())) return;
      // One load for both: the dungeon switch loads whatever tab is selected.
      editor.state.selectedMainTab = entry.main;
      editor.state.selectedSubTabs[entry.main] = entry.sub;
      await editor.setDungeon(entry.dungeon, true);
    } else if (entry.main !== editor.mainTab || entry.sub !== editor.secondaryTab) {
      await editor.setMainTab(entry.main, entry.sub);
    }
    // The form restores the filter it stored when its tab opens; an already open tab does not.
    if (entry.idFilter !== undefined && samePlace(entry, this.here())) editor.idFilter.value = entry.idFilter;
  }

  /** The place the editor shows now. */
  private here(): HistoryEntry {
    const editor = this.editor;
    const main = editor.mainTab;
    const sub = editor.secondaryTab ?? '';
    const tab = editor.getAllTabs().find(t => t.id === main)?.subtabs.find(s => s.id === sub);
    return {
      game: editor.selectedGame,
      mod: editor.selectedMod,
      main,
      sub,
      dungeon: tab?.requiresDungeon ? editor.selectedDungeon : null,
    };
  }

  /** Keep where the current entry was left: its view's position, a form's ID filter. */
  private leave() {
    const current = this.entries.value[this.index.value];
    if (!current || !samePlace(current, this.here())) return;
    if (this.view?.owns(current)) current.view = this.view.capture();
    if (!this.editor.view.value) current.idFilter = this.editor.idFilter.value;
  }

  private settle(opts: TrackOptions) {
    const here = this.here();
    if (!here.game) return;
    const entries = this.entries.value;
    const current = entries[this.index.value];
    if (!current || current.game !== here.game || current.mod !== here.mod) {
      this.entries.value = [here];
      this.index.value = 0;
      return;
    }
    if (opts.target !== undefined && entries[opts.target] && samePlace(entries[opts.target], here)) {
      this.index.value = opts.target;
      this.pendingView.value = entries[opts.target].view !== undefined ? entries[opts.target] : null;
      return;
    }
    if (!opts.push && samePlace(current, here)) return;
    const next = [...entries.slice(0, this.index.value + 1), here].slice(-LIMIT);
    this.entries.value = next;
    this.index.value = next.length - 1;
  }
}
