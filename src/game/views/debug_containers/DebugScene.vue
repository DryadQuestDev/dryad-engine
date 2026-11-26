<script setup lang="ts">
import { computed, ref } from 'vue';
import { Game } from '../../game';
import DebugPlacePicker from './DebugPlacePicker.vue';
import { playSceneNow } from '../../utils/devPlaytest';
import type { DungeonRefParts } from '../../../utility/dungeonRef';
import type { DevChoice, DevChoiceKind } from '../../systems/dungeonSystem';
import type { ConditionExplanation, ConditionGroup } from '../../systems/logicSystem';
import DebugClauses from './DebugClauses.vue';
import MarkIcon from '../MarkIcon.vue';
import type { MarkHit, MarkReason } from '../../systems/contentGraph';

type ChoiceState = 'shown' | 'hidden' | 'greyed' | 'error';

type ChoiceRow = DevChoice & {
  state: ChoiceState;
  groups: ConditionGroup[];
  note: string | null;
  marks: MarkReason[];
};

/** Something on screen that carries marks: an encounter, or a room's own (its circle, or this room's menu). */
type MarkEntry = { key: string; label: string; where: string; shown: MarkHit[]; reasons: MarkReason[]; first: boolean };

const game = Game.getInstance();
const ds = game.dungeonSystem;

const STATE_LABEL: Record<ChoiceState, string> = {
  shown: 'Shown',
  hidden: 'Hidden',
  greyed: 'Greyed out',
  error: 'Error',
};

const KIND_TIP: Record<DevChoiceKind, string> = {
  '~': 'Branch choice',
  '>': 'Inline choice',
  '!': 'Encounter choice',
  menu: 'From a {choices} menu',
};

const sceneId = computed(() => ds.currentSceneId.value);

// A scene to play now, starting in the player's dungeon and room.
const target = ref<DungeonRefParts>({
  dungeon: ds.activeDungeonId.value ?? ds.currentDungeonId.value ?? null,
  room: ds.currentSceneId.value ? ds.activeRoomId.value : ds.currentRoomId.value,
  scene: null,
});

function playTarget() {
  const { dungeon, room, scene } = target.value;
  if (dungeon && room && scene) playSceneNow(dungeon, room, scene);
}
const place = computed(() => [ds.currentDungeonId.value, ds.currentRoomId.value].filter(Boolean).join(' › '));

function readFlag(read: () => boolean): boolean | null {
  try {
    return read();
  } catch {
    return null;
  }
}

function inReplayLock(row: DevChoice): boolean {
  return !!game.getState('replay_mode') && !game.getState('replay_mode_unlock_choices')
    && !ds.usedDungeonData.value.visitedChoices.has(row.id);
}

// The chip comes from the choice itself, as the choice list reads it; the clauses say why.
// A group that throws is not read through the real computed, which would throw and report again.
function rowState(row: DevChoice, visibility: ConditionExplanation, availability: ConditionExplanation): { state: ChoiceState; note: string | null } {
  if (visibility.throws) return { state: 'error', note: null };
  const visible = readFlag(() => row.choice.isChoiceVisible());
  if (visible === null) return { state: 'error', note: null };
  if (!visible) return { state: 'hidden', note: visibility.pass ? 'Hidden by an action on the choice' : null };
  if (availability.throws) return { state: 'error', note: null };
  const available = readFlag(() => row.choice.isChoiceAvailable());
  if (available === null) return { state: 'error', note: null };
  if (!available) {
    if (!availability.pass) return { state: 'greyed', note: null };
    return { state: 'greyed', note: inReplayLock(row) ? 'Locked in replay' : 'Greyed out by an action on the choice' };
  }
  return { state: 'shown', note: null };
}

const rows = computed<ChoiceRow[]>(() => ds.getDevChoices().map(row => {
  const visibility = game.logicSystem.explainCondition(row.choice.params, false);
  const availability = game.logicSystem.explainCondition(row.choice.params, true);
  const marks: MarkReason[] = [];
  const dungeonId = ds.activeDungeonId.value || ds.currentDungeonId.value;
  if (dungeonId) ds.contentGraph.choiceMarks(dungeonId, row.id, marks);
  return { ...row, ...rowState(row, visibility, availability), groups: [...visibility.groups, ...availability.groups], marks };
}));

