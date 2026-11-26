import { ref, Ref, computed, nextTick, toRaw, reactive, shallowRef, type ComputedRef } from "vue";
import { reportDevProblem } from '../utils/devProblems';
import { devLogOn, devLogParagraph } from '../utils/devLog';
import { markRead, skipReadOn } from '../utils/devRead';
import gsap from 'gsap';

import { DungeonData } from "../core/dungeon/dungeonData";
import { Skip } from "../../utility/save-system";
import { claimSceneStart, nextCheckpointSlot, sceneKeyOf } from "../../services/devCheckpoints";
export type DungeonLine = {
  id: string;
  val: string;
  params?: Record<string, any>;
  anchor?: string;
  /** Where the paragraph's own text can lead, written by the content parser. */
  links?: ContentLink[];
  /** The quest logs the line's text adds, written by the content parser. */
  quests?: ContentQuest[];
  /** The `{flag: "…"}` specs the line's text runs, as written, recorded by the content parser. */
  flags?: string[];
  /** The names of the actions the line's text runs (`attr`, `arousal`…), recorded by the content parser. */
  actions?: string[];
}

export type ChoiceType = 'encounter' | 'text' | 'scene';

/** A room as a travel map, a room bar or a script sees it. It can be read for any dungeon, loaded or not. */
export type RoomInfo = {
  id: string;
  dungeonId: string;
  /** `dungeon_id.room_id`: what `game.enter()` and a character's location take. */
  key: string;
  /** The room's name, or its id when it has none. */
  name: string;
  image: string;
  x: number;
  y: number;
  /** Keys of the rooms this room's travel map spot leads to. Empty for a room the player can stand in. */
  leadsTo: string[];
  /** Its `if` holds: the room exists for the player. */
  shown: boolean;
  /** Its `active` holds: the room can be entered. */
  open: boolean;
  /** Its `active_hint`: why it is shut. */
  hint: string;
  visited: boolean;
  /** The player is standing in it. */
  current: boolean;
  /** False for a room id nothing defines (a travel_to entry that points nowhere). */
  exists: boolean;
};

/** A spot of a travel map: a room, and the rooms listed under it when it leads to others. */
export type TravelSpot = {
  room: RoomInfo;
  /** The rooms the spot leads to, hidden ones left out. Empty: picking the spot enters `room`. */
  rooms: RoomInfo[];
  /** The player is in this spot's room, or in one of the rooms it leads to. */
  current: boolean;
};

/** Where a character is: read from its `location` trait (`dungeon_id.room_id`, optionally `@slot`). */
export type CharacterLocation = { dungeonId: string; roomId: string; key: string; slot: string };

/**
 * Where a choice on screen comes from: the paragraph's `~` branches or `>` inline choices, an
 * encounter's `!` choices, or a menu pulled in with {choices} / {choices_over}.
 */
export type DevChoiceKind = '~' | '>' | '!' | 'menu';

/** A choice on screen before the choice list filters it, for the debug panel. */
export type DevChoice = {
  choice: Choice;
  id: string;
  /** The resolved label as plain text. */
  label: string;
  kind: DevChoiceKind;
  if?: string | boolean;
  ifOr?: string;
  active?: string | boolean;
  activeOr?: string;
};

// A shadow dungeon's definition — the persisted source it is materialized from.
export interface ShadowDungeonDefinition {
  /** Dungeon config (the `_config_` params); dungeon_type defaults to "text". */
  config?: Record<string, any>;
  /** Raw DryadScript document, or a pre-parsed line array for machine-generated content. */
  content?: string | { id: string; val?: string; params?: Record<string, any> }[];
  /** Room objects — the same shape rooms.json holds. */
  rooms?: any[];
  /** Encounter objects — the same shape encounters.json holds. */
  encounters?: any[];
}
import { Dungeon } from "../core/dungeon/dungeon";
import { Populate } from "../../utility/save-system";
import { Observable, Subscription } from 'rxjs';
import { of, from } from 'rxjs';
import { concatMap, delay, tap } from 'rxjs/operators';
import { SettingsObject } from "../../schemas/settingsSchema";
import { PARTY_INVENTORY_ID, getGameLineOrEngine } from "./itemSystem";
import { DungeonRoom } from "../core/dungeon/dungeonRoom";
import { Game } from "../game";
import { DungeonFabric } from "../core/dungeon/dungeonFabric";
import { Global } from "../../global/global";
import { DungeonEncounter } from "../core/dungeon/dungeonEncounter";
import { Choice } from "../core/content/choice";
import { Character } from "../core/character/character";
import { AssetObject } from "../../schemas/assetSchema";
import { gameLogger } from "../utils/logger";
import { warmImages, preloadCharacterAssets } from "../utils/assetPreloader";
import { CharacterSceneSlotObject } from "../../schemas/characterSceneSlotSchema";
import { DungeonRoomObject } from "../../schemas/dungeonRoomSchema";
import { DungeonEncounterObject } from "../../schemas/dungeonEncounterSchema";
import { getImageDimensions, parseText } from "../../utility/functions";
import { DungeonConfigParsed } from "../../editor/editor";
import { RAW_FLASH_PRESETS, RAW_GRADE_PRESETS } from '../../utility/sceneGradePresets';
import { AMBIENT_KINDS, ONE_SHOT_ANIMS } from '../../utility/contentVocabulary';
import type { OpsSpecOp } from "./logicSystem";
import { leadsElsewhere, listedRoomIds, travelTargets } from "../../shared/utils/travelRooms";
import type { ContentLink, ContentQuest } from "../../utility/contentLinks";
import { ContentGraph, type MarkHit } from "./contentGraph";
import type { MarkObject } from "../../schemas/markSchema";

// Scene ids are dot-separated and choice ids end in `*N`, so both are full of
// regex metacharacters. Without escaping, every `.` is a wildcard.
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export type LogObject = {
  content: string;
  isChoice: boolean;
  character?: string;
  flash?: string[];
}

export type ReplaySceneObject = {
  dungeons?: {
    id: string,
    name: string,
    order: number,
    scenes?: {
      id: string,
      name: string,
      unlocked: boolean
    }[]
  }[]
}

type QueueLoc = {
  node: DungeonRoom;
  path: DungeonRoom[];
  cost: number;
}

export type QuestObject = {
  id: string;
  dungeonId: string;
  lastUpdated: number; // timestamp for sorting
  goals: {
    id: string;
    logs: string[];
    isCompleted: boolean;
  }[]
}

export type SceneSlot = CharacterSceneSlotObject & {
  char: string; // character ID (renamed from characterId)
  isRemoving?: boolean; // Flag to trigger exit animation before removal
  removalTimeoutId?: number; // Pending removal timer, cleared if the character re-enters
}

export type SceneAsset = AssetObject & {
  isRemoving?: boolean; // Flag to trigger exit animation before removal
  removalTimeoutId?: number; // Pending removal timer, cleared if the asset is re-staged
  silentExit?: boolean; // With isRemoving: leave without an exit animation (a background covered by its replacement)
  missing?: boolean; // Dev playtest stand-in for an id with no asset template, drawn as a placeholder
}

/** One image plate of a stacked asset, after asset_resolve has had its say. */
export type ResolvedAssetLayer = {
  file: string;
  /** Space-separated css classes for this plate alone — a per-layer recolor, say. */
  classes?: string;
  /**
   * Crossfade this plate as it comes and goes, instead of appearing on one frame.
   *
   * Only correct for a plate that ADDS to a finished picture and has no alternative taking
   * its place — an overlay on transparency. A plate that is one of several mutually exclusive
   * options must NOT set it: fading between two of them leaves both in the stack at once, and
   * whatever they cover shows through the pair for the length of the fade. Those swap on a
   * single frame by keeping their slot and changing source, which is the default.
   *
   * A fading plate belongs at the TOP of the stack. Removed from the middle, every plate above
   * it shifts down a slot and re-decodes for nothing.
   */
  fade?: boolean;
}

// Day-for-night colour grade applied over the scene and the map art. Colours are kept as separate
// r/g/b numbers because GSAP can only tween colours as a CSS property on an element, never as a
// plain object property — and a plain object is what the crossfade tweens.
export type SceneGrade = {
  brightness: number;
  saturate: number;
  contrast: number;
  hue: number;
  r: number;
  g: number;
  b: number;
  tint_amount: number;
  // Split toning (tone curves after the matrix): dark tones lean toward the shadow colour, bright
  // tones toward the highlight colour, mid-tones stay near neutral. Graded art only.
  shadow_r: number;
  shadow_g: number;
  shadow_b: number;
  shadow_amount: number;
  highlight_r: number;
  highlight_g: number;
  highlight_b: number;
  highlight_amount: number;
  // Light over the scene BACKGROUNDS only (SceneLight): a soft-light sky gradient top → mid →
  // bottom, a darkened vignette, and animated light rays. Actors and the map never get these.
  sky_top_r: number;
  sky_top_g: number;
  sky_top_b: number;
  sky_mid_r: number;
  sky_mid_g: number;
  sky_mid_b: number;
  sky_bottom_r: number;
  sky_bottom_g: number;
  sky_bottom_b: number;
  sky_amount: number;
  vignette: number;
  rays: number;
  rays_angle: number;
  // Kaleidoscope: rainbow wedges fanning from the upper middle, laid over the backgrounds in colour
  // blend so the plate keeps its light and detail and only its hues turn to a spectrum.
  prism: number;
  // How much of the grade characters take, 0-1. Actors read better a little lighter than the plate
  // behind them — still part of the scene, but their faces stay legible.
  actor_strength: number;
}

// Fully resolved before it is stored, so the view never parses.
export type SceneGradeState = {
  grade: SceneGrade;
  duration: number;
}

export type AmbientKind = typeof AMBIENT_KINDS[number];

/** Saved ambient layer: which particles, and a density multiplier (1 = the kind's default count). */
export type SceneAmbientState = {
  kind: AmbientKind;
  density: number;
}

export const IDENTITY_GRADE: SceneGrade = {
  brightness: 1, saturate: 1, contrast: 1, hue: 0, r: 0, g: 0, b: 0, tint_amount: 0,
  shadow_r: 0, shadow_g: 0, shadow_b: 0, shadow_amount: 0,
  highlight_r: 255, highlight_g: 255, highlight_b: 255, highlight_amount: 0,
  sky_top_r: 128, sky_top_g: 128, sky_top_b: 128,
  sky_mid_r: 128, sky_mid_g: 128, sky_mid_b: 128,
  sky_bottom_r: 128, sky_bottom_g: 128, sky_bottom_b: 128,
  sky_amount: 0, vignette: 0, rays: 0, rays_angle: 30, prism: 0, actor_strength: 0.5,
};

/** Fill every field a preset leaves out from the identity, so every grade can tween to every other. */
export function fullGrade(partial: Partial<SceneGrade>): SceneGrade {
  return { ...IDENTITY_GRADE, ...partial };
}

/** The colour fields (as opposed to amounts): strength never scales them, only their amounts. */
export function isGradeColorKey(key: string): boolean {
  return key === 'r' || key === 'g' || key === 'b' || /_(r|g|b)$/.test(key);
}

/** Fields strength never scales: colours, the ray angle, and the actor strength itself. */
function keepsValueAtStrength(key: string): boolean {
  return isGradeColorKey(key) || key === 'rays_angle' || key === 'actor_strength';
}

/** The grade at strength k (0 = daylight, 1 = the grade as given): amounts scale, colours stay. */
export function gradeAtStrength(g: SceneGrade, k: number): SceneGrade {
  const t = Math.max(0, Math.min(1, k));
  const out = {} as SceneGrade;
  for (const key of Object.keys(IDENTITY_GRADE) as (keyof SceneGrade)[]) {
    const to = g[key] ?? IDENTITY_GRADE[key];
    out[key] = keepsValueAtStrength(key) ? to : IDENTITY_GRADE[key] + (to - IDENTITY_GRADE[key]) * t;
  }
  return out;
}

/** What characters get: the grade scaled by its own actor_strength. */
export function actorGrade(g: SceneGrade): SceneGrade {
  return gradeAtStrength(g, g.actor_strength ?? IDENTITY_GRADE.actor_strength);
}

/** Daylight — nothing to render. A colour is ignored while its amount is 0. */
export function isIdentityGrade(g: SceneGrade): boolean {
  return g.brightness === 1 && g.saturate === 1 && g.contrast === 1 && g.hue === 0 && g.tint_amount === 0
    && !g.shadow_amount && !g.highlight_amount && !g.sky_amount && !g.vignette && !g.rays && !g.prism;
}

/** True while any of the background-only light layers (sky, vignette, rays, prism) has something to draw. */
export function hasSceneLight(g: SceneGrade): boolean {
  return !!(g.sky_amount || g.vignette || g.rays || g.prism);
}

/**
 * Split-toning tone curves as feFuncR/G/B tableValues, one string per channel. For a channel value
 * x: out = x + s·(S − x)·(1 − x)² + h·(H − x)·x². Dark tones are pulled toward the shadow colour S,
 * bright tones toward the highlight colour H, and the squared weights keep mid-tones nearly
 * untouched — the curve shape a single linear colour matrix cannot express.
 */
export function toneTables(g: SceneGrade): [string, string, string] {
  const steps = 16;
  const sa = g.shadow_amount || 0, ha = g.highlight_amount || 0;
  const channel = (shadow: number, highlight: number) => {
    const S = shadow / 255, H = highlight / 255, values: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const x = i / steps;
      const out = x + sa * (S - x) * (1 - x) * (1 - x) + ha * (H - x) * x * x;
      values.push(Math.max(0, Math.min(1, out)).toFixed(4));
    }
    return values.join(' ');
  };
  return [
    channel(g.shadow_r, g.highlight_r),
    channel(g.shadow_g, g.highlight_g),
    channel(g.shadow_b, g.highlight_b),
  ];
}

export const GRADE_FADE_DURATION = 0.8;

const normalizePresets = (raw: Record<string, Partial<SceneGrade>>): Record<string, SceneGrade> =>
  Object.fromEntries(Object.entries(raw).map(([id, preset]) => [id, fullGrade(preset)]));
const GRADE_PRESETS = normalizePresets(RAW_GRADE_PRESETS);
export const FLASH_PRESETS = normalizePresets(RAW_FLASH_PRESETS);

/** A one-shot actor animation waiting for its CharacterSlot to play it. Never saved. */
export type ActorAnimRequest = {
  anim: string;
  duration?: number;
  intensity?: number;
  /** What a directional one-shot is aimed by: a character on stage, `left` or `right`. Unset: the stage center. */
  facing?: string;
  seq: number;
};

/** One-shot screen effects ({screen_shake} / {screen_flash}). Never saved. */
export type ScreenShakeRequest = { intensity: number; duration: number; seq: number };
export type ScreenFlashRequest = { grade: SceneGrade; duration: number; seq: number };


/** Id of the shared feColorMatrix def; art elements reference it as filter: url(#…). */
export const GRADE_FILTER_ID = 'scene-grade';

/** Same grade, taller filter region — for character slots only. A spine canvas overflows its
 * slot box vertically (slot.scale plus the viewport pad), and an SVG filter region CLIPS, so
 * the standard region would cut exactly the head and feet the pad exists to save. Kept as a
 * separate def so full-screen backgrounds don't pay for a region they can't use. */
export const GRADE_FILTER_TALL_ID = 'scene-grade-tall';

// A 4x5 affine colour matrix as the flat 20 numbers feColorMatrix wants.
type ColorMatrix = number[];

const IDENTITY_MATRIX: ColorMatrix = [
  1, 0, 0, 0, 0,
  0, 1, 0, 0, 0,
  0, 0, 1, 0, 0,
  0, 0, 0, 1, 0,
];

// b · a, both 4x5 affine (the implicit last row is 0 0 0 0 1), i.e. "apply a, then b".
function multiplyMatrix(b: ColorMatrix, a: ColorMatrix): ColorMatrix {
  const out: ColorMatrix = new Array(20);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += b[row * 5 + k] * a[k * 5 + col];
      // The offset column also picks up b's own offset, since a's implicit last row is (0,0,0,0,1).
      if (col === 4) sum += b[row * 5 + 4];
      out[row * 5 + col] = sum;
    }
  }
  return out;
}

/**
 * Fold a grade into the single colour matrix feColorMatrix applies. Composed in the same order the
 * CSS filter chain used, so the presets keep the look they were tuned to:
 * brightness -> saturate -> contrast -> hue -> tint.
 */
export function gradeMatrix(g: SceneGrade): ColorMatrix {
  let m = IDENTITY_MATRIX;

  if (g.brightness !== 1) {
    const b = g.brightness;
    m = multiplyMatrix([b, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0], m);
  }

  if (g.saturate !== 1) {
    // The luma weights the filter-effects spec defines saturate() against, so this matches what
    // CSS saturate() produced before.
    const s = g.saturate;
    const lr = 0.213, lg = 0.715, lb = 0.072;
    m = multiplyMatrix([
      lr + (1 - lr) * s, lg - lg * s, lb - lb * s, 0, 0,
      lr - lr * s, lg + (1 - lg) * s, lb - lb * s, 0, 0,
      lr - lr * s, lg - lg * s, lb + (1 - lb) * s, 0, 0,
      0, 0, 0, 1, 0,
    ], m);
  }

  if (g.contrast !== 1) {
    const c = g.contrast;
    const off = 0.5 - 0.5 * c; // pivot around mid-grey
    m = multiplyMatrix([c, 0, 0, 0, off, 0, c, 0, 0, off, 0, 0, c, 0, off, 0, 0, 0, 1, 0], m);
  }

  if (g.hue !== 0) {
    const rad = g.hue * Math.PI / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    m = multiplyMatrix([
      0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928, 0, 0,
      0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.140, 0.072 - cos * 0.072 - sin * 0.283, 0, 0,
      0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072, 0, 0,
      0, 0, 0, 1, 0,
    ], m);
  }

  if (g.tint_amount > 0) {
    // Blend the result toward the tint colour. Scaling the whole matrix and adding the tint to the
    // offset column is the matrix form of out = out * (1 - a) + tint * a.
    const a = g.tint_amount;
    const keep = 1 - a;
    const tint = [g.r / 255 * a, g.g / 255 * a, g.b / 255 * a];
    const scaled = m.slice();
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 5; col++) scaled[row * 5 + col] *= keep;
      scaled[row * 5 + 4] += tint[row];
    }
    m = scaled;
  }

  return m;
}

export type ScenePlayOptions = {
  // false plays the scene as a cutaway — no root-scene staging (default dungeon/room
  // assets, dungeon music, scene_play default actors) even when no scene is active.
  root?: boolean;
}

/** One click's delayed actions while they run: whether a window held the flow, and whether it already let go. */
export type FlowBatch = { held: boolean; released: boolean; instant: boolean; outer: FlowBatch | null };

// Snapshot of the live scene machinery, used to interrupt and later resume a scene
// (e.g. a battle plugin playing cutaway scenes mid-fight). Restoring never replays
// the paragraph — it puts the stored presentation state back as-is.
export type SceneContext = {
  sceneId: string | null;
  activeDungeonId: string | null;
  activeRoomId: string | null;
  cachedText: string | null;
  cachedFlashArray: string[];
  delayedActions: Record<string, any>;
  reloadActions: Record<string, any>;
  eventChoices: Choice | Choice[] | null;
  isChoices: number;
  sceneSlots: SceneSlot[];
  panelActors: string[];
  assets: SceneAsset[];
  talkingCharacterId: string | null;
}

export class DungeonSystem {

  // Toolbar state
  @Skip()
  public showLocationCircles: Ref<boolean> = ref(true);
  @Skip()
  public toolbarMinimized: Ref<boolean> = ref(false);

  // False while the current dungeon's art is being fetched. The map hides itself and the
  // toolbar shows a spinner in place of the dungeon name until every image has decoded.
  @Skip()
  public dungeonAssetsLoaded: Ref<boolean> = ref(true);

  // Natural sizes of screen-dungeon room pictures, loaded with the dungeon's art. A room's
  // encounters are placed in its own picture's pixels, which need not match the dungeon image.
  @Skip()
  public screenPictureSizes = reactive(new Map<string, { width: number; height: number }>());

  /**
   * The picture a screen dungeon shows right now, scaled: the current room's own, else the
   * dungeon image. `sized` is false while a room picture's size is still unknown (a save loaded
   * straight into the room skips the preload); the view records it from the image's load.
   * Null outside screen dungeons.
   */
  @Skip()
  public screenPicture: ComputedRef<{ src: string; width: number; height: number; sized: boolean } | null> = computed(() => {
    const dungeon = this.currentDungeon.value;
    if (!dungeon || !dungeon.isScreenLike) return null;
    // Not this.currentRoom: it throws while currentRoomId still names the room of the dungeon just left.
    const room = this.currentRoomId.value ? dungeon.rooms.get(this.currentRoomId.value) : undefined;
    // A travel dungeon's image is the map of the whole place, never a room's picture.
    if (dungeon.dungeon_type === 'travel' && !room?.image) {
      return { src: '', width: 1920, height: 1080, sized: true };
    }
    if (!room?.image || room.image === dungeon.image) {
      return { src: dungeon.image, width: dungeon.widthBackground, height: dungeon.heightBackground, sized: true };
    }
    const size = this.screenPictureSizes.get(room.image);
    const scale = dungeon.image_scaling || 1;
    if (size) return { src: room.image, width: size.width * scale, height: size.height * scale, sized: true };
    // Not yet measured. A travel room's picture has nothing to do with the map's size.
    return dungeon.dungeon_type === 'travel'
      ? { src: room.image, width: 1920, height: 1080, sized: false }
      : { src: room.image, width: dungeon.widthBackground, height: dungeon.heightBackground, sized: false };
  });

  // Dungeons whose art has already been warmed — re-entering one never shows the spinner.
  @Skip()

  // Computed property to check if there are visible encounters in current room
  @Skip()
  public hasVisibleEncounters: ComputedRef<boolean> = computed(() => {
    if (!this.currentRoom.value || !this.currentDungeon.value) {
      return false;
    }

    const currentRoom = this.currentRoom.value;

    // Iterate through all encounters in the dungeon
    for (const encounter of this.currentDungeon.value.encounters.values()) {
      const isVisible = encounter.getVisibilityState();
      const isHere = encounter.isHere(currentRoom);
      const isDescription = encounter === currentRoom.descriptionEncounter;
      const isProp = encounter.isProp();

      // Check if encounter is visible, in the current room, not description, and not a prop
      if (isVisible && isHere && !isDescription && !isProp) {
        return true; // Found at least one visible selectable encounter
      }
    }

    return false;
  });







  get game() {
    return Game.getInstance();
  }

  /**
   * A `solo` asset clears the stage: remove every other staged asset (each honoring
   * its own exit animation) so the incoming one is the only asset on scene. The
   * backdrop (dungeon/room defaults + `bg`-flagged assets) is preserved.
   */
  private applySoloAsset(asset: AssetObject): void {
    if (!asset.solo) return;
    const keep = this.getPreservedAssetIds();
    for (const a of [...this.assets.value]) {
      if (a.id !== asset.id && !keep.has(a.id) && !a.isRemoving) this.removeAssets(a.id);
    }
  }

  /**
   * One background at a time: staging a `bg` asset retires every other `bg` on stage, defaults
   * included. One drawn beneath the newcomer stays opaque until the newcomer has finished entering
   * and then goes without an exit animation — fading both at once would dip the scene to black
   * between them. One drawn above it would hide it, so it exits normally, like an explicit `!old`.
   * Call before a new asset is pushed: it is placed last, so it draws above an equal-z background.
   */
  private applyBgAsset(asset: AssetObject): void {
    if (!asset.bg) return;
    const staged = this.assets.value;
    const index = staged.indexOf(asset as SceneAsset);
    const at = index === -1 ? staged.length : index;
    const z = asset.z ?? 0;
    const enterMs = asset.enter && asset.enter !== 'none'
      ? ((asset.enter_delay ?? 0) + (asset.enter_duration ?? 0.5)) * 1000
      : 0;
    for (const old of [...staged]) {
      if (old === asset || old.id === asset.id || !old.bg) continue;
      // Already leaving with its own exit animation. A silent one (covered, or held by clearAssets)
      // is re-timed to this newcomer instead.
      if (old.isRemoving && !old.silentExit) continue;
      const oldZ = old.z ?? 0;
      const above = oldZ > z || (oldZ === z && staged.indexOf(old) > at);
      if (this.isUnpainted(old) || (above && old.silentExit)) this.dropAssetNow(old);
      else if (above) this.removeAssets(old.id);
      else this.dropCoveredAsset(old, enterMs);
    }
  }

  // Assets staged in the current task. Nothing has painted them yet, so a background replacing one
  // takes it off at once instead of holding it under the newcomer: a room default that the scene's
  // first paragraph swaps out (`false, forest`) would otherwise flash up for the length of the fade.
  @Skip()
  private unpaintedAssets = new WeakSet<SceneAsset>();

  // Raw objects: the assets array hands back reactive proxies, which a WeakSet never matches.
  private markUnpainted(asset: SceneAsset): void {
    const raw = toRaw(asset);
    this.unpaintedAssets.add(raw);
    setTimeout(() => this.unpaintedAssets.delete(raw), 0);
  }

  private isUnpainted(asset: SceneAsset): boolean {
    return this.unpaintedAssets.has(toRaw(asset));
  }

  private dropAssetNow(asset: SceneAsset): void {
    if (!asset.isRemoving) this.game.trigger('asset_exit', asset);
    clearTimeout(asset.removalTimeoutId);
    this.assets.value = this.assets.value.filter(a => a !== asset);
  }

