# Dungeons API Reference

API reference for working with dungeons in code.

---

## Game Methods

### enter(val)

Enter a dungeon room or dungeon.

```js
game.enter('tavern'); // Enter room in current dungeon
game.enter('forest.entrance'); // Enter specific dungeon and room
```

### playScene(sceneId, dungeonId?)

Play a specific scene in a dungeon. Accepts shorthand scene IDs that are resolved internally.

```js
// Shorthand formats (resolved to full ID internally)
game.playScene('room1.greetings'); // Becomes #room1.greetings.1.1.1
game.playScene('greetings'); // Uses current room, becomes #currentRoom.greetings.1.1.1

// Full scene ID format: #room.scene.row.block.paragraph
game.playScene('#room1.greetings.1.1.1');

// With specific dungeon
game.playScene('room1.intro', 'forest_dungeon');

// Using anchors
game.playScene('&my_anchor'); // Jump to anchor in current dungeon

// End the current event
game.playScene(null);
```

### resolveSceneId(value)

Resolve a shorthand scene reference to a full scene ID and dungeon ID. Useful when you need to resolve the scene before calling `playScene`, e.g., to validate or use with other methods.

```js
// Resolve dungeon.room.scene format
const { sceneId, dungeonId } = game.resolveSceneId('factions.goblins.scouts');
// sceneId: '#goblins.scouts.1.1.1', dungeonId: 'factions'
game.playScene(sceneId, dungeonId);

// Resolve room.scene format (uses current dungeon)
const resolved = game.resolveSceneId('tavern.greeting');
// sceneId: '#tavern.greeting.1.1.1', dungeonId: null

// Resolve anchor format
const anchor = game.resolveSceneId('&my_anchor');
// Returns the scene ID where the anchor is defined
```

### nextScene()

Proceed to the next scene in the current dialogue.

```js
game.nextScene();
```

### exitEvent(skipEvents?)

End the current event: the whole flow in the dialogue box, not just the paragraph on screen.

```js
game.exitEvent(); // the room's events may play afterwards
game.exitEvent(true); // the room's events don't play afterwards
```

### getDungeonId(dungeonId?)

Get the current dungeon ID.

```js
const id = game.getDungeonId(); // Get current dungeon ID
```

### getLineByDungeonId(lineId, dungeonId?)

Get a dungeon line by its exact ID. Unlike `playScene`, this does not resolve shorthand - you must provide the full line ID as stored in the dungeon.

```js
// Scene lines (full format: #room.scene.row.block.paragraph)
const scene = game.getLineByDungeonId('#room1.greetings.1.1.1');
console.log(scene.val); // The scene text content

// Choice lines
const choice = game.getLineByDungeonId('~room1.greetings.2.1');

// Encounter descriptions
const encounter = game.getLineByDungeonId('@room1.description');

// Templates
const template = game.getLineByDungeonId('$button');

// Special lines
const name = game.getLineByDungeonId('$dungeon_name');
console.log(name.val); // The dungeon's display name
```

### getDungeonDataById(id)

Get dungeon runtime data by ID. Returns a DungeonData object containing visited rooms, flags, and other state.

```js
const data = game.getDungeonDataById('forest');
console.log(data.visitedRooms); // Set of visited room IDs
console.log(data.getFlag('boss_defeated')); // Get flag value
```

### getDungeonType()

Get the current dungeon type.

```js
const type = game.getDungeonType(); // 'map', 'screen', or 'text'
```

### getDungeonName(dungeonId)

Get the display name of a dungeon.

```js
const name = game.getDungeonName('forest'); // "Dark Forest"
```

### getFlag(id)

Get a dungeon flag value. Supports scoped flags with `dungeonId.flagName` format.

```js
const flag = game.getFlag('explored'); // Current dungeon flag
const otherFlag = game.getFlag('forest.explored'); // Specific dungeon flag
```

---

## Asset Methods

### addAssets(data)

Add assets to the current scene.

