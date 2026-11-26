# Services

## `turns`

The global clock service.

### `getTurn()`

Get the current turn number.

```js
const turns = game.getService('turns');
turns.getTurn(); // e.g. 42
```

| Parameter | Type | Description |
|---|---|---|
| **Returns** | number | The current global turn |

### `advance(turns?)`

Advance the clock. Increments the counter, ticks limited status durations on all characters, moves the timelines' world clocks, re-runs the engine's `discover` scan, fires `turn_advanced`. This is what the toolbar's Wait button calls.

```js
const turns = game.getService('turns');
turns.advance();   // one turn
turns.advance(8);  // a long rest
```

| Parameter | Type | Description |
|---|---|---|
| `turns` | number | Turns to pass (default 1, minimum 1) |
| **Returns** | number | The new turn number |

### `getTimeline(dungeonId?)`

The timeline a dungeon runs on: its `timeline` trait, else `"main"`.

```js
game.getService('turns').getTimeline('faerie_court'); // "faerie"
game.getService('turns').getTimeline();               // where the player stands
```

| Parameter | Type | Description |
|---|---|---|
| `dungeonId` | string | Defaults to the dungeon the player stands in |
| **Returns** | string | The timeline id |

### `getTimelineTurn(timeline?)`

A timeline's world clock in whole turns: what `{timestamp}` stamps and `_turns_since` counts there.

```js
const turns = game.getService('turns');
turns.getTimelineTurn('main');
turns.getTimelineTurn(); // the timeline the player stands in
```

| Parameter | Type | Description |
|---|---|---|
| `timeline` | string | Defaults to the timeline the player stands in |
| **Returns** | number | The timeline's turn |

## Common Patterns

### Pass time from a custom UI

```js
// A "Rest" button in a camp component
function rest() {
    game.getService('turns').advance(8);
    game.showNotification(game.getLine('rested'));
}
```
