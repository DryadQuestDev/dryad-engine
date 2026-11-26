import type { DungeonLine, DungeonSystem } from "./dungeonSystem";
import type { Choice } from "../core/content/choice";
import type { Character } from "../core/character/character";
import type { ContentLink, ContentQuest } from "../../utility/contentLinks";
import { Game } from "../game";

/** A mark showing somewhere. `dim`: what carries it is in sight but locked (a greyed-out choice, a shut room). */
export type MarkHit = { id: string; dim: boolean };

/**
 * Why a mark shows, for the debug panel. `at` is the line that carries it: the paragraph or choice
 * with the quest action (`log`), the paragraph running the action a kind tracks (`action`), or the
 * choice with the mark of its own. `via` is where the way to
 * it starts (an encounter's choice, a room event). `opens` is set on a choice of a menu that only
 * opens the step that leads there: the id of that step.
 */
export type MarkReason = { id: string; dim: boolean; log?: string; action?: string; at: string; via?: string; opens?: string };

/**
 * Where a quest's next step is: the room, and what starts the step there. `event`: a room event, which
 * fires on entering the room. `encounter`: an encounter of the room (`room.encounter`), to select.
 * `character`: someone to talk to, in the room her `location` trait names. `log` is the quest log the
 * step leads to (`dungeon.quest.goal.log`).
 */
export type QuestStep = { dungeonId: string; roomId: string; kind: 'event' | 'encounter' | 'character'; id: string; log: string };

/** The kind the engine puts where content leads to a quest log that would start a quest the player does not have. */
export const QUEST_NEW_MARK = 'quest_new';
/** The kind the engine puts where content leads to a quest log that adds to a quest the player has. */
export const QUEST_MARK = 'quest';

type TalkEvent = { dungeonId: string; id: string; params: Record<string, any> };
type RoomEvent = { id: string; rooms: string[]; params: Record<string, any> };
type Position = { name: string; row: number; block: number; paragraph: number };
type DungeonIndex = {
  /** `~` choices by `room.scene.row`. */
  branches: Map<string, DungeonLine[]>;
  /** `>` choices by `room.scene.row.block.paragraph`. */
  inline: Map<string, DungeonLine[]>;
  anchors: Map<string, string>;
};
/**
 * How a walk reaches a line. `quiet`: it came through a choice or a scene header that carries a mark
 * of its own, which is the author's word for everything behind it, so no quest mark is added there.
 * `dim`: it came through a locked choice, so whatever it finds is in sight but locked.
 * `muted`: shallow kinds it no longer adds, because it went into a later menu that decides them.
 */
type Mode = { quiet: boolean; dim: boolean; muted?: ReadonlySet<string> };
/** A flag write: `{flag: "a = 1"}`, `"a += 1"`. */
type Write = { op: '=' | '+=' | '-='; value: number };
/**
 * One pass of a walk. `opened`: the flags the lines reached by the passes before can set, with the
 * values they write; a condition those values can make true is crossed as if it held, since the
 * conversation can open it by itself. `wrote`: what this pass's lines write.
 */
type Walk = {
  seen: Set<string>; opened: Map<string, Write[]>; wrote: Map<string, Write[]>;
  /** `dungeon:line` of choices the walk must not offer: the menu a choice on screen sits in, so a way back to it is not a way on. */
  block?: Set<string>;
  /** Asked by the debug panel: every mark found goes here with its reason, `via` being where the way started. */
  trace?: MarkReason[];
  /** `kind:dungeon:scene` already lit by an action this walk: a scene runs its action on many paragraphs, and one reason is enough. */
  lit?: Set<string>;
  /** Walked for a menu choice's own marks: a shallow kind is left to any later menu that decides it. */
  shallow?: boolean;
  /** `kind|dungeon:first choice` → whether that menu decides the kind, asked once per walk. */
  decides?: Map<string, boolean>;
  via?: string;
};

const OPEN: Mode = { quiet: false, dim: false };

// A conversation is small. A walk that grows past this has wandered into the story at large.
const WALK_LIMIT = 600;
// A question that opens the next one, that opens the next: each pass can cross one more such step.
const MAX_PASSES = 4;
// How far a `+=` / `-=` counter is followed when a condition asks for a value it has not reached.
const COUNTER_STEPS = 20;

/**
 * What the content leads to, read once from the parsed lines when the game loads: the room events,
 * the talk events of each character, which choices each paragraph offers, and which lines can lead
 * to a mark at all. Asked for the marks of a room, an encounter, a character or a choice, it walks
 * from where the player would start through every choice that is on offer right now, and reports
 * the marked choices and the quest logs not in the journal yet that it reaches.
 */
export class ContentGraph {
  private built = false;
  /** Some line can lead to a mark: a choice with a mark of its own, or a quest log while a quest kind is on. */
  private walks = false;
  private questsOn = false;
  private roomEvents = new Map<string, RoomEvent[]>();
  private talkEvents = new Map<string, TalkEvent[]>();
  /** Encounter id → its `!` choice lines, by dungeon. */
  private encounterChoices = new Map<string, Map<string, DungeonLine[]>>();
  /** Room id → the encounters written for it (with an `@` line or a choice), by dungeon. */
  private roomEncounters = new Map<string, Map<string, Set<string>>>();
  private indexes = new Map<string, DungeonIndex>();
  private choices = new Map<string, Choice>();
  /** `dungeon:line` → the quest logs the line adds, resolved to `dungeon.quest.goal.log`. */
  private quests = new Map<string, ContentQuest[]>();
  /** `dungeon:line` → the mark kinds the paragraph lights by running the action they track (a kind's `action`), each with that action. */
  private actionMarks = new Map<string, { id: string; action: string }[]>();
  /** The kinds that track an action, which a menu's choices show as they show the quest kinds. */
  private actionKinds = new Set<string>();
  /** Of those, the kinds a menu shows only on the last choice that decides them (a kind's `shallow`). */
  private shallowKinds = new Set<string>();
  /** `dungeon:line` of every line from which some mark can be reached, whatever the conditions: the walk goes nowhere else. */
  private reach = new Set<string>();
  /** `dungeon:line` → the flags the line sets (its text, or a choice's own `flag` action), keyed `dungeon.flag`. */
  private writes = new Map<string, Map<string, Write[]>>();
  /** Set while findQuestStep walks: quest logs count behind an author's own mark, under a `mark: false` log and with quest marks switched off. */
  private finding = false;