```js
// By ID
game.addAssets('background_forest');
game.addAssets('tree1, tree2, rock');
game.addAssets(['npc_merchant', 'stall']);

// With asset properties
game.addAssets({ id: 'hero', x: 50, y: 30, animation: 'idle' });
game.addAssets({ id: 'spine_char', skins: ['default', 'armor'], animation: 'walk' });
```

### removeAssets(data)

Remove assets from the current scene.

```js
game.removeAssets('background_forest');
game.removeAssets(['tree1', 'tree2']);
```

### addFlash(flash)

Add a flash text effect to the current scene.

```js
game.addFlash('Critical Hit!');
```

### setMapZoomFactor(factor)

Set the map zoom factor for the dungeon map view.

```js
game.setMapZoomFactor(1.5); // Zoom in
game.setMapZoomFactor(0.5); // Zoom out
```

---

## DungeonLine Interface

A single line/scene entry in a dungeon. Line IDs use prefixes to indicate their type:

- `#` - Scene lines (e.g., `#room1.greetings.1.1.1`)
- `~` - Choice lines (e.g., `~room1.greetings.2.1`)
- `@` - Encounter descriptions (e.g., `@room1.description`)
- `!` - Encounter choices (e.g., `!room1.description.survey`)
- `$` - Templates (e.g., `$button`, `$dungeon_name`)

| Property | Type | Description |
|----------|------|-------------|
| `id` | `string` | Line identifier with type prefix |
| `val` | `string` | The content/text of the line |
| `params` | `Record<string, any>?` | Optional parameters (conditions, actions, etc.) |
| `anchor` | `string?` | Optional anchor for jumping with `&anchor_name` |

---

## DungeonData Interface

Runtime data for a dungeon instance. Tracks visited rooms, events, flags, and other state.

| Property | Type | Description |
|----------|------|-------------|
| `visitedRooms` | `Set<string>` | Set of visited room IDs |
| `visibleRooms` | `Set<string>` | Set of visible room IDs |
| `visitedEvents` | `Set<string>` | Set of visited event IDs |
| `viewEvents` | `Set<string>` | Set of viewed event IDs |
| `visitedInventories` | `Set<string>` | Set of visited inventory IDs |
| `visitedChoices` | `Set<string>` | Set of visited choice IDs |
| `flags` | `Map<string, number>` | Map of flag names to values |

### DungeonData Methods

```js
const data = game.getDungeonDataById('forest');

// Flag management
data.setFlag('boss_defeated', 1);
data.addFlag('treasure_found', 1);
const value = data.getFlag('boss_defeated'); // Returns 0 if not set
data.removeFlag('temporary_flag');

// Room checks
if (data.isRoomVisited('tavern')) {
  console.log('Player has visited the tavern');
}

if (data.isRoomVisible('secret_room')) {
  console.log('Secret room is visible on map');
}

// Event checks
if (data.isEventVisited('intro_event')) {
  console.log('Player has seen the intro');
}
```

## Shadow dungeons

`game.addShadowDungeon(id, { config?, content?, rooms?, encounters? })` defines a **runtime-constructed
dungeon** the whole engine treats like an authored one — enterable, scene-playable, cross-referenceable
from content. The id must start with `_` (authored ids never do). `content` is a raw DryadScript
document (parsed with the real content parser) or a pre-parsed line array; `config` becomes the
`_config_` (dungeon_type defaults to `text`); `rooms`/`encounters` take the same objects the JSON files
hold.

Definitions **persist in saves** and are re-materialized on load, so saving inside a shadow dungeon is
safe. Re-defining an id replaces its content but keeps its dungeon data (flags, visited rooms) — use a
fresh id for a fresh state. `game.removeShadowDungeon(id)` cleans up (refused while the player is
inside). Shadow content can only reference **pre-registered** assets, battles, and items.

```js
game.addShadowDungeon('_dream', {
  rooms: [{ id: 'mist', uid: 'mist', x: 500, y: 500, doors: [] }],
  content: `^mist

@description
A place that exists only tonight.

#voice
1
%
Something speaks out of the mist.
{flag: "dream_heard = 1"}`,
});
game.playScene('_dream.mist.voice');
```

The engine itself uses one: viewed paintings accumulate as one-line scenes in the `_paintings` shadow
dungeon.
