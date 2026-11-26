# Actions

## DryadScript Actions

### `koikoi`

Open a Koi-Koi match against an opponent (an Opponents tab row).

```js
{koikoi: "rival"}
```

On a choice, two cards show before the label. With the Config tab's **unlock_items** set, the choice is locked until the party carries one, with `koikoi.need_item`. In a paragraph it runs when the player continues. The lines after it play when the match closes. If it cannot open, the reason shows as a notice and the scene goes on at once.

## Conditions

| Condition | Returns | Example |
|---|---|---|
| `_koikoi_won(opponent)` | Whether the player won the last match against her | `_koikoi_won(rival) = true` |
| `_koikoi_wins(opponent)` | How many matches the player has won against her | `_koikoi_wins(rival) >= 3` |

## States

| State | Description |
|---|---|
| `koikoi_records` | Opponent id → `{ played, won, lost, drawn, last }`, where `last` is `won`, `lost` or `draw` |
| `koikoi_coached` | True once the coached first match played |

## Components

| Component | Description |
|---|---|
| `Koikoi_Card` | One card. Props: `card`, `deck`, `back`, `mini` |