  constructor(private dungeonSystem: DungeonSystem) { }

  private get game() {
    return Game.getInstance();
  }

  /** Forget everything read so far: the lines changed (a dungeon was made or replaced by a script). */
  public reset(): void {
    this.built = false;
    this.walks = false;
    this.questsOn = false;
    this.roomEvents.clear();
    this.talkEvents.clear();
    this.encounterChoices.clear();
    this.roomEncounters.clear();
    this.indexes.clear();
    this.choices.clear();
    this.quests.clear();
    this.actionMarks.clear();
    this.actionKinds.clear();
    this.shallowKinds.clear();
    this.reach.clear();
    this.writes.clear();
  }

  /** One pass over every dungeon's lines. Cheap: it reads ids, header params and the parser's links, never text. */
  public build(): void {
    if (this.built) return;
    this.built = true;
    this.questsOn = [QUEST_NEW_MARK, QUEST_MARK].some((id) => {
      const kind = this.dungeonSystem.getMark(id);
      return !!kind && !kind.off;
    });
    // action name → the kinds that track it
    const tracked = new Map<string, string[]>();
    for (const kind of this.dungeonSystem.getMarks()) {
      const action = typeof kind.action === 'string' ? kind.action.trim() : '';
      if (!action || kind.off) continue;
      const list = tracked.get(action);
      if (list) list.push(kind.id); else tracked.set(action, [kind.id]);
      this.actionKinds.add(kind.id);
      if (kind.shallow) this.shallowKinds.add(kind.id);
    }
    let marked = false;
    const seeds: string[] = [];
    for (const [dungeonId, lines] of this.dungeonSystem.dungeonLines) {
      for (const [id, line] of lines) {
        const kind = id[0];
        const params = line.params && typeof line.params === 'object' ? line.params : null;
        if (kind === '!' || kind === '@') {
          const [roomId, encounter] = id.slice(1).split('.');
          if (encounter) {
            let rooms = this.roomEncounters.get(dungeonId);
            if (!rooms) this.roomEncounters.set(dungeonId, rooms = new Map());
            let set = rooms.get(roomId);
            if (!set) rooms.set(roomId, set = new Set());
            set.add(`${roomId}.${encounter}`);
          }
          if (kind === '!' && encounter) {
            let byEncounter = this.encounterChoices.get(dungeonId);
            if (!byEncounter) this.encounterChoices.set(dungeonId, byEncounter = new Map());
            const key = `${roomId}.${encounter}`;
            const list = byEncounter.get(key);
            if (list) list.push(line); else byEncounter.set(key, [line]);
          }
        }
        if (this.questsOn) {
          const logs = this.questLogs(dungeonId, line);
          if (logs.length) {
            this.quests.set(`${dungeonId}:${id}`, logs);
            seeds.push(`${dungeonId}:${id}`);
          }
        }
        if (tracked.size && kind === '#' && line.actions?.length) {
          const lit = line.actions.flatMap((action) => (tracked.get(action) ?? []).map((kindId) => ({ id: kindId, action })));
          if (lit.length) {
            this.actionMarks.set(`${dungeonId}:${id}`, lit);
            seeds.push(`${dungeonId}:${id}`);
          }
        }
        if (!params) continue;
        if (kind === '#' && id.endsWith('.1.1.1')) {
          if (params.talk) {
            const charId = String(params.talk);
            const list = this.talkEvents.get(charId);
            const talk = { dungeonId, id, params };
            if (list) list.push(talk); else this.talkEvents.set(charId, [talk]);
          } else if (params.if !== undefined || params.ifOr !== undefined) {
            const roomId = id.slice(1, id.indexOf('.'));
            const more = typeof params.rooms === 'string' ? params.rooms.split(',').map((room: string) => room.trim()).filter(Boolean) : [];
            const list = this.roomEvents.get(dungeonId);
            const event = { id, rooms: [roomId, ...more], params };
            if (list) list.push(event); else this.roomEvents.set(dungeonId, [event]);
          }
        } else if (typeof params.mark === 'string' && params.mark && (kind === '~' || kind === '>' || kind === '!')) {
          marked = true;
          seeds.push(`${dungeonId}:${id}`);
        }
      }
    }
    // Nothing anywhere leads to a mark: nothing will ever be walked, so nothing is connected.
    this.walks = marked || seeds.length > 0;
    if (!this.walks) return;
    for (const [dungeonId, lines] of this.dungeonSystem.dungeonLines) {
      const index: DungeonIndex = { branches: new Map(), inline: new Map(), anchors: new Map() };
      for (const [id, line] of lines) {
        const kind = id[0];
        if (kind === '~') {
          // ~room.scene.row.block
          const key = id.slice(1, id.lastIndexOf('.'));
          const list = index.branches.get(key);
          if (list) list.push(line); else index.branches.set(key, [line]);
        } else if (kind === '>') {
          // >room.scene.row.block.paragraph*n
          const key = id.slice(1, id.lastIndexOf('*'));
          const list = index.inline.get(key);
          if (list) list.push(line); else index.inline.set(key, [line]);
        } else if (kind === '#' && line.anchor) {
          if (!index.anchors.has(line.anchor)) index.anchors.set(line.anchor, id);
        }
      }
      this.indexes.set(dungeonId, index);
    }
    this.buildReach(seeds);
  }

  /** The quest logs a line adds: written in its text (`#`, `@`), or a choice's own `quest` action. */
  private questLogs(dungeonId: string, line: DungeonLine): ContentQuest[] {
    const logs: ContentQuest[] = [];
    for (const quest of line.quests ?? []) {
      const log = this.resolveLog(quest.log, dungeonId);
      if (log) logs.push({ ...quest, log });
    }
    const kind = line.id[0];
    const written = line.params && typeof line.params === 'object' ? line.params.quest : undefined;
    if (typeof written === 'string' && (kind === '!' || kind === '~' || kind === '>')) {
      for (const part of written.split(',')) {
        const log = this.resolveLog(part.trim().replace(/^\$/, ''), dungeonId);
        if (log) logs.push({ log });
      }
    }
    return logs;
  }

