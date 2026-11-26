<script setup lang="ts">
import { computed } from 'vue';
import { Character } from '../../core/character/character';
import { Game } from '../../game';
import { Global } from '../../../global/global';
import { showConfirm } from '../../../services/dialogService';
import CharacterStatuses from './CharacterStatuses.vue';
import CharacterStats from './CharacterStats.vue';
import CharacterRename from './CharacterRename.vue';
import AbilitiesViewer from './AbilitiesViewer.vue';
import CustomComponentContainer from '../CustomComponentContainer.vue';

const props = defineProps<{
  character: Character;
  viewerMode?: boolean;
}>();

const game = Game.getInstance();
const global = Global.getInstance();

// Game locale first so a game can reword the dismissal in its own voice, engine locale behind it.
// Global.getStringOr runs the same cascade but takes no params, and dismiss_confirm carries |name|.
function line(id: string, params: Record<string, string | number> = {}): string {
  const gameLine = game.getLine(id, params);
  return gameLine === `[${id}]` ? global.getString(id, params) : gameLine;
}

const dismissLabel = computed(() => line('dismiss'));

// A party member with something to say can be talked to from their sheet.
const canTalk = computed(() => !props.viewerMode && game.isCharacterInParty(props.character) && game.dungeonSystem.canTalkTo(props.character));
const talkLabel = computed(() => line('character.talk'));
function talk(): void {
  if (game.canUseItems()) game.dungeonSystem.talkTo(props.character);
}

const hasStats = computed(() => {
  return props.character.statIds.size > 0;
});

const hasAbilities = computed(() => props.character.abilities.size > 0);

// Characters whose template sets traits.dismissable can be released from the sheet: confirm,
// unequip their own gear, delete. viewerMode marks read-only contexts (e.g. the battle inspect
// popup) — management actions must not appear there: deleting a live combatant would leave the
// battle roster pointing at a missing character.
const canDismiss = computed(() =>
  !props.viewerMode
  && !!props.character.getTrait('dismissable')
  && game.isCharacterInParty(props.character));

// Dismissal hands the character's gear back to the party inventory, so it follows the same lock as
// every item action (battles, trades). The button stays and explains itself instead of vanishing.
const dismissBlocked = computed(() => !game.canUseItems());

// traits.renameable shows the inline rename control (the same engine component games gate
// through their own panels). Hidden in viewer contexts like dismiss.
const canRename = computed(() => !props.viewerMode && !!props.character.getTrait('renameable'));

async function onDismiss() {
  if (dismissBlocked.value) {
    game.showNotification(line('dismiss_blocked'));
    return;
  }
  const name = props.character.getName();
  const confirmed = await showConfirm({
    message: line('dismiss_confirm', { name }),
    header: line('dismiss'),
  });
  // The lock can engage while the dialog is open.
  if (!confirmed || dismissBlocked.value) return;
  // The shared party inventory's getEquippedItems() spans EVERY member's gear — scope to the
  // items sitting in this character's own slots (unequipItem throws on anyone else's).
  const ownItemUids = new Set(props.character.getItemSlots().map(slot => slot.itemUid).filter(uid => uid));
  for (const item of props.character.getEquippedItems()) {
    if (ownItemUids.has(item.uid)) props.character.unequipItem(item);
  }
  game.deleteCharacter(props.character);
  // Keep the sheet alive: fall back to the first remaining party member (the MC in practice)
  // instead of leaving a stale/empty selection behind.
  const next = game.getParty()[0];
  game.setState('selected_character', next ? next.id : '');
}
</script>

<template>
  <div class="character-sheet-container">
    <!-- Top slot -->
    <button v-if="canTalk" type="button" class="talk-button" :disabled="!game.canUseItems()" @click="talk">
      <i class="pi pi-comments"></i>
      <span>{{ talkLabel }}</span>
    </button>
    <CustomComponentContainer slot="character-sheet-top" :context="{ character }" />

    <CharacterRename v-if="canRename" :character="character" />

    <button v-if="canDismiss" class="dismiss-btn" :class="{ 'is-blocked': dismissBlocked }"
      :title="dismissBlocked ? line('dismiss_blocked') : undefined" @click="onDismiss">
      <i class="pi pi-user-minus"></i> {{ dismissLabel }}
    </button>

    <div class="stats-wrapper">
      <div class="statuses-section">
        <CharacterStatuses :character="character" :showItems="false" />
      </div>
      <div class="stats-section" v-if="hasStats">
        <CharacterStats :character="character" />
      </div>
    </div>
    <div class="abilities-section" v-if="hasAbilities">
      <AbilitiesViewer :character="character" :show-delta="true" />
    </div>

    <!-- Bottom slot -->
    <CustomComponentContainer slot="character-sheet-bottom" :context="{ character }" />
  </div>
</template>

<style scoped>
.character-sheet-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  gap: 0.5rem;
  padding-right: 4px;
}

.character-sheet-container > * {
  flex-shrink: 0;
}

.stats-wrapper {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  gap: 0.5rem;
}

.statuses-section {
  flex: 0 0 auto;
}

.stats-section {
  flex: 0 0 auto;
}


.talk-button {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 8px;
  padding: 8px 16px;
  background: #1e1e1ebd;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 6px;
  color: #f0e6d2;
  font-weight: 600;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.2s ease, border-color 0.2s ease;
}

.talk-button:not(:disabled):hover {
  background: #2a2a2add;
  border-color: #f0c040;
}

.talk-button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.talk-button i {
  color: #f0c040;
  font-size: 15px;
}

.dismiss-btn {
  background: transparent;
  border: 1px solid #5a4a45;
  border-radius: 8px;
  color: #c08a8a;
  padding: 0.3em 0.8em;
  cursor: pointer;
  align-self: flex-start;
}

.dismiss-btn:hover {
  border-color: #c08a8a;
  background: rgba(192, 138, 138, 0.1);
}

/* is-blocked, not the disabled attribute: a disabled button never dispatches the click that explains it. */
.dismiss-btn.is-blocked {
  opacity: 0.4;
  cursor: not-allowed;
}

.dismiss-btn.is-blocked:hover {
  border-color: #5a4a45;
  background: transparent;
}
</style>
