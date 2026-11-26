import { Schema, SchemaToType } from '../utility/schema';

export const DungeonRoomSchema = {
  uid: { type: 'uid', required: true, tooltip: 'Unique identifier for the dungeon room.' },
  id: { type: 'string', required: true, tooltip: 'Room ID used to reference this room in code.' },
  name: { type: 'string', dungeonTypes: ['travel'], tooltip: 'The room\'s name as the player reads it ("Great hall"). Shown on the travel map and the room bar. Empty = the room ID. A room that only leads to others (travel_to) needs nothing but a name and a spot.' },
  x: { type: 'number', tooltip: 'X coordinate of the room on the dungeon map. Travel dungeons: the room\'s spot on the map picture, in its pixels.' },
  y: { type: 'number', tooltip: 'Y coordinate of the room on the dungeon map. Travel dungeons: the room\'s spot on the map picture, in its pixels.' },
  doors: { type: 'string[]', dungeonTypes: ['map', 'screen', 'text'], tooltip: 'List of door IDs connecting this room to other rooms.' },
  travel_to: { type: 'dungeonRoom[]', dungeonTypes: ['travel'], tooltip: 'Where this room\'s spot on the travel map leads. Each entry is a room: leave its dungeon empty for a room of this dungeon (stored as room_id), or pick another dungeon (dungeon_id.room_id). Empty = the spot is this room itself. One entry = picking the spot goes straight there. Several = the map zooms in on the spot and lists them. A room listed by a spot has no spot of its own.' },
  image: { type: 'file', fileType: 'image', dungeonTypes: ['screen', 'travel'], tooltip: 'Screen and travel dungeons: the picture shown while the player is in this room. Its encounters are placed on it. Screen dungeons: empty = the dungeon\'s image.' },
  key: { type: 'chooseOne', fromFile: 'item_templates', tooltip: 'Lock: entering this room needs this item in the party bag. The key is auto-used with a notification; without it entry is refused with a locked message. Stays unlocked for the rest of the save.' },
  key_consume: { type: 'boolean', tooltip: 'The key is spent by the unlock (single-use keys). Off = the key stays in the bag.' },
  default_assets: { type: 'chooseMany', fromFile: 'assets', tooltip: 'Assets (images/decorations) displayed by default when entering this room.' },
  default_sounds: { type: 'chooseMany', fromFile: 'sounds', tooltip: 'Ambience that plays while the player is in this room (a river, a forge), on top of the dungeon\'s default sounds. Pick looping sounds: they keep playing through scenes and stop when the player walks out.' },
  fog: {
    type: 'schema', tooltip: 'Fog of war configuration for this room.', objects: {
      shape: { type: 'chooseOne', options: ['polygon', 'circle'], tooltip: 'Shape of the fog visibility area.' }, //, 'sector'

      // polygon
      points: {
        type: 'string', show: {
          shape: ['polygon']
        }, tooltip: 'Polygon points, separated by commas.'
      },

      // circle
      radius: {
        type: 'number', show: {
          shape: ['circle']
        }, tooltip: 'Circle radius for the fog visibility area.'
      },
      center_x: {
        type: 'number', show: {
          shape: ['circle']
        }, tooltip: 'Circle center X coordinate. If not set, the room center will be used.'
      },
      center_y: {
        type: 'number', show: {
          shape: ['circle']
        }, tooltip: 'Circle center Y coordinate. If not set, the room center will be used.'
      },
      shadow_coef: {
        type: 'number', show: {
          shape: ['circle']
        }, tooltip: 'Shadow gradient multiplier for the fog edge. Higher values create softer transitions.'
      },
      neighbor_shadow: {
        type: 'boolean', show: {
          shape: ['circle']
        }, tooltip: 'If true, the fog shadow will extend into neighboring rooms.'
      },

      // sector
      // start_angle: {type: 'number', tooltip: 'Sector start angle'},
      // end_angle: {type: 'number', tooltip: 'Sector end angle'},
    }
  },
  actions: {
    type: 'schema', tooltip: 'Action scripts triggered by room events.', objects: {
      room_enter_before: { type: 'textarea', tooltip: 'Script executed before the room is entered.' },
      room_enter_after: { type: 'textarea', tooltip: 'Script executed after the room is entered.' },
    }
  },
} satisfies Schema;

export type DungeonRoomObject = SchemaToType<typeof DungeonRoomSchema>;