  /** `quest.goal.log` belongs to the dungeon whose content adds it, as the quest action reads it. */
  private resolveLog(log: string, dungeonId: string): string | null {
    const parts = log.split('.');
    if (parts.length === 3) return `${dungeonId}.${log}`;
    if (parts.length === 4) return log;
    return null;
  }

  /** Every line from which a seed can be reached, following each way the walk could go with every condition open. */
  private buildReach(seeds: string[]): void {
    const back = new Map<string, string[]>();
    const edge = (from: string, to: string) => {
      const list = back.get(to);
      if (list) list.push(from); else back.set(to, [from]);
    };
    for (const [dungeonId, lines] of this.dungeonSystem.dungeonLines) {
      const index = this.indexes.get(dungeonId)!;
      for (const [id, line] of lines) {
        const from = `${dungeonId}:${id}`;
        const kind = id[0];
        if (kind === '#') {
          const pos = this.position(id);
          if (!pos) continue;
          if (this.isIntro(line)) edge(from, `${dungeonId}:${this.repeatBlock(id)}`);
          for (const link of line.links ?? []) {
            const target = link.to ? this.resolve(link.to, dungeonId, id) : null;
            if (target) edge(from, `${target.dungeonId}:${target.id}`);
          }
          for (const choice of index.inline.get(`${pos.name}.${pos.row}.${pos.block}.${pos.paragraph}`) ?? []) edge(from, `${dungeonId}:${choice.id}`);
          const next = `#${pos.name}.${pos.row}.${pos.block}.${pos.paragraph + 1}`;
          if (lines.has(next)) {
            edge(from, `${dungeonId}:${next}`);
          } else {
            for (const choice of index.branches.get(`${pos.name}.${pos.row + 1}`) ?? []) edge(from, `${dungeonId}:${choice.id}`);
            edge(from, `${dungeonId}:#${pos.name}.${pos.row + 1}.1.1`);
          }
        } else if (kind === '!' || kind === '~' || kind === '>') {
          const target = this.choiceTarget(dungeonId, line);
          if (target) edge(from, `${target.dungeonId}:${target.id}`);
        }
      }
    }
    const stack = [...seeds];
    while (stack.length) {
      const key = stack.pop()!;
      if (this.reach.has(key)) continue;
      this.reach.add(key);
      for (const from of back.get(key) ?? []) if (!this.reach.has(from)) stack.push(from);
    }
  }

  // ── talk events ──

  /**
   * The talk event a click on this character plays: the first one, in the order they are written,
   * whose `if` holds and that has not played yet (or repeats). Null when none is waiting.
   */
  public waitingTalk(characterId: string): TalkEvent | null {
    this.build();
    for (const talk of this.talkEvents.get(characterId) ?? []) {
      if (this.isWaiting(talk.dungeonId, talk.id, talk.params)) return talk;
    }
    return null;
  }

  /** A scene that plays once by itself: its condition holds and it has not played, or it repeats. */
  private isWaiting(dungeonId: string, id: string, params: Record<string, any>): boolean {
    if (!params.repeat && this.dungeonSystem.dungeonDatas.value.get(dungeonId)?.isEventVisited(id)) return false;
    return this.dungeonSystem.inDungeon(dungeonId, () => this.game.logicSystem.performConditionalEvaluation(params));
  }

  // ── where a quest goes next ──

  /**
   * Where a quest's next step is right now: the first place whose content leads to a log of that quest
   * not in the journal yet, found by the same walk as the quest marks (the current dungeon first, then
   * the others, then the characters). An open way wins over a locked one. Unlike the marks it ignores an
   * author's own mark, a `mark: false` log and the switch that hides quest marks. Null when nothing
   * reachable leads there, or when the quest mark kinds are off for the game.
   * @param quest `dungeon_id.quest_id`
   */
  public findQuestStep(quest: string): QuestStep | null {
    this.build();
    if (!this.walks || !this.questsOn || !quest) return null;
    const prefix = `${quest}.`;
    const pick = (trace: MarkReason[]) => {
      const mine = trace.filter((reason) => reason.log?.startsWith(prefix));
      return mine.find((reason) => !reason.dim) ?? mine[0] ?? null;
    };
    this.finding = true;
    try {
      const current = this.dungeonSystem.currentDungeonId.value;
      const dungeons = [...this.dungeonSystem.dungeonLines.keys()].sort((a, b) => Number(b === current) - Number(a === current));
      for (const dungeonId of dungeons) {
        const rooms = new Set<string>([
          ...(this.roomEncounters.get(dungeonId)?.keys() ?? []),
          ...(this.roomEvents.get(dungeonId) ?? []).flatMap((event) => event.rooms),
        ]);
        for (const roomId of rooms) {
          const trace: MarkReason[] = [];
          this.roomOwnMarks(dungeonId, roomId, trace);
          for (const encounterId of this.roomEncounters.get(dungeonId)?.get(roomId) ?? []) this.encounterMarks(dungeonId, encounterId, trace);
          const hit = pick(trace);
          if (!hit) continue;
          const via = hit.via ?? hit.at;
          if (via[0] === '@' || via[0] === '!') {
            const [room, encounter] = via.slice(1).split('.');
            return { dungeonId, roomId: room, kind: 'encounter', id: `${room}.${encounter}`, log: hit.log! };
          }
          return { dungeonId, roomId, kind: 'event', id: via, log: hit.log! };
        }
      }
      const characterIds = new Set<string>(this.talkEvents.keys());
      if (this.game.characterSystem.traitsMap.has('dialogue')) {
        for (const character of this.game.characterSystem.characters.value.values()) if (character.getTrait('dialogue')) characterIds.add(character.id);
      }
      for (const id of characterIds) {
        const character = this.game.characterSystem.getCharacter(id);
        if (!character) continue;
        const trace: MarkReason[] = [];
        this.characterMarks(character, trace);
        const hit = pick(trace);
        if (!hit) continue;
        const where = this.dungeonSystem.getCharacterLocation(character);
        return { dungeonId: where?.dungeonId ?? '', roomId: where?.roomId ?? '', kind: 'character', id, log: hit.log! };
      }
      return null;
    } finally {
      this.finding = false;
    }
  }

  // ── marks ──

  /** The marks of a room's own: its waiting room events, and the choices of its `@description`. */
  public roomOwnMarks(dungeonId: string, roomId: string, trace?: MarkReason[]): MarkHit[] {
    this.build();
    return this.merge([...this.eventMarks(dungeonId, roomId, trace), ...this.encounterMarks(dungeonId, `${roomId}.description`, trace)]);
  }

