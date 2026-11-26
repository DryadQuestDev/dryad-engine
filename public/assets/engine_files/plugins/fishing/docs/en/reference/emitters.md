# Emitters

| Emitter | Args | Description |
|---|---|---|
| `fishing_start` | `(spot)` | Before the screen opens. Return `false` to keep it closed |
| `fish_hooked` | `(itemId, spot)` | A fish took the hook |
| `fish_caught` | `(item, spot)` | A fish was landed, before it goes into the bag. Return `false` to keep it out; it still counts against the spot |
| `fish_lost` | `(itemId, spot, reason)` | A hooked fish got away: `'snap'`, or `'escape'` (it ran off, or the player stopped mid-fight). It stays in the spot and can bite again |
| `fishing_end` | `(spot, result)` | After the screen closed and the game state came back, before a scene goes on. `result` is `{ caught: itemIds, lost, fishLeft, baitUsed }` |

## Examples

### A flag for a spot fished dry without a loss

```js
game.registerState('spot_losses', {});

game.on('fish_lost', (itemId, spot) => {
    const losses = { ...game.getState('spot_losses') };
    losses[spot] = (losses[spot] || 0) + 1;
    game.setState('spot_losses', losses);
});
game.on('fishing_end', (spot, result) => {
    if (result.fishLeft > 0) return;
    if (!game.getState('spot_losses')[spot]) game.setFlag('clean_line', 1);
});
```

### A tutorial card before the first fish

```js
game.on('fishing_start', () => {
    game.getService('tutorial').showHint('tut_fishing');
});
```
