/// <reference path="./dtypes.d.ts" />

const { game } = window.engine;

import './components/WaitButton.mjs';

// ── State ──

// The global map-turn counter (saved).
game.registerState('turn', 0);

// While true the clock stands still (saved): nothing advances it — room entry, {turn}, the service,
// the Wait button — so no status ticks, no collectable regrows and turn_advanced never fires.
game.registerState('freeze_timer', false);

// The world clock of each timeline (saved): { [timeline]: turn }. A dungeon's `timeline` trait
// names its timeline, and a dungeon without one is on "main". A timeline missing here reads
// `turn`, so a save from before timelines needs nothing: main and `turn` agree until the player
// first spends time in another timeline.
game.registerState('timeline_turns', {});

// ── Emitter ──

// Emitter: turn_advanced
// Fired after the turn counter advances and limited status durations have ticked.
// Args: (newTurn: number, turnsElapsed: number)
game.registerEmitter('turn_advanced');

// ── Timelines ──

const MAIN = 'main';

/**
 * The Timelines tab, by id. The plugin's own data always carries "main", so the file exists
 * wherever the plugin is on; the guard only spares a broken install a thrown error per turn.
 * @returns {Map<string, TimelineRow>}
 */
function timelineRows() {
    try {
        return /** @type {Map<string, TimelineRow>} */ (game.getData('plugins_data/turn_system/timelines', true)) || new Map();
    } catch {
        return new Map();
    }
}

/**
 * @param {string|null|undefined} dungeonId
 * @returns {string} the dungeon's `timeline` trait, else "main"
 */
function timelineOf(dungeonId) {
    return (dungeonId && game.getDungeonConfig(dungeonId)?.traits?.timeline) || MAIN;
}

/**
 * The dungeon a flag belongs to, the way flags resolve: `dungeon2.visits` → dungeon2, a bare
 * `visits` → the dungeon whose content is playing.
 * @param {string} key
 */
function flagDungeon(key) {
    const dot = key.indexOf('.');
    return dot > 0 ? key.slice(0, dot) : game.getActiveDungeonId();
}

/**
 * Turns a timeline passes per turn the player spends in another one (Timelines tab). No row, or
 * a bad number, is 0: the timeline waits for the player.
 * @param {string} timeline
 */
function awayRate(timeline) {
    const rate = Number(timelineRows().get(timeline)?.away_rate);
    return Number.isFinite(rate) && rate > 0 ? rate : 0;
}

/**
 * @param {string} timeline
 * @returns {number} the timeline's world clock, fractions included
 */
function timelineTurn(timeline) {
    const stored = game.getState('timeline_turns')?.[timeline];
    return Number.isFinite(stored) ? stored : (game.getState('turn') || 0);
}

/**
 * Store a timeline's clock if it has none yet, at the current `turn`. From then on it moves
 * only by its own rules instead of reading the player's clock.
 * @param {string} timeline
 */
function pinTimeline(timeline) {
    const clocks = game.getState('timeline_turns') || {};
    if (Number.isFinite(clocks[timeline])) return;
    game.setState('timeline_turns', { ...clocks, [timeline]: game.getState('turn') || 0 });
}

/**
 * Move every timeline's clock for `turns` of the player's time: the timeline they stand in by
 * `turns`, every other one by its away rate. A timeline's collectables regrow by the whole
 * turns its clock crossed.
 * @param {number} turns
 * @param {number} turnBefore  the player's clock before this advance, the start of any timeline not stored yet
 */
function advanceTimelines(turns, turnBefore) {
    const clocks = { ...(game.getState('timeline_turns') || {}) };
    const here = timelineOf(game.getCurrentDungeonId());
    const timelines = new Set([MAIN, here, ...Object.keys(clocks), ...timelineRows().keys()]);
    for (const timeline of timelines) {
        const before = Number.isFinite(clocks[timeline]) ? clocks[timeline] : turnBefore;
        const step = timeline === here ? turns : turns * awayRate(timeline);
        // Rounded so fractional rates add up to whole turns (five 0.2 steps make exactly 1).
        const after = Math.round((before + step) * 1e6) / 1e6;
        clocks[timeline] = after;
        const whole = Math.floor(after) - Math.floor(before);
        if (whole > 0) game.tickCollectables(whole, (dungeonId) => timelineOf(dungeonId) === timeline);
    }
    game.setState('timeline_turns', clocks);
}

// ── Ticking ──

/**
 * Tick every character's limited statuses (duration > 0) by `turns`. Permanent (-1)
 * and passive (0) durations are untouched by the engine's tickDuration. Statuses with
 * `meta.stack_bleeding: N` also lose N stacks per turn (removed entirely at 0 stacks) —
 * stacks-as-timer statuses that decay with adventure time instead of a duration. For
 * party members, notify about statuses that fully expired.
 * @param {number} turns
 */
