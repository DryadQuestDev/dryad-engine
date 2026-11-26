/// <reference path="../dtypes.d.ts" />

// Debug tab: the fish in the current water (the open screen's spot, else the first spot the current
// room's content fishes, else one picked by hand), each with a catch button and a catch-all; then run
// the fish action on any spot as content does, or open it given all its fish back first, and see or reset each spot's rolled fish, its catch and the
// coached-first-fish flag. Styles in css/fishing.css.

const { game, vue } = window.engine;
const { defineComponent, computed, ref } = vue;

import { toPoints } from '../fishing-geometry.mjs';
import { session } from '../fishing-session.mjs';

/** The spots a dungeon room's content fishes: `{fish}` on its choices and in its scene paragraphs. */
function roomSpots(dungeonId, roomId) {
  if (!dungeonId || !roomId) return [];
  let parsed = null;
  try {
    parsed = game.getData(`dungeons/${dungeonId}/content_parsed`, true);
  } catch (e) {
    return [];
  }
  const found = new Set();
  const prefix = roomId + '.';
  // row ids are the type sigil, then the room: "!f4.fishing_spot.fish", "#f4.Old_Bunny_Fisherman~talk.2.9.6"
  for (const [id, row] of parsed || []) {
    if (!String(id).slice(1).startsWith(prefix)) continue;
    if (row?.params?.fish) found.add(String(row.params.fish).trim());
    for (const m of String(row?.val || '').matchAll(/\bfish:\s*"([^"]+)"/g)) found.add(m[1].trim());
  }
  return [...found];
}

