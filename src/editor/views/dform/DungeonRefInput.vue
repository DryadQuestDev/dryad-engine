<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Select from 'primevue/select';
import InputText from 'primevue/inputtext';
import Button from 'primevue/button';
import { Editor } from '../../editor';
import { formatDungeonRef, parseDungeonRef, type DungeonRefKind, type DungeonRefParts } from '../../../utility/dungeonRef';

/**
 * A dungeonRoom / dungeonScene field: a dropdown per part (dungeon, room, and for a scene the
 * scene) joined by dots, or one text input for what the lists cannot offer (a shadow dungeon, an
 * &anchor). It opens as text when its value names something the lists do not have.
 */
const props = defineProps<{
  modelValue: string | null | undefined;
  kind: DungeonRefKind;
  label?: string;
  tooltip?: string;
  fieldId?: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string | null] }>();

const editor = Editor.getInstance();
const index = editor.dungeonRefs;
// On a dungeon's own tabs an unset dungeon means that dungeon.
const contextDungeon = editor.requiresDungeon ? editor.selectedDungeon : null;
// A game being created has no dungeons yet: the open game's would be the wrong lists.
const noLists = editor.create === 'game';

const mode = ref<'pick' | 'text'>('pick');
// Until the lists are read the value shows as plain text: whether it opens as dropdowns depends on them.
const ready = ref(false);
const dungeon = ref<string | null>(null);
const room = ref<string | null>(null);
const scene = ref<string | null>(null);
const text = ref('');
const dungeonIds = ref<string[]>([]);
const roomIds = ref<string[]>([]);
const sceneIds = ref<string[]>([]);

// The value this field last emitted or was given: a prop coming back equal to it is not a new value.
let current: string | null = props.modelValue || null;
let generation = 0;

const sourceDungeon = () => dungeon.value ?? contextDungeon;
const parts = (): DungeonRefParts => ({ dungeon: dungeon.value, room: room.value, scene: scene.value });

type Option = { label: string; value: string };
/** The ids as options, plus the picked one when the list lacks it, marked so it can be replaced. */
function options(ids: string[], picked: string | null): Option[] {
  const list = ids.map((id) => ({ label: id, value: id }));
  if (picked && !ids.includes(picked)) list.unshift({ label: `${picked} (missing)`, value: picked });
  return list;
}
const dungeonOptions = computed(() => options(dungeonIds.value, dungeon.value));
const roomOptions = computed(() => options(roomIds.value, room.value));
const sceneOptions = computed(() => options(sceneIds.value, scene.value));

// A value the dropdowns cannot show at all (too many parts): said under them while it is kept.
const unshown = computed(() => {
  const value = props.modelValue || '';
  return mode.value === 'pick' && !!value && formatDungeonRef(parts(), props.kind) !== value ? value : '';
});

async function loadRooms() {
  const source = sourceDungeon();
  const ids = source ? await index.getRooms(source) : [];
  if (source === sourceDungeon()) roomIds.value = ids;
}

async function loadScenes() {
  const source = sourceDungeon();
  const roomId = room.value;
  const ids = props.kind === 'scene' && source && roomId ? await index.getScenes(source, roomId) : [];
  if (source === sourceDungeon() && roomId === room.value) sceneIds.value = ids;
}

/** Whether the lists hold every part the reference names. */
async function isListed(named: DungeonRefParts): Promise<boolean> {
  if (named.dungeon && !dungeonIds.value.includes(named.dungeon)) return false;
  const source = named.dungeon ?? contextDungeon;
  if (!source || !named.room || !(await index.getRooms(source)).includes(named.room)) return false;
  return props.kind === 'room' || (!!named.scene && (await index.getScenes(source, named.room)).includes(named.scene));
}

async function show(value: string | null) {
  const gen = ++generation;
  text.value = value ?? '';
  if (noLists) {
    mode.value = 'text';
    ready.value = true;
    return;
  }
  const ids = await index.getDungeonIds();
  if (gen !== generation) return;
  dungeonIds.value = ids;
  const named = value ? parseDungeonRef(value, props.kind) : null;
  const listed = !value || (!!named && await isListed(named));
  if (gen !== generation) return;
  dungeon.value = named?.dungeon ?? null;
  room.value = named?.room ?? null;
  scene.value = named?.scene ?? null;
  mode.value = listed ? 'pick' : 'text';
  await loadRooms();
  await loadScenes();
  if (gen === generation) ready.value = true;
}

function commit(value: string | null) {
  current = value;
  emit('update:modelValue', value);
}

async function pickDungeon(value: string | null | undefined) {
  dungeon.value = value || null;
  await loadRooms();
  if (room.value && !roomIds.value.includes(room.value)) room.value = null;
  await loadScenes();
  if (scene.value && !sceneIds.value.includes(scene.value)) scene.value = null;
  commit(formatDungeonRef(parts(), props.kind) || null);
}

async function pickRoom(value: string | null | undefined) {
  room.value = value || null;
  await loadScenes();
  if (scene.value && !sceneIds.value.includes(scene.value)) scene.value = null;
  commit(formatDungeonRef(parts(), props.kind) || null);
}

function pickScene(value: string | null | undefined) {
  scene.value = value || null;
  commit(formatDungeonRef(parts(), props.kind) || null);
}