  /**
   * Take an asset off the stage after `delayMs` with no exit animation: something opaque covers it.
   * Calling it again on an asset already on its way re-times the drop.
   */
  private dropCoveredAsset(asset: SceneAsset, delayMs: number): void {
    if (!asset.isRemoving) this.game.trigger('asset_exit', asset);
    clearTimeout(asset.removalTimeoutId);
    asset.isRemoving = true;
    asset.silentExit = true;
    // Removed by identity, as in removeAssets: a wipe or a re-stage in the meantime must win.
    asset.removalTimeoutId = setTimeout(() => {
      if (asset.isRemoving) this.assets.value = this.assets.value.filter(a => a !== asset);
      delete asset.removalTimeoutId;
    }, delayMs) as unknown as number;
  }

  /**
   * IDs of the dungeon- and room-level default assets — the backdrop that is
   * auto-staged at event start (insertion order matches that staging: dungeon
   * first, then room). Mirrors playSceneResolver: dungeon defaults apply to any
   * dungeon type, and room defaults come from the reactive room normally or the
   * raw room object in replay mode.
   */
  private getDefaultAssetIds(): Set<string> {
    const ids = new Set<string>();
    const dungeon = this.currentDungeon.value;

    for (const id of dungeon?.default_assets ?? []) ids.add(id);

    if (!this.game.getState('replay_mode')) {
      for (const id of this.currentRoom.value?.defaultAssets ?? []) ids.add(id);
    } else {
      const roomObject = dungeon?.id && this.activeRoomId.value
        ? this.dungeonRooms.get(dungeon.id)?.get(this.activeRoomId.value)
        : null;
      for (const id of roomObject?.default_assets ?? []) ids.add(id);
    }
    return ids;
  }

  /**
   * IDs of assets that count as the backdrop for `clear`/`solo` sweeps: the
   * dungeon/room defaults plus any currently-staged asset flagged `bg` at runtime.
   */
  private getPreservedAssetIds(): Set<string> {
    const ids = this.getDefaultAssetIds();
    for (const a of this.assets.value) {
      if (a.bg) ids.add(a.id);
    }
    return ids;
  }

  /**
   * The "clear" keyword (a fake asset id in an add directive): remove every staged
   * asset except the backdrop (dungeon/room defaults + `bg`-flagged assets), so the
   * backdrop stays while transient scene visuals are swept away. Removed assets
   * honor their own exit animations.
   */
  public clearTransientAssets(): void {
    const keep = this.getPreservedAssetIds();
    for (const a of [...this.assets.value]) {
      if (!keep.has(a.id) && !a.isRemoving) this.removeAssets(a.id);
    }
  }

  /**
   * The "reset" keyword (a fake asset id in an add directive): hard-clear the whole
   * stage (no exit animations) and re-stage the dungeon/room defaults fresh from
   * their templates — restoring the scene to its event-start backdrop, even if a
   * default had been moved/updated during the scene.
   */
  public resetToDefaultAssets(): void {
    this.clearAssets();
    const ids = this.getDefaultAssetIds();
    if (ids.size) this.addAssets([...ids]);
  }

  /**
   * Cancel scheduled removal for an asset, reviving it.
   * Mirrors cancelScheduledRemoval for scene slots.
   */
  private cancelScheduledAssetRemoval(asset: SceneAsset): void {
    if (asset.isRemoving) {
      delete asset.isRemoving;
      delete asset.silentExit;

      // Cancel the scheduled removal timeout
      if (asset.removalTimeoutId !== undefined) {
        clearTimeout(asset.removalTimeoutId);
        delete asset.removalTimeoutId;
      }
    }
  }

  /**
   * Cancel every pending asset removal timer. Called before any wholesale replacement
   * of the assets array — an orphan timer would otherwise fire against the new array
   * and delete a freshly staged asset.
   */
  private cancelAllAssetRemovals(): void {
    for (const asset of this.assets.value) {
      this.cancelScheduledAssetRemoval(asset);
    }
  }

  /**
   * asset_exit for every staged asset a wholesale wipe or replacement is about to drop, minus the
   * ids in `keep`. Call it BEFORE cancelAllAssetRemovals: that clears isRemoving, and an asset
   * already mid-exit fired when its removal began.
   */
  private exitAssets(keep?: Set<string>): void {
    for (const asset of this.assets.value) {
      if (!asset.isRemoving && !keep?.has(asset.id)) this.game.trigger('asset_exit', asset);
    }
  }

  /**
   * The image plates an asset renders, bottom first: `file_image` then everything in
   * `layers`. Resolution happens HERE rather than at stage time for two reasons — a staged
   * asset is serialized verbatim into the save (`assets` carries no `@Skip()`) and nothing
   * re-derives it on load, and the gallery/editor previews never stage at all, so they would
   * otherwise miss the game's say entirely.
   *
   * The asset_resolve listener gets a throwaway copy, so filtering `layers` can never
   * corrupt the shared template — `addAssets` copies templates shallowly, so the array
   * handed in is the template's own.
   */
  public resolveAssetLayers(asset: AssetObject): ResolvedAssetLayer[] {
    const draft: AssetObject = { ...asset };
    this.game.trigger('asset_resolve', draft);

    const plates: ResolvedAssetLayer[] = [];
    if (draft.file_image) plates.push({ file: draft.file_image });

    for (const entry of (draft.layers ?? []) as (string | ResolvedAssetLayer)[]) {
      if (typeof entry === 'string') {
        if (entry) plates.push({ file: entry });
      } else if (entry?.file) {
        plates.push({ file: entry.file, classes: entry.classes, fade: entry.fade });
      }
    }
    return plates;
  }

  @Skip()
  private warnedAssetIds = new Set<string>();

  /**
   * Stand-in for an id with no asset template. A dev playtest stages a placeholder flagged
   * `missing` in its place, so the gap shows on stage; it lives only on the stage (and so in
   * saves), never in assetsMap. Outside dev mode the id is skipped.
   */
  private missingAssetTemplate(id: string): SceneAsset | null {
    const devMode = this.game.isDevMode();
    if (!this.warnedAssetIds.has(id)) {
      this.warnedAssetIds.add(id);
      gameLogger.warn(`[addAsset] Asset "${id}" not found.${devMode ? ' Staging a placeholder.' : ' Skipping.'}`);
    }
    if (devMode) reportDevProblem('asset', `No asset '${id}'`);
    return devMode ? { id, missing: true } as SceneAsset : null;
  }

  /**
   * A placeholder restored from a save becomes the real asset once its template exists, keeping
   * the props it was staged with. Call after a save load, when assetsMap holds the current data.
   */
  public resolveMissingAssets(): void {
    if (!this.assets.value.some(a => a.missing && this.assetsMap.has(a.id))) return;
    this.assets.value = this.assets.value.map(asset => {
      const template = asset.missing ? this.assetsMap.get(asset.id) : undefined;
      if (!template) return asset;
      const { missing, ...props } = asset;
      return { ...template, ...props };
    });
  }

  // Method to handle asset adding logic
  public addAssets(data: string[] | string | (Partial<AssetObject> & { id: string })): void {
    let assetIds: string[] = [];

    // Handle string input (comma-separated asset IDs)
    if (typeof data === 'string') {
      assetIds = data.split(',').map(id => id.trim()).filter(id => id);
    } else if (Array.isArray(data)) {
      assetIds = data;
    }

    if (typeof data === 'string' || Array.isArray(data)) {

      // "false", "reset" and "clear" are fake asset ids handled before template lookup:
      //   false — remove EVERY asset, including the dungeon/room defaults.
      //   reset — hard-clear the stage and re-stage the dungeon/room defaults.
      //   clear — remove every non-default asset, keeping the backdrop.
      // Any real ids alongside them still stage afterwards (e.g. "false, forest, pic1").
      if (assetIds.includes('false')) {
        this.clearAssets();
      }
      if (assetIds.includes('reset')) {
        this.resetToDefaultAssets();
      }
      if (assetIds.includes('clear')) {
        this.clearTransientAssets();
      }
      assetIds = assetIds.filter(id => id !== 'false' && id !== 'reset' && id !== 'clear');

      for (const assetId of assetIds) {
        const template: SceneAsset | null = this.assetsMap.get(assetId) ?? this.missingAssetTemplate(assetId);
        if (!template) {
          continue;
        }

        // Check if asset already exists - skip if it does (prevents duplicates).
        // A mid-exit asset is still in the array, so re-staging it here must revive it:
        // cancel the pending removal, otherwise the orphan timer deletes the backdrop
        // moments after the content asked for it back. A revival is a re-add as far as
        // the stage is concerned — whatever replaced it is still up — so it runs the same
        // render hook and solo sweep a fresh add would. Skipping them left a stale `solo`
        // asset next to the revived one for good (page back, then forward within the fade).
        const existingAsset = this.assets.value.find(a => a.id === assetId);
        if (existingAsset) {
          if (existingAsset.isRemoving) {
            this.cancelScheduledAssetRemoval(existingAsset);
            this.game.trigger('asset_render', existingAsset);
            this.applySoloAsset(existingAsset);
            this.applyBgAsset(existingAsset);
            gameLogger.info(`[addAsset] Revived exiting asset: "${assetId}"`);
          }
          continue;
        }

        // Create asset from template
        const asset: SceneAsset = { ...template };

        // Allow final mutations before adding
        this.game.trigger('asset_render', asset);

        this.applySoloAsset(asset);
        this.applyBgAsset(asset);
        this.assets.value.push(asset);
        this.markUnpainted(asset);

        // add to discovered assets for the gallery system
        if (!asset.missing) this.game.coreSystem.addAssetToGallery(asset);
        gameLogger.info(`[addAsset] Added asset: "${assetId}"`);
      }
      return;
    }

    if (data && typeof data === 'object' && 'id' in data) {

      // Handle object input (original behavior)
      const template: SceneAsset | null = this.assetsMap.get(data.id) ?? this.missingAssetTemplate(data.id);
      if (!template) {
        return;
      }

      // Check if asset already exists
      const existingAsset = this.assets.value.find(a => a.id === data.id);
      if (existingAsset) {
        // Revive first: updating a mid-exit asset must clear isRemoving and its timer,
        // or the element stays stranded at opacity:0 and is then deleted.
        this.cancelScheduledAssetRemoval(existingAsset);
        // Update existing asset with new properties
        Object.assign(existingAsset, data);
        // Allow final mutations after update
        this.game.trigger('asset_render', existingAsset);
        this.applySoloAsset(existingAsset);
        this.applyBgAsset(existingAsset);
        // add to discovered assets for the gallery system
        if (!existingAsset.missing) this.game.coreSystem.addAssetToGallery(existingAsset);
        gameLogger.info(`[addAsset] Updated existing asset: "${data.id}"`);
        return;
      }

      // Create a new asset by merging template with user-provided properties
      // User-provided properties override template properties
      const asset: SceneAsset = {
        ...template,
        ...data
      };

      // Allow final mutations before adding
      this.game.trigger('asset_render', asset);

      this.applySoloAsset(asset);
      this.applyBgAsset(asset);
      this.assets.value.push(asset);
      this.markUnpainted(asset);

      // add to discovered assets for the gallery system
      if (!asset.missing) this.game.coreSystem.addAssetToGallery(asset);
      gameLogger.info(`[addAsset] Added asset: "${data.id}"`);
    }
    else {
      gameLogger.error(`Invalid asset data: ${data}`);
    }
  }

  // Method to handle asset removal logic with exit animation support
  public removeAssets(data: string[] | string): void {
    let assetIds: string[] = [];

    // Handle string input (comma-separated asset IDs)
    if (typeof data === 'string') {
      assetIds = data.split(',').map(id => id.trim()).filter(id => id);
    } else if (Array.isArray(data)) {
      assetIds = data;
    }

    for (const assetId of assetIds) {
      const asset = this.assets.value.find(a => a.id === assetId);
      if (!asset) {
        gameLogger.warn(`[removeAsset] Asset "${assetId}" not found in scene, skipping.`);
        continue;
      }
      if (!asset.isRemoving) this.game.trigger('asset_exit', asset);

      // Check if asset has exit animation
      const exitType = asset.exit;
      if (exitType && exitType !== 'none') {
        // Mark asset for removal to trigger exit animation
        asset.isRemoving = true;

        // Schedule actual removal after exit animation completes
        const exitDuration = asset.exit_duration ?? 0.5;
        const delay = exitDuration * 1000 + 100; // Add buffer for animation

        // Store timeout ID so it can be cancelled if the asset is re-staged.
        // Remove by object IDENTITY, never by asset id: if this asset was wiped or
        // replaced meanwhile (scene reset, the same id re-staged by a following
        // paragraph), the stale timer must not delete the newer asset.
        asset.removalTimeoutId = setTimeout(() => {
          if (asset.isRemoving) {
            this.assets.value = this.assets.value.filter(a => a !== asset);
            gameLogger.info(`[removeAsset] Removed asset after exit animation: "${assetId}"`);
          }
          delete asset.removalTimeoutId;
        }, delay) as unknown as number;
      } else {
        // No exit animation, remove immediately
        this.assets.value = this.assets.value.filter(a => a !== asset);
        gameLogger.info(`[removeAsset] Removed asset: "${assetId}"`);
      }
    }
  }

  // Hand back detached copies with the removal bookkeeping stripped, same as captureSceneContext.
  // Callers snapshot this and restore it later (rpg_battler stashes prevAssets across a fight) —
  // a copy still flagged isRemoving would mount straight into its exit animation and sit invisible.
  public getAssets(): SceneAsset[] {
    return this.assets.value.map(a => {
      const copy = { ...a };
      delete copy.isRemoving;
      delete copy.removalTimeoutId;
      delete copy.silentExit;
      return copy;
    });
  }

  public setAssets(assets: SceneAsset[]): void {
    this.exitAssets(new Set(assets.map(a => a.id)));
    this.cancelAllAssetRemovals();
    this.assets.value = [...assets];
  }

  /**
   * Empty the stage, letting the backdrop out last. A background is not dropped on the spot but
   * held, silently on its way out: one staged in the same task (the next scene's opening paragraph,
   * a room default, the `forest` of `false, forest`) takes over from it like any background change,
   * and one left unclaimed goes at the end of the task. Dropping it outright left the incoming
   * background fading in over an empty black stage. Staged again, the same background just stays.
   */
  public clearAssets(): void {
    const held = this.assets.value.filter(a => a.bg && (!a.isRemoving || a.silentExit) && !this.isUnpainted(a));
    for (const asset of this.assets.value) {
      if (held.includes(asset)) continue;
      if (!asset.isRemoving) this.game.trigger('asset_exit', asset);
      this.cancelScheduledAssetRemoval(asset);
    }
    this.assets.value = held;
    for (const asset of held) this.dropCoveredAsset(asset, 0);
  }

  // Active colour grade, saved with the run (no @Skip, same as `assets` above). null = daylight.
  public sceneGrade: Ref<SceneGradeState | null> = ref(null);

  // Ambient particles over the scene backgrounds ({ambient: "fireflies"}), saved with the run like
  // the grade and independent of it — an indoor dusk has no fireflies. null = none.
  public sceneAmbient: Ref<SceneAmbientState | null> = ref(null);

  // True while the grade is anything but daylight, including mid-fade. Art elements read this to
  // decide whether to reference the colour-matrix filter at all, so daylight costs no filter passes.
  // Presentation only — SceneGradeFilter owns it, and it is rebuilt from sceneGrade on mount.
  @Skip()
  public gradeActive: Ref<boolean> = ref(false);

  // Ids of staged `bg` assets that are fully on screen: entered, opaque, not leaving. While any is,
  // Exploration hides the map beneath. It draws nothing the player can see, but its layers still
  // hold compositor tile memory, and on phones that pushes a busy scene over the cap (actors blink).
  // Presentation only — BackgroundAsset owns it.
  @Skip()
  public coveringBackdrops: Ref<Set<string>> = ref(new Set());

  // One-shot animations are events, not state: nothing here is saved, so loading a save can never
  // replay a lunge. Actor requests are keyed by character id and consumed by that actor's slot.
  @Skip()
  public actorAnimRequests: Ref<Record<string, ActorAnimRequest>> = ref({});
  // One slot per effect, not a shared one: a paragraph that shakes AND flashes (take_damage flashes)
  // sets both in the same tick, and a watcher only ever sees the last write to a single ref.
  @Skip()
  public screenShakeFx: Ref<ScreenShakeRequest | null> = ref(null);
  @Skip()
  public screenFlashFx: Ref<ScreenFlashRequest | null> = ref(null);
  @Skip()
  private fxSeq = 0;

  // `move = blink` on a slot move ("cheshyra->pos5(move = blink)"): how the NEXT move plays. Like the
  // one-shots it is an event, never saved; the slot takes it when its position changes.
  @Skip()
  private actorMoveStyles: Record<string, string> = {};

  /** The move style queued for this actor's next slot change, removed as it is read. */
  public takeActorMoveStyle(charId: string): string | undefined {
    const style = this.actorMoveStyles[charId];
    delete this.actorMoveStyles[charId];
    return style;
  }

  /** Strip `move` from actor props (it is never saved) and return the style it names. */
  private takeMoveProp(charId: string, props: Record<string, any> | undefined): string | undefined {
    if (!props || props.move === undefined) return undefined;
    const style = String(props.move);
    delete props.move;
    if (style === 'blink') return style;
    gameLogger.warn(`[actor] Unknown move "${style}" for "${charId}". Valid: blink`);
    return undefined;
  }

  /** Play a one-shot animation on a staged actor (ONE_SHOT_ANIMS: lunge, recoil, hop, tumble, flicker…). */
  public playActorAnim(charId: string, anim: string, opts: { duration?: number; intensity?: number; facing?: string } = {}): void {
    if (!ONE_SHOT_ANIMS.includes(anim)) {
      gameLogger.warn(`[animate] Unknown animation "${anim}" for "${charId}". Valid: ${ONE_SHOT_ANIMS.join(', ')}`);
      return;
    }
    this.actorAnimRequests.value = {
      ...this.actorAnimRequests.value,
      [charId]: { anim, duration: opts.duration, intensity: opts.intensity, facing: opts.facing, seq: ++this.fxSeq },
    };
  }

  /** Called by the actor's slot once it has started the animation. */
  public consumeActorAnim(charId: string, seq: number): void {
    const current = this.actorAnimRequests.value[charId];
    if (!current || current.seq !== seq) return;
    const { [charId]: _done, ...rest } = this.actorAnimRequests.value;
    this.actorAnimRequests.value = rest;
  }

  // `anim`, `anim_duration`, `anim_intensity` and `anim_facing` ride along in actor props ("chimera(anim=lunge)")
  // but must never land on the saved slot — strip them here and queue the one-shot instead.
  private takeOneShotProps(charId: string, props: Record<string, any> | undefined): void {
    if (!props || props.anim === undefined) return;
    const anim = String(props.anim);
    const opts = { duration: props.anim_duration, intensity: props.anim_intensity, facing: props.anim_facing != null ? String(props.anim_facing) : undefined };
    delete props.anim; delete props.anim_duration; delete props.anim_intensity; delete props.anim_facing;
    if (anim && anim !== 'none') this.playActorAnim(charId, anim, opts);
  }

  /** Shake the scene art (background + actors); dialogue and UI stay still. */
  public screenShake(intensity: number = 0.5, duration: number = 0.45): void {
    this.screenShakeFx.value = { intensity, duration, seq: ++this.fxSeq };
  }

  /** Pulse the scene art to a colour and back to the current grade. "red", "white" or any grade preset. */
  public screenFlash(value: string = 'red', duration: number = 0.5): void {
    const [id, amountStr] = String(value).split('#');
    const base = FLASH_PRESETS[id.trim()] ?? GRADE_PRESETS[id.trim()];
    if (!base) {
      gameLogger.warn(`[screen_flash] Unknown colour "${id.trim()}". Valid: ${[...Object.keys(FLASH_PRESETS), ...Object.keys(GRADE_PRESETS)].join(', ')}`);
      return;
    }
    const amount = amountStr === undefined ? 1 : parseFloat(amountStr);
    this.screenFlashFx.value = { grade: this.lerpGrade(IDENTITY_GRADE, base, isNaN(amount) ? 1 : amount), duration, seq: ++this.fxSeq };
  }

  /**
   * Set the scene colour grade. Accepts a preset id ("night"), a preset with strength
   * ("night#0.5"), false/"none" to clear, or an object for manual control.
   * `instant` skips the crossfade, mirroring setMusic's disableTransition.
   */
  public setGrade(val: string | boolean | Record<string, any> | null, instant: boolean = false): void {
    const resolved = this.resolveGrade(val);
    if (instant) resolved.duration = 0;
    this.sceneGrade.value = resolved;
  }

  /**
   * Set the ambient particles over scene backgrounds: "fireflies", "motes" or "embers", with an
   * optional density multiplier ("fireflies#0.5"). false/"none" clears. Unknown values are a no-op.
   */
  public setAmbient(val: string | boolean | null): void {
    if (val === false || val === null || val === undefined || val === '' || val === 'none') {
      this.sceneAmbient.value = null;
      return;
    }
    const [kindStr, densityStr] = String(val).split('#');
    const kind = kindStr.trim() as AmbientKind;
    if (!AMBIENT_KINDS.includes(kind)) {
      gameLogger.warn(`Unknown ambient "${kind}". Valid: ${AMBIENT_KINDS.join(', ')}`);
      return;
    }
    const density = densityStr === undefined ? 1 : parseFloat(densityStr);
    this.sceneAmbient.value = { kind, density: isNaN(density) ? 1 : Math.max(0, density) };
  }

  /** Null while no ambient particles are up. */
  public getAmbient(): SceneAmbientState | null {
    return this.sceneAmbient.value;
  }

  /** Null while the scene is at daylight, so callers can test it directly. */
  public getGrade(): SceneGradeState | null {
    const active = this.sceneGrade.value;
    return (!active || isIdentityGrade(active.grade)) ? null : active;
  }

  // Clearing resolves to an identity grade rather than null so the fade-out length survives —
  // a null payload would carry no duration and snap.
  private resolveGrade(raw: string | boolean | Record<string, any> | null): SceneGradeState {
    const cleared = (): SceneGradeState => ({ grade: { ...IDENTITY_GRADE }, duration: GRADE_FADE_DURATION });
    // Returning the same object reference leaves the watch unfired, so a bad value is a no-op
    // rather than silently wiping whatever mood the scene was in.
    const unchanged = (): SceneGradeState => this.sceneGrade.value ?? cleared();
    if (raw === false || raw === null || raw === undefined || raw === '') return cleared();

    let duration = GRADE_FADE_DURATION;
    let grade: SceneGrade;

    if (typeof raw === 'string') {
      const [presetId, amountStr] = raw.split('#');
      const preset = GRADE_PRESETS[presetId.trim()];
      if (!preset) {
        gameLogger.warn(`Unknown grade preset "${presetId.trim()}". Valid: ${Object.keys(GRADE_PRESETS).join(', ')}`);
        return unchanged();
      }
      const amount = amountStr === undefined ? 1 : parseFloat(amountStr);
      grade = this.lerpGrade(IDENTITY_GRADE, preset, isNaN(amount) ? 1 : amount);
    } else if (typeof raw === 'object') {
      const base = raw.preset ? GRADE_PRESETS[String(raw.preset).trim()] : IDENTITY_GRADE;
      if (!base) {
        gameLogger.warn(`Unknown grade preset "${raw.preset}". Valid: ${Object.keys(GRADE_PRESETS).join(', ')}`);
        return unchanged();
      }
      const amount = typeof raw.amount === 'number' ? raw.amount : 1;
      grade = this.lerpGrade(IDENTITY_GRADE, base, amount);

      // Explicit fields override the preset.
      for (const key of ['brightness', 'saturate', 'contrast', 'hue', 'tint_amount', 'shadow_amount',
        'highlight_amount', 'sky_amount', 'vignette', 'rays', 'rays_angle', 'prism', 'actor_strength'] as const) {
        if (typeof raw[key] === 'number') grade[key] = raw[key];
      }
      // Hex colours: `tint` fills r/g/b, the others fill <name>_r/_g/_b.
      for (const name of ['tint', 'shadow', 'highlight', 'sky_top', 'sky_mid', 'sky_bottom'] as const) {
        if (typeof raw[name] !== 'string') continue;
        const rgb = this.parseHexColor(raw[name]);
        if (!rgb) {
          gameLogger.warn(`Invalid grade ${name} "${raw[name]}" — expected a hex colour like #16264f.`);
          continue;
        }
        if (name === 'tint') Object.assign(grade, rgb);
        else Object.assign(grade, { [`${name}_r`]: rgb.r, [`${name}_g`]: rgb.g, [`${name}_b`]: rgb.b });
      }
      if (typeof raw.duration === 'number') duration = raw.duration;
    } else {
      // `true` and anything else unusable
      gameLogger.warn(`Invalid grade value: ${JSON.stringify(raw)}. Expected a preset id, false, or an object.`);
      return unchanged();
    }

    return { grade, duration };
  }

  private lerpGrade(_from: SceneGrade, to: SceneGrade, t: number): SceneGrade {
    // Every caller scales from daylight; strength keeps colours, the ray angle and actor_strength.
    return gradeAtStrength(to, t);
  }


  private parseHexColor(hex: string): { r: number, g: number, b: number } | null {
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
    if (!m) return null;
    let body = m[1];
    if (body.length === 3) body = body.split('').map(c => c + c).join('');
    return {
      r: parseInt(body.slice(0, 2), 16),
      g: parseInt(body.slice(2, 4), 16),
      b: parseInt(body.slice(4, 6), 16),
    };
  }

  get global() {
    return Global.getInstance();
  }

  // ignore types
  public _loadAndSetDungeonActual(dungeonId: string) {

    if (this.game.coreSystem.stateLoading.value && this.currentDungeon.value?.id === dungeonId) {
      gameLogger.warn(`Dungeon ${dungeonId} is already loading or loaded.`);
      return;
    }
    // Every dungeon's lines are in by the time the first dungeon is built: read marks and talk events once.
    this.contentGraph.build();
    const dungeonFabric = new DungeonFabric();
    this.currentDungeon.value = dungeonFabric.createDungeon(dungeonId);

  }


