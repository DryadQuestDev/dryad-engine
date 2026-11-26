/**
 * A room or scene reference as a `dungeonRoom` / `dungeonScene` field stores it: its parts joined
 * by dots. A room of the current dungeon leaves the dungeon out (`room`, `room.scene`), and a
 * scene of the current room leaves the room out too (`scene`).
 */
export type DungeonRefKind = 'room' | 'scene';

export type DungeonRefParts = { dungeon: string | null; room: string | null; scene: string | null };

/** The parts of a stored reference, or null when it has more parts than its kind takes or an empty one. */
export function parseDungeonRef(value: string, kind: DungeonRefKind): DungeonRefParts | null {
  const parts = value.split('.');
  if (parts.some((part) => !part)) return null;
  if (kind === 'room') {
    if (parts.length === 1) return { dungeon: null, room: parts[0], scene: null };
    if (parts.length === 2) return { dungeon: parts[0], room: parts[1], scene: null };
    return null;
  }
  if (parts.length === 1) return { dungeon: null, room: null, scene: parts[0] };
  if (parts.length === 2) return { dungeon: null, room: parts[0], scene: parts[1] };
  if (parts.length === 3) return { dungeon: parts[0], room: parts[1], scene: parts[2] };
  return null;
}

/** The parts joined the way the field stores them; '' while the room (or scene) is missing. */
export function formatDungeonRef(parts: DungeonRefParts, kind: DungeonRefKind): string {
  const path = kind === 'room' ? [parts.dungeon, parts.room] : [parts.dungeon, parts.room, parts.scene];
  // A missing part drops every part before it: `dungeon.scene` would read as room.scene.
  const kept: string[] = [];
  for (let i = path.length - 1; i >= 0; i--) {
    const part = path[i];
    if (!part) break;
    kept.unshift(part);
  }
  return kept.join('.');
}

/**
 * The scenes a dungeon's line ids name, by room, in content order, with the scenes a choice names
 * (`encounter~choice`) after the named ones. A scene's lines are `#room.scene.row.…`; `#room.&anchor.…`
 * opens a choice menu and is no scene.
 */
export function scenesByRoom(ids: Iterable<string>): Map<string, string[]> {
  const byRoom = new Map<string, Set<string>>();
  for (const id of ids) {
    if (id[0] !== '#') continue;
    const [room, scene] = id.slice(1).split('.', 2);
    if (!room || !scene || scene[0] === '&') continue;
    let scenes = byRoom.get(room);
    if (!scenes) byRoom.set(room, scenes = new Set());
    scenes.add(scene);
  }
  const sorted = new Map<string, string[]>();
  for (const [room, scenes] of byRoom) {
    const list = [...scenes];
    sorted.set(room, [...list.filter((s) => !s.includes('~')), ...list.filter((s) => s.includes('~'))]);
  }
  return sorted;
}