const FishingTab = defineComponent({
  setup() {
    const fishing = game.getService('fishing');

    const spotRows = computed(() => {
      let list = [];
      try {
        list = [...(game.getData('plugins_data/fishing/spots', true)?.values() || [])];
      } catch (e) { /* no spots tab data */ }
      return list.map((w) => ({
        id: w.id,
        name: w.name || w.id,
        points: toPoints(w.water_area).length,
        pool: w.pool || '',
        background: w.background || '',
      }));
    });
    const spots = computed(() => {
      const all = game.getState('fishing_spots') || {};
      return Object.keys(all).sort().map((id) => ({ id, ...all[id] }));
    });
    const coached = computed(() => !!game.getState('fishing_coached'));
    // touch the bag so a gift or a cast re-renders the line
    const gear = computed(() => {
      void game.getPartyInventory()?.items?.map((i) => i.quantity).join();
      return { rod: fishing.hasRod(), bait: fishing.getBaitCount() };
    });
    const ready = computed(() => gear.value.rod && fishing.hasBait());
    function giveGear() {
      let cfg = {};
      try {
        cfg = game.getData('plugins_data/fishing/config') || {};
      } catch (e) { /* no config file: the defaults */ }
      const rod = cfg.rods?.[0] || 'fishing_rod', bait = cfg.bait?.[0] || 'fishing_bait';
      const items = [];
      if (cfg.rod_required !== false && !fishing.hasRod()) items.push(rod);
      if (cfg.bait_required !== false) items.push(`${bait}#10`);
      if (items.length) game.execute({ add_item: items.join(', ') });
    }

    // ── the current water ──
    const picked = ref(''); // '' = follow where the player is
    const here = computed(() => roomSpots(game.getCurrentDungeonId(), game.getCurrentRoomId()).filter((id) => fishing.getSpot(id)));
    const followed = computed(() => session.value?.spot || here.value[0] || '');
    const current = computed(() => picked.value || followed.value);
    const why = computed(() => {
      if (picked.value) return 'picked';
      if (session.value?.spot) return 'on the screen now';
      return here.value.length ? 'in this room' : '';
    });
    const water = computed(() => {
      const id = current.value;
      if (!id) return null;
      const spot = fishing.getSpot(id);
      const use = (game.getState('fishing_spots') || {})[id];
      const templates = game.getData('item_templates', true);
      /** @param {string[]} ids */
      const group = (ids) => {
        const rows = new Map();
        for (const itemId of ids) {
          const t = templates?.get(itemId)?.traits;
          const row = rows.get(itemId) || { id: itemId, name: t?.name || itemId, image: t?.image || '', rarity: t?.rarity || 'common', junk: !!t?.fishing_junk, n: 0 };
          row.n++;
          rows.set(itemId, row);
        }
        return [...rows.values()];
      };
      const caught = use ? group(use.caught) : [];
      return {
        id,
        name: spot?.name || id,
        pool: spot?.pool || '',
        rolled: !!use,
        left: use?.stock.length ?? 0,
        fish: use ? group(use.stock) : [],
        caughtText: caught.map((c) => c.name + (c.n > 1 ? ` ×${c.n}` : '')).join(', '),
      };
    });

    const roll = () => fishing.rollSpot(current.value);
    /** @param {string} itemId */
    function catchOne(itemId) {
      if (!fishing.catchFish(current.value, itemId)) game.showNotification(`${itemId} is on the hook: land it or let it go first`);
    }
    function catchAll() {
      const id = current.value;
      let missed = 0;
      for (const itemId of fishing.rollSpot(id) || []) {
        if (!fishing.catchFish(id, itemId)) missed++;
      }
      if (missed) game.showNotification(`${missed} left on the hook`);
    }

    function fish(id) {
      fishing.resetSpot(id);
      fishing.start({ spot: id });
    }
    /** Run the fish action on a spot exactly as content does: same rod and bait checks, the spot keeps its fish. @param {string} id */
    const act = (id) => game.execute({ fish: id });
    const reset = (id) => fishing.resetSpot(id);
    const resetAll = () => game.setState('fishing_spots', {});
    const resetCoached = () => game.setState('fishing_coached', false);

    return {
      spotRows, spots, coached, gear, ready, giveGear,
      picked, followed, why, water, roll, catchOne, catchAll,
      fish, act, reset, resetAll, resetCoached,
    };
  },
  template: `
    <div class="fishing-debug">
      <div class="fishing-debug-row">
        <span>Rod: <b>{{ gear.rod ? 'yes' : 'no' }}</b></span>
        <span>Bait: <b>{{ gear.bait }}</b></span>
        <button @click="giveGear" title="A rod if missing, and 10 bait">give rod + bait</button>
        <span>Coached first fish: <b>{{ coached ? 'done' : 'pending' }}</b> <button v-if="coached" @click="resetCoached">reset</button></span>
      </div>
      <h4>Current water</h4>
      <div class="fishing-debug-row">
        <select v-model="picked" class="fishing-debug-select">
          <option value="">Where I am{{ followed ? ' (' + followed + ')' : '' }}</option>
          <option v-for="w in spotRows" :key="w.id" :value="w.id">{{ w.name }} ({{ w.id }})</option>
        </select>
      </div>
      <p v-if="!water" class="fishing-debug-empty">No fishing spot here: the screen is closed and this room fishes none. Pick one above.</p>
      <template v-else>
        <div class="fishing-debug-row">
          <b>{{ water.name }}</b>
          <span class="fishing-debug-id">{{ water.id }}</span>
          <span v-if="why" class="fishing-debug-why">{{ why }}</span>
          <span v-if="water.rolled">{{ water.left }} left</span>
          <button v-if="water.left" @click="catchAll" title="Land every fish left in this spot">catch all</button>
          <button v-if="water.left !== 0 || !water.rolled" @click="act(water.id)" :title="'Run {fish: &quot;' + water.id + '&quot;} as content does: the same rod and bait checks, the spot keeps its fish'">fish: {{ water.id }}</button>
        </div>
        <p v-if="!water.rolled" class="fishing-debug-empty">
          Never fished, so its pool has not rolled yet.
          <button @click="roll" :disabled="!water.pool" :title="water.pool ? 'Roll ' + water.pool + ' now, as the first visit does' : 'The spot has no pool'">roll it</button>
        </p>
        <p v-else-if="!water.left" class="fishing-debug-empty">Fished out.</p>
        <table v-else class="fishing-debug-table">
          <tbody>
            <tr v-for="f in water.fish" :key="f.id">
              <td class="fishing-debug-icon"><img v-if="f.image" :src="f.image" alt="" draggable="false"></td>
              <td :class="'fishing-debug-r-' + f.rarity">{{ f.name }} <span class="fishing-debug-id">{{ f.id }}</span> <span v-if="f.junk" class="fishing-debug-tag">junk</span></td>
              <td>×{{ f.n }}</td>
              <td class="fishing-debug-btns"><button @click="catchOne(f.id)" title="Land one, as if reeled in">catch</button></td>
            </tr>
          </tbody>
        </table>
        <p v-if="water.caughtText" class="fishing-debug-caught">Caught here: {{ water.caughtText }}</p>
      </template>
      <h4>Spots</h4>
      <p v-if="!spotRows.length" class="fishing-debug-empty">No fishing spots yet. Add one in the plugin's Spots tab and draw its water in the Water Editor.</p>
      <table v-else class="fishing-debug-table">
        <tbody>
          <tr v-for="w in spotRows" :key="w.id">
            <td>{{ w.name }} <span class="fishing-debug-id">{{ w.id }}</span></td>
            <td :class="{ bad: w.points < 3 }">{{ w.points < 3 ? 'no area' : w.points + ' pts' }}</td>
            <td :class="{ bad: !w.pool }">{{ w.pool || 'no pool' }}</td>
            <td class="fishing-debug-btns">
              <button @click="act(w.id)" :disabled="w.points < 3 || !w.pool" :title="'Run {fish: &quot;' + w.id + '&quot;} as content does: the same rod and bait checks, the spot keeps its fish'">fish: {{ w.id }}</button>
              <button @click="fish(w.id)" :disabled="w.points < 3 || !w.pool || !ready" :title="ready ? 'Forget the spot, roll its pool again and fish it' : 'Needs a rod and bait'">reset + fish</button>
            </td>
          </tr>
        </tbody>
      </table>
      <h4>Fished so far <button v-if="spots.length" @click="resetAll">reset all</button></h4>
      <p v-if="!spots.length" class="fishing-debug-empty">No spot fished yet.</p>
      <table v-else class="fishing-debug-table">
        <tbody>
          <tr v-for="sp in spots" :key="sp.id">
            <td class="fishing-debug-id">{{ sp.id }}</td>
            <td :title="sp.stock.join(', ')">{{ sp.stock.length }} left · {{ sp.caught.length }} caught · {{ sp.lost }} lost</td>
            <td class="fishing-debug-btns"><button @click="reset(sp.id)">reset</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  `,
});

game.addComponent({ id: 'debug-fishing', slot: 'debug-tabs', title: 'Fishing', component: FishingTab, order: 40 });
