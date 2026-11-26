<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import gsap from 'gsap';
import { Game } from '../game';
import { Global } from '../../global/global';
import CharacterFace from './CharacterFace.vue';
import CustomComponentContainer from './CustomComponentContainer.vue';
import MarkIcon from './MarkIcon.vue';
import type { MarkHit } from '../systems/contentGraph';
import type { Character } from '../core/character/character';
import type { RoomInfo, TravelSpot } from '../systems/dungeonSystem';
import { ROOM_SIZE } from '../../editor/editorMap';

/**
 * A travel dungeon's map, over the whole game: one picture, a spot per place. A spot that leads to
 * several rooms zooms the same picture in on itself and lists them as plates of their own pictures.
 */
const game = Game.getInstance();
const global = Global.getInstance();
const dungeonSystem = game.dungeonSystem;

const SPOT_SLOT = 'travel-map-spot';
const TOP_SLOT = 'travel-map-top';
// The short push-in before a direct arrival: how far, and for how long (ms).
const ARRIVAL_ZOOM = 1.45;
const ARRIVAL_MS = 320;
// Where the open spot sits in the view while its rooms are listed under it.
const OPEN_SPOT_X = 0.5;
const OPEN_SPOT_Y = 0.3;
const MAX_FACES = 4;

const dungeonId = computed(() => dungeonSystem.travelMap.value?.dungeonId ?? '');
const config = computed(() => dungeonSystem.getDungeonConfig(dungeonId.value));
const mapWidth = computed(() => config.value?.map_width || 1920);
const mapHeight = computed(() => config.value?.map_height || 1080);
const spots = computed<TravelSpot[]>(() => dungeonId.value ? dungeonSystem.getTravelSpots(dungeonId.value) : []);
const openSpot = computed(() => {
  const id = dungeonSystem.travelMap.value?.spotId;
  return id ? spots.value.find((spot) => spot.room.id === id && spot.rooms.length > 1) ?? null : null;
});
const title = computed(() => openSpot.value ? openSpot.value.room.name : game.getDungeonName(dungeonId.value));

// The view: the largest box of the picture's shape that fits the screen. The picture never leaves it.
const rootRef = ref<HTMLElement | null>(null);
const screen = ref({ width: 0, height: 0 });
let observer: ResizeObserver | null = null;
const view = computed(() => {
  const { width, height } = screen.value;
  const scale = Math.min(width / mapWidth.value, height / mapHeight.value) || 0;
  return { width: mapWidth.value * scale, height: mapHeight.value * scale, scale };
});

// Set one frame after the view is first measured. Until then nothing glides: the spots would slide
// in from the corner they are placed at before the map knows its size.
const settled = ref(false);
watch(() => view.value.scale > 0, (measured) => {
  if (measured && !settled.value) requestAnimationFrame(() => requestAnimationFrame(() => { settled.value = true; }));
}, { immediate: true });

// The spot being walked to: the picture pushes in on it for a moment before the room appears.
const arrivingSpotId = ref<string | null>(null);

const spotCenter = (room: RoomInfo) => ({ x: (room.x + ROOM_SIZE / 2) * view.value.scale, y: (room.y + ROOM_SIZE / 2) * view.value.scale });

/** Where the picture sits in the view: pushed in on a spot, and held so it always covers the view. */
const transform = computed(() => {
  const arriving = arrivingSpotId.value ? spots.value.find((spot) => spot.room.id === arrivingSpotId.value) : null;
  const focus = openSpot.value ?? arriving;
  if (!focus) return { x: 0, y: 0, zoom: 1 };
  const zoom = openSpot.value ? Math.max(1, config.value?.map_zoom || 2.3) : ARRIVAL_ZOOM;
  const at = spotCenter(focus.room);
  const aimX = openSpot.value ? OPEN_SPOT_X : 0.5;
  const aimY = openSpot.value ? OPEN_SPOT_Y : 0.5;
  const { width, height } = view.value;
  return {
    x: Math.min(0, Math.max(width - zoom * width, aimX * width - zoom * at.x)),
    y: Math.min(0, Math.max(height - zoom * height, aimY * height - zoom * at.y)),
    zoom,
  };
});

