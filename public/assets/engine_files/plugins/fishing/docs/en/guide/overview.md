# Fishing

A fishing mini-game. A **Fish** choice opens a fishing spot, a screen over the spot's background: fish shadows swim under the surface, a bigger shadow is a rarer fish. The player taps the water near a shadow to cast, taps when the bobber goes under, then holds to reel and lets go when the fish thrashes. A sign beside the bobber names each move. One finger does everything, so a phone plays exactly like a PC (mouse, or **Space**; **Esc** stops).

Fishing takes a rod, which is never used up, and bait: **every cast uses one bait**, a miss included. Each spot holds its own fish, rolled from its pool the first time the player fishes there. Only a landed fish leaves the spot. One that snaps the line, runs off, swims away or steals the bait is still in the river and can bite again, and leaving early keeps the rest, the same fish, for the next visit.

## Quick Setup

### 1. Enable the plugin

Add `fishing` to your game's manifest plugin list.

### 2. Rod and bait

The plugin ships two items, `fishing_rod` and `fishing_bait`, with simple icons. Restyle them by adding an item of the same id to your game's Items tab: your fields win, so give it your own name, icon, category, price and tags there. The plugin's entries carry no lists, so yours never double up.

The Config tab decides what counts:

- **rod_required** / **rods**: carrying any listed rod lets the player fish. Empty list = `fishing_rod`.
- **bait_required** / **bait**: a cast uses the first listed bait the party carries. Empty list = `fishing_bait`.

Without a rod or bait the Fish choice is greyed out and says why ("You need a fishing rod.", "You need bait."). When the last bait goes mid-spot, the screen ends with "You are out of bait." and the spot's remaining fish wait. Turn either requirement off for a game that has no use for it.

Give bait a price and put it in your merchants' stock and your loot pools like any cheap supply.

### 3. Make a spot

Add a row to the **Spots** tab. Its id is what content names:

