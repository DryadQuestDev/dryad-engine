import { shallowRef } from 'vue';
import { useStorage } from '@vueuse/core';
import { Editor } from './editor';
import { EDITOR_TABS } from './editorTabs';

// Same storage object Dform reads on tab entry — vueuse syncs same-key instances
// within the document, so a value written here is visible to Dform's tabKey
// watcher when the navigation below triggers it.
const dformTabState = useStorage(
  'dform-tab-state',
  {} as Record<string, { currentPage?: number; activeBookmark?: string; idFilter?: string }>
);

/**
 * The entry an id jump lands on, for the form of tab `tabKey` (`main-sub`) to scroll to once its
 * list has loaded. Matched by exact id: the ID filter only narrows the list, and `wren` also
 * shows `wren_mother`. The form clears it when it has landed.
 */
export const pendingEntityJump = shallowRef<{ tabKey: string; id: string } | null>(null);

/**
 * Navigate the editor to an entity's tab with the shared ID filter pre-seeded to
 * its id, and scroll the form to the entry with exactly that id.
 *
 * Callers must ensure no custom popup is open when this runs (a wrapper popup's
 * Save targets the LIVE activeObject and would hit the wrong file after the
 * switch) — CustomPopupWrapper's save-and-jump flow commits and closes first.
 */
export async function jumpToEntity(mainTab: string, subTab: string, entityId: string): Promise<void> {
  const editor = Editor.getInstance();

  // One history entry for the whole jump, so Back returns to where it started.
  await editor.history.track(async () => {
    seedTabFilter(mainTab, subTab, entityId);
    const jump = { tabKey: `${mainTab}-${subTab}`, id: entityId };
    pendingEntityJump.value = jump;
    // A tab without that entry (or without a list) never lands it: let it go.
    window.setTimeout(() => { if (pendingEntityJump.value === jump) pendingEntityJump.value = null; }, 5000);

    // Set the subtab BEFORE setMainTab — it chains into the tab's remembered
    // subtab, and setting it afterwards would race two loadActiveObject calls.
    editor.state.selectedSubTabs[mainTab] = subTab;
    await editor.setMainTab(mainTab);

    // Belt-and-braces: when the target tab is already the current one, the tabKey
    // watcher that restores idFilter from storage never fires — apply directly.
    editor.idFilter.value = entityId;
  });
}

/**
 * Store the ID filter a form tab opens with, so it shows that filter when it is next entered.
 * A jump starts the tab at the top; Back / Forward keeps the spot it was left on.
 */
export function seedTabFilter(mainTab: string, subTab: string, idFilter: string, keepBookmark = false): void {
  const tabKey = `${mainTab}-${subTab}`;
  const prev = dformTabState.value[tabKey];
  dformTabState.value[tabKey] = { ...prev, idFilter, activeBookmark: keepBookmark ? prev?.activeBookmark : '' };
}

/** Main tab that holds a subtab (`item_templates` -> `items`), or null. */
export function mainTabOf(subTab: string): string | null {
  for (const tab of EDITOR_TABS) {
    if (tab.subtabs.some(sub => sub.id === subTab)) return tab.id;
  }
  return null;
}

/** Data file of a subtab (`inventories` -> `item_inventories`), or null. */
export function fileOfSubtab(subTab: string): string | null {
  for (const tab of EDITOR_TABS) {
    const sub = tab.subtabs.find(entry => entry.id === subTab);
    if (sub) return sub.file ?? null;
  }
  return null;
}

