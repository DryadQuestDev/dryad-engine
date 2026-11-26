<script setup lang="ts">
import { computed } from 'vue';
import { Game } from '../game';

/** One mark: its image from the Marks data, or a colored dot with its first letter. */
const props = defineProps<{
  id: string;
  dim?: boolean;
  /** Edge length in px. */
  size?: number;
}>();

const mark = computed(() => Game.getInstance().dungeonSystem.getMark(props.id));
const edge = computed(() => (props.size ?? 20) + 'px');
const letter = computed(() => (mark.value?.name || props.id).charAt(0).toUpperCase());
</script>

<template>
  <span class="mark-icon" :class="['mark-' + id, { dim }]" :title="mark?.name || id"
    :style="{ width: edge, height: edge, '--mark-color': mark?.color || '#f1d27a' }">
    <img v-if="mark?.image" :src="mark.image" draggable="false" alt="" />
    <span v-else class="mark-dot">{{ letter }}</span>
  </span>
</template>

<style scoped>
.mark-icon {
  flex: none;
  display: inline-grid;
  place-items: center;
  vertical-align: middle;
}

.mark-icon img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8));
}

.mark-dot {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background: var(--mark-color);
  color: #14110a;
  font-size: 0.62em;
  font-weight: 800;
  line-height: 1;
}

/* in sight, but what carries it is locked */
.mark-icon.dim {
  opacity: 0.45;
  filter: grayscale(0.7);
}
</style>
