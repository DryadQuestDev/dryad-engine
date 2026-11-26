# Apply System

The apply system handles the "Apply" button in inventories. This powers **crafting** (combining items into new items) and **custom interactions** (puzzle mechanics, item insertion, etc.).

---

## How It Works

When a player clicks the Apply button:

| Step | What happens |
|------|--------------|
| 1 | `inventory_apply` event fires |
| 2 | If event returns false, stop |
| 3 | Otherwise, run crafting logic |

The Apply button appears when an inventory has either:
- Recipes assigned to it
- A custom `interactive` value set

---

## The Apply Button

A crafting station needs nothing but its recipes: any inventory that brings in a recipe (through `recipes` or `group_recipes`) gets a **Craft** button. The button's label and CSS class are picked in this order:

| Source | Label | CSS class |
|--------|-------|-----------|
| The inventory's `interactive` | locale `apply_button.<interactive>` | `<interactive>` |
| The first recipe group in `group_recipes` with a button | the group's `button_name` | the group's `button_class` |
| Any other recipe-bearing inventory | locale `apply_button.craft` ("Craft") | `craft` |

**Per kind of station — recipe groups.** Give the group a `button_name` and `button_class` and every station listing that group shows it, so all your cooking fires read **Cook** without touching a single inventory:

| Recipe group | `button_name` | `button_class` |
|--------------|---------------|----------------|
| `cooking` | Cook | `cook` |
| `alchemy` | Brew | `brew` |

Either field may be left empty: no name falls back to the locale label for the class, no class falls back to `craft`.

The group's `icon` marks every `{loot}` choice that opens one of its stations, as the chest marks a plain loot (a hammer when no group has one). Only the image's shape counts: it is painted in the choice's text colour.

**Per inventory — `interactive`.** Set it to override the group on one station, or to give a **non-crafting** inventory a button (a puzzle, an item slot). Its label comes from the locale key `apply_button.<interactive>`, game locale first, then the engine's generic `apply_button` ("Apply"):

| Interaction | Locale key | Default (engine) |
|-------------|-----------|------------------|
| (none) | `apply_button` | "Apply" |
| `craft` | `apply_button.craft` | "Craft" |
| your `enchant` | `apply_button.enchant` | add it to your game's `locale.json` |

**Styling** uses the class on the button:

```css
.apply-button.enchant { background-color: #9b59b6; }
.apply-button.enchant:hover { background-color: #8244a5; }
```

---

## Recipes

Recipes define how items transform into other items.

### Recipe Template Fields

| Field | Description |
|-------|-------------|
| `id` | Recipe identifier |
| `name` | Display name |
| `description` | Recipe description (supports rich text) |
| `input_items` | Required ingredients |
| `output_items` | Items produced |
| `if` | Condition, written like a scene choice's `if`. Stations list the recipe only while it holds; the recipe stays learned. Use it to retire a quest recipe once the quest is done (`"my_dungeon.quest_done != 1"`) |
| `tags` | For categorizing recipes |

### Input/Output Format

| Field | Description |
|-------|-------------|
| `item_id` | The item template ID |
| `quantity` | How many (default: 1) |

---

## Learning Recipes

Recipes must be **learned** before they can be used.

| Action | Description |
|--------|-------------|
| `{learn_recipe: "recipe_id"}` | Learn a single recipe |
| `{learn_recipe: "recipe1, recipe2"}` | Learn multiple recipes (comma-separated) |

**Example - Learning from a book:**

| Field | Value |
|-------|-------|
| Trigger | Player uses "Blacksmith Manual" item |
| Action | `{learn_recipe: "iron_sword_recipe, steel_sword_recipe"}` |

### Recipe-scroll items (the easy way)

For a "recipe scroll" item — one whose only purpose is to teach a recipe — set the item template's **`learn_recipe`** field to the recipe id. The engine then adds a **Learn** choice to that item in the inventory automatically (no `choices` wiring), and:

- clicking **Learn** teaches the recipe, consumes the item, and shows the "recipe learned" notification;
- once the recipe is known the choice is **greyed out**;
- if the action runs while the recipe is already known (e.g. from a scene), it shows the "already known" notification instead.

| Field | Value |
|-------|-------|
| `learn_recipe` | `earth_soul_elixir` |