  /** Everything marked in a room: its own marks and those of each of its encounters. */
  public roomMarks(dungeonId: string, roomId: string): MarkHit[] {
    this.build();
    const hits = this.eventMarks(dungeonId, roomId);
    for (const encounterId of this.roomEncounters.get(dungeonId)?.get(roomId) ?? []) hits.push(...this.encounterMarks(dungeonId, encounterId));
    return this.merge(hits);
  }

  /**
   * The marks of an encounter: the quest logs its text adds when it opens, the marked choices and
   * the quest logs its choices lead to. None while the encounter is not there (`if`, `discover`).
   */
  public encounterMarks(dungeonId: string, encounterId: string, trace?: MarkReason[]): MarkHit[] {
    this.build();
    if (!this.walks) return [];
    const lines = this.dungeonSystem.dungeonLines.get(dungeonId);
    const head = `@${encounterId}`;
    if (!this.isEncounterInSight(dungeonId, encounterId, lines?.get(head))) return [];
    const hits: MarkHit[] = [];
    this.explore((walk) => {
      walk.via = head;
      this.addQuests(dungeonId, head, hits, OPEN, walk);
      for (const line of this.encounterChoices.get(dungeonId)?.get(encounterId) ?? []) {
        walk.via = line.id;
        this.offer(dungeonId, line, hits, walk, OPEN);
      }
    }, trace);
    return this.merge(hits);
  }

  /** The waiting room events of a room: an event's own mark, or what an unmarked one leads to. */
  private eventMarks(dungeonId: string, roomId: string, trace?: MarkReason[]): MarkHit[] {
    const hits: MarkHit[] = [];
    for (const event of this.roomEvents.get(dungeonId) ?? []) {
      if (!event.rooms.includes(roomId)) continue;
      const own = event.params.mark;
      // only an event that can lead to a mark is worth evaluating
      if (!(typeof own === 'string' && own) && !this.reach.has(`${dungeonId}:${event.id}`)) continue;
      if (!this.isWaiting(dungeonId, event.id, event.params)) continue;
      if (typeof own === 'string' && own) {
        hits.push({ id: own, dim: false });
        trace?.push({ id: own, dim: false, at: event.id });
      } else if (own !== false) {
        this.explore((walk) => {
          walk.via = event.id;
          this.walk(dungeonId, event.id, hits, walk, OPEN);
        }, trace);
      }
    }
    return hits;
  }

  /**
   * The marks of a character: a waiting talk event's own mark, and the marked choices and quest logs
   * her talk event and her dialogue lead to.
   */
  public characterMarks(character: Character, trace?: MarkReason[]): MarkHit[] {
    this.build();
    const hits: MarkHit[] = [];
    const talks = (this.talkEvents.get(character.id) ?? []).filter((talk) => this.isWaiting(talk.dungeonId, talk.id, talk.params));
    for (const talk of talks) {
      const own = talk.params.mark;
      if (typeof own === 'string' && own) hits.push({ id: own, dim: false });
    }
    const dialogue = this.walks && this.game.characterSystem.traitsMap.has('dialogue') ? String(character.getTrait('dialogue') || '') : '';
    const start = dialogue ? this.resolve(dialogue, '', '') : null;
    if (this.walks) {
      this.explore((walk) => {
        for (const talk of talks) {
          const own = talk.params.mark;
          walk.via = talk.id;
          this.walk(talk.dungeonId, talk.id, hits, walk, { quiet: own !== undefined && own !== null && own !== '', dim: false });
        }
        if (start) { walk.via = start.id; this.walk(start.dungeonId, start.id, hits, walk, OPEN); }
      }, trace);
    }
    return this.merge(hits);
  }

