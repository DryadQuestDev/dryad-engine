import { EntityStatSchema } from "../schemas/entityStatSchema";
import { CharacterStatusSchema } from "../schemas/characterStatusSchema";
import { EntityAttributeSchema } from "../schemas/entityAttributeSchema";
import { CharacterSkinLayerSchema } from "../schemas/characterSkinLayerSchema";
import { PropertySchema } from "../schemas/propertySchema";
import { EntityTraitSchema, DataEntityTraitSchema, CharacterTraitSchema } from "../schemas/entityTraitSchema";
import { StatusMetaSchema } from "../schemas/statusMetaSchema";
import { StatMetaSchema } from "../schemas/statMetaSchema";
import { AssetMetaSchema } from "../schemas/assetMetaSchema";
import { ScenePointSchema } from '../schemas/scenePointSchema';
import { MarkSchema } from '../schemas/markSchema';
import { CharacterTemplateSchema } from "../schemas/characterTemplateSchema";
import { DungeonConfigObject, DungeonConfigSchema, type DungeonType } from "../schemas/dungeonConfigSchema";
import { DungeonEncounterSchema } from "../schemas/dungeonEncounterSchema";
import { DungeonRoomSchema } from "../schemas/dungeonRoomSchema";
import { SettingsSchema } from "../schemas/settingsSchema";
import { ManifestSchema } from "../schemas/manifestSchema";
import { Schema } from "../utility/schema";
import { DevEncountersDefaultSchema } from "../schemas/devEncountersDefaultSchema";
import { DevFilterPresetSchema } from "../schemas/devFilterPresetSchema";
import { FILTER_PRESETS_FILE } from "./filterPresets";
import { MusicSchema } from "../schemas/musicSchema";
import { SoundSchema } from "../schemas/soundSchema";
import { PluginSchema } from "../schemas/pluginShema";
import { ItemTemplateSchema } from "../schemas/itemTemplateSchema";
import { ItemSlotSchema } from "../schemas/itemSlotSchema";
import { ItemCategorySchema } from "../schemas/itemCategorySchema";
import { ItemInventorySchema } from "../schemas/itemInventorySchema";
import { AssetSchema } from "../schemas/assetSchema";
import { DevSettingsSchema } from "../schemas/devSettings";
import { CharacterSceneSlotSchema } from "../schemas/characterSceneSlotSchema";
import { GallerySchema } from "../schemas/gallerySchema";
import { CustomChoiceSchema } from "../schemas/customChoiceSchema";
import { LocaleSchema } from "../schemas/localeSchema";
import { ItemRecipeSchema } from "../schemas/itemRecipeSchema";
import { RecipeGroupSchema } from "../schemas/recipeGroupSchema";
import ExamplePopup from "./views/customPopups/ExamplePopup.vue";
import SkillTreeEditorPopup from "./views/customPopups/SkillTreeEditorPopup.vue";
import FacePickerPopup from "./views/customPopups/FacePickerPopup.vue";
import ItemSlotPickerPopup from "./views/customPopups/ItemSlotPickerPopup.vue";
import CharacterSceneSlotPopup from "./views/customPopups/CharacterSceneSlotPopup.vue";
import AssetPopup from "./views/customPopups/AssetPopup.vue";
import MaskEditorPopup from "./views/customPopups/MaskEditorPopup.vue";
import ScenePointEditorPopup from './views/customPopups/ScenePointEditorPopup.vue';
import DungeonContentEditor from "./views/customPopups/DungeonContentEditor.vue";
import AbilityPickerPopup from "./views/customPopups/AbilityPickerPopup.vue";
import StatsPopup from "./views/customPopups/StatsPopup.vue";
import AbilityEditorPopup from "./views/customPopups/abilityEditor/AbilityEditorPopup.vue";
import BalanceSheetPopup from "./views/customPopups/abilityEditor/BalanceSheetPopup.vue";
import InventoryEditorPopup from "./views/customPopups/inventoryEditor/InventoryEditorPopup.vue";
import ItemEditorPopup from "./views/customPopups/itemEditor/ItemEditorPopup.vue";
import { DevEditorLayoutSchema } from "../schemas/devEditorLayoutSchema";
import { EDITOR_LAYOUTS_FILE } from "./editorLayouts";
import { StatGroupSchema } from "../schemas/statGroupSchema";
import { StatusGroupSchema } from "../schemas/statusGroupSchema";
import { Editor } from "./editor";
import { SkillSlotSchema } from "../schemas/skillSlotSchema";
import { SkillTreeSchema } from "../schemas/skillTreeSchema";
import { AbilityDefinitionSchema } from "../schemas/abilityDefinitionSchema";
import { AbilityGroupSchema } from "../schemas/abilityGroupSchema";
import { AbilityTemplateSchema } from "../schemas/abilityTemplateSchema";
import { PoolDefinitionSchema } from "../schemas/poolDefinitionSchema";
import { PoolEntrySchema } from "../schemas/poolEntrySchema";
import { NarrativeTagSchema, NarrativeSlotSchema, NarrativeStateSchema, NarrativeSegmentSchema } from "../schemas/narrativeSchema";
import { RecordSchema } from "../schemas/recordSchema";
import { AccoladeSchema } from "../schemas/accoladeSchema";
import { AccoladeTierSchema } from "../schemas/accoladeTierSchema";
import { AccoladeGroupSchema } from "../schemas/accoladeGroupSchema";
import { EncyclopediaTreeSchema } from "../schemas/encyclopediaTreeSchema";
import { CharacterViewSchema } from "../schemas/characterViewSchema";