function typeText(value: string | undefined) {
  text.value = value ?? '';
  commit(text.value || null);
}

async function toggleMode() {
  if (mode.value === 'pick') {
    text.value = props.modelValue ?? '';
    mode.value = 'text';
    return;
  }
  // Back to the lists: they show what the text names, parts they lack marked as missing.
  const named = text.value ? parseDungeonRef(text.value, props.kind) : null;
  dungeon.value = named?.dungeon ?? null;
  room.value = named?.room ?? null;
  scene.value = named?.scene ?? null;
  mode.value = 'pick';
  await loadRooms();
  await loadScenes();
}

watch(() => props.modelValue, (value) => {
  const next = value || null;
  if (next === current) return;
  current = next;
  show(next);
});

onMounted(() => show(current));
</script>

<template>
  <div class="dungeon-ref" v-tooltip.left="tooltip">
    <label v-if="label" class="dungeon-ref-label" :for="fieldId">{{ label }}</label>
    <div class="dungeon-ref-box">
      <InputText v-if="!ready" :modelValue="text" readonly class="dungeon-ref-text" />
      <template v-else-if="mode === 'pick'">
        <Select :inputId="fieldId" :modelValue="dungeon" @update:modelValue="pickDungeon" :options="dungeonOptions"
          optionLabel="label" optionValue="value" :placeholder="contextDungeon ? 'this dungeon' : 'dungeon'" filter
          showClear :resetFilterOnHide="true" class="dungeon-ref-part" />
        <span class="dungeon-ref-dot">.</span>
        <Select :modelValue="room" @update:modelValue="pickRoom" :options="roomOptions" optionLabel="label"
          optionValue="value" placeholder="room" filter showClear :resetFilterOnHide="true"
          :emptyMessage="sourceDungeon() ? 'This dungeon has no rooms' : 'Pick a dungeon first'"
          class="dungeon-ref-part" />
        <template v-if="kind === 'scene'">
          <span class="dungeon-ref-dot">.</span>
          <Select :modelValue="scene" @update:modelValue="pickScene" :options="sceneOptions" optionLabel="label"
            optionValue="value" placeholder="scene" filter showClear :resetFilterOnHide="true"
            :emptyMessage="room ? 'This room has no scenes' : 'Pick a room first'" class="dungeon-ref-part" />
        </template>
      </template>
      <InputText v-else :id="fieldId" :modelValue="text" @update:modelValue="typeText" class="dungeon-ref-text"
        :placeholder="kind === 'room' ? 'dungeon.room' : 'dungeon.room.scene'" />
      <Button v-if="!noLists" :icon="mode === 'pick' ? 'pi pi-pencil' : 'pi pi-list'" text rounded severity="secondary"
        size="small" :disabled="!ready" class="dungeon-ref-toggle" :aria-label="mode === 'pick' ? 'Type the reference' : 'Pick from lists'"
        v-tooltip.top="mode === 'pick' ? 'Type the reference' : 'Pick from lists'" @click="toggleMode" />
    </div>
    <div v-if="unshown" class="dungeon-ref-unshown">Kept as typed: {{ unshown }}</div>
  </div>
</template>

<style scoped>
.dungeon-ref {
  position: relative;
  width: 100%;
}

.dungeon-ref-label {
  position: absolute;
  top: 0;
  left: 0.6rem;
  z-index: 1;
  transform: translateY(-50%);
  padding: 0 0.25rem;
  background: var(--editor-surface);
  color: var(--p-floatlabel-color, var(--editor-text-muted));
  font-size: var(--p-floatlabel-active-font-size, 0.75rem);
  line-height: 1;
  pointer-events: none;
}

.dungeon-ref:focus-within .dungeon-ref-label {
  color: var(--p-floatlabel-focus-color, var(--p-primary-color));
}

.dungeon-ref-box {
  display: flex;
  align-items: center;
  gap: 0.15rem;
  min-height: 2.5rem;
  padding: 0 0.15rem;
  border: 1px solid var(--p-inputtext-border-color, var(--editor-border-strong));
  border-radius: var(--p-inputtext-border-radius, var(--p-border-radius, 6px));
  background: var(--p-inputtext-background, var(--editor-surface));
  transition: border-color 0.2s;
}

.dungeon-ref-box:hover {
  border-color: var(--p-inputtext-hover-border-color, var(--editor-border-strong));
}

.dungeon-ref-box:focus-within {
  border-color: var(--p-inputtext-focus-border-color, var(--p-primary-color));
}

.dungeon-ref-part {
  flex: 1 1 0;
  min-width: 0;
}

.dungeon-ref-box :deep(.p-select),
.dungeon-ref-box :deep(.p-inputtext) {
  border: none;
  box-shadow: none;
  background: transparent;
}

.dungeon-ref-text {
  flex: 1 1 auto;
  min-width: 0;
}

.dungeon-ref-dot {
  flex: none;
  color: var(--editor-text-muted);
  font-weight: 600;
}

.dungeon-ref-toggle {
  flex: none;
}

.dungeon-ref-unshown {
  margin-top: 0.25rem;
  color: var(--editor-fg-warning);
  font-size: 0.8rem;
  word-break: break-all;
}
</style>