  /**
   * What a choice on screen shows in front of it: its own mark (none once taken, for a kind that goes
   * when taken), or, with no mark of its own, the quest marks of what it leads to.
   */
  public choiceMarks(dungeonId: string, choiceId: string, trace?: MarkReason[]): MarkHit[] {
    this.build();
    const line = this.dungeonSystem.dungeonLines.get(dungeonId)?.get(choiceId);
    if (!line || !this.walks) return [];
    const own = line.params && typeof line.params === 'object' ? line.params.mark : undefined;
    if (own === false || (typeof own === 'string' && own)) {
      const hits: MarkHit[] = [];
      const reasons: MarkReason[] = [];
      this.explore((walk) => {
        walk.via = line.id;
        this.offer(dungeonId, line, hits, walk, OPEN);
      }, reasons);
      trace?.push(...reasons.filter((reason) => reason.id === own && reason.at === line.id));
      return this.merge(hits.filter((hit) => hit.id === own));
    }
    // A menu that every answer comes back to (a list of questions) would mark every answer, since
    // each leads back to the one that moves the quest. So each choice of the menu is walked without
    // its way back, and a choice that only opens the next step (it sets the flag another choice of
    // the menu waits on) takes that step's marks.
    const siblings = this.siblingsOf(dungeonId, line);
    const block = new Set(siblings.map((sibling) => `${dungeonId}:${sibling.id}`));
    // the kinds the engine puts by itself: the quest kinds, and those that track an action
    const isAuto = (hit: MarkHit) => hit.id === QUEST_NEW_MARK || hit.id === QUEST_MARK || this.actionKinds.has(hit.id);
    const found = new Map<string, MarkHit[]>();
    const why = new Map<string, MarkReason[]>();
    const writes = new Map<string, Map<string, Write[]>>();
    const all = new Map<string, Write[]>();
    for (const sibling of siblings) {
      const hits: MarkHit[] = [];
      const reasons: MarkReason[] = [];
      // where the choice leads, whether or not it is on offer now: a later step of the menu counts
      const opened = this.explore((walk) => {
        walk.block = block;
        walk.via = sibling.id;
        walk.shallow = this.shallowKinds.size > 0;
        this.record(dungeonId, sibling, walk);
        this.addQuests(dungeonId, sibling.id, hits, OPEN, walk);
        const params = sibling.params && typeof sibling.params === 'object' ? sibling.params : {};
        if (params.exit || params.enter || params.wip) return;
        const target = this.choiceTarget(dungeonId, sibling);
        if (target) this.walk(target.dungeonId, target.id, hits, walk, OPEN);
      }, trace ? reasons : undefined);
      writes.set(sibling.id, opened);
      for (const [flag, list] of opened) all.set(flag, [...(all.get(flag) ?? []), ...list]);
      const auto = hits.filter(isAuto);
      if (auto.length) {
        found.set(sibling.id, auto);
        why.set(sibling.id, reasons.filter(isAuto));
      }
    }
    // A mark goes on the choice that makes the difference: where two or more choices are on offer
    // and every one of them leads to the same kind (answers that all go on to the same step or
    // scene), it is no decision, and none of them carries it. A menu of one keeps its mark.
    const offered = siblings.filter((sibling) => this.stateOf(dungeonId, sibling).visible);
    const kinds = new Set([...found.values()].flat().map((hit) => hit.id));
    for (const kind of kinds) {
      const leads = (sibling: DungeonLine) => (found.get(sibling.id) ?? []).some((hit) => hit.id === kind);
      if (offered.length < 2 || !offered.every(leads)) continue;
      for (const sibling of siblings) {
        const kept = (found.get(sibling.id) ?? []).filter((hit) => hit.id !== kind);
        if (kept.length) found.set(sibling.id, kept); else found.delete(sibling.id);
        const reasons = (why.get(sibling.id) ?? []).filter((reason) => reason.id !== kind);
        if (reasons.length) why.set(sibling.id, reasons); else why.delete(sibling.id);
      }
    }
    for (let grew = true; grew && !found.has(line.id);) {
      grew = false;
      for (const sibling of siblings) {
        if (found.has(sibling.id)) continue;
        const wrote = writes.get(sibling.id)!;
        const opens = [...found].find(([id]) => {
          const step = siblings.find((other) => other.id === id)!;
          const params = step.params && typeof step.params === 'object' ? step.params : {};
          const state = this.stateOf(dungeonId, step);
          const isActive = state.visible;
          if (state.visible && state.available) return false;
          // the menu's answers together can open the step, and this one sets a flag the step waits on
          return this.canOpen(params, dungeonId, isActive, all) && [...this.failingFlags(params, dungeonId, isActive)].some((flag) => wrote.has(flag));
        });
        if (opens) {
          found.set(sibling.id, opens[1]);
          why.set(sibling.id, (why.get(opens[0]) ?? []).map((reason) => ({ ...reason, via: sibling.id, opens: opens[0] })));
          grew = true;
        }
      }
    }
    const dim = !this.stateOf(dungeonId, line).available;
    trace?.push(...(why.get(line.id) ?? []).map((reason) => ({ ...reason, dim: reason.dim || dim })));
    return this.merge((found.get(line.id) ?? []).map((hit) => ({ ...hit, dim: hit.dim || dim })));
  }

  /** The choices of the menu a choice sits in: a row's branches, a paragraph's inline choices, an encounter's choices. */
  private siblingsOf(dungeonId: string, line: DungeonLine): DungeonLine[] {
    const index = this.indexes.get(dungeonId);
    const kind = line.id[0];
    if (kind === '~') return index?.branches.get(line.id.slice(1, line.id.lastIndexOf('.'))) ?? [line];
    if (kind === '>') return index?.inline.get(line.id.slice(1, line.id.lastIndexOf('*'))) ?? [line];
    if (kind === '!') {
      const [room, encounter] = line.id.slice(1).split('.');
      return this.encounterChoices.get(dungeonId)?.get(`${room}.${encounter}`) ?? [line];
    }
    return [line];
  }

  /** Whether a choice is there and can be picked right now. */
  private stateOf(dungeonId: string, line: DungeonLine): { visible: boolean; available: boolean } {
    const choice = this.choiceOf(dungeonId, line);
    return this.dungeonSystem.inDungeon(dungeonId, () => {
      const visible = typeof choice.isVisible === 'boolean' ? choice.isVisible : choice.isVisible.value;
      return { visible, available: choice.isChoiceAvailable() };
    });
  }

