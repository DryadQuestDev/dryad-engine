<script setup lang="ts">
import { ref, watch } from 'vue';
import { useSortable } from '@vueuse/integrations/useSortable';
import Button from 'primevue/button';
import DungeonRefInput from './DungeonRefInput.vue';
import type { DungeonRefKind } from '../../../utility/dungeonRef';

/**
 * A dungeonRoom[] / dungeonScene[] field: one row per entry, dragged to reorder, and an empty row at
 * the end that adds an entry once it names one. Stored as a list of what the single field stores.
 */
const props = defineProps<{
  modelValue: string[] | null | undefined;
  kind: DungeonRefKind;
  label?: string;
  tooltip?: string;
  fieldId?: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();

// A row keeps its key while the list changes, so a row half picked (a dungeon, no room yet) keeps its state.
type Row = { key: number; value: string | null };
let nextKey = 1;
const rows = ref<Row[]>([]);
const listContainer = ref<HTMLElement | null>(null);

const entries = () => rows.value.map((row) => row.value).filter((value): value is string => !!value);

watch(() => props.modelValue, (value) => {
  const list = Array.isArray(value) ? value.filter((entry) => typeof entry === 'string' && entry) : [];
  if (JSON.stringify(list) === JSON.stringify(entries())) return;
  rows.value = [...list.map((entry) => ({ key: nextKey++, value: entry })), { key: nextKey++, value: null }];
}, { immediate: true, deep: true });

watch(rows, () => {
  const list = entries();
  const current = Array.isArray(props.modelValue) ? props.modelValue : [];
  if (JSON.stringify(list) !== JSON.stringify(current)) emit('update:modelValue', list);
}, { deep: true });

/** Keep one empty row at the end to add from. */
function keepAddRow() {
  const last = rows.value[rows.value.length - 1];
  if (!last || last.value) rows.value.push({ key: nextKey++, value: null });
}

function update(index: number, value: string | null) {
  rows.value[index].value = value;
  keepAddRow();
}

function remove(index: number) {
  rows.value.splice(index, 1);
  keepAddRow();
}

const isAddRow = (index: number) => index === rows.value.length - 1 && !rows.value[index].value;

useSortable(listContainer, rows, { handle: '.drag-handle', animation: 150, filter: '.non-draggable-empty', preventOnFilter: false });
</script>

<template>
  <div class="dungeon-ref-list">
    <label v-if="label" class="dungeon-ref-list-label" :for="fieldId">{{ label }}</label>
    <div ref="listContainer" class="dungeon-ref-list-rows">
      <div v-for="(row, index) in rows" :key="row.key" class="dungeon-ref-list-row"
        :class="{ 'non-draggable-empty': isAddRow(index) }">
        <Button icon="pi pi-bars" text rounded class="drag-handle p-button-sm" aria-label="Drag to reorder"
          :disabled="isAddRow(index)" />
        <DungeonRefInput :modelValue="row.value" @update:modelValue="(value) => update(index, value)" :kind="kind"
          :field-id="index === 0 ? fieldId : undefined" class="dungeon-ref-list-input" />
        <Button icon="pi pi-trash" severity="danger" class="p-button-sm" aria-label="Remove Item"
          :disabled="isAddRow(index)" @click="remove(index)" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.dungeon-ref-list {
  width: 100%;
}

.dungeon-ref-list-label {
  display: block;
  margin-bottom: 0.5rem;
  font-weight: 500;
}

.dungeon-ref-list-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 5px;
}

.dungeon-ref-list-input {
  flex: 1 1 auto;
  min-width: 0;
}

.drag-handle {
  cursor: move;
}
</style>
