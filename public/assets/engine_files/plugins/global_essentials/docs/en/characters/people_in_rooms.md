# People in Rooms

A character can be somewhere. Give a character a **location** and they stand in that room whenever the player is there and no scene is running. Click them and their conversation starts.

## Putting a character in a room

Set the character's **location** trait to `dungeon_id.room_id`:

```text
school.great_hall
school.study@pos7
```

The part after `@` is the actor slot they stand on. Without it they take the next free slot of the dungeon's **resident slots** (Dungeons → Config). A character with no slot left is in the room but not on stage.

In the editor the location is picked as a dungeon and a room. To add a slot, press the pencil button beside them and type the whole location.

Party members are never staged this way.

## The player's own character

To have the player's character stand in the rooms too, set the dungeon's **player slot** (Dungeons → Config). The first party member then stands on that slot in every room of the dungeon while no scene runs, and stays there when a scene starts. A scene can move or hide them; they are back on the slot when it ends. They are not clickable.

## Moving them

The location is an ordinary trait, so a scene moves a character with the trait action:

```text
She gathers her books and heads for the library.{trait: "mira.location = school.library"}
```

and a script with `setTrait`:

```js
game.getCharacter("mira").setTrait("location", "school.library");
game.getCharacter("mira").setTrait("location", ""); // nowhere
```

They leave or arrive at once when no scene is running. During a scene the stage belongs to the scene; they are put where they belong when it ends.

## Talking

Clicking a character who stands in the room plays the scene named in their **dialogue** trait, written `dungeon_id.room_id.scene` and picked in the editor as a dungeon, a room and a scene. The scene is ordinary content. A talk menu is a line and a list of choices that leads back to itself:

```text
#talk_mira
1
%
mira: Oh, it's you. Sit down.

&mira_menu
She closes her book on one finger.
2
~"What are you reading?"
mira: Something I should not be.{choices: "&mira_menu"}

~Leave{exit: true}
```

While the scene runs she is an actor like any other: the scene can move her, change her look, or send her off. When it ends she is back on her own slot.

The clickable part of a body is its **hit area**: open the character's **Art Manager → Hit Area** and drag the box over the body. Each view can have its own; without one, the middle of the body at full height is used.

## Talk events

A conversation that should happen once, before the usual one, is a scene with `talk` on its header:

```text
#mira_found_it{talk: "mira", if: "key_found = 1", mark: "star"}
1
%
mira: Wait. Is that the cellar key?
```

On a click the engine goes through the character's talk events in the order they are written and plays the first whose `if` holds and that has not played yet. With none waiting, the `dialogue` scene plays. Add `repeat: true` for one that can play again.

A talk event can live in any dungeon, under any room. It never plays by itself on entering its room. With `mark` it shows on the character's face while it waits.

To do something else on a click, listen for it:

```js
game.on("actor_click", (character) => {
  if (character.id === "guard" && game.getFlag("wanted")) {
    game.playScene("town.gate.arrest");
    return false; // her dialogue does not play
  }
});
```

To stop clicks altogether for a while (a book is open, a minigame is running), turn the `actors_clickable` state off: `game.setState("actors_clickable", false)`. The bodies stop glowing and take no clicks until it is back on.

## Asking the player to pick someone

When a script needs the player to choose a character (the target of a spell, somebody to hand a letter to), it asks for a click:

```js
const ids = game.getActors().map((actor) => actor.id);
const target = await game.pickActor(ids, "spell");
if (target) game.showNotification("You picked " + target.getName() + ".");
```

A candidate glows while the pointer is over her: her body on stage, or her face in the portrait rail for anybody listed there with no body. A folded rail opens for the pick. The click starts no talk and opens no character sheet, and it works while `actors_clickable` is off. The promise gives the character, or `null` when the pick was cancelled.

Escape cancels a pick. Nothing else does, so call `game.cancelActorPick()` when its moment has passed (the story moved on, another screen opened). `game.isPickingActor()` tells whether one is waiting.

The second argument is a tone: every candidate gets the class `actor-pick-<tone>`, and the glow takes its color from `--actor-pick-color`.

```css
.actor-pick-spell { --actor-pick-color: rgba(190, 120, 240, 0.95); }
```

## Asking who is where

```js
game.getCharactersAt("school.great_hall"); // the characters located there
game.getCharacterLocation("mira");         // { dungeonId, roomId, key, slot } or null
```

Both work for any room of any dungeon. A travel map and its room bar use them to show faces: see ->dungeons.travel_dungeons.
