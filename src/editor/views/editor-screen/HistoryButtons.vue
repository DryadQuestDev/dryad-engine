<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import { Editor } from '../../editor';
import { Global } from '../../../global/global';
import type { HistoryEntry } from '../../editorHistory';

/** Back / Forward through the tabs, subtabs and dungeons visited, and the content editor's jumps. */
defineProps<{ size?: 'small' }>();

const editor = Editor.getInstance();
const global = Global.getInstance();
const history = editor.history;

/** Where an entry is: `Dungeons › Content › prologue`. */
function placeLabel(entry: HistoryEntry | null): string {
  if (!entry) return '';
  const tab = editor.getAllTabs().find(t => t.id === entry.main);
  const parts = [tab?.name ?? global.getString('tab.' + entry.main)];
  const sub = tab?.subtabs.find(s => s.id === entry.sub);
  if (sub && (tab?.subtabs.length ?? 0) > 1) parts.push(sub.name ?? global.getString('tab.' + entry.main + '.' + entry.sub));
  if (entry.dungeon) parts.push(entry.dungeon);
  return parts.join(' › ');
}

const backTip = computed(() => history.canBack.value ? `Back to ${placeLabel(history.peek(-1))} (Alt+←)` : 'Back (Alt+←)');
const forwardTip = computed(() => history.canForward.value ? `Forward to ${placeLabel(history.peek(1))} (Alt+→)` : 'Forward (Alt+→)');
</script>

<template>
  <Button icon="pi pi-arrow-left" text :size="size" class="history-button" aria-label="Back"
    :disabled="!history.canBack.value" v-tooltip.bottom="backTip" @click="history.back()" />
  <Button icon="pi pi-arrow-right" text :size="size" class="history-button" aria-label="Forward"
    :disabled="!history.canForward.value" v-tooltip.bottom="forwardTip" @click="history.forward()" />
</template>

<style scoped>
.history-button {
  flex-shrink: 0;
}
</style>