// Where the picture is drawn right now. One set of numbers moves toward `transform`, and both the
// picture and every spot are placed from it each frame, so a label cannot drift off its place on
// the map while it zooms (two separate animations did).
const shown = reactive({ x: 0, y: 0, zoom: 1 });
watch(transform, (target) => {
  if (!settled.value) {
    Object.assign(shown, target);
    return;
  }
  gsap.to(shown, { x: target.x, y: target.y, zoom: target.zoom, duration: arrivingSpotId.value ? ARRIVAL_MS / 1000 : 0.45, ease: 'power2.inOut', overwrite: true });
}, { immediate: true });
// A resized window is not a zoom: the picture is simply drawn at its new place.
watch(() => view.value.scale, () => {
  gsap.killTweensOf(shown);
  Object.assign(shown, transform.value);
});

/** A spot's place on screen, under the picture as it is drawn right now. */
const spotPosition = (room: RoomInfo) => {
  const at = spotCenter(room);
  return { left: shown.x + shown.zoom * at.x + 'px', top: shown.y + shown.zoom * at.y + 'px' };
};

const platesTop = computed(() => {
  if (!openSpot.value) return '0px';
  const at = spotCenter(openSpot.value.room);
  return shown.y + shown.zoom * at.y + 'px';
});

/** Who is at a spot: in its own room or in a room it leads to. A road into another dungeon shows everyone who is there. */
function facesAt(spot: TravelSpot): Character[] {
  const seen = new Map<string, Character>();
  for (const room of [spot.room, ...spot.rooms]) {
    const people = room.dungeonId === dungeonId.value ? dungeonSystem.getCharactersAt(room.key) : dungeonSystem.getCharactersInDungeon(room.dungeonId);
    for (const character of people) seen.set(character.id, character);
  }
  return [...seen.values()];
}

/** The rooms a spot stands for: the ones it leads to, or itself. */
const placesOf = (spot: TravelSpot) => spot.rooms.length ? spot.rooms : [spot.room];
// Dimmed before they are merged: a fallback mark steps aside by how lit the others end up.
const dimmed = (hits: MarkHit[], shut: boolean) => dungeonSystem.mergeMarks(shut ? hits.map((hit) => ({ ...hit, dim: true })) : hits);

/** The marks of the place itself (its waiting events, what its encounters lead to), beside the spot's name. A road shows everything waiting in the dungeon it leads to. */
function roomMarksAt(spot: TravelSpot): MarkHit[] {
  const hits = placesOf(spot).flatMap((room) => room.dungeonId === dungeonId.value ? dungeonSystem.getRoomMarks(room.key) : dungeonSystem.getDungeonMarks(room.dungeonId));
  return dimmed(hits, !spot.room.open);
}

/** Everything marked at a spot, people included: what the filter goes by. */
function allMarksAt(spot: TravelSpot): MarkHit[] {
  const hits = placesOf(spot).flatMap((room) => room.dungeonId === dungeonId.value ? dungeonSystem.getPlaceMarks(room.key) : dungeonSystem.getDungeonMarks(room.dungeonId));
  return dimmed(hits, !spot.room.open);
}

// The mark kind the player is looking for: places without it step back. Null shows everything.
const filter = ref<string | null>(null);
/** The kinds on this map now, each with the number of places that carry it. */
const filterKinds = computed(() => {
  const counts = new Map<string, number>();
  for (const spot of spots.value) {
    for (const room of placesOf(spot)) {
      const hits = room.dungeonId === dungeonId.value ? dungeonSystem.getPlaceMarks(room.key) : dungeonSystem.getDungeonMarks(room.dungeonId);
      for (const hit of hits) counts.set(hit.id, (counts.get(hit.id) ?? 0) + 1);
    }
  }
  return dungeonSystem.mergeMarks([...counts.keys()].map((id) => ({ id, dim: false })), false).map((hit) => ({ id: hit.id, count: counts.get(hit.id) ?? 0, name: dungeonSystem.getMark(hit.id)?.name || hit.id }));
});
const isFilteredOut = (hits: MarkHit[]) => !!filter.value && !hits.some((hit) => hit.id === filter.value);
// a kind that is no longer on the map cannot stay the filter
watch(filterKinds, (kinds) => { if (filter.value && !kinds.some((kind) => kind.id === filter.value)) filter.value = null; });

const isLocked = (spot: TravelSpot) => !spot.room.open || (spot.rooms.length === 1 && !spot.rooms[0].open);

function close(): void {
  if (arrivingSpotId.value) return;
  dungeonSystem.closeTravelMap();
}

function zoomOut(): void {
  const state = dungeonSystem.travelMap.value;
  if (state && !arrivingSpotId.value) dungeonSystem.travelMap.value = { ...state, spotId: null };
}

