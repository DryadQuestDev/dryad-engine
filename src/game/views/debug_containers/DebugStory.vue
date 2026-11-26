<script setup lang="ts">
import { computed, ref } from 'vue';
import { useStorage } from '@vueuse/core';
import { Game } from '../../game';
import { backToEditor, listStoryPoints, playStoryPoint, type StoryPoint } from '../../utils/devPlaytest';

type Group = { name: string; points: StoryPoint[] };

const game = Game.getInstance();
const filter = ref('');
// The point last played, per game, so the list shows where the playtest came from.
const lastPlayed = useStorage<Record<string, string>>('debug-story-last', {});

const pointKey = (point: StoryPoint) => `${point.dungeonId}|${point.id}`;

const points = computed(() => listStoryPoints());

const groups = computed<Group[]>(() => {
  const words = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const out: Group[] = [];
  for (const point of points.value) {
    const text = `${point.group} ${point.name} ${point.dungeonId} ${point.id}`.toLowerCase();
    if (!words.every(word => text.includes(word))) continue;
    const last = out[out.length - 1];
    if (last && last.name === point.group) last.points.push(point);
    else out.push({ name: point.group, points: [point] });
  }
  return out;
});

const shown = computed(() => groups.value.reduce((count, group) => count + group.points.length, 0));

/** `#room.scene.1.1.1` as the author wrote it: `#scene`, with the room when the dungeon has several. */
function sceneLabel(point: StoryPoint): string {
  const [room, scene] = point.id.slice(1).split('.');
  const rooms = game.dungeonSystem.dungeonRooms.get(point.dungeonId);
  return rooms && rooms.size > 1 ? `${room} › #${scene}` : `#${scene}`;
}

function play(point: StoryPoint) {
  lastPlayed.value = { ...lastPlayed.value, [game.coreSystem.gameId]: pointKey(point) };
  playStoryPoint(point);
}

function openInEditor(point: StoryPoint) {
  backToEditor({ sceneId: point.id, dungeonId: point.dungeonId });
}
</script>

<template>
  <div class="debug-story">
    <div v-if="!points.length" class="story-empty">
      <strong>No story points yet.</strong>
      <span>Name a scene in its header to list it here:</span>
      <code>#scene{story_point: "Chapter 1 / The gate", story_setup: {flag: "met_guard = 1"}}</code>
      <span>Play starts a new game, runs the setup, then plays the scene.</span>
    </div>

    <template v-else>
      <div class="story-head">
        <input v-model="filter" class="story-filter" type="search" placeholder="Filter" spellcheck="false" />
        <span class="story-count">{{ shown === points.length ? points.length : `${shown} of ${points.length}` }}</span>
      </div>

      <div v-if="!shown" class="story-none">Nothing matches.</div>

      <section v-for="group in groups" :key="group.name" class="story-group">
        <h4 v-if="group.name" class="story-group-name">{{ group.name }}</h4>
        <div v-for="point in group.points" :key="pointKey(point)" class="story-point"
          :class="{ 'story-point--last': lastPlayed[game.coreSystem.gameId] === pointKey(point) }">
          <div class="story-body">
            <div class="story-name">{{ point.name }}</div>
            <div class="story-place"><code>{{ point.dungeonId }} › {{ sceneLabel(point) }}</code></div>
            <div v-if="point.setup" class="story-setup" :title="point.setup"><code>{{ point.setup }}</code></div>
          </div>
          <button type="button" class="story-play" @click="play(point)"
            v-tooltip.left="'Start a new game, set this scene\'s state, then play it'">
            <i class="pi pi-play" />
            <span>Play</span>
          </button>
          <button type="button" class="story-edit" @click="openInEditor(point)"
            v-tooltip.left="'Open this scene in the editor\'s Content tab'">
            <i class="pi pi-pencil" />
          </button>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.debug-story {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  font-size: 0.875rem;
}

.story-empty {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.5rem;
  background: var(--editor-surface-sunken);
  border: 1px solid var(--dp-border);
  border-radius: 4px;
}

.story-empty code {
  font-size: 0.78rem;
  overflow-wrap: anywhere;
}

.story-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.story-filter {
  flex: 1;
  min-width: 0;
  padding: 0.3rem 0.5rem;
  font: inherit;
  color: inherit;
  background: var(--dp-control);
  border: 1px solid var(--dp-border);
  border-radius: 4px;
}

.story-count,
.story-none {
  font-size: 0.8rem;
  opacity: 0.7;
  white-space: nowrap;
}

.story-group {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.story-group-name {
  margin: 0.35rem 0 0;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  opacity: 0.7;
}

.story-point {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.4rem 0.5rem;
  border: 1px solid var(--dp-border);
  border-left: 4px solid var(--dp-border);
  border-radius: 4px;
  background: var(--dp-control);
}

.story-point--last {
  border-left-color: #3c9a5f;
}

.story-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
}

.story-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.story-place,
.story-setup {
  font-size: 0.75rem;
  opacity: 0.75;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.story-play,
.story-edit {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.3rem 0.55rem;
  font: inherit;
  font-size: 0.8rem;
  font-weight: 600;
  color: inherit;
  background: var(--editor-surface-sunken);
  border: 1px solid var(--dp-border);
  border-radius: 4px;
  cursor: pointer;
}

.story-play {
  color: #fff;
  background: #3c9a5f;
  border-color: #3c9a5f;
}

.story-play:hover {
  filter: brightness(1.1);
}

.story-edit:hover {
  border-color: currentColor;
}
</style>