The underlying action is `learn_recipe_item` (reads the active item's `learn_recipe` field). Its labels live in the engine locale (`learn_recipe`, `recipe.learned`, `recipe.already_known`) and are game-overridable.

---

## Crafting Flow

When the player clicks Apply with a selected recipe:

| Step | What happens |
|------|--------------|
| 1 | Check if recipe is learned |
| 2 | Check if ingredients exist (unequipped items only) |
| 3 | Check if inventory has space for outputs |
| 4 | Remove input items |
| 5 | Create output items |

If any check fails, an appropriate notification is shown.

---

## Recipe Selection UI

When an inventory has recipes:

| UI Element | Behavior |
|------------|----------|
| Recipe list | Shows only learned recipes whose `if` holds |
| Recipe button | Disabled if ingredients missing |
| Click recipe | Transfers needed ingredients from party inventory |
| Click Apply | Crafts using selected recipe |

Clicking a recipe automatically moves the required ingredients from party inventory to the crafting inventory.

---

## Stacking Rules

Crafting respects item stacking:

| `max_stack` Value | Behavior |
|-------------------|----------|
| `0` or `1` | Each item takes one slot |
| `99` | Up to 99 items per slot |
| `-1` | Unlimited stacking |

The system calculates available space by considering:
- Slots freed by consuming ingredients
- Existing partial stacks that can be filled
- Max stack values from item templates

---

## Custom Apply Logic

Use the `inventory_apply` event for custom behavior:

```javascript
game.on("inventory_apply", (inventory) => {
  if (inventory.id === "puzzle_altar") {
    // Check if correct items are placed
    const gem = inventory.getFirstItemById("red_gem");
    const key = inventory.getFirstItemById("ancient_key");

    if (gem && key) {
      // Consume items
      inventory.removeItem(gem);
      inventory.removeItem(key);

      // Store result and notify
      game.getStore("puzzle").set("altar_activated", true);
      game.showNotification("The altar glows with ancient power!");
    }

    // Prevent other calls, including default crafting(if the inventory has any recipes assigned to it)
    return false; 
  }
});
```
---

## Assigning Recipes to Inventories

In the inventory template:

| Field | Description |
|-------|-------------|
| `recipes` | List of recipe IDs available at this inventory |

**Example - Blacksmith inventory:**

| Field | Value |
|-------|-------|
| `id` | blacksmith_forge |
| `name` | "Blacksmith's Forge" |
| `recipes` | iron_sword_recipe, steel_sword_recipe, repair_armor |

The station gets a **Craft** button, or its recipe group's button when one is defined.

---

## Events

| Event | When it fires | Parameters |
|-------|---------------|------------|
| `inventory_apply` | Apply button clicked | `(inventory)` |
| `recipe_learned` | Recipe is learned | `(recipeId)` |

---

## Methods

| Method | Description |
|--------|-------------|
| `inventory.getApplyButton()` | The apply button's type / CSS class (`interactive`, else the recipe group's `button_class`, else `craft` for recipe inventories, else empty) |
| `inventory.getApplyButtonName()` | The apply button's label (the recipe group's `button_name`, else locale `apply_button.<type>`) |
| `inventory.addRecipe(id)` | Add recipe to inventory |
| `inventory.getRecipes()` | Get all recipe IDs |
| `inventory.craft()` | Execute crafting |
| `game.addLearnedRecipe(id)` | Learn a recipe |
| `game.getLearnedRecipes()` | Get all learned recipes |

---

## Quick Reference

| I want to... | Do this |
|--------------|---------|
| Create a crafting station | Set `recipes` or `group_recipes` on the inventory template |
| Learn a recipe | `{learn_recipe: "recipe_id"}` action, or set `learn_recipe` on a scroll item |
| Custom apply behavior | Listen to `inventory_apply` event |
| Label every station of one kind (Cook, Brew) | Set `button_name` / `button_class` on the recipe group |
| Mark the choices that open them (a pot, a flask) | Set `icon` on the recipe group |
| Label one inventory's button | Set its `interactive` and define `apply_button.<interactive>` in your game's `locale.json` |
| Style the button | `.apply-button.<class> { … }` in CSS |
| Check if recipe learned | `game.getLearnedRecipes().has(id)` |

---

## Next Steps

- ->items.items_overview - Item basics and templates
- ->items.exchange - Trading and shops

