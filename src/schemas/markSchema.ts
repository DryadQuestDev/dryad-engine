import { Schema, SchemaToType } from '../utility/schema';

/**
 * A kind of mark: a small sign that something is waiting. Content puts one on a room event, on a
 * choice of a character's dialogue or on an encounter's choice with {mark: "id"}; the Essentials
 * plugin adds the quest kinds the engine puts on its own wherever content leads to a quest log the
 * player does not have yet. Maps, the room bar, character faces and choice menus show them while
 * that event or choice is available.
 */
export const MarkSchema = {
    uid: { type: 'uid', required: true, tooltip: 'Unique identifier for the mark.' },
    id: { type: 'string', required: true, tooltip: 'Mark ID, used in content as {mark: "id"}.' },
    name: { type: 'string', tooltip: 'What the mark means, as the player reads it on the map\'s filter ("Story", "Time with someone").' },
    image: { type: 'file', fileType: 'image', tooltip: 'The mark\'s icon. Empty = a colored dot with the first letter of its name.' },
    color: { type: 'color', tooltip: 'The mark\'s color: the dot when it has no image, and its filter chip on the map.' },
    hide_on_choice: { type: 'boolean', tooltip: 'Do not draw this mark in front of the choice that carries it. It still shows on the map, next to the place or the character.' },
    until_taken: { type: 'boolean', tooltip: 'The mark goes away once the player has picked the choice that carries it, even if the choice stays on offer (a repeatable inspect). For hints like a clue.' },
    fallback: { type: 'boolean', tooltip: 'Show this mark only where no other kind is at least as lit. Where marks of several choices or events meet in one badge (an encounter, a character, a room), it steps aside for the others. For soft hints like a clue.' },
    action: { type: 'string', tooltip: 'Light this mark by itself wherever content leads to a scene the player has not played yet that runs this action, e.g. "arousal" for scenes with sex. The choices, encounters and characters that lead there carry it, until that scene has been played.' },
    shallow: { type: 'boolean', tooltip: 'With an Action: in a menu, only the last choice that decides it carries this mark. A choice whose way there passes a later menu where some answers lead to it and some do not leaves the mark to that menu. Encounters, rooms and characters still show it.' },
    off: { type: 'boolean', tooltip: 'Never show this mark. Turns off a kind a plugin adds, such as the Essentials quest and clue marks, for this game.' },
    order: { type: 'number', tooltip: 'Sort order where a place carries several marks, lowest first.' },
} as const satisfies Schema;

export type MarkObject = SchemaToType<typeof MarkSchema>;