function tickStatuses(turns) {
    const party = new Set(game.getParty().map((c) => c.id));
    for (const character of game.getAllCharacters()) {
        // Snapshot first — ticking can remove a status, mutating the statuses map mid-loop.
        const before = character.getStatuses().map((s) => ({
            id: s.id,
            name: s.name || s.id,
            bleed: Number(s.meta?.stack_bleeding) || 0,
        }));
        for (const s of before) {
            character.tickStatusDuration(s.id, turns);
            if (s.bleed > 0) character.removeStatusStacks(s.id, s.bleed * turns);
        }

        if (!party.has(character.id)) continue;
        const remaining = new Set(character.getStatuses().map((s) => s.id));
        for (const s of before) {
            if (!remaining.has(s.id)) {
                game.showNotification(game.getLine('turn_status_expired', { status: s.name, name: character.getName() }));
            }
        }
    }
}

/**
 * Advance the clock: increment the turn counter, tick limited status durations on all
 * characters, move the timelines' world clocks (regrowing collectables), re-run the discover
 * scan (a status that just expired can change what the party spots), and fire
 * `turn_advanced`. Does nothing while `freeze_timer` is on.
 * @param {number} [turns]
 * @returns {number} the new turn number (the current one while frozen)
 */
function advance(turns = 1) {
    if (game.getState('freeze_timer')) return game.getState('turn') || 0;
    const amount = Math.max(1, Math.floor(Number(turns) || 1));
    const turnBefore = game.getState('turn') || 0;
    const newTurn = turnBefore + amount;
    game.setState('turn', newTurn);
    tickStatuses(amount);
    advanceTimelines(amount, turnBefore);
    game.scanDiscoverableEncounters();
    game.trigger('turn_advanced', newTurn, amount);
    return newTurn;
}

// ── Service ──

game.registerService('turns', {
    /** @returns {number} the current global turn number */
    getTurn: () => game.getState('turn') || 0,
    advance,
    /** @param {string} [dungeonId] defaults to the dungeon the player stands in */
    getTimeline: (dungeonId) => timelineOf(dungeonId ?? game.getCurrentDungeonId()),
    /** @param {string} [timeline] defaults to the timeline the player stands in */
    getTimelineTurn: (timeline) => Math.floor(timelineTurn(timeline ?? timelineOf(game.getCurrentDungeonId()))),
});

// ── Action ──

// {turn: 1} / {turn: 5} — advance the clock from scene text (e.g. resting passes time).
game.registerAction('turn', {
    help: 'Advance the clock by that many turns.',
    value: 'number',
    examples: ['{turn: 5}'],
    action: (/** @type {number} */ value) => {
        advance(value);
    },
});

// {timestamp: "last_rest"} — stamp the current turn of the flag's timeline into the flag (a dotted
// key stamps another dungeon's flag, on that dungeon's timeline). Pair it with _turns_since to make
// something come back after a wait.
game.registerAction('timestamp', {
    help: 'Stamp the current turn of the flag\'s timeline into the flag, for _turns_since; a dotted key stamps another dungeon\'s flag.',
    value: { ref: 'flag' },
    examples: ['{timestamp: "last_rest"}', '{timestamp: "dungeon2.last_rest"}'],
    action: (/** @type {string} */ value) => {
        const key = String(value).trim();
        if (!key) {
            console.error('[timestamp] expects a flag name');
            return;
        }
        const timeline = timelineOf(flagDungeon(key));
        pinTimeline(timeline);
        game.setFlag(key, Math.floor(timelineTurn(timeline)));
    },
});

// Condition: _turns_since(last_rest) — turns elapsed on the flag's timeline since that flag was
// stamped. A flag never stamped (0) counts as forever ago, so a `_turns_since(x) >= 5` wait gate
// starts open.
game.registerCondition('_turns_since', (/** @type {string} */ key) => {
    const name = String(key).trim();
    const stamp = Number(game.getFlag(name)) || 0;
    if (!stamp) return Number.MAX_SAFE_INTEGER;
    return Math.floor(timelineTurn(timelineOf(flagDungeon(name)))) - stamp;
}, { help: 'Turns passed on the flag\'s timeline since it was stamped; never stamped reads as forever.', args: [{ ref: 'flag' }], examples: ['_turns_since(last_rest) >= 5'] });

// ── Room movement ──

// Each room entry costs one turn, unless the game turned advance_on_room_enter off.
// `=== false`: a game with no config file keeps room entries ticking.
game.on('room_enter_after', () => {
    if (game.getData('plugins_data/turn_system/config_turns')?.advance_on_room_enter === false) return;
    advance(1);
});
