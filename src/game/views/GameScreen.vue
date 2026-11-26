<script setup lang="ts">
import { ref, onMounted, onUpdated, computed, onUnmounted } from 'vue';
import { useStorage } from '@vueuse/core';
import { Global } from '../../global/global';
import { Game } from '../game';
import Debug from './Debug.vue';
import BackgroundAsset from './BackgroundAsset.vue';
import EventsContainer from './events-container/EventsContainer.vue';
import TravelMap from './TravelMap.vue';
import UiContainer from './UiContainer.vue';
import ActorList from './ui-container/ActorList.vue';
import ProgressionContainer from './progression/ProgressionContainer.vue';
import PopupContainer from './PopupContainer.vue';
import LogsPopup from './LogsPopup.vue';
import OverlayContainer from './overlays/OverlayContainer.vue';
import SceneGradeFilter from './SceneGradeFilter.vue';
import SceneShake from './SceneShake.vue';
import SceneLight from './SceneLight.vue';
import SceneAmbient from './SceneAmbient.vue';
import ScenePoints from './ScenePoints.vue';
import CustomComponentContainer from './CustomComponentContainer.vue';
import { installDevPlaytestKeys, debugPanelCollapsed, TOGGLE_PANEL_KEY } from '../utils/devPlaytest';
import { devProblems } from '../utils/devProblems';

const global = Global.getInstance();
const game = Game.getInstance();

// Mounted for the whole game session, unlike the debug panel, which can be hidden.
let removeDevPlaytestKeys: (() => void) | null = null;
// Capture phase, and marked handled: the game opens its menu on any Escape left unhandled.
function cancelPickOnEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !game.isPickingActor()) return;
  event.preventDefault();
  game.cancelActorPick();
}
onMounted(() => {
  if (game.isDevMode()) removeDevPlaytestKeys = installDevPlaytestKeys();
  window.addEventListener('keydown', cancelPickOnEscape, true);
});
onUnmounted(() => {
  removeDevPlaytestKeys?.();
  window.removeEventListener('keydown', cancelPickOnEscape, true);
});


onUpdated(() => {
  game.trigger('html_mount');
  // console.warn(`${componentName.value} component updated.`); // Original onUpdated console log
});



const currentGameStateComponent = computed(() => {
  if (game.coreSystem.gameInitiated.value && game.coreSystem.getState('game_state')) {
    return game.coreSystem.getStateComponent(game.coreSystem.getState('game_state'));
  }
  return null;
});

// Debug panel visibility from localStorage (reactive)
const showDebugPanel = useStorage('showDebugPanel', true);
const debugPanelExpanded = useStorage('debug-panel-expanded', false);
// Width set by the field in Debug.vue (which owns the 100px minimum); clamped again here in
// case localStorage carries a stale or hand-edited value. Skipped while expanded (100%).
const debugPanelWidth = useStorage('debug-panel-width', 350);
const debugPanelStyle = computed(() => {
  if (debugPanelExpanded.value) return undefined;
  return { width: `${Math.max(100, Number(debugPanelWidth.value) || 350)}px` };
});

// Check if debug panel should be visible
const shouldShowDebugPanel = computed(() => {
  const isDevMode = localStorage.getItem('devMode') === 'true';
  return isDevMode && showDebugPanel.value;
});

const loadingLabel = computed(() => global.getString('form_loading'));
const noGameStateLabel = computed(() => global.getString('game_screen.no_game_state'));
</script>

