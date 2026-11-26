# Travel Dungeons

A travel dungeon is a place of separate rooms reached from one map picture: a school, a town, a ship. The player picks a spot on the map and is in that room. Each room has its own picture, and nothing connects the rooms but the map.

Use it for a hub the player walks around freely. For a place walked room by room through doors, use a Map, Screen or Text dungeon.

To start from a working one, create a game from the **Travel map** template on the editor's Start page: a map of two rooms with their own pictures, a character standing in one of them to talk to, and a spot that plays a short scene.

## Setting one up

1. In **Dungeons → Config** set the type to **travel** and pick the **image**. In a travel dungeon this is the map of the whole place.
2. Open **Rooms**. The map is drawn under the rooms. Pick the **Add** tool and click the map: a popup asks for the room's ID, its **Name** (what the player reads), its **Picture** and what it **Leads to**.
3. Drag a room to move its spot. The **Edit** tool opens the same popup for a room that exists.
4. Open **Encounters** to place things on a room's picture, one room at a time.
5. Give each room a description in the content document, as in any dungeon.

## What a spot does

Every room is a spot on the map. What happens when the player picks it depends on the room's **Leads to** list:

| Leads to | Picking the spot |
|----------|------------------|
| nothing | enters that room |
| one room | goes straight to the room it names |
| several rooms | zooms the map in on the spot and lists those rooms as small pictures to pick from |

A room that leads somewhere is an **empty room**. The player is never in it, so it needs no picture and no description, only a name and a place on the map. Use one for a building with several rooms (`dormitory` leads to `common_room`, `bedroom` and `baths`) and for a road into another dungeon (`road` leads to `town.square`).

A room that a spot leads to has no spot of its own: it is found under that spot.

An entry of the list is a room ID of this dungeon, or `dungeon_id.room_id` for a room of another dungeon. In the Rooms tab's form, **travel_to** holds the same list, one row per room: pick the dungeon and the room, or leave the dungeon empty for a room of this dungeon.

## Shutting and hiding rooms

A room's own line in the content document takes the same two conditions a choice does:

```text
^library{active: "library_card = 1", active_hint: "The library is for card holders."}

^cellar{if: "cellar_found = 1"}
```

- `if` – while it fails the room is not on the map at all, and cannot be entered.
- `active` – while it fails the room is shown locked. Picking it shows `active_hint` as a notice.

Both are read live from the game's state, so a room opens the moment its condition holds. Nothing is stored. They work on an empty room too: shut the building and all its rooms are out of reach.

A scene that moves the player with `{enter: "…"}` passes these conditions, as it passes a key lock.

## The room bar

While no scene is running, the text box of a travel dungeon holds the room's description and a bar under it:

- **Map** opens the travel map.
- The other rooms listed under the same spot (the rest of the building) are one click away, with the room the player is in lit.
- A second row appears when a game registers components to the `room-bar-end` slot (a "rest here" button, say).

## From scripts

```text
The carriage rolls away, and the town is yours to explore.{travel_map: true}
```

`{travel_map: true}` ends the running scene and opens the map. `{travel_map: "town"}` opens another travel dungeon's map, `{travel_map: false}` closes it.

```js
game.openTravelMap();              // the current dungeon's map
game.openTravelMap("town", "inn"); // another dungeon's, zoomed on one spot
game.travel("town.market");        // as if the player picked it: lock, travel_before, then the move

// refuse travel while something is going on
game.on("travel_before", (room) => {
  if (game.getFlag("curfew")) {
    game.showNotification("The doors are barred for the night.");
    return false;
  }
});

// every room of a dungeon, with its name, picture and lock
for (const room of game.getRooms("town")) {
  console.log(room.name, room.open ? "open" : room.hint);
}
```

`game.enter()` returns `false` when a move was refused. Asked to enter an empty room, it goes where the room leads.

Two slots let a game draw on the map: `travel-map-spot` on every spot and room picture (a quest pin, a shop sign) and `travel-map-top` in the map's header. See ->builtins.component_slots.

## Marks

A travel map shows marks beside a spot's name and on the faces of the people there, and a building carries the marks of its rooms. A road into another dungeon carries everything marked there. The room bar shows them too. The map's header lists the kinds present with a count; picking one steps back every place without it.

Quest marks come by themselves; your own kinds go on room events, talk events and choices with `mark`. See ->dungeons.marks.

```js
game.getRoomMarks("school.library");  // [{ id: "star", dim: false }]
game.getCharacterMarks("mira");
```

## Who is where

A character with a location shows as a face on the spot of the room they are in, on the room's picture in a zoomed building, and on the room bar. A spot that leads into another dungeon shows everyone who is there. See ->characters.people_in_rooms.
