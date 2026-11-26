import { Schema, SchemaToType } from '../utility/schema';

/**
 * How a dungeon is presented. map: one picture the party walks across. screen: a picture with clickable
 * areas, one per room. text: rooms as text. travel: a place of separate rooms, each with its own picture,
 * reached from one map picture of the whole place.
 */
export const DUNGEON_TYPES = ['map', 'screen', 'text', 'travel'] as const;
export type DungeonType = typeof DUNGEON_TYPES[number];

export const DungeonConfigSchema = {
  uid: { type: 'uid', required: true },
  id: { type: 'string', required: true, tooltip: 'Dungeon ID used to reference this dungeon in the game.' },
  order: { type: 'number', tooltip: 'Order of the dungeon in the list. Lower numbers appear first.' },
  //obj:{type:"schema", objects:{test:{type:"string"}}},
  dungeon_type: { type: 'chooseOne', options: [...DUNGEON_TYPES], tooltip: 'Type of dungeon presentation: map for explorable 2D map, screen for static image with clickable areas, text for text-based exploration, travel for a place of separate rooms reached from one map picture.' },
  image: { type: 'file', fileType: 'image', show: { dungeon_type: ['map', 'screen', 'travel'] }, tooltip: 'Background image for the dungeon. Travel dungeons: the travel map, one picture of the whole place. The Rooms tab shows it, and each room\'s position on it is that room\'s spot; a room\'s own picture is set on the room.' },
  image_scaling: { type: 'number', step: 0.1, show: { dungeon_type: ['map', 'screen'] }, tooltip: 'Scale multiplier for the dungeon background image.' },
  padding: { type: 'number', show: { dungeon_type: ['map'] }, tooltip: 'Padding in pixels around the map edges.' },
  indent: { type: 'number', show: { dungeon_type: ['screen'] }, tooltip: 'Indentation offset of the screen content relative to the background image.' },
  map_zoom: { type: 'number', step: 0.1, defaultValue: 2.3, show: { dungeon_type: ['travel'] }, tooltip: 'How far the travel map zooms in on a building (a spot shared by several rooms) when it is picked. Supply the map picture large enough to stay sharp at this zoom.' },
  player_slot: { type: 'chooseOne', fromFile: 'character_slot_templates', show: { dungeon_type: ['travel'] }, tooltip: 'Where the player\'s own character (the first party member) stands in every room while walking around, so the room reads like a scene. A scene can move or hide them; they are back on this slot when it ends. Empty = the player\'s character is not shown.' },
  resident_slots: {
    type: 'schema[]', show: { dungeon_type: ['travel'] }, tooltip: 'Where characters located in a room stand when their location names no slot, in this order: the first character takes the first slot listed, the second the next, and so on. A character with no slot left is in the room but not on stage.', objects: {
      uid: { type: 'uid', required: true },
      slot: { type: 'chooseOne', fromFile: 'character_slot_templates', tooltip: 'The actor slot.' },
    },
  },
  map_width: { type: 'number', show: { dungeon_type: ['text'] }, defaultValue: 1000, tooltip: 'Width of the map in pixels.' },
  map_height: { type: 'number', show: { dungeon_type: ['text'] }, defaultValue: 1000, tooltip: 'Height of the map in pixels.' },
  fog_default: { type: 'number', tooltip: "Default visibility radius for fog of war in pixels. Set to 0 to disable fog.", show: { dungeon_type: ['map'] }, defaultValue: 200 },
  fog_shadow_coef: { type: 'number', step: 0.1, defaultValue: 1.5, tooltip: "Shadow gradient multiplier for fog edges. 1 = no gradient, higher values = softer transitions.", show: { dungeon_type: ['map'] } },
  fog_image: { type: 'file', fileType: 'image', tooltip: 'Custom fog mask image. If not set, the default image will be used.', show: { dungeon_type: ['map'] } },
  default_assets: { type: 'chooseMany', fromFile: 'assets', fromFileTypeAnd: { hide_actors: '$falsy' }, tooltip: 'Assets staged automatically when an event starts. Only assets that do not hide the scene actors are listed.' },
  default_sounds: { type: 'chooseMany', fromFile: 'sounds', tooltip: 'Ambience that plays anywhere in this dungeon, together with the current room\'s own default sounds. Pick looping sounds: they keep playing through scenes and stop when the player leaves the dungeon.' },
  music: { type: 'chooseOne', fromFile: 'music', tooltip: 'Background music to play in this dungeon.' },
  traits: { type: 'schema', fromFile: 'dungeon_traits', fromFileType: 'custom', tooltip: 'Custom dungeon traits defined in the dungeon_traits file (General tab). E.g. level_group to share a dungeon-level snapshot between linked dungeons.' },
  actions: {
    type: 'schema', tooltip: 'Action scripts triggered by dungeon events.', objects: {
      dungeon_create: { type: 'textarea', tooltip: 'Script executed when the dungeon is created, including when loading from a save file (dungeons are not serialized).' },
      dungeon_enter: { type: 'textarea', tooltip: 'Script executed after entering the dungeon.' },
    }
  },
  gdoc_id: { type: 'string', tooltip: 'Google Doc document ID to import content into dungeon_content field. WARNING: Players can access this link - use view-only permissions!' },
  dungeon_content: { type: 'textarea', externalFile: 'content_raw.txt', tooltip: 'Dungeon content markup with special syntax: ^rooms, @encounters, !choices, and #events.' },
} satisfies Schema;

export type DungeonConfigObject = SchemaToType<typeof DungeonConfigSchema>;