import { parseText } from './functions';
import { stripHighlights } from './dungeonEditor/stripHighlights';
import { stripMeta } from './dungeonEditor/meta';

/**
 * Which text and config a content_parsed.json was built from: a hash of both, kept on its
 * `_config_` entry. A hash rather than file times, so a git checkout that only touches the files
 * doesn't make every parsed file look stale and rewrite it.
 */
export type ParsedSource = { hash: string };

/**
 * cyrb53 over the dungeon's text, its config and the room pictures its rooms.json names. The config counts as its compact JSON: the dev
 * server hands a .json file back re-serialized, the desktop app as written. Tools outside the engine
 * may recompute it to check a parsed file is fresh, so a change here is a format change for them too.
 */
/**
 * Raised whenever the parser writes something new into the parsed lines (a new kind of line, a new
 * field), so every parsed file made by an older parser reads as stale and is regenerated once.
 */
export const PARSER_VERSION = 5;

/** Width and height of a picture, in its own pixels. */
export type PictureSize = { width: number; height: number };

/**
 * The room pictures a rooms.json names, each once, in a stable order. Their sizes are measured when
 * the content is parsed, so they are part of what a parsed file was built from.
 */
export function roomPicturesOf(roomsText: string | null | undefined): string[] {
  if (!roomsText) return [];
  try {
    const rooms = JSON.parse(roomsText);
    if (!Array.isArray(rooms)) return [];
    return [...new Set(rooms.map((room: any) => room?.image).filter((image: any): image is string => typeof image === 'string' && !!image))].sort();
  } catch {
    return [];
  }
}

export function sourceHash(raw: string, configText: string, roomPictures: string[] = []): string {
  let config = configText;
  try {
    config = JSON.stringify(JSON.parse(configText));
  } catch { /* not JSON (or empty): hashed as it is */ }
  // Appended only when there are room pictures, so a dungeon without any keeps the hash it had.
  const pictures = roomPictures.length ? `\u0000pictures:${roomPictures.join('\n')}` : '';
  return textHash(`${raw}\u0000${config}\u0000parser${PARSER_VERSION}${pictures}`);
}

/** A 53-bit hash of the text, in base 36 (11 characters at most). */
export function textHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * A dungeon layer's content_parsed.json (its `_config_` also carries each room picture's size): a `_config_` entry carrying its config (with the map size
 * of a non-text dungeon) and source hash, then the parsed lines.
 */
export function buildContentParsed(
  raw: string,
  config: Record<string, any>,
  mapSize: { width: number; height: number } | null,
  source: ParsedSource | null,
  pictureSizes: Record<string, PictureSize> = {},
): Record<string, any>[] {
  // `__meta` is editor-only authoring state and must not reach the runtime: a room header that
  // carried only its `__meta` would otherwise become a `^room` line with params.
  const lines = parseText(stripMeta(stripHighlights(raw)));
  const params = JSON.parse(JSON.stringify(config));
  delete params.dungeon_content;
  if (mapSize) {
    params.map_width = mapSize.width;
    params.map_height = mapSize.height;
  }
  // Each room picture's size, so the game lays a room out at once instead of measuring the picture
  // after it has loaded.
  if (Object.keys(pictureSizes).length) params.picture_sizes = pictureSizes;
  lines.unshift({ id: '_config_', params, ...(source ? { source } : {}) });
  return lines;
}