export type EditorTab = {
  id: string,
  name?: string,
  subtabs: {
    id: string,
    create?: 'game' | 'mod' | 'dungeon',
    file?: string,
    schema?: Schema,
    isArray?: boolean,
    title?: string,
    name?: string, // hardcoded tab title and form title (later: to forms add 's' to the end if it doesn't have 's' already at the end)
    requiresMod?: boolean,
    requiresDungeon?: boolean,
    showMap?: boolean,
    disableId?: boolean,
    loadSkinAttributes?: boolean,
    isPlugins?: boolean, // todo: implement, only for plugins tab
    specificDungeonTypes?: DungeonType[],
    ignoreDefaultValues?: boolean,
    customPopups?: string[],
    // A registered custom component shown in place of the form, bound to the tab's object (popup
    // props: `item`, `coreItem`, `schema`, `subtabId`). Single-object tabs only. It shows the tab's
    // Save and popup buttons by placing SubtabActions in its own toolbar.
    view?: string,
    // Fields the form leaves out, keeping their values: a field another subtab of the same file edits.
    hideFields?: string[],
  }[],
  disabled?: boolean, // if disabled when building ui by default
}

export const EDITOR_TABS: EditorTab[] = [
  {
    // The Start page (StartPage.vue): template cards, games and docs. Reached from the header's
    // Start entry, and the first thing a fresh editor shows.
    id: 'start',
    subtabs: [{ id: 'start' }],
    disabled: true,
  },
  {
    id: 'new',
    subtabs: [
      {
        id: 'new_game',
        create: 'game',
        schema: ManifestSchema,
      },
      {
        id: 'new_mod',
        create: 'mod',
        schema: ManifestSchema,
        ignoreDefaultValues: true,
      },
      {
        id: 'new_dungeon',
        create: 'dungeon',
        schema: DungeonConfigSchema,
      },
    ],
    disabled: true,
  },
  {
    id: 'general',
    subtabs: [
      {
        id: 'manifest',
        schema: ManifestSchema,
        file: 'manifest',
        title: 'manifest',
        requiresMod: true,
        disableId: true,
        ignoreDefaultValues: true,
      },
      {
        id: 'properties',
        schema: PropertySchema,
        file: 'properties',
        title: 'property',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'game_settings',
        schema: SettingsSchema,
        file: 'game_settings',
        title: 'game_settings',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'music',
        schema: MusicSchema,
        file: 'music',
        title: 'music',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'sounds',
        schema: SoundSchema,
        file: 'sounds',
        title: 'sounds',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'assets',
        schema: AssetSchema,
        file: 'assets',
        title: 'asset',
        isArray: true,
        requiresMod: true,
        customPopups: ['asset-editor'],
      },
      {
        id: 'scene_points',
        schema: ScenePointSchema,
        file: 'scene_points',
        title: 'scene_point',
        isArray: true,
        requiresMod: true,
        customPopups: ['scene-point-editor'],
      },
      {
        id: 'marks',
        schema: MarkSchema,
        file: 'marks',
        title: 'mark',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'asset_meta',
        schema: AssetMetaSchema,
        file: 'asset_meta',
        title: 'asset_meta',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'galleries',
        schema: GallerySchema,
        file: 'galleries',
        title: 'gallery',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'custom_choices',
        schema: CustomChoiceSchema,
        file: 'custom_choices',
        title: 'custom_choice',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'locale',
        schema: LocaleSchema,
        file: 'locale',
        title: 'locale',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'dungeon_traits',
        schema: DataEntityTraitSchema,
        file: 'dungeon_traits',
        title: 'dungeon_trait',
        isArray: true,
        requiresMod: true,
      },

      /*
      {
        id: 'dev_main',
        schema: DevMainSchema,
        file: 'dev_main',
        title: 'dev_main',
        isArray: true,
        requiresMod: true,
      }
      */
    ],
  },
  {
    id: 'dungeons',
    subtabs: [
      {
        id: 'config',
        schema: DungeonConfigSchema,
        file: '[dungeon]/config',
        title: 'config',
        requiresMod: true,
        requiresDungeon: true,
        disableId: true,
        hideFields: ['dungeon_content'],
      },
      {
        // Same file as config: the content is its `dungeon_content` field, and a save of
        // either tab writes content_parsed.json from both.
        id: 'content',
        schema: DungeonConfigSchema,
        file: '[dungeon]/config',
        title: 'config',
        requiresMod: true,
        requiresDungeon: true,
        disableId: true,
        view: 'dungeon-content-editor',
      },
      {
        id: 'rooms',
        schema: DungeonRoomSchema,
        file: '[dungeon]/rooms',
        title: 'room',
        isArray: true,
        requiresMod: true,
        requiresDungeon: true,
        showMap: true,
        specificDungeonTypes: ['map', 'screen', 'text', 'travel'],
      },
      {
        id: 'encounters',
        schema: DungeonEncounterSchema,
        file: '[dungeon]/encounters',
        title: 'encounter',
        isArray: true,
        requiresMod: true,
        requiresDungeon: true,
        showMap: true,
        // text included so collectables can be authored there too — the runtime
        // loads encounters.json for every dungeon type.
        specificDungeonTypes: ['map', 'screen', 'text', 'travel'],
      },
    ],
  },
  {
    id: 'characters',
    subtabs: [
      {
        id: 'character_traits',
        schema: CharacterTraitSchema,
        file: 'character_traits',
        title: 'character_trait',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'character_stats',
        schema: EntityStatSchema,
        file: 'character_stats',
        title: 'character_stat',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'stat_groups',
        schema: StatGroupSchema,
        file: 'stat_groups',
        title: 'stat_group',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'stat_meta',
        schema: StatMetaSchema,
        file: 'stat_meta',
        title: 'stat_meta',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'character_attributes',
        schema: EntityAttributeSchema,
        file: 'character_attributes',
        title: 'character_attribute',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'character_skin_layers',
        schema: CharacterSkinLayerSchema,
        file: 'character_skin_layers',
        title: 'character_skin_layer',
        isArray: true,
        requiresMod: true,
        loadSkinAttributes: true,
        customPopups: ['mask-editor'],
      },
      {
        id: 'character_templates',
        schema: CharacterTemplateSchema,
        file: 'character_templates',
        title: 'character_template',
        isArray: true,
        requiresMod: true,
        customPopups: ['face-picker', 'stats-panel', 'item-slot-picker', 'ability-picker'],
      },
      {
        id: 'character_statuses',
        schema: CharacterStatusSchema,
        file: 'character_statuses',
        title: 'character_status',
        isArray: true,
        requiresMod: true,
        customPopups: ['face-picker', 'stats-panel', 'ability-picker'],
      },
      {
        id: 'status_groups',
        schema: StatusGroupSchema,
        file: 'status_groups',
        title: 'status_group',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'status_meta',
        schema: StatusMetaSchema,
        file: 'status_meta',
        title: 'status_meta',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'character_slot_templates',
        schema: CharacterSceneSlotSchema,
        file: 'character_slot_templates',
        title: 'character_slot_template',
        isArray: true,
        requiresMod: true,
        customPopups: ['character-scene-slot-editor'],
      },
      {
        id: 'skill_slots',
        schema: SkillSlotSchema,
        file: 'skill_slots',
        title: 'skill_slot',
        isArray: true,
        requiresMod: true,
        customPopups: ['face-picker', 'stats-panel', 'ability-picker'],
      },
      {
        id: 'skill_trees',
        schema: SkillTreeSchema,
        file: 'skill_trees',
        title: 'skill_tree',
        isArray: true,
        requiresMod: true,
        customPopups: ['skill-tree-editor'],
      },
      {
        id: 'ability_definitions',
        schema: AbilityDefinitionSchema,
        file: 'ability_definitions',
        title: 'ability_definition',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'ability_templates',
        schema: AbilityTemplateSchema,
        file: 'ability_templates',
        title: 'ability_template',
        isArray: true,
        requiresMod: true,
        customPopups: ['ability-editor', 'ability-balance-sheet'],
      },
      {
        id: 'ability_groups',
        schema: AbilityGroupSchema,
        file: 'ability_groups',
        title: 'ability_group',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'character_views',
        schema: CharacterViewSchema,
        file: 'character_views',
        title: 'character_view',
        isArray: true,
        requiresMod: true,
      },
      /*
            {
              id: 'templates',
              schema: FighterSchema,
              file: 'fighters',
              title: 'fighter',
              isArray: true,
              requiresMod: true,
            },
      */
    ],
  },
  {
    id: 'items',
    subtabs: [
      {
        id: 'item_slots',
        schema: ItemSlotSchema,
        file: 'item_slots',
        title: 'item_slot',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'item_categories',
        schema: ItemCategorySchema,
        file: 'item_categories',
        title: 'item_category',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'item_traits',
        schema: EntityTraitSchema,
        file: 'item_traits',
        title: 'item_trait',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'item_templates',
        schema: ItemTemplateSchema,
        file: 'item_templates',
        title: 'item_template',
        isArray: true,
        requiresMod: true,
        customPopups: ['item-editor', 'face-picker', 'stats-panel', 'ability-picker'],
      },
      {
        id: 'inventory_traits',
        schema: DataEntityTraitSchema,
        file: 'inventory_traits',
        title: 'inventory_trait',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'inventories',
        schema: ItemInventorySchema,
        file: 'item_inventories',
        title: 'item_inventory',
        isArray: true,
        requiresMod: true,
        customPopups: ['inventory-editor'],
      },
      {
        id: 'item_recipes',
        schema: ItemRecipeSchema,
        file: 'item_recipes',
        title: 'item_recipe',
        isArray: true,
        requiresMod: true,
        // customPopups: ['example-popup'],
      },
      {
        id: 'recipe_groups',
        schema: RecipeGroupSchema,
        file: 'recipe_groups',
        title: 'recipe_group',
        isArray: true,
        requiresMod: true,
      },
      /*
      {
        id: 'generics',
        schema: GenericSchema,
      },
      */
    ],
  },
  {
    id: 'pools',
    subtabs: [
      {
        id: 'pool_definitions',
        schema: PoolDefinitionSchema,
        file: 'pool_definitions',
        title: 'pool_definition',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'pool_entries',
        schema: PoolEntrySchema,
        file: 'pool_entries',
        title: 'pool_entry',
        isArray: true,
        requiresMod: true,
      },
    ],
  },
  {
    id: 'accolades',
    subtabs: [
      {
        id: 'accolades',
        schema: AccoladeSchema,
        file: 'accolades',
        title: 'accolade',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'accolade_tiers',
        schema: AccoladeTierSchema,
        file: 'accolade_tiers',
        title: 'accolade_tier',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'accolade_groups',
        schema: AccoladeGroupSchema,
        file: 'accolade_groups',
        title: 'accolade_group',
        isArray: true,
        requiresMod: true,
      },
    ],
  },
  {
    id: 'narrative',
    subtabs: [
      {
        id: 'records',
        schema: RecordSchema,
        file: 'records',
        title: 'record',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'encyclopedia_trees',
        schema: EncyclopediaTreeSchema,
        file: 'encyclopedia_trees',
        title: 'encyclopedia_tree',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'narrative_tags',
        schema: NarrativeTagSchema,
        file: 'narrative_tags',
        title: 'narrative_tag',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'narrative_slots',
        schema: NarrativeSlotSchema,
        file: 'narrative_slots',
        title: 'narrative_slot',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'narrative_states',
        schema: NarrativeStateSchema,
        file: 'narrative_states',
        title: 'narrative_state',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'narrative_segments',
        schema: NarrativeSegmentSchema,
        file: 'narrative_segments',
        title: 'narrative_segment',
        isArray: true,
        requiresMod: true,
      },
    ],
  },
  {
    id: 'dev',
    subtabs: [
      {
        id: 'dev_settings',
        schema: DevSettingsSchema,
        file: 'dev/dev_settings',
        title: 'dev_settings',
        isArray: false,
        requiresMod: true,
      },
      {
        id: 'plugins',
        schema: PluginSchema,
        // file: 'dev/plugins',
        title: 'plugin',
        isArray: true,
        requiresMod: true,
        isPlugins: true,
      },
      {
        id: 'encounters_default',
        schema: DevEncountersDefaultSchema,
        file: 'dev/encounters_default',
        title: 'encounter_default',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'filter_presets',
        schema: DevFilterPresetSchema,
        file: FILTER_PRESETS_FILE,
        title: 'filter_preset',
        isArray: true,
        requiresMod: true,
      },
      {
        id: 'editor_layouts',
        schema: DevEditorLayoutSchema,
        file: EDITOR_LAYOUTS_FILE,
        title: 'editor_layout',
        isArray: true,
        requiresMod: true,
      },
    ],
  },
]

