# Actions Reference

All built-in actions for scenes and choices.

---

## Core Actions

| Action | Description | Example | Delayed |
|--------|-------------|---------|---------|
| `notification` | Display a notification popup | `"Hello!"` | |
| `flash` | Display a flash message. Accepts a plain string, or `{ text, class }` to wrap the text in a `<span class="…">` | `"Item received!"` or `{ text: "small note", class: "flash-small" }` | |
| `state` | Set game states | `"game_state=battle, disable_ui=true"` | |
| `popup` | Manage the popup stack: `"id"` opens, `"!id"` closes that one, `false` closes all. Comma-separated tokens applied in order; popups stack on top of each other | `"my-popup"`, `"popup1, !popup2"`, or `false` | ✓ |
| `property` | Modify game properties (`=` set, `+=` add, `-=` subtract) | `"gold += 100, score = 0"` | |
| `lore` | Mark one or more lore records as discovered | `"kingdom_of_luminaria"` or `"goblins, orcs, trolls"` | |

### property Examples

```javascript
// String format (= set, += add, -= subtract)
{ property: "gold += 100" }              // add 100 to gold
{ property: "score = 0, lives -= 1" }    // set score to 0, subtract 1 from lives

// Object format (for setting complex values)
{ property: { settings: { volume: 80, theme: "dark" } } }
```

## Dungeon Actions

| Action | Description | Example | Delayed |
|--------|-------------|---------|---------|
| `music` | Play background music. The id takes a `(prop=val)` tail overriding the track's `volume`, `fade_in`, `fade_out` (the outgoing track's) and `shuffle`. `"!"` stops the music; `false` returns to the dungeon's music | `"battle_theme"`, `"battle_theme(fade_in=3, volume=0.6)"`, `"!(fade_out=4)"`, or `false` | |
| `sound` | Play a sound effect. The id takes a `(prop=val)` tail overriding the sound's `volume`, `fade_in`, `fade_out` and `delay`. Sounds flagged `loop` repeat until stopped and resume after loading a save. `!id` stops that sound (looping or not), over its `fade_out` or an inline one; `false` stops all. A loop started in a scene ends with it; one started from a room/dungeon enter action follows the player | `"sword_slash"`, `"rain(volume=0.4, fade_in=2)"`, `"thunder(delay=0.8)"`, `"!rain(fade_out=3)"`, or `false` | |
| `asset` | Add, update, or remove assets(!). `false` = remove all (incl. defaults); `clear` = remove all but backdrop; `reset` = clear all + re-stage defaults. Flag an asset `bg=true` to make it a runtime backdrop: staging one replaces the backdrop already on stage, and `clear`/`solo` keep it. Re-staging a visible asset glides it to the new values — see below | `"false, forest(bg=true), pic1"`, `"!bg1"`, `"clear"`, or `"reset"` | |
| `grade` | Colour-grade the scene, actors and map art. `false` / `none` clears. `#N` sets strength. Presets and fields: ->dungeons.grades | `"night"`, `"night#0.5"`, `false`, or an object | |
| `ambient` | Particles drifting over scene backgrounds: `fireflies`, `motes`, `embers`. `#N` sets density. `false` clears. See ->dungeons.grades | `"fireflies"`, `"embers#1.5"`, `false` | |
| `inspect` | Switch a scene point layout on: choices with `point` draw on the picture at their points. Back on the layout's menu, a zoomed picture zooms out. `false` switches it off. See ->dungeons.scene_points | `"wren_study"`, `false` | |
| `zoom` | Zoom the picture toward a point of the layout in force, or back out | `"desk"`, `false` | |
| `flag` | Set flags (`=` set, `+=` add, `-=` subtract) | `"gold += 10, count = 5"` | |
| `exit` | End the current event | true | ✓ |
| `enter` | Enter a room in a dungeon. Does nothing in a gallery replay | `"room5", "ancient_cave.room10"` | ✓ |
| `travel_map` | Open a travel dungeon's map: `true` for the dungeon the player is in, or a dungeon id. `false` closes it. The running scene ends first. See ->dungeons.travel_dungeons | `true`, `"town"`, `false` | ✓ |
| `reveal_room` | Mark rooms explored without entering them: their fog lifts and their neighbors show. No room events run. `dungeon.room` reaches another dungeon | `"3, 4"`, `"dungeon2.room3"` | |
| `scene` | Play a scene | `"intro_scene"` | ✓ |
| `redirect` | Redirect to a scene | `"&alt_scene"` | |
| `choices` | Load choices from a scene | `"&choice_scene"` | |
| `choices_over` | Load choices (override mode: hide default scene ~choices) | `"&choice_scene"` | |
| `ignore_replay` | Beside `choices` / `choices_over` / `scene`: skip that menu or jump in a gallery replay, so the replay ends with the scene instead of leading back into play (a conversation hub, the story after a sex scene) | `{choices: "&talk_hub", ignore_replay: true}`, `{scene: "&aftermath", ignore_replay: true}` | |
| `actor` | Add, move, or remove actors(!). `false` = remove all actors instantly; `clear` = remove all with exit animations | `"alice->center, bob->left"`, `"!alice"`, or `"false, alice->right"` | |
| `animate` | One-shot actor animation, not saved: `lunge`, `recoil`, `hurt`, `hop`, `shake`, `shiver`, `nod`, `bounce`, `flash`, `tumble`, `flicker`, `stretch`. Same as `anim=` in `actor` props | `"chimera lunge"`, `"chimera lunge, mc recoil(intensity=1.3)"`, `"bram hurt(facing=mc)"` | |
| `screen_shake` | Shake the scene art (background + actors); dialogue stays still. One-shot | `0.5`, `true`, `{intensity: 1, duration: 0.6}` | |
| `screen_flash` | Pulse the scene art to a colour and back to the current grade. `red`, `white` or any grade preset. One-shot | `"red"`, `"white#0.6"`, `{color: "red", duration: 0.8}` | |
| `panel_actor` | List a character in the scene's actor panel without staging art. `!id` removes; `false` clears. Staged actors are listed automatically | `"alice"`, `"alice, bob"`, `"!alice"`, `false` | |
| `quest` | Add quest log entry | `"main_quest.goal1.log1"` | |

