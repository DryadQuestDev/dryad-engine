# Turn System

A global map-turn clock. Every room entry advances a saved `turn` counter by 1 (a setting can turn that off), and each turn ticks limited status durations on all characters. Scenes and scripts can pass extra turns (e.g. resting).

## Quick Setup

### 1. Enable the plugin

Add `turn_system` to your game's manifest plugin list. That's it — the clock starts at 0 and advances as the player moves between rooms, and a **Wait** button appears in the map toolbar.

### 2. Give a status a duration

Statuses with `duration > 0` tick down one per turn and expire when they hit 0:

```json
{
  "id": "well_fed",
  "name": "Well Fed",
  "duration": 10,
  "stats": { "health": 20 }
}
```

Ten room moves later, the status expires. Permanent statuses (`duration: -1`, the default) and passive ones (`duration: 0`) are untouched.

### Stack bleeding — stacks as the timer

For multi-stack statuses where the stack count itself should decay with time, set `stack_bleeding` in the status meta instead of a duration:

```json
{
  "id": "crest_charge",
  "name": "Crest Charge",
  "meta": { "stack_bleeding": 1 },
  "stats": { "crit_chance": 2 }
}
```

Every turn removes that many stacks (oldest first); the status disappears when it bleeds to 0. Gaining stacks is the only way to extend it — power and remaining time are the same number, visible on the status card.

When a status fully expires on a **party member** — by duration or by bleeding out — a notification is shown (locale line `turn_status_expired`, override it in your game's locale to reword).

### 3. Pass time from scenes

```js
// Resting at an inn passes 5 turns
You wake at dawn, rested.
{turn: 5}
```

## The Wait button

The plugin adds a Wait button to the map toolbar: one click passes one turn where the player stands. Statuses tick, collectables regrow, and the engine re-runs its `discover` scan — so waiting out a buff (or into one) can uncover a hidden encounter without leaving the room.

**Turn Config → Show turn counter** (off by default) renders the current turn number beside the button, turning the toolbar into the clock display.

## Rooms that cost no time

**Turn Config → Advance on room enter** (on by default) is what makes each room entry pass a turn. Turn it off when rooms are places the player moves between freely – the screens of a VN hub, for example – and time should pass only where the story says so: `{turn}`, the service and the Wait button.

```js
// The forge is its own screen: walking there is free, the work is not
~Spend the afternoon at the anvil{turn: 1}
```

Unlike `freeze_timer`, this only removes room entries as a source of time. Everything else still advances the clock and ticks statuses.

## Freezing the clock

Set the `freeze_timer` state to stop time: while it is `true`, nothing advances the clock – room entries, `{turn}`, the service and the Wait button (which hides itself) all leave it alone. No status ticks or bleeds, no collectable regrows and `turn_advanced` does not fire, so anything a game hangs on the clock pauses with it. The state is saved, so a frozen clock stays frozen across a reload.

```js
// A dream: the body lies still while the player wanders
The world dissolves around you.
{state: "freeze_timer=true"}

// ...and wakes
You open your eyes in the grass.
{state: "freeze_timer=false"}
```

## Timelines

By default everything shares one clock. Give a group of dungeons their own **timeline** when time there should run apart from the rest of the world: another realm, a dream, the past. Add the timeline as a row in the **Timelines** tab, then pick it in each dungeon's `timeline` trait. A dungeon without one is on `main`, a row the plugin ships with.

The player's own clock, `turn`, still runs everywhere: statuses tick and bleed and `turn_advanced` fires wherever they are. Each timeline keeps a **world clock** besides, which moves only while the player is in it:

- `{timestamp}` stamps, and `_turns_since` counts, the timeline of the **flag's dungeon**. `_turns_since(dungeon2.harvest)` counts dungeon2's time even when it is read from another timeline.
- Collectables regrow on their dungeon's timeline.

A row's `away_rate` sets how fast that timeline passes while the player is somewhere else: turns per turn they spend away. The default, 0, makes it wait for them, so they come back to the moment they left. To make home time move while the player is away, give your game a `main` row with its own rate.

| `main` | `faerie` | What the player sees |
|---|---|---|
| 0 | 0 | Each world waits for the player |
| 0 | 10 | Home waits; ten turns pass in the faerie realm for every turn at home |
| 0.2 | 0 | Home moves slowly: one turn there per five in the faerie realm |
| 1 | 1 | One shared time |

Fractions carry over; timestamps and regrowth count whole turns. A save from before timelines needs nothing: `main` reads `turn` until the player first spends time in another timeline.

## Reading the clock

- **State:** `game.getState('turn')` — the current turn number (saved with the game).
- **Service:** `game.getService('turns')` — `getTurn()` and `advance(n)`, and `getTimeline()` / `getTimelineTurn()` for timelines. See ->reference.services.
- **Emitter:** `turn_advanced` — hook per-turn systems (regeneration, timers, resource generation). See ->reference.emitters.

## Battle statuses

Battle plugins (e.g. `rpg_battler`) manage their own in-battle durations and remove battle statuses when the fight ends, so map turns and battle turns never touch the same statuses.

## Collectable regrow

Collectable encounters with a `regrow` value come back that many turns after being collected, counted on their dungeon's timeline. Each advance calls `game.tickCollectables(turns, filter)` once per timeline whose clock crossed a whole turn; the countdown itself lives in the engine's dungeon data and is saved with the game. Without this plugin (or another time system calling `tickCollectables`), collectables are one-time.