  // ID of the currently active dungeon, part of saved state
  public currentDungeonId: Ref<string | null> = ref(null);
  // ID of the current room in the active dungeon, part of saved state
  public currentRoomId: Ref<string | null> = ref(null);
  // The room the player was in immediately before the current one — powers the _previous_room
  // condition (e.g. entry flavor gated on which door you came through). Saved with the game
  // like currentRoomId (no @Skip), so it survives a reload.
  public previousRoomId: Ref<string | null> = ref(null);

  // if it's the first scene in the event.
  public isRootScene: Ref<boolean> = ref(false);

  // events
  public currentSceneId: Ref<string | null> = ref(null);
  public currentSceneIdAnimated: Ref<string | null> = ref(null);
  /** Dev "Skip read": the paragraph on screen when the dialogue box should advance it by itself. */
  @Skip()
  public skipReadSceneId: Ref<string | null> = ref(null);
  public talkingCharacterId: Ref<string | null> = ref(null);
  public sceneSlots: Ref<SceneSlot[]> = ref([]);
  // Characters listed in the scene's actor panel without being staged as art — someone present in
  // the fiction who has no portrait on stage. Scene-scoped, so it clears with the actors.
  public panelActors: Ref<string[]> = ref([]);

  // Flag to skip enter animations when loading a save
  @Skip()
  public isLoadingSave: Ref<boolean> = ref(false);

  // Graceful scene exit: while true the dialogue is fading out (.overlay-closing) and
  // actors are playing their exit animations; the real teardown runs when it clears.
  @Skip()
  public isEventClosing: Ref<boolean> = ref(false);
  @Skip()
  private eventCloseTimeout: number | null = null;
  /** exitEvent already fired event_exit_before for the event now closing, so resetEvent must not fire it again. */
  @Skip()
  private eventExitAnnounced = false;
  /** A replay closed: both exit emitters already fired for the event still on stage, so the next reset skips them. */
  @Skip()
  private eventAlreadyEnded = false;
  private static readonly EVENT_CLOSE_MS = 400;


  // Slot templates storage (defined slots that can be referenced by id)
  @Skip()
  public characterSlotTemplates: Map<string, Partial<CharacterSceneSlotObject>> = new Map();

  @Skip()
  private warnedSpeakerIds = new Set<string>();

  // Null, never a throw, for an id that names no live character: the overlay reads this while it
  // renders, and a save can carry a speaker its game no longer has.
  @Skip()
  public talkingCharacter: ComputedRef<Character | null> = computed(() => {
    const id = this.talkingCharacterId.value;
    if (!id) {
      return null;
    }
    const character = this.game.characterSystem.characters.value.get(id);
    if (!character && !this.warnedSpeakerIds.has(id)) {
      this.warnedSpeakerIds.add(id);
      gameLogger.warn(`Speaker "${id}" is not a character in the game.`);
    }
    return character ?? null;
  });

  /** Dev playtests: the speaker id of a line whose speaker is not in the game, shown as a placeholder tag. */
  @Skip()
  public missingSpeakerId: ComputedRef<string | null> = computed(() => {
    const id = this.talkingCharacterId.value;
    if (!id || this.talkingCharacter.value || !this.game.isDevMode()) {
      return null;
    }
    return id;
  });

  // Where the story resumes once a delayed branch action (battle, exchange…) finishes.
  // Scoped to the scene it was clicked from so an unrelated later nextScene can't consume
  // it. Saved on purpose — a save can land between the click and the action finishing.
  public pendingResume: { fromSceneId: string | null; target: string } | null = null;

  /** Record the branch to resume into after a delayed branch action completes. */
  public noteBranchResume(target: string): void {
    this.pendingResume = { fromSceneId: this.currentSceneId.value, target };
  }

  // The moves ({scene}, {enter}…) of a click whose window holds the flow, played by resumeFlow.
  // Saved on purpose — the reward popup or an exchange can be open in a save, and reopens on load.
  public flowHold: { fromSceneId: string | null; actions: Record<string, any> } | null = null;

  /** The click whose delayed actions are running now (resolveActions); a hold there keeps its moves. */
  @Skip()
  private flowBatch: FlowBatch | null = null;

  public beginFlowBatch(): FlowBatch {
    const batch: FlowBatch = { held: false, released: false, instant: false, outer: this.flowBatch };
    this.flowBatch = batch;
    return batch;
  }

  public endFlowBatch(batch: FlowBatch): void {
    if (this.flowBatch === batch) this.flowBatch = batch.outer;
  }

  /**
   * Called by a delayed action that opens a window the player must close (rewards, an exchange, a
   * mini-game): the story stays on the paragraph until resumeFlow, and the moves clicked with it wait.
   */
  public holdFlow(): void {
    if (this.flowBatch) {
      this.flowBatch.held = true;
      this.flowBatch.released = false;
      return;
    }
    this.flowHold = { fromSceneId: this.currentSceneId.value, actions: {} };
  }

  /** The window that called holdFlow closed: play the moves it held, or the next paragraph. */
  public resumeFlow(instant: boolean = false): void {
    // Still inside the click that held (a refusal before the window opened): that click goes on
    // by itself once its other actions return.
    if (this.flowBatch?.held) {
      this.flowBatch.released = true;
      this.flowBatch.instant = instant;
      return;
    }
    const hold = this.flowHold;
    this.flowHold = null;
    if (hold && hold.fromSceneId === this.currentSceneId.value && Object.keys(hold.actions).length) {
      this.game.logicSystem.dispatchHeldActions(hold.actions);
      return;
    }
    this.nextScene(instant);
  }

  public cachedText: Ref<string | null> = ref("");
  public cachedFlashArray: Ref<string[]> = ref([]);
  public delayedActionObject: Record<string, any> = {};
  public reloadActionObject: Record<string, any> = {};
  public activeDungeonId: Ref<string | null> = ref(null);
  public activeRoomId: Ref<string | null> = ref(null);

  // Resolved on arrival, not at render: the log keeps these strings, and a paragraph read back
  // later must show its |placeholders| as they stood when the flash fired.
  public addFlash(flash: string) {
    this.cachedFlashArray.value.push(this.game.logicSystem.resolveString(flash, true).output);
  }

  // assets
  public assets: Ref<SceneAsset[]> = ref([]);

  @Skip()
  public assetsMap: Map<string, AssetObject> = new Map();


  @Skip()
  public choiceType: ComputedRef<ChoiceType> = computed(() => {
    if (this.currentSceneId.value) {
      return "scene";
    }
    return "encounter";
  });
  @Skip()
  public relevantChoices: ComputedRef<Choice[] | Choice | null> = computed(() => {
    if (this.currentSceneId.value) {
      return this.eventChoices.value;
    }
    return this.encounterChoices.value;
  });

  @Skip()
  public encounterChoices: ComputedRef<Choice[]> = computed(() => {
    return this.activeEncounter.value?.choices || [];
  });

  @Skip()
  eventChoices: Ref<Choice | Choice[] | null> = ref(null);






  public resolveSceneId(value: string): { sceneId: string | null, dungeonId: string | null } {
    let anchor = "";
    let sceneId;
    let realSceneId = "";
    let dungeonId = null;

    // Special case: "next" - get next scene from current scene
    if (value === "next") {
      const currentSceneId = this.currentSceneId.value;
      if (!currentSceneId) {
        gameLogger.warn("Cannot resolve 'next' - no current scene");
        return { sceneId: null, dungeonId: null };
      }
      const nextSceneId = this.getNextSceneId(currentSceneId);
      if (!nextSceneId) {
        return { sceneId: null, dungeonId: null };
      }
      return { sceneId: nextSceneId, dungeonId: null };
    }

    // Special case: "shift:x" - get block shifted by x from current scene
    if (value.startsWith("shift:")) {
      const shiftValue = value.substring(6); // Remove "shift:" prefix
      const shift = parseInt(shiftValue);
      if (isNaN(shift)) {
        gameLogger.error(`Invalid shift value: ${shiftValue}`);
        return { sceneId: null, dungeonId: null };
      }
      const currentSceneId = this.currentSceneId.value;
      if (!currentSceneId) {
        gameLogger.warn("Cannot resolve shift - no current scene");
        return { sceneId: null, dungeonId: null };
      }
      const blockId = this.getBlockId(currentSceneId, shift);
      if (!blockId) {
        return { sceneId: null, dungeonId: null };
      }
      return { sceneId: blockId, dungeonId: null };
    }

    let parts = value.split(".");

    let firstChar = value.charAt(0);
    if (firstChar == "&") {
      // case 1a: anchor without dungeon: &my_anchor
      if (parts.length == 1) {
        anchor = value.slice(1);
        // A room-object choice (`!hug{scene: "&x"}`) fires between scenes, when activeDungeonId is null.
        dungeonId = (this.activeDungeonId.value || this.currentDungeonId.value)!;
        // case 1b: anchor with dungeon: &my_dungeon.my_anchor
      } else if (parts.length == 2) {
        anchor = parts[1];
        dungeonId = parts[0].slice(1);
      } else {
        gameLogger.error(`resolveSceneId: invalid anchor reference "${value}" — an anchor may have at most one "." (dungeon.anchor).`);
        return { sceneId: null, dungeonId: null };
      }
      const lines = dungeonId ? this.dungeonLines.get(dungeonId) : null;
      if (!lines) {
        // The common real failure the old "dungeon null" throw hid: a `&anchor` resolved with no
        // active dungeon. Name the ref + active scene so it is locatable, and degrade gracefully.
        gameLogger.error(`resolveSceneId: cannot resolve anchor "${value}" — no loaded lines for dungeon "${dungeonId ?? 'null (no active dungeon)'}" (referenced from scene "${this.currentSceneId.value ?? 'none'}").`);
        return { sceneId: null, dungeonId: null };
      }
      for (const [id, line] of lines) {
        if (line.anchor == anchor) {
          return { sceneId: id, dungeonId: dungeonId };
        }
      }
      // No PROSE anchor with this name — fall through to the scene-id builder below. Choice-menu
      // anchors (`&x` before a `~choice` block) carry no `line.anchor`; they resolve via the
      // "#<room>.&x.1.1.1" form that createChoices() understands, so falling through is REQUIRED
      // (returning null here would break every {choices:"&x"} menu). A genuinely-missing anchor
      // therefore fails downstream rather than here.
    }


    // case 2: just scene without room or dungeon: my_scene
    if (parts.length == 1) {
      realSceneId = value;
      if (firstChar == "#") {
        realSceneId = realSceneId.slice(1);
      }
      let roomId = Game.getInstance().dungeonSystem.activeRoomId.value || Game.getInstance().dungeonSystem.currentRoomId.value;
      realSceneId = "#" + roomId + "." + realSceneId + ".1.1.1";
      return { sceneId: realSceneId, dungeonId: null };
    }


    // case 3a: full scene id without dungeon: #my_room.my_scene.1.1.2
    if (parts.length == 5) {
      // Check if value already starts with #
      realSceneId = value.startsWith("#") ? value : "#" + value;
      dungeonId = null;
      // case 3b: full scene id with dungeon: #my_dungeon.my_room.my_scene.1.1.2
    } else if (parts.length == 6) {
      // Check if parts[0] already starts with #
      const firstPart = parts[0].startsWith("#") ? parts[0].slice(1) : parts[0];
      realSceneId = "#" + parts[1] + "." + parts[2] + "." + parts[3] + "." + parts[4] + "." + parts[5];
      dungeonId = firstPart;
    }
    // case 4a: scene name without dungeon: my_room.my_scene (leading # tolerated)
    else if (parts.length == 2) {
      const room = parts[0].startsWith("#") ? parts[0].slice(1) : parts[0];
      sceneId = room + "." + parts[1];
      dungeonId = null;
      // case 4b: scene name with dungeon: my_dungeon.my_room.my_scene (leading # tolerated)
    } else if (parts.length == 3) {
      sceneId = parts[1] + "." + parts[2];
      dungeonId = parts[0].startsWith("#") ? parts[0].slice(1) : parts[0];
    }
    if (!realSceneId) {
      realSceneId = "#" + sceneId + ".1.1.1";
    }
    return { sceneId: realSceneId, dungeonId: dungeonId };
  }


  // 0 - no choices, 1 - choices, 2 - choices over
  isChoices: number = 0;

  // Resolves a friendly scene id (scene / room.scene / dungeon.room.scene / &anchor /
  // next / shift:x / full #id) then plays it — the same two steps the `scene` action does.
  public playSceneResolver(value: string | null, dungeonId: string | null = null, options?: ScenePlayOptions) {
    if (!value) {
      this.playScene(null, dungeonId);
      return;
    }
    const resolved = this.resolveSceneId(value);
    this.playScene(resolved.sceneId, dungeonId ?? resolved.dungeonId, options);
  }

  public playScene(sceneId: string | null, dungeonId: string | null, options?: ScenePlayOptions) {

    this.game.setState('hide_events', false);
    this.game.setState('hide_dialogue', false);

    this.cancelPathMovement();

    if (!sceneId) {
      this.exitEvent();
      return;
    }

    // A new scene supersedes any in-flight graceful exit — it replaces the old outright. That exit was
    // announced and its cast already sent off, so the closed event still gets its event_exit_after.
    if (this.eventCloseTimeout !== null && this.eventExitAnnounced) {
      this.game.trigger('event_exit_after', this.currentSceneId.value ?? '');
    }
    this.eventAlreadyEnded = false;
    this.cancelPendingExit();

    // options.root=false plays the scene as a cutaway: no root-scene staging (default
    // dungeon/room assets, dungeon music, scene_play default actors). Used by battle
    // systems playing scenes over a running fight.
    let isRootScene = options?.root ?? this.isRootScene.value;
    //console.warn("isRootScene", isRootScene);

    // The paragraph this one is reached from. A replayed checkpoint restores its own id here, so a
    // replay never reads as coming from another scene.
    const cameFrom = this.currentSceneId.value;
    const cameFromDungeon = this.activeDungeonId.value;

    this.isChoices = 0;
    // The previous paragraph's delayed actions must not leak into this one: its text runs actions
    // before they are recomputed below, and {choices} builds its menu through createChoices, which
    // would otherwise turn the old {battle} / {fish} back into this paragraph's Continue.
    this.delayedActionObject = {};
    this.cachedFlashArray.value = [];



    // Reset animated scene ID when starting a new scene
    this.currentSceneIdAnimated.value = null;

    // Reset the isLoadingSave flag to ensure enter animations play for new scenes
    // (only the initially loaded scene should skip enter animations)
    this.isLoadingSave.value = false;

    // Complete all ongoing character animations immediately to prevent animations
    // carrying over into the new scene
    this.completeAllCharacterAnimations();

    let parts = sceneId.split(".");

    let dungeonUsedId = this.getDungeonId(dungeonId);


    // check if dungeon actually exists
    if (!this.dungeonDatas.value.has(dungeonUsedId)) {
      gameLogger.error(`Dungeon '${dungeonUsedId}' does not exist. Skipping scene '${sceneId}'.`);
      return;
    }

    let line = this.getLineByDungeonId(sceneId, dungeonUsedId);
    // check if scene actually exists
    if (!line) {
      gameLogger.error(`Scene '${sceneId}' does not exist in dungeon '${dungeonUsedId}'. Skipping scene '${sceneId}'.`);
      return;
    }

    // Handle {intro: true} — redirect to block 2 on repeat visits
    if (line.params?.intro && sceneId.endsWith(".1.1.1")) {
      const isVisited = this.usedDungeonData.value.visitedEvents.has(sceneId);
      if (isVisited) {
        const block2Id = sceneId.replace(/\.1\.1\.1$/, ".1.2.1");
        const block2Line = this.getLineByDungeonId(block2Id, dungeonUsedId);
        if (block2Line) {
          this.playScene(block2Id, dungeonUsedId, options);
          return;
        } else {
          gameLogger.error(`Scene '${sceneId}' has {intro: true} but no block 2 scene '${block2Id}' exists.`);
          return;
        }
      }
    }

    gameLogger.info(`[scene] Playing scene: "${sceneId}" (dungeon "${dungeonUsedId}")`);
    let proceed = this.game.trigger('scene_play_before', sceneId, dungeonUsedId, isRootScene, line.anchor ?? '');
    if (!proceed) {
      return;
    }

    // put game state change after here
    this.game.coreSystem.setState('block_party_inventory', true);

    // close progression window
    this.game.coreSystem.setState('progression_state', null);

    //this.talkingCharacterId.value = null;
    this.currentSceneId.value = sceneId;

    // A scene's first paragraph marks its room event as played before the paragraph's own
    // redirect, gate or skip can send the reader elsewhere. Marked any later, an event whose
    // opening paragraph redirects is never exhausted, and triggerEvent restarts it every time
    // the scene ends.
    if (sceneId.endsWith(".1.1.1")) {
      this.usedDungeonData.value.addVisitedEvent(sceneId);
    }
    this.activeRoomId.value = parts[0].slice(1);
    this.activeDungeonId.value = dungeonUsedId;

    let { output, actions } = this.game.logicSystem.resolveString(line.val, true);
    const prefixedOutput = output;
    const talk = this.game.logicSystem.resolveTalkingCharacter(output);
    output = talk.text;

    // A paragraph is skipped when it resolved to empty (e.g. inline if{} produced no text), or
    // when it is an `id!:` party line and that character is not in the party — the latter drops
    // its actions too. A skipped paragraph still owns its menu (its `>` choices, or the next
    // row's `~` branches when it ends its block): the text already on screen stays and the menu
    // is offered under it. Without a menu the reader moves straight on.
    const skipped = talk.absent || (!output.trim() && Object.keys(actions).length === 0);
    if (skipped) {
      if (!this.hasOwnMenu(sceneId, dungeonUsedId)) {
        this.playScene(this.getNextSceneId(sceneId), dungeonUsedId, options);
        return;
      }
      actions = {};
    } else {
      this.talkingCharacterId.value = talk.id;
    }

    // Check for {redirect} first. If there's then resolve and return immediately.
    if (actions["redirect"]) {
      gameLogger.info(`[redirect] Redirecting to scene: "${actions["redirect"]}"`);
      this.game.logicSystem.resolveActions(actions);
      return;
    }

    // Gates run before the paragraph renders and before any of its actions fire, so a
    // gated paragraph shows nothing and changes nothing — the reader goes elsewhere
    // instead. currentSceneId is already set above, so a gate returning "shift:1"
    // resolves relative to the paragraph being gated.
    let gateTarget = this.game.logicSystem.runGates(actions, { sceneId, dungeonId: dungeonUsedId });
    if (gateTarget) {
      this.playSceneResolver(gateTarget, dungeonUsedId);
      return;
    }

    if (devLogOn) devLogParagraph(sceneId, dungeonUsedId, skipped ? null : talk.id, skipped ? '' : output);
    const readBefore = !skipped && this.game.isDevMode() && markRead(dungeonUsedId, line.val);

    if (isRootScene) {

      // real scene: the dungeon's and the current room's default assets
      if (!this.game.getState('replay_mode')) {
        if (this.currentDungeon.value?.default_assets?.length) {
          this.addAssets(this.currentDungeon.value.default_assets);
        }
        if (this.currentRoom.value?.defaultAssets && this.currentRoom.value?.defaultAssets.length > 0) {
          this.addAssets(this.currentRoom.value.defaultAssets);
        }
      }

      // replay mode: a gallery replay never enters the dungeon (no room events, no side effects), so
      // currentDungeon / currentRoom are still wherever the player is. Read the replayed dungeon's and
      // room's own defaults from their data instead: assets, music and ambience.
      else {
        const config = this.dungeonLines.get(dungeonUsedId)?.get('_config_')?.params as DungeonConfigParsed;
        const roomObject = this.dungeonRooms.get(dungeonUsedId)?.get(this.activeRoomId.value) || null;

        if (config?.default_assets?.length) {
          this.addAssets(config.default_assets);
        }
        if (roomObject?.default_assets?.length) {
          this.addAssets(roomObject.default_assets);
        }
        if (config?.music) {
          this.game.setMusic(config.music);
        }

        // ambience: the replayed place's default_sounds, not the player's real location's
        const want = [...new Set([...(config?.default_sounds ?? []), ...(roomObject?.default_sounds ?? [])])];
        const gone = this.ambienceIds.filter(id => !want.includes(id));
        if (gone.length) this.game.coreSystem.stopSounds(gone);
        this.ambienceIds = want;
        if (want.length) this.game.coreSystem.playSounds(want);

        // A gallery scene reached from another scene inherits that scene's stage in play — who is
        // there, how they look, what is behind them. A replay starts it cold, so the header's
        // `replay: {actor: …, attr: …, asset: …}` sets that stage up. It runs in replays only.
        if (line.params?.replay && typeof line.params.replay === 'object') {
          this.game.logicSystem.resolveActions(line.params.replay);
        }
      }
    }

    this.isRootScene.value = false;
    //console.warn("setting isRootScene to false", this.isRootScene.value);

    // scene is committed (past gates/redirects) and about to run its own actions — the point to
    // stage default actors so they precede the scene's asset actions. isRootScene is the value
    // captured at the top, before it was reset above.
    this.game.trigger('scene_play', sceneId, dungeonUsedId, isRootScene, line.anchor ?? '');

    // Dev-only per-paragraph checkpoint: snapshot the state BEFORE this paragraph's actions fire,
    // so Replay paragraph and Back one paragraph can reload and replay it once on clean state.
    // Fire-and-forget — save(game) serializes synchronously here before any await, so no mutation race.
    if (this.game.isDevMode()) {
      const gameId = this.game.coreSystem.gameId;
      const saveOptions = { hidden: true, noNotification: true, forceSave: true };
      this.game.saveGame(nextCheckpointSlot(gameId), saveOptions);
      // A paragraph opening an event, or reached from another scene, starts its scene: Replay scene comes back here.
      const scene = sceneKeyOf(dungeonUsedId, sceneId);
      if (!cameFrom || !cameFromDungeon || sceneKeyOf(cameFromDungeon, cameFrom) !== scene) {
        this.game.saveGame(claimSceneStart(gameId, scene), saveOptions);
      }
    }

    // execute actions
    this.game.logicSystem.resolveActions(actions, true);

    // Only now is it known whether the prefix names a speaker: the paragraph's own actions or a
    // scene_play listener may have just created that character. A dev playtest keeps an id-like
    // prefix (lowercase, not only digits) as a placeholder speaker; prose such as `Note:` or `10:`
    // reads as narration there too, as it does in the real game.
    const idLike = /^[a-z0-9_]*[a-z_][a-z0-9_]*$/.test(talk.id ?? '');
    if (!skipped && talk.id && this.talkingCharacterId.value === talk.id
      && !this.game.characterSystem.characters.value.has(talk.id) && (!this.game.isDevMode() || !idLike)) {
      gameLogger.warn(`[scene] "${sceneId}": "${talk.id}:" names no character, shown as narration.`);
      this.talkingCharacterId.value = null;
      output = prefixedOutput;
    } else if (!skipped && talk.id && this.talkingCharacterId.value === talk.id
      && !this.game.characterSystem.characters.value.has(talk.id)) {
      reportDevProblem('speaker', `No character '${talk.id}'`, { sceneId, dungeonId: dungeonUsedId });
    } else if (talk.id && this.talkingCharacterId.value === talk.id) {
      this.game.narrativeSystem.revealOnTalk(talk.id);
    }

    if (skipped) {
      // The kept text is already typed out — nothing new to animate.
      this.currentSceneIdAnimated.value = sceneId;
    } else {
      this.cachedText.value = output;
    }

    this.delayedActionObject = this.game.logicSystem.getDelayedActions(actions);
    //console.log("delayedActionObject is set to: ", this.delayedActionObject);
    this.reloadActionObject = this.game.logicSystem.getReloadActions(actions);
    // A delayed action (a battle, a shop) is the reader's to start, as a menu is.
    this.skipReadSceneId.value = readBefore && !Object.keys(this.delayedActionObject).length && skipReadOn() ? sceneId : null;

    // When the paragraphs right after this one are skipped and one of them carries a menu, the
    // reader steps onto it now: its menu replaces "continue" under this text, instead of after a
    // click that changes nothing on screen. Standing on it makes its choices resolve "next" and
    // shift: from there. Custom {choices_over} menus and delayed actions keep this paragraph.
    if (this.isChoices !== 2 && !Object.keys(this.delayedActionObject).length) {
      const menuId = this.findSkippedMenu(sceneId, dungeonUsedId);
      if (menuId) {
        this.currentSceneId.value = menuId;
      }
    }

    this.loadDocChoices();


    // if replay mode is enabled and choices are not unlocked, set the choices to not available
    if (this.game.getState('replay_mode') && !this.game.getState('replay_mode_unlock_choices') && Array.isArray(this.eventChoices.value)) {
      for (let choice of this.eventChoices.value) {
        const isVisited = this.game.dungeonSystem.usedDungeonData.value.visitedChoices.has(choice.id);
        if (!isVisited) {
          choice.isAvailable = computed(() => false);
        }
      }
    }






    // force overlay-navigation overlay to be shown to show dialogue box
    this.game.coreSystem.setState('overlay_state', 'overlay-navigation');

    this.game.trigger('scene_play_after', sceneId, dungeonUsedId, isRootScene, line.anchor ?? '');



    // add log for the scene
    if (!skipped) {
      this.addLog(output, false);
    }
  }

  // ignore types
  public loadDocChoices() {
    // create choices for scene 
    if (this.isChoices == 0) {
      this.eventChoices.value = this.createChoices(this.currentSceneId.value);
    } else if (this.isChoices == 1) {
      // merge choices
      let docChoices = this.createChoices(this.currentSceneId.value);
      if (docChoices && Array.isArray(docChoices)) {
        this.eventChoices.value = [...(this.eventChoices.value as Choice[]), ...(docChoices as Choice[])];
      }
    }
    // if isChoices = 2(choices over) then we already have choices, don't create new ones based on the doc
  }

