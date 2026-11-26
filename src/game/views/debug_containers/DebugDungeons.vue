<script setup lang="ts">
import { Game } from '../../game';
import { ref, computed, watch } from 'vue';
import InputText from 'primevue/inputtext';
import Button from 'primevue/button';
import FloatLabel from 'primevue/floatlabel';
import InputNumber from 'primevue/inputnumber';
import DebugPlacePicker from './DebugPlacePicker.vue';
import type { DungeonRefParts } from '../../../utility/dungeonRef';

const game = Game.getInstance();
const newFlagId = ref('');
const newFlagValue = ref<number | null>(null);

// Starts on the dungeon whose flags were open last, in the player's room when that is the dungeon they are in.
const startDungeon = game.coreSystem.debugSettings.value.selected_dungeon || game.dungeonSystem.currentDungeonId.value || null;
const place = ref<DungeonRefParts>({
  dungeon: startDungeon,
  room: startDungeon === game.dungeonSystem.currentDungeonId.value ? game.dungeonSystem.currentRoomId.value : null,
  scene: null,
});

// The flags below are the picked dungeon's.
watch(() => place.value.dungeon, (dungeon) => {
  game.coreSystem.debugSettings.value.selected_dungeon = dungeon ?? undefined;
}, { immediate: true });

function enter() {
  if (place.value.dungeon && place.value.room) game.dungeonSystem.enterDungeon(place.value.dungeon, place.value.room);
}

const selectedDungeonData = computed(() => {
  let selectedDungeonId = game.coreSystem.debugSettings.value.selected_dungeon;
  if (!selectedDungeonId) {
    return null;
  }
  return game.dungeonSystem.dungeonDatas.value.get(selectedDungeonId);
});

const addNewFlag = () => {
  if (newFlagId.value && newFlagValue.value !== null) {
    selectedDungeonData.value?.setFlag(newFlagId.value, newFlagValue.value);
    newFlagId.value = ''; // Reset input
    newFlagValue.value = null; // Reset input
  }
};
</script>

<template>
  <div class="debug-dungeons">
    <div class="debug-info">
      <div>currentDungeonId: {{ game.dungeonSystem.currentDungeonId.value }}</div>
      <div>currentRoomId: {{ game.dungeonSystem.currentRoomId.value }}</div>
      <div>currentSceneId: {{ game.dungeonSystem.currentSceneId.value }}</div>
      <hr>
      <div>activeDungeonId: {{ game.dungeonSystem.activeDungeonId.value }}</div>
      <div>activeRoomId: {{ game.dungeonSystem.activeRoomId.value }}</div>
      <div>choiceType: {{ game.dungeonSystem.choiceType.value }}</div>
      <hr>
      <div>isRootScene: {{ game.dungeonSystem.isRootScene.value }}</div>
    </div>


    <div class="enter-block">
      <DebugPlacePicker v-model="place" kind="room" />
      <Button label="Enter" @click="enter" :disabled="!place.dungeon || !place.room" class="enter-button"
        v-tooltip.left="'Go to this room'" />
    </div>

    <div class="block" v-if="selectedDungeonData">
      <h3>Dungeon Flags</h3>

      <div class="new-flag-form mb-4 p-fluid">
        <div class="p-field mb-2">
          <FloatLabel variant="on">
            <InputText v-model="newFlagId" class="w-full md:w-56" />
            <label for="new-flag-id">New Flag ID</label>
          </FloatLabel>
        </div>
        <div class="p-field mb-2">
          <FloatLabel variant="on">
            <InputNumber v-model="newFlagValue" showButtons class="w-full md:w-56" />
            <label for="new-flag-value">New Flag Value</label>
          </FloatLabel>
        </div>
        <Button label="Add Flag" @click="addNewFlag" class="w-full md:w-56" />
      </div>

      <div>
        <div v-for="([flagId, flagValue], index) in selectedDungeonData.flags" :key="flagId" class="mt-2 flag-row">
          <label :for="'flag-input-' + flagId" class="mr-2 flag-label">{{ flagId }}</label>
          <InputNumber :inputId="'flag-input-' + flagId" :model-value="flagValue"
            @update:model-value="selectedDungeonData.setFlag(flagId, $event)" showButtons class="flag-input" />
          <Button icon="pi pi-trash" class="p-button-danger p-button-text ml-2 flag-delete-button"
            @click="selectedDungeonData.removeFlag(flagId)" />
        </div>
      </div>

      <!-- visited scene events-->
      <div>
        <h3>Visited Scenes</h3>
        <div v-for="event in selectedDungeonData.visitedEvents" :key="event" class="mt-2 flag-row">
          <label :for="'event-input-' + event" class="mr-2 flag-label">{{ event }}</label>
          <Button icon="pi pi-trash" class="p-button-danger p-button-text ml-2 flag-delete-button"
            @click="selectedDungeonData.removeVisitedEvent(event)" />
        </div>
      </div>

      <!-- visited choices-->
      <div>
        <h3>Visited Choices</h3>
        <div v-for="choice in selectedDungeonData.visitedChoices" :key="choice" class="mt-2 flag-row">
          <label :for="'choice-input-' + choice" class="mr-2 flag-label">{{ choice }}</label>
          <Button icon="pi pi-trash" class="p-button-danger p-button-text ml-2 flag-delete-button"
            @click="selectedDungeonData.removeVisitedChoice(choice)" />
        </div>
      </div>

      <!-- visited rooms-->
      <div>
        <h3>Visited Rooms</h3>
        <div v-for="room in selectedDungeonData.visitedRooms" :key="room" class="mt-2 flag-row">
          <label :for="'room-input-' + room" class="mr-2 flag-label">{{ room }}</label>
          <Button icon="pi pi-trash" class="p-button-danger p-button-text ml-2 flag-delete-button"
            @click="selectedDungeonData.removeVisitedRoom(room)" />
        </div>
      </div>

    </div>
  </div>
</template>

<style scoped>
.debug-dungeons {
  padding: 1rem;
}


.debug-info {
  margin-bottom: 1rem;
  padding: 0.5rem;
  background: var(--editor-surface-sunken);
  border: 1px solid var(--editor-border);
}

.block {
  margin-top: 1rem;
}

.enter-block {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.enter-button {
  width: 100%;
}

.new-flag-form {
  margin-bottom: 1.5rem;
}

.p-fluid .p-field {
  margin-bottom: 1rem;
}

.flag-row {
  display: grid;
  grid-template-columns: auto auto auto;
  align-items: center;
  justify-content: left;
  margin-bottom: 0.5rem;
  gap: 0.5rem;
}

.flag-label {
  text-align: right;
  word-wrap: break-word;
}

.flag-input {
  width: 100px;
}

.flag-delete-button {
  flex-shrink: 0;
}
</style>
