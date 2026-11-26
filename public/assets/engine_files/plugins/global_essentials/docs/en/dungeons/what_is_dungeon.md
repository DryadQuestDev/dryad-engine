# What is a Dungeon?

In Dryad Engine, a **dungeon** is a self‑contained area of your game – a location, chapter, hub, or route – that holds:

- A **layout** of rooms and how they connect.  
- **Encounters** inside those rooms (things the player can click on or interact with).  
- **Events and scenes** that tell the story and react to the player.  

You can think of a dungeon as a **playable document**: you write content once, and the engine turns it into rooms, choices, and events the player can explore.

### Dungeon Types

When you create a dungeon, you choose its **type**:

 - **Map** – an explorable 2D map with rooms, paths, fog of war, and clickable encounters.  
 - **Screen** – a background image (or “scene”) with hotspots the player can interact with. A Screen dungeon without rooms plays in one implicit room with the special ID `main`. Give it rooms and doors, and each room shows its own picture with its own hotspots, while the player moves between rooms on a room map, as in a Text dungeon.  
 - **Text** – a text‑based dungeon where navigation, encounters, and choices are all driven by narrative.
 - **Travel** – a place of separate rooms, each with its own picture, reached by picking spots on one map picture. See ->dungeons.travel_dungeons.

Under the hood, all four work the same way: the dungeon is made of **rooms**, **encounters**, and **scripted content**, just presented differently.

## Rooms: The Spaces Inside a Dungeon

A **room** is a single location inside a dungeon – a tile on a map, a node in a flowchart, or a step in a text adventure.

- Each room has an **ID** (like `entrance`, `hallway`, `boss_room`).  
- Rooms can be **connected** to each other with doors/links, forming your dungeon layout.  
- A room can have:
  - Default **assets** (background decorations, props).  
  - **Fog of war** settings (what’s visible to the player).  
  - **Room events** that fire when the player enters.  
  - In a Screen dungeon, its own **image**: the picture shown while the player is in the room. Rooms without one show the dungeon's image.

On the editor side, rooms live in the **Rooms** tab of a dungeon, and visually on the dungeon map (see the map editor).  
In a Screen dungeon, the Rooms tab draws the rooms as a graph, which only feeds the in-game room map, and the Encounters tab shows one room's picture at a time: pick the room at the top of the map, and new encounters you place there belong to it.  
At runtime, rooms are managed by the **Exploration** state which keep track of the current room, visited rooms, and visibility.

## Encounters: Things You Interact With

An **encounter** is anything the player can interact with inside a room:

- A clickable character, door, chest, clue, or prop on a map.  
- A text‑only encounter in a text dungeon (for example, a line the player can select).  

Key ideas:

- Encounters belong to **rooms** (their IDs usually include the room ID, like `room1.door_left`).  
- They can be purely visual **props** or fully interactive elements that trigger scenes and choices.  
- In the map editor, you place and shape encounters visually; in the game, the **Exploration** state uses them to show what the player can click.

## Events and Scenes: Making the Dungeon Come Alive

Rooms and encounters are the **where**; events and scenes are the **what happens**.

Dryad Engine gives you:

- **Room events** – scripts that run **before** or **after** entering a room.  
- **Dungeon events** – scripts that run when the dungeon is created or entered.  
- **Inline events and scenes** – story blocks inside your dungeon content that:
  - Show text to the player.  
  - Trigger actions (change flags, move characters, add items, start battles, etc.).  
  - Present **choices** and branch based on conditions.

Behind the scenes, the **Dungeon System**:

- Reads your dungeon content.  
- Builds a sequence of **scenes**.  
- Automatically creates **choices** and connects them to the right events and rooms.  

You don’t have to think in terms of “functions” or “callbacks” – you write story and structure, and the engine wires it up.

## How You Author a Dungeon

You have two options, both driven by the same DryadScript markup under the hood:

### Visual Editor (recommended)

The in-engine **Visual Editor** is the default starting point for most authors. It turns DryadScript into editable block cards – rooms, encounters, scenes, templates – with lint on save, auto-highlighting of syntactic tokens, drag-to-reorder table of contents, and autosave. No external setup.

Open it at **Dungeons → Content**.

See ->dungeons.visual_editor for the full walkthrough.

### Google Docs (for collaboration)

For story-heavy games with multiple writers, or when you already have a long Docs draft, author in **Google Docs** and import via the engine's document tools. Docs gives you comments, suggestions, and revision history that the in-editor surface doesn't.

The engine fetches the Google Doc, converts it into plain DryadScript, and imports it into your dungeon's **Content** subtab – after which the normal parsing pipeline takes over.

See ->dungeons.dungeon_template and ->dungeons.google_docs_integration to get set up.

The two workflows are interoperable – you can start in the Visual Editor, export to Docs for a review pass (the editor has a **Copy tables** button for that), then pull the result back in.

If you want to see a real example, open the **Tutorial** dungeon in the editor and look at its config, rooms, encounters, and imported content side‑by‑side.

## Next Steps

- ->dungeons.visual_editor – The recommended authoring surface.
- ->dungeons.dungeon_template – Google Docs template for collaborative authoring.
- ->dungeons.google_docs_integration – How to import Docs content into the game.
- ->dungeons.glossary – The core scripting concepts behind dungeons.  