/** The room a pick ends in, and the map closes: unless the travel is refused, which says why by itself. */
function arrive(room: RoomInfo): void {
  if (room.current) {
    dungeonSystem.closeTravelMap();
    return;
  }
  // the map covers the stage, so the room is swapped in one step and revealed already settled
  if (dungeonSystem.travel(room.key, true)) dungeonSystem.closeTravelMap();
}

function pickSpot(spot: TravelSpot): void {
  if (arrivingSpotId.value) return;
  const state = dungeonSystem.travelMap.value;
  if (!state) return;
  if (!spot.room.open) {
    if (spot.room.hint) game.showNotification(spot.room.hint);
    return;
  }
  if (spot.rooms.length > 1) {
    dungeonSystem.travelMap.value = { ...state, spotId: spot.room.id };
    return;
  }
  const target = spot.rooms[0] ?? spot.room;
  // A shut or refused room says so at once; the push-in is only for a travel that happens.
  if (target.current || !target.open || global.stillIdles) {
    arrive(target);
    return;
  }
  arrivingSpotId.value = spot.room.id;
  setTimeout(() => {
    arrivingSpotId.value = null;
    arrive(target);
  }, ARRIVAL_MS);
}

function pickPlate(room: RoomInfo): void {
  if (arrivingSpotId.value) return;
  arrive(room);
}

function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  event.stopPropagation();
  if (openSpot.value) zoomOut();
  else close();
}

onMounted(() => {
  if (rootRef.value) {
    // Measured now, before the first paint: the map is laid out in the frame it appears in.
    const box = rootRef.value.getBoundingClientRect();
    screen.value = { width: box.width, height: box.height };
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) screen.value = { width: entry.contentRect.width, height: entry.contentRect.height };
    });
    observer.observe(rootRef.value);
  }
  window.addEventListener('keydown', onKey, true);
});
onUnmounted(() => {
  gsap.killTweensOf(shown);
  observer?.disconnect();
  window.removeEventListener('keydown', onKey, true);
});

// A scene that starts under the map (a room event, a script) takes the screen back.
watch(() => dungeonSystem.currentSceneId.value, (sceneId) => {
  if (sceneId) dungeonSystem.closeTravelMap();
});

const closeLabel = computed(() => global.getString('travel_map.close'));
const wholeMapLabel = computed(() => global.getString('travel_map.whole_map'));
const filterHint = computed(() => global.getString('travel_map.filter_hint'));
</script>

