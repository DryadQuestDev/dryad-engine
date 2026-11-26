// Travel dungeons: what a room's `travel_to` means. Read by the editor's map and by the game's travel map,
// so both draw the same spots.

/** One place a room leads to. `dungeon` is empty for a room of the dungeon itself. */
export type TravelTarget = { dungeon: string; room: string };

/** The part of a room these rules read. */
export type TravelRoomLike = { id: string; travel_to?: string[] | null };

/** Reads a travel_to entry: `room_id` is a room of this dungeon, `dungeon_id.room_id` a room of another. */
export function parseTravelTarget(entry: string, currentDungeon = ''): TravelTarget {
    const text = String(entry ?? '').trim();
    const dot = text.indexOf('.');
    if (dot < 0) return { dungeon: '', room: text };
    const dungeon = text.slice(0, dot);
    return { dungeon: dungeon === currentDungeon ? '' : dungeon, room: text.slice(dot + 1) };
}

export function formatTravelTarget(target: TravelTarget): string {
    return target.dungeon ? `${target.dungeon}.${target.room}` : target.room;
}

/** Where a room leads, read from its travel_to. */
export function travelTargets(room: TravelRoomLike | null | undefined, currentDungeon = ''): TravelTarget[] {
    const entries = Array.isArray(room?.travel_to) ? room.travel_to : [];
    return entries.filter((entry) => !!entry).map((entry) => parseTravelTarget(entry, currentDungeon));
}

/**
 * An empty room: it only leads to other rooms (a building on the travel map, a road out). The player is
 * never in it, so it has no picture, no encounters and nobody standing in it.
 */
export function leadsElsewhere(room: TravelRoomLike | null | undefined): boolean {
    return Array.isArray(room?.travel_to) && room.travel_to.some((entry) => !!entry);
}

/**
 * The rooms of a dungeon that have no spot of their own on its travel map: a room nothing leads to is a
 * spot, and what such a spot leads to is listed under it instead.
 */
export function listedRoomIds(rooms: TravelRoomLike[], currentDungeon = ''): Set<string> {
    const localTargets = (room: TravelRoomLike) => travelTargets(room, currentDungeon)
        .filter((target) => !target.dungeon && target.room !== room.id).map((target) => target.room);
    const ledTo = new Set<string>();
    for (const room of rooms) for (const id of localTargets(room)) ledTo.add(id);
    const listed = new Set<string>();
    for (const room of rooms) if (!ledTo.has(room.id)) for (const id of localTargets(room)) listed.add(id);
    return listed;
}
