# Koi-Koi

Koi-Koi, the Japanese flower-card game, as a mini-game. A choice with `{koikoi: "rival"}` opens a match against that opponent. Each turn the player plays a card from their hand onto a table card of the same suit and takes both, then a card is flipped from the deck and does the same. The cards they take build **sets**. When their sets grow they choose: **stop** and score the hand now, or **play on** (call *koi-koi*) for more, at the risk that the opponent makes a set and stops first, scoring double while they score nothing.

Every move is a tap, with nothing timed, so a phone plays exactly like a PC. Tap a hand card to select it: the cards that can take something glow blue, and the table cards it matches glow gold. Tap it again, or tap the glowing card you want.

The rules are fixed. A game supplies everything else as data: its deck (suits, cards and their pictures), its scoring sets and its opponents. The plugin ships the traditional flower deck, so it plays with nothing set up.

## The rules

Standard Koi-Koi:

1. Eight cards go to each player and eight face up on the table. The rest is the deck.
2. On your turn, play a card. A table card of the same suit takes both into your pile; none leaves your card on the table. With two to choose from you pick one; with three, the fourth takes all of them.
3. Then flip the deck's top card and do the same with it.
4. When your sets grow, stop or play on.
5. A hand worth **7** or more scores double. Stopping after the other player played on doubles again.
6. If the cards run out with nobody stopping, the dealer scores 1. The winner of a hand deals the next one.
7. Dealt all four cards of a suit, or four pairs, a player wins the hand at once for 6.

A match is a number of hands (12 in the standard game); the higher total wins. Leaving mid-match counts as a loss. The **Config** tab sets the numbers, and picks a version where Koi-Koi rule sets differ: whether a player may play on every time their sets grow or only once per hand.

## Quick Setup

### 1. Enable the plugin

Add `koikoi` to your game's manifest plugin list. The plugin's flower deck and three test opponents (`koikoi_rival`, `koikoi_gambler`, `koikoi_careful`) are ready at once.

### 2. Add an opponent

Add a row to the **Opponents** tab. Its id is what content names. Pick a **character** whose face shows at the table (or set an **image**), and how she plays:

- **stop_at**: she stops once her sets are worth this much, and plays on below it. 1 = she takes the points at once; 10 = she gambles.
- **prefers**: ranks or tags she chases.
- **mistakes**: a percent of plays she makes at random, so an easy opponent feels easy.

### 3. Open a match

```
~Sit down for a game{koikoi: "rival"}
I'll go easy on you.
```

The lines after the action play when the match closes, so their first line can branch on the result: the first cell plays after a loss, the one after `%` after a win.

```
~Sit down for a game{koikoi: "rival"}
if{_koikoi_won(rival) = true}{redirect: "shift:1"}fi{}
rival: "Told you. Pay up."
%
rival: "Again tomorrow. I want my coin back."
```

## Your own deck

A deck is a **Decks** tab row plus its **Cards** and **Sets** rows, which name it. Point the Config tab's **deck** at it, or give one opponent her own. Several decks can live side by side: your cards never mix with the plugin's flower deck.

### Decks

- **suits**: the suits in order, each with a name, a symbol and a color. A card takes another of its suit, so every suit needs exactly four cards, and a deck needs at least ten suits (forty cards). Koi-Koi has twelve.
- The four **ranks** are fixed by the rules, with their points: bright 20, animal 10, ribbon 5, chaff 1. Name them and give each a symbol (`bright_name`, `bright_symbol`…).
- **stop_label**, **continue_label** and **sets_label** rename the buttons and the tray (Stop, Koi-Koi, Sets by default). **four_of_a_suit_name** and **four_pairs_name** name the dealt wins.
- **card_back**: the back of its cards.

### Cards

Each card has a **suit**, a **rank** and a **name**. A card with an **image** shows it, with its suit and rank in a corner; a card without one is drawn from its symbols, so a deck plays before any art exists. **tags** are words sets can count or skip; **also_rank** makes a card count as a second rank too (the sake cup also counts as chaff).

### Sets

Every Koi-Koi scoring set fits one of two kinds:

| Kind | Fields | Flower deck examples |
|---|---|---|
| `count` | at least **min** cards of a **rank** (or a **tag**), +**per_extra** points for each card beyond it; **exclude_tag** skips cards, **require_tag** needs one among them | Animals: 5 animals, 1 point +1 each. Three Brights: 3 brights without the `rain` card. Rainy Four Brights: 4 brights with it |
| `all` | every card in **cards** | Moon Viewing: the Moon and the Sake Cup. Poetry Ribbons |

**replaces** drops other sets when both are made: Five Brights replaces Four and Three Brights. Turn off **in_tray** for a set that grows out of another, so the progress tray under the player's pile lists only the first step.

## The screen

The opponent's seat (face, name, score) sits across the top with her hand and her pile, the deck and the table in the middle, and the player's score, pile, sets tray and hand at the bottom. The seat whose turn it is glows; while the opponent thinks, her seat breathes and shows three dots. A line under the table says what the selected card will do, with what just happened under it.

Every move is animated, so the player can follow both sides: the deal flies out of the deck, a played card glides onto the card it takes and both drop into the pile, a card from the deck or from the opponent's hand flips face up in flight, and the hand and table close up behind it. When a side's sets grow, a banner names the new set and its points, and each tray entry pulses as it fills. Panels ask stop or play on (each choice says what it risks), sum up each hand with the scores counting up, and announce the match. The ✕ leaves; it asks first, since leaving is a loss.

On a PC, **1**–**8** pick a hand card, **←** / **→** move the pick, **Enter** plays it or presses a panel's button, and **Esc** asks to leave. A tap on the felt lays down a selected card that matches nothing.

Graphics at Medium stills the pulsing glows; Low also stops the thinking animation. When the system asks for reduced motion, cards jump to their places instead of gliding.

While a match is open, saves are off, the party bag is blocked and the party's portraits are hidden; all three come back as they were when it closes. The player's first match of a save is coached (the Config tab's **coach_first_match**): a hint on every step, and what stop and play on mean the first time a set lands.

CSS variables restyle the felt, the cards and the highlights (`--koikoi-felt`, `--koikoi-card-face`, `--koikoi-bright`, `--koikoi-accent`…; see the top of `css/koikoi.css`), and the Config tab's **background** puts a picture under the table. Cards are the `Koikoi_Card` component, for a game that wants to draw them elsewhere.

## Debug tab

The **Koi-Koi** tab of the Debug Panel shows the deck in play and whether it can be played (with every problem: a suit without four cards, a set naming a missing card), every opponent with her record and a button that runs `{koikoi}` on her as content does, and the whole deck drawn card by card. While a match is open it can win or lose the hand, show her hand, or leave.
