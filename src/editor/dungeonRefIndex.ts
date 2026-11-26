import type { Editor } from './editor';
import { Global } from '../global/global';
import { scenesByRoom } from '../utility/dungeonRef';

/**
 * What the dungeonRoom / dungeonScene fields offer: the game's dungeons, each dungeon's rooms (its
 * rooms.json) and each room's scenes (its content_parsed.json). A mod sees _core's and its own.
 * Read once per game and mod, and again after the editor next loads a tab.
 */
export class DungeonRefIndex {
  private key = '';
  private dungeonIds: Promise<string[]> | null = null;
  private rooms = new Map<string, Promise<string[]>>();
  private scenes = new Map<string, Promise<Map<string, string[]>>>();

  constructor(private readonly editor: Editor) {}

  clear(): void {
    this.dungeonIds = null;
    this.rooms.clear();
    this.scenes.clear();
  }

  getDungeonIds(): Promise<string[]> {
    this.sync();
    this.dungeonIds ??= this.loadDungeonIds();
    return this.dungeonIds;
  }

  getRooms(dungeonId: string): Promise<string[]> {
    this.sync();
    let rooms = this.rooms.get(dungeonId);
    if (!rooms) {
      rooms = this.loadRooms(dungeonId);
      this.rooms.set(dungeonId, rooms);
    }
    return rooms;
  }

  async getScenes(dungeonId: string, roomId: string): Promise<string[]> {
    this.sync();
    let byRoom = this.scenes.get(dungeonId);
    if (!byRoom) {
      byRoom = this.loadScenes(dungeonId);
      this.scenes.set(dungeonId, byRoom);
    }
    return (await byRoom).get(roomId) ?? [];
  }

  private sync(): void {
    const key = `${this.editor.selectedGame}/${this.layers().join('+')}`;
    if (key === this.key) return;
    this.clear();
    this.key = key;
  }

  private layers(): string[] {
    // A mod being created has no files yet, and the open mod is not part of it.
    const mod = this.editor.create === 'mod' ? null : this.editor.selectedMod;
    return mod && mod !== '_core' ? ['_core', mod] : ['_core'];
  }

  private async loadDungeonIds(): Promise<string[]> {
    const global = Global.getInstance();
    const ids = new Set<string>();
    for (const layer of this.layers()) {
      const dir = `games_files/${this.editor.selectedGame}/${layer}/dungeons`;
      try {
        if (await global.pathExists(dir)) for (const folder of await global.listFolders(dir)) ids.add(folder);
      } catch {
        // a layer without dungeons is fine
      }
    }
    return [...ids].sort();
  }

  private async read(layer: string, dungeonId: string, file: string): Promise<any> {
    const global = Global.getInstance();
    const path = `games_files/${this.editor.selectedGame}/${layer}/dungeons/${dungeonId}/${file}`;
    // pathExists first: a layer without the dungeon, or a dungeon without rooms.json, is normal.
    try {
      return (await global.pathExists(path)) ? await global.readJson(path) : null;
    } catch {
      return null;
    }
  }

  private async loadRooms(dungeonId: string): Promise<string[]> {
    const ids = new Set<string>();
    let type: string | undefined;
    for (const layer of this.layers()) {
      const [rooms, config] = await Promise.all([this.read(layer, dungeonId, 'rooms.json'), this.read(layer, dungeonId, 'config.json')]);
      if (Array.isArray(rooms)) {
        for (const room of rooms) if (room?.id !== undefined && room?.id !== null && room.id !== '') ids.add(String(room.id));
      }
      if (config?.dungeon_type) type = config.dungeon_type;
    }
    // A screen dungeon without rooms plays in one implicit room.
    if (!ids.size && type === 'screen') ids.add('main');
    return [...ids];
  }

  private async loadScenes(dungeonId: string): Promise<Map<string, string[]>> {
    const ids: string[] = [];
    for (const layer of this.layers()) {
      const lines = await this.read(layer, dungeonId, 'content_parsed.json');
      if (!Array.isArray(lines)) continue;
      for (const line of lines) if (typeof line?.id === 'string') ids.push(line.id);
    }
    return scenesByRoom(ids);
  }
}
