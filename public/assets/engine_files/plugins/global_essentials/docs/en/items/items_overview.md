# Items System

Items in Dryad Engine follow the same layered philosophy as everything else. When equipped, an item applies a **status** to the character - adding stats, granting abilities, or changing appearance.

---

## Items Are Status Containers

Like skills and buffs, equipped items add a status layer to the character:

| Action | Status Effect |
|--------|---------------|
| Equip a sword | +10 Damage |
| Wear armor | +50 Health, armor skin layer |
| Hold a magic staff | Grants "Fireball" ability |

Unequip the item, and its status is removed. The character loses those bonuses immediately.

---

## The Editor Forms

### Item Traits

**What they are:** Custom data fields for items (like Character Traits, but for items).

Go to **Items > Item Traits** and define fields like:

| Field | Type | Example Value |
|-------|------|---------------|
| name | string | "Iron Sword" |
| description | rich-text | "A sturdy blade..." |
| image | image | (icon path) |
| weight | number | 5 |
| damage | number | 25 |

**When to use:** Any data you want to store on items - display info, stats, custom properties.

---

### Fixed-option traits (rarity)

Traits with a `chooseOne` type give a fixed option list — `rarity` (common, uncommon, rare, epic, legendary, quest) ships this way for every game, and you can define your own in the item_traits file.

**When to use:** Filtering items in UI, driving visual styles, game logic branches.

---

### Shipped traits

Every game starts with these item traits (from the `global_essentials` plugin):

| Trait | Type | Meaning |
|-------|------|---------|
| name, description, image | string, rich-text, image | What the item card shows |
| max_stack, weight, item_level | number | Stack size, encumbrance, level tag (card and brick) |
| rarity | chooseOne | Color and loot tier; `quest` also makes the item undiscardable |
| no_discard | boolean | The player can never throw the item away — the card's Drop choice and the reward panel's trash button stay hidden (`item.isDiscardable()`). Unrelated to loot drops. |
| painting, use_scene, durability | various | Gallery art, use-scene hooks, wear |

---

### Item Slots

**What they are:** Equipment positions on characters.

| Slot ID | Display Name |
|---------|--------------|
| main_hand | Main Hand |
| off_hand | Off Hand |
| head | Head |
| chest | Chest |
| accessory_1 | Accessory |

Items define which slots they can go into (the item's `slots`). Characters define which slots they have (and where they appear in the equipment UI).

**`accepts` — sharing one item across many slots.** A slot always admits items targeting its own id. The optional `accepts` field lists *extra* slot tokens it also admits, so a single item can fit many slots without listing each one. Define a shared "tag" slot (with no character instances) and have the real slots accept it:

| Slot ID | `accepts` | Admits items whose `slots` include… |
|---------|-----------|--------------------------------------|
| `trinket_general` | – | (tag-only slot — nothing equips it directly) |
| `trinket_alice` | `trinket_general` | `trinket_alice` **or** `trinket_general` |
| `trinket_bob` | `trinket_general` | `trinket_bob` **or** `trinket_general` |

A **general** trinket sets `slots: ["trinket_general"]` and fits every character's trinket slot; a **character-specific** trinket sets `slots: ["trinket_alice"]` and fits only Alice's. Adding a new character never touches existing items — its slot simply lists `trinket_general` in `accepts`. Leave `accepts` empty for an ordinary slot (it matches its own id only).

---

### Item Categories

**What they are:** Player-facing inventory filter groups — the tabs (and their icons) in the inventory UI.
**Unrelated to Item Slots:** categories never affect where an item equips; they only sort the inventory view.

Go to **Items > Item Categories** and define groups:

| Field | Description |
|-------|-------------|
| name | Tab label (e.g. "Consumables") |
| icon | Tab icon image (falls back to the name as a text chip if omitted) |
| order | Tab order (lower shows first) |

Each item template picks one **category** (its `category` field). The inventory shows a built-in **All**
tab plus one tab per category, with a name search box; items with no category appear only under **All**.

---

### Item Templates

**What they are:** The actual item definitions.

| Field | Description |
|-------|-------------|
| traits | Item's custom data (name, damage, weight, etc.) |
| slots | Which equipment slots this item fits |
| tags | For filtering and game logic |
| category | Inventory filter category (player UI only) |
| price | Trading value in various currencies |
| max_stack | How many can stack (1 = no stacking) |
| is_currency | Whether this item is money |
| learn_recipe | Recipe id this item teaches — adds a "Learn" choice that learns it and consumes the item (see ->items.apply) |
| status | What stats/abilities/skin layers to apply when equipped |

A `traits.item_level` number renders as a level tag on the item card and on every item brick (inventory, equipment slots, loot and trade windows), and orders the inventory's **Level** sort – it changes nothing else. Systems that scale item instances (e.g. the experience plugin's dungeon-level scaling) stamp it on creation.