// Why each mark on the map shows: every encounter of the dungeon that carries one, and every room's
// own (events, description choices). The selected encounter and the room the player is in come first.
const markEntries = computed<MarkEntry[]>(() => {
  const dungeon = ds.currentDungeon.value;
  if (!dungeon || ds.currentSceneId.value) return [];
  const here = ds.currentRoom.value;
  const selected = ds.selectedEncounter.value;
  const entries: MarkEntry[] = [];
  for (const encounter of dungeon.encounters.values()) {
    if (encounter.id.endsWith('.description') || !encounter.getVisibilityState()) continue;
    const reasons: MarkReason[] = [];
    const shown = ds.contentGraph.encounterMarks(dungeon.id, encounter.id, reasons);
    if (!reasons.length) continue;
    const room = encounter.id.split('.')[0];
    entries.push({ key: encounter.id, label: encounter.title || encounter.id, where: room, shown, reasons, first: encounter === selected || room === here?.id });
  }
  for (const room of dungeon.rooms.values()) {
    const reasons: MarkReason[] = [];
    const shown = ds.contentGraph.roomOwnMarks(dungeon.id, room.id, reasons);
    if (!reasons.length) continue;
    const isHere = room === here;
    entries.push({ key: 'room:' + room.id, label: isHere ? 'This room (shown on its menu)' : `Room ${room.id} (its circle)`, where: room.id, shown, reasons, first: isHere });
  }
  return entries.sort((a, b) => Number(b.key === selected?.id) - Number(a.key === selected?.id) || Number(b.first) - Number(a.first));
});

const kindName = (id: string) => ds.getMark(id)?.name || id;
/** A choice's label as written, for "as it opens …". */
const choiceLabel = (id: string) => ds.dungeonLines.get(ds.activeDungeonId.value || ds.currentDungeonId.value || '')?.get(id)?.val || id;
/** A reason whose kind the spot does not show: another mark there won (fallback), or the kind is off. */
const stepsAside = (entry: MarkEntry, reason: MarkReason) => !entry.shown.some(hit => hit.id === reason.id);

const hiddenCount = computed(() => rows.value.filter(r => r.state === 'hidden').length);
const greyedCount = computed(() => rows.value.filter(r => r.state === 'greyed').length);
const errorCount = computed(() => rows.value.filter(r => r.state === 'error').length);
</script>

<template>
  <div class="debug-scene">
    <div class="scene-play">
      <DebugPlacePicker v-model="target" kind="scene" />
      <button type="button" class="scene-play-button" :disabled="!target.scene" @click="playTarget"
        v-tooltip.left="'Play this scene now, on the state the game is in'">
        <i class="pi pi-play" />
        <span>Play</span>
      </button>
    </div>

    <div class="scene-header">
      <code v-if="sceneId" class="scene-id">{{ sceneId }}</code>
      <div v-else class="scene-none">
        <strong>Not in a scene</strong>
        <code v-if="place" class="scene-place">{{ place }}</code>
      </div>
      <div v-if="rows.length" class="scene-summary">
        <span>{{ rows.length }} {{ rows.length === 1 ? 'choice' : 'choices' }}</span>
        <span v-if="hiddenCount" class="summary-hidden">{{ hiddenCount }} hidden</span>
        <span v-if="greyedCount" class="summary-greyed">{{ greyedCount }} greyed out</span>
        <span v-if="errorCount" class="summary-hidden">{{ errorCount }} {{ errorCount === 1 ? 'error' : 'errors' }}</span>
      </div>
    </div>

    <div v-if="!rows.length" class="scene-empty">No choices.</div>

    <div v-for="row in rows" :key="row.id" class="scene-choice" :class="`state-${row.state}`">
      <div class="choice-top">
        <span class="choice-state">{{ STATE_LABEL[row.state] }}</span>
        <span class="choice-label">{{ row.label || row.id }}</span>
        <span class="choice-kind" v-tooltip.left="KIND_TIP[row.kind]">{{ row.kind }}</span>
      </div>

      <DebugClauses v-if="row.groups.length" :groups="row.groups" />

      <div v-if="row.note" class="choice-note">{{ row.note }}</div>

      <div v-for="(reason, i) in row.marks" :key="i" class="mark-reason">
        <MarkIcon :id="reason.id" :dim="reason.dim" :size="14" />
        <span>{{ kindName(reason.id) }}</span>
        <template v-if="reason.log">← <code>{{ reason.log }}</code> at <code>{{ reason.at }}</code></template>
        <template v-else-if="reason.action">← <code>{{ reason.action }}</code> at <code>{{ reason.at }}</code></template>
        <template v-else>, its own mark</template>
        <template v-if="reason.opens">, as it opens “{{ choiceLabel(reason.opens) }}”</template>
      </div>
    </div>

    <div v-if="markEntries.length" class="marks-section">
      <div class="marks-title">Marks on the map, and why</div>
      <div v-for="entry in markEntries" :key="entry.key" class="mark-entry" :class="{ first: entry.first }">
        <div class="mark-entry-top">
          <MarkIcon v-for="hit in entry.shown" :key="hit.id" :id="hit.id" :dim="hit.dim" :size="16" />
          <span class="mark-entry-label">{{ entry.label }}</span>
          <code class="mark-entry-where">{{ entry.where }}</code>
        </div>
        <div v-for="(reason, i) in entry.reasons" :key="i" class="mark-reason" :class="{ aside: stepsAside(entry, reason) }">
          <span>{{ kindName(reason.id) }}{{ reason.dim ? ' (dim)' : '' }}</span>
          <template v-if="reason.log">← <code>{{ reason.log }}</code> at <code>{{ reason.at }}</code></template>
          <template v-else-if="reason.action">← <code>{{ reason.action }}</code> at <code>{{ reason.at }}</code></template>
          <template v-else>, own mark at <code>{{ reason.at }}</code></template>
          <template v-if="reason.via && reason.via !== reason.at">via <code>{{ reason.via }}</code></template>
          <span v-if="stepsAside(entry, reason)" class="mark-aside">steps aside</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.debug-scene {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  font-size: 0.875rem;
  --scene-hidden: #d9534f;
  --scene-greyed: #c98a00;
  --scene-shown: #3c9a5f;
}