<template>

  <div class="game-screen">
    <div class="initial-loader" v-if="game.coreSystem.stateLoading.value">
      <div class="initial-loader__ring"></div>
      <div class="initial-loader__label">{{ loadingLabel }}</div>
    </div>
    <div class="game-body dark-scrollbar" v-else>


      <div class="game-body-content">

        <div class="game-state-wrapper" id="game-state-wrapper">
          <component :is="currentGameStateComponent" v-if="currentGameStateComponent" />
          <div class="no-game-state" v-else>
            {{ noGameStateLabel }}
          </div>
        </div>

        <div class="backgrounds-wrapper" id="backgrounds-wrapper" v-if="!game.coreSystem.getState('hide_events')">
          <BackgroundAsset v-for="asset in game.dungeonSystem.assets.value" :key="asset.id" :asset="asset" />
          <!-- Light and ambient particles over the plates only: direct children of this wrapper so their
               blend modes mix with the plates (see SceneLight), below the actors' wrapper. -->
          <SceneLight />
          <SceneAmbient />
        </div>

        <div class="progression-wrapper" id="progression-wrapper" v-if="game.coreSystem.getState('progression_state')">
          <ProgressionContainer />
        </div>


        <!-- Stays mounted while actors are still playing their exit animations
             (sceneSlots keeps mid-exit slots after the scene itself tore down). -->
        <div class="events-body" :class="{ 'scene-points-hide-actors': game.scenePointSystem.hideActors.value }"
          v-if="(game.dungeonSystem.currentSceneId.value || game.dungeonSystem.sceneSlots.value.length > 0) && !game.coreSystem.getState('hide_events')">
          <!--  && !game.coreSystem.getState('progression_state')-->
          <div :class="{ 'events-zone': game.coreSystem.getDebugSetting('events_zone') }" class="events-wrapper"
            id="events-wrapper">
            <EventsContainer />
          </div>
        </div>

        <!-- Scene point markers ({inspect} + choices with {point}): over the actors, under the dialogue. -->
        <ScenePoints v-if="game.dungeonSystem.currentSceneId.value && !game.coreSystem.getState('hide_events')"
          v-show="!game.coreSystem.getState('progression_state')" />

        <!-- Colour-matrix def for the scene grade. Draws nothing: the art elements themselves
             (BackgroundAsset, CharacterSlot's art wrapper, the map) reference it as a CSS filter,
             so UI is excluded by construction rather than by stacking order. -->
        <SceneGradeFilter />
        <SceneShake />

        <div class="overlay-wrapper" id="overlay-wrapper" v-show="!game.coreSystem.getState('progression_state')">
          <OverlayContainer />
          <!-- Scene UI, not global chrome: it belongs to the staged scene, so it rides this
               wrapper's z-index and its v-show — the character sheet covers it like it covers the
               dialogue box, instead of the rail floating on top of the sheet. -->
          <ActorList />
        </div>

        <div class="ui-wrapper">
          <UiContainer />
          <!-- Top middle of the game area: scene-wide buttons and meters, stacked in order. Scene UI, so the
               character sheet hides it like the dialogue box. -->
          <div class="ui-top-center" v-show="!game.coreSystem.getState('progression_state')">
            <CustomComponentContainer :slot="'ui-top-center'" />
          </div>
        </div>

        <Transition name="travel-map-fade">
          <TravelMap v-if="game.dungeonSystem.travelMap.value" />
        </Transition>

        <div class="popup-wrapper">
          <PopupContainer />
        </div>

        <LogsPopup />

      </div>
      <div v-if="shouldShowDebugPanel && !debugPanelCollapsed" :class="['game-body-panel', { expanded: debugPanelExpanded }]"
        :style="debugPanelStyle">
        <Debug />
      </div>
      <button v-else-if="shouldShowDebugPanel" type="button" class="debug-strip" :title="`Show the debug panel (${TOGGLE_PANEL_KEY})`"
        @click="debugPanelCollapsed = false">
        <i class="pi pi-angle-double-left"></i>
        <span v-if="devProblems.length" class="debug-strip-badge">{{ devProblems.length }}</span>
      </button>



    </div>
    <!-- Overlay variant: covers the game without unmounting it (asset preloading) -->
    <div class="initial-loader" v-if="game.coreSystem.screenLoading.value">
      <div class="initial-loader__ring"></div>
      <div class="initial-loader__label">{{ loadingLabel }}</div>
    </div>
  </div>
</template>

<style scoped>
.game-body {
  width: 100vw;
  width: 100dvw;
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: row;
  font-size: v-bind("global.userSettings.value.font_size + 'px'");
}

.travel-map-fade-enter-active,
.travel-map-fade-leave-active {
  transition: opacity 0.3s ease;
}

.travel-map-fade-enter-from,
.travel-map-fade-leave-to {
  opacity: 0;
}

.game-body-content {
  position: relative;
  flex-grow: 1;
  /* Make this take remaining space */
  height: 100%;
  width: 100%;
  container-type: size;
  /* Enable container queries */
}

.game-body-panel {
  width: 350px;
  flex-shrink: 0;
  /* Prevent shrinking */
  height: 100%;
  background-color: #f0f0f0;
  z-index: 999;
}

.game-body-panel.expanded {
  width: 100%;
}

.debug-strip {
  flex-shrink: 0;
  width: 18px;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 0;
  border: none;
  border-left: 1px solid #555;
  background: #2a2a2a;
  color: #ccc;
  cursor: pointer;
  z-index: 999;
}

.debug-strip:hover {
  background: #3a3a3a;
  color: #fff;
}

.debug-strip-badge {
  min-width: 14px;
  padding: 1px 2px;
  border-radius: 7px;
  background: #d9534f;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 12px;
}

.game-screen {
  /*background-color: #787878a7;*/
  background-color: black;
  width: 100vw;
  width: 100dvw;
  height: 100vh;
  height: 100dvh;
}


.game-state-wrapper {
  position: absolute;
  width: 100%;
  height: 100%;
}

.backgrounds-wrapper {
  position: absolute;
  width: 100%;
  height: 100%;
  z-index: 0;
  pointer-events: none;
}

.progression-wrapper {
  color: white;
  position: absolute;
  height: 100%;
  width: 100%;
  z-index: 100;
}

.events-body {
  width: 100%;
  height: 100%;
  z-index: 1;
  position: absolute;

  /*slight blur glass background*/
  /*
  background: rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
  overflow: hidden;
  */
}

.events-wrapper.events-zone {
  background: #f2e8e8c6;
}

.events-wrapper {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  aspect-ratio: 16 / 9;

  /* Default: assume we're width-constrained */
  width: 100%;
  height: auto;
  max-height: 100%;
}

/* When container is wider than 16:9, we're height-constrained */
@container (min-aspect-ratio: 16/9) {
  .events-wrapper {
    width: auto;
    height: 100%;
    max-width: 100%;
  }
}

.overlay-wrapper {
  pointer-events: none;
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 300;
}

.overlay-wrapper:has(.overlay-hoist) {
  z-index: 500;
}

.ui-wrapper {
  pointer-events: none;
  position: absolute;
  top: 0;
  right: 0;
  width: 100%;
  height: 100%;
  z-index: 400;
}

.ui-container * {
  pointer-events: auto;
}

.ui-top-center {
  position: absolute;
  top: 10px;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

/* Zero specificity: a component that should let clicks through (a meter) says so with a single class. */
:where(.ui-top-center) > * {
  pointer-events: auto;
}

.popup-wrapper {
  pointer-events: none;
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 1000;
}

.no-game-state {
  color: white;
  font-size: 2rem;
  font-weight: bold;
  text-align: center;
  padding: 20px;
  background-color: rgba(0, 0, 0, 0.5);
  border-radius: 10px;
  margin: 20px;
}
</style>
