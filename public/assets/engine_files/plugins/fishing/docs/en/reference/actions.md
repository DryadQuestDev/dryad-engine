# Actions

## DryadScript Actions

### `fish`

Open the fishing screen on a fishing spot (a Spots tab row). Every choice naming the same spot fishes the same fish.

```js
{fish: "village_pier"}
```

On a choice, a fish on a hook shows before the label. A spot whose fish are all landed hides the choice, and without a rod or bait the choice is locked with `fishing.need_rod` / `fishing.need_bait`. Every cast uses one bait. In a paragraph it runs when the player continues, and the scene goes on when the screen closes. If it cannot open (no rod or bait, the spot fished out), the reason shows as a notice and the scene goes on at once.

## Conditions

| Condition | Returns | Example |
|---|---|---|
| `_fished(spot)` | Whether the spot's fish are all landed | `_fished(village_pier) = true` |

## Items

| Item | Description |
|---|---|
| `fishing_rod` | Shipped by the plugin; restyle it with a same-id item in your game |
| `fishing_bait` | Shipped by the plugin; give it a price and stock in your game |

## States

| State | Description |
|---|---|
| `fishing_spots` | `{ spotId: { stock, caught, lost } }`: the fish still in each fished spot (item ids; a fish that got away is still there), the ones landed there and how many escapes there were |
| `fishing_caught_kinds` | Item ids landed at least once; a catch not in it shows **New!** |
| `fishing_coached` | `true` once the coached first fish played |

## Locale

| Line | Default |
|---|---|
| `fishing.need_rod` | You need a fishing rod. |
| `fishing.need_bait` | You need bait. |
| `fishing.out_of_bait` | You are out of bait. |
| `fishing.fish_left` | Fish left here (counter tooltip) |
| `fishing.bait_left` | Bait (counter tooltip) |
| `fishing.cast` | Tap the water to cast |
| `fishing.wait` | Wait for a bite… |
| `fishing.coming` | Something is coming… |
| `fishing.nothing` | Nothing nearby. Tap to reel in and cast closer to a shadow. |
| `fishing.now` | Now! Tap! |
| `fishing.reel` | Hold to reel |
| `fishing.cue_tap` | Tap! (beside the bobber when it bites) |
| `fishing.cue_hold` | Hold (beside the bobber while reeling) |
| `fishing.let_go` | Let go! (in the hint and beside the bobber) |
| `fishing.running` | It is running! Reel! |
| `fishing.spooked` | Too soon. It swam off. |
| `fishing.stolen` | Too late. It stole the bait. |
| `fishing.snap` | Snap! The line broke. |
| `fishing.escape` | It ran off with the line. |
| `fishing.new` | New! |
| `fishing.added` | Added to your bag. |
| `fishing.stop` | Stop fishing |
| `fishing.done_spent` | This spot is fished out. |
| `fishing.done_left` | The rest of the fish wait here for your next visit. |
| `fishing.nothing_caught` | Nothing caught. |
| `fishing.continue` | Continue (on the catch card) |
| `fishing.close` | Done |
| `fishing.coach_cast` | Tap the water near the shadow |
| `fishing.coach_nibble` | It is only nibbling. Wait… |
| `fishing.coach_letgo` | Let go now! Hold again when it says Hold. |
| `fishing.coach_far` | Too far. Tap to reel in, then cast closer to the shadow. |
