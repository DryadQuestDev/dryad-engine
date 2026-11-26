# Emitters

| Emitter | Args | Description |
|---|---|---|
| `koikoi_start` | `(opponent)` | Before a match opens. Return `false` to keep it closed |
| `koikoi_set_made` | `(who, sets, total, opponent)` | A side's sets grew, before it stops or plays on. `who` is `'player'` or `'opponent'` |
| `koikoi_hand_end` | `(hand, opponent)` | A hand ended. `hand` is `{ handNo, winner, points, reason, sets, totals: { player, opponent } }`; `reason` is `stop`, `out` (the dealer's point), `dealt` or `forced` (the debug tab) |
| `koikoi_end` | `(opponent, result)` | After the screen closed and the game state came back, before a scene goes on. `result` is `{ result, player, opponent, hands, forfeit }`, with `result` `won`, `lost` or `draw` |

## Examples

### A stake for each lost hand

```js
game.registerState('hands_lost', {});

game.on('koikoi_hand_end', (hand, opponent) => {
    if (hand.winner !== 'opponent') return;
    const lost = { ...game.getState('hands_lost') };
    lost[opponent] = (lost[opponent] || 0) + 1;
    game.setState('hands_lost', lost);
});
```

### An achievement for the biggest set

```js
game.on('koikoi_set_made', (who, sets) => {
    if (who === 'player' && sets.some((s) => s.id === 'five_brights')) game.setFlag('five_brights_made', 1);
});
```