  /**
   * Runs a walk in passes. Each pass may cross the conditions the flags written on the lines the
   * previous passes reached can make true: a question that only appears once another was asked is
   * still reachable from here. Stops once a pass finds no new write.
   */
  private explore(run: (walk: Walk) => void, trace?: MarkReason[]): Map<string, Write[]> {
    const opened = new Map<string, Write[]>();
    const start = trace?.length ?? 0;
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const walk: Walk = { seen: new Set(), opened: new Map(opened), wrote: new Map(), trace };
      run(walk);
      let grew = false;
      for (const [flag, list] of walk.wrote) {
        const known = opened.get(flag) ?? [];
        for (const write of list) {
          if (known.some((k) => k.op === write.op && k.value === write.value)) continue;
          known.push(write);
          grew = true;
        }
        opened.set(flag, known);
      }
      if (!grew) break;
    }
    if (trace) {
      // each pass walks the same ground again: keep one reason of each
      const keys = new Set<string>();
      const fresh = trace.splice(start).filter((reason) => {
        const key = `${reason.id}|${reason.log}|${reason.at}|${reason.via}|${reason.dim}`;
        if (keys.has(key)) return false;
        keys.add(key);
        return true;
      });
      trace.push(...fresh);
    }
    return opened;
  }

  /** The flags a line sets, read once: its text's `{flag}` actions, or a choice's own `flag` action. */
  private writesOf(dungeonId: string, line: DungeonLine): Map<string, Write[]> {
    const key = `${dungeonId}:${line.id}`;
    let found = this.writes.get(key);
    if (!found) {
      found = new Map();
      const specs = [...(line.flags ?? [])];
      const own = line.params && typeof line.params === 'object' ? line.params.flag : undefined;
      if (typeof own === 'string' && line.id[0] !== '#' && line.id[0] !== '@') specs.push(own);
      for (const spec of specs) {
        for (const { id, op, value } of this.game.logicSystem.parseOpsSpec(spec)) {
          const number = Number(value);
          if (!id || Number.isNaN(number)) continue;
          const flag = id.includes('.') ? id : `${dungeonId}.${id}`;
          const list = found.get(flag);
          if (list) list.push({ op, value: number }); else found.set(flag, [{ op, value: number }]);
        }
      }
      this.writes.set(key, found);
    }
    return found;
  }

  private record(dungeonId: string, line: DungeonLine, walk: Walk): void {
    for (const [flag, list] of this.writesOf(dungeonId, line)) {
      const known = walk.wrote.get(flag);
      if (known) known.push(...list); else walk.wrote.set(flag, [...list]);
    }
  }

  /**
   * Whether a condition that fails now can hold once the conversation has set the flags it writes:
   * every clause (or, for an …Or group, one clause) holds now or is met by a written value.
   */
  private canOpen(params: Record<string, any>, dungeonId: string, isActive: boolean, opened: Map<string, Write[]>): boolean {
    if (!opened.size) return false;
    const explanation = this.dungeonSystem.inDungeon(dungeonId, () => this.game.logicSystem.explainCondition(params, isActive));
    if (!explanation.groups.length) return false;
    return explanation.groups.every((group) => {
      const met = (clause: typeof group.clauses[number]) => clause.pass || !!clause.throws || this.writable(clause, dungeonId, opened);
      return group.mode === 'all' ? group.clauses.every(met) : group.clauses.some(met);
    });
  }

  /** The flags (`dungeon.flag`) read by the clauses of a condition that fail now. */
  private failingFlags(params: Record<string, any>, dungeonId: string, isActive: boolean): Set<string> {
    const flags = new Set<string>();
    const explanation = this.dungeonSystem.inDungeon(dungeonId, () => this.game.logicSystem.explainCondition(params, isActive));
    for (const group of explanation.groups) {
      for (const clause of group.clauses) {
        if (clause.pass || !clause.key || clause.key[0] === '_') continue;
        flags.add(clause.key.includes('.') ? clause.key : `${dungeonId}.${clause.key}`);
      }
    }
    return flags;
  }

  private writable(clause: { key: string | null; value: unknown; operator: string | null; expected: unknown }, dungeonId: string, opened: Map<string, Write[]>): boolean {
    const key = clause.key;
    if (!key || key[0] === '_') return false;
    const writes = opened.get(key.includes('.') ? key : `${dungeonId}.${key}`);
    if (!writes) return false;
    const current = Number(clause.value) || 0;
    const holds = (actual: number) => {
      switch (clause.operator) {
        case null: return !!actual;
        // eslint-disable-next-line eqeqeq
        case '=': case '==': return actual == clause.expected;
        // eslint-disable-next-line eqeqeq
        case '!=': return actual != clause.expected;
        case '>': return actual > Number(clause.expected);
        case '<': return actual < Number(clause.expected);
        case '>=': return actual >= Number(clause.expected);
        case '<=': return actual <= Number(clause.expected);
        default: return false;
      }
    };
    return writes.some((write) => {
      if (write.op === '=') return holds(write.value);
      const step = write.op === '+=' ? write.value : -write.value;
      for (let n = 1; step && n <= COUNTER_STEPS; n++) if (holds(current + step * n)) return true;
      return false;
    });
  }

  private merge(hits: MarkHit[]): MarkHit[] {
    return this.dungeonSystem.mergeMarks(hits);
  }

  private isEncounterInSight(dungeonId: string, encounterId: string, line: DungeonLine | undefined): boolean {
    const params = line?.params;
    if (!params || typeof params !== 'object') return true;
    if (params.discover && !this.dungeonSystem.isEncounterDiscovered(encounterId, dungeonId)) return false;
    return this.dungeonSystem.inDungeon(dungeonId, () => this.game.logicSystem.performConditionalEvaluation(params));
  }

  /** The real choice a line makes, built once: its `active`, and whatever requirements its actions add. */
  private choiceOf(dungeonId: string, line: DungeonLine): Choice {
    const key = `${dungeonId}:${line.id}`;
    let choice = this.choices.get(key);
    if (!choice) {
      const params = line.params && typeof line.params === 'object' ? JSON.parse(JSON.stringify(line.params)) : {};
      choice = this.game.logicSystem.createCustomChoice({ id: line.id, name: line.val, params });
      this.choices.set(key, choice);
    }
    return choice;
  }

  /** Where a choice leads: its `scene`/`choices` param, else an encounter choice's `#room.encounter~title` scene or a branch's own block. */
  private choiceTarget(dungeonId: string, line: DungeonLine): { dungeonId: string; id: string } | null {
    const params = line.params && typeof line.params === 'object' ? line.params : {};
    const written = params.scene ?? params.choices ?? params.choices_over;
    if (typeof written === 'string') return this.resolve(written, dungeonId, line.id);
    const lines = this.dungeonSystem.dungeonLines.get(dungeonId);
    let fallback: string | null = null;
    if (line.id[0] === '!') {
      // !room.encounter.title
      const [room, encounter, ...title] = line.id.slice(1).split('.');
      fallback = `#${room}.${encounter}~${title.join('.')}.1.1.1`;
    } else if (line.id[0] === '~') {
      fallback = `#${line.id.slice(1)}.1`;
    }
    return fallback && lines?.has(fallback) ? { dungeonId, id: fallback } : null;
  }

  /** Whether the player has picked this choice before. */
  private isTaken(dungeonId: string, choiceId: string): boolean {
    return !!this.dungeonSystem.dungeonDatas.value.get(dungeonId)?.visitedChoices.has(choiceId);
  }

  /**
   * A choice on offer: its own mark counts (dim when the choice is locked, gone once taken for a kind
   * that goes when taken), and the walk goes on to where it leads, quietly behind a mark of its own,
   * dimly behind a lock. A hidden choice is not there at all.
   */
  private offer(dungeonId: string, line: DungeonLine, hits: MarkHit[], walk: Walk, mode: Mode): void {
    const key = `${dungeonId}:${line.id}`;
    if (!this.reach.has(key) || walk.block?.has(key)) return;
    const state = this.stateOf(dungeonId, line);
    const params = line.params && typeof line.params === 'object' ? line.params : {};
    if (!state.visible && !this.canOpen(params, dungeonId, false, walk.opened)) return;
    const available = state.available || this.canOpen(params, dungeonId, true, walk.opened);
    if (available) this.record(dungeonId, line, walk);
    const next: Mode = { quiet: mode.quiet, dim: mode.dim || !available, muted: mode.muted };
    const own = params.mark;
    if (typeof own === 'string' && own) {
      if (!(this.dungeonSystem.getMark(own)?.until_taken && this.isTaken(dungeonId, line.id))) {
        hits.push({ id: own, dim: next.dim });
        walk.trace?.push({ id: own, dim: next.dim, at: line.id, via: walk.via });
      }
      next.quiet = true;
    } else if (own === false) {
      next.quiet = true;
    }
    this.addQuests(dungeonId, line.id, hits, next, walk);
    if (params.exit || params.enter || params.wip) return;
    const target = this.choiceTarget(dungeonId, line);
    if (target) this.walk(target.dungeonId, target.id, hits, walk, next);
  }

  /** The quest logs a line adds that the player does not have yet, as quest marks. */
  private addQuests(dungeonId: string, lineId: string, hits: MarkHit[], mode: Mode, walk: Walk): void {
    if (!this.finding && (mode.quiet || this.game.coreSystem.getState('disable_quest_marks'))) return;
    for (const quest of this.quests.get(`${dungeonId}:${lineId}`) ?? []) {
      if (!this.passes(quest, dungeonId, walk)) continue;
      const kind = this.questKind(quest.log, this.finding);
      if (kind) {
        hits.push({ id: kind, dim: mode.dim });
        walk.trace?.push({ id: kind, dim: mode.dim, log: quest.log, at: lineId, via: walk.via });
      }
    }
  }

  /**
   * For a menu choice's own marks: the shallow kinds the menu ahead decides are muted from here on,
   * since that menu's choices carry them. A menu decides a kind when some of the choices on offer
   * lead to it and some do not; one whose every choice leads there (a "tease her first?" inside the
   * scene) is passed through.
   */
  private muteDecided(dungeonId: string, choices: DungeonLine[], walk: Walk, mode: Mode): Mode {
    if (!walk.shallow || !choices.length) return mode;
    let muted: Set<string> | null = null;
    for (const kind of this.shallowKinds) {
      if (mode.muted?.has(kind) || !this.decides(dungeonId, choices, kind, walk)) continue;
      muted ??= new Set(mode.muted);
      muted.add(kind);
    }
    return muted ? { ...mode, muted } : mode;
  }

  /** Some choices of the menu on offer lead to the kind and some do not. Each choice is walked to any depth. */
  private decides(dungeonId: string, choices: DungeonLine[], kind: string, walk: Walk): boolean {
    walk.decides ??= new Map();
    const key = `${kind}|${dungeonId}:${choices[0].id}`;
    const known = walk.decides.get(key);
    if (known !== undefined) return known;
    let leads = 0;
    let not = 0;
    for (const choice of choices) {
      if (!this.stateOf(dungeonId, choice).visible) continue;
      const hits: MarkHit[] = [];
      this.offer(dungeonId, choice, hits, { seen: new Set(), opened: walk.opened, wrote: new Map(), block: walk.block }, OPEN);
      if (hits.some((hit) => hit.id === kind)) leads++; else not++;
      if (leads && not) break;
    }
    const answer = leads > 0 && not > 0;
    walk.decides.set(key, answer);
    return answer;
  }

  /**
   * The kinds a paragraph lights by running the action they track, while its scene has not been
   * played. Played means the scene's first paragraph has run, as for a room event, and the scene is
   * over: the one on screen is still being played, so the menus inside it keep the marks of what
   * lies further on in it.
   */
  private addActionMarks(dungeonId: string, lineId: string, hits: MarkHit[], mode: Mode, walk: Walk): void {
    if (mode.quiet) return;
    const lit = this.actionMarks.get(`${dungeonId}:${lineId}`);
    if (!lit) return;
    const pos = this.position(lineId);
    if (!pos) return;
    const current = this.dungeonSystem.currentSceneId.value;
    const playing = !!current && this.dungeonSystem.activeDungeonId.value === dungeonId && this.position(current)?.name === pos.name;
    if (!playing && this.dungeonSystem.dungeonDatas.value.get(dungeonId)?.isEventVisited(`#${pos.name}.1.1.1`)) return;
    walk.lit ??= new Set();
    for (const { id, action } of lit) {
      if (mode.muted?.has(id)) continue;
      const key = `${id}${mode.dim ? '~dim' : ''}:${dungeonId}:${pos.name}`;
      if (walk.lit.has(key)) continue;
      walk.lit.add(key);
      hits.push({ id, dim: mode.dim });
      walk.trace?.push({ id, dim: mode.dim, action, at: lineId, via: walk.via });
    }
  }

  /**
   * The mark a quest log earns: `quest_new` while its quest is not in the journal, `quest` while the
   * quest is open and lacks the log. None for a log the player has, a finished quest, a log written
   * `mark: false`, or a log the content does not define.
   */
  private questKind(log: string, ignoreDark = false): string | null {
    const [dungeonId, questId, goalId, logId] = log.split('.');
    const line = this.dungeonSystem.getQuestLine(dungeonId, questId, goalId, logId);
    if (!line || (!ignoreDark && line.params && typeof line.params === 'object' && line.params.mark === false)) return null;
    const quest = this.dungeonSystem.quests.value.get(`${dungeonId}.${questId}`);
    if (!quest) return QUEST_NEW_MARK;
    if (quest.goals.some((goal) => goal.id === goalId && goal.logs.includes(logId))) return null;
    return this.dungeonSystem.isQuestCompleted(quest) ? null : QUEST_MARK;
  }

  /** Follows the flow from one paragraph, crossing only what is open right now. */
  private walk(dungeonId: string, startId: string, hits: MarkHit[], walk: Walk, mode: Mode): void {
    const seen = walk.seen;
    const stack: { dungeonId: string; id: string; mode: Mode }[] = [{ dungeonId, id: startId, mode }];
    while (stack.length && seen.size < WALK_LIMIT) {
      const at = stack.pop()!;
      const node = `${at.dungeonId}:${at.id}`;
      if (!this.reach.has(node)) continue;
      const key = `${node}:${at.mode.quiet ? 1 : 0}${at.mode.dim ? 1 : 0}${at.mode.muted?.size ? ':' + [...at.mode.muted].sort().join(',') : ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const lines = this.dungeonSystem.dungeonLines.get(at.dungeonId);
      const line = lines?.get(at.id);
      const index = this.indexes.get(at.dungeonId);
      if (!lines || !line || !index) continue;
      const pos = this.position(at.id);
      if (!pos) continue;
      // {intro: true} plays block 2 once the scene has played
      if (this.isIntro(line) && this.dungeonSystem.dungeonDatas.value.get(at.dungeonId)?.isEventVisited(at.id)) {
        stack.push({ dungeonId: at.dungeonId, id: this.repeatBlock(at.id), mode: at.mode });
        continue;
      }

      this.addQuests(at.dungeonId, at.id, hits, at.mode, walk);
      this.addActionMarks(at.dungeonId, at.id, hits, at.mode, walk);
      this.record(at.dungeonId, line, walk);

      // what the paragraph's own text does: jump elsewhere, bring a menu up, or end the flow
      let leaves = false;
      for (const link of line.links ?? []) {
        if (!this.passes(link, at.dungeonId, walk)) continue;
        const unconditional = link.if === undefined && link.ifOr === undefined;
        if (link.kind === 'exit' || link.kind === 'enter') {
          if (unconditional) leaves = true;
          continue;
        }
        const target = link.to ? this.resolve(link.to, at.dungeonId, at.id) : null;
        if (target) stack.push({ ...target, mode: at.mode });
        if (unconditional && (link.kind === 'scene' || link.kind === 'redirect')) leaves = true;
      }

      // the menu the paragraph offers: its own `>` choices, and at the end of its block the next row's `~` branches
      const here = `${pos.name}.${pos.row}.${pos.block}.${pos.paragraph}`;
      const next = `#${pos.name}.${pos.row}.${pos.block}.${pos.paragraph + 1}`;
      const hasNext = lines.has(next);
      const inline = index.inline.get(here) ?? [];
      // {choices_over} puts another menu in place of the paragraph's own
      const replaced = (line.links ?? []).some((link) => link.kind === 'choices_over' && this.passes(link, at.dungeonId, walk));
      const branches = hasNext || replaced ? [] : index.branches.get(`${pos.name}.${pos.row + 1}`) ?? [];
      const menuMode = this.muteDecided(at.dungeonId, [...inline, ...branches], walk, at.mode);
      for (const choiceLine of inline) this.offer(at.dungeonId, choiceLine, hits, walk, menuMode);
      for (const choiceLine of branches) this.offer(at.dungeonId, choiceLine, hits, walk, menuMode);

      if (leaves || inline.length) continue;
      if (hasNext) stack.push({ dungeonId: at.dungeonId, id: next, mode: at.mode });
      else if (!branches.length) {
        const nextRow = `#${pos.name}.${pos.row + 1}.1.1`;
        if (lines.has(nextRow)) stack.push({ dungeonId: at.dungeonId, id: nextRow, mode: at.mode });
      }
    }
  }

  private isIntro(line: DungeonLine): boolean {
    return line.id.endsWith('.1.1.1') && !!line.params && typeof line.params === 'object' && !!line.params.intro;
  }

  /** The block an `{intro: true}` scene plays on a repeat visit. */
  private repeatBlock(id: string): string {
    return id.replace(/\.1\.1\.1$/, '.1.2.1');
  }

  /** An inline condition holds now, or the conversation can make it hold (`walk.opened`). */
  private passes(condition: Pick<ContentLink, 'if' | 'ifOr'>, dungeonId: string, walk: Walk): boolean {
    if (condition.if === undefined && condition.ifOr === undefined) return true;
    const params = { if: condition.if, ifOr: condition.ifOr };
    try {
      if (this.dungeonSystem.inDungeon(dungeonId, () => this.game.logicSystem.performConditionalEvaluation(params))) return true;
    } catch {
      // a condition that cannot be read from outside its scene: treated as open
      return true;
    }
    return this.canOpen(params, dungeonId, false, walk.opened);
  }

  /** `#room.scene.row.block.paragraph` taken apart. The scene name may hold dots of its own. */
  private position(id: string): Position | null {
    const parts = id.slice(1).split('.');
    if (parts.length < 5) return null;
    const [row, block, paragraph] = parts.slice(-3).map(Number);
    if ([row, block, paragraph].some(Number.isNaN)) return null;
    return { name: parts.slice(0, -3).join('.'), row, block, paragraph };
  }

  /**
   * Where a written scene reference leads, from a known paragraph or choice: the same forms the
   * `scene` action takes (a scene, room.scene, dungeon.room.scene, a full id, &anchor, next, shift: N).
   */
  private resolve(value: string, dungeonId: string, fromId: string): { dungeonId: string; id: string } | null {
    const text = value.trim();
    if (!text) return null;
    const from = fromId ? this.position('#' + fromId.slice(1).replace(/\*\d+$/, '')) : null;
    const lines = this.dungeonSystem.dungeonLines.get(dungeonId);
    if (text === 'next') {
      if (!from || !lines) return null;
      const candidates = [
        `#${from.name}.${from.row}.${from.block}.${from.paragraph + 1}`,
        `#${from.name}.${from.row}.${from.block + 1}.1`,
        `#${from.name}.${from.row + 1}.1.1`,
        `#${from.name}.${from.row + 2}.1.1`,
      ];
      const id = candidates.find((candidate) => lines.has(candidate));
      return id ? { dungeonId, id } : null;
    }
    if (text.startsWith('shift:')) {
      const shift = parseInt(text.slice(6));
      if (!from || Number.isNaN(shift)) return null;
      return { dungeonId, id: `#${from.name}.${from.row}.${from.block + shift}.1` };
    }
    const parts = text.split('.');
    if (text[0] === '&') {
      const targetDungeon = parts.length === 2 ? parts[0].slice(1) : dungeonId;
      const anchor = parts.length === 2 ? parts[1] : text.slice(1);
      const id = this.indexes.get(targetDungeon)?.anchors.get(anchor);
      return id ? { dungeonId: targetDungeon, id } : null;
    }
    const bare = parts.map((part, i) => i === 0 && part.startsWith('#') ? part.slice(1) : part);
    const fromRoom = fromId ? fromId.slice(1, fromId.indexOf('.')) : '';
    switch (bare.length) {
      case 1: return fromRoom ? { dungeonId, id: `#${fromRoom}.${bare[0]}.1.1.1` } : null;
      case 2: return { dungeonId, id: `#${bare[0]}.${bare[1]}.1.1.1` };
      case 3: return { dungeonId: bare[0], id: `#${bare[1]}.${bare[2]}.1.1.1` };
      case 5: return { dungeonId, id: '#' + bare.join('.') };
      case 6: return { dungeonId: bare[0], id: '#' + bare.slice(1).join('.') };
      default: return null;
    }
  }
}
