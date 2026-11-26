<script setup lang="ts">
import { computed } from 'vue';
import { Game } from '../game';
import { Global } from '../../global/global';
import CharacterFace from './CharacterFace.vue';
import CustomComponentContainer from './CustomComponentContainer.vue';
import MarkIcon from './MarkIcon.vue';
import type { RoomInfo } from '../systems/dungeonSystem';

/**
 * A travel dungeon's movement, inside the text box while nobody is talking: the travel map, and the
 * other rooms listed under the same map spot as the room the player is in, one click away. The right
 * end is the game's (the `room-bar-end` slot).
 */
const game = Game.getInstance();
const global = Global.getInstance();
const dungeonSystem = game.dungeonSystem;

const END_SLOT = 'room-bar-end';

const room = computed(() => dungeonSystem.getRoomInfo(dungeonSystem.currentRoomId.value || ''));
// Always in the spot's own order, the room the player is in included, so nothing shifts when he moves.
const group = computed<RoomInfo[]>(() => dungeonSystem.getRoomGroup());
// The second row exists only in a game that puts something in it.
const hasEndSlot = computed(() => game.coreSystem.getComponentsBySlot(END_SLOT).length > 0);
const mapLabel = computed(() => global.getString('travel_map.map'));

function openMap(): void {
  if (game.coreSystem.getState('disable_ui')) return;
  dungeonSystem.openTravelMap();
}

function go(target: RoomInfo): void {
  if (target.current) return;
  dungeonSystem.travel(target.key);
}
</script>

<template>
  <!-- Rows that never change height, so the bar holds one place on screen from room to room: the
       places, and under them the game's own buttons when it has any. -->
  <div class="room-bar" @click.stop>
    <div class="room-bar-row room-bar-places">
      <button type="button" class="room-bar-button room-bar-map" id="room-bar-map" @click="openMap">
        <i class="pi pi-map"></i><span>{{ mapLabel }}</span>
      </button>
      <button v-for="target in group" :key="target.key" type="button" class="room-bar-button room-bar-room" :id="'room-bar-' + target.id"
          :class="{ current: target.current, locked: !target.open }" @click="go(target)">
          <span v-if="dungeonSystem.getCharactersAt(target.key).length" class="room-bar-faces">
            <CharacterFace v-for="character in dungeonSystem.getCharactersAt(target.key).slice(0, 3)" :key="character.id"
              :character="character" :size="24" noWrapper staticFaceForce />
          </span>
          <MarkIcon v-for="hit in dungeonSystem.getPlaceMarks(target.key)" :key="hit.id" :id="hit.id" :dim="hit.dim" :size="16" />
          <span class="notranslate">{{ target.name }}</span>
          <i v-if="!target.open" class="pi pi-lock"></i>
        </button>
    </div>
    <div v-if="hasEndSlot" class="room-bar-row room-bar-end">
      <CustomComponentContainer :slot="END_SLOT" :context="{ room }" />
    </div>
  </div>
</template>

<style scoped>
.room-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 10px;
}

.room-bar-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 34px;
}

/* a long building scrolls sideways instead of growing a row */
.room-bar-places {
  overflow-x: auto;
  scrollbar-width: none;
}

.room-bar-button {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.4em;
  min-height: 32px;
  padding: 0.15em 0.9em;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 99em;
  background: rgba(26, 31, 39, 0.92);
  color: #fff;
  font: inherit;
  font-size: 0.9em;
  white-space: nowrap;
  cursor: pointer;
}

.room-bar-button:hover {
  border-color: #f1d27a;
}

.room-bar-map {
  border-color: #6fb3d8;
  background: rgba(36, 48, 66, 0.95);
}

.room-bar-room.current {
  border-color: #f1d27a;
  background: #f1d27a;
  color: #1a1408;
  cursor: default;
}

.room-bar-room.locked {
  border-style: dashed;
  background: rgba(13, 16, 20, 0.7);
  color: #aab2bd;
}

.room-bar-faces {
  display: flex;
  margin-left: -0.45em;
}

.room-bar-faces :deep(.character-face) {
  margin-left: -7px;
  outline-color: #0d1014;
  background: #262b33;
}

.room-bar-faces :deep(.character-face:first-child) {
  margin-left: 0;
}

.room-bar-end {
  justify-content: flex-end;
}

</style>
