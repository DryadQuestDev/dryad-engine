// ── Turn System Plugin Types ──

type TurnsService = {
    /** Current global turn number. */
    getTurn(): number;
    /**
     * Advance the clock by N turns (default 1): increments the counter, ticks limited
     * status durations on all characters, re-runs the discover scan, and fires `turn_advanced`.
     * Does nothing while the `freeze_timer` state is true.
     * @returns the new turn number (the current one while frozen)
     */
    advance(turns?: number): number;
    /**
     * The timeline a dungeon runs on: its `timeline` trait, else "main".
     * @param dungeonId defaults to the dungeon the player stands in
     */
    getTimeline(dungeonId?: string): string;
    /**
     * A timeline's world clock in whole turns: what `{timestamp}` stamps and `_turns_since`
     * counts on that timeline's flags. It passes only while the player is in the timeline, or
     * at the timeline's away rate (Timelines tab) while they are elsewhere.
     * @param timeline defaults to the timeline the player stands in
     */
    getTimelineTurn(timeline?: string): number;
};

/** A row of the Timelines tab (`plugins_data/turn_system/timelines`). */
type TimelineRow = {
    /** The timeline, as a dungeon's `timeline` trait picks it ("main" for dungeons without one). */
    id: string;
    /** Turns this timeline passes per turn the player spends in another timeline. 0 = it waits. */
    away_rate?: number;
    /** Authoring note, never shown in game. */
    description?: string;
};

// ── Service overloads (declaration merging) ──
interface Game {
    getService(id: 'turns'): TurnsService;
}

// ── Emitter overloads ──
interface GameEvents {
    /** Fired after the turn counter advances and limited status durations have ticked. */
    turn_advanced: (newTurn: number, turnsElapsed: number) => void;
}