- **background**: the asset the screen shows.
- **pool**: a pool entry (**Pools → Pool Entries**) that decides which fish live here. It is rolled once, on the first visit. The spot rolls how many fish it holds, between **fish_min** and **fish_max** (3 to 5 unless set), and each fish picks one row of the pool by the row's **weight** (weight mode), which adds its count of items matching its filters. Exactly the fish rolled swim in the spot, all of them at once, until each is landed. So the weights are how likely each kind of catch is, for example:

  | Row | Weight | Count | Filters |
  |---|---|---|---|
  | common | 55 | 1 | tags fish + river, rarity common |
  | uncommon | 25 | 1 | tags fish + river, rarity uncommon |
  | rare | 10 | 1 | tags fish + river, rarity rare |
  | epic | 3 | 1 | tags fish + river, rarity epic |
  | junk | 7 | 1 | trait fishing_junk ([Junk](#junk)) |

  Each of a spot's 3 to 5 fish is then common more than half the time and rare one time in ten. A row that matches no item is rolled again. A new fish with the right tags joins every spot whose rows match it. The item's rarity sets the shadow's size and how hard it fights: a common fish lands if the player just holds, a rare one snaps the line unless they let go on the warning.
- **bonus_pool** (optional): a second pool entry, rolled once in chance mode on top of the fish count, where every row rolls its own chance like a chest. One particular fish the spot always gives, such as a legendary pike or a familiar, is a row there filtered to its id at chance 100.

Then open the row's **Water Editor** and outline the water on the background: click to add a corner, click on an edge to add one there, drag a corner to move it, right-click it to remove it. Fish swim and the line lands only inside the outline. The dashed frames show what a 16:9 screen and a phone in a browser show of the picture, so keep the water inside them.

Each spot rolls its own fish, even when several share a backdrop or a pool.

### 4. Open it from content

Put a Fish choice wherever the player should fish it:

```js
@shallows
!fish<Fish>{fish: "village_pier"}
Silver backs turn in the slow water past the stones.
```

The choice shows a fish on a hook before its label. When the spot's fish are all landed, the choice drops by itself. Every choice naming the same spot fishes the same fish, so a fisherman's talk option and a point on the bank can both open `village_pier`.

## Junk

The plugin adds a **fishing_junk** item trait. Tick it on a boot, a bottle or a clump of weed and add a pool row filtered on it (your pool definition lists `traits.fishing_junk` among its filter fields). Junk plays as a catch: it swims as a shadow, costs a bait to cast at, takes the hook at once and counts as landed. It comes up limp, with no thrash to let go on and no line to snap, and it never takes the coached first fish.

## The first fish

The player's first fish of a save is coached (Config: **coach_first_fish**): hints on each step, a longer hook window, and the fight holds at its first warning until the player lets go.

## Config

| Field | Default | Description |
|---|---|---|
| `fish_min`, `fish_max` | `3`, `5` | How many fish a spot holds, unless the spot sets its own |
| `rod_required` | `true` | A rod is needed to fish |
| `rods` | `fishing_rod` | Items that count as a rod |
| `bait_required` | `true` | Every cast uses one bait |
| `bait` | `fishing_bait` | Items that count as bait, in the order they are used |
| `coach_first_fish` | `true` | Coach the first fish of a save |
| `rod_image` | empty | The fishing screen's rod picture, in place of the drawn one: one straight rod, butt in the bottom-right corner, tip in the top-left, transparent around it and trimmed tight |
| `bobber_image` | empty | The fishing screen's bobber picture, in place of the drawn one: upright, centred, transparent around it and trimmed tight |
| `sound_cast`, `sound_splash`, `sound_bite`, `sound_reel`, `sound_snap`, `sound_catch` | empty | Sounds; `sound_reel` plays while the player holds and stops on letting go |

## Spots

| Field | Description |
|---|---|
| `id` | What content names: `{fish: "village_pier"}` |
| `background` | The asset the screen shows and the outline is drawn on. Empty = the room's default asset |
| `water_area` | The outline, drawn in the Water Editor |
| `pool` | The pool entry rolled once on the first visit, in weight mode: each of the spot's fish picks one row by its weight |
| `fish_min`, `fish_max` | How many fish the spot holds. Empty = the Config tab's |
| `bonus_pool` | Optional pool entry rolled once in chance mode on top: guaranteed (chance 100) or lucky extras |

## The screen

Top right, one fish icon per fish the spot has had, dimmed as they are landed, and the bait the party carries with its icon. Top centre, the hint for the moment; under it, while reeling, the line's tension. Beside the bobber, where the player is looking, a sign names the move: **Tap!** when it bites, **Hold** while reeling, **Let go!** when the fish thrashes.

A landed fish shows its item card, which stays until the player presses **Continue** (or Space). **✕** or **Esc** leaves at once; when the spot runs out of fish, or the bag runs out of bait, a last card lists every fish landed at that spot, on this visit and earlier ones, as item slots with their cards on hover.

## Debug

The debug panel's **Fishing** tab:

- **Current water** lists every fish left in the spot the player is at: the open screen's spot, else the first spot the current room's content fishes (`{fish}` on a choice or in a scene paragraph), else one picked from the list. Each fish has a **catch** button and the spot has **catch all**. A debug catch lands the fish as if it had been reeled in: it leaves the spot, fires `fish_caught` and goes into the bag. With the screen open, it also leaves the water, except the fish on the hook or the one at the bobber. A spot never fished offers **roll it**, which rolls its pool as a first visit would.
- A rod and ten bait for the party.
- Every spot, with **fish: X**, which runs `{fish: "X"}` exactly as content does (the same rod and bait checks, the spot keeps its fish), and **reset + fish**, which forgets the spot (its pool rolls again) and opens it.
- The spots fished so far: fish left, caught and lost, with a reset for each.

## Look

The rod, line, bobber and shadows are drawn with CSS and SVG; the Config tab's **rod_image** and **bobber_image** swap the drawn rod and bobber for your own pictures. Restyle them from your game's CSS with the variables in `css/fishing.css`: `--fishing-bobber-top`, `--fishing-bobber-image-height`, `--fishing-rod`, `--fishing-line`, `--fishing-shadow` (an `r, g, b` triplet), `--fishing-alert`, `--fishing-accent`, `--fishing-tension` and others. A Fish choice's row carries `fishing-choice`; hiding `.fishing-badge` drops its icon. Every word on the screen is a locale line, listed under [Actions](../reference/actions).