.scene-play {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.5rem;
  border: 1px solid var(--dp-border);
  border-radius: 4px;
}

.scene-play-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  padding: 0.35rem 0.6rem;
  font: inherit;
  font-size: 0.8rem;
  font-weight: 600;
  color: #fff;
  background: var(--scene-shown);
  border: 1px solid var(--scene-shown);
  border-radius: 4px;
  cursor: pointer;
}

.scene-play-button:hover:not(:disabled) {
  filter: brightness(1.1);
}

.scene-play-button:disabled {
  opacity: 0.45;
  cursor: default;
}

.scene-header {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.5rem;
  background: var(--editor-surface-sunken);
  border: 1px solid var(--dp-border);
  border-radius: 4px;
}

.scene-id,
.scene-place {
  font-size: 0.8rem;
  overflow-wrap: anywhere;
}

.scene-none {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.4rem;
}

.scene-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  font-size: 0.8rem;
  opacity: 0.85;
}

.summary-hidden {
  color: var(--scene-hidden);
  font-weight: 700;
}

.summary-greyed {
  color: var(--scene-greyed);
  font-weight: 600;
}

.scene-empty {
  padding: 0.5rem 0;
  opacity: 0.7;
}

.scene-choice {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding: 0.45rem 0.5rem;
  border: 1px solid var(--dp-border);
  border-left: 4px solid var(--dp-border);
  border-radius: 4px;
  background: var(--dp-control);
}

.scene-choice.state-hidden,
.scene-choice.state-error {
  border-color: var(--scene-hidden);
  background: color-mix(in srgb, var(--scene-hidden) 12%, var(--dp-control));
}

.scene-choice.state-greyed {
  border-left-color: var(--scene-greyed);
}

.scene-choice.state-shown {
  border-left-color: var(--scene-shown);
}

.choice-top {
  display: flex;
  align-items: baseline;
  gap: 0.4rem;
}

.choice-state {
  flex-shrink: 0;
  padding: 0.05rem 0.4rem;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
  color: #fff;
  white-space: nowrap;
}

.state-hidden .choice-state,
.state-error .choice-state {
  background: var(--scene-hidden);
}

.state-greyed .choice-state {
  background: var(--scene-greyed);
}

.state-shown .choice-state {
  background: var(--scene-shown);
}

.choice-label {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.state-shown .choice-label {
  font-weight: 500;
}

.choice-kind {
  flex-shrink: 0;
  font-family: monospace;
  font-size: 0.75rem;
  opacity: 0.7;
}

.choice-note {
  font-size: 0.75rem;
  opacity: 0.8;
}

.mark-reason {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}

.mark-reason code {
  font-size: 0.72rem;
}

.mark-reason.aside {
  opacity: 0.55;
}

.mark-aside {
  font-style: italic;
}

.marks-section {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin-top: 0.5rem;
}

.marks-title {
  font-weight: 700;
}

.mark-entry {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.45rem 0.5rem;
  border: 1px solid var(--dp-border);
  border-radius: 4px;
  background: var(--dp-control);
}

.mark-entry.first {
  border-left: 4px solid var(--scene-shown);
}

.mark-entry-top {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.mark-entry-label {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.mark-entry-where {
  flex-shrink: 0;
  font-size: 0.72rem;
  opacity: 0.7;
}
</style>