**Example - Iron Sword:**

| Field | Value |
|-------|-------|
| `slots` | main_hand, off_hand |
| `traits.name` | "Iron Sword" |
| `traits.damage` | 25 |
| `traits.weight` | 5 |
| `traits.rarity` | common |
| `status.stats.damage` | 25 |
| `status.abilities` | power_strike |
| `status.skin_layers` | weapon_sword |

**Item Editor:** The first button beside every item template, **Item Editor**, puts one item on one screen with the game's own item card rendered live beside the form. The category is a row of chips like the inventory tabs. The traits sit in groups, with name, image, description, rarity, stack size and weight always shown and the rest added from a menu. Below them come the price per currency, choices and the recipe it teaches; the equip slots with a summary of what the equip status carries; the statuses and resources it gives on consume; and its scripts. The side column shows the item as an inventory slot and lists every inventory, recipe, character and price that uses it, each with a button that opens it. Warnings flag a missing category, ids that no longer exist, a price in something that is not a currency, and an equip status on an item with no slots.

---

### Inventories

**What they are:** Containers that hold items.

| Field | Description |
|-------|-------------|
| maxSize | Maximum number of stacks (0 = unlimited) |
| maxWeight | Maximum total weight (0 = unlimited) |
| recipes | Which crafting recipes are available here (auto-makes this a `craft` station — see ->items.apply) |
| group_recipes | Recipe groups available here (the `recipe_groups` editor tab). Every recipe in the group is added on top of `recipes`, so one station can take a whole group plus a few extras |
| interactive | Custom apply interaction (`enchant`, …). Leave it empty on crafting stations: they get a Craft button, or their recipe group's own button (`button_name` / `button_class`, e.g. Cook). Set it to override that on one station, or for a non-crafting interaction (see ->items.apply) |
| items | Starting items in this inventory |
| traits | Custom inventory data (definitions live in the `inventory_traits` editor tab; plugins can inject their own, e.g. the experience plugin's `dungeon` trait) |
| auto_create | Instantiate this inventory at game start. An inventory opened via `loot:`/`trade:` must have a live instance – without one, opening throws "Inventory not found". Use it for GLOBAL inventories (shops, shared stashes). For dungeon chests prefer the experience plugin's `dungeon` inventory trait: the inventory is created on first entry of the bound dungeon (or any dungeon sharing its level group), so contents pick up the dungeon level and lock at entry (no save-scumming). Leave both OFF for battle-loot inventories: those are read as pure drop tables by the reward system (never instantiated) |

**Special inventories:**

| Inventory | ID Format | Description |
|-----------|-----------|-------------|
| Party | `_party_inventory` | Shared inventory for all party members |
| Character private | `_character_[characterId]` | Personal storage per character (e.g., `_character_alice`) |

**Sorting:** the inventory window has a sort picker, remembered per browser:

| Sort | Order |
|------|-------|
| Recent | Newest first, by when each stack last gained items (`item.addedAt`, stamped by `addItem`; unequipping keeps the old stamp) |
| Name | A–Z |
| Rarity | Rarest first, in the `rarity` trait's value order; `quest` ranks after every real tier |
| Level | Highest `item_level` first, then rarest |
| Weight | Heaviest stack first (`item.getWeight()`, weight × quantity). Offered only when an item template has a `weight` |

**Inventory Editor:** Every inventory template has an **Inventory Editor** button beside its title. On the left, the Item Templates tab's filter form, saved presets included, narrows an item pool that shows items as inventory slots, with category chips like the in-game tabs. Click an item to add one, or Shift+click to add a full stack. A badge shows how many are already in. Hovering any item shows the game's own item card, built from the template without running its `item_create` script; in the contents and the slot preview a click pins the card. On the right sit the inventory's own fields and traits, its slots and weight against `max_size` and `max_weight`, its total value per currency, the contents with quantity steppers, and a preview of the slots the game fills, counted the way it stacks items. Warnings flag a row whose item is missing (the game throws on it), a quantity of 0 (read as 1), items that take a slot per copy, duplicate rows, and an inventory that starts over its limits.

---

## Equipment Flow

| Step | What happens |
|------|--------------|
| 1 | Character template defines equipment slots (main_hand, head, etc.) |
| 2 | Item template defines compatible slots it can equip to |
| 3 | On equip: item's status is applied (stats, abilities, skin layers) |
| 4 | On unequip: item's status is removed |

---

## Consumable Items

Items are consumable for one-time-use effects (potions, scrolls, buff foods). There is **no
`is_consumable` flag** — an item is consumable when it has any consume effect: it applies a status,
restores/reduces a resource, or defines a consume action script. When it does, a **Consume** choice
appears in the inventory automatically.

### What Happens on Consume

| Step | What happens |
|------|--------------|
| 1 | `item_consume_before` event fires (return false to cancel) |
| 2 | Each `apply_statuses_on_consume` status is applied (by template id, with stacks) |
| 3 | Percentage-based resource changes are applied |
| 4 | Flat resource changes are applied |
| 5 | Item quantity is reduced by 1 (removed if last in stack) |
| 6 | `item_consume_after` event fires |

### Template Fields

| Field | Description |
|-------|-------------|
| `apply_statuses_on_consume` | List of `{ status, stacks }`. Applies real **status templates** — each carries its own `duration`, `max_stacks`, `polarity`, and `group_id` (no per-item shaping fields). |
| `consume_percentage` | Percentage of max resource to restore/reduce (e.g. heal 25% of max health) |
| `consume_absolute` | Flat resource amount to restore/reduce (e.g. restore 50 health) |
| `status` | Status applied on **equip** (independent of consume). See below. |

### Equip status and consume statuses are independent

`status` is applied on **equip**; `apply_statuses_on_consume` on **consume**. An item can carry both
and they can differ — e.g. a Golden Apple gives +2 luck while equipped, and +10 health when eaten.

### Duration, stacking, and mutual exclusion live on the status

Because consume statuses are real templates, their `duration` / `max_stacks` / `multi_stack` come from
the status itself. To make ranked variants replace each other (small_blessing → big_blessing), give
them the same **`group_id`** on the status template — applying one removes any other in the group,
regardless of how it was applied (status action, consumable, or battle effect).

## Usable Items

An item with a `use_scene` trait gets a **Use** choice in the inventory. The trait's value is a
scene reference (`dungeon_id.room_id.scene_id`, `room_id.scene_id`, a full `#id`, or an `&anchor`),
and picking Use plays that scene with the item as the *active item*. The editor picks it as a
dungeon, a room and a scene; for a full `#id` or an `&anchor`, press the pencil button and type it.

The engine does nothing else: no cost, no gating, no consumption. The scene owns all of it, which is
what makes one trait enough for every kind of usable item — a key, a letter, a single-use charm.

| Inside the scene | How |
|------------------|-----|
| Name the item | The `\|item\|` placeholder resolves to the active item's name |
| Show its card | `{item_view: true}` |
| Spend it | `{remove_item: true}` removes one of that exact stack (`{remove_item: 3}` for more) |

```
#lockpick_use
1
%
|I| work the |item| into the lock until something inside it gives.
{remove_item: true}
```

> The `readable` field (below) and the `painting` trait are the two specialized cousins of this trait — they
> render their own reader / viewer instead of playing an authored scene. Reach for `use_scene` for everything else.

---

---

## Readable Items

An item with a **readable** gets a **Read** choice in the inventory. It comes in three types:

| Type | Opens | Marked read |
|------|-------|-------------|
| Book | An open book over the screen. Pages are laid out to fit the window: two side by side when it is wide, one on a phone. ‹ › or the arrow keys turn them, and a swipe on touch | When it opens |
| Scroll | A parchment the text scrolls on | When it opens |
| Scene | A scene in the dialogue box, one paragraph per page, with Next / Previous / Read again / Close. The scene's actions run, so a page can change the art or set a flag | On the last page |

A Book or Scroll reads a `$template`: its source is the dungeon id and the template id. A blank line starts a
paragraph, and placeholders, `**bold**` and `if{}` work. Actions do not run, so a text that needs them is a Scene.

```
^books
$old_diary
*Day 1*<br>
The rain has not stopped since we left the coast.

*Day 3*<br>
Mira found the old road today.
```

`{read_item: "old_diary"}` opens a readable from content even when the player does not carry it, so a letter
can be read where it lies; scripts call `game.readItem(item)`.

The engine draws a plain paper book and scroll. To use your own art, set a `background` on the reader's parts in
your game's CSS, with the same document-relative paths as any game CSS (no leading slash):

| Selector | Part |
|----------|------|
| `.readable--spread .readable-paper` | The open book, two pages side by side |
| `.readable--book .readable-paper` | The single page shown on a narrow window |
| `.readable--scroll .readable-paper` | The scroll's parchment |
| `.readable--scroll .readable-paper::before`, `::after` | The top and bottom rollers |

```css
.readable--spread .readable-paper {
  background: url('assets/games_assets/my_game/_core/ui/book_spread.webp') center / 100% 100% no-repeat;
}
.readable[data-item="old_diary"] .readable-paper {
  background: url('assets/games_assets/my_game/_core/ui/diary.webp') center / 100% 100% no-repeat;
}
```

Put the art on these selectors, never in a CSS variable: in an exported game a `url()` inside a variable resolves
against the engine's own stylesheet and does not find the file.

Everything else is a variable. Set them on `.readable`, or on `.readable[data-item="old_diary"]` for one item:

```css
.readable {
  --readable-page-inset: 8% 7%;
  --readable-ink: #2e1d0e;
  --readable-font: 'Cormorant Garamond', serif;
}
```

| Variable | What it sets |
|----------|--------------|
| `--readable-page-inset`, `--readable-scroll-inset` | Where the text sits on the art |
| `--readable-spine-gap` | The gap between two pages, in percent of the text width (default `14`) |
| `--readable-roller-height`, `--readable-roller-overhang`, `--readable-roller-radius` | The rollers' height, how far they reach past the parchment, and their corner rounding (defaults `24px`, `16px`, `12px`) |
| `--readable-ink`, `--readable-font`, `--readable-font-size`, `--readable-font-style`, `--readable-line-height`, `--readable-text-align` | The text. The size defaults to `1em`, the player's text size setting; a relative value such as `0.9em` keeps following it |
| `--readable-frame`, `--readable-title-color`, `--readable-accent` | A panel behind the reader (none by default), the title, the arrows and page count |

The labels (`read_item`, `readable.page`, `readable.pages`, `readable.close`) come from the engine locale and can be
renamed in the game's `locale.json`.

---

## Accessing Items in Code

| Method | Description |
|--------|-------------|
| `game.createItem(id)` | Create an item instance |
| `game.readItem(itemOrId)` | Open an item's readable text, as its Read choice does |
| `game.getInventory(id)` | Get an inventory by ID |
| `inventory.addItem(item, quantity)` | Add items to inventory |
| `inventory.getItemsById(id)` | Find items by template ID |
| `inventory.getCurrencyAmount(id)` | Get currency total |
| `inventory.canAffordPrice(price)` | Check if can afford |
| `inventory.deductCurrency(price)` | Pay with currency |
| `character.getEquippedItems()` | Items equipped on character |

**Common patterns:**

| Task | Steps |
|------|-------|
| Give player a sword | `game.createItem('iron_sword')` → `inventory.addItem(sword)` |
| Check and deduct gold | `inventory.canAffordPrice({ gold: 100 })` → `inventory.deductCurrency({ gold: 100 })` |

---

## Item Actions (scripting)

Scene actions for items (used in dungeon content). See ->builtins.actions for full syntax.

| Action | What it does |
|--------|--------------|
| `equip` | Equip/unequip by real character + item-template ids (**recommended**). `char -> item & item`, `char -> !item` to unequip, `!char.slot_type` to clear a slot, `!char` to clear all. |
| `equip_item` / `unequip_item` | **Internal/advanced** — act on the *active item* (uid). Keep for active-item flows (`{ equip_item: true }`, e.g. an equip/unequip cancel handler). Prefer `equip` otherwise. |
| `add_item` | Add items to an inventory by id (`"sword, potion#5"`). |
| `remove_item` | Remove items from an inventory. `true` (or a number) takes one/N of the *active item*; otherwise the `add_item` spec (`"potion#5"`). |
| `use_scene` | Play the scene an item's `use_scene` trait names, with that item active. Powers the auto **Use** choice. |
| `consume_item` | Consume the active/target item. |
| `item_slot` | Add/remove equipment *slots* on a character (`"alice->extra_ring, bob->!ring_3"`). |
| `loot` / `trade` | Open a loot / trade exchange. A `^pool` value opens a placement-unique pool-generated inventory (experience plugin's Rewards & Scaling guide). |
| `learn_recipe` | Learn crafting recipe(s). |

> Prefer `equip` over `equip_item`/`unequip_item` for normal scripting: it takes stable character and
> item ids, while `equip_item`/`unequip_item` operate on the active item's uid.

---

## Item Events

| Event | When it fires |
|-------|---------------|
| `item_create` | Item instance is created |
| `item_equip_before` | Before equipping (return false to cancel) |
| `item_equip_after` | After equipping |
| `item_unequip_before` | Before unequipping (return false to cancel) |
| `item_unequip_after` | After unequipping |
| `item_consume_before` | Before consuming (return false to cancel) |
| `item_consume_after` | After consuming |
| `trade_init` | When a trade opens (modify prices here) |

**Example - Cursed items:**

| Event | Check | Result |
|-------|-------|--------|
| `item_unequip_before` | `item.traits.is_cursed` | return false, show notification |

---

## Quick Reference

| I want to... | Do this |
|--------------|---------|
| Define item data fields | Items > Item Traits |
| Create item categories | Items > Item Attributes |
| Define equipment positions | Items > Item Slots |
| Create an item | Items > Item Templates |
| Create a container | Items > Inventories |
| Give player an item | `inventory.addItem(item)` |

---

## Next Steps

- ->items.exchange - Trading, shops, and currencies
- ->items.apply - Crafting and custom apply logic
- ->characters.characters_overview - How items connect to the status system

