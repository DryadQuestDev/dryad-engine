/// <reference path="../dtypes.d.ts" />

// One card, with two faces so it can flip. The front is its picture, or, with no picture, drawn from
// its symbols: a band in the rank's color with the points and rank, the suit big, the card's own
// symbol, and the rank's name. The back is the deck's card back. A face-down card shows only its
// back; a face-up one keeps the back turned away, so a flip animation can turn it into view.
// data-card carries the id of a face-up card, for the screen's move animations. Registered as
// Koikoi_Card. Styles in css/koikoi.css.

import { RANK_POINTS } from '../koikoi-rules.mjs';

const { defineComponent, computed } = window.engine.vue;

const RANK_DEFAULT = { bright: 'Bright', animal: 'Animal', ribbon: 'Ribbon', chaff: 'Chaff' };

/** @param {Partial<KoikoiDeck> | null} deck @param {KoikoiRank} rank */
export function rankName(deck, rank) {
  return deck?.[`${rank}_name`] || RANK_DEFAULT[rank] || rank;
}

export const KoikoiCard = defineComponent({
  props: {
    card: { type: Object, default: null },
    deck: { type: Object, default: null },
    back: { type: Boolean, default: false },
    mini: { type: Boolean, default: false },
  },
  setup(props) {
    const suit = computed(() => (props.deck?.suits || []).find((x) => x.id === props.card?.suit) || null);
    const rankSymbol = computed(() => (props.card ? props.deck?.[`${props.card.rank}_symbol`] || '' : ''));
    const rankLabel = computed(() => (props.card ? rankName(props.deck, props.card.rank) : ''));
    const points = computed(() => (props.card ? RANK_POINTS[props.card.rank] || 0 : 0));
    const faceUp = computed(() => !props.back && !!props.card);
    const title = computed(() => {
      const c = props.card;
      if (!faceUp.value) return '';
      return `${c.name || c.id} · ${suit.value?.name || c.suit} · ${rankLabel.value} (${points.value})`;
    });
    const classes = computed(() => [
      faceUp.value ? 'koikoi-r-' + props.card.rank : '',
      { 'koikoi-back': !faceUp.value, 'koikoi-mini': props.mini, 'koikoi-has-img': faceUp.value && !!props.card.image },
    ]);
    const style = computed(() => (suit.value?.color && faceUp.value ? { '--koikoi-suit-color': suit.value.color } : {}));
    return { suit, rankSymbol, rankLabel, points, faceUp, title, classes, style };
  },
  template: `
    <div class="koikoi-card" :class="classes" :style="style" :title="title"
      :data-card="faceUp ? card.id : null" :data-face="faceUp ? '1' : '0'">
      <div v-if="faceUp" class="koikoi-card-face">
        <img v-if="card.image" class="koikoi-card-img" :src="card.image" alt="" draggable="false">
        <div class="koikoi-card-band">
          <span class="koikoi-card-pts">{{ points }}</span>
          <span class="koikoi-card-rank">{{ rankSymbol }}</span>
        </div>
        <span class="koikoi-card-suit">{{ suit ? suit.symbol || suit.name : card.suit }}</span>
        <span v-if="card.symbol" class="koikoi-card-sym">{{ card.symbol }}</span>
        <span class="koikoi-card-name">{{ rankLabel }}</span>
      </div>
      <div class="koikoi-card-back">
        <img v-if="deck && deck.card_back" class="koikoi-card-img" :src="deck.card_back" alt="" draggable="false">
        <span v-else class="koikoi-card-emblem"></span>
      </div>
    </div>
  `,
});
