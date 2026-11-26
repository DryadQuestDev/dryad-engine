# Services

## `fishing`

```js
const fishing = game.getService('fishing');
```

| Method | Returns | Description |
|---|---|---|
| `start({ spot, resume })` | `Promise<boolean>` | Open a spot; `false` when it did not open (no such spot, fished out, no rod or bait, a `fishing_start` listener said no). `resume: true` moves a running scene on when the screen closes, as the action does |
| `isActive()` | `boolean` | True while the screen is open |
| `stop()` | | Stop fishing as the ✕ does: a fish on the line is lost |
| `getFishLeft(spot)` | `number \| null` | Fish the spot has left; `null` before its first visit |
| `getSpots()` | `{ [spotId]: { stock, caught, lost } }` | Every spot fished so far |
| `rollSpot(spot)` | `string[] \| null` | Roll a never-fished spot's pool now, as its first visit does; the spot's fish, or `null` for an unknown spot or one with no pool |
| `catchFish(spot, itemId?)` | `Item \| null` | Land one fish of the spot with no fight (unset = the next one): it leaves the spot, fires `fish_caught` and goes into the bag, and leaves the water too while the screen is open there. `null` when the spot has no such fish or it is on the hook |
| `resetSpot(spot)` | | Forget a spot: the next visit rolls its pool again |
| `hasRod()` | `boolean` | True when the party carries a rod, or none is needed |
| `hasBait()` | `boolean` | True when the party carries bait, or none is needed |
| `getBaitCount()` | `number` | Bait the party carries, all kinds together |
| `getSpot(id)` | `object \| null` | A Spots tab row |

## Examples

### An action that restocks every spot

```js
// {refill_fishing: true}
game.registerAction('refill_fishing', {
    help: 'Restock every fishing spot from its pool.',
    value: 'boolean',
    action: () => {
        const fishing = game.getService('fishing');
        for (const spot in fishing.getSpots()) fishing.resetSpot(spot);
    },
});
```
