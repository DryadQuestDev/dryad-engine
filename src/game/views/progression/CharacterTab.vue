<script setup lang="ts">
import { onMounted, computed } from 'vue';
import { Character } from '../../core/character/character';
import { Game } from '../../game';
import { Global } from '../../../global/global';
import CharacterDoll from './CharacterDoll.vue';
import CharacterSlot from './CharacterSlot.vue';

const props = defineProps<{
  character?: Character | null;
}>();

const game = Game.getInstance();
const global = Global.getInstance();

// Get tabs from unified registry
const tabs = computed(() => game.coreSystem.getComponentsBySlot('character-tabs'));

// Lifecycle hooks
onMounted(() => {
  // If no tab is selected, and there are tabs, select the first one.
  if (!game.coreSystem.getState('progression_sub_state') && tabs.value.length > 0) {
    game.coreSystem.setState('progression_sub_state', tabs.value[0].id || null);
  }
});

const activeTabPayload = computed(() => {
  if (game.coreSystem.getState('progression_sub_state')) {
    return tabs.value.find(tab => tab.id === game.coreSystem.getState('progression_sub_state'));
  }
  return undefined;
});

function selectTab(tabId: string) {
  game.coreSystem.setState('progression_sub_state', tabId);
}

// Registry titles are stored as locale keys so they follow a language switch; a game or plugin
// that registered a literal title falls through getStringOr and keeps that literal.
function tabTitle(title?: string): string {
  return title ? global.getStringOr(title, title) : '';
}

</script>

<template>


  <div class="character-sheet-container" v-if="character && game.getState('selected_character')">
    <div class="character-doll-wrapper">
      <CharacterSlot :key="character.id" :character="character" :slot="{ scale: 1 }" :showItemSlots="true"
        :enableAppear="true" :grade="false" />
    </div>

    <div class="character-sheet">
      <div class="character-sheet-content">
        <div class="tabs">
          <div class="tab" v-for="tab of tabs" :key="tab.id" @click="selectTab(tab.id)"
            :class="{ 'active-tab': game.coreSystem.getState('progression_sub_state') === tab.id }">
            {{ tabTitle(tab.title) }}
          </div>
        </div>
        <div class="tab-content" v-if="activeTabPayload">
          <component :is="activeTabPayload.component" :character="character" v-bind="activeTabPayload.props" />
        </div>
      </div>
    </div>
  </div>
  <div class="no-character-message" v-else>{{ global.getString('no_characters_in_party') }}</div>
</template>

<style scoped>
.character-sheet-container {
  display: flex;
  gap: 0.5rem;
  width: 100%;
  height: 100%;
  container-type: size;
  /*padding-bottom: 1cqh;*/
}

.character-doll-wrapper {
  width: 50cqh;
  flex-shrink: 0;
  height: 100%;
  position: relative;
  display: flex;
  align-items: center;
  /* Center the 100cqh slot in the 50cqh column so the doll's center (where art_dx=0
     lands the body) is at column-center, not at the column's right edge. The slot
     overflows the column symmetrically by 25cqh on each side. */
  justify-content: center;
}

.character-doll-wrapper :deep(.character-slot) {
  position: relative;
  width: auto;
  height: 100%;
  aspect-ratio: 1 / 1;
  left: auto;
  top: auto;
}

.character-doll-wrapper :deep(.character-slot-positioner) {
  position: relative;
  width: 100%;
  height: 100%;
}


.character-sheet {
  flex: 1;
  min-width: 400px;
  position: relative;
  z-index: 20;
  display: flex;
  justify-content: left;
}

.character-sheet-content {
  /*border: 1px solid #eee;*/
  padding: 1rem;
  border-radius: 4px;
  width: 100%;
  max-width: 1000px;
  display: flex;
  flex-direction: column;
  height: 100%;
}

.character-sheet h1 {
  margin-top: 0;
  color: #42b983;
  /* Vue green */
}

/* One row: a game that adds sub-tabs past the width scrolls the row instead of clipping it. */
.tabs {
  display: flex;
  border-bottom: 1px solid #444;
  overflow-x: auto;
  scrollbar-width: none;
}

.tab {
  flex-shrink: 0;
  white-space: nowrap;
  padding: 10px 20px;
  cursor: pointer;
  border: 1px solid transparent;
  border-bottom: none;
  margin-right: 5px;
  border-radius: 4px 4px 0 0;
  background-color: #3a3a3a;
  transition: background-color 0.3s ease, color 0.3s ease;
}

.tab:hover {
  background-color: #4a4a4a;
}

.active-tab {
  background-color: #5a5a5a;
  color: #fff;
  border-color: #666;
}

.tab-content {
  padding: 20px;
  background-color: #333;
  border-radius: 0 0 8px 8px;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

/* A phone plays in landscape: the frame and the tab row give their height back to the sub-tab. */
@media (max-height: 500px) {
  .character-sheet-content {
    padding: 0.25rem 0.5rem;
  }

  .tab {
    padding: 6px 12px;
    font-size: 0.85rem;
    margin-right: 3px;
  }

  .tab-content {
    padding: 8px;
  }
}

/*
@media (min-width: 1800px) {
  .character-doll-wrapper {
    max-width: 1000px;
     Adjust this value as needed
  }
}
*/

.no-character-message {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: #888;
  font-size: 1.1rem;
}
</style>