### asset property glide

Re-staging an asset that is already on screen glides it to the new values over `tween` seconds
(default 0.5). Position, scale, rotation, opacity and the filters (`blur`, `brightness`, `contrast`,
`saturate`, `sepia`, `hue`) glide; `z` and `fit_mode` snap. Staging an asset for the first time never
glides — its enter transition owns how it appears.

```js
{asset: "bg_mountain(scale = 2)"}              // grows over ~0.5s
{asset: "bg_mountain(scale = 2, tween = 3)"}   // slow approach
{asset: "bg_mountain(scale = 2, tween = 0)"}   // hard cut
{asset: "bg_mountain(x = 20, alpha = 0.4)"}    // drifts and fades together
{asset: "bg_mountain(sepia = 1, saturate = 0.5)"} // washes into a memory
```

Spine assets are positioned by their `viewport` through the Spine renderer rather than by these
props, so they are unaffected.

---

## Scene Params

| Param | Description | Example |
|-------|-------------|---------|
| `intro` | Play block 1 on first visit, block 2 on repeat visits | `{intro: true}` |
| `talk` | Make the scene a talk event of a character: a click on them plays the first waiting one before their usual dialogue. See ->characters.people_in_rooms | `{talk: "mira", if: "key_found = 1"}` |
| `mark` | On a room event or a talk event: show this mark on the room or the character while it waits. See ->dungeons.travel_dungeons | `{if: "rose_met = 0", mark: "heart"}` |

### intro

Add `{intro: true}` to the first paragraph of a scene. On the first visit, column 1 plays normally. On any subsequent visit, the engine skips column 1 and plays column 2 instead.

**Example (DryadScript):**

```
#npc~talk{intro: true}
1
%
The old man looks up from his desk.

old_man: Ah, a visitor. I am Gareth, the keeper of this archive.

old_man: What brings you here?
%
Gareth nods as you approach.

old_man: Back again? What do you need?
```

Column 1 (before `%`) plays on first visit. Column 2 (after `%`) plays on every subsequent visit. Both share the same choices below.

