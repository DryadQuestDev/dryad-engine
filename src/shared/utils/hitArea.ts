// The part of a character's body that takes clicks, in % of the body's square in its slot
// (a square as tall as the slot, centred on it). Authored per view in the Art Manager.
// It is always centred on the square's middle line, where the art offset puts the body: it has a
// width, and a top and height to slide it up or down.

export type HitArea = { y: number; width: number; height: number };

/** The area every character has until one is authored: the middle of the square, full height. */
export const DEFAULT_HIT_AREA: Readonly<HitArea> = { y: 0, width: 60, height: 100 };

/** The area's left edge: it is centred on the middle line. */
export const hitAreaLeft = (area: HitArea): number => (100 - area.width) / 2;

// Parsed once per authored list. Keyed by the list itself, so an edited template is read afresh.
const parsedLists = new WeakMap<object, Map<string, HitArea>>();

/** A `hit_areas` list as view → box ('' is the default view). Entries that are not a whole box are left out. */
export function hitAreasByView(list: unknown): Map<string, HitArea> | null {
  if (!Array.isArray(list) || !list.length) return null;
  let byView = parsedLists.get(list);
  if (!byView) {
    byView = new Map();
    for (const entry of list) {
      const area = readHitArea(entry);
      if (!area) continue;
      const view = entry.view || '';
      byView.set(view === '_default' ? '' : view, area);
    }
    parsedLists.set(list, byView);
  }
  return byView;
}

/** Reads one `hit_areas` entry. Null when it does not describe a box. */
export function readHitArea(entry: any): HitArea | null {
  const { y, width, height } = entry ?? {};
  if (![y, width, height].every((value) => typeof value === 'number' && Number.isFinite(value))) return null;
  if (width <= 0 || height <= 0) return null;
  return { y, width, height };
}