/**
 * Register all custom popup components
 * This function should be called after the Editor instance is created
 */
export function registerEditorCustomComponents(editor: Editor) {
  // Register example custom popup component
  editor.registerCustomComponent({
    id: 'example-popup',
    name: 'Example',
    component: ExamplePopup
  });

  // Register skill tree visual editor popup
  editor.registerCustomComponent({
    id: 'skill-tree-editor',
    name: 'Visual Editor',
    component: SkillTreeEditorPopup
  });

  // Register face picker popup for character templates
  editor.registerCustomComponent({
    id: 'face-picker',
    name: 'Art Manager',
    component: FacePickerPopup
  });

  // Register item slot picker popup for character templates
  editor.registerCustomComponent({
    id: 'item-slot-picker',
    name: 'Item Slots',
    component: ItemSlotPickerPopup
  });

  // Register character scene slot popup for visual editing
  editor.registerCustomComponent({
    id: 'character-scene-slot-editor',
    name: 'Visual Editor',
    component: CharacterSceneSlotPopup
  });

  // Register asset popup for visual editing
  editor.registerCustomComponent({
    id: 'asset-editor',
    name: 'Visual Editor',
    component: AssetPopup
  });

  // Register mask editor popup for skin layer mask bounds
  editor.registerCustomComponent({
    id: 'mask-editor',
    name: 'Mask Editor',
    component: MaskEditorPopup
  });
  editor.registerCustomComponent({
    id: 'scene-point-editor',
    name: 'Visual Editor',
    component: ScenePointEditorPopup
  });

  // Register visual dungeon content editor (the view of Dungeons → Content)
  editor.registerCustomComponent({
    id: 'dungeon-content-editor',
    name: 'Content Editor',
    component: DungeonContentEditor
  });

  // Register stats popup: editable stat grid + effective totals for every BaseStatusSchema holder
  editor.registerCustomComponent({
    id: 'stats-panel',
    name: 'Stats',
    component: StatsPopup
  });

  // Register the ability template editor: sentence rows, live card, modifier tools
  editor.registerCustomComponent({
    id: 'ability-editor',
    name: 'Ability Editor',
    component: AbilityEditorPopup
  });

  // Register the ability balance sheet: every ability of the tab as an editable table
  editor.registerCustomComponent({
    id: 'ability-balance-sheet',
    name: 'Balance Sheet',
    component: BalanceSheetPopup
  });

  // Register the item template editor: category, traits, trade, equip, consume, scripts, live card
  editor.registerCustomComponent({
    id: 'item-editor',
    name: 'Item Editor',
    component: ItemEditorPopup
  });

  // Register the inventory template editor: item pool with the item filter form, contents, capacity
  editor.registerCustomComponent({
    id: 'inventory-editor',
    name: 'Inventory Editor',
    component: InventoryEditorPopup
  });

  // Register ability picker popup for abilities/ability_modifiers chooseMany fields
  editor.registerCustomComponent({
    id: 'ability-picker',
    name: 'Abilities',
    component: AbilityPickerPopup
  });
}