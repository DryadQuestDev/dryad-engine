# Settings

The engine provides two separate settings systems: **Engine Settings** shared across all games, and **Game Settings** specific to each game.

Both are shown to the player in the game menu and can be read/written from scripts.

---

## Engine Settings

Engine-level settings are **shared across all games** and persisted to the browser's localStorage. They survive page refreshes, game restarts, and switching between games.

### Built-in Settings

| ID | Type | Default | Description |
|----|------|---------|-------------|
| `music_volume` | chooseOne (0-100) | 20 | Music volume percentage |
| `sound_volume` | chooseOne (0-100) | 80 | Sound effects volume percentage |
| `font_size` | chooseOne (10-40) | 20 | UI font size in pixels |
| `typing_speed` | chooseOne | fast | Text typing animation speed (none, slow, medium, fast, very_fast) |
| `visual_effects` | chooseOne | full | Shown to players as **Graphics**: `full` (High), `reduced` (Medium) or `minimal` (Low). Medium turns off blurs, glows and particles that redraw every frame, for slow machines. Low also stops idle loops on characters and assets |

### API

```js
// Read
const volume = game.getEngineSetting('music_volume');
const speed = game.getEngineSetting('typing_speed');

// Write (auto-persisted to localStorage)
game.setEngineSetting('music_volume', 50);
game.setEngineSetting('typing_speed', 'none');
```

The player can also change these directly via **Engine Settings** in the game menu.

### Lower graphics settings

While `visual_effects` is `reduced` or `minimal` (Graphics: Medium or Low), the engine puts the class `reduced-effects` on `<body>`. Give your own heavy effects a still version under it: anything that animates a `filter`, a `backdrop-filter` or a canvas every frame.

`minimal` (Low) adds the class `minimal-effects` and stops idle loops (`float`, `sway`, …) on actors and assets. A `slumped` actor keeps the pose without the breathing. Give your own looping motion a still version under `body.minimal-effects`.

```css
.my-aura { animation: my-aura-pulse 3s ease-in-out infinite; }
body.reduced-effects .my-aura { animation: none; }
```

```js
const reduced = computed(() => game.getEngineSetting('visual_effects') !== 'full');
const minimal = computed(() => game.getEngineSetting('visual_effects') === 'minimal');
```

---

## Game Settings

Game settings are **specific to your game** and persisted in save files. They are defined in the engine editor under **General** tab and shown inside **Game Settings** in the game menu (only visible when at least one setting is defined).

### Defining Settings

Open the engine editor and navigate to **Game Settings**. Each entry has:

| Field | Description |
|-------|-------------|
| `id` | Unique identifier used in code |
| `type` | Value type: `title`, `string`, `number`, `boolean`, `chooseOne`, `chooseMany`, `color` |
| `label` | Display name shown in the menu |
| `tooltip` | Optional help text |
| `default_value` | Initial value (as string) |
| `values` | Available options (for chooseOne/chooseMany) |
| `order` | Display order in the menu |
| `localizeValues` | For `chooseOne`/`chooseMany`: resolve each option's menu label from locale instead of showing the raw value (see [Localizing option labels](#localizing-option-labels)) |

The `title` type creates a section header (not a setting) to organize the menu visually.

### Localizing option labels

By default a `chooseOne`/`chooseMany` setting shows its raw option values in the menu (e.g. `very_hard`, `fast`). Set `localizeValues: true` to display human-readable labels instead.

Labels are looked up by the key convention **`<settingId>.<value>`**. For a setting `difficulty` with values `easy`/`hard`, add locale entries `difficulty.easy`, `difficulty.hard`:

| id | val |
|----|-----|
| `difficulty.easy` | Easy |
| `difficulty.hard` | Hard |

Resolution order (first match wins):

1. **Game locale** (`game.getLine`) — your game's and plugins' merged locale. Use this for game-defined settings. Only consulted while a game is running.
2. **Engine locale** — built-in engine strings; used for engine-level settings.
3. **Raw value** — fallback when no locale entry exists, so a missing label degrades to the value rather than showing `[difficulty.easy]`.

Because the lookup uses `game.getLine`, the same key works from scripts (e.g. `game.getLine('difficulty.' + game.getGameSetting('difficulty'))` to show the current difficulty's label in your own UI).

### API

```js
// Read
const difficulty = game.getGameSetting('difficulty');
const showHints = game.getGameSetting('show_hints');

// Write (persisted in save files)
game.setGameSetting('difficulty', 'hard');
game.setGameSetting('show_hints', false);
```

### Reacting to changes

`game.setGameSetting()` fires the `game_setting_change` emitter, and the Game Settings menu writes through it, so one listener covers both. See ->builtins.game_emitters.

```js
game.on('game_setting_change', (key, newValue, oldValue) => {
    if (key !== 'difficulty') return;
    // re-derive whatever the setting maps onto
});
```

The emitter is muted for the whole save-load window, so a restored value never arrives as a change. A Vue `watch` on `game.getGameSetting(...)` is not: the restore assigns into the settings object directly, and the watch fires mid-load, before the current dungeon and the rest of the run exist. Use the emitter for anything that writes game state.

### Example: Difficulty Setting

Define in the editor:

| Field | Value |
|-------|-------|
| id | `difficulty` |
| type | `chooseOne` |
| label | `Difficulty` |
| default_value | `normal` |
| values | `easy`, `normal`, `hard` |

Use in scripts:

```js
const diff = game.getGameSetting('difficulty');
const damageMultiplier = diff === 'hard' ? 1.5 : diff === 'easy' ? 0.5 : 1;
```

### Example: Toggle Setting

| Field | Value |
|-------|-------|
| id | `show_damage_numbers` |
| type | `boolean` |
| label | `Show Damage Numbers` |
| default_value | `true` |

```js
if (game.getGameSetting('show_damage_numbers')) {
    // display floating damage text
}
```

---

## Engine vs Game Settings

| | Engine Settings | Game Settings |
|---|---|---|
| **Scope** | All games | One game |
| **Persistence** | Browser localStorage | Save files |
| **Defined by** | Engine (built-in) | Game developer (editor) |
| **Menu location** | Engine Settings | Game Settings |
| **Read** | `game.getEngineSetting(key)` | `game.getGameSetting(key)` |
| **Write** | `game.setEngineSetting(key, value)` | `game.setGameSetting(key, value)` |
