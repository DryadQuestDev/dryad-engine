# Services

## `koikoi`

```js
const koikoi = game.getService('koikoi');
```

| Method | Returns | Description |
|---|---|---|
| `start({ opponent, resume? })` | `Promise<boolean>` | Open a match; `resume` lets the scene that opened it go on when it closes. `false` when it did not open |
| `isActive()` | `boolean` | Whether a match is open |
| `stop()` | | Ask to leave the open match, as the ✕ does (leaving is a loss) |
| `getRecord(opponent)` | `{ played, won, lost, drawn, last }` | One opponent's record |
| `getRecords()` | `object` | Every opponent's record |
| `resetRecord(opponent?)` | | Forget one opponent's record, or all |
| `getOpponent(id)` | `object \| null` | An Opponents tab row |
| `getDeck(id?)` | `{ deck, cards, sets }` | A deck with its cards and sets; no id = the Config tab's |
| `score(pile, deckId?)` | `{ sets, total }` | The sets a pile of card ids makes, and their points |
| `checkDeck(id?)` | `string[]` | What stops a deck from being played; empty when it can be |

## Examples

### Score a pile

```js
const { sets, total } = game.getService('koikoi').score(['pampas_moon', 'chrysanthemum_cup']);
// sets: [{ id: 'moon_viewing', name: 'Moon Viewing', points: 5 }], total: 5
```
