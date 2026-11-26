/// <reference path="../dtypes.d.ts" />

// Debug tab: the deck in play and whether it can be played; every opponent with her record and a
// button that runs {koikoi} on her as content does; while a match is open, win or lose the hand,
// see her hand, or leave; and the whole deck drawn card by card. Styles in css/koikoi.css.

import { session } from '../koikoi-session.mjs';
import { config, rows, getDeck, defaultDeckId, opponentName } from '../koikoi-data.mjs';
import { KoikoiCard } from './KoikoiCard.mjs';

const { game, vue } = window.engine;
const { defineComponent, computed, ref, onMounted, onBeforeUnmount } = vue;

const KoikoiTab = defineComponent({
  components: { KoikoiCard },
  setup() {
    const koikoi = game.getService('koikoi');
    const tick = ref(0);
    // The rules' match state is plain data, so the open match is re-read twice a second.
    /** @type {ReturnType<typeof setInterval> | undefined} */
    let timer;
    onMounted(() => { timer = setInterval(() => { tick.value++; }, 500); });
    onBeforeUnmount(() => clearInterval(timer));

    const deckView = computed(() => {
      void tick.value;
      const id = defaultDeckId();
      const { deck, cards, sets } = getDeck(id);
      const problems = koikoi.checkDeck(id);
      const suits = (deck?.suits || []).map((x) => ({ ...x, cards: cards.filter((c) => c.suit === x.id) }));
      return { id, deck, cards, sets, problems, suits };
    });

    const unlock = computed(() => {
      void game.getPartyInventory()?.items?.map((i) => i.quantity).join();
      const ids = config().unlock_items || [];
      return { ids, has: !ids.length || ids.some((id) => (game.getPartyInventory()?.getItemQuantity(id) ?? 0) > 0) };
    });
    const giveUnlock = () => {
      const id = unlock.value.ids[0];
      if (id) game.execute({ add_item: id });
    };

    const opponents = computed(() => {
      void tick.value;
      const records = game.getState('koikoi_records') || {};
      return rows('opponents').map((o) => {
        const r = records[o.id];
        return {
          id: o.id,
          name: opponentName(o),
          deck: o.deck || '',
          stopAt: o.stop_at ?? 1,
          mistakes: o.mistakes ?? 0,
          record: r ? `${r.won}–${r.lost}${r.drawn ? '–' + r.drawn : ''} (last: ${r.last})` : 'never played',
        };
      });
    });

    const coached = computed(() => !!game.getState('koikoi_coached'));

    const live = computed(() => {
      void tick.value;
      const sc = session.screen;
      const s = session.value;
      if (!sc || !s) return null;
      const st = sc.match.state;
      return { name: s.name, handNo: st.handNo, hands: st.hands, phase: st.phase, turn: st.turn, p: st.totals.p, a: st.totals.a, revealed: sc.revealed() };
    });

    /** Run the action on an opponent exactly as content does: the same unlock check. @param {string} id */
    const play = (id) => game.execute({ koikoi: id });
    /** @param {string} [id] */
    const reset = (id) => { koikoi.resetRecord(id); tick.value++; };
    const resetCoached = () => game.setState('koikoi_coached', false);
    /** @param {KoikoiSide} w */
    const force = (w) => { session.screen?.force(w); tick.value++; };
    const reveal = () => { session.screen?.reveal(!session.screen.revealed()); tick.value++; };
    const leave = () => { koikoi.stop(); tick.value++; };
    const refresh = () => { tick.value++; };

    return { deckView, unlock, giveUnlock, opponents, coached, live, play, reset, resetCoached, force, reveal, leave, refresh };
  },
  template: `
    <div class="koikoi-debug">
      <div class="koikoi-debug-row">
        <span>Deck: <b>{{ deckView.deck ? (deckView.deck.name || deckView.id) : deckView.id }}</b> <span class="koikoi-debug-id">{{ deckView.id }}</span></span>
        <span>{{ deckView.cards.length }} cards · {{ deckView.suits.length }} suits · {{ deckView.sets.length }} sets</span>
        <span v-if="unlock.ids.length">Unlock item: <b>{{ unlock.has ? 'carried' : 'missing' }}</b> <button v-if="!unlock.has" @click="giveUnlock">give</button></span>
        <span>Coached first match: <b>{{ coached ? 'done' : 'pending' }}</b> <button v-if="coached" @click="resetCoached">reset</button></span>
      </div>
      <p v-if="!deckView.problems.length" class="koikoi-debug-ok">The deck can be played.</p>
      <ul v-else class="koikoi-debug-bad"><li v-for="(p, i) in deckView.problems" :key="i">{{ p }}</li></ul>

      <h4>Match</h4>
      <p v-if="!live" class="koikoi-debug-empty">No match open. Play one from the opponents below.</p>
      <div v-else class="koikoi-debug-row">
        <span>vs <b>{{ live.name }}</b></span>
        <span>hand {{ live.handNo }}/{{ live.hands }} · {{ live.phase }} · {{ live.turn === 'p' ? 'your turn' : 'her turn' }}</span>
        <span>you {{ live.p }} · her {{ live.a }}</span>
        <button @click="force('p')" title="End this hand now: you win it for 1 point">win hand</button>
        <button @click="force('a')" title="End this hand now: she wins it for 1 point">lose hand</button>
        <button @click="reveal">{{ live.revealed ? 'hide' : 'show' }} her hand</button>
        <button @click="leave" title="Ask to leave, as the ✕ does">leave</button>
      </div>

      <h4>Opponents <button v-if="opponents.length" @click="reset()">reset all records</button></h4>
      <p v-if="!opponents.length" class="koikoi-debug-empty">No opponents. Add one in the plugin's Opponents tab.</p>
      <table v-else class="koikoi-debug-table">
        <tbody>
          <tr v-for="o in opponents" :key="o.id">
            <td>{{ o.name }} <span class="koikoi-debug-id">{{ o.id }}</span></td>
            <td :title="'Stops once her sets are worth ' + o.stopAt + '; ' + o.mistakes + '% random plays'">stops at {{ o.stopAt }} · {{ o.mistakes }}% loose</td>
            <td>{{ o.deck || 'config deck' }}</td>
            <td>{{ o.record }}</td>
            <td class="koikoi-debug-btns">
              <button @click="play(o.id)" :disabled="!!live" :title="'Run {koikoi: &quot;' + o.id + '&quot;} as content does'">koikoi: {{ o.id }}</button>
              <button @click="reset(o.id)">reset</button>
            </td>
          </tr>
        </tbody>
      </table>

      <h4>Cards</h4>
      <div v-for="x in deckView.suits" :key="x.id" class="koikoi-debug-suit">
        <span class="koikoi-debug-suitname">{{ x.symbol }} {{ x.name || x.id }}</span>
        <KoikoiCard v-for="c in x.cards" :key="c.id" :card="c" :deck="deckView.deck" mini />
      </div>
    </div>
  `,
});

game.addComponent({ id: 'debug-koikoi', slot: 'debug-tabs', title: 'Koi-Koi', component: KoikoiTab, order: 41 });
