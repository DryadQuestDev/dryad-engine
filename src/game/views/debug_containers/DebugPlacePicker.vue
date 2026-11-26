<script setup lang="ts">
import { computed } from 'vue';
import Select from 'primevue/select';
import { Game } from '../../game';
import { panelOverlayClass } from '../../../editor/editorTheme';
import { scenesByRoom, type DungeonRefParts } from '../../../utility/dungeonRef';

/**
 * A place in the loaded game, picked part by part like the editor's dungeonRoom / dungeonScene
 * fields: a dropdown per part (dungeon, room, and for a scene the scene), each listing what the part
 * before it holds. One part per row, to fit the panel. Where the player is comes first, marked "(here)".
 */
const props = defineProps<{ modelValue: DungeonRefParts; kind: 'room' | 'scene' }>();
const emit = defineEmits<{ 'update:modelValue': [value: DungeonRefParts] }>();

type Option = { label: string; value: string };

const ds = Game.getInstance().dungeonSystem;

const hereFirst = (options: Option[], here: string | null | undefined) =>
  [...options.filter(option => option.value === here), ...options.filter(option => option.value !== here)];

const dungeonOptions = computed<Option[]>(() => {
  const here = ds.currentDungeonId.value;
  const ids = [...ds.dungeonLines.keys()].sort();
  return hereFirst(ids.map(id => ({ label: id === here ? `${id} (here)` : id, value: id })), here);
});

const hereRoom = computed(() => props.modelValue.dungeon === ds.currentDungeonId.value ? ds.currentRoomId.value : null);

const roomOptions = computed<Option[]>(() => {
  const rooms = props.modelValue.dungeon ? ds.dungeonRooms.get(props.modelValue.dungeon) : undefined;
  if (!rooms) return [];
  const options = [...rooms.values()].map(room => {
    const name = room.name && room.name !== room.id ? ` · ${room.name}` : '';
    return { label: `${room.id}${name}${room.id === hereRoom.value ? ' (here)' : ''}`, value: room.id };
  });
  return hereFirst(options, hereRoom.value);
});

const dungeonScenes = computed(() => {
  const lines = props.modelValue.dungeon ? ds.dungeonLines.get(props.modelValue.dungeon) : undefined;
  return lines ? scenesByRoom(lines.keys()) : new Map<string, string[]>();
});

function scenesOf(room: string | null): string[] {
  return room ? dungeonScenes.value.get(room) ?? [] : [];
}

const sceneOptions = computed<Option[]>(() => {
  const { dungeon, room } = props.modelValue;
  const lines = dungeon ? ds.dungeonLines.get(dungeon) : undefined;
  const playing = ds.currentSceneId.value;
  const here = playing && (ds.activeDungeonId.value ?? ds.currentDungeonId.value) === dungeon
    && playing.slice(1).split('.')[0] === room ? playing.slice(1).split('.')[1] : null;
  const options = scenesOf(room).map(scene => {
    const point = lines?.get(`#${room}.${scene}.1.1.1`)?.params?.story_point;
    const named = typeof point === 'string' && point.trim() ? ` · ${point.trim()}` : '';
    return { label: `${scene}${named}${scene === here ? ' (here)' : ''}`, value: scene };
  });
  return hereFirst(options, here);
});

function pickDungeon(value: string | null | undefined) {
  const dungeon = value || null;
  const rooms = dungeon ? ds.dungeonRooms.get(dungeon) : undefined;
  const room = props.modelValue.room && rooms?.has(props.modelValue.room) ? props.modelValue.room : null;
  const scenes = room && dungeon ? scenesByRoom(ds.dungeonLines.get(dungeon)?.keys() ?? []).get(room) ?? [] : [];
  const scene = props.modelValue.scene && scenes.includes(props.modelValue.scene) ? props.modelValue.scene : null;
  emit('update:modelValue', { dungeon, room, scene });
}

function pickRoom(value: string | null | undefined) {
  const room = value || null;
  const scene = props.modelValue.scene && scenesOf(room).includes(props.modelValue.scene) ? props.modelValue.scene : null;
  emit('update:modelValue', { ...props.modelValue, room, scene });
}

function pickScene(value: string | null | undefined) {
  emit('update:modelValue', { ...props.modelValue, scene: value || null });
}
</script>

<template>
  <div class="place-picker">
    <span class="place-caption">Dungeon</span>
    <Select :modelValue="modelValue.dungeon" @update:modelValue="pickDungeon" :options="dungeonOptions"
      optionLabel="label" optionValue="value" placeholder="Pick a dungeon" filter :resetFilterOnHide="true"
      :overlayClass="panelOverlayClass" class="place-part" />
    <span class="place-caption">Room</span>
    <Select :modelValue="modelValue.room" @update:modelValue="pickRoom" :options="roomOptions" optionLabel="label"
      optionValue="value" placeholder="Pick a room" filter :resetFilterOnHide="true"
      :emptyMessage="modelValue.dungeon ? 'This dungeon has no rooms' : 'Pick a dungeon first'"
      :overlayClass="panelOverlayClass" class="place-part" />
    <template v-if="kind === 'scene'">
      <span class="place-caption">Scene</span>
      <Select :modelValue="modelValue.scene" @update:modelValue="pickScene" :options="sceneOptions" optionLabel="label"
        optionValue="value" placeholder="Pick a scene" filter :resetFilterOnHide="true"
        :emptyMessage="modelValue.room ? 'This room has no scenes' : 'Pick a room first'"
        :overlayClass="panelOverlayClass" class="place-part" />
    </template>
  </div>
</template>

<style scoped>
.place-picker {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 0.35rem 0.5rem;
}

.place-caption {
  font-size: 0.78rem;
  font-weight: 600;
  opacity: 0.7;
}

.place-part {
  width: 100%;
  min-width: 0;
}
</style>
