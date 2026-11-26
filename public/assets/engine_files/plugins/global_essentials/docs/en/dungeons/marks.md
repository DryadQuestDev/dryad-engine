# Marks

A mark is a small sign that something is waiting: a quest to pick up, the next step of one, a hint, a story beat, time with someone. The engine draws marks on the map, beside characters and in front of choices.

Some marks come by themselves: the Essentials plugin adds quest marks, and the engine puts them wherever your content leads to a quest log the player does not have yet. You add the others with `mark`.

## Where marks show

| Where | What carries a mark |
|-------|---------------------|
| **Map** dungeon | Every encounter. An icon has it on its top-left corner, or where your CSS places it (below). A polygon has it on the corner of its outline nearest the top-left, also in rooms where the outline itself is hidden. A spot has it beside its ring. A neighboring room's circle shows the room's own marks (its waiting events, its description's choices). In the room the player stands in, they show on the choices of the menu. |
| **Screen** dungeon | Every encounter, as on a map. |
| **Travel** dungeon | The spot's name, a building, the room bar and the faces of people. See ->dungeons.travel_dungeons. |
| **Text** dungeon | The choices of the room's list. |
| Any menu | The choice itself, in front of its label. |
| A character | Their face in the actor list and on a travel map. |

A mark is dimmed when what carries it is in sight but locked: a choice whose `active` fails, or a room that is shut. Room circles and marks follow the map's circles toggle, and a room still out of sight shows nothing.

### Placing marks on an image

An icon's marks sit on its top-left corner unless your CSS moves them. Give the encounter a **CSS Class** in its editor form, then place `.encounter-marks` inside that class from one of your game's stylesheets. `left` and `top` set where the marks' center goes, in the image's own pixels or percent:

```css
/* centered, 40 image pixels up from the image's bottom edge */
.char-token .encounter-marks {
  left: 50%;
  top: calc(100% - 40px);
}
```

The position scales with the encounter, so it stays on the same spot of the picture; the marks themselves keep their size whatever the encounter's scale. Encounters whose images share a shape (every character token drawn in the same frame) can share one class.

## Quest marks

The Essentials plugin adds two kinds: **New quest** (`quest_new`) and **Quest** (`quest`). You write nothing for them. Wherever an encounter, a room event, a talk event or a character's conversation leads to a `{quest: "…"}` log, the engine marks it:

- **New quest** while the log's quest is not in the journal yet;
- **Quest** while the quest is open and lacks that log.

In a menu, a mark goes on the choice that makes the difference. Where two or more choices are on offer and every one of them leads to the same mark (answers that all go on to the same step), none of them carries it; the encounter, room or character still does. A menu of one keeps its mark.

```text
@old_well
!look<Look inside>
A well, half buried in ivy.

#old_well~look
1
%
Something glints at the bottom: a ring, caught in the stones.{quest: "lost_ring.main.found"}
```

While the player has *Lost Ring* without the `found` log, the well carries a Quest mark and so does **Look inside**. The mark goes away the moment the log is added. It never shows for a log the player has, for a quest already completed, or while an inline `if{…}` around the action fails.

The engine follows the content the way a player could: through every choice that is on offer now, across `{scene}` jumps and `{choices}` menus, as deep as the conversation goes. So an NPC is marked even when the log sits three questions down. In the menu, the mark sits on the choice that moves the quest on: in a list of questions that all come back to the list, only the question that opens the next step is marked, and the mark moves to the next one once it is asked. Nothing is stored.

- **What the conversation opens by itself counts.** A question that only appears once another was asked (`if: "asked_name = 1"`, where asking her name sets that flag) is followed, since the player can get there by talking. A choice hidden once it is done (`if: "asked_name = 0"`) stays hidden.
- **Behind a locked choice, marks show dimmed:** the player sees the way on, and that it is not open yet.

## Your own marks

Define the kinds in **General → Marks** (a name, an image, a color), then write `mark` where the thing is:

```text
#rose_tea{if: "rose_met = 0", mark: "heart"}

~"Walk with her by the lake"{mark: "heart", if: "lake_walk = 0"}

!notice_board<Read the notice board>{mark: "star", if: "notice_read = 0"}
```

| Where `mark` is written | Shows while | Shows on |
|-------------------------|-------------|----------|
| a room event (a scene with `if`) | the event is waiting to play | the room |
| a talk event | it is waiting for a click on its character | the character's face |
| a choice in a character's conversation | the choice can be reached and is on offer | the choice and the character's face |
| an encounter's choice, or a choice its scene leads to | the choice can be reached and is on offer | the choice, the encounter and the room |

A mark is there while its choice is, so hide the choice with `if` when it is done, or use a kind that goes when taken (Clue below).

## Your mark wins

A `mark` on a choice or a scene header is your word for it. It is what that choice or event shows, and the engine adds no quest mark from it or from anything behind it. Marks you placed further in still count.

| On the choice | Shows |
|---------------|-------|
| nothing | the quest mark, where it leads to a quest log |
| `{mark: "clue"}` | Clue only: a hint that does not tell the player a quest is behind it |
| `{mark: false}` | nothing |

```text
~"Join the smugglers"{mark: false, scene: "betrayal"}
```

To keep one log from ever lighting a quest mark, write `mark: false` on its quest line:

```text
$rescue.main.secret_ending{mark: false}
The elder never learned who opened the gate.
```

## Clue

The Essentials plugin also adds **Clue** (`clue`), a hint to try something:

```text
@chest
!force<Force it open>{mark: "clue", loot: "chest1"}
!leave<Leave it be>
A heavy chest, its lock crusted shut.
```

- It goes once the player has picked the choice, even when the choice stays in the menu.
- Where it meets another mark in one badge (an encounter with a Clue choice and a quest choice), it steps aside for the other. A lit Clue next to a dimmed mark stays, since there is still something the player can do.

For a collectable, write its Collect choice yourself to give it a mark: `!collect<Collect>{collect: "herbs#2", mark: "clue"}`.

## Changing the kinds

Every kind, your own and the Essentials ones, can be set to go when its choice is taken, to step aside for other marks, to stay off choices, or to be off altogether. To restyle or turn off an Essentials kind for your game, add a kind with the same id (`quest_new`, `quest`, `clue`) in **General → Marks** and set only what changes: an image, a color, or **off**.

To switch the quest marks off during play, set the `disable_quest_marks` state. Use it for a quest hints option in your settings, or for a stretch that should play blind. Your own marks, Clue included, stay. The state is saved with the game.

```text
#the_maze{if: true}
1
%
The hedges close behind you.{state: "disable_quest_marks=true"}
```

## Marks from an action

A kind can light by itself, the way quest marks do: give it an **Action** in **General → Marks**. Wherever your content leads to a scene the player has not played yet that runs that action, the choices, encounters, rooms and characters on the way carry the mark. Once the scene has played, it goes.

| Action | Marks the way to |
|--------|------------------|
| `add_item` | every unseen scene that hands the player something |
| an action your game's script adds | every unseen scene that runs it, such as the scenes a sex or romance action belongs to |

The action is matched by name only; the engine never runs it to check. In a menu it follows the same rule as quest marks: the option that leads to the scene carries it, the fight or the farewell beside it does not, and where two or more choices all lead there, none of them does. The encounter, room or character still shows it.

Tick **Shallow** on the kind to keep it on the last choice that decides it. A choice whose way there passes a later menu that decides it (some answers there lead to the scene, some do not) leaves the mark to that menu, so a "Talk" that opens a conversation ending in a choice between a seduction and a fight carries nothing, and the seduction does. A menu whose every answer leads on (a "tease her first?" inside the scene) is passed through. Your own `mark` on a choice wins over it, as it does over quest marks, and `disable_quest_marks` leaves it alone.

## Why is this marked?

In a dev playtest, the Debug panel's **Scene** tab says why. On the map it lists every mark in the dungeon: the quest log behind it, the line that adds it, and the choice the way starts with. In a menu, each choice says why it carries its mark. See ->advanced.debugging.

## Script API

```js
game.getRoomMarks("town.library");        // [{ id: "quest", dim: false }]
game.getEncounterMarks("3.old_well");     // an encounter of the current dungeon
game.getCharacterMarks("mira");
game.getChoiceMarks(choice);              // what a choice shows in front of it
```
