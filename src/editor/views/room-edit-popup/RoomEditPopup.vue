<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import type { DungeonRoomObject } from '../../../schemas/dungeonRoomSchema';
import { formatTravelTarget, parseTravelTarget } from '../../../shared/utils/travelRooms';
import InputText from 'primevue/inputtext';
import InputNumber from 'primevue/inputnumber';
import Button from 'primevue/button';
import Select from 'primevue/select';
import FileInput from '../dform/FileInput.vue';

/**
 * The room fields this popup edits. Saving an existing room carries only the ones that changed, and a key
 * present with the value undefined means "remove it"; every other field of the room stays as it is.
 */
export type RoomPatch = { name?: string; image?: string; x?: number; y?: number; travel_to?: string[] };
export type NewRoom = RoomPatch & { id: string };

type Row = { key: number; dungeon: string; room: string };
type Option = { value: string; label: string; image: string; missing: boolean };

const props = defineProps<{
  /** The room to edit, or null to make a new one. */
  room: DungeonRoomObject | null;
  /** Where a new room was placed on the map. */
  position?: { x: number; y: number };
  /** Every room of this dungeon. */
  rooms: DungeonRoomObject[];
  /** Ids of the game's other dungeons. */
  dungeons: string[];
  currentDungeon: string;
  loadRooms: (dungeonId: string) => Promise<DungeonRoomObject[]>;
  /** Says what is wrong with a new room's id, or null when it can be used. */
  idError: (id: string) => string | null;
}>();

const emit = defineEmits<{
  (e: 'save', roomId: string, patch: RoomPatch): void;
  (e: 'create', room: NewRoom): void;
  (e: 'close'): void;
}>();

const draft = reactive({ id: '', name: '', image: '', x: 0, y: 0, rows: [] as Row[] });
const error = ref('');
const otherRooms = reactive<Record<string, DungeonRoomObject[]>>({});
let nextKey = 1;

const savedTargets = (room: DungeonRoomObject | null) => (Array.isArray(room?.travel_to) ? room.travel_to : [])
  .filter((entry) => !!entry).map((entry) => parseTravelTarget(entry, props.currentDungeon));

function loadDungeon(dungeon: string): void {
  if (!dungeon || otherRooms[dungeon]) return;
  props.loadRooms(dungeon).then((rooms) => { otherRooms[dungeon] = rooms; });
}

watch(() => props.room, (room) => {
  draft.id = '';
  draft.name = String(room?.name ?? '');
  draft.image = String(room?.image ?? '');
  draft.x = Math.round(Number(room?.x ?? props.position?.x ?? 0));
  draft.y = Math.round(Number(room?.y ?? props.position?.y ?? 0));
  draft.rows = savedTargets(room).map((target) => ({ key: nextKey++, ...target }));
  for (const row of draft.rows) loadDungeon(row.dungeon);
  error.value = '';
}, { immediate: true });

watch(() => draft.id, () => { error.value = ''; });

const selfId = computed(() => props.room?.id ?? draft.id.trim());

function dungeonOptions(row: Row): Option[] {
  const options: Option[] = [{ value: '', label: 'This dungeon', image: '', missing: false }];
  for (const id of props.dungeons) options.push({ value: id, label: id, image: '', missing: false });
  if (row.dungeon && !props.dungeons.includes(row.dungeon)) options.push({ value: row.dungeon, label: row.dungeon, image: '', missing: true });
  return options;
}

function roomOptions(row: Row): Option[] {
  const loaded = row.dungeon ? otherRooms[row.dungeon] : props.rooms;
  const options: Option[] = (loaded ?? []).filter((room) => row.dungeon || room.id !== selfId.value)
    .map((room) => ({ value: room.id, label: room.name || room.id, image: room.image || '', missing: false }));
  // a saved entry nothing matches stays in the list, so opening the popup never drops it
  if (row.room && !options.some((option) => option.value === row.room)) options.unshift({ value: row.room, label: row.room, image: '', missing: !!loaded });
  return options;
}

const pickedRoom = (row: Row): Option | undefined => roomOptions(row).find((option) => option.value === row.room);

function pickDungeon(row: Row, dungeon: string | null): void {
  row.dungeon = dungeon ?? '';
  row.room = '';
  loadDungeon(row.dungeon);
}

/** The rows as travel_to stores them: unfinished rows and repeats left out. */
function listTargets(rows: { dungeon: string; room: string }[]): string[] {
  const entries: string[] = [];
  for (const row of rows) {
    if (!row.room) continue;
    const entry = formatTravelTarget(row);
    if (!entries.includes(entry)) entries.push(entry);
  }
  return entries;
}

const leadsHint = computed(() => {
  const count = listTargets(draft.rows).length;
  if (count === 0) return 'Nothing listed: picking the spot enters this room.';
  if (count === 1) return 'One room: picking the spot goes straight there.';
  return 'Several rooms: the map zooms in on the spot and lists them.';
});

function saveChanges(): void {
  const now: Required<RoomPatch> = { name: draft.name.trim(), image: String(draft.image ?? '').trim(), x: Number(draft.x) || 0, y: Number(draft.y) || 0, travel_to: listTargets(draft.rows) };

  if (!props.room) {
    const id = draft.id.trim();
    error.value = props.idError(id) ?? '';
    if (error.value) return;
    const room: NewRoom = { id, x: now.x, y: now.y };
    if (now.name) room.name = now.name;
    if (now.image) room.image = now.image;
    if (now.travel_to.length) room.travel_to = now.travel_to;
    emit('create', room);
    emit('close');
    return;
  }

  const was: Required<RoomPatch> = { name: String(props.room.name ?? ''), image: String(props.room.image ?? ''), x: Number(props.room.x ?? 0), y: Number(props.room.y ?? 0), travel_to: listTargets(savedTargets(props.room)) };
  const patch: RoomPatch = {};
  if (now.name !== was.name) patch.name = now.name || undefined;
  if (now.image !== was.image) patch.image = now.image || undefined;
  if (now.x !== Math.round(was.x)) patch.x = now.x;
  if (now.y !== Math.round(was.y)) patch.y = now.y;
  if (JSON.stringify(now.travel_to) !== JSON.stringify(was.travel_to)) patch.travel_to = now.travel_to.length ? now.travel_to : undefined;
  emit('save', props.room.id, patch);
  emit('close');
}
</script>

