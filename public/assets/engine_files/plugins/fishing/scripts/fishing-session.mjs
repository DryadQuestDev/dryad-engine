// The open fishing session, shared by main.mjs and the screen. Transient: saves are off while the
// screen is open, so nothing here needs to survive a load.
const { shallowRef } = window.engine.vue;

/** @type {{ value: FishingSession | null, hooks?: FishingHooks, screen?: { leave(): void, take(id: string, landed?: () => void): boolean } | null }} */
export const session = shallowRef(null);

/** @param {FishingSession | null} value */
export function setSession(value) {
  session.value = value;
}