<template>
  <div ref="rootRef" class="travel-map" :class="{ arriving: !!arrivingSpotId, settled }">
    <div class="travel-map-view" :class="{ zoomed: !!openSpot }"
      :style="{ width: view.width + 'px', height: view.height + 'px' }" @click.self="zoomOut">
      <img v-if="config?.image" class="travel-map-picture" draggable="false" :src="config.image"
        :style="{ transform: `translate(${shown.x}px, ${shown.y}px) scale(${shown.zoom})` }"
        @click="zoomOut" />

      <button v-for="spot in view.scale ? spots : []" :key="spot.room.id" type="button" class="travel-spot" :id="'travel-spot-' + spot.room.id"
        :class="{
          current: spot.current,
          locked: isLocked(spot),
          group: spot.rooms.length > 1,
          open: openSpot?.room.id === spot.room.id,
          away: (!!openSpot && openSpot.room.id !== spot.room.id) || (!!arrivingSpotId && arrivingSpotId !== spot.room.id),
          'filtered-out': isFilteredOut(allMarksAt(spot)),
        }" :style="spotPosition(spot.room)" @click.stop="pickSpot(spot)">
        <span v-if="facesAt(spot).length" class="travel-faces">
          <span v-for="character in facesAt(spot).slice(0, MAX_FACES)" :key="character.id" class="travel-face">
            <CharacterFace :character="character" :size="30" noWrapper staticFaceForce />
            <span v-if="dungeonSystem.getCharacterMarks(character).length" class="travel-face-marks">
              <MarkIcon v-for="hit in dimmed(dungeonSystem.getCharacterMarks(character), !spot.room.open)" :key="hit.id" :id="hit.id" :dim="hit.dim" :size="16" />
            </span>
          </span>
          <span v-if="facesAt(spot).length > MAX_FACES" class="travel-faces-more">+{{ facesAt(spot).length - MAX_FACES }}</span>
        </span>
        <span class="travel-spot-name">
          <i v-if="isLocked(spot)" class="pi pi-lock"></i>
          <MarkIcon v-for="hit in roomMarksAt(spot)" :key="hit.id" :id="hit.id" :dim="hit.dim" :size="18" />
          <span class="notranslate">{{ spot.room.name }}</span>
          <i v-if="spot.rooms.length > 1" class="pi pi-angle-right"></i>
        </span>
        <CustomComponentContainer :slot="SPOT_SLOT" :context="{ room: spot.room, rooms: spot.rooms }" />
      </button>

      <!-- the rooms of the open spot, as plates of their own pictures -->
      <Transition name="travel-plates">
        <div v-if="openSpot" :key="openSpot.room.id" class="travel-plates" :style="{ top: platesTop }">
          <button v-for="room in openSpot.rooms" :key="room.key" type="button" class="travel-plate" :id="'travel-plate-' + room.id"
            :class="{ current: room.current, locked: !room.open, 'filtered-out': isFilteredOut(dungeonSystem.getPlaceMarks(room.key)) }"
            @click.stop="pickPlate(room)">
            <img v-if="room.image" class="travel-plate-picture" draggable="false" :src="room.image" />
            <span v-else class="travel-plate-picture travel-plate-blank"><i class="pi" :class="room.open ? 'pi-image' : 'pi-lock'"></i></span>
            <span class="travel-plate-caption">
              <span v-if="dungeonSystem.getCharactersAt(room.key).length" class="travel-faces">
                <span v-for="character in dungeonSystem.getCharactersAt(room.key).slice(0, MAX_FACES)" :key="character.id" class="travel-face">
                  <CharacterFace :character="character" :size="26" noWrapper staticFaceForce />
                  <span v-if="dungeonSystem.getCharacterMarks(character).length" class="travel-face-marks">
                    <MarkIcon v-for="hit in dimmed(dungeonSystem.getCharacterMarks(character), !room.open)" :key="hit.id" :id="hit.id" :dim="hit.dim" :size="14" />
                  </span>
                </span>
              </span>
              <MarkIcon v-for="hit in dungeonSystem.getRoomMarks(room.key)" :key="hit.id" :id="hit.id" :dim="hit.dim" :size="18" />
              <span class="travel-plate-name notranslate">{{ room.name }}</span>
              <i v-if="!room.open" class="pi pi-lock"></i>
              <CustomComponentContainer :slot="SPOT_SLOT" :context="{ room, rooms: [] }" />
            </span>
          </button>
        </div>
      </Transition>
    </div>

    <div class="travel-map-head">
      <button v-if="openSpot" type="button" class="travel-map-button" id="travel-map-back" @click="zoomOut">
        <i class="pi pi-angle-left"></i>{{ wholeMapLabel }}
      </button>
      <span class="travel-map-title notranslate">{{ title }}</span>
      <!-- what the player is looking for: one kind at a time, places without it step back -->
      <span v-if="filterKinds.length" class="travel-map-filter">
        <button v-for="kind in filterKinds" :key="kind.id" type="button" class="travel-map-button travel-filter-chip" :id="'travel-filter-' + kind.id"
          :class="{ on: filter === kind.id }" :title="filterHint" @click="filter = filter === kind.id ? null : kind.id">
          <MarkIcon :id="kind.id" :size="18" /><span class="notranslate">{{ kind.name }}</span><span class="travel-filter-count">{{ kind.count }}</span>
        </button>
      </span>
      <CustomComponentContainer :slot="TOP_SLOT" :context="{ dungeonId }" />
      <button type="button" class="travel-map-button" id="travel-map-close" @click="close">
        <i class="pi pi-times"></i>{{ closeLabel }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.travel-map {
  position: absolute;
  inset: 0;
  /* Over the stage, under the journal and character sheet (100) and the UI tray (400): they open
     over the map, which simply stays where it is behind them. The text box is not drawn while the
     map is up, and the actor rail hides itself. */
  z-index: 50;
  display: grid;
  place-items: center;
  background: #080a0d;
  color: #fff;
  overflow: hidden;
  user-select: none;
}

.travel-map-view {
  position: relative;
  overflow: hidden;
}

.travel-map-picture {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  transform-origin: 0 0;
}

.travel-map-picture {
  transition: filter 0.3s ease;
}

.travel-map-view.zoomed .travel-map-picture {
  filter: brightness(0.72);
}

/* the push-in before an arrival ends in the dark */
.travel-map.arriving .travel-map-view {
  animation: travel-map-arrive 0.32s ease-in forwards;
}

@keyframes travel-map-arrive {
  to {
    opacity: 0.25;
  }
}

.travel-spot {
  position: absolute;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  animation: travel-spot-in 0.3s ease both;
}

@keyframes travel-spot-in {
  from {
    opacity: 0;
  }
}

/* a spot is placed from the same numbers as the picture every frame; only its fade is a transition */
.travel-spot {
  transition: opacity 0.25s ease;
}

.travel-spot.filtered-out,
.travel-plate.filtered-out {
  opacity: 0.3;
}

.travel-face {
  position: relative;
  display: flex;
  margin-left: -8px;
}

.travel-face:first-child {
  margin-left: 0;
}

.travel-face-marks {
  position: absolute;
  right: -5px;
  top: -6px;
  display: flex;
}

.travel-map-filter {
  display: flex;
  gap: 6px;
}

.travel-filter-chip.on {
  border-color: #f1d27a;
  background: #f1d27a;
  color: #1a1408;
}

.travel-filter-count {
  opacity: 0.75;
  font-size: 0.85em;
}

.travel-spot.away {
  opacity: 0;
  pointer-events: none;
}

.travel-spot-name {
  display: flex;
  align-items: center;
  gap: 0.35em;
  padding: 0.12em 0.8em;
  border: 1px solid rgba(255, 255, 255, 0.4);
  border-radius: 99em;
  background: rgba(13, 16, 20, 0.9);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.65);
  font-size: 0.95em;
  font-weight: 600;
  white-space: nowrap;
}