<template>
  <div class="popup-overlay" @click="emit('close')">
    <div class="popup-content room-edit-popup" @click.stop>
      <h3 class="popup-title">{{ room ? 'Edit Room: ' + room.id : 'New Room' }}</h3>

      <div class="form-grid">
        <div v-if="!room" class="form-field form-field-full-width">
          <label for="room-id">ID</label>
          <InputText id="room-id" v-model="draft.id" class="w-full" placeholder="great_hall" autofocus
            @keydown.enter="saveChanges" />
          <small v-if="error" class="room-id-error">{{ error }}</small>
        </div>

        <div class="form-field form-field-full-width">
          <label for="room-name">Name</label>
          <InputText id="room-name" v-model="draft.name" class="w-full" placeholder="As the player reads it" />
        </div>

        <div class="form-field form-field-full-width">
          <FileInput v-model="draft.image" file-type="image" label="Picture" field-id="room-image" />
        </div>

        <div class="form-field form-field-full-width">
          <label>Leads to</label>
          <div v-for="(row, index) in draft.rows" :key="row.key" class="lead-row">
            <Select :modelValue="row.dungeon" :options="dungeonOptions(row)" optionLabel="label" optionValue="value"
              placeholder="This dungeon" class="lead-dungeon" @update:modelValue="(dungeon: string | null) => pickDungeon(row, dungeon)">
              <template #option="{ option }">
                <span :class="{ 'lead-missing': option.missing }">{{ option.label }}<template v-if="option.missing"> (not found)</template></span>
              </template>
            </Select>
            <Select v-model="row.room" :options="roomOptions(row)" optionLabel="label" optionValue="value"
              :filter="roomOptions(row).length > 8" placeholder="Pick a room" class="lead-room"
              :emptyMessage="row.dungeon ? 'This dungeon has no rooms' : 'No other rooms yet'">
              <template #value="{ value, placeholder }">
                <span v-if="value && pickedRoom(row)" class="lead-option">
                  <img v-if="pickedRoom(row)!.image" :src="pickedRoom(row)!.image" class="lead-plate" draggable="false" />
                  <span v-else class="lead-plate lead-plate-empty"></span>
                  <span class="lead-text" :class="{ 'lead-missing': pickedRoom(row)!.missing }">{{ pickedRoom(row)!.label }}<small>{{ value }}<template v-if="pickedRoom(row)!.missing"> · not found</template></small></span>
                </span>
                <span v-else class="lead-placeholder">{{ placeholder }}</span>
              </template>
              <template #option="{ option }">
                <span class="lead-option">
                  <img v-if="option.image" :src="option.image" class="lead-plate" draggable="false" loading="lazy" />
                  <span v-else class="lead-plate lead-plate-empty"></span>
                  <span class="lead-text" :class="{ 'lead-missing': option.missing }">{{ option.label }}<small>{{ option.value }}<template v-if="option.missing"> · not found</template></small></span>
                </span>
              </template>
            </Select>
            <Button icon="pi pi-times" text rounded severity="secondary" class="lead-remove" aria-label="Remove"
              @click="draft.rows.splice(index, 1)" />
          </div>
          <Button label="Add a room" icon="pi pi-plus" size="small" outlined class="lead-add"
            @click="draft.rows.push({ key: nextKey++, dungeon: '', room: '' })" />
          <small class="lead-hint">{{ leadsHint }}</small>
        </div>

        <div class="form-field">
          <label for="room-x">X</label>
          <InputNumber inputId="room-x" v-model="draft.x" class="w-full" />
        </div>
        <div class="form-field">
          <label for="room-y">Y</label>
          <InputNumber inputId="room-y" v-model="draft.y" class="w-full" />
        </div>
      </div>

      <div class="popup-actions">
        <Button label="Cancel" @click="emit('close')" class="p-button-secondary" />
        <Button :label="room ? 'Save' : 'Add Room'" @click="saveChanges" class="p-button-primary" />
      </div>
    </div>
  </div>
</template>

<style scoped src="../encounter-edit-popup/encounter-edit-popup.component.css"></style>
<style scoped>
.room-edit-popup {
  width: 560px;
}

.lead-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.lead-dungeon {
  flex: 0 0 170px;
  min-width: 0;
}

.lead-room {
  flex: 1 1 auto;
  min-width: 0;
}

.lead-remove {
  flex: none;
}

.lead-add {
  align-self: flex-start;
}

.lead-hint {
  margin-top: 8px;
  color: var(--editor-text-muted);
}

.lead-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.lead-plate {
  flex: none;
  width: 64px;
  height: 36px;
  object-fit: cover;
  border-radius: 3px;
  border: 1px solid var(--editor-border);
}

.lead-plate-empty {
  background: repeating-linear-gradient(45deg, var(--editor-surface-sunken), var(--editor-surface-sunken) 5px, transparent 5px, transparent 10px);
}

.lead-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.2;
}

.lead-text small {
  color: var(--editor-text-muted);
  font-family: var(--font-family-mono);
}

.lead-missing,
.room-id-error {
  color: var(--editor-fg-danger);
}

.lead-placeholder {
  color: var(--editor-text-muted);
}
</style>
