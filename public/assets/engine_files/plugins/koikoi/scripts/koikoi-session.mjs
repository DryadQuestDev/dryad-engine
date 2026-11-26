// The open match, shared by main.mjs, the screen and the debug tab. Transient: saves are off while
// the screen is open, so nothing here needs to survive a load.
const { shallowRef } = window.engine.vue;

/** @type {{ value: KoikoiSession | null, hooks?: KoikoiHooks, screen?: KoikoiScreenHandle | null }} */
export const session = shallowRef(null);

/** @param {KoikoiSession | null} value */
export function setSession(value) {
  session.value = value;
}