.travel-spot-name .pi {
  font-size: 0.8em;
}

.travel-spot:hover .travel-spot-name {
  border-color: #f1d27a;
  background: rgba(42, 34, 16, 0.94);
}

.travel-spot.current .travel-spot-name,
.travel-spot.open .travel-spot-name {
  border-color: #f1d27a;
  background: #f1d27a;
  color: #1a1408;
}

.travel-spot.locked .travel-spot-name {
  border-style: dashed;
  background: rgba(13, 16, 20, 0.7);
  color: #aab2bd;
  font-weight: 400;
}

.travel-faces {
  display: flex;
  align-items: center;
}

.travel-faces :deep(.character-face) {
  outline-color: #0d1014;
  background: #262b33;
}

.travel-faces-more {
  margin-left: 4px;
  font-size: 0.75em;
  text-shadow: 0 1px 4px #000;
}

.travel-plates {
  position: absolute;
  left: 0;
  right: 0;
  margin-top: 34px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 14px;
  padding: 0 24px;
  pointer-events: none;
}

.travel-plates-enter-active {
  transition: opacity 0.3s ease 0.3s, transform 0.3s ease 0.3s;
}

.travel-plates-leave-active {
  transition: opacity 0.12s ease;
}

.travel-plates-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.travel-plates-leave-to {
  opacity: 0;
}

.travel-plate {
  pointer-events: auto;
  width: min(230px, 26%);
  padding: 0;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-radius: 10px;
  overflow: hidden;
  background: rgba(18, 22, 27, 0.96);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.8);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.travel-plate:hover,
.travel-plate.current {
  border-color: #f1d27a;
}

.travel-plate.locked {
  border-style: dashed;
  opacity: 0.8;
}

.travel-plate.locked .travel-plate-picture {
  filter: grayscale(0.8) brightness(0.6);
}

.travel-plate-picture {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

.travel-plate-blank {
  display: grid;
  place-items: center;
  background: #1a1f27;
  color: #6b7480;
  font-size: 1.6em;
}

.travel-plate-caption {
  display: flex;
  align-items: center;
  gap: 0.45em;
  min-height: 2.5em;
  padding: 0.35em 0.65em;
  font-size: 0.9em;
  font-weight: 600;
}

.travel-plate.current .travel-plate-name {
  color: #f1d27a;
}

.travel-map-head {
  position: absolute;
  /* clear of the UI tray: its icon row along the top and the party down the left edge */
  left: calc(var(--ui-tray-reserved-left, 120px) + 16px);
  right: 12px;
  top: 54px;
  display: flex;
  align-items: center;
  gap: 10px;
  pointer-events: none;
}

.travel-map-head > * {
  pointer-events: auto;
}

.travel-map-title {
  margin-right: auto;
  padding-left: 4px;
  font-size: 1.35em;
  font-weight: 700;
  text-shadow: 0 2px 8px #000, 0 0 2px #000;
  pointer-events: none;
}

.travel-map-button {
  display: flex;
  align-items: center;
  gap: 0.4em;
  padding: 0.3em 0.9em;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 99em;
  background: rgba(26, 31, 39, 0.94);
  color: #fff;
  font: inherit;
  font-size: 0.9em;
  cursor: pointer;
}

.travel-map-button:hover {
  border-color: #f1d27a;
}
</style>