  // ignore types
  /** Dev Play from here: while set, entering a room plays none of its events, so the jump lands on the chosen scene. */
  @Skip()
  public holdRoomEvents = false;

  public triggerEvent() {

    if (this.currentSceneId.value || this.holdRoomEvents) {
      return;
    }
    let room = this.currentRoom.value;
    if (!room) {
      return;
    }
    for (let event of room.events) {
      let isExhausted = false;
      if (!event.repeatable) {
        isExhausted = this.usedDungeonData.value.isEventVisited(event.id);
      }

      if (isExhausted) {
        continue;
      }

      let isViable = this.game.logicSystem.performConditionalEvaluation(event.object);
      if (!isViable) {
        continue;
      }

      this.playScene(event.id, this.currentDungeonId.value);
      break;
    }
  }

  public resetEvent() {
    // Every teardown of an event comes through here, except a replay closing (exitEvent handles that
    // itself). exitEvent announces its own exit, where a listener may still cancel it; anything else that
    // tears an event down, such as an {enter} from inside it, announces it now, before the engine clears
    // anything. A listener cannot stop this teardown. No event is open when the id is only Dev Play
    // from here's stand-in (holdRoomEvents), or when a replay already closed it.
    const endingSceneId = this.currentSceneId.value;
    const announced = this.eventExitAnnounced;
    const closing = !!endingSceneId && !this.eventAlreadyEnded && !this.holdRoomEvents;
    this.eventExitAnnounced = false;
    this.eventAlreadyEnded = false;
    if (closing && !announced) {
      this.game.trigger('event_exit_before', false);
    }

    // A direct reset supersedes any in-flight graceful exit — never tear down twice.
    this.cancelPendingExit();
    // The book reader is scene-hosted — leaving the scene closes the book.
    if (this.game.coreSystem.getState('reading_book')) {
      this.game.coreSystem.setState('reading_book', null);
    }
    // Read before currentSceneId is cleared below. enterRoom calls resetEvent on every step
    // of map movement, so ambience started outside a scene must survive an unscened reset.
    const hadScene = !!this.currentSceneId.value;
    this.talkingCharacterId.value = null;
    this.currentSceneId.value = null;
    this.currentSceneIdAnimated.value = null;
    this.cachedText.value = "";
    this.cachedFlashArray.value = [];
    this.delayedActionObject = {};
    this.reloadActionObject = {};
    this.flowHold = null;
    this.activeDungeonId.value = null;
    this.activeRoomId.value = null;
    this.eventChoices.value = null;
    // Keep actors that are mid-exit: their identity-based removal timers splice them
    // out when the exit animation finishes (the actor layer stays mounted for them).
    // The people of the room stay where they stand: a scene ending must not blink them out and in.
    const residents = new Set(this.residentPlan().map(r => r.char));
    this.sceneSlots.value = this.sceneSlots.value.filter(s => s.isRemoving || residents.has(s.char));
    this.panelActors.value = [];
    // Assets go all at once, so kill their pending timers too: a timer surviving the wipe
    // would fire against the next scene's array and delete a backdrop that re-used the id.
    // The background is the exception — clearAssets holds it for the next scene to take over.
    this.clearAssets();

    // A scene's sounds die with it: its one-shots and the loops it started. Loops started on the
    // map — room and dungeon enter actions, default_sounds, a resumed save — play on. Outside a
    // scene (ordinary room movement, which runs this reset on every step) only one-shots are cut.
    // default_sounds the scene silenced come back.
    this.game.coreSystem.stopSounds(undefined, hadScene ? { keepMapLoops: true } : { keepLooping: true });
    if (hadScene) this.syncAmbience();

    if (this.game.coreSystem.getState('game_state') === "exploration") {
      // reset dungeon music — guarded so a custom game_state (e.g. a battle screen
      // playing cutaway scenes) keeps its own music when those scenes exit
      this.game.setMusic(false);
      this.game.coreSystem.setState('overlay_state', 'overlay-navigation');
    }

    this.game.coreSystem.setState('block_party_inventory', false);

    // The item_view card lives only for the event that showed it.
    this.game.coreSystem.setState('viewed_item', null);
    // Scene points live with the scene: its assets (and any zoom) are gone.
    this.game.scenePointSystem.reset();

    this.isRootScene.value = true;
    //console.warn("setting isRootScene to true", this.isRootScene.value);
    // Every exit announced, and not cancelled, gets its after: exitEvent with no event open included,
    // which used to run every cleanup listener as well (a battle started from a map encounter ends so).
    if (closing || announced) {
      this.game.trigger('event_exit_after', endingSceneId ?? '');
    }
    this.game.trigger('event_idle');
  }

  /**
   * The scene's cast as live Character objects — staged actors first, then the `panel_actor`
   * entries that have no art on stage. Mid-exit actors are included on purpose: they are still
   * on screen playing their exit. Ids are resolved rather than trusted (deleteCharacter drops a
   * character without purging its slot), so a dead id is skipped instead of returned as a hole.
   */
  public getActors(): Character[] {
    const seen = new Set<string>();
    const actors: Character[] = [];
    for (const id of [...this.sceneSlots.value.map(slot => slot.char), ...this.panelActors.value]) {
      if (!id || seen.has(id)) continue;
      const character = this.game.getCharacter(id);
      if (!character) continue;
      seen.add(id);
      actors.push(character);
    }
    return actors;
  }

  /**
   * Instantly remove every staged actor — no exit animations, pending removal
   * timers canceled. Used by systems that need a clean stage (e.g. battle cutaway
   * scenes) before staging their own actors.
   * @param keepExiting - Leave actors that are mid-exit alone (timers intact): they
   * finish their exit animations on their own, and a following scene that re-stages
   * the same character revives them in place, killing the exit early.
   */
  public clearActors(keepExiting: boolean = false): void {
    this.actorAnimRequests.value = {};
    // Panel-only entries have no art and no exit animation, so there is nothing for keepExiting
    // to preserve — they go on either path.
    this.panelActors.value = [];
    if (keepExiting) {
      this.sceneSlots.value = this.sceneSlots.value.filter(s => s.isRemoving);
      return;
    }
    for (const slot of this.sceneSlots.value) {
      this.cancelScheduledRemoval(slot);
    }
    this.sceneSlots.value = [];
  }

  /**
   * Snapshot the live scene machinery so an interrupting scene (e.g. a mid-battle
   * cutaway) can play and the interrupted scene be put back afterward. Transient
   * animation bookkeeping (pending slot/asset removals) is stripped from the copy.
   */
  public captureSceneContext(): SceneContext {
    return {
      sceneId: this.currentSceneId.value,
      activeDungeonId: this.activeDungeonId.value,
      activeRoomId: this.activeRoomId.value,
      cachedText: this.cachedText.value,
      cachedFlashArray: [...this.cachedFlashArray.value],
      delayedActions: { ...this.delayedActionObject },
      reloadActions: { ...this.reloadActionObject },
      eventChoices: this.eventChoices.value,
      isChoices: this.isChoices,
      sceneSlots: this.sceneSlots.value.map(({ isRemoving, removalTimeoutId, ...slot }) => ({ ...slot })),
      panelActors: [...this.panelActors.value],
      assets: this.assets.value.map(({ isRemoving, ...asset }) => ({ ...asset })),
      talkingCharacterId: this.talkingCharacterId.value,
    };
  }

  /**
   * Restore a captured scene context WITHOUT replaying the paragraph — no actions
   * re-run, no enter animations. Safe to call synchronously from an `event_idle`
   * listener: currentSceneId is set back before `exitEvent` reaches `triggerEvent`,
   * so no room event can fire in the gap.
   */
  public restoreSceneContext(ctx: SceneContext): void {
    // pending removal timers on the outgoing slots and assets would fire against the
    // restored array — cancel them before swapping
    for (const slot of this.sceneSlots.value) {
      this.cancelScheduledRemoval(slot);
    }
    this.exitAssets(new Set(ctx.assets.map(a => a.id)));
    this.cancelAllAssetRemovals();
    this.currentSceneId.value = ctx.sceneId;
    // matching animated id suppresses the scene-enter animation replay
    this.currentSceneIdAnimated.value = ctx.sceneId;
    this.activeDungeonId.value = ctx.activeDungeonId;
    this.activeRoomId.value = ctx.activeRoomId;
    this.cachedText.value = ctx.cachedText;
    this.cachedFlashArray.value = [...ctx.cachedFlashArray];
    this.delayedActionObject = { ...ctx.delayedActions };
    this.reloadActionObject = { ...ctx.reloadActions };
    this.eventChoices.value = ctx.eventChoices;
    this.isChoices = ctx.isChoices;
    this.sceneSlots.value = ctx.sceneSlots.map(s => ({ ...s }));
    this.panelActors.value = [...(ctx.panelActors || [])];
    this.assets.value = ctx.assets.map(a => ({ ...a }));
    this.talkingCharacterId.value = ctx.talkingCharacterId;
    this.isRootScene.value = !ctx.sceneId;
  }

  // Scene Slot Helper Methods

  /**
   * Complete all ongoing character transition animations immediately.
   * This is called when a new scene starts to prevent animations from carrying over.
   * Note: Idle animations (loops) are NOT killed, only transitions (enter/exit/move).
   */
  private completeAllCharacterAnimations(): void {
    // Get only top-level animations from global timeline (nested=false)
    // This prevents killing individual tweens inside repeating timelines
    // Parameters: getChildren(nested, tweens, timelines)
    gsap.globalTimeline.getChildren(false, true, true).forEach((anim: any) => {
      // Skip repeating animations (idle loops) - only kill one-time transitions
      // Idle animations have repeat: -1, transitions have no repeat or finite repeat
      // Check both tweens and timelines (timelines use _repeat, tweens use repeat())
      const repeatValue = typeof anim.repeat === 'function' ? anim.repeat() : anim._repeat;
      if (repeatValue === -1) {
        // This is an idle loop animation (either tween or timeline), keep it running
        return;
      }

      // Kill one-time transition animations (enter/exit/move)
      anim.progress(1);  // Jump to end state
      anim.kill();       // Remove the animation
    });
  }

  /**
   * Cancel scheduled removal for a slot
   */
  private cancelScheduledRemoval(slot: SceneSlot): void {
    if (slot.isRemoving) {
      delete slot.isRemoving;

      // Cancel the scheduled removal timeout
      if (slot.removalTimeoutId !== undefined) {
        clearTimeout(slot.removalTimeoutId);
        delete slot.removalTimeoutId;
      }
    }
  }

  /**
   * Parse actor string syntax: "character1->slot1(x=30, transition=fade)"
   * Supports: "char->slotId" or "char->slotId(prop=value, prop=value)"
   */
  // ignore types
  public parseActorString(spec: string): SceneSlot | null {
    const arrowMatch = spec.match(/^(.+?)->(.+)$/);
    if (!arrowMatch) {
      gameLogger.error(`Invalid actor spec format: ${spec}`);
      return null;
    }

    const charId = arrowMatch[1].trim();
    const slotPart = arrowMatch[2].trim();

    // Check if there are inline properties: "slotId(prop=value, ...)"
    const bracketMatch = slotPart.match(/^([^\(]+)(?:\(([^\)]+)\))?$/);
    if (!bracketMatch) {
      gameLogger.error(`Invalid slot format: ${slotPart}`);
      return null;
    }

    const slotId = bracketMatch[1].trim();
    const propsString = bracketMatch[2];

    // Start with default values
    let slotData: any = {};

    // Load template slot if exists
    const template = this.characterSlotTemplates.get(slotId);
    if (template) {
      slotData = { ...template };
    }

    // Parse inline properties if present
    if (propsString) {
      const props = this.parseInlineProperties(propsString);
      slotData = { ...slotData, ...props };
    }

    // A missing template with no inline position falls back to center defaults —
    // almost always a typo'd slot id rather than an intentional ad-hoc placement.
    if (!template && slotData.x === undefined && slotData.y === undefined) {
      gameLogger.error(`[actor] Slot "${slotId}" does not exist (no matching slot template) — placing "${charId}" at default center. Check the slot id.`);
    }

    // Ensure required fields have defaults
    return {
      char: charId,
      id: slotId,
      x: slotData.x ?? 50,
      y: slotData.y ?? 50,
      scale: slotData.scale ?? 1,
      ...slotData
    } as SceneSlot;
  }