**Note:** Column 2 must exist. If missing, the engine logs an error.

---

## Room Params

Params on a `^` room line. These are not actions — they configure the room itself. See ->dungeons.travel_dungeons.

| Param | Description | Example |
|-------|-------------|---------|
| `if` / `ifOr` | The room exists for the player only while the condition holds: it cannot be entered, and a travel map and room bar leave it out. Re-evaluated live | `{if: "cellar_found = 1"}` |
| `active` / `activeOr` | The room is shut unless the condition holds: it cannot be entered, and a travel map and room bar show it locked | `{active: "library_card = 1"}` |
| `active_hint` | The notice shown when the player tries to enter the room while it is shut | `{active_hint: "The library is for card holders."}` |

```text
^library{active: "library_card = 1", active_hint: "The library is for card holders."}
```

A scene's `{enter: "…"}` passes both conditions.

## Encounter Params

Params on an `@` encounter line. These are not actions — they configure the encounter itself.

| Param | Description | Example |
|-------|-------------|---------|
| `if` / `ifOr` | Show the encounter only while the condition holds. Re-evaluated live | `{if: "_defeated(bats) = false"}` |
| `rooms` | Also place this encounter in other rooms | `{rooms: "3, 4, 6"}` |
| `discover` | Hide the encounter until the party meets a stat threshold. Permanent once met | `{discover: "perception#6"}` |
| `title` | The label a `spot` encounter shows on the map | `{title: "Old well"}` |

### discover

`statId#number` — "this stat, at least this high". Checked against **every party member**, so the sharpest eyes in the group find it. Comma-separate for several stats (`"perception#6, wits#4"`); each has to be met by *someone*.

```
@bats{discover: "perception#6", if: "_defeated(bats) = false"}
!listen
!attack{battle: "bats"}
Something shifts in the dark above you.
```

**Discovery is permanent.** The first time the party clears the threshold the engine writes the encounter into the save. Drop the stat afterwards — swap the gear, bench the character, lose the buff — and it stays found.

**`if` keeps working alongside it.** `discover` decides whether you have *found* the encounter; `if` decides whether it is *there right now*, and it keeps evaluating. Above, the bats are revealed forever once you are perceptive enough, yet still vanish once killed.

Checked on **room entry** and on **scene exit** — the two moments a stat can have changed. A buff gained while standing in a room reveals nothing until you step out and back in. Anything else that moves a stat in place can force a re-check with `game.scanDiscoverableEncounters()` (the turn_system plugin does this whenever the clock advances, so waiting works too).

The engine renders a cue on an encounter found this way (`Perception[6] check success`), and fires the ->builtins.game_emitters `encounter_discovered` emitter.

---

## Choice Params

Params on a choice (`!`, `~` or `>`). These are not actions — they configure the choice itself.

| Param | Description | Example |
|-------|-------------|---------|
| `if` / `ifOr` | Show the choice only while the condition holds | `{if: "has_key = 1"}` |
| `active` / `activeOr` | Show the choice, but grey it out unless the condition holds | `{active: "_item_on(riko, lockpick) = true"}` |
| `active_hint` | The notice shown when the player picks the locked choice. Replaces the reasons its requirements give on their own | `{active: "_item_count(rusty_key) > 0", active_hint: "The door is locked."}` |
| `mark` | Show this mark in front of the choice and on its character, encounter or room while the choice can be reached and is on offer; dimmed while it is locked. Replaces the automatic quest mark; `false` = no mark. See ->dungeons.marks | `{mark: "clue"}`, `{mark: false}` |
| `no_visited` | Never mark the choice visited (it stays undimmed) — for options meant to be picked repeatedly, e.g. a sequence puzzle | `{no_visited: true}` |
| `wip` | Mark a branch as unwritten: locks the choice permanently and prefixes `[wip]` to its label. Picking it says it is coming in a future update | `{wip: true}` |
| `point` | Draw the choice on the picture at a point of the layout `inspect` switched on, instead of in the menu. Picking it zooms the picture toward the point. See ->dungeons.scene_points | `{point: "desk", scene: "&look_desk"}` |

### wip

