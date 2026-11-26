# Game States Reference

All built-in game states you can read and write using `game.getState()` and `game.setState()`, or via the `state` action (`{state: "disable_ui=true"}`).

`game.getState()` throws on an unregistered key. To read a state a **mod** owns, ask first:

```javascript
const on = game.hasState('mod_flag') && game.getState('mod_flag');
```

---

## UI States

| State | Default | Description |
|-------|---------|-------------|
| `game_state` | `"exploration" but can be set to a custom state in General->Manifest` | Main game view state (used by `game_state` component slot) |
| `overlay_state` | `"overlay-navigation"` | Overlay layer state |
| `popup_state` | `[]` | Open popup stack (array of popup ids; last = topmost) |
| `inspect` | `null` | Scene point layout in force: `{ layout, zoomed, restore, looking }`, set by the `inspect` and `zoom` actions and the Look around button, cleared when the scene ends |
| `progression_state` | `null` | Side panel tab (quests, character, gallery) |
| `progression_sub_state` | `null` | Character sheet sub-tab |
| `suppress_character_progression` | `false` | When true, clicking a character in the character list only updates `selected_character` and skips opening the progression overlay. Use when the game renders the character sheet elsewhere (e.g., a side panel) and doesn't want the full-page overlay on every click. |
| `gallery_tab` | `"characters"` | Active gallery tab |
| `show_character_list` | `true` | Whether to show party character list |
| `actor_list_expanded` | `true` | Whether the scene actor rail's faces are expanded. The player folds them away with the eye icon on the panel itself (top-right); the panel and its icon exist only while actors are staged. Distinct from `hide_actor_list`, which removes the panel entirely |
| `hide_actor_list` | `false` | Hide the scene actor rail (staged non-party characters, shown top-right, opposite the party list). The rail already hides itself when nothing is staged — use this to suppress it for a beat without hiding the whole event layer the way `hide_events` does |
| `disable_ui` | `false` | Disable all UI interactions |
| `dialogue_minimized` | `false` | The player's fold of the dialogue box (Ctrl+H, or the collapse button in the box header). The show-dialogue button brings it back. Content may set it too |
| `hide_dialogue` | `false` | Remove the dialogue box together with its buttons, so the player cannot restore it. For staging beats where an empty box would sit over the art (`{state: "hide_dialogue=true", asset: "bg_ruins"}` on an `[nw]` paragraph). Cleared when the next scene plays. Choices hide with the box. Space and Enter still advance |
| `block_scene_advance` | `false` | Block scene advancement clicks/keys without disabling UI |
| `block_party_inventory` | `false` | Block access to party inventory and dismissing party members. The engine sets it at every scene start and clears it at every scene end, so content can't hold it |
| `block_party_inventory_persist` | `false` | Same block, but the engine never touches it: it stays until content clears it, and it is saved. `{state: "block_party_inventory_persist=true"}` on the way into a place, `=false` on the way out |

---

## Selection States

| State | Default | Description |
|-------|---------|-------------|
| `selected_character` | `null` | Currently viewed character in character sheet |
| `active_character` | `null` | Character being interacted with |
| `active_inventory` | `null` | Currently open inventory ID |
| `active_item` | `null` | Currently selected item UID |

---

## Map States

| State | Default | Description |
|-------|---------|-------------|
| `map_zoom_factor` | `1` | Current map zoom level |
| `actors_clickable` | `true` | Whether characters standing in a room (those with a `location`) take clicks. Set it to `false` while something of the game's own is up that a click on a body would cut across |
| `hide_map` | `false` | Hide the map (map dungeons) or background screen image (screen dungeons). Hides the whole map/screen layer, including room circles and encounter markers. No effect on `text` dungeons. |

---

## Quest States

| State | Default | Description |
|-------|---------|-------------|
| `is_show_completed_quests` | `false` | Whether to show completed quests in quest log |
| `disable_quest_marks` | `false` | Stop the automatic quest marks (New quest, Quest) while `true`: for a quest hints option, or a stretch that should play blind. Marks written with `mark` stay. Saved with the game |

---

## Achievement States

| State | Default | Description |
|-------|---------|-------------|
| `accolades_filter` | `"all"` | Achievements tab view filter — `"all"`, `"earned"` (only completed) or `"locked"` (only outstanding). The summary, tier ladder and group counts always score the whole catalog |
| `accolades_frozen` | `false` | Freezes accolade progress writes — set by debug tooling so seeding doesn't earn achievements |

---

---

## System States

| State | Default | Description |
|-------|---------|-------------|
| `supress_game_events` | `false` | Suppress game event triggers |
| `hide_events` | `false` | Hide the active scene's event UI and background assets (used by full-screen takeovers like battles or a game-over screen) |
| `disable_saves` | `false` | Disable save functionality |
| `replay_mode` | `false` | Whether game is in replay mode |
| `replay_mode_unlock_choices` | `false` | Unlock all choices in replay mode |
| `replay_mode_unlock_scenes` | `false` | Open every gallery scene for replay, including ones the player never reached |
| `max_log` | `40` | Maximum number of log entries |
| `reading_item` | `null` | The Book or Scroll open in the reader `{ id, uid }`; cleared when it closes |
| `reading_book` | `null` | Active Scene-readable session `{ itemId, base, page }`; cleared when the scene closes |
| `book_bookmarks` | `{}` | Per-item saved page of Scene readables `{ itemId: page }`; cleared on the last page |
| `choose_item_pending` | `null` | Filter/options of the open choose_item picker |
| `chosen_item_id` | `''` | Template id of the last choose_item pick (`''` after a cancel) |