  /**
   * Parse inline properties from string: "x=30, transition=fade, scale=1.5"
   */
  // ignore types
  public parseInlineProperties(propsString: string): Partial<CharacterSceneSlotObject> {
    const props: any = {};

    // Split by comma, but not commas inside brackets (for array syntax)
    const propPairs: string[] = [];
    let current = '';
    let bracketDepth = 0;

    for (const char of propsString) {
      if (char === '[') bracketDepth++;
      else if (char === ']') bracketDepth--;

      if (char === ',' && bracketDepth === 0) {
        propPairs.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    if (current.trim()) propPairs.push(current.trim());

    for (const pair of propPairs) {
      const colonMatch = pair.match(/^(\w+)\s*=\s*(.+)$/);
      if (!colonMatch) continue;

      const key = colonMatch[1].trim();
      const value = colonMatch[2].trim();

      // Check for array syntax: key=[val1, val2, val3]
      if (value.startsWith('[') && value.endsWith(']')) {
        const arrayContent = value.slice(1, -1); // Remove [ and ]
        const arrayValues = arrayContent.split(',').map(v => {
          const trimmed = v.trim().replace(/^["']|["']$/g, '');
          if (trimmed === 'true') return true;
          if (trimmed === 'false') return false;
          if (!isNaN(Number(trimmed)) && trimmed !== '') return Number(trimmed);
          return trimmed;
        });
        props[key] = arrayValues;
      } else if (value === 'true') {
        props[key] = true;
      } else if (value === 'false') {
        props[key] = false;
      } else if (!isNaN(Number(value))) {
        props[key] = Number(value);
      } else {
        // String value (remove quotes if present)
        props[key] = value.replace(/^["']|["']$/g, '');
      }
    }

    return props as Partial<CharacterSceneSlotObject>;
  }

  /**
   * Create slot from object data: { char: "character1", id: "slot1", x: 40, ... }
   * If id is provided, loads template first then overwrites with provided values
   */
  // ignore types
  public createSlotFromData(data: Partial<CharacterSceneSlotObject> & { char: string }): SceneSlot | null {
    if (!data.char) {
      gameLogger.warn('addActor requires "char" property');
      return null;
    }

    let slotData: any = {};

    // Load template if id is provided
    const template = data.id ? this.characterSlotTemplates.get(data.id) : undefined;
    if (template) {
      slotData = { ...template };
    }

    // Overwrite with provided data (except char which is handled separately)
    const { char, ...restData } = data;
    slotData = { ...slotData, ...restData };

    // A referenced slot id with no matching template and no explicit position
    // falls back to center defaults — flag it as a likely typo'd slot id.
    if (data.id && !template && slotData.x === undefined && slotData.y === undefined) {
      gameLogger.error(`[actor] Slot "${data.id}" does not exist (no matching slot template). Check the slot id.`);
    }

    // Ensure required fields have defaults
    return {
      char: char,
      id: slotData.id || `slot_${Date.now()}`,
      x: slotData.x ?? 50,
      y: slotData.y ?? 50,
      scale: slotData.scale ?? 1,
      ...slotData
    } as SceneSlot;
  }

  /**
   * Find a slot by character ID
   */
  public findSlotByChar(charId: string): SceneSlot | undefined {
    return this.sceneSlots.value.find(slot => slot.char === charId);
  }

  private static readonly ANIM_GROUPS = {
    enter: ['enter', 'enter_duration', 'enter_delay', 'enter_ease'],
    exit: ['exit', 'exit_duration', 'exit_ease'],
    idle: ['idle', 'idle_duration', 'idle_intensity'],
  } as const;

  private resolveInheritedAnimations(incoming: Record<string, any>, previous?: Partial<SceneSlot>, charId?: string): void {
    for (const anchor of ['enter', 'exit', 'idle'] as const) {
      const val = incoming[anchor];
      if (val !== 'inherit' && val !== undefined) continue;
      for (const prop of DungeonSystem.ANIM_GROUPS[anchor]) {
        const prev = previous?.[prop as keyof SceneSlot];
        if (prev !== undefined) incoming[prop] = prev;
        else delete incoming[prop];
      }
    }
    // Nothing set and nothing to inherit: the character's own `idle` trait, so a bat floats wherever
    // it is staged. Any idle on the staging line or the slot template wins (`none` included), and a
    // later move inherits what the actor already has, so a cancel sticks. The loop length varies a
    // little per actor so a flock doesn't bob in step.
    if (incoming.idle === undefined && charId) {
      const own = this.game.characterSystem.getCharacter(charId)?.getTrait('idle');
      if (own && own !== 'none') {
        incoming.idle = own;
        incoming.idle_duration = Math.round((2.7 + Math.random() * 0.6) * 100) / 100;
      }
    }
  }

  /**
   * Add a new actor to the scene with enter animation
   */
  public addActorToScene(slot: SceneSlot | null): boolean {
    if (!slot) return false;

    const character = this.game.characterSystem.getCharacter(slot.char || "");
    if (!character) {
      gameLogger.error(`[actor] Character ${slot.char} not found`);
      return false;
    }
    this.game.narrativeSystem.revealOnAppear(character.id);


    this.takeOneShotProps(slot.char!, slot as any);
    // A fresh stage enters by its own animation; `move` only shapes a move between slots.
    this.takeMoveProp(slot.char!, slot as any);

    // Check if character already exists in scene
    const existingSlot = this.findSlotByChar(slot.char);
    this.resolveInheritedAnimations(slot as any, existingSlot, slot.char);
    if (existingSlot) {
      const wasRemoving = !!existingSlot.isRemoving;
      // If character is being removed, cancel the removal
      this.cancelScheduledRemoval(existingSlot);

      if (wasRemoving) {
        // Revive in place: the character was mid-exit and reappears in the next scene —
        // kill the exit early instead of finishing it and re-entering from scratch.
        // Mutating THIS slot preserves object identity, so CharacterSlot's isRemoving
        // true->false watch restores visibility; enter props are stripped so the
        // revival doesn't replay an enter animation (same treatment as moveActorToSlot).
        const { enter, enter_duration, enter_delay, enter_ease, ...updates } = slot;
        Object.assign(existingSlot, updates);
        gameLogger.info(`[actor] Revived "${slot.char}" mid-exit (exit canceled)`);
        this.game.coreSystem.addCharacterToGallery(character);
        this.revealActorsFromHideAssets();
        return true;
      }

      // Remove the old slot from the array
      this.sceneSlots.value = this.sceneSlots.value.filter(s => s.char !== slot.char);
      gameLogger.info(`[actor] Removed existing "${slot.char}" from scene before re-adding`);
    }

    // Add new slot to scene
    this.sceneSlots.value.push(slot);

    // Add to discovered characters for the gallery system
    this.game.coreSystem.addCharacterToGallery(character);
    gameLogger.info(`[actor] Added "${slot.char}" to scene`);
    this.revealActorsFromHideAssets();
    return true;
  }

  /**
   * Remove actor from scene with exit animation
   */
  public removeActorFromScene(charId: string, exitProps?: Record<string, any>): boolean {
    const slot = this.findSlotByChar(charId);
    if (!slot) {
      gameLogger.warn(`[actor] Character "${charId}" not found in scene for removal`);
      return false;
    }

    // Nothing to animate when the actor layer can't be seen (a hide_actors CG covers it,
    // or the event layer is hidden) — drop the slot right away instead of holding it
    // on stage for the exit duration.
    if (this.areActorsHidden()) {
      this.cancelScheduledRemoval(slot);
      this.sceneSlots.value = this.sceneSlots.value.filter(s => s !== slot);
      gameLogger.info(`[actor] Removed "${charId}" from scene (hidden — no exit animation)`);
      return true;
    }

    // Apply custom exit properties if specified
    if (exitProps) {
      Object.assign(slot, exitProps);
    }

    // Mark slot for removal to trigger exit animation
    slot.isRemoving = true;

    // Schedule actual removal after exit animation completes
    const exitDuration = slot.exit_duration ?? 0.5;
    const exitType = slot.exit;
    const delay = (exitType && exitType !== 'none') ? exitDuration * 1000 : 0;

    // Store timeout ID so it can be cancelled if character re-enters.
    // Remove by object IDENTITY, never by char id: if this slot was wiped or replaced
    // meanwhile (scene reset, the char re-staged by a following scene), the stale timer
    // must not delete the newer slot for the same character.
    slot.removalTimeoutId = setTimeout(() => {
      if (slot.isRemoving) {
        this.sceneSlots.value = this.sceneSlots.value.filter(s => s !== slot);
      }
    }, delay) as unknown as number;

    gameLogger.info(`[actor] Removed "${charId}" from scene`);
    return true;
  }

  /**
   * Update existing actor's properties
   */
  public updateActorProperties(charId: string, updates: Record<string, any>): boolean {
    const existingSlot = this.sceneSlots.value.find(s => s.char === charId);
    if (!existingSlot) {
      gameLogger.warn(`[actor] Character "${charId}" not found in scene for update`);
      return false;
    }

    // If character is being removed, cancel the removal
    this.cancelScheduledRemoval(existingSlot);

    this.takeOneShotProps(charId, updates);
    const moveStyle = this.takeMoveProp(charId, updates);
    if (moveStyle && ['x', 'y', 'scale'].some(k => updates[k] !== undefined && updates[k] !== (existingSlot as any)[k])) {
      this.actorMoveStyles[charId] = moveStyle;
    }

    // Update properties directly on the existing reactive object
    this.resolveInheritedAnimations(updates, existingSlot, charId);
    Object.assign(existingSlot, updates);
    gameLogger.info(`[actor] Updated properties for "${charId}":`, updates);
    this.revealActorsFromHideAssets();
    return true;
  }

  /**
   * Move existing actor to new slot with smooth animation
   */
  public moveActorToSlot(charId: string, newSlotId: string, inlineProps?: Record<string, any>): boolean {
    const existingSlot = this.sceneSlots.value.find(s => s.char === charId);
    if (!existingSlot) {
      gameLogger.warn(`[actor] Character "${charId}" not found in scene for move`);
      return false;
    }

    // If character is being removed, cancel the removal
    this.cancelScheduledRemoval(existingSlot);

    // Get target slot template
    const targetTemplate = this.characterSlotTemplates.get(newSlotId);
    if (!targetTemplate) {
      gameLogger.warn(`[actor] Slot template "${newSlotId}" not found`);
      return false;
    }

    // Prepare new slot data (template + inline properties)
    this.takeOneShotProps(charId, inlineProps);
    const moveStyle = this.takeMoveProp(charId, inlineProps);
    const newSlotData = { ...targetTemplate, ...inlineProps };
    // Queued only when the actor really changes place, or it would fire on some later move.
    const moves = ['x', 'y', 'scale'].some(k => (newSlotData as any)[k] !== undefined && (newSlotData as any)[k] !== (existingSlot as any)[k]);
    if (moveStyle && moves) this.actorMoveStyles[charId] = moveStyle;
    this.resolveInheritedAnimations(newSlotData, existingSlot, charId);

    // Strip enter animations to avoid playing them during slot change
    // But preserve exit animations so the character has correct exit for new slot
    const { enter, enter_duration, enter_delay, enter_ease, ...updates } = newSlotData;

    // Update the slot by mutating the existing object to preserve reactivity
    Object.assign(existingSlot, updates, { id: newSlotId });

    gameLogger.info(`[actor] Moved "${charId}" to slot "${newSlotId}"`);
    this.revealActorsFromHideAssets();
    return true;
  }

  /**
   * True when the actor layer isn't visible: a `hide_actors` asset covers it, or the event
   * layer is hidden entirely (e.g. a battle screen owns the view). Assets that are fading
   * out don't count — the actors are already showing again behind them.
   */
  public areActorsHidden(): boolean {
    if (this.game.coreSystem.getState('hide_events')) return true;
    return this.assets.value.some(a => a.hide_actors && !a.isRemoving);
  }

  /**
   * Reveal the actor layer: drop any staged asset flagged `hide_actors` so the actors show again.
   * Called whenever an actor is staged/moved/updated — the implicit "show the characters" intent.
   * Uses removeAssets, so each asset honors its own exit animation (fade) or cuts if it has none.
   */
  private revealActorsFromHideAssets(): void {
    for (const a of this.assets.value) {
      if (a.hide_actors && !a.isRemoving) this.removeAssets(a.id);
    }
  }


  public exitEvent(skipEvents: boolean = false, instant: boolean = false) {
    if (this.game.getState('replay_mode')) {
      // A replayed scene still ends for the scripts that tidy up after a scene (poses, fluids,
      // scene-only looks), or the next replay opens on what this one left. The flow goes back to the gallery.
      this.game.trigger('event_exit_before', skipEvents);
      // A replay closes without resetEvent, so the cleanup event fires here instead, with the stage still
      // up. The next replay's reset must not announce this event a second time.
      this.game.trigger('event_exit_after', this.currentSceneId.value ?? '');
      this.eventAlreadyEnded = true;
      this.game.setState('progression_state', 'gallery');
      this.game.setState('gallery_tab', 'scenes');
      return;
    }

    // Cancellable: a listener can veto the exit entirely.
    if (!this.game.trigger('event_exit_before', skipEvents)) {
      return;
    }

    if (this.isEventClosing.value) {
      if (!instant) {
        return; // an exit is already closing — swallow repeat clicks
      }
      this.cancelPendingExit(); // instant caller (e.g. battle teardown) takes over
    }
    // Set after the takeover above, which clears it: resetEvent reads it to skip a second announcement.
    this.eventExitAnnounced = true;

    // Finish right away when there's no visible dialogue to close, or in exploration —
    // map dialogue <-> scene dialogue switches must be instant; the graceful close is
    // for custom game states (battle cutaways) where the layer disappears entirely.
    // Actors still leave with their exit animations: they start now, survive
    // resetEvent's wipe (isRemoving slots are kept), and their timers clean them up.
    if (instant || !this.currentSceneId.value || this.game.getState('game_state') === 'exploration') {
      if (!instant) {
        const residents = new Set(this.residentPlan().map(r => r.char));
        for (const slot of [...this.sceneSlots.value]) {
          if (!slot.isRemoving && slot.char && !residents.has(slot.char)) this.removeActorFromScene(slot.char);
        }
      }
      this.finishExitEvent(skipEvents);
      return;
    }

    // Graceful close: the dialogue fades out (.overlay-closing) while actors leave
    // with their slot exit animations; the actual teardown runs after the window.
    this.isEventClosing.value = true;
    for (const slot of [...this.sceneSlots.value]) {
      if (!slot.isRemoving && slot.char) this.removeActorFromScene(slot.char);
    }
    this.eventCloseTimeout = setTimeout(() => {
      this.eventCloseTimeout = null;
      this.isEventClosing.value = false;
      this.finishExitEvent(skipEvents);
    }, DungeonSystem.EVENT_CLOSE_MS) as unknown as number;
  }

  /** Abort a pending graceful scene exit (a new scene or a direct reset superseded it). */
  private cancelPendingExit(): void {
    if (this.eventCloseTimeout !== null) {
      clearTimeout(this.eventCloseTimeout);
      this.eventCloseTimeout = null;
    }
    this.isEventClosing.value = false;
    // The announced exit is called off, so whatever ends the scene later announces it afresh.
    this.eventExitAnnounced = false;
  }

  private finishExitEvent(skipEvents: boolean): void {
    gameLogger.info('[exit] Exited scene');

    this.resetEvent();

    // The scroll may have drifted while the scene was up (hide_map rebuilding the
    // container, mid-scene teleports) — bring the camera back to the selected
    // encounter, or the room when nothing is selected.
    this.centerToActive(true);
    // restore encounter content and redo actions
    // TODO: maybe don't run actions again???

    // A scene is where stats move — a level-up, an item, a buff — so leaving one is the
    // other moment a hidden encounter can become findable without the player going anywhere.
    this.scanDiscoverableEncounters();

    if (!skipEvents) {
      this.triggerEvent();
    }
  }

  public getDataByDungeonId(dungeonId: string | null): DungeonData {
    if (!dungeonId) {
      return this.usedDungeonData.value;
    }
    return this.dungeonDatas.value.get(dungeonId)!;
  }

  // ignore types
  // Shared room-unlock: latch check → auto-use the key → latch, or notify locked. Used by the
  // enterRoom gate and by enterDungeon's pre-gate (which must refuse BEFORE any dungeon state
  // mutates — see enterDungeon).
  private tryUnlockRoom(dungeonId: string, roomId: string, key: string, keyConsume: boolean): boolean {
    const dungeonData = this.dungeonDatas.value.get(dungeonId);
    if (!dungeonData) {
      return true;
    }
    if (dungeonData.unlockedRooms.has(roomId)) {
      return true;
    }
    if (this.game.itemSystem.tryUseKey(key, keyConsume, `${dungeonId}.${roomId}`)) {
      dungeonData.unlockedRooms.add(roomId);
      return true;
    }
    this.game.showNotification(getGameLineOrEngine('key_missing_door'));
    return false;
  }

  // Paging choices for the book reader (reading_book state): Next / Previous / Read again / Close,
  // DQ9-style. Page N exists while the content line `#<base>.1.1.N` does.
  private createBookChoices(reading: { itemId: string; dungeonId: string; base: string; page: number }): Choice[] {
    const lines = this.dungeonLines.get(reading.dungeonId);
    const pageExists = (page: number) => !!lines?.get(`#${reading.base}.1.1.${page}`);
    const choices: Choice[] = [];
    if (pageExists(reading.page + 1)) {
      choices.push(this.game.logicSystem.createCustomChoice({
        id: 'book_next', nameKey: 'book.next', params: { read_page: reading.page + 1 },
      }));
    }
    if (reading.page > 1) {
      choices.push(this.game.logicSystem.createCustomChoice({
        id: 'book_back', nameKey: 'book.back', params: { read_page: reading.page - 1 },
      }));
    }
    if (!pageExists(reading.page + 1) && reading.page > 1) {
      choices.push(this.game.logicSystem.createCustomChoice({
        id: 'book_again', nameKey: 'book.again', params: { read_page: 1 },
      }));
    }
    choices.push(this.game.logicSystem.createCustomChoice({
      id: 'book_close', nameKey: 'book.close', params: { read_close: true },
    }));
    return choices;
  }

  public createChoices(sceneIdInput?: string | null): Choice | Choice[] | null {
    // Book reader mode: while reading, pages get ONLY the paging choices.
    const readingBook = this.game.coreSystem.getState('reading_book') as { itemId: string; dungeonId: string; base: string; page: number } | null;
    const sceneIdForBook = sceneIdInput || this.currentSceneId.value;
    if (readingBook && sceneIdForBook && sceneIdForBook.startsWith(`#${readingBook.base}.`)) {
      return this.createBookChoices(readingBook);
    }
    //let isAnySceneActions = this.delayedActionObject && Object.keys(this.delayedActionObject).length > 0;
    let choices: Choice | Choice[] | null = null;


    //console.log("isAnySceneActions", isAnySceneActions);
    // look for scene, enter, and exit(eventDelayed actions) first
    // if (isAnySceneActions) {
    //   choices = new Choice();
    //   choices.setParams(this.delayedActionObject);
    //   return choices;
    // }



    let sceneId = sceneIdInput || this.currentSceneId.value;

    // event choices
    if (sceneId) {
      let dungeonId: string = "";

      if (this.currentDungeonId.value) {
        dungeonId = this.currentDungeonId.value;
      }

      if (this.activeDungeonId.value) {
        dungeonId = this.activeDungeonId.value;
      }

      let lines = this.dungeonLines.get(dungeonId);
      if (!lines) {
        throw new Error(`Dungeon lines not found for dungeon ${dungeonId}`);
      }

      // console.log(lines);

      let vals = sceneId.split('.');
      let lastThree = vals.slice(-3);
      let scene_row = parseInt(lastThree[0]);
      let scene_block = parseInt(lastThree[1]);
      let scene_paragraph = parseInt(lastThree[2]);
      let firstN = vals.slice(0, vals.length - 3);
      let scene_name = firstN.join(".").slice(1);

      let nextParagraphId = scene_paragraph + 1;
      let nextRow = scene_row + 1;
      //console.warn(scene_name, scene_row, scene_block, scene_paragraph, nextRow);


      // console.warn(sceneIdInput);
      //if(!sceneIdInput){

      //console.log("delayedActionObject", this.delayedActionObject);
      // check if there's any delayed actions
      let areThereDelayedActions = this.delayedActionObject && Object.keys(this.delayedActionObject).length > 0;

      if (areThereDelayedActions) {
        choices = this.game.logicSystem.createCustomChoice({
          id: 'delayed_action',
          name: '',
          params: this.delayedActionObject
        });
        // Fires once. A delayed action that navigates rebuilds these choices anyway, but one
        // that parks the scene on a popup ({xp}, {choose_item}) leaves this choice live and
        // re-runnable underneath it. Survives a mid-battle cutaway: restoreSceneContext puts
        // back this very object, latch included.
        choices.oneShot = true;
        return choices!;
      }

      // `>` inline choices are PARAGRAPH-scoped — they hang off the paragraph
      // directly above them and may sit anywhere in a block. `~` branch choices
      // are BLOCK-END-scoped — they are the named columns of the *next* row and
      // may only be offered once this block is exhausted. Hence two separate
      // lookups: hoisting `~` up here would offer next-row branches while the
      // reader still has paragraphs left to read in this block.
      let inlineChoiceLines = this.findInlineChoiceLines(lines, scene_name, scene_row, scene_block, scene_paragraph);

      let nextParagraphLine = lines.get(
        this.compileSceneId(scene_name, scene_row, scene_block, nextParagraphId),
      );

      // Inline choices replace the plain "click to continue".
      if (inlineChoiceLines.length) {
        choices = inlineChoiceLines.map(line => {
          // Params verbatim — no auto-advance. A `>` choice that should move the
          // story writes it explicitly ({scene: "next"}, {enter: ...}, {exit: true});
          // one that doesn't fires its actions and stays on the paragraph.
          // Copy: line.params is the shared parsed object and choices may modify theirs.
          let params: Record<string, any> = line.params ? JSON.parse(JSON.stringify(line.params)) : {};
          return this.game.logicSystem.createCustomChoice({ id: line.id, name: line.val, params });
        });

        // At a block boundary the two kinds share one menu, as they did in DQ9.
        if (!nextParagraphLine) {
          choices.push(...this.createBranchChoices(lines, scene_name, nextRow));
        }
        return choices;
      }

      if (nextParagraphLine) {
        return this.game.logicSystem.createCustomChoice({
          id: nextParagraphLine.id,
          name: '',
          params: { scene: nextParagraphLine.id }
        });
      }

      // Block exhausted — offer the next row's branches.
      choices = this.createBranchChoices(lines, scene_name, nextRow);
      if (choices.length) {
        return choices;
      }

      // Nothing branches: fall through to the next row, or leave the scene.
      let fallthrough = this.getFallthroughParams(lines, scene_name, scene_row, scene_block, scene_paragraph);
      return this.game.logicSystem.createCustomChoice({
        id: fallthrough.scene ?? 'exit_event',
        name: '',
        params: fallthrough
      });
    }
    return choices;
  }

  private findLines(lines: Map<string, DungeonLine>, re: RegExp): DungeonLine[] {
    let found: DungeonLine[] = [];
    for (let [id, line] of lines) {
      if (re.test(id)) {
        found.push(line);
      }
    }
    return found;
  }

  /** The `>` choices hanging off one paragraph. */
  private findInlineChoiceLines(lines: Map<string, DungeonLine>, scene_name: string, row: number, block: number, paragraph: number): DungeonLine[] {
    return this.findLines(lines, new RegExp("^>" + escapeRegExp(`${scene_name}.${row}.${block}.${paragraph}`) + "\\*"));
  }

  /** The `~` named columns of `row`. */
  private findBranchLines(lines: Map<string, DungeonLine>, scene_name: string, row: number): DungeonLine[] {
    return this.findLines(lines, new RegExp("^~" + escapeRegExp(`${scene_name}.${row}.`) + "\\d+$"));
  }

  /**
   * Whether a paragraph offers a menu of its own rather than a plain "continue": its `>`
   * choices, or — when it ends its block — the next row's `~` branches.
   */
  private hasOwnMenu(sceneId: string, dungeonId: string): boolean {
    const lines = this.dungeonLines.get(dungeonId);
    if (!lines) {
      return false;
    }
    const { name, row, block, paragraph } = this.parseSceneId(sceneId);
    if (this.findInlineChoiceLines(lines, name, row, block, paragraph).length) {
      return true;
    }
    if (lines.has(this.compileSceneId(name, row, block, paragraph + 1))) {
      return false;
    }
    return this.findBranchLines(lines, name, row + 1).length > 0;
  }

  /**
   * The first paragraph after this one in its block that is skipped yet carries a menu,
   * reached over skipped paragraphs only. Null when this paragraph has `>` choices of its
   * own or a paragraph that plays comes first.
   */
  private findSkippedMenu(sceneId: string, dungeonId: string): string | null {
    const lines = this.dungeonLines.get(dungeonId);
    if (!lines) {
      return null;
    }
    const { name, row, block, paragraph } = this.parseSceneId(sceneId);
    for (let next = paragraph + 1; ; next++) {
      const id = this.compileSceneId(name, row, block, next);
      const line = lines.get(id);
      if (!line || !this.isLookAheadSkipped(line.val)) {
        return null;
      }
      if (this.hasOwnMenu(id, dungeonId)) {
        return this.findInlineChoiceLines(lines, name, row, block, paragraph).length ? null : id;
      }
    }
  }

  /**
   * isLineSkipped for a paragraph that is not playing yet. A condition that throws there
   * counts as "plays", so the error surfaces when that paragraph is reached, as it always
   * did, instead of breaking the one on screen.
   */
  private isLookAheadSkipped(text: string): boolean {
    try {
      return this.game.logicSystem.isLineSkipped(text);
    } catch {
      return false;
    }
  }

  /** `#scene_name.row.block.paragraph` — the scene name may itself contain dots. */
  private parseSceneId(sceneId: string): { name: string, row: number, block: number, paragraph: number } {
    const vals = sceneId.split('.');
    const [row, block, paragraph] = vals.slice(-3).map(v => parseInt(v));
    return { name: vals.slice(0, -3).join('.').slice(1), row, block, paragraph };
  }

  /**
   * The `~` named columns of `row` — each one a branch the reader can step into.
   * A branch with no navigation action of its own jumps to its own first paragraph.
   */
  private createBranchChoices(lines: Map<string, DungeonLine>, scene_name: string, row: number): Choice[] {
    return this.findBranchLines(lines, scene_name, row).map(line => {
      let params: Record<string, any> = line.params ? JSON.parse(JSON.stringify(line.params)) : {};
      const branchBlockId = "#" + line.id.slice(1) + ".1";
      const isDelayed = !!Object.keys(this.getDelayedActions(line.params)).length;
      if (!isDelayed) {
        params['scene'] = branchBlockId;
      }
      const choice = this.game.logicSystem.createCustomChoice({ id: line.id, name: line.val, params });
      if (isDelayed) {
        // A delayed branch (e.g. {battle}) jumps nowhere now — it runs its action and the
        // story resumes later. Remember THIS branch as the resume point, otherwise
        // nextScene falls through to the row's first branch (the one not taken).
        choice.resumeSceneId = branchBlockId;
      }
      return choice;
    });
  }

  /**
   * Dev tooling: every choice on screen before the choice list filters it, hidden ones included.
   * These are the Choice objects the list renders, in its order; nameless continues are left out.
   */
  public getDevChoices(): DevChoice[] {
    const raw = this.relevantChoices.value;
    const choices = !raw ? [] : Array.isArray(raw) ? raw : [raw];
    const sceneId = this.currentSceneId.value;

    // The paragraph's own `>` and `~` lines. Any other choice in a scene came from a menu.
    const own = new Set<string>();
    const lines = sceneId ? this.dungeonLines.get(this.activeDungeonId.value || this.currentDungeonId.value || '') : undefined;
    if (sceneId && lines) {
      const { name, row, block, paragraph } = this.parseSceneId(sceneId);
      for (const line of [...this.findInlineChoiceLines(lines, name, row, block, paragraph), ...this.findBranchLines(lines, name, row + 1)]) {
        own.add(line.id);
      }
    }

    return choices.filter(choice => choice && (choice.name || choice.nameKey)).map(choice => {
      const params = choice.params ?? {};
      const kind: DevChoiceKind = !sceneId ? '!' : !own.has(choice.id) ? 'menu' : choice.id.startsWith('>') ? '>' : '~';
      // Reached through the reactive proxy nameComputed is already the string.
      let label: string;
      try {
        label = (typeof choice.nameComputed === 'string' ? choice.nameComputed : choice.nameComputed?.value) || choice.name;
      } catch {
        label = choice.name;
      }
      return {
        choice,
        id: choice.id,
        label: label.replace(/<[^>]*>/g, ''),
        kind,
        if: params.if,
        ifOr: params.ifOr,
        active: params.active,
        activeOr: params.activeOr,
      };
    });
  }

  /**
   * Where the reader goes when nothing explicit says otherwise: the next paragraph
   * of this block, else the first paragraph of the next row, else out of the scene.
   */
  private getFallthroughParams(
    lines: Map<string, DungeonLine>,
    scene_name: string,
    scene_row: number,
    scene_block: number,
    scene_paragraph: number,
  ): Record<string, any> {
    let nextParagraph = lines.get(this.compileSceneId(scene_name, scene_row, scene_block, scene_paragraph + 1));
    if (nextParagraph) {
      return { scene: nextParagraph.id };
    }
    let nextRowLine = lines.get(this.compileSceneId(scene_name, scene_row + 1, 1, 1));
    if (nextRowLine) {
      return { scene: nextRowLine.id };
    }
    return { exit: true };
  }

  // ignore types
  public compileSceneId(scene_name: string, scene_row: number, scene_block: number, paragraph?: number): string {
    if (!paragraph) {
      paragraph = 1;
    }
    return "#" + scene_name + "." + scene_row + "." + scene_block + "." + paragraph;
  }

  // ignore types
  public getDelayedActions(actionRecord: Record<string, any> | undefined): Record<string, any> {
    if (!actionRecord) {
      return {};
    }
    let result: Record<string, any> = {};
    for (let actionObject of Object.keys(actionRecord)) {
      let action = this.game.logicSystem.actionRegistry.get(actionObject);
      if (action?.eventDelayed) {
        result[actionObject] = actionRecord[actionObject];
      }
    }
    return result;
  }


  public selectedEncounterId: Ref<string | null> = ref(null);

  @Skip()
  public selectedEncounter: ComputedRef<DungeonEncounter | null | undefined> = computed(() => {
    if (this.selectedEncounterId.value) {
      return this.currentDungeon.value?.encounters.get(this.selectedEncounterId.value);
    }
    return null;
  });

  @Skip()
  public activeEncounter = computed(() => {
    if (this.selectedEncounterId.value && this.currentDungeon.value?.encounters.get(this.selectedEncounterId.value)?.getVisibilityState()) {
      return this.selectedEncounter.value;
    }
    if (this.currentRoom.value) {
      return this.currentRoom.value.descriptionEncounter;
    }
    return null;
  });

  // ignore types
  public selectEncounter(encounter: DungeonEncounter) {
    if (!this.game.trigger('encounter_selected', encounter.id, this.currentDungeonId.value ?? '')) return;
    // Re-selecting what is already on screen is a re-centre, not a new encounter: the map icon
    // stays clickable while selected, and cycleToNextEncounter wraps onto the same id in a
    // one-encounter room. Neither should re-fire the actions or wipe the flash they raised.
    const isReselect = this.selectedEncounterId.value === encounter.id;
    this.selectedEncounterId.value = encounter.id;
    if (!isReselect) {
      // Flashes belong to the block of text they were raised under, so swapping the text out
      // clears them — the same contract playScene keeps between scene paragraphs. Replaced,
      // never emptied in place: addLog stores the array by reference.
      this.cachedFlashArray.value = [];
      this.runEncounterActions(encounter);
    }
    this.centerToActiveEncounter(true);
  }

  /** Back to the room description. Its own actions already ran on room entry. */
  public deselectEncounter() {
    this.selectedEncounterId.value = null;
    this.cachedFlashArray.value = [];
  }

  /**
   * Fire the inline `{...}` actions authored in an encounter's text. Encounter text renders
   * from a computed, so the actions cannot ride along with the resolve that renders it —
   * they would fire again on every re-evaluation, re-applying statuses and stacking duplicate
   * flash lines. Same split playScene uses for a scene paragraph: resolve for actions here,
   * render with `noExecuteActions`.
   *
   * Deliberately the whole resolve rather than `resolveActions(actions)`: it keeps `{redirect}`
   * inert in encounter text, which is what resolveTextActions' early return already gave us.
   */
  public runEncounterActions(encounter: DungeonEncounter | null | undefined) {
    if (!encounter?.rawContent || !encounter.getVisibilityState()) {
      return;
    }
    this.game.logicSystem.resolveString(encounter.rawContent);
  }

  /**
   * Arriving in a room puts its description on screen with no click, so that is when the
   * description's actions fire. A text dungeon lists every encounter in the room at once,
   * so those are on screen too and fire alongside it; a map dungeon shows one at a time and
   * waits for selectEncounter.
   */
  private runRoomEncounterActions(room: DungeonRoom) {
    this.runEncounterActions(room.descriptionEncounter);
    if (this.currentDungeon.value?.dungeon_type !== 'text') {
      return;
    }
    for (const encounter of this.getVisibleEncountersInCurrentRoom()) {
      this.runEncounterActions(encounter);
    }
  }

  /**
   * Get all visible encounters in the current room (excludes props)
   */
  // ignore types
  public getVisibleEncountersInCurrentRoom(): DungeonEncounter[] {
    if (!this.currentRoom.value || !this.currentDungeon.value) {
      return [];
    }

    const encounters: DungeonEncounter[] = [];
    const currentRoom = this.currentRoom.value;

    // Iterate through all encounters in the dungeon
    for (const encounter of this.currentDungeon.value.encounters.values()) {
      const isVisible = encounter.getVisibilityState();

      // Check if encounter is visible, in the current room, not during a scene, and not a prop
      if (isVisible &&
        encounter.isHere(currentRoom) &&
        !this.currentSceneId.value &&
        !encounter.isProp()) {
        // Exclude the description encounter (room description)
        if (encounter !== currentRoom.descriptionEncounter) {
          encounters.push(encounter);
        }
      }
    }
    // console.log("visible encounters", encounters);
    return encounters;
  }

  // ============================================
  // HIDDEN ENCOUNTERS  (`@x{discover: "perception#6"}`)
  // ============================================

  /** Has this encounter already been revealed? Latched for good, and saved. */
  public isEncounterDiscovered(encounterId: string, dungeonId: string): boolean {
    return this.getDataByDungeonId(dungeonId)?.uncoveredInteractions.has(encounterId) ?? false;
  }

  /**
   * Parse a discover spec — `"perception#6"` or `"perception#6, wits#5"` — and test it
   * against the party. Each clause is met if ANY party member reaches it (the sharpest
   * eyes in the group spot it); every clause must be met.
   */
  private partyMeetsDiscoverSpec(spec: string, encounterId: string): boolean {
    const clauses = this.parseDiscoverSpec(spec, encounterId);
    if (!clauses.length) {
      return false;
    }
    const party = this.game.getParty();
    return clauses.every(({ statId, threshold }) =>
      // getStat throws on an unknown stat, so ask first.
      party.some(character => character.hasStat(statId) && character.getStat(statId) >= threshold),
    );
  }

  public parseDiscoverSpec(spec: string, encounterId: string = ""): Array<{ statId: string; threshold: number }> {
    const clauses: Array<{ statId: string; threshold: number }> = [];
    for (const part of String(spec).split(',').map(s => s.trim()).filter(Boolean)) {
      const [statId, rawThreshold] = part.split('#').map(s => s.trim());
      const threshold = Number(rawThreshold);
      if (!statId || !rawThreshold || isNaN(threshold)) {
        gameLogger.error(`[discover] invalid clause "${part}"${encounterId ? ` on encounter "${encounterId}"` : ''} — use "<stat>#<number>", e.g. "perception#6"`);
        continue;
      }
      clauses.push({ statId, threshold });
    }
    return clauses;
  }

  // ============================================
  // COLLECTABLES  (encounters with collect_item)
  // ============================================

  /** Has this collectable been taken (and not yet regrown)? */
  public isEncounterCollected(encounterId: string, dungeonId: string | null = null): boolean {
    return this.getDataByDungeonId(dungeonId)?.collectedEncounters.has(encounterId) ?? false;
  }

  /** Latch a collectable as taken, stamping its regrow countdown (-1 = never regrows). */
  public markEncounterCollected(encounter: DungeonEncounter, dungeonId: string | null = null): void {
    const countdown = encounter.regrowTurns && encounter.regrowTurns > 0 ? encounter.regrowTurns : -1;
    this.getDataByDungeonId(dungeonId)?.collectedEncounters.set(encounter.id, countdown);
  }

  /** Clear a collectable's collected latch — it becomes visible and collectable again. */
  public uncollectEncounter(encounterId: string, dungeonId: string | null = null): void {
    this.getDataByDungeonId(dungeonId)?.collectedEncounters.delete(encounterId);
  }

  /**
   * Advance every collected collectable's regrow countdown by `turns`, across all
   * dungeons. Countdowns reaching 0 are cleared — the node regrows. -1 entries (no
   * regrow) are untouched. Called by time-system plugins (turn_system does, one
   * line on `turn_advanced`); the engine never calls this on its own.
   */
  public tickCollectables(turns: number, include?: (dungeonId: string) => boolean): void {
    if (!Number.isFinite(turns) || turns <= 0) {
      return;
    }
    for (const [dungeonId, data] of this.dungeonDatas.value) {
      if (include && !include(dungeonId)) continue;
      for (const [encounterId, remaining] of data.collectedEncounters) {
        if (remaining <= 0) continue;
        const next = remaining - turns;
        if (next <= 0) {
          data.collectedEncounters.delete(encounterId);
        } else {
          data.collectedEncounters.set(encounterId, next);
        }
      }
    }
  }

  /**
   * Reveal every hidden encounter in the current room whose threshold the party now
   * meets. Runs on room entry and on scene exit — a scene is where stats actually move
   * (level-up, an item, a buff), so coming back out of one is the other moment a hidden
   * encounter can become findable without the player going anywhere.
   */
  public scanDiscoverableEncounters(): void {
    const dungeon = this.currentDungeon.value;
    const room = this.currentRoom.value;
    if (!dungeon || !room) {
      return;
    }
    const dungeonId = dungeon.id;
    const data = this.getDataByDungeonId(dungeonId);
    if (!data) {
      return;
    }

    for (const encounter of dungeon.encounters.values()) {
      if (!encounter.discoverSpec) continue;
      if (data.uncoveredInteractions.has(encounter.id)) continue;
      if (!encounter.isHere(room)) continue;
      if (!this.partyMeetsDiscoverSpec(encounter.discoverSpec, encounter.id)) continue;

      data.uncoveredInteractions.add(encounter.id);
      gameLogger.info(`[discover] "${encounter.id}" revealed (${encounter.discoverSpec})`);
      this.game.trigger('encounter_discovered', encounter.id, dungeonId);
    }
  }

  /**
   * Get the text for the encounter counter (e.g., "1/3")
   */
  // ignore types
  public getEncounterCounterText(): string {
    const visibleEncounters = this.getVisibleEncountersInCurrentRoom();

    if (visibleEncounters.length === 0) {
      return "0/0";
    }

    // Find the index of the currently selected encounter
    const currentIndex = visibleEncounters.findIndex(
      enc => enc === this.selectedEncounter.value
    );

    // If no encounter is selected, show "-/total"
    if (currentIndex === -1) {
      return `-/${visibleEncounters.length}`;
    }

    // Show current (1-indexed) / total
    return `${currentIndex + 1}/${visibleEncounters.length}`;
  }


  /**
   * Cycle to the next encounter in the current room
   */
  // ignore types
  public cycleToNextEncounter(): void {
    const visibleEncounters = this.getVisibleEncountersInCurrentRoom();

    if (visibleEncounters.length === 0) {
      return;
    }

    // Find the index of the currently selected encounter
    const currentIndex = visibleEncounters.findIndex(
      enc => enc === this.selectedEncounter.value
    );

    // If no encounter is selected or it's the last one, select the first encounter
    // Otherwise, select the next encounter
    let nextIndex: number;
    if (currentIndex === -1 || currentIndex === visibleEncounters.length - 1) {
      nextIndex = 0;
    } else {
      nextIndex = currentIndex + 1;
    }

    // Select the next encounter
    this.selectEncounter(visibleEncounters[nextIndex]);
  }


  @Skip()
  public currentRoom: ComputedRef<DungeonRoom | undefined> = computed(() => {
    if (!this.currentDungeon.value || !this.currentRoomId.value) {
      return undefined;
    }
    return this.currentDungeon.value.getRoomById(this.currentRoomId.value)!;
  });

  // List of Dungeon Data
  @Populate(DungeonData, { mode: 'merge' })
  public dungeonDatas: Ref<Map<string, DungeonData>> = ref(new Map());

  // ── Shadow dungeons ──
  // Runtime-defined dungeons (addShadowDungeon): their DEFINITIONS live here and serialize with
  // the save; the four runtime maps are (re)materialized from them — at define time, and from the
  // raw save JSON in save_load_before, so a save made inside a shadow dungeon self-heals on load.
  public shadowDungeons: Ref<Map<string, ShadowDungeonDefinition>> = ref(new Map());

  /**
   * Define (or replace) a shadow dungeon — a runtime-constructed dungeon indistinguishable from an
   * authored one to the whole engine (enterable, scene-playable, cross-referenceable). The id MUST
   * start with "_" so it can never collide with authored dungeons. `content` is raw DryadScript
   * (parsed with the real content parser) or a pre-parsed line array; `config` becomes the
   * dungeon's `_config_` (dungeon_type defaults to "text"); `rooms`/`encounters` take the same
   * objects the JSON files hold. Re-defining replaces the content but keeps the dungeon's saved
   * data (flags, visited rooms) — use a fresh id for a fresh state.
   */
  public addShadowDungeon(id: string, definition: ShadowDungeonDefinition = {}): void {
    if (!id.startsWith('_')) {
      throw new Error(`Shadow dungeon id "${id}" must start with "_" (authored ids never do).`);
    }
    if (this.dungeonLines.has(id) && !this.shadowDungeons.value.has(id)) {
      throw new Error(`Dungeon id "${id}" already exists and is not a shadow dungeon.`);
    }
    this.shadowDungeons.value.set(id, definition);
    this.materializeShadowDungeon(id, definition);
  }

  /** Remove a shadow dungeon (refused while the player is inside it). */
  public removeShadowDungeon(id: string): boolean {
    if (!this.shadowDungeons.value.has(id)) {
      return false;
    }
    if (this.currentDungeonId.value === id) {
      gameLogger.error(`[shadow] Cannot remove "${id}" — the player is inside it.`);
      return false;
    }
    this.shadowDungeons.value.delete(id);
    this.dungeonLines.delete(id);
    this.dungeonRooms.delete(id);
    this.dungeonEncounters.delete(id);
    this.dungeonDatas.value.delete(id);
    const registry = this.game.coreSystem.dataRegistry;
    registry.delete(`dungeons/${id}/content_parsed`);
    registry.delete(`dungeons/${id}/rooms`);
    registry.delete(`dungeons/${id}/encounters`);
    return true;
  }

  /**
   * Rebuild the runtime maps from shadow definitions — the live registry by default, or the raw
   * definitions object read straight out of a save file (save_load_before), so deserialization
   * merges dungeon data onto real instances and the current dungeon can restore inside a shadow.
   */
  public rematerializeShadowDungeons(rawDefinitions?: Record<string, ShadowDungeonDefinition>): void {
    const entries = rawDefinitions
      ? Object.entries(rawDefinitions)
      : [...this.shadowDungeons.value.entries()];
    for (const [id, definition] of entries) {
      try {
        this.materializeShadowDungeon(id, definition);
      } catch (e) {
        gameLogger.error(`[shadow] Failed to materialize "${id}": ${e}`);
      }
    }
  }

  private materializeShadowDungeon(id: string, definition: ShadowDungeonDefinition): void {
    const rawLines = typeof definition.content === 'string'
      ? parseText(definition.content)
      : (definition.content || []);
    const linesMap = new Map<string, DungeonLine>();
    for (const line of rawLines) {
      if (line?.id) linesMap.set(line.id, line as DungeonLine);
    }
    // config: parsed _config_ (if the content carried one) under the explicit config, id enforced
    const config = {
      dungeon_type: 'text',
      ...((linesMap.get('_config_')?.params as any) || {}),
      ...(definition.config || {}),
      id,
    };
    linesMap.set('_config_', { id: '_config_', params: config } as any);

    const roomsMap = new Map<string, DungeonRoomObject>();
    for (const room of definition.rooms || []) {
      if (room?.id) roomsMap.set(room.id, room);
    }
    if (config.dungeon_type === 'screen' && roomsMap.size === 0) {
      roomsMap.set('main', { id: 'main', uid: 'main' } as DungeonRoomObject);
    }
    const encountersMap = new Map<string, DungeonEncounterObject>();
    for (const encounter of definition.encounters || []) {
      if (encounter?.id) encountersMap.set(encounter.id, encounter);
    }

    if (!this.dungeonDatas.value.has(id)) {
      this.dungeonDatas.value.set(id, new DungeonData());
    }
    this.dungeonLines.set(id, linesMap);
    this.resetMarks();
    this.dungeonRooms.set(id, roomsMap);
    this.dungeonEncounters.set(id, encountersMap);
    const registry = this.game.coreSystem.dataRegistry;
    registry.set(`dungeons/${id}/content_parsed`, linesMap);
    registry.set(`dungeons/${id}/rooms`, roomsMap);
    registry.set(`dungeons/${id}/encounters`, encountersMap);
    gameLogger.info(`[shadow] Dungeon "${id}" materialized (${linesMap.size} lines, ${roomsMap.size} rooms, ${encountersMap.size} encounters).`);
  }

  /** Every line whose id starts with `prefix`, in every loaded dungeon, in the order the files hold them. */
  public findLineIds(prefix: string): { dungeonId: string; id: string }[] {
    const found: { dungeonId: string; id: string }[] = [];
    for (const [dungeonId, lines] of this.dungeonLines) {
      for (const id of lines.keys()) {
        if (id.startsWith(prefix)) found.push({ dungeonId, id });
      }
    }
    return found;
  }

  // ignore types
  public getDungeonId(dungeonId: string | null): string {
    if (dungeonId) {
      return dungeonId;
    }
    if (this.activeDungeonId.value) {
      return this.activeDungeonId.value;
    }
    if (this.currentDungeonId.value) {
      return this.currentDungeonId.value;
    }
    throw new Error("No dungeon id");
  }
  public getLineByDungeonId(lineId: string, dungeonId: string | null): DungeonLine {
    let id = this.getDungeonId(dungeonId);
    return this.dungeonLines.get(id)!.get(lineId)!;
  }

  // ignore types
  public getDungeonDataById(id: string): DungeonData {
    let data = this.dungeonDatas.value.get(id);
    if (!data) {
      throw new Error(`Dungeon data for ${id} not found`);
    }
    return data;
  }

  @Skip()
  public usedRoomId: ComputedRef<string> = computed(() => {
    if (this.activeRoomId.value) {
      return this.activeRoomId.value;
    } else {
      return this.currentRoomId.value!;
    }
  });

  @Skip()
  public usedDungeonData: ComputedRef<DungeonData> = computed(() => {
    if (this.activeDungeonId.value) {
      return this.dungeonDatas.value.get(this.activeDungeonId.value)!;
    } else {
      return this.dungeonDatas.value.get(this.currentDungeonId.value!)!;
    }
  });

  @Skip()
  public currentDungeonData: ComputedRef<DungeonData> = computed(() => {
    return this.dungeonDatas.value.get(this.currentDungeonId.value!)!;
  });

  /**
   * Process flag actions with operators.
   * Handles both simple flag names and dungeon-scoped flags (dungeonId.flagName).
   * Supports both object format {a: 1, b: 3} (always sets) and string format with operators:
   * - "key = value" - set the flag to value
   * - "key += value" - add value to the flag
   * - "key -= value" - subtract value from the flag
   * Note: Flags can only be numbers.
   */
  // ignore types
  public processFlagAction(data: string | Record<string, any>): void {
    type FlagOperation = { key: string; operator: OpsSpecOp; value: number };
    let operations: FlagOperation[] = [];

    if (typeof data === 'string') {
      for (const { id: key, op: operator, value: rawValue } of this.game.logicSystem.parseOpsSpec(data)) {
        const value = Number(rawValue);
        if (isNaN(value)) {
          gameLogger.error(`Invalid flag value: "${rawValue}" for key "${key}". Flags must be numbers.`);
          continue;
        }
        operations.push({ key, operator, value });
      }
    } else {
      // Object format - assume '=' operator for all
      for (const [key, value] of Object.entries(data)) {
        operations.push({ key, operator: '=', value: value as number });
      }
    }

    // Process each flag operation
    const applied: string[] = [];
    for (const { key: varName, operator, value: varValue } of operations) {
      let parts = varName.split(".");
      let name: string;
      let value = varValue;
      let dungeonData: DungeonData;

      if (parts.length == 1) {
        // Simple flag name - use current dungeon data
        name = varName;
        dungeonData = this.usedDungeonData.value;
      } else {
        // Scoped flag name (dungeonId.flagName)
        name = parts[1];
        dungeonData = this.getDungeonDataById(parts[0]);
      }

      // Apply the operation based on operator
      if (operator === '=') {
        dungeonData.setFlag(name, value);
      } else if (operator === '+=') {
        dungeonData.addFlag(name, value);
      } else if (operator === '-=') {
        dungeonData.addFlag(name, -value);
      }
      applied.push(`${varName} ${operator} ${varValue}`);
    }
    if (applied.length > 0) {
      gameLogger.info(`[flag] ${applied.join(', ')}`);
    }
  }

  public getFlag(id: string): number {
    let parts = id.split(".");

    let dungeonId: string;
    let flagId: string;

    if (parts.length == 2) {
      dungeonId = parts[0];
      flagId = parts[1];
    }
    else {
      flagId = id;
      if (this.flagScope) {
        dungeonId = this.flagScope;
      } else if (this.activeDungeonId.value) {
        dungeonId = this.activeDungeonId.value;
      } else {
        dungeonId = this.currentDungeonId.value || "";
      }
    }

    return this.dungeonDatas.value.get(dungeonId)!.getFlag(flagId);
  }



  @Skip()
  public dungeonLines: Map<string, Map<string, DungeonLine>> = new Map();
  @Skip()
  public dungeonRooms: Map<string, Map<string, DungeonRoomObject>> = new Map();
  @Skip()
  public dungeonEncounters: Map<string, Map<string, DungeonEncounterObject>> = new Map();

  public setMapZoomFactor(factor: number) {
    const clamped = Math.max(0.3, Math.min(factor, 2.0));
    if (clamped === this.game.coreSystem.getState<number>('map_zoom_factor')) {
      return;
    }
    this.game.coreSystem.setState('map_zoom_factor', clamped);
    // The content rescales via --map-zoom-factor on the next render; recenter after
    // that so zooming keeps the room / selected encounter under the viewport center.
    nextTick(() => this.centerToActive());
  }

  // Holds the current dungeon
  @Skip()
  public currentDungeon = ref<Dungeon>();


  @Skip()
  public moveSubscription: Subscription;


  /** Moves the player to a room (`room_id`, or `dungeon_id.room_id`). False when the move was refused. */
  public enter(val: string): boolean {
    let parts = val.split(".");
    if (parts.length == 2) {
      return this.enterDungeon(parts[0], parts[1]);
    }
    return !!this.enterRoom(val);
  }

  /**
   * Fetch and decode the current dungeon's art (background, fog mask, encounter images) before
   * the map is shown, so it draws in one piece instead of popping in image by image. The map
   * hides itself and the toolbar shows a spinner while this runs. Text dungeons have no art to
   * wait for, and art still resident in the image cache is skipped without showing the spinner.
   */
  private async preloadDungeonAssets(): Promise<void> {
    const dungeon = this.currentDungeon.value;
    if (!dungeon || dungeon.dungeon_type === 'text') {
      this.dungeonAssetsLoaded.value = true;
      return;
    }

    const images: (string | undefined)[] = [dungeon.image, dungeon.fog_image];
    for (const encounter of dungeon.encounters.values()) {
      images.push(encounter.image);
    }
    // A screen dungeon's pictures are few and all needed. A travel dungeon can hold a whole town: only
    // the room being entered is waited for, the rest warm up behind it.
    const roomPictures = dungeon.isScreenLike
      ? [...new Set([...dungeon.rooms.values()].map((room) => room.image).filter(Boolean))]
      : [];
    const entryPicture = this.currentRoomId.value ? dungeon.rooms.get(this.currentRoomId.value)?.image : '';
    const pictures = dungeon.dungeon_type === 'travel' ? roomPictures.filter((url) => url === entryPicture) : roomPictures;
    if (dungeon.dungeon_type === 'travel') {
      // Warmed behind the entry. Their sizes come with the parsed content; one that is missing there
      // (a parsed file from before sizes were recorded) is measured here, or its room would be drawn
      // at a guessed size for a frame on the first visit. The people who live in the dungeon are
      // warmed too, so nobody pops in late the first time they are met.
      const rest = roomPictures.filter((url) => url !== entryPicture);
      void warmImages(rest);
      for (const url of rest) {
        if (this.screenPictureSizes.has(url)) continue;
        getImageDimensions(url).then((size) => { this.screenPictureSizes.set(url, size); }).catch(() => { });
      }
      for (const character of this.getCharactersInDungeon(dungeon.id)) preloadCharacterAssets(character);
    }
    images.push(...pictures);
    const unsized = pictures.filter((url) => !this.screenPictureSizes.has(url));

    // Residency decides whether the player waits, not a set of already-warmed dungeon ids: that
    // set never learned about eviction, so a revisit skipped the warm and the map drew itself
    // back in piece by piece. Warm either way — for art that is still cached this is only a
    // touch, and map art is the one thing that needs it: the background <img> carries no
    // v-persist and the fog is an SVG <image>, so nothing re-references them and they would
    // otherwise sink to the eviction end while doll and item art keeps getting promoted.
    const core = this.game.coreSystem;
    if (!unsized.length && images.every((url) => !url || core.hasImage(url))) {
      this.dungeonAssetsLoaded.value = true;
      void warmImages(images);
      return;
    }

    this.dungeonAssetsLoaded.value = false;
    await Promise.all([
      warmImages(images),
      ...unsized.map((url) => getImageDimensions(url)
        .then((size) => { this.screenPictureSizes.set(url, size); })
        .catch(() => { })),
    ]);
    // The player may have travelled on while the art was loading.
    if (this.currentDungeonId.value !== dungeon.id) return;

    this.dungeonAssetsLoaded.value = true;
    // Reveal, not movement — the room was already centered when the dungeon was entered, and
    // enterDungeon is this method's only caller. The `.assets-loading` opacity drops on the same
    // tick, so a glide here would be revealed mid-flight.
    this.centerToActiveLocation();
  }

  // Encumbrance movement block: free navigation is blocked while the party bag is overweight, but
  // ONLY when no scene is active (currentSceneId null). A scene-driven {enter} runs with a scene
  // set, so it always proceeds — a scene that hands you an over-weight item and then moves you can
  // never softlock. Generic no-op unless a game caps the party inventory (isOverweight is false at
  // maxWeight <= 0). Notifies and returns true when it blocks.
  private isMovementBlocked(): boolean {
    if (this.currentSceneId.value != null) return false;
    const party = this.game.itemSystem.getInventory(PARTY_INVENTORY_ID);
    if (!party?.isOverCapacity()) return false;
    this.global.addNotificationId('over_encumbered_move');
    return true;
  }

  // The default_sounds ambience playing now (saved, so loops resumed from a save are still known).
  public ambienceIds: string[] = [];

  /**
   * Ambience: the dungeon's and the current room's default_sounds play while the player is there. Runs on
   * every room entry and after every scene; sounds that no longer apply stop, the rest carry on.
   */
  public syncAmbience(): void {
    // Not this.currentRoom: a scene's {enter} into another dungeon reaches here through enterRoom's
    // resetEvent while currentRoomId still names the room left behind, and that computed throws on
    // a room the new dungeon lacks — aborting the entry half-way (new dungeon, old room). The room
    // sounds are picked up by enterRoom's own sync once the room is set.
    const room = this.currentRoomId.value ? this.currentDungeon.value?.rooms.get(this.currentRoomId.value) : undefined;
    const want = [...new Set([...(this.currentDungeon.value?.default_sounds ?? []), ...(room?.defaultSounds ?? [])])];
    const gone = this.ambienceIds.filter(id => !want.includes(id));
    if (gone.length) this.game.coreSystem.stopSounds(gone);
    this.ambienceIds = want;
    if (want.length) this.game.coreSystem.playSounds(want);
  }

  // Set by enterDungeon for the one enterRoom call it makes: the room and dungeon being left.
  @Skip()
  private entryFrom: { roomId: string; dungeonId: string } | null = null;

  // Set by enterDungeon for the one enterRoom call it makes: the room's lock and its room_enter_before
  // listeners were already asked, before the dungeon was switched.
  @Skip()
  private entryCleared = false;

  // ignore types
  public enterDungeon(dungeonId: string, roomId: string): boolean {
    //this.setGameState('Exploration');

    if (this.isMovementBlocked()) return false;

    if (this.currentDungeonId.value === dungeonId) {
      return !!this.enterRoom(roomId);
    }

    const led = this.followEmptyRoom(dungeonId, roomId);
    if (led !== null) return led;

    // Everything that can refuse a cross-dungeon entry is asked HERE, before any dungeon state
    // mutates: the room's key, its `active` lock, and the room_enter_before listeners. Asked from
    // enterRoom they would fire after the dungeon switch and leave a half-entered dungeon (no valid
    // current room, bricked saves). Scene-driven entries bypass locks, same as enterRoom.
    const targetRoomObject = this.dungeonRooms.get(dungeonId)?.get(roomId);
    if (targetRoomObject?.key && this.currentSceneId.value == null) {
      if (!this.tryUnlockRoom(dungeonId, roomId, targetRoomObject.key, !!targetRoomObject.key_consume)) {
        return false;
      }
    }
    if (!this.passRoomGate(dungeonId, roomId)) return false;

    // Last point at which nothing has moved yet: the line below is the first mutation, and from
    // there until currentRoomId is written inside enterRoom the state is half-entered. A listener
    // that refuses here aborts with none of it touched — and one that only observes (an autosave)
    // sees the player still outside.
    if (!this.game.trigger('dungeon_enter_before', dungeonId, roomId)) return false;
    if (!this.game.trigger('room_enter_before', roomId, dungeonId, this.currentRoomId.value || '', this.currentDungeonId.value || '')) return false;
    this.entryCleared = true;

    // The ids below switch to the new dungeon before enterRoom runs; hand it the place the player left.
    this.entryFrom = { roomId: this.currentRoomId.value || '', dungeonId: this.currentDungeonId.value || '' };
    this.currentDungeonId.value = dungeonId;
    // Directly load the dungeon. The watchEffect will see currentDungeon match activeDungeonId.
    this._loadAndSetDungeonActual(dungeonId);

    // Play the dungeon's default music on enter, independent of the resetEvent
    // game_state guard (which only governs scene exits). Must run BEFORE enterRoom:
    // enterRoom may play a first scene whose {music: X} action should win over this.
    this.game.setMusic(this.currentDungeon.value?.music || false);

    // Snap: reached only past the same-dungeon short-circuit above, so the map container is about
    // to show a different dungeon while still holding the previous one's scroll offset (its v-if
    // never flips between two map dungeons). The camera has to cut, not travel across it.
    this.enterRoom(roomId, true);
    this.entryCleared = false;

    // Fire-and-forget: entering stays synchronous, the map just stays hidden until the art lands.
    this.preloadDungeonAssets();

    gameLogger.info(`Dungeon ${dungeonId} loaded and set.`);

    // after entering dungeon
    if (this.currentDungeon.value?.actions?.dungeon_enter) {
      this.game.logicSystem.resolveActions(this.currentDungeon.value.actions.dungeon_enter);
      console.log("dungeon_enter actions resolved");
    }
    this.game.trigger('dungeon_enter_after', dungeonId, roomId);
    return true;
  }

  // ============================================
  // ROOMS: names, locks, travel
  // ============================================

  // While set, an unqualified flag is read in this dungeon: a room's conditions belong to the room's
  // own dungeon, wherever the player stands when a map asks about it.
  @Skip()
  private flagScope: string | null = null;

  /** Runs `read` with unqualified flags read in `dungeonId`: for conditions of content the player is not standing in. */
  public inDungeon<T>(dungeonId: string, read: () => T): T {
    const outer = this.flagScope;
    this.flagScope = dungeonId;
    try {
      return read();
    } finally {
      this.flagScope = outer;
    }
  }

  /** The `{…}` on a room's own line in the content: if, active, active_hint. */
  private roomParams(dungeonId: string, roomId: string): Record<string, any> | undefined {
    const params = this.dungeonLines.get(dungeonId)?.get('^' + roomId)?.params;
    return params && typeof params === 'object' ? params : undefined;
  }

  /** A room's name, picture, lock and where its spot leads. `key` is `room_id` (current dungeon) or `dungeon_id.room_id`. */
  public getRoomInfo(key: string): RoomInfo {
    const dot = key.indexOf('.');
    const dungeonId = dot < 0 ? (this.currentDungeonId.value || '') : key.slice(0, dot);
    const roomId = dot < 0 ? key : key.slice(dot + 1);
    const object = this.dungeonRooms.get(dungeonId)?.get(roomId);
    const params = object ? this.roomParams(dungeonId, roomId) : undefined;
    let shown = true;
    let open = true;
    if (params) {
      const outer = this.flagScope;
      this.flagScope = dungeonId;
      try {
        shown = this.game.logicSystem.performConditionalEvaluation(params, false);
        open = this.game.logicSystem.performConditionalEvaluation(params, true);
      } finally {
        this.flagScope = outer;
      }
    }
    return {
      id: roomId,
      dungeonId,
      key: `${dungeonId}.${roomId}`,
      name: object?.name || roomId,
      image: object?.image || '',
      x: object?.x ?? 0,
      y: object?.y ?? 0,
      leadsTo: travelTargets(object, dungeonId).map(target => `${target.dungeon || dungeonId}.${target.room}`),
      shown: !!object && shown,
      open: !!object && open,
      hint: params?.active_hint ? String(params.active_hint) : '',
      visited: !!this.dungeonDatas.value.get(dungeonId)?.isRoomVisited(roomId),
      current: this.currentDungeonId.value === dungeonId && this.currentRoomId.value === roomId,
      exists: !!object,
    };
  }

  /** Every room of a dungeon (the current one by default), in the order its data lists them. */
  public getRooms(dungeonId?: string): RoomInfo[] {
    const id = dungeonId || this.currentDungeonId.value || '';
    return [...(this.dungeonRooms.get(id)?.keys() ?? [])].map(roomId => this.getRoomInfo(`${id}.${roomId}`));
  }

  /**
   * A dungeon's travel map: each room nothing leads to is a spot, and the rooms a spot leads to are
   * listed under it. Rooms whose `if` fails are left out.
   */
  public getTravelSpots(dungeonId?: string): TravelSpot[] {
    const id = dungeonId || this.currentDungeonId.value || '';
    const objects = [...(this.dungeonRooms.get(id)?.values() ?? [])];
    const listed = listedRoomIds(objects, id);
    const spots: TravelSpot[] = [];
    for (const object of objects) {
      if (listed.has(object.id)) continue;
      const room = this.getRoomInfo(`${id}.${object.id}`);
      if (!room.shown) continue;
      const rooms = room.leadsTo.map(key => this.getRoomInfo(key)).filter(target => target.shown);
      // a spot that leads only to rooms that are not there yet is not there either
      if (room.leadsTo.length && !rooms.length) continue;
      spots.push({ room, rooms, current: room.current || rooms.some(target => target.current) });
    }
    return spots;
  }

  /**
   * The rooms listed under one travel map spot together with this room (itself included, in the
   * spot's order). Empty when the room has a spot of its own.
   */
  public getRoomGroup(key?: string): RoomInfo[] {
    const room = this.getRoomInfo(key || this.currentRoomId.value || '');
    for (const spot of this.getTravelSpots(room.dungeonId)) {
      if (spot.rooms.length > 1 && spot.rooms.some(target => target.key === room.key)) return spot.rooms;
    }
    return [];
  }

  /**
   * A room's own lock, read from its content line: `if` (the room is not there) and `active` (it is
   * shut, with `active_hint` as the notice). Scene-driven movement passes, like it passes a key lock.
   */
  private passRoomGate(dungeonId: string, roomId: string): boolean {
    if (this.currentSceneId.value != null) return true;
    const info = this.getRoomInfo(`${dungeonId}.${roomId}`);
    if (info.shown && info.open) return true;
    if (info.shown && info.hint) this.game.showNotification(info.hint);
    return false;
  }

  @Skip()
  private emptyRoomDepth = 0;

  /**
   * An empty room (it only leads to others) is never entered. Asked to, the engine goes where it
   * leads: straight on when it leads to one room, to the travel map zoomed on it when it leads to
   * several. Null for an ordinary room.
   */
  private followEmptyRoom(dungeonId: string, roomId: string): boolean | null {
    const object = this.dungeonRooms.get(dungeonId)?.get(roomId);
    if (!leadsElsewhere(object)) return null;
    if (!this.passRoomGate(dungeonId, roomId)) return false;
    const targets = travelTargets(object, dungeonId);
    if (targets.length > 1) {
      this.openTravelMap(dungeonId, roomId);
      return false;
    }
    if (this.emptyRoomDepth > 8) {
      gameLogger.error(`[travel] "${dungeonId}.${roomId}" leads back to itself through other empty rooms.`);
      return false;
    }
    this.emptyRoomDepth++;
    try {
      return this.enter(`${targets[0].dungeon || dungeonId}.${targets[0].room}`);
    } finally {
      this.emptyRoomDepth--;
    }
  }

  /** A room change is happening out of sight: the picture and the people are swapped without transitions. */
  @Skip()
  public roomCut: Ref<boolean> = ref(false);

  /** The travel map on screen: whose map, and the spot it is zoomed on. Null while it is closed. */
  @Skip()
  public travelMap: Ref<{ dungeonId: string; spotId: string | null } | null> = ref(null);

  /**
   * Opens a travel dungeon's map (the current dungeon's by default), optionally zoomed on one spot.
   * False when that dungeon has no travel map or a scene is running.
   */
  public openTravelMap(dungeonId?: string, spotId?: string | null): boolean {
    const id = dungeonId || this.currentDungeonId.value || '';
    const config = this.dungeonLines.get(id)?.get('_config_')?.params as DungeonConfigParsed | undefined;
    if (config?.dungeon_type !== 'travel' || !config.image) {
      gameLogger.error(`[travel_map] Dungeon "${id}" has no travel map: its type must be travel and its image set.`);
      return false;
    }
    if (this.currentSceneId.value) return false;
    this.cancelPathMovement();
    this.travelMap.value = { dungeonId: id, spotId: spotId || null };
    return true;
  }

  public closeTravelMap(): void {
    this.travelMap.value = null;
  }

  /**
   * Travel to a room picked on a travel map or a room bar: the room's lock is asked first, then the
   * cancellable `travel_before` emitter, then the player is moved. False when the travel did not happen.
   * @param underCover Something hides the stage (the travel map): the room is swapped in one step,
   * with no cross-fade and nobody fading in or out, so what is revealed afterwards is already settled.
   */
  public travel(key: string, underCover = false): boolean {
    if (this.currentSceneId.value || this.game.coreSystem.getState('disable_ui')) return false;
    const info = this.getRoomInfo(key);
    if (!info.exists) {
      gameLogger.error(`[travel] Room "${key}" does not exist.`);
      return false;
    }
    if (!this.passRoomGate(info.dungeonId, info.id)) return false;
    if (!this.game.trigger('travel_before', info.key)) return false;
    if (!underCover) return this.enter(info.key);
    // Held until the view has drawn the new room once: the picture swap reads it when it patches.
    this.roomCut.value = true;
    try {
      return this.enter(info.key);
    } finally {
      nextTick(() => requestAnimationFrame(() => { this.roomCut.value = false; }));
    }
  }

  // ============================================
  // PEOPLE IN ROOMS
  // ============================================

  /** Reads a `location` value: `dungeon_id.room_id`, optionally followed by `@slot`. */
  public parseLocation(value: unknown): CharacterLocation | null {
    const text = String(value ?? '').trim();
    if (!text) return null;
    const at = text.indexOf('@');
    const place = at < 0 ? text : text.slice(0, at);
    const dot = place.indexOf('.');
    if (dot <= 0 || dot === place.length - 1) return null;
    return { dungeonId: place.slice(0, dot), roomId: place.slice(dot + 1), key: place, slot: at < 0 ? '' : text.slice(at + 1).trim() };
  }

  /** Where a character is, from its `location` trait. Null when it has none. */
  public getCharacterLocation(character: Character | string | null): CharacterLocation | null {
    const found = typeof character === 'string' ? this.game.characterSystem.getCharacter(character) : character;
    // The trait ships with the global essentials plugin; a game running without it has no locations.
    if (!found || !this.game.characterSystem.traitsMap.has('location')) return null;
    return this.parseLocation(found.getTrait('location'));
  }

  /** The characters whose location is this room (`room_id` for the current dungeon, or `dungeon_id.room_id`). Party members are left out. */
  public getCharactersAt(key: string): Character[] {
    if (!this.game.characterSystem.traitsMap.has('location')) return [];
    const room = key.includes('.') ? key : `${this.currentDungeonId.value || ''}.${key}`;
    const here: Character[] = [];
    for (const character of this.game.characterSystem.characters.value.values()) {
      if (this.game.characterSystem.isCharacterInParty(character)) continue;
      if (this.parseLocation(character.getTrait('location'))?.key === room) here.push(character as Character);
    }
    return here;
  }

  /** The characters located anywhere in a dungeon. Party members are left out. */
  public getCharactersInDungeon(dungeonId: string): Character[] {
    if (!this.game.characterSystem.traitsMap.has('location')) return [];
    const there: Character[] = [];
    for (const character of this.game.characterSystem.characters.value.values()) {
      if (this.game.characterSystem.isCharacterInParty(character)) continue;
      if (this.parseLocation(character.getTrait('location'))?.dungeonId === dungeonId) there.push(character as Character);
    }
    return there;
  }

  /**
   * Who stands in the current room while no scene is running, and on which stage slot: the player's
   * own character on the dungeon's player slot, then the characters located here, each on the slot
   * its location names, else the next free one of the dungeon's resident slots. Empty outside exploration
   * and in a gallery replay, where the stage is somebody else's.
   */
  public residentPlan(): { char: string; slot: string }[] {
    const dungeon = this.currentDungeon.value;
    const roomId = this.currentRoomId.value;
    if (!dungeon || !roomId || dungeon.id !== this.currentDungeonId.value) return [];
    if (this.game.coreSystem.getState('game_state') !== 'exploration' || this.game.coreSystem.getState('replay_mode')) return [];
    const here = this.getCharactersAt(`${dungeon.id}.${roomId}`);
    // The player's own character stands in every room of a dungeon that gives them a slot.
    const leader = dungeon.player_slot ? this.game.characterSystem.party.value[0] : undefined;
    const plan: { char: string; slot: string }[] = leader ? [{ char: leader.id, slot: dungeon.player_slot }] : [];
    if (!here.length) return plan;
    const named = new Map<string, string>();
    for (const character of here) {
      const slot = this.getCharacterLocation(character)?.slot;
      if (slot) named.set(character.id, slot);
    }
    const taken = new Set(named.values());
    if (leader) taken.add(dungeon.player_slot);
    const free = dungeon.resident_slots.filter(slot => !taken.has(slot));
    for (const character of here) {
      const slot = named.get(character.id) ?? free.shift();
      // no slot left for her: she is in the room, but there is nowhere to stand
      if (slot) plan.push({ char: character.id, slot });
    }
    return plan;
  }

  /**
   * Changes whenever the people who should be standing in the room change. Null while a scene runs:
   * the scene owns the stage, and the residents are put back when it ends.
   */
  @Skip()
  public residentSignature: ComputedRef<string | null> = computed(() => {
    if (this.currentSceneId.value) return null;
    return `${this.currentDungeonId.value}.${this.currentRoomId.value}:` + this.residentPlan().map(r => `${r.char}@${r.slot}`).join('|');
  });

  // The room the people were last staged for: a change means the player walked in somewhere.
  @Skip()
  private residentRoomKey: string | null = null;

  // The characters the engine put on stage as the room's people, so only those are taken off again.
  @Skip()
  private stagedResidents = new Set<string>();

  /**
   * Puts the room's people on stage and takes off those who left. Someone a scene moved or restyled
   * is set back on her own slot. Does nothing while a scene runs.
   */
  public syncResidents(): void {
    if (this.currentSceneId.value) return;
    const plan = this.residentPlan();
    const wanted = new Set(plan.map(r => r.char));
    // Walking into a room, its picture cross-fades in over half a second. People who are let in at
    // once stand in the room being left for that time, so they wait for the picture's midpoint.
    const roomKey = `${this.currentDungeonId.value}.${this.currentRoomId.value}`;
    const arriving = this.residentRoomKey !== null && this.residentRoomKey !== roomKey && !!this.currentDungeon.value?.isScreenLike;
    this.residentRoomKey = roomKey;
    const cut = this.roomCut.value;
    const entrance = cut ? { enter: 'none', enter_duration: 0, enter_delay: 0 }
      : arriving ? { enter: 'fade', enter_duration: 0.35, enter_delay: 0.22 } : { enter: 'fade', enter_duration: 0.3, enter_delay: 0 };
    if (cut) {
      // Out of sight: whoever does not belong in this room is simply gone, mid-exit actors included.
      // Their exit is switched off first: an actor's element plays its slot's exit as it is taken down.
      for (const slot of this.sceneSlots.value) {
        if (wanted.has(slot.char)) continue;
        this.cancelScheduledRemoval(slot);
        Object.assign(slot, { exit: 'none', exit_duration: 0 });
      }
      this.sceneSlots.value = this.sceneSlots.value.filter(slot => wanted.has(slot.char));
    }
    for (const charId of [...this.stagedResidents]) {
      if (wanted.has(charId)) continue;
      this.stagedResidents.delete(charId);
      const slot = this.findSlotByChar(charId);
      if (slot && !slot.isRemoving) this.removeActorFromScene(charId, { exit: 'fade', exit_duration: 0.25 });
    }
    for (const { char, slot: slotId } of plan) {
      const fresh = this.createSlotFromData({ char, id: slotId });
      if (!fresh) continue;
      const existing = this.findSlotByChar(char);
      this.stagedResidents.add(char);
      if (!existing || existing.isRemoving) {
        this.addActorToScene({ ...fresh, ...entrance, exit: 'fade', exit_duration: 0.25 });
        continue;
      }
      // Already standing here: back to her own slot as it is defined, in place (the view holds this
      // object), with no entrance replayed.
      const { enter, enter_duration, enter_delay, enter_ease, ...rest } = fresh as Record<string, any>;
      const target: Record<string, any> = { ...rest, exit: 'fade', exit_duration: 0.25 };
      this.resolveInheritedAnimations(target, existing, char);
      const live = existing as Record<string, any>;
      for (const prop of Object.keys(live)) {
        if (!(prop in target) && !prop.startsWith('enter') && prop !== 'isRemoving' && prop !== 'removalTimeoutId') delete live[prop];
      }
      Object.assign(live, target);
    }
  }

  // ============================================
  // MARKS
  // ============================================

  // Marked room events, talk events and the choices content leads to, read once when the game loads.
  @Skip()
  public contentGraph = new ContentGraph(this);

  @Skip()
  private roomMarkCache = new Map<string, ComputedRef<MarkHit[]>>();
  @Skip()
  private roomOwnMarkCache = new Map<string, ComputedRef<MarkHit[]>>();
  @Skip()
  private encounterMarkCache = new Map<string, ComputedRef<MarkHit[]>>();
  @Skip()
  private choiceMarkCache = new Map<string, ComputedRef<MarkHit[]>>();
  @Skip()
  private characterMarkCache = new Map<string, ComputedRef<MarkHit[]>>();

  /** Drop what the graph read and every mark worked out from it: the lines changed. */
  private resetMarks(): void {
    this.contentGraph.reset();
    this.roomMarkCache.clear();
    this.roomOwnMarkCache.clear();
    this.encounterMarkCache.clear();
    this.choiceMarkCache.clear();
    this.characterMarkCache.clear();
  }

  /** A mark kind from the Marks data: its name, image, color. */
  public getMark(id: string): MarkObject | undefined {
    return (this.game.coreSystem.dataRegistry.get('marks') as Map<string, MarkObject> | undefined)?.get(id);
  }

  /** Every mark kind the game and its plugins define. */
  public getMarks(): MarkObject[] {
    return [...((this.game.coreSystem.dataRegistry.get('marks') as Map<string, MarkObject> | undefined)?.values() ?? [])];
  }

  /**
   * The marks a room carries: its waiting marked events, and the marked choices its encounters lead
   * to. None for a room that is not there (`if`); all dim for a room that is shut (`active`).
   */
  public getRoomMarks(key: string): MarkHit[] {
    const info = this.getRoomInfo(key);
    let marks = this.roomMarkCache.get(info.key);
    if (!marks) {
      marks = computed(() => {
        const room = this.getRoomInfo(info.key);
        if (!room.shown) return [];
        const hits = this.contentGraph.roomMarks(room.dungeonId, room.id);
        return room.open ? hits : this.mergeMarks(hits.map(hit => ({ ...hit, dim: true })));
      });
      this.roomMarkCache.set(info.key, marks);
    }
    return marks.value;
  }

  /**
   * A room's own marks, the ones with no map object of their own: its waiting room events and the
   * choices of its description. A map draws them on the room's circle; in the room the player stands
   * in, the menu shows them on its choices.
   */
  public getRoomOwnMarks(key: string): MarkHit[] {
    const info = this.getRoomInfo(key);
    let marks = this.roomOwnMarkCache.get(info.key);
    if (!marks) {
      marks = computed(() => {
        const room = this.getRoomInfo(info.key);
        if (!room.shown) return [];
        const hits = this.contentGraph.roomOwnMarks(room.dungeonId, room.id);
        return room.open ? hits : this.mergeMarks(hits.map(hit => ({ ...hit, dim: true })));
      });
      this.roomOwnMarkCache.set(info.key, marks);
    }
    return marks.value;
  }

  /**
   * The marks of an encounter: the marked choices and the quest logs it leads to. `dungeonId`
   * defaults to the current dungeon.
   */
  public getEncounterMarks(encounter: DungeonEncounter | string, dungeonId: string | null = null): MarkHit[] {
    const encounterId = typeof encounter === 'string' ? encounter : encounter.id;
    const dungeon = dungeonId ?? this.currentDungeonId.value;
    if (!encounterId || !dungeon) return [];
    const key = `${dungeon}.${encounterId}`;
    let marks = this.encounterMarkCache.get(key);
    if (!marks) {
      marks = computed(() => this.contentGraph.encounterMarks(dungeon, encounterId));
      this.encounterMarkCache.set(key, marks);
    }
    return marks.value;
  }

  /**
   * What a choice on screen shows in front of it: its own mark, or, with no mark of its own, the
   * quest marks of what it leads to. A kind with `hide_on_choice` is left out.
   */
  public getChoiceMarks(choice: Choice): MarkHit[] {
    if (!choice?.id) return [];
    const dungeonId = this.activeDungeonId.value || this.currentDungeonId.value;
    let hits: MarkHit[];
    if (dungeonId && this.dungeonLines.get(dungeonId)?.has(choice.id)) {
      const key = `${dungeonId}:${choice.id}`;
      let marks = this.choiceMarkCache.get(key);
      if (!marks) {
        marks = computed(() => this.contentGraph.choiceMarks(dungeonId, choice.id));
        this.choiceMarkCache.set(key, marks);
      }
      hits = marks.value;
    } else {
      // a choice the engine made (a collectable's Collect, an item menu): only a mark of its own
      const own = choice.params?.mark;
      const taken = typeof own === 'string' && this.getMark(own)?.until_taken && this.usedDungeonData.value?.visitedChoices.has(choice.id);
      hits = typeof own === 'string' && own && !taken ? this.mergeMarks([{ id: own, dim: !choice.isChoiceAvailable() }]) : [];
    }
    return hits.filter(hit => !this.getMark(hit.id)?.hide_on_choice);
  }

  /** The marks a character carries: a waiting marked talk event, and the marked choices her conversation leads to. */
  public getCharacterMarks(character: Character | string | null): MarkHit[] {
    const id = typeof character === 'string' ? character : character?.id;
    if (!id) return [];
    let marks = this.characterMarkCache.get(id);
    if (!marks) {
      marks = computed(() => {
        const found = this.game.characterSystem.getCharacter(id);
        return found ? this.contentGraph.characterMarks(found as Character) : [];
      });
      this.characterMarkCache.set(id, marks);
    }
    return marks.value;
  }

  /** Everything marked at a place: the room's own marks and those of the characters located there. */
  public getPlaceMarks(key: string): MarkHit[] {
    const info = this.getRoomInfo(key);
    const hits = [...this.getRoomMarks(info.key)];
    if (info.shown) {
      for (const character of this.getCharactersAt(info.key)) {
        for (const hit of this.getCharacterMarks(character)) hits.push(info.open ? hit : { ...hit, dim: true });
      }
    }
    return this.mergeMarks(hits);
  }

  /** Everything marked anywhere in a dungeon: for a road that leads into it. */
  public getDungeonMarks(dungeonId: string): MarkHit[] {
    const hits: MarkHit[] = [];
    for (const roomId of this.dungeonRooms.get(dungeonId)?.keys() ?? []) hits.push(...this.getPlaceMarks(`${dungeonId}.${roomId}`));
    return this.mergeMarks(hits);
  }

  /**
   * One hit per mark kind, lit winning over dim, in the kinds' own order, without kinds turned `off`.
   * As the marks of one spot (a choice, an encounter, a face, a room), a `fallback` kind steps aside
   * for any other kind at least as lit; between fallback kinds alone, the first by order stays.
   * `asSpot: false` keeps every kind, for a list of the kinds themselves.
   */
  public mergeMarks(hits: MarkHit[], asSpot = true): MarkHit[] {
    const byId = new Map<string, MarkHit>();
    for (const hit of hits) {
      if (this.getMark(hit.id)?.off) continue;
      const known = byId.get(hit.id);
      if (!known) byId.set(hit.id, { ...hit });
      else if (!hit.dim) known.dim = false;
    }
    const sorted = [...byId.values()].sort((a, b) => (Number(this.getMark(a.id)?.order) || 0) - (Number(this.getMark(b.id)?.order) || 0));
    if (!asSpot) return sorted;
    const isFallback = (hit: MarkHit) => !!this.getMark(hit.id)?.fallback;
    return sorted.filter((hit, at) => {
      if (!isFallback(hit)) return true;
      return !sorted.some((other, i) => {
        if (other === hit) return false;
        const asLit = !other.dim || hit.dim;
        if (!isFallback(other)) return asLit;
        // another fallback: it wins when it is more lit, or as lit and first by order
        return (!other.dim && hit.dim) || (other.dim === hit.dim && i < at);
      });
    });
  }

  /** Whether clicking this staged character talks to her: she is one of the room's people and nothing else is going on. */
  public isActorClickable(charId: string): boolean {
    if (!this.stagedResidents.has(charId) || this.game.characterSystem.isCharacterInParty(charId)) return false;
    if (this.currentSceneId.value || this.travelMap.value) return false;
    if (this.game.coreSystem.getState('disable_ui') || this.game.coreSystem.getState('game_state') !== 'exploration') return false;
    if (this.game.coreSystem.getState('actors_clickable') === false) return false;
    return this.residentPlan().some(r => r.char === charId);
  }

  /**
   * A script is asking the player to click one of the cast (a spell's target, somebody to hand a thing to).
   * While it is set those characters are outlined on stage and in the portrait rail, and a click on one
   * answers the script: it starts no talk and opens no character sheet.
   */
  public readonly actorPick = shallowRef<{ ids: Set<string>; tone: string; done: (character: Character | null) => void; finished?: boolean } | null>(null);

  /**
   * Ask the player to click one of these characters. Resolves with the one picked, or with null when the pick
   * is cancelled (cancelActorPick, or a new pick). The caller cancels it when its moment has passed: nothing
   * here ends it by itself. `tone` becomes the css class
   * `actor-pick-<tone>` on every candidate, for a game to color the outline.
   */
  public pickActor(ids: string[], tone: string = ''): Promise<Character | null> {
    this.cancelActorPick();
    return new Promise(resolve => {
      this.actorPick.value = { ids: new Set(ids), tone, done: resolve };
    });
  }

  public cancelActorPick(): void {
    this.finishActorPick(null);
  }

  private finishActorPick(character: Character | null): void {
    const pick = this.actorPick.value;
    if (!pick || pick.finished) return;
    pick.finished = true;
    pick.done(character);
    // Cleared a microtask later, not now: a script that asks again as soon as it has its answer (a spell cast on
    // one person after another) replaces the pick first. Cleared at once, the candidates would lose their class
    // for a render, the stage's hit mask (v-if on interactive) would be rebuilt under the pointer, and the hover
    // glow would drop until the mouse next moves.
    queueMicrotask(() => {
      if (this.actorPick.value === pick) this.actorPick.value = null;
    });
  }

  /** Whether a click on this character answers a pending pickActor. */
  public isActorPickable(charId: string): boolean {
    return !!this.actorPick.value?.ids.has(charId);
  }

  /** Whether a character has something to say: a waiting talk event, or a scene in the `dialogue` trait. */
  public canTalkTo(character: Character): boolean {
    if (this.contentGraph.waitingTalk(character.id)) return true;
    return this.game.characterSystem.traitsMap.has('dialogue') && !!character.getTrait('dialogue');
  }

  /**
   * Starts a conversation with a character: the first talk event that is waiting for them, or else the
   * scene their `dialogue` trait names. False when they have nothing to say.
   */
  public talkTo(character: Character): boolean {
    const talk = this.contentGraph.waitingTalk(character.id);
    if (talk) {
      this.playScene(talk.id, talk.dungeonId);
      return true;
    }
    const dialogue = this.game.characterSystem.traitsMap.has('dialogue') ? character.getTrait('dialogue') : '';
    if (!dialogue) return false;
    this.playSceneResolver(String(dialogue));
    return true;
  }

  /**
   * A click on one of the room's people. Fires the cancellable `actor_click` emitter; unless a
   * listener returns false, her first waiting talk event plays, or else the scene her `dialogue` trait names.
   */
  public clickActor(charId: string): void {
    if (this.isActorPickable(charId)) {
      this.finishActorPick((this.game.characterSystem.getCharacter(charId) as Character) ?? null);
      return;
    }
    if (!this.isActorClickable(charId)) return;
    const character = this.game.characterSystem.getCharacter(charId);
    if (!character) return;
    if (!this.game.trigger('actor_click', character)) return;
    this.talkTo(character as Character);
  }

  /**
   * @param snap Cut the camera to the room instead of gliding to it. Set by a cross-dungeon entry
   * (enterDungeon), where the reused map container still holds the previous dungeon's scroll
   * offset. It assumes the caller has just swapped the dungeon in reactively — see the scheduling
   * note at the centering call below.
   */
  /**
   * Mark rooms explored without walking into them: each one becomes visited and visible, and its
   * neighbors visible, as an entry would leave the map. `spec` is a comma list of room ids in the
   * current dungeon, or `dungeon.room` for another one. No room events or room_enter hooks run.
   */
  public revealRooms(spec: string): void {
    for (const token of String(spec ?? '').split(',').map(s => s.trim()).filter(Boolean)) {
      const dot = token.indexOf('.');
      const dungeonId = dot === -1 ? this.currentDungeonId.value! : token.slice(0, dot);
      const roomId = dot === -1 ? token : token.slice(dot + 1);
      const data = this.dungeonDatas.value.get(dungeonId);
      if (!data) {
        gameLogger.error(`[reveal_room] no dungeon data for "${dungeonId}" (${token})`);
        continue;
      }
      data.addVisitedRoom(roomId);
      data.addVisibleRoom(roomId);
      // Neighbors are only known for the loaded dungeon; another dungeon's map fills in on entry.
      if (dungeonId === this.currentDungeonId.value) {
        const room = this.currentDungeon.value?.getRoomById(roomId);
        if (!room) {
          gameLogger.error(`[reveal_room] room "${roomId}" not found in ${dungeonId}`);
          continue;
        }
        for (const neighbor of room.neighbors) data.addVisibleRoom(neighbor.id);
      }
    }
  }

  // ignore types
  public enterRoom(roomId: string, snap = false): Boolean {

    // Encumbrance block runs before any enter logic (room_enter_before never fires when blocked).
    if (this.isMovementBlocked()) return false;

    let dungeon = this.currentDungeon.value!;
    // enterDungeon already asked the lock and the listeners, before it switched dungeons.
    const cleared = this.entryCleared;
    this.entryCleared = false;
    if (!cleared) {
      const led = this.followEmptyRoom(dungeon.id, roomId);
      if (led !== null) return led;
    }
    let room = dungeon.getRoomById(roomId)!;
    // Where the player is coming from, for the room hooks (a cross-dungeon entry left it in entryFrom).
    const from = this.entryFrom ?? { roomId: this.currentRoomId.value || '', dungeonId: dungeon.id };
    this.entryFrom = null;

    // Key lock: auto-use the key from the party bag, or refuse entry. Runs before any
    // room_enter logic so listeners never see a refused entry. Scene-driven movement bypasses
    // the lock (same contract as isMovementBlocked — a story {enter} can never softlock).
    if (room.key && this.currentSceneId.value == null) {
      if (!this.tryUnlockRoom(dungeon.id, roomId, room.key, room.keyConsume)) {
        return false;
      }
    }
    if (!cleared && !this.passRoomGate(dungeon.id, roomId)) return false;

    if (room.actions?.room_enter_before) {
      this.game.logicSystem.resolveActions(room.actions.room_enter_before);
    }

    if (!cleared && !this.game.trigger('room_enter_before', roomId, dungeon.id, from.roomId, from.dungeonId)) {
      return false;
    }

    this.resetEvent();

    // Remember where we came from (only on an actual room change) before overwriting current.
    if (this.currentRoomId.value && this.currentRoomId.value !== roomId) {
      this.previousRoomId.value = this.currentRoomId.value;
    }
    this.currentRoomId.value = roomId;
    this.usedDungeonData.value.addVisitedRoom(roomId);
    this.usedDungeonData.value.addVisibleRoom(roomId);
    if (this.currentRoom.value) {
      for (let neighbor of this.currentRoom.value.neighbors) {
        this.usedDungeonData.value.addVisibleRoom(neighbor.id);
      }
    }

    if (snap) {
      // nextTick, not setTimeout: it lands in the same checkpoint that patches #sub-wrapper to the
      // new dungeon's size, so the map never paints a frame at the old scroll offset — and the
      // scroll still clamps against the NEW content extent, not the outgoing dungeon's. This holds
      // because the only snap caller reassigns currentDungeon two statements earlier, queueing a
      // render job for nextTick to chain onto.
      nextTick(() => this.centerToActiveLocation());
    } else {
      // Deferred on purpose: #sub-wrapper's width/height are inline styles patched on Vue's flush,
      // so a synchronous scroll would clamp against the previous extent. A macrotask is fine here —
      // a same-dungeon move animates anyway, so an intervening paint costs nothing.
      setTimeout(() => {
        this.centerToActiveLocation(true);
      }, 0);
    }
    this.selectedEncounterId.value = null;

    // The room's people are standing in it before anything of the room plays: its enter actions and
    // its event find them on stage.
    this.syncResidents();

    // Before room_enter_after, so a listener already sees anything this reveals.
    this.scanDiscoverableEncounters();

    if (room.actions?.room_enter_after) {
      this.game.logicSystem.resolveActions(room.actions.room_enter_after);
    }
    this.game.trigger('room_enter_after', roomId, dungeon.id, from.roomId, from.dungeonId);
    this.syncAmbience();
    gameLogger.info(`Room ${roomId} entered`);

    // After room_enter_after, so an `if{}` in the description reads the room's settled state.
    // Before triggerEvent, whose scene takes the box over and wipes the flash line-up anyway.
    this.runRoomEncounterActions(room);

    this.triggerEvent();
    return true; // room can be entered
  }


  // ignore types
  public movePath(end: DungeonRoom) {
    this.cancelPathMovement();
    if (!this.currentRoom.value) {
      return;
    }
    let locs = this.findPath(this.currentRoom.value, end);

    if (!locs) {
      this.global.addNotificationId("cant_reach");
      return;
    }

    locs.shift();

    type TaskFunction = () => Observable<DungeonRoom>;

    const tasks: TaskFunction[] = locs.map(item => {
      return () => of(item).pipe(tap(taskObj => {
        // Access properties of the object here
        if (this.game.coreSystem.getState('game_state') == "exploration") {

          let isEntered = this.enterRoom(taskObj.id);
          if (!isEntered) {
            this.cancelPathMovement();
            return;
          }
        } else {
          this.cancelPathMovement();
        }

      }));
    });

    const delayInMilliseconds: number = 500; // movement delay mc

    // Create a queue of tasks using the `from` operator.
    // Using `concatMap` to ensure each task is executed sequentially with a delay in between.
    // Initial delay(0) ensures subscription is assigned before first task executes
    // (prevents race condition when enterRoom triggers a scene synchronously)
    const taskQueue$: Observable<DungeonRoom> = from(tasks).pipe(
      delay(0),
      concatMap((task: TaskFunction) => task().pipe(delay(delayInMilliseconds)))
    );

    // Subscription to manage the active task queue execution
    this.moveSubscription = taskQueue$.subscribe(
      {
        //complete: () => console.log('All tasks completed!')  // Callback when all tasks complete
      }
    );

  }

  // ignore types
  public cancelPathMovement() {
    if (this.moveSubscription) {
      //console.log("cancelling path movement");
      this.moveSubscription.unsubscribe();  // Unsubscribe to stop the task execution
      //console.log('All tasks canceled!');
    }
  }

  /**
   * A room is closed while its key lock has not been turned yet. Only the lock the engine
   * knows about counts — a script gate in room_enter_before is invisible here, and movePath
   * simply stops when it refuses.
   */
  private isRoomClosed(room: DungeonRoom): boolean {
    if (!room.key) return false;
    const dungeonId = this.currentDungeon.value?.id;
    const dungeonData = dungeonId ? this.dungeonDatas.value.get(dungeonId) : null;
    return !dungeonData?.unlockedRooms.has(room.id);
  }

  /**
   * Shortest route by room count, but a closed room on the way costs more than any detour
   * through open ones, so the walk only tries a locked door when no open route exists. The
   * destination itself is exempt: clicking a locked room is asking to try its door, and the
   * enterRoom gate turns the key or refuses there. Weights are (rooms + 1) per closed step
   * and 1 per open step, so fewer closed rooms always beats fewer steps.
   */
  public findPath(start: DungeonRoom, end: DungeonRoom): DungeonRoom[] | null {
    const closedStep = (this.currentDungeon.value?.rooms.size ?? 0) + 1;
    const best: Map<string, number> = new Map([[start.id, 0]]);
    const queue: QueueLoc[] = [{ node: start, path: [start], cost: 0 }];

    while (queue.length > 0) {
      queue.sort((a, b) => a.cost - b.cost);
      const { node, path, cost } = queue.shift()!;

      if (node.id === end.id) {
        return path;
      }
      // A cheaper way here was already expanded
      if ((best.get(node.id) ?? Infinity) < cost) {
        continue;
      }

      for (const neighbor of node.neighbors) {
        const step = neighbor.id !== end.id && this.isRoomClosed(neighbor) ? closedStep : 1;
        const next = cost + step;
        if (next < (best.get(neighbor.id) ?? Infinity)) {
          best.set(neighbor.id, next);
          queue.push({ node: neighbor, path: [...path, neighbor], cost: next });
        }
      }
    }
    return null;
  }


  @Skip()
  public gameMapContainer = ref<HTMLElement | null>(null);

  // ignore types
  public centerToActiveLocation(smooth = false) {

    if (this.currentDungeon.value?.dungeon_type !== 'map') {
      return;
    }

    //console.error("activeLoc");
    let el = this.gameMapContainer.value;
    if (!el) {
      // console.error("No game map container found");
      return;
    }

    let behavior;
    if (smooth) {
      behavior = 'smooth';
    } else {
      behavior = 'instant';
    }
    if (!this.currentRoom.value) {
      return;
    }
    const zoomFactor = this.game.coreSystem.getState<number>('map_zoom_factor');
    const padding = this.currentDungeon.value?.padding || 0;

    // Room coordinates are in the content space (without padding)
    // Account for padding and zoom (zoom is applied via CSS transform)
    const targetX = (this.currentRoom.value.xCenter + padding) * zoomFactor;
    const targetY = (this.currentRoom.value.yCenter + padding) * zoomFactor;

    el.scrollTo({
      left: targetX - el.clientWidth / 2,
      top: targetY - el.clientHeight / 2,
      behavior: behavior as ScrollBehavior
      //behavior: 'auto'
    });

    //console.warn(this.getCurrentLocation().y);
  }

  /** Center on the selected encounter when one is still visible, else on the current room. */
  public centerToActive(smooth = false) {
    if (this.selectedEncounter.value?.getVisibilityState()) {
      this.centerToActiveEncounter(smooth);
    } else {
      this.centerToActiveLocation(smooth);
    }
  }

  // ignore types
  public centerToActiveEncounter(smooth = false) {

    if (this.currentDungeon.value?.isScreenLike) {
      return;
    }

    if (!this.selectedEncounter.value) {
      return;
    }

    const el = this.gameMapContainer.value;
    if (!el) {
      return;
    }

    let behavior;
    if (smooth) {
      behavior = 'smooth';
    } else {
      behavior = 'instant';
    }

    const zoomFactor = this.game.coreSystem.getState<number>('map_zoom_factor');
    const padding = this.currentDungeon.value?.padding || 0;

    // Encounter coordinates are in the content space (without padding)
    // Account for padding and zoom (zoom is applied via CSS transform)
    const center = this.selectedEncounter.value.getMapCenter();
    const targetX = (center.x + padding) * zoomFactor;
    const targetY = (center.y + padding) * zoomFactor;

    el.scrollTo({
      left: targetX - el.clientWidth / 2,
      top: targetY - el.clientHeight / 2,
      behavior: behavior as ScrollBehavior
    });
  }

  /**
   * Advance to the next scene. `instant` only matters when there IS no next scene: the fallback
   * exit closes immediately instead of playing the graceful actor fade-out. Callers that are
   * already swapping the whole screen (battle teardown) pass true — otherwise a restored cast the
   * player never saw would linger for EVENT_CLOSE_MS and read as actors flashing in.
   */
  public nextScene(instant: boolean = false) {
    let sceneId = this.currentSceneId.value;
    this.game.coreSystem.setState('overlay_state', 'overlay-navigation');

    if (!sceneId) {
      this.exitEvent(false, instant);
      return;
    }

    let dungeonId = this.activeDungeonId.value || this.currentDungeonId.value;
    if (!dungeonId) {
      gameLogger.warn("No active dungeon ID, cannot navigate to next scene");
      return;
    }

    // A delayed branch choice ({battle} etc.) resumes into the branch the player took,
    // not the row's first one. Only for the scene it was clicked from — so a mid-battle
    // cutaway's exit, or a battle that was lost, can never consume it.
    const resume = this.pendingResume;
    this.pendingResume = null;
    if (resume && resume.fromSceneId === sceneId) {
      if (this.dungeonLines.get(dungeonId)?.has(resume.target)) {
        this.playScene(resume.target, dungeonId);
      } else {
        // The branch has no content of its own — the scene is over.
        this.exitEvent(false, instant);
      }
      return;
    }

    // Use getNextSceneId to find the next scene
    const nextSceneId = this.getNextSceneId(sceneId);

    if (nextSceneId) {
      this.playScene(nextSceneId, dungeonId);
    } else {
      // No next scene found, exit the scene
      this.exitEvent(false, instant);
    }
  }

  public getNextSceneId(sceneId: string): string | null {
    if (!sceneId) {
      return null;
    }

    let dungeonId = this.activeDungeonId.value || this.currentDungeonId.value;
    if (!dungeonId) {
      gameLogger.warn("No active dungeon ID, cannot determine next scene");
      return null;
    }

    let lines = this.dungeonLines.get(dungeonId);
    if (!lines) {
      gameLogger.error(`Dungeon lines not found for dungeon ${dungeonId}`);
      return null;
    }

    // Parse the current scene ID: #scene_name.row.block.paragraph
    let vals = sceneId.split('.');
    let lastThree = vals.slice(-3);
    let scene_row = parseInt(lastThree[0]);
    let scene_block = parseInt(lastThree[1]);
    let scene_paragraph = parseInt(lastThree[2]);
    let firstN = vals.slice(0, vals.length - 3);
    let scene_name = firstN.join(".").slice(1);

    // 1. Try to find the next paragraph (same row, same block, paragraph + 1)
    let nextParagraphId = this.compileSceneId(scene_name, scene_row, scene_block, scene_paragraph + 1);
    if (lines.has(nextParagraphId)) {
      return nextParagraphId;
    }
    /*
        // 2. Try to find the next block (same row, block + 1, paragraph 1)
        let nextBlockId = this.compileSceneId(scene_name, scene_row, scene_block + 1, 1);
        if (lines.has(nextBlockId)) {
          return nextBlockId;
        }
    */
    // 3. Try to find the next row (row + 1, block 1, paragraph 1)
    let nextRowId = this.compileSceneId(scene_name, scene_row + 1, 1, 1);
    if (lines.has(nextRowId)) {
      return nextRowId;
    }

    // 4. Try to find the next 2 rows (row + 2, block 1, paragraph 1). Need it to work with choices.
    let nextRow2Id = this.compileSceneId(scene_name, scene_row + 2, 1, 1);
    if (lines.has(nextRow2Id)) {
      return nextRow2Id;
    }

    // 5. No next scene found
    return null;
  }

  // ignore types
  public getBlockId(sceneId: string, shift: number): string | null {
    if (!sceneId) {
      return null;
    }

    let dungeonId = this.activeDungeonId.value || this.currentDungeonId.value;
    if (!dungeonId) {
      gameLogger.warn("No active dungeon ID, cannot determine block");
      return null;
    }

    let lines = this.dungeonLines.get(dungeonId);
    if (!lines) {
      gameLogger.error(`Dungeon lines not found for dungeon ${dungeonId}`);
      return null;
    }

    // Parse the current scene ID: #scene_name.row.block.paragraph
    let vals = sceneId.split('.');
    let lastThree = vals.slice(-3);
    let scene_row = parseInt(lastThree[0]);
    let scene_block = parseInt(lastThree[1]);
    let firstN = vals.slice(0, vals.length - 3);
    let scene_name = firstN.join(".").slice(1);

    // Calculate target block
    let targetBlock = scene_block + shift;

    // Block must be positive
    if (targetBlock < 1) {
      return null;
    }

    // Try to find the target block (same row, target block, paragraph 1)
    let targetBlockId = this.compileSceneId(scene_name, scene_row, targetBlock, 1);
    if (lines.has(targetBlockId)) {
      return targetBlockId;
    }

    return null;
  }


  // Quest System Start
  public quests: Ref<Map<string, QuestObject>> = ref(new Map());

  @Skip()
  public questsByDungeon: ComputedRef<Map<string, QuestObject[]>> = computed(() => {
    const allQuests = Array.from(this.quests.value.values()).filter(q => this.hasQuestDefinition(q.dungeonId, q.id));

    // Filter out completed quests if toggle is off
    const questsToShow = this.game.coreSystem.getState<boolean>('is_show_completed_quests')
      ? allQuests
      : allQuests.filter(q => !this.isQuestCompleted(q));

    // Sort quests by lastUpdated (most recent first)
    questsToShow.sort((a, b) => b.lastUpdated - a.lastUpdated);

    const grouped = new Map<string, QuestObject[]>();

    for (const quest of questsToShow) {
      if (!grouped.has(quest.dungeonId)) {
        grouped.set(quest.dungeonId, []);
      }
      grouped.get(quest.dungeonId)!.push(quest);
    }

    // Convert to array, sort dungeons by most recent quest, then back to Map
    const sortedEntries = Array.from(grouped.entries()).sort((a, b) => {
      // Get the most recent quest from each dungeon
      const mostRecentA = Math.max(...a[1].map(q => q.lastUpdated));
      const mostRecentB = Math.max(...b[1].map(q => q.lastUpdated));
      return mostRecentB - mostRecentA;
    });

    return new Map(sortedEntries);
  });

  // ignore types
  public isQuestCompleted(quest: QuestObject): boolean {
    // Check if any log in any goal has progress: 2
    for (const goal of quest.goals) {
      for (const logId of goal.logs) {
        const line = this.getQuestLine(quest.dungeonId, quest.id, goal.id, logId);
        if (line?.params?.progress === 2) {
          return true;
        }
      }
    }
    return false;
  }

  // ignore types
  public isGoalCompleted(quest: QuestObject, goalId: string): boolean {
    const goal = quest.goals.find(g => g.id === goalId);
    if (!goal) return false;

    // Check if any log in this goal has progress >= 1
    for (const logId of goal.logs) {
      const line = this.getQuestLine(quest.dungeonId, quest.id, goalId, logId);
      if (line && line.params) {
        // Warn if params exist but progress is missing
        if (line.params.progress === undefined) {
          const otherParams = Object.keys(line.params).filter(key => !['mark', 'if', 'ifOr', '__meta'].includes(key));
          if (otherParams.length > 0) {
            gameLogger.warn(`Quest line ${line.id} has params but missing 'progress'. Found: ${otherParams.join(', ')}`);
          }
        }
      }
      if (line && line.params && (line.params.progress === 1 || line.params.progress === 2)) {
        return true;
      }
    }
    return false;
  }

  // ignore types
  public getQuestLine(dungeonId: string, questId: string, goalId: string, logId: string): DungeonLine | null {
    const lines = this.dungeonLines.get(dungeonId);
    if (!lines) return null;

    const lineKey = `$${questId}.${goalId}.${logId}`;
    return lines.get(lineKey) || null;
  }

  public getDungeonName(dungeonId: string): string {
    const lines = this.dungeonLines.get(dungeonId);
    if (!lines) return dungeonId;

    const nameLine = lines.get('$dungeon_name');
    return nameLine?.val || dungeonId;
  }

  /** A dungeon's parsed `_config_` params by id (id, dungeon_type, traits, actions, ...). Works for
   *  any dungeon, not just the current one; undefined if the id is unknown. */
  public getDungeonConfig(dungeonId: string): DungeonConfigParsed | undefined {
    return this.dungeonLines.get(dungeonId)?.get('_config_')?.params as DungeonConfigParsed | undefined;
  }

  /**
   * Whether the content still defines this quest (its `$quest.main` title line). Saves keep quest
   * progress by id, so a quest the content renamed, merged or removed is still in an older save;
   * the quest log hides it instead of listing its raw id.
   */
  public hasQuestDefinition(dungeonId: string, questId: string): boolean {
    const lines = this.dungeonLines.get(dungeonId);
    return !!lines && (lines.has(`$${questId}.main`) || lines.has(`$${questId}.main.`));
  }

  /** Dev playtests: name every saved quest and log entry the content no longer defines (Problems tab). */
  public reportOrphanQuests(): void {
    for (const quest of this.quests.value.values()) {
      const key = `${quest.dungeonId}.${quest.id}`;
      if (!this.hasQuestDefinition(quest.dungeonId, quest.id)) {
        reportDevProblem('quest', `Quest '${key}' is in the save but not in the content; the quest log hides it`, { sceneId: null, dungeonId: quest.dungeonId });
        continue;
      }
      for (const goal of quest.goals) {
        for (const logId of goal.logs) {
          if (!this.getQuestLine(quest.dungeonId, quest.id, goal.id, logId)) {
            reportDevProblem('quest', `Quest log '${key}.${goal.id}.${logId}' is in the save but not in the content; the quest log hides it`, { sceneId: null, dungeonId: quest.dungeonId });
          }
        }
      }
    }
  }

  public getQuestTitle(dungeonId: string, questId: string): string {
    const line = this.getQuestLine(dungeonId, questId, 'main', '');
    if (!line) {
      // Try without the trailing part
      const lines = this.dungeonLines.get(dungeonId);
      if (!lines) return questId;
      const titleLine = lines.get(`$${questId}.main`);
      return titleLine?.val || questId;
    }
    return line.val;
  }

  public getGoalTitle(dungeonId: string, questId: string, goalId: string): string {
    const lines = this.dungeonLines.get(dungeonId);
    if (!lines) return goalId;

    const goalLine = lines.get(`$${questId}.${goalId}`);
    return goalLine?.val || goalId;
  }

  /** Take one log entry out of the save's quest progress; an emptied goal and an emptied quest go with it. */
  public removeQuestLog(dungeonId: string, questId: string, goalId: string, logId: string): void {
    const questKey = `${dungeonId}.${questId}`;
    const quest = this.quests.value.get(questKey);
    const goal = quest?.goals.find(g => g.id === goalId);
    if (!quest || !goal) return;
    goal.logs = goal.logs.filter(l => l !== logId);
    if (!goal.logs.length) quest.goals = quest.goals.filter(g => g !== goal);
    if (!quest.goals.length) this.quests.value.delete(questKey);
  }

  public addQuestLog(dungeonId: string, questId: string, goalId: string, logId: string) {
    const questKey = `${dungeonId}.${questId}`;
    if (!this.getQuestLine(dungeonId, questId, goalId, logId)) {
      reportDevProblem('quest', `Quest log '${questKey}.${goalId}.${logId}' is not in the content`);
    }

    let quest = this.quests.value.get(questKey);
    const isNewQuest = !quest;
    let wasQuestCompleted = false;

    if (!quest) {
      quest = {
        id: questId,
        dungeonId: dungeonId,
        lastUpdated: Date.now(),
        goals: []
      };
      this.quests.value.set(questKey, quest);
    } else {
      // Check if quest was already completed before adding this log
      wasQuestCompleted = this.isQuestCompleted(quest);
    }

    let goal = quest.goals.find(g => g.id === goalId);

    // Check if log already exists - if so, do nothing
    if (goal && goal.logs.includes(logId)) {
      return;
    }

    if (!goal) {
      goal = {
        id: goalId,
        logs: [],
        isCompleted: false
      };
    } else {
      // If goal exists, remove it from current position (we'll add it to the correct top position)
      const goalIndex = quest.goals.findIndex(g => g.id === goalId);
      if (goalIndex > -1) {
        quest.goals.splice(goalIndex, 1);
      }
    }

    // Add log (we know it doesn't exist because we checked above)
    goal.logs.push(logId);
    gameLogger.info(`[quest] Added quest log: ${dungeonId}.${questId}.${goalId}.${logId}`);

    // Update goal completion status
    goal.isCompleted = this.isGoalCompleted(quest, goalId);

    // Add the goal to the correct position in the array
    if (goalId === 'main') {
      // Main goal always at the beginning
      quest.goals.unshift(goal);
    } else {
      // Check if 'main' goal exists
      const mainGoalIndex = quest.goals.findIndex(g => g.id === 'main');
      if (mainGoalIndex >= 0) {
        // Insert after main goal
        quest.goals.splice(1, 0, goal);
      } else {
        // No main goal, add to top
        quest.goals.unshift(goal);
      }
    }

    // Update quest timestamp to move it to top of list
    quest.lastUpdated = Date.now();

    // Trigger reactivity
    this.quests.value = new Map(this.quests.value);

    // Return quest state info for caller to handle flash notifications
    const result = {
      isNewQuest,
      wasQuestCompleted,
      isQuestCompletedNow: this.isQuestCompleted(quest),
      questTitle: this.getQuestTitle(dungeonId, questId)
    };
    this.game.trigger('quest_updated', quest.id, goalId, result, dungeonId);
    return result;
  }

  // Quest System End

  // Replay Gallery Scene System Start

  @Skip()
  replaySceneObject: ReplaySceneObject | null = null;


  // ignore types
  public getReplaySceneObject(): ReplaySceneObject {
    if (this.replaySceneObject) {
      return this.replaySceneObject;
    }

    // Build the replay scene object from dungeon lines
    let result: ReplaySceneObject = { dungeons: [] };



    for (const [dungeonId, lines] of this.dungeonLines) {

      // get the order of the dungeon
      let config = lines.get('_config_');
      let order = config?.params?.order ?? 0;

      const scenes: { id: string; name: string; unlocked: boolean }[] = [];
      let dungeonName = dungeonId;

      // Get dungeon name from $dungeon_name line
      const nameLine = lines.get('$dungeon_name');
      if (nameLine) {
        dungeonName = nameLine.val;
      }

      // Find all scenes with line.params?.view (gallery scenes)
      for (const [lineId, line] of lines) {
        if (line.params?.view) {
          scenes.push({
            id: lineId,
            name: line.params.view,
            unlocked: false  // Will be updated on each mount by the component
          });
        }
      }

      // Only add dungeon if it has gallery scenes
      if (scenes.length > 0) {
        result.dungeons!.push({
          id: dungeonId,
          name: dungeonName,
          scenes,
          order
        });
      }
    }

    // sort the dungeons by order
    if (result.dungeons) {
      result.dungeons = result.dungeons.sort((a, b) => a.order - b.order);
    }

    this.replaySceneObject = result;
    return result;
  }

  // ignore types
  public async replayScene(sceneId: string, dungeonId: string, unlocked: boolean): Promise<void> {
    if (!unlocked && !this.game.getState('replay_mode_unlock_scenes')) {
      Global.getInstance().addNotificationId("error_replay_scene_locked");
      return;
    }

    if (!this.game.getState('replay_mode')) {
      if (this.game.getState('disable_saves')) {
        Global.getInstance().addNotificationId("error_replay_save_disabled");
        return;
      } else {
        // save the game first (hidden so it doesn't show in save list)
        await this.game.saveGame("__replay_scene__", { hidden: true });
        this.game.coreSystem.setState('replay_mode', true);
      }
    }

    this.resetEvent();
    // A replayed scene starts from daylight — the grade belongs to wherever the player actually is,
    // not to a gallery replay. Cleared unconditionally so replaying a second scene from inside
    // replay mode doesn't inherit a grade the first one set. Instant: this is a hard context switch.
    // Leaving replay reloads the save taken just above, which restores whatever grade was live then.
    this.setGrade(false, true);
    this.setAmbient(false);
    // After the save above, so a listener's changes (putting a cast into the scene's look) end with the replay.
    this.game.trigger('scene_replay_before', sceneId, dungeonId);
    this.playScene(sceneId, dungeonId);
  }


  // Log System

  public logs: LogObject[] = [];
  public isLogsPopupOpen: Ref<boolean> = ref(false);

  // ignore types
  public addLog(content: string, isChoice: boolean): void {

    let log: LogObject = {
      content: content,
      isChoice: isChoice,
    };

    if (!isChoice) {
      log.flash = this.cachedFlashArray.value;
      log.character = this.game.getCharacter(this.talkingCharacterId.value || '')?.getName() || '';
    }

    this.logs.push(log);

    // Trim logs from beginning if exceeding max_log
    const maxLog = this.game.coreSystem.getState('max_log') as number;
    if (maxLog && this.logs.length > maxLog) {
      this.logs.splice(0, this.logs.length - maxLog);
    }
  }

}