A marker for a branch that isn't written yet. The choice renders locked (the same `unavailable`
styling as a failed `active` condition) with `[wip]` prefixed to its label, so planned options stay
visible in-game without being reachable. Picking it shows the notice "Coming in a future update.";
an `active_hint` on the choice replaces it (`{wip: true, active_hint: "Coming in version 2."}`).

```
@crossroads
!north<Head north>{scene: "north_road"}
!south<Head south>{wip: true}
Two roads lead away from the crossroads.
```

The player sees `[wip] Head south`, locked.

Unconditional — unlike `active`, there is no condition to satisfy and no way to enable it. It also
takes no action handler, so the choice can never fire. Placeholders in the label still resolve
normally (`|my|`, `if{}` logic, text styles).

**Note:** a row whose choices are *all* `wip` leaves the player with nothing to pick. Keep at least
one live choice, or an `exit`, in every row.

### active_hint

A locked choice stays clickable. Picking it shows a notice with the reason, and nothing else happens.

```
~Open the cellar door{active: "_item_count(rusty_key) > 0", active_hint: "The door is locked. The key must be somewhere upstairs.", scene: "cellar"}
```

- Without `active_hint`, a choice locked only by `active` shows no notice: the engine can't guess why a condition fails.
- Choice actions that lock a choice on their own (`wip`, `enc_sensitive`, or a script's `choice.addRequirement`) bring their own reason. `active_hint` replaces it.
- Placeholders resolve (`|item(rusty_key)|`).
- A gallery replay's lock shows no notice.

### enc_sensitive

Marks a travel/exit choice as encumbrance-sensitive: it locks while the party inventory is over
capacity (too heavy or too many slots), and picking it then shows the over-encumbered notice.
Authored as `!leave{enc_sensitive: true}`.
A proactive affordance only — the engine also blocks *all* free room-to-room movement while
over-capacity (map clicks, pathfinding, and `{enter}` actions when no scene is active), so a choice
without this flag is still stopped, just without the grey-out. No-op unless the game caps the party
inventory's `max_weight` / `max_size`. Drop items (the auto **Drop** item action) to recover.

## Character Actions

| Action | Description | Example | Delayed |
|--------|-------------|---------|---------|
| `party` | Add / remove characters from party. `!` prefix removes | `"alice, bob, !carol"` | |
| `create_character` | Create a new character. Logs an error and skips when the id already exists | `{ id: "npc1", template: "villager" }` | |
| `update_character` | Update character properties | `{ id: "alice", party: true }` | |
| `delete_character` | Delete a character | `{ id: "npc1" }` | |
| `reset_character` | Rebuild a character from its template, same id — creates it if none is live. Keeps party membership | `{ id: "orc" }`, `{ id: "orc", template: "orc_veteran" }` | |

`create_character` and `reset_character` take the same shapes — a string, a comma-separated list of ids, an object, or an array of either. They differ only on an id that is already live: `create_character` logs an error and skips it, `reset_character` rebuilds it.

```js
{ create_character: "villager" }                  // id doubles as the template id
{ reset_character: "orc, goblin" }                // `,` separates ids
{ create_character: [
    { id: "slime_2", template: "slime_small" },
    { id: "slime_3", template: "slime_small" }
]}
{ reset_character: { id: "orc", template: "orc_veteran", party: false } }
```

| Key | Description |
|-----|-------------|
| `id` | Required. The character id |
| `template` | Template to build from. On `reset_character` it overrides the live character's own template |
| `party` | `true` joins the party, `false` leaves it. Omit on `reset_character` to keep the membership it had |

Without a `template`, `reset_character` falls back to the live character's own `templateId`, then to the id — so `{ reset_character: "orc_boss_2" }` rebuilds from `orc` when that is the template it was built from.

`create_character` also accepts the template body inline — any object without a `template` key is used as the template itself:

```js
{ create_character: { id: "custom_npc", traits: { name: "Stranger" }, stats: { health: 20 } } }
```

| Action | Description | Example | Delayed |
|--------|-------------|---------|---------|
| `status` | Apply / remove status effects per target. `&` separates items; `!` prefix removes; `(stacks = N, duration = N)` overrides the template's values for that apply, either key alone. Flash notification only for party members | `"alice->buff1 & buff2, bob->!debuff"`, `"alice->poisoned(duration = 3)"`, `"alice->poisoned(stacks = 2, duration = 3)"` | |
| `char` | Modify character property (`=` set, `+=` add, `-=` subtract) | `"alice.resource.health += 10"` | |
| | Types: `trait`, `attribute`, `stat`, `resource`, `skinStyle` | `"mc.attribute.belly=2"` | |
| | `attribute` fallback: if the key is a skin layer id (not an attribute), `true`/`false` toggles the layer's visibility. Attribute wins on id collision | `"mc.attribute.wings=true"` | |
| `attr` | Shortcut for `char` with `attribute` type (same skin-layer fallback) | `"alice.face = hurt"`, `"alice.cape = true"` | |
| `trait` | Shortcut for `char` with `trait` type | `"alice.name = Alice"` | |
| `stat` | Shortcut for `char` with `stat` type (`=` `+=` `-=`) | `"alice.strength += 5"` | |
| `resource` | Shortcut for `char` with `resource` type (`=` `+=` `-=`) | `"alice.health += 10"` | |
| `skin_style` | Shortcut for `char` with `skinStyle` type (`=` set, `+=` add, `-=` remove) | `"alice.hat = class1"` | |
| `skin` | Add / remove skin layers per target. `&` separates layers; `!` prefix removes | `"alice->armor & helmet, bob->!cloak"` | |
| `item_slot` | Add / remove equipment slots per target. `&` separates slots; `!` prefix removes | `"alice->ring & necklace, bob->!belt"` | |
| `ability` | Grant / remove innate abilities per target. `&` separates abilities; `!` prefix removes | `"alice->fireball & ice_bolt, bob->!punch"` | |
| `skill` | Learn / upgrade a skill for a character. `#level` adds levels; comma-separate for several. Flash notification only for party members | `"alice.fire_magic.fireball"`, `"fire_magic.fireball#2"` | |

### `skill` flashes

Party-only, the same rule `status` keeps. A first learn flashes "**Fireball** has been
learned!"; a level gain flashes "**Fireball** has been upgraded to level 2!"; a slot already
at `max_upgrade_level` flashes nothing. `skill` takes dot paths, never the `->` syntax below.

### Targeted-spec syntax (`status`, `skin`, `item_slot`, `ability`)

Each action takes a string of the form `targetId->item & item & ..., targetId->!item, ...`:

- Comma separates per-target groups.
- Within a group, `&` separates items.
- Items prefixed with `!` are **removed**; bare items are **added**.

```javascript
{ status: "alice->blessed & focused, bob->!cursed" }
{ skin: "mc->armor_dirty, mc->!armor_clean" }
{ item_slot: "alice->extra_ring, bob->!ring_3" }
```

`status` posts a flash notification ("**Alice** has gained **Blessed**!") only when the target is
**in the party**. Statuses set on NPCs, enemies, or a character staged before recruitment apply
silently. `skin`, `item_slot`, and `ability` never flash.

---

## Item Actions

| Action | Description | Example | Delayed |
|--------|-------------|---------|---------|
| `equip` | Equip/unequip items by character + item id | `"bob -> armor1, alice -> !sword1"` | |
| `equip_item` | Equip the **active item** (uid) — internal/advanced | `true` | |
| `unequip_item` | Unequip the **active item** (uid) — internal/advanced | `true` | |
| `add_item` | Add item to inventory | `"sword, potion#5"` | |
| `remove_item` | Remove items from an inventory. `true` takes one of the **active item** (the exact stack whose choice or scene is running) — what a usable item's own scene wants; a number takes that many off the same stack. Otherwise the spec mirrors `add_item`; equipped stacks are drained last | `true`, `3`, `"potion#5"`, `"key -> chest_inventory"` | |
| `transfer_item` | Move items between inventories (source defaults to party; aborts if the source lacks the quantity) | `"gold#200 -> merchant"`, `"chest.gold#5 -> _party_inventory"` | |
| `item_view` | Show an item card under the dialogue text until the event ends | `true` (active item), `"healing_herb"` (party item), `false` (hide) | |
| `collect` | Collect the current collectable encounter: grants its item(s) and hides it (see Collectables in the ->dungeons.glossary). Auto-attached to `collectable` encounters; use on a custom `!` choice for a custom label | `"berry#2"` | |
| `loot` | Open loot exchange. A `^pool` value opens a placement-unique pooled inventory (requires the experience plugin with auto_scaling – see its Rewards & Scaling guide). On a choice: chest badge, `loot-choice` row class | `"chest_inventory"`, `"^chest_common"` | ✓ |
| `trade` | Open trade exchange. `^pool` values work as for `loot`, with stock re-rolled when the MC's level changes. On a choice: scales badge, `trade-choice` row class | `"merchant_inventory"`, `"^merchant_basic"` | ✓ |
| `learn_recipe` | Learn a crafting recipe (one id, or comma-separated) | `"iron_sword, steel_sword"` | |
| `learn_recipe_item` | Learn the recipe named by the active item's `learn_recipe` field, then consume the item (notifies; "already known" if learned). Powers the auto "Learn" choice on recipe-scroll items. Discovers the item (item-card check mark) | `true` | |
| `choose_item` | Item picker popup (pauses the scene). Pick lands in `active_item` + `chosen_item_id`; branch with `_chosen_item(id)`. `remove: true` consumes the pick; `scene` plays after; cancel only closes the popup, leaving the story on the choice that opened it (`chosen_item_id` `''`). On a choice: backpack badge, `choose-item-choice` row class | `"all"`, `"keys"`, `{tags: ["herb"], remove: true, scene: "fed"}` | ✓ |
| `read_item` | Open an item's `readable` text: a Book or Scroll in the reader (discovers the item at once), a Scene in the dialogue box from its bookmark (discovers it on the last page). An id need not be carried, so a letter can be read where it lies. Powers the auto "Read" choice | `true` (active item), `"old_diary"` | |
| `read_page` / `read_close` | Internal paging actions of a Scene readable (its choices dispatch them) | `2` / `true` | |
| `view_painting` | Open an item's painting scene: the registered asset named by the `painting` trait full-screen, the item description as the text (a runtime-synthesized one-paragraph scene in the current dungeon). Discovers the item. Powers the auto "View" choice | `true` (active item), `"painting_ane"` | |
| `use_scene` | Open the scene named by an item's `use_scene` trait, with that item as the active one (so the scene reads `|item|` and can end with `{remove_item: true}`). Powers the auto "Use" choice on usable items | `true` (active item), `"lockpick"` | |

### equip

Equip and unequip items using real **character ids** and **item template ids** (no uids). Comma
separates specs; two spec shapes:

- **Targeted** (`char -> payload & payload`): `&` separates payloads; a payload is `itemId` to equip or
  `!itemId` to unequip. `char.slot_type` targets a specific slot type (an equip fills its first empty
  slot, else the first; an `!itemId` is restricted to that type).
- **Clear** (`!char` / `!char.slot_type`, no arrow): `!char.slot_type` unequips every occupied slot of
  that type; `!char` clears all of the character's equipment.

`slot_type` is the slot's id from **Item Slots** (e.g. `outfit_ordelia`), not a per-character instance
name. On equip, if no matching instance exists in the character's inventory one is created from the
template and the `item.added` flash shows (same as `add_item`); equipping an instance already in
inventory stays silent. Invalid ids/slots log a console warning and skip that spec — the scene continues.

```javascript
{ equip: "bob -> armor1 & ring1" }            // equip both (auto slot)
{ equip: "bob.trinket_bob -> ring1" }         // equip into a slot type
{ equip: "bob -> !armor1" }                   // unequip by item id
{ equip: "!bob.outfit_bob" }                  // clear a slot type
{ equip: "!bob" }                             // clear all equipment
```

> **`equip` vs `equip_item`/`unequip_item`:** prefer `equip` for scripting — it uses stable ids.
> `equip_item`/`unequip_item` act on the *active item* (its uid) and are mostly internal UI plumbing;
> `{ equip_item: true }` / `{ unequip_item: true }` stay useful inside active-item flows (e.g. the
> tutorial's equip/unequip cancel handling).

