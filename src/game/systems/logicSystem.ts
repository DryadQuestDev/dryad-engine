import { jsonrepair } from "jsonrepair";
import { RESERVED_TEXT_TAGS, TEXT_COLORS, TEXT_EFFECTS, TEXT_EFFECT_NAME_REGEX } from "../../utility/textTags";
import { Choice } from "../core/content/choice";
import { Character } from "../core/character/character";
import { Game } from "../game";
import type { DungeonLine } from "./dungeonSystem";
import { computed, ComputedRef } from "vue";
import { gameLogger } from "../utils/logger";
import { reportDevProblem } from "../utils/devProblems";
import { devLogOn, devLogActionStart, devLogActionEnd } from "../utils/devLog";
import { Global } from "../../global/global";
import { normalizeAbilityEffects, sortEffectIds } from "../../utility/abilityEffects";

import { splitOps, splitParts, splitTargeted, type OpsSpecOp } from "../../utility/contentGrammar";
import { CHOICE_KEYS, type CallEntry, type ValueSpec } from "../../utility/contentVocabulary";
/** An `id <op> value` operator: set, add or subtract. */
export type { OpsSpecOp };
import { CustomChoiceObject } from "../../schemas/customChoiceSchema";
import { PoolDefinitionObject } from "../../schemas/poolDefinitionSchema";
import { PoolEntryObject } from "../../schemas/poolEntrySchema";

export type GateContext = { sceneId: string; dungeonId: string };

/** One clause of a condition, as the evaluator read it. */
export type ConditionClause = {
    /** As authored: `_property(trust) >= 2`. */
    text: string;
    /** The flag, `dungeon.flag` or `_condition(args)` it reads; null when the clause does not parse. */
    key: string | null;
    /** What the key read; undefined when reading it threw. */
    value: any;
    /** Null for a bare key, which holds while its value is set. */
    operator: string | null;
    /** The value compared against, typed as the comparison sees it. */
    expected: any;
    pass: boolean;
    /** Why the clause cannot be evaluated: it does not parse, names an unknown condition, or threw. */
    error?: string;
    /** Reading the key threw, so the real evaluation throws when it reaches this clause. */
    throws?: boolean;
    /** The real evaluation settles before this clause and never reads it. */
    skipped?: boolean;
};

/** One clause list of a condition: `all` must hold (`if`, `active`), or `any` (`ifOr`, `activeOr`). */
export type ConditionGroup = {
    key: string;
    mode: 'all' | 'any';
    source: string | boolean;
    pass: boolean;
    throws: boolean;
    clauses: ConditionClause[];
};

/** What explainCondition returns. `pass` is the real result; `throws` means the real evaluation throws instead. */
export type ConditionExplanation = {
    pass: boolean;
    throws: boolean;
    groups: ConditionGroup[];
};

export type ActionObject = {
    action?: Function;
    choiceModifier?: Function;
    onGameLoad?: boolean;
    eventDelayed?: boolean;
    /**
     * Moves the story (scene, enter, exit, battle…). Among a click's delayed actions these run
     * last, and wait while a window opened by one of the others holds the flow (holdFlow).
     */
    movesFlow?: boolean;
    /**
     * Runs before the paragraph renders and before ANY of its actions fire.
     * Return a scene id to abort the paragraph — its prose is never shown, its
     * sibling actions never run, and the reader jumps to that scene instead.
     * Return false/undefined to let the paragraph proceed normally.
     *
     * Gates only run in scene paragraphs. A gated action placed on a choice is
     * dispatched through `action` like any other and does not abort anything.
     */
    gate?: (value: any, ctx: GateContext) => string | false | null | undefined;
    /** One line the editor shows beside the action's name. */
    help?: string;
    /** What the value is; the editor checks and completes content from it. */
    value?: ValueSpec;
    /** Ways to write it, as content would (`{asset: "forest"}`); the editor shows them beside the help. */
    examples?: string[];
}

// Simplified type for createCustomChoice - only requires id, name, and action
export type CreateChoiceParams = {
    id: string;
    name?: string;
    /**
     * Locale key for an engine-authored label, resolved inside `nameComputed` instead of here.
     * Prefer it over a pre-resolved `name` for any choice that outlives the call that built it.
     */
    nameKey?: string;
    nameParams?: Record<string, string | number>;
    params?: string | Record<string, any>;
}

export type AspectRenderer = (input: {
    value: any;
    aspects: Record<string, any>;
    character: Character | undefined;
    ability: { meta?: Record<string, any>, effects?: Record<string, any> } | undefined;
}) => string;

export class LogicSystem {

    get game(): Game {
        return Game.getInstance();
    }

    // note: the reason why we cannot get rid of conditionRegistry and use placeholderRegistry for both conditions and placeholders is because placeholders return strings, while conditions return booleans/numbers
    conditionRegistry = new Map<string, Function>();

    placeholderRegistry = new Map<string, Function>();
    /** Help and arguments of registered conditions and placeholders, for tooling. */
    conditionInfo = new Map<string, CallEntry>();
    placeholderInfo = new Map<string, CallEntry>();
    public resolveContext: Record<string, any> = {};
    actionRegistry = new Map<string, ActionObject>(); // make it an object {func: Function}

    public customChoiceMap = new Map<string, CustomChoiceObject>();

    public aspectRendererRegistry = new Map<string, AspectRenderer>();

    public registerAspectRenderer(aspectId: string, fn: AspectRenderer): void {
        this.aspectRendererRegistry.set(aspectId, fn);
    }

    /** `[name]…[/name]` effect → the classes each wrapped letter carries. Seeded with the built-ins. */
    textEffectRegistry = new Map<string, string[]>(TEXT_EFFECTS.map(name => [name, [`fx-${name}`]]));

    /**
     * A game's own `[name]…[/name]` effect. Its letters carry `fx-<name>` — styled by the game's
     * CSS — plus the classes of every effect in `base`, so `('void', ['spooky'])` is the spooky
     * drift that a `.fx-void` rule recolours.
     */
    public registerTextEffect(name: string, base: string[] = []): void {
        const id = name.toLowerCase();
        if (!TEXT_EFFECT_NAME_REGEX.test(id) || RESERVED_TEXT_TAGS.includes(id) || (TEXT_EFFECTS as readonly string[]).includes(id)) {
            gameLogger.error(`Text effect "${name}" must be a new lowercase name, not a built-in tag`);
            return;
        }
        const classes: string[] = [];
        for (const baseName of base) {
            const baseClasses = this.textEffectRegistry.get(baseName.toLowerCase());
            if (!baseClasses) {
                gameLogger.error(`Text effect "${name}": unknown base effect "${baseName}"`);
                continue;
            }
            classes.push(...baseClasses);
        }
        classes.push(`fx-${id}`);
        if (this.textEffectRegistry.has(id)) {
            gameLogger.overwrite(`Text effect "${id}" already exists - overwriting`);
        }
        this.textEffectRegistry.set(id, classes);
    }

    /**
     * Parse a generic `id <op> value` specification into a typed list of ops.
     * Pure string parsing — no characters, stats, or game data are touched.
     * Plugins use this to avoid hand-rolling regex when they accept the
     * common `"id += 5, id2 = 3"` shorthand syntax. Reused internally by
     * `processCharAction` (with dotted ids), the `flag` and `property` actions.
     *
     * String form: comma-separated `"<id> <op> <value>"` where op is `=` (set),
     * `+=` (add) or `-=` (subtract). Whitespace around the operator is optional.
     * The id may contain dots (e.g. `alice.stat.brawn`). Returned `value` is the
     * trimmed string after the operator — consumers coerce as needed.
     *
     * Object form: `{ id: any }`. For numeric values, sign infers the op
     * (positive `+=`, negative `-=`, zero `=`) and `value` is the absolute
     * magnitude. For non-numeric values, op is `=` and the raw value passes
     * through.
     *
     * Invalid specs are logged and skipped.
     *
     * @example
     * logicSystem.parseOpsSpec("alice += 5, bob = 3");
     * // [{ id: 'alice', op: '+=', value: '5' }, { id: 'bob', op: '=', value: '3' }]
     * logicSystem.parseOpsSpec({ alice: 5, bob: -2 });
     * // [{ id: 'alice', op: '+=', value: 5 }, { id: 'bob', op: '-=', value: 2 }]
     */
    public parseOpsSpec(data: string | Record<string, any>): Array<{ id: string; op: OpsSpecOp; value: any }> {
        const out: Array<{ id: string; op: OpsSpecOp; value: any }> = [];
        if (typeof data === 'string') {
            for (const { spec, id, op, value } of splitOps(data)) {
                if (!id || !op || !value) {
                    gameLogger.error(`[parseOpsSpec] invalid spec: "${spec.text}". Use "id = value", "id += value" or "id -= value"`);
                    continue;
                }
                out.push({ id: id.text, op, value: value.text });
            }
        } else if (data && typeof data === 'object') {
            for (const [id, raw] of Object.entries(data)) {
                if (typeof raw === 'number') {
                    if (raw > 0) out.push({ id, op: '+=', value: raw });
                    else if (raw < 0) out.push({ id, op: '-=', value: Math.abs(raw) });
                    else out.push({ id, op: '=', value: 0 });
                } else {
                    out.push({ id, op: '=', value: raw });
                }
            }
        }
        return out;
    }

    /**
     * Parse a `targetId->item & item & ..., targetId->!item, ...` specification into
     * a typed list of per-target add/remove operations. Pure string parsing — no
     * characters, statuses, or game data are touched. Used by `status`, `skin`,
     * and `item_slot` content actions, and available to plugins authoring similar
     * `caster->X & Y, caster->!Z` sugar.
     *
     * Format: comma-separates per-target specs; each spec is `id->item & item`,
     * each item optionally prefixed with `!` to mark it for removal. Tokens with
     * no `->` are logged and skipped. An empty item list (e.g. `"alice->"`) is
     * skipped silently.
     *
     * @example
     * logicSystem.parseTargetedSpec("alice->buff1 & buff2, bob->!debuff");
     * // [
     * //   { characterId: 'alice', items: [{ name: 'buff1', remove: false }, { name: 'buff2', remove: false }] },
     * //   { characterId: 'bob', items: [{ name: 'debuff', remove: true }] },
     * // ]
     */
    public parseTargetedSpec(data: string): Array<{ characterId: string; items: Array<{ name: string; remove: boolean }> }> {
        const out: Array<{ characterId: string; items: Array<{ name: string; remove: boolean }> }> = [];
        if (typeof data !== 'string' || !data.trim()) return out;

        // Commas inside an item's parentheses (`poisoned(stacks = 2, duration = 3)`) stay with it.
        for (const { spec, target, items } of splitTargeted(data)) {
            if (!target) {
                gameLogger.error(`[parseTargetedSpec] missing '->' in spec: "${spec.text}"`);
                continue;
            }
            if (!target.text) {
                gameLogger.error(`[parseTargetedSpec] missing target id in spec: "${spec.text}"`);
                continue;
            }
            if (items.length === 0) continue;
            out.push({ characterId: target.text, items: items.map(i => ({ name: i.name.text, remove: i.remove })) });
        }
        return out;
    }

    public registerCondition(id: string, func: Function, info?: CallEntry) {
        let firstChar = id.charAt(0);

        if (firstChar !== '_') {
            throw new Error(`Error registering argument ${id}: You need to have _ prefix for arguments. E.G. _my_argument`);
        }

        let exists = this.conditionRegistry.has(id);
        if (exists) {
            gameLogger.overwrite(`Condition "${id}" already exists - overwriting`);
        }

        this.conditionRegistry.set(id, func);
        if (info) this.conditionInfo.set(id, info);
    }


    /**
     * Read one clause — `a==1`, `a=1`, a bare key, `_char(alice.attribute.sex) = female` — the way
     * the evaluator does, and say what it read. Never throws, logs or reports: the boolean path
     * does that from what this returns, so an explanation and the real result cannot disagree.
     */
    private _readCondition(condition: string): { clause: ConditionClause; log?: string; thrown?: { error: unknown } } {
        const clause: ConditionClause = { text: condition, key: null, value: undefined, operator: null, expected: undefined, pass: false };

        // Parse condition format: "key operator value"
        // Supported operators: ==, =, !=, >, <, >=, <=
        // Note: We check for == and >= before = to avoid matching = in ==, >=, etc.
        // Key can be: flag, dungeon.flag, _condition, or _condition(arg1, arg2)
        const match = condition.match(/^([a-zA-Z0-9_.]+(?:\([^)]*\))?)\s*(==|!=|>=|<=|>|<|=)\s*(.+)$/);

        // A bare key — `met_bob`, `town.gate_open`, `_has_key(rusty_key)` — is true when its value is set:
        // anything but 0, false, an empty string, null or undefined (a flag nobody set reads 0).
        const bare = !match && /^[a-zA-Z0-9_.]+(?:\([^)]*\))?$/.test(condition);

        if (!match && !bare) {
            clause.error = 'Invalid format';
            return { clause, log: `Invalid condition format: "${condition}". Use format like key==value or key=value without quotes` };
        }

        const key = match ? match[1].trim() : condition;
        clause.key = key;

        // Get the actual value from the flag/condition
        try {
            clause.value = this.getConditionValue(key);
        } catch (error) {
            clause.error = this._conditionReadError(key, error);
            clause.throws = true;
            return { clause, thrown: { error } };
        }

        if (!match) {
            const value = clause.value;
            clause.pass = Boolean(value) && value !== 'false' && value !== '0';
            return { clause };
        }

        const [, , operator, rawValue] = match;
        const actualValue = clause.value;
        const trimmedValue = rawValue.trim();

        // Parse the comparison value - try boolean, then number, then string
        let comparisonValue: any;
        let valueType: 'boolean' | 'number' | 'string';

        if (trimmedValue === 'true' || trimmedValue === 'false') {
            comparisonValue = trimmedValue === 'true';
            valueType = 'boolean';
        } else if (!isNaN(Number(trimmedValue))) {
            comparisonValue = Number(trimmedValue);
            valueType = 'number';
        } else {
            comparisonValue = trimmedValue;
            valueType = 'string';
        }
        clause.operator = operator;
        clause.expected = comparisonValue;

        if (valueType === 'string' && (operator === '>' || operator === '<' || operator === '>=' || operator === '<=')) {
            clause.error = `'${operator}' needs a number`;
            return { clause, log: `Operator "${operator}" not supported for string comparison in condition "${condition}"` };
        }

        // Perform comparison based on operator and type
        switch (operator) {
            case '=':
            case '==':
                clause.pass = actualValue == comparisonValue; // Use == for type coercion
                break;
            case '!=':
                clause.pass = actualValue != comparisonValue;
                break;
            case '>':
                clause.pass = Number(actualValue) > Number(comparisonValue);
                break;
            case '<':
                clause.pass = Number(actualValue) < Number(comparisonValue);
                break;
            case '>=':
                clause.pass = Number(actualValue) >= Number(comparisonValue);
                break;
            case '<=':
                clause.pass = Number(actualValue) <= Number(comparisonValue);
                break;
        }
        return { clause };
    }

    private _conditionReadError(key: string, error: unknown): string {
        const name = key.match(/^_[a-zA-Z0-9_]+/)?.[0];
        if (name && !this.conditionRegistry.has(name)) {
            return `Unknown condition '${name}'`;
        }
        return `Condition '${key}' failed: ${error instanceof Error ? error.message : String(error)}`;
    }

    /** Look-aheads (isLineSkipped) evaluate paragraphs that are not playing; their problems are reported when those play. */
    private devReportsMuted = 0;

    /**
     * Evaluate a single condition string like "a==1" or "a=1".
     * Supports custom conditions with parameters: "_char(alice.attribute.sex) = female"
     */
    private _evaluateSingleCondition(condition: string): boolean {
        const { clause, log, thrown } = this._readCondition(condition);
        if (log) {
            gameLogger.error(log);
        }
        if (thrown) {
            if (!this.devReportsMuted) {
                reportDevProblem('condition', clause.error!);
            }
            throw thrown.error;
        }
        return clause.pass;
    }

    /**
     * Private helper to split conditions by comma, respecting parentheses
     * e.g., "_item_on(alice, sword) = true, flag = 1" splits correctly
     */
    private _splitConditions(str: string): string[] {
        const parts: string[] = [];
        let current = '';
        let parenDepth = 0;

        for (const char of str) {
            if (char === '(') parenDepth++;
            else if (char === ')') parenDepth--;

            if (char === ',' && parenDepth === 0) {
                parts.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }
        if (current.trim()) parts.push(current.trim());
        return parts;
    }

    /**
     * Walk a clause list in order: `all` (the `if` / `active` keys) stops at the first clause that
     * fails, `any` (the …Or keys) at the first that holds. An empty `any` list fails.
     */
    private _walkConditions(conditions: string[], mode: 'all' | 'any', holds: (condition: string) => boolean): boolean {
        const settlesOn = mode === 'any';
        for (const condition of conditions) {
            if (holds(condition) === settlesOn) {
                return settlesOn;
            }
        }
        return !settlesOn;
    }

    /**
     * The clause groups a params object carries for visibility (`if`, `ifOr`) or availability
     * (`active`, `activeOr`). A primary that is neither a string nor a boolean, or an …Or that is
     * not a string, counts as absent.
     */
    private _conditionGroups(params: Record<string, any>, isActiveClause: boolean): Array<{ key: string; mode: 'all' | 'any'; source: string | boolean }> {
        const clauseKey = isActiveClause ? 'active' : 'if';
        const clauseOrKey = isActiveClause ? 'activeOr' : 'ifOr';
        const groups: Array<{ key: string; mode: 'all' | 'any'; source: string | boolean }> = [];
        const primaryClause = params[clauseKey];
        if (typeof primaryClause === 'string' || typeof primaryClause === 'boolean') {
            groups.push({ key: clauseKey, mode: 'all', source: primaryClause });
        }
        const orClause = params[clauseOrKey];
        if (typeof orClause === 'string') {
            groups.push({ key: clauseOrKey, mode: 'any', source: orClause });
        }
        return groups;
    }

    // ignore types
    public performConditionalEvaluation(params?: Record<string, any>, isActiveClause = false): boolean {
        if (params === undefined) {
            return true;
        }

        // Every group is evaluated, so one that throws still throws after another has failed.
        let passes = true;
        for (const group of this._conditionGroups(params, isActiveClause)) {
            const groupPasses = typeof group.source === 'boolean'
                ? group.source
                : this._walkConditions(this._splitConditions(group.source), group.mode, condition => this._evaluateSingleCondition(condition));
            passes = groupPasses && passes;
        }
        return passes;
    }

    /**
     * Dev tooling: why a condition holds, clause by clause, read by the same code as the real
     * evaluation. Takes an `if`-style expression (`"a == 1, _x(y) > 2"`, every clause must hold),
     * or params whose `if` and `ifOr` groups — `active` and `activeOr` with isActiveClause — combine
     * as they do in play. Every clause is read, including those the real evaluation stops before
     * (marked `skipped`). Never logs, reports or throws: a clause that would throw sets `throws`.
     */
    public explainCondition(expression?: string | boolean | Record<string, any>, isActiveClause = false): ConditionExplanation {
        const params = typeof expression === 'string' || typeof expression === 'boolean'
            ? { [isActiveClause ? 'active' : 'if']: expression }
            : expression;
        const explanation: ConditionExplanation = { pass: true, throws: false, groups: [] };
        if (!params) {
            return explanation;
        }

        for (const { key, mode, source } of this._conditionGroups(params, isActiveClause)) {
            const group: ConditionGroup = { key, mode, source, pass: source === true, throws: false, clauses: [] };
            if (typeof source === 'boolean') {
                group.clauses.push({ text: String(source), key: null, value: source, operator: null, expected: undefined, pass: source });
            } else {
                const conditions = this._splitConditions(source);
                group.clauses = conditions.map(condition => this._readCondition(condition).clause);
                let reached = 0;
                try {
                    group.pass = this._walkConditions(conditions, mode, () => {
                        const clause = group.clauses[reached++];
                        if (clause.throws) {
                            throw clause;
                        }
                        return clause.pass;
                    });
                } catch {
                    group.pass = false;
                    group.throws = true;
                }
                group.clauses.forEach((clause, i) => {
                    if (i >= reached) clause.skipped = true;
                });
            }
            explanation.pass = group.pass && explanation.pass;
            explanation.throws = group.throws || explanation.throws;
            explanation.groups.push(group);
        }
        if (explanation.throws) {
            explanation.pass = false;
        }
        return explanation;
    }

    // ignore types
    public buildComputed(params?: Record<string, any>, isActive = false): ComputedRef<boolean> {
        return computed(() => this.performConditionalEvaluation(params, isActive));
    }


    // ignore types
    public getConditionValue(id: string): any {
        let firstChar = id.charAt(0);

        if (firstChar === '_') {
            // Parse function syntax: _name or _name(arg1, arg2)
            const funcMatch = id.match(/^(_[a-zA-Z0-9_]+)(?:\(([^)]*)\))?$/);
            if (!funcMatch) {
                throw new Error(`Invalid condition format: ${id}`);
            }

            const conditionName = funcMatch[1];
            const argsString = funcMatch[2] || '';

            // Split args by comma, trimming whitespace
            const args = argsString ? argsString.split(',').map(a => a.trim()) : [];

            let conditionFunc = this.conditionRegistry.get(conditionName);
            if (!conditionFunc) {
                throw new Error(`Condition ${conditionName} not found`);
            }

            return conditionFunc(...args);
        }

        return this.game.dungeonSystem.getFlag(id);
    }


    // Action Registry
    public registerAction(id: string, actionObject: ActionObject) {
        if (!actionObject.action) {
            actionObject.action = () => { };
        }

        if (!actionObject.choiceModifier) {
            actionObject.choiceModifier = () => { };
        }


        let exists = this.actionRegistry.has(id);
        if (exists) {
            gameLogger.overwrite(`Action "${id}" already exists - overwriting`);
        }

        this.actionRegistry.set(id, actionObject);
    }

    // if params is an array, it will be executed for each item
    // Returns false when a `flow_advance_before` listener held the delayed actions back.
    public resolveActions(params: Record<string, any> | string, skipDelayed: boolean = false): boolean {

        if (typeof params === 'string') {
            params = JSON.parse(this.fixJson(params)) as Record<string, any>;
        }

        // Data-only choice params: read off the Choice, never dispatched as actions.
        let skip = Object.keys(CHOICE_KEYS);
        // {choices: "&hub", ignore_replay: true} — a menu or jump that leads back into play is not
        // taken in a gallery replay, so the replay ends with the scene instead of wandering on.
        if (params.ignore_replay && this.game.coreSystem.getState('replay_mode')) {
            skip = [...skip, "choices", "choices_over", "scene"];
        }
        // Delayed actions move the flow (enter, scene, exit, battle, loot…). They run after every
        // other key whatever the authored order, so `{enter: "19", flag: "x = 1"}` sets the flag
        // before room 19's events read it — the same order a paragraph gives them.
        const delayed: [string, any][] = [];
        for (let param of Object.keys(params)) {
            if (skip.includes(param)) {
                continue;
            }
            //console.log('param', param);
            let actionObject = this.actionRegistry.get(param);
            if (!actionObject) {
                gameLogger.error(`Action ${param} is not registered.`);
                reportDevProblem('action', `Unknown action '${param}'`);
                continue;
            }

            if (actionObject.eventDelayed) {
                if (!skipDelayed) delayed.push([param, actionObject]);
                continue;
            }
            this.dispatchAction(actionObject, params[param], param);
        }
        if (!delayed.length) {
            return true;
        }
        const delayedParams: Record<string, any> = {};
        for (const [param] of delayed) {
            delayedParams[param] = params[param];
        }
        if (!this.game.trigger('flow_advance_before', delayedParams)) {
            return false;
        }
        // The moves go last: an action that opens a window ({xp}'s rewards, {loot}) holds the flow,
        // and the paragraph's own {scene}/{enter} then waits for that window instead of playing
        // under its mask.
        const moves = delayed.filter(([, actionObject]) => actionObject.movesFlow);
        const dungeon = this.game.dungeonSystem;
        const batch = dungeon.beginFlowBatch();
        try {
            for (const [param, actionObject] of delayed) {
                if (!actionObject.movesFlow) this.dispatchAction(actionObject, params[param], param);
            }
        } finally {
            dungeon.endFlowBatch(batch);
        }
        if (batch.held && !batch.released) {
            const held: Record<string, any> = {};
            for (const [param] of moves) {
                held[param] = params[param];
            }
            dungeon.flowHold = { fromSceneId: dungeon.currentSceneId.value, actions: held };
            return true;
        }
        for (const [param, actionObject] of moves) {
            this.dispatchAction(actionObject, params[param], param);
        }
        // A window that closed before this click finished (a locked chest) asked to go on.
        if (batch.released && !moves.length) {
            dungeon.nextScene(batch.instant);
        }
        return true;
    }

    /** Run held moves straight away: they already passed flow_advance_before when they were clicked. */
    public dispatchHeldActions(params: Record<string, any>): void {
        for (const param of Object.keys(params)) {
            const actionObject = this.actionRegistry.get(param);
            if (actionObject) this.dispatchAction(actionObject, params[param], param);
        }
    }

    private dispatchAction(actionObject: any, value: any, key: string) {
        const devMark = devLogOn ? devLogActionStart(key, value) : null;
        if (Array.isArray(value)) {
            for (let item of value) {
                actionObject.action?.(item);
            }
        } else {
            actionObject.action?.(value);
        }
        if (devMark) devLogActionEnd(devMark);
    }

    /**
     * Run the gates among these actions, if any. The first gate to return a scene id
     * wins: the caller must abandon the paragraph and play that scene instead.
     * Returns null when nothing gates and the paragraph should proceed normally.
     */
    public runGates(params: Record<string, any>, ctx: GateContext): string | null {
        for (let param of Object.keys(params)) {
            let gate = this.actionRegistry.get(param)?.gate;
            if (!gate) {
                continue;
            }
            // A repeated action arrives as an array (see resolveTextActions) — gate each
            // value in turn, exactly as resolveActions dispatches them.
            const values = Array.isArray(params[param]) ? params[param] : [params[param]];
            for (const value of values) {
                let target = gate(value, ctx);
                if (target) {
                    gameLogger.info(`[gate] "${param}" aborted ${ctx.sceneId} -> ${target}`);
                    return target;
                }
            }
        }
        return null;
    }

    public getDelayedActions(params: Record<string, any>): Record<string, any> {
        let filteredParams: Record<string, any> = {};
        for (let param of Object.keys(params)) {
            let actionObject = this.actionRegistry.get(param);
            if (!actionObject) {
                continue;
            }
            if (!actionObject.eventDelayed) {
                continue;
            }
            filteredParams[param] = params[param];
        }
        return filteredParams;
    }

    public getReloadActions(params: Record<string, any>): Record<string, any> {
        let filteredParams: Record<string, any> = {};
        for (let param of Object.keys(params)) {
            let actionObject = this.actionRegistry.get(param);
            if (!actionObject) {
                continue;
            }
            if (!actionObject.onGameLoad) {
                continue;
            }
            filteredParams[param] = params[param];
        }
        return filteredParams;
    }


    public registerPlaceholder(id: string, func: Function, info?: CallEntry) {
        let exists = this.placeholderRegistry.has(id);
        if (exists) {
            gameLogger.overwrite(`Placeholder "${id}" already exists - overwriting`);
        }
        this.placeholderRegistry.set(id, func);
        if (info) this.placeholderInfo.set(id, info);
    }


    // takes: my_placeholder(arg1, arg2)
    private resolvePlaceholder(value: string): string {
        // Parse function syntax: name or name(arg1, arg2)
        const funcMatch = value.match(/^([a-zA-Z0-9_'’\-]+)(?:\(([^)]*)\))?$/);
        if (!funcMatch) {
            throw new Error(`Invalid placeholder format: ${value}`);
        }

        // Prose is written with curly apostrophes, placeholders are registered with
        // straight ones — normalize so |i’m| finds the "i'm" registration.
        const placeholderId = funcMatch[1].replace(/’/g, "'");
        const argsString = funcMatch[2] || '';

        let placeholder = this.placeholderRegistry.get(placeholderId);
        if (!placeholder) {
            throw new Error(`Placeholder ${placeholderId} is not registered.`);
        }

        // Split args by comma, trimming whitespace
        const args = argsString ? argsString.split(',').map(a => a.trim()) : [];

        return placeholder(...args);
    }




    public resolveString(input: string, noExecuteActions: boolean = false, context?: Record<string, any>): { output: string, actions: Record<string, any> } {
        const prevContext = this.resolveContext;
        if (context) this.resolveContext = context;

        // todo: [code]some content with actions, placeholders etc that should be ignored in the resolvers[/code]
        // a line with no text (an `@description` not written yet) parses with no val at all
        let output = this.resolveCode(input ?? '');

        // if{} — hoisted to run first so unreachable branches (and their [[!id]] discover-on-encounter
        // tokens, side-effecting actions, etc.) are dropped before any other stage processes them.
        // Trade-off: conditions cannot use |placeholder| substitution (they can use flags and registered _conditions).
        output = this.ifLogic(output);

        // [[record_id]] / [[!record_id]] / [[id>label]]
        output = this.resolveLoreLinks(output);

        // |placeholder|
        output = this.resolveTextPlaceholders(output);

        // |@slot|
        output = this.resolveNarrativeSlots(output);

        // |$template|
        output = this.resolveTemplate(output);


        // resolve actions (check for delayed actions)
        let { resultString, resultActions } = this.resolveTextActions(output, noExecuteActions);
        output = resultString;

        // [w] [p] [nw] [fast] [cps]…[/cps] — pacing markers for the typing animation
        output = this.resolveTextTags(output);

        // bold * and italic **
        output = this.resolveTextStyles(output);

        // [shake]…[/shake] and the other per-character effects
        output = this.resolveTextEffects(output);

        this.resolveContext = prevContext;
        return { output: output, actions: resultActions };
    }

    /**
     * Resolve a choice label. Same pipeline as resolveString minus the two stages
     * that have side effects: resolveTextActions (would dispatch actions) and
     * resolveLoreLinks (`[[!id]]` discovers the record on sight). Labels live in a
     * `computed` that re-evaluates on every render, so anything with a side effect
     * would fire over and over.
     *
     * Returns HTML — resolveTextStyles emits <strong>/<em> — so render it with v-html.
     */
    public resolveLabel(input: string): string {
        if (!input) return "";
        let output = this.resolveCode(input);
        output = this.ifLogic(output);
        output = this.resolveTextPlaceholders(output);
        output = this.resolveNarrativeSlots(output);
        output = this.resolveTemplate(output);
        output = this.resolveTextTags(output);
        output = this.resolveTextStyles(output);
        output = this.resolveTextEffects(output);
        return output;
    }

    /**
     * Text effects — `[shake]…[/shake]`, `[rainbow]…[/rainbow]` and friends. Every visible character
     * inside becomes `<span class='fx-char fx-shake' style='--i:N'>c</span>`, N counting from the
     * outermost opening tag, so the CSS keyframes can stagger per letter. Effects nest (the span
     * carries every active class); HTML tags, entities and whitespace pass through unwrapped.
     * An `<img>` or an empty element (an inline icon) is a glyph: it is wrapped like a letter and
     * moves with the run. Pacing markers are empty spans too, but they stay bare.
     *
     * Runs last: it must see the `<b>`/`<i>` that resolveTextStyles emits rather than the `**`
     * markers, and the typing animation still types the wrapped letters one by one because each
     * span holds a single-character text node.
     */
    private resolveTextEffects(text: string): string {
        const names = [...this.textEffectRegistry.keys()].join('|');
        if (!new RegExp(`\\[(?:${names})\\]`, 'i').test(text)) return text;

        const tokenRegex = new RegExp(`\\[(\\/?)(${names})\\]|<img\\b[^>]*>|<(\\w+)\\b[^>]*><\\/\\3>|<[^>]+>|&[#\\w]+;|[\\s\\S]`, 'giu');
        const active: string[] = [];
        let index = 0;
        let output = '';
        // A word's letters share one nowrap .fx-word: they are inline-blocks, and the browser would
        // otherwise wrap a line between any two of them, mid-word.
        let inWord = false;
        const closeWord = () => {
            if (inWord) output += '</span>';
            inWord = false;
        };
        for (const match of text.matchAll(tokenRegex)) {
            const [token, slash, name, emptyElement] = match;
            if (name) {
                const effect = name.toLowerCase();
                if (slash) {
                    const at = active.lastIndexOf(effect);
                    if (at >= 0) active.splice(at, 1);
                } else {
                    if (!active.length) index = 0;
                    active.push(effect);
                }
                continue;
            }
            const glyph = (emptyElement !== undefined || /^<img\b/i.test(token)) && !token.includes('text-tag');
            if (!active.length || (token.startsWith('<') && !glyph) || /^\s$/u.test(token)) {
                closeWord();
                output += token;
                continue;
            }
            if (!inWord) output += "<span class='fx-word'>";
            inWord = true;
            const classes = [...new Set(active.flatMap(effect => this.textEffectRegistry.get(effect) || []))].join(' ');
            output += `<span class='fx-char ${classes}' style='--i:${index++}'>${token}</span>`;
        }
        closeWord();
        return output;
    }

    /**
     * Pacing tags — the text-tag family that shares `[br]`'s square-bracket syntax. Each becomes an
     * empty marker `<span class='text-tag' data-tag=…>` that survives into the rendered HTML, which
     * is what lets the typing animation (useTypingAnimation) act on it at the exact spot the author
     * put it. A `{…}` action could never carry this: resolveTextActions cuts the block out of the
     * line and drops its position.
     *
     *   [w]            wait for a click, then keep typing
     *   [w=0.5]        wait 0.5 s, then keep typing
     *   [p] / [p=1]    like [w], followed by a line break
     *   [nw] / [nw=1]  no wait: advance to the next paragraph when the typing ends (after N seconds)
     *   [fast]         everything before the tag appears at once
     *   [cps=30]…[/cps]  type the wrapped text at 30 characters per second
     *   [cps=*2]…[/cps]  …at twice the current speed
     *   [color=red]…[/color], [size=1.2]…[/size]  inline styling without raw HTML
     *   [green]…[/green], [red], [gold]…  named colours, a `.text-<name>` class a game can retune
     *
     * Runs after every stage that can produce text (placeholders, templates, slots) so a tag inside
     * a `|$template|` works, and after resolveCode so a tag inside [code]…[/code] stays literal.
     */
    private resolveTextTags(text: string): string {
        let output = text.replace(/\[(w|p|nw)(?:=(\d*\.?\d+))?\]/gi, (_m, tag: string, secs?: string) => {
            const kind = tag.toLowerCase();
            const value = secs !== undefined ? ` data-value='${secs}'` : '';
            const span = `<span class='text-tag' data-tag='${kind === 'p' ? 'w' : kind}'${value}></span>`;
            return kind === 'p' ? span + '<br>' : span;
        });
        output = output.replace(/\[fast\]/gi, "<span class='text-tag' data-tag='fast'></span>");
        // The multiplier's `*` is written as an entity: resolveTextStyles runs next and would read a
        // literal `*` inside the attribute as an italic marker. getAttribute() decodes it back.
        output = output.replace(/\[cps=(\*?)(\d*\.?\d+)\]/gi, (_m, star: string, num: string) =>
            `<span class='text-tag' data-tag='cps' data-value='${star ? '&#42;' : ''}${num}'>`);
        output = output.replace(/\[\/cps\]/gi, '</span>');
        // [color=#c8a2ff]…[/color] — any CSS color. [size=1.2]…[/size] — em by default; px/rem/% pass through.
        output = output.replace(/\[color=([^\]\s'"<>]+)\]/gi, "<span style='color:$1'>");
        output = output.replace(/\[\/color\]/gi, '</span>');
        output = output.replace(/\[size=(\d*\.?\d+)(px|em|rem|%)?\]/gi, (_m, num: string, unit?: string) =>
            `<span style='font-size:${num}${unit || 'em'}'>`);
        output = output.replace(/\[\/size\]/gi, '</span>');
        const colors = TEXT_COLORS.join('|');
        output = output.replace(new RegExp(`\\[(${colors})\\]`, 'gi'), (_m, name: string) => `<span class='text-${name.toLowerCase()}'>`);
        output = output.replace(new RegExp(`\\[\\/(?:${colors})\\]`, 'gi'), '</span>');
        return output;
    }

    private resolveCode(text: string): string {
        const codeRegex = /\[code\]([\s\S]*?)\[\/code\]/g;
        return text.replace(codeRegex, (match, codeContent) => {
            // To prevent other resolvers from interpreting special characters
            // inside the [code] block, we convert them into HTML entities.
            // The v-html directive in the Vue component will then decode these
            // entities for correct display in the browser.
            const escapedContent = codeContent
                .replace(/&/g, '&amp;') // Must be first
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/{/g, '&#123;')
                .replace(/}/g, '&#125;')
                .replace(/\[/g, '&#91;')
                .replace(/\]/g, '&#93;')
                .replace(/\|/g, '&#124;')
                .replace(/\*/g, '&#42;')
                .replace(/\$/g, '&#36;');

            return `<span class='output_code'>${escapedContent}</span>`;
        });
    }

    /**
     * `id: text` names the speaker. `id!: text` is a party line: it plays only while that
     * character is in the party, and `absent` tells the caller to skip the paragraph whole.
     * Pure — the caller sets talkingCharacterId for a paragraph it actually shows.
     */
    public resolveTalkingCharacter(text: string): { id: string | null, text: string, absent: boolean } {
        const match = text.match(/^(\w+)(!?):\s*(.*)$/);
        if (!match) {
            return { id: null, text, absent: false };
        }

        const [, id, bang, rest] = match;
        if (bang && !this.game.getParty().some(c => c.id === id)) {
            return { id: null, text: '', absent: true };
        }
        return { id, text: rest, absent: false };
    }

    /**
     * Whether a paragraph plays nothing: an `id!:` party line whose character is away, or one
     * whose if{} leaves neither text nor actions. Side-effect free (no actions, no `[[!id]]`
     * discovery), so the dungeon can look ahead at the paragraphs after the one on screen.
     */
    public isLineSkipped(text: string): boolean {
        this.devReportsMuted++;
        try {
            const output = this.ifLogic(this.resolveCode(text)).trim();
            return !output || this.resolveTalkingCharacter(output).absent;
        } finally {
            this.devReportsMuted--;
        }
    }

    public resolveTextStyles(text: string): string {

        // ++altered++ — the changed state of a thing. Must run before the single-`+` rule.
        let output = text.replace(/\+\+([^+\n]+?)\+\+/g, "<span class='altered'>$1</span>");

        // +initial+ — the initial state. Guarded so arithmetic-style pluses never match:
        // the opener can't follow a word char or lead into a digit ("gain +2 str and +4 agi"
        // stays literal), and the closer must end a word ("a+b+c", "C++" stay literal).
        output = output.replace(/(?<![\w+])\+([^\s+\d][^+\n]*?)\+(?![\w+])/g, "<span class='initial'>$1</span>");

        output = output.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');

        output = output.replace(/\*(.*?)\*/g, '<i>$1</i>');

        return output;
    }

    private resolveLoreLinks(text: string): string {
        const regex = /\[\[(!?)(?:([a-z]+):)?([a-zA-Z0-9_.-]+)(?:(?:>|&gt;)([^\]]+?))?\]\]/g;
        const narrative = this.game.narrativeSystem;
        return text.replace(regex, (_match, bang: string, kind: string | undefined, id: string, customLabel?: string) => {
            if (kind === 'item') {
                const def = this.game.getData('item_templates', true)?.get(id);
                if (!def) {
                    gameLogger.error(`Unknown item "${id}" in [[item:${id}]]`);
                    return customLabel || id;
                }
                const name = customLabel || def.traits?.name || def.name || id;
                const rarity = def.traits?.rarity;
                const rarityClass = rarity ? ` rarity rarity_${rarity}` : '';
                return `<span class='lore-link${rarityClass}' data-lore-id='${id}' data-lore-kind='item' tabindex='0'>${name}</span>`;
            }

            if (kind === 'status') {
                const def = this.game.getData('character_statuses', true)?.get(id);
                if (!def) {
                    gameLogger.error(`Unknown status "${id}" in [[status:${id}]]`);
                    return customLabel || id;
                }
                const name = customLabel || def.name || id;
                return `<span class='lore-link' data-lore-id='${id}' data-lore-kind='status' tabindex='0'>${name}</span>`;
            }

            if (kind === 'skill') {
                // The same path the {skill} action takes: `tree_id.slot_id`, or `character_id.tree_id.slot_id`
                // so the card shows that character's level.
                const parts = id.split('.');
                const [treeId, slotId] = parts.length === 3 ? parts.slice(1) : parts.length === 2 ? parts : [];
                const node = treeId && slotId
                    ? this.game.characterSystem.skillTreesMap.get(treeId)?.skills?.find(s => s.id === slotId)
                    : undefined;
                const slot = node?.skill ? this.game.characterSystem.skillSlotsMap.get(node.skill) : undefined;
                if (!slot) {
                    gameLogger.error(`Unknown skill "${id}" in [[skill:${id}]] (expected tree_id.slot_id or character_id.tree_id.slot_id)`);
                    return customLabel || id;
                }
                const name = customLabel || slot.name || slotId;
                return `<span class='lore-link' data-lore-id='${id}' data-lore-kind='skill' tabindex='0'>${name}</span>`;
            }

            if (kind && kind !== 'record') {
                gameLogger.warn(`Unknown lore kind "${kind}" in [[${kind}:${id}]] — falling back to label`);
                return customLabel || id;
            }

            const record = narrative.getRecord(id);
            if (!record) {
                gameLogger.error(`Unknown record "${id}" in [[${bang}${id}]]`);
                return customLabel || id;
            }
            // A writer note (a record in a debug tree): a dashed link in dev mode; for a player only its
            // label, so a bare [[id]] prints nothing and the note's title never reaches the page.
            if (narrative.isDebugRecord(id)) {
                if (!this.game.isDevMode()) return customLabel || '';
                return `<span class='lore-link debug-link' data-lore-id='${id}' tabindex='0'>${customLabel || record.title || id}</span>`;
            }
            if (bang === '!') {
                narrative.discoverRecord(id);
            }
            const display = customLabel || record.title || id;
            if (!narrative.isRecordDiscovered(id)) {
                return display;
            }
            return `<span class='lore-link' data-lore-id='${id}' tabindex='0'>${display}</span>`;
        });
    }

    private resolveTextPlaceholders(text: string): string {
        const placeholderRegex = /\|([^|]+?)\|/g;
        let output = text;
        let match;

        // Iterate over all matches in the text
        const matches = Array.from(text.matchAll(placeholderRegex));

        for (const currentMatch of matches) {
            const fullMatch = currentMatch[0]; // The full matched string, e.g., "|placeholderName|"
            const placeholderName = currentMatch[1]; // The captured group, e.g., "placeholderName"


            // if placeholder starts with $ or @ it means it's a template or narrative slot, skip it.
            if (placeholderName.startsWith("$") || placeholderName.startsWith("@")) {
                continue;
            }

            try {
                const resolvedValue = this.resolvePlaceholder(placeholderName);
                output = output.replace(fullMatch, resolvedValue);
            } catch (error) {
                gameLogger.error(`Error resolving placeholder "${placeholderName}": ${(error as Error).message}`);
                // Optionally, replace with an error message or leave as is
                // output = output.replace(fullMatch, `[Error: ${placeholderName}]`);
            }
        }
        return output;
    }

    private resolveTextActions(text: string, noExecuteActions: boolean = false): { resultString: string, resultActions: Record<string, any> } {
        let remainingText = text;
        let processedString = "";
        const accumulatedActions: Record<string, any> = {};

        let openBraceIndex = remainingText.indexOf('{');

        while (openBraceIndex !== -1) {
            // Append text before the current JSON object
            processedString += remainingText.substring(0, openBraceIndex);

            let braceDepth = 1;
            let jsonEndIndex = -1;
            // Start searching for the closing brace from after the openBraceIndex
            for (let i = openBraceIndex + 1; i < remainingText.length; i++) {
                if (remainingText[i] === '{') {
                    braceDepth++;
                } else if (remainingText[i] === '}') {
                    braceDepth--;
                    if (braceDepth === 0) {
                        jsonEndIndex = i;
                        break;
                    }
                }
            }

            if (jsonEndIndex === -1) {
                // Unmatched open brace, append the rest of the string (including the malformed part) and stop processing
                gameLogger.error(`Unmatched open brace in text: ${remainingText.substring(openBraceIndex)}`);
                processedString += remainingText.substring(openBraceIndex);
                remainingText = ""; // Clear remainingText as we've processed what's left
                break;
            }

            // Extract the JSON-like string (including braces)
            const jsonStringWithBraces = remainingText.substring(openBraceIndex, jsonEndIndex + 1);

            try {
                const repairedJsonString = this.fixJson(jsonStringWithBraces);
                const parsedJson = JSON.parse(repairedJsonString);

                // TODO: check for {redirect} first. If there's then return immediately.
                if (parsedJson["redirect"]) {
                    return { resultString: "", resultActions: parsedJson };
                }

                // Resolve actions (skipDelayed = true)
                if (!noExecuteActions) {
                    this.resolveActions(parsedJson, true);
                }

                // Accumulate actions. A paragraph can carry the same action twice — an
                // if{} branch ending in `{asset: "pic_26"}` immediately followed by the
                // block's own `{asset: "!fountain"}` — and Object.assign would keep only
                // the last, silently dropping the first. Collect repeats into an array
                // instead: resolveActions already dispatches an array as one call per
                // item, so authoring order is preserved.
                for (const key of Object.keys(parsedJson)) {
                    if (!(key in accumulatedActions)) {
                        accumulatedActions[key] = parsedJson[key];
                        continue;
                    }
                    const previous = accumulatedActions[key];
                    accumulatedActions[key] = (Array.isArray(previous) ? previous : [previous]).concat(parsedJson[key]);
                }

            } catch (error) {
                // fixJson shields `.` followed by a digit so 1.5 survives, which means a leading-dot
                // number reaches jsonrepair verbatim - and jsonrepair doesn't repair those. The raw
                // "Unexpected token '.'" gives the author nothing to act on, so name the rule.
                const hint = /[:,[]\s*\.\d/.test(jsonStringWithBraces)
                    ? ' — numbers need a leading zero: write 0.55, not .55'
                    : '';
                gameLogger.error(`Failed to process JSON object: "${jsonStringWithBraces}"${hint}`, (error as Error).message);
                // The JSON string is removed from the text even if processing fails, as per requirements.
            }

            // Update remainingText to exclude the processed JSON part
            remainingText = remainingText.substring(jsonEndIndex + 1);

            // Find the next JSON object in the updated remainingText
            openBraceIndex = remainingText.indexOf('{');
        }

        // Append any text remaining after the last JSON object
        processedString += remainingText;

        return { resultString: processedString, resultActions: accumulatedActions };
    }

    private resolveNarrativeSlots(text: string): string {
        const slotRegex = /\|@([a-zA-Z0-9_]+)(?:\(([^)]*)\))?\|/g;
        const matches = Array.from(text.matchAll(slotRegex));
        if (matches.length === 0) return text;

        let output = text;
        for (const match of matches) {
            const fullMatch = match[0];
            const slotType = match[1];
            const argsString = match[2] || '';
            const args = argsString ? argsString.split(',').map(a => a.trim()) : [];
            const resolved = this.game.narrativeSystem.resolveSlot(slotType, args);
            output = output.replace(fullMatch, resolved);
        }
        return output;
    }

    private resolveTemplate(text: string): string {

        const templateRegex = /\|(\$[^|]+?)\|/g;
        let output = text;
        let match;

        const matches = Array.from(text.matchAll(templateRegex));

        for (const currentMatch of matches) {
            const fullMatch = currentMatch[0]; // The full matched string, e.g., "|$templateName|"
            const templateId = currentMatch[1]; // The captured group, e.g., "$templateName"

            try {
                const resolvedValue = this.doTemplate(templateId);
                output = output.replace(fullMatch, resolvedValue);
            } catch (error) {
                gameLogger.error(`Error resolving template "${templateId}": ${(error as Error).message}`);
                // Optionally, replace with an error message or leave as is
                // output = output.replace(fullMatch, `[Error: ${templateId}]`);
            }
        }
        return output;
    }

    private doTemplate(value: string): string {
        let parts = value.split(".");
        let dungeon = null;
        let templateId = ""
        if (parts.length == 1) {
            templateId = value;
        } else {
            dungeon = parts[0].slice(1);
            templateId = "$" + parts[1];
        }
        let realDungeonId = this.game.getDungeonId(dungeon);

        // Collect variants: base + ~2, ~3, ... — keeping only those whose own `if` / `ifOr` holds,
        // so `|$a||$b|` with complementary conditions renders exactly one of them.
        const variants: DungeonLine[] = [];
        for (let i = 1; ; i++) {
            const variantId = i === 1 ? templateId : `${templateId}~${i}`;
            const line = this.game.getLineByDungeonId(variantId, realDungeonId);
            if (!line) break;
            if (this.performConditionalEvaluation(line.params)) variants.push(line);
        }
        if (variants.length === 0) return "";

        const chosen = variants[Math.floor(Math.random() * variants.length)];
        let resolved = this.resolveString(chosen.val).output;
        return resolved;
    }

    // ignore types
    public ifLogic(str: string): string {
        let parts = [];
        parts.push("");
        let left = 0;
        let right = 0;
        for (let i = 0; i < str.length; i++) {
            let char = str[i];
            if (char == "{") {
                left++;
                let slice = parts[parts.length - 1].slice(-2) as string;
                // Debug: console.error(slice);
                if (slice == "if" || slice == "fi") {
                    parts[parts.length - 1] = parts[parts.length - 1].slice(0, -2);
                    parts.push(slice + "{");
                } else {
                    slice = parts[parts.length - 1].slice(-4);
                    if (slice == "else" || slice == "ifOr") {
                        parts[parts.length - 1] = parts[parts.length - 1].slice(0, -4);
                        parts.push(slice + "{");
                    } else {
                        parts[parts.length - 1] += char;
                    }
                }
                // Debug: console.error(parts);
            } else if (char == "}") {
                parts[parts.length - 1] += char;
                if (left > 0) {
                    right++;
                    if (left == right) {
                        parts.push("");
                        left = 0;
                        right = 0;
                    }
                }

            } else {
                parts[parts.length - 1] += char;
            }
        }

        // Debug: console.warn(parts);
        return this.ifLogic2(parts, str);
    }

    /**
     * Walk the parts ifLogic split the paragraph into. The splitter starts a new part after
     * EVERY balanced `{…}` group, keyword or not, so a branch body is not one part but a run
     * of parts up to the next keyword: `else{x}{asset: "a"}Deep in the sky…` is three parts
     * (condition, action, prose). Taking only the part right after the condition dropped the
     * prose whenever an action block came first — the same for text before the first `if{`
     * and after `fi{}`. So the body is streamed: every non-keyword part passes through while
     * the current branch is live.
     *
     * Chain semantics are flat, as before: `if{`/`ifOr{` opens a chain or, inside an
     * unresolved one, acts as another branch; `else{cond}` is elif, `else{}` is else; once a
     * branch matched, every keyword until `fi{}` is skipped; text past the last branch with
     * no `fi{}` belongs to that branch.
     */
    private ifLogic2(parts: string[], _str: string) {
        if (parts.length == 1) {// just a regular string with no ifs
            return parts[0];
        }

        let result = "";
        let inChain = false;
        let resolved = false;
        let live = true;
        let or = false;

        for (const part of parts) {
            if (/^fi\{/.test(part)) {
                inChain = false;
                resolved = false;
                live = true;
                continue;
            }

            if (/^(if\{|else\{|ifOr\{)/.test(part)) {
                if (/^ifOr\{/.test(part)) {
                    or = true;
                } else if (/^if\{/.test(part)) {
                    or = false;
                }
                inChain = true;
                if (resolved) {
                    live = false;
                    continue;
                }

                let conditionIsTrue: boolean;
                const conditionArr = part.match(/(\{.*\})/);
                if (conditionArr) {
                    // Examples: {flag < 3}, {_selected_character = alice}, {count >= 1}
                    const innerContent = conditionArr[0].slice(1, -1).trim();
                    if (innerContent === '') {
                        conditionIsTrue = true; // else{} always evaluates to true
                    } else if (or) {
                        conditionIsTrue = this.performConditionalEvaluation({ ifOr: innerContent }, false);
                    } else {
                        conditionIsTrue = this.performConditionalEvaluation({ if: innerContent }, false);
                    }
                } else {//for ELSE
                    conditionIsTrue = this.performConditionalEvaluation(undefined, false); // Evaluates to true
                }
                live = conditionIsTrue;
                if (conditionIsTrue) {
                    resolved = true;
                }
                continue;
            }

            if (live || !inChain) {
                result += part;
            }
        }

        return result;
    }

    public createCustomChoice(customChoice: CreateChoiceParams): Choice {
        let choice = new Choice();
        choice.id = customChoice.id;
        choice.name = customChoice.name || "";
        choice.nameKey = customChoice.nameKey;
        choice.nameParams = customChoice.nameParams;

        // Handle action as either string (from schema) or object (from code)
        let params = typeof customChoice.params === 'string'
            ? JSON.parse(this.fixJson(customChoice.params))
            : (customChoice.params || {});

        choice.params = params;
        //console.log("actionObject", actionObject);
        choice.isVisible = computed(() => this.performConditionalEvaluation(params));
        const activeOpen = computed(() => this.performConditionalEvaluation(params, true));
        choice.activeCheck = () => activeOpen.value;
        choice.isAvailable = computed(() => activeOpen.value && choice.requirementsMet());
        this.performChoiceModifier(choice, params);
        return choice;
    }

    private performChoiceModifier(choice: Choice, params: Record<string, any>) {
        for (let param of Object.keys(params)) {
            let actionObject = this.actionRegistry.get(param);
            if (actionObject && actionObject.choiceModifier) {
                actionObject.choiceModifier(choice, params[param]);
            }
        }

        const modifierLabel = choice.nameComputed;
        if (modifierLabel) {
            // A modifier built its own label from the raw `name` (allure's price tag, a stat gate's
            // badge), so nothing has resolved its placeholders, if{} logic or text styles yet — the
            // choice list renders nameComputed as-is. Resolve on the way out, still inside a computed,
            // so the modifier's own reactivity (prices, resources, flags) keeps repainting the label.
            choice.nameComputed = computed(() => this.resolveLabel(modifierLabel.value));
        } else {
            // The getString call lives inside the computed so the label tracks the locale map and
            // repaints on a language switch; a key always wins over a literal name.
            choice.nameComputed = computed(() => this.resolveLabel(
                choice.nameKey ? Global.getInstance().getString(choice.nameKey, choice.nameParams) : choice.name
            ));
        }
    }

    public fixJson(str: string): string {
        str = str
            .replace(/[“”„‟«»]/g, '"')
            .replace(/[‘’‚‛]/g, "'");
        str = str.replace(/\.(?!\d)/g, "__dot__");
        str = jsonrepair(str);
        str = str.replace(/__dot__/g, ".");
        return str;
    }

    /**
     * Traverse a nested object using a dot-separated path.
     * Example: getNestedValue({ a: { b: { c: 10 } } }, "a.b.c") returns 10
     * @param obj The object to traverse
     * @param path Dot-separated path (e.g., "a.b.c")
     * @returns The value at the path, or undefined if not found
     */
    public getNestedValue(obj: any, path: string): any {
        if (obj === null || obj === undefined) {
            return undefined;
        }

        const parts = path.split('.');
        let value = obj;

        for (const part of parts) {
            if (value === null || value === undefined || typeof value !== 'object') {
                return undefined;
            }
            value = value[part];
        }

        return value;
    }

    public getParts(str: string, simpleLogic: boolean = false): string[] {
        if (typeof str !== "string") {
            throw new Error(`getParts: ${str} is not a string`);
        }

        if (simpleLogic) {
            return str.split(",").map(s => s.trim());
        }

        // Split by commas, but not those inside brackets or parentheses
        return splitParts(str).map(p => p.text);
    }


    // POOL SYSTEM
    public poolDefinitionsMap = new Map<string, PoolDefinitionObject>();
    public poolEntriesMap = new Map<string, PoolEntryObject>();

    /**
     * Convert an array or Map to a Map. Arrays use 'id' or 'uid' as key.
     */
    private toMap(data: Map<string, any> | any[]): Map<string, any> {
        if (!Array.isArray(data)) {
            return data;
        }
        const map = new Map<string, any>();
        for (const item of data) {
            const key = item.id || item.uid;
            if (key) {
                map.set(key, item);
            } else {
                gameLogger.warn('toMap: item missing id/uid property, skipping');
            }
        }
        return map;
    }


    /**
     * Draw templates from a pool based on weighted random selection.
     * @param entry Pool entry ID or custom entry object
     * @param settings Optional draw settings (type, draws, unique)
     * @returns Array of template IDs drawn from the pool
     */
    public drawFromPool(entry: string | PoolEntryObject, settings?: PoolSettings): PoolDrawResult[] {
        // 1. Resolve pool entry
        const poolEntry = typeof entry === 'string'
            ? this.poolEntriesMap.get(entry)
            : entry;

        if (!poolEntry) {
            gameLogger.error(`Pool entry not found: ${entry}`);
            return [];
        }

        // 2. Get pool definition
        const poolId = poolEntry.pool;
        if (!poolId) {
            gameLogger.error(`Pool entry has no pool reference`);
            return [];
        }
        const poolDef = this.poolDefinitionsMap.get(poolId);
        if (!poolDef) {
            gameLogger.error(`Pool definition not found: ${poolId}`);
            return [];
        }

        // 3. Get source templates - use customData if provided, otherwise game.getData()
        const sourceId = poolDef.source;
        if (!sourceId && !settings?.customData) {
            gameLogger.error(`Pool definition has no source: ${poolId}`);
            return [];
        }

        // Get source data (pool sources are always entity collections which return Maps)
        let sourceMap: Map<string, any> | undefined;
        if (settings?.customData) {
            sourceMap = this.toMap(settings.customData);
        } else {
            sourceMap = this.game.getData(sourceId!) as Map<string, any>;
        }

        if (!sourceMap) {
            gameLogger.error(`Source data not found: ${sourceId}`);
            return [];
        }

        // 4. Settings with defaults
        const type = settings?.type || 'weight';
        const draws = settings?.draws || 1;
        const unique = settings?.unique || false;

        // 5. getData already returns a deep copy, so we can mutate directly
        const workingSourceMap = sourceMap;

        const stackMap = new Map<string, number>();

        // 6. Perform draws
        for (let d = 0; d < draws; d++) {
            if (type === 'weight') {
                // Weight mode: one entity wins, re-roll if it can't fulfill requirements
                const excludedEntities = new Set<PoolEntityGroup>();
                let drawComplete = false;

                while (!drawComplete && excludedEntities.size < (poolEntry.entities?.length || 0)) {
                    const availableEntities = poolEntry.entities?.filter(e => !excludedEntities.has(e));
                    const winner = this.weightedRandomSelect(availableEntities);

                    if (!winner) {
                        // No more entities to try
                        break;
                    }

                    const filtered = this.getFilteredTemplates(workingSourceMap, winner);
                    const count = this.resolveCount(winner);
                    const isUnique = winner.unique ?? unique;

                    // Check if winner can fulfill the requirement
                    if (isUnique && filtered.length < count) {
                        gameLogger.warn(`Pool entity "${winner.id || 'unnamed'}" cannot provide ${count} unique items (only ${filtered.length} available) - re-rolling`);
                        excludedEntities.add(winner);
                        continue;
                    }

                    if (filtered.length === 0) {
                        gameLogger.warn(`Pool entity "${winner.id || 'unnamed'}" has no matching items - re-rolling`);
                        excludedEntities.add(winner);
                        continue;
                    }

                    // Draw templates
                    if (filtered.length === 1 && !isUnique) {
                        stackMap.set(filtered[0], (stackMap.get(filtered[0]) || 0) + count);
                    } else {
                        for (let i = 0; i < count && filtered.length > 0; i++) {
                            const idx = this.pickTemplateIndex(filtered, winner, workingSourceMap);
                            const templateId = filtered[idx];
                            stackMap.set(templateId, (stackMap.get(templateId) || 0) + 1);

                            if (isUnique) {
                                workingSourceMap.delete(templateId);
                                filtered.splice(idx, 1);
                            }
                        }
                    }

                    drawComplete = true;
                }
            } else {
                // Chance mode: each entity independently wins or loses (no re-rolling)
                const winners = this.chanceSelect(poolEntry.entities);

                for (const winner of winners) {
                    const filtered = this.getFilteredTemplates(workingSourceMap, winner);
                    const count = this.resolveCount(winner);
                    const isUnique = winner.unique ?? unique;

                    if (isUnique && filtered.length < count) {
                        gameLogger.warn(`Pool entity "${winner.id || 'unnamed'}" cannot provide ${count} unique items (only ${filtered.length} available)`);
                    }

                    if (filtered.length === 1 && !isUnique) {
                        stackMap.set(filtered[0], (stackMap.get(filtered[0]) || 0) + count);
                    } else {
                        for (let i = 0; i < count && filtered.length > 0; i++) {
                            const idx = this.pickTemplateIndex(filtered, winner, workingSourceMap);
                            const templateId = filtered[idx];
                            stackMap.set(templateId, (stackMap.get(templateId) || 0) + 1);

                            if (isUnique) {
                                workingSourceMap.delete(templateId);
                                filtered.splice(idx, 1);
                            }
                        }
                    }
                }
            }
        }

        return [...stackMap.entries()].map(([id, quantity]) => ({ id, quantity }));
    }

    /**
     * Select one entity based on weighted random selection.
     */
    private weightedRandomSelect(entities: PoolEntryObject['entities']): PoolEntityGroup | null {
        if (!entities || entities.length === 0) return null;

        const totalWeight = entities.reduce((sum, e) => sum + (e.weight || 1), 0);
        if (totalWeight <= 0) return null;

        let random = Math.random() * totalWeight;

        for (const entity of entities) {
            random -= entity.weight || 1;
            if (random <= 0) return entity;
        }

        return entities[entities.length - 1]; // Fallback
    }

    /**
     * Select 0+ entities based on chance (0-100%).
     */
    private chanceSelect(entities: PoolEntryObject['entities']): PoolEntityGroup[] {
        if (!entities) return [];
        const winners: PoolEntityGroup[] = [];

        for (const entity of entities) {
            // Use 'chance' field (0-100), default to 50%
            const chancePercent = entity.chance ?? 50;
            if (Math.random() * 100 < chancePercent) {
                winners.push(entity);
            }
        }

        return winners;
    }

    /**
     * Resolve count with optional delta randomization.
     * delta > 0: count ± delta (uniform random).
     */
    private resolveCount(entity: PoolEntityGroup): number {
        const base = entity.count || 1;
        const delta = entity.delta || 0;
        if (delta <= 0) return base;
        return base + Math.floor(Math.random() * (2 * delta + 1)) - delta;
    }

    /**
     * Index into `filtered` of the template an entity yields. An entity whose filter names several
     * categories picks one of the categories that matched first, then a template in it: a per-template
     * pick would give each category a share equal to its template count, so twenty rings drown out
     * two weapons. Any other entity picks uniformly.
     */
    private pickTemplateIndex(filtered: string[], entity: PoolEntityGroup, sourceMap: Map<string, any>): number {
        const categories = entity.filters_include?.category;
        if (!Array.isArray(categories) || categories.length < 2) {
            return Math.floor(Math.random() * filtered.length);
        }
        const byCategory = new Map<string, number[]>();
        filtered.forEach((templateId, index) => {
            const category = sourceMap.get(templateId)?.category;
            if (!byCategory.has(category)) byCategory.set(category, []);
            byCategory.get(category)!.push(index);
        });
        const groups = [...byCategory.values()];
        const group = groups[Math.floor(Math.random() * groups.length)];
        return group[Math.floor(Math.random() * group.length)];
    }

    /**
     * Get templates matching an entity's filters.
     */
    private getFilteredTemplates(
        sourceMap: Map<string, any>,
        entity: PoolEntityGroup
    ): string[] {
        const result: string[] = [];

        // Fast path: direct Map lookup when filtering by id (ids are unique)
        if (entity.filters_include && 'id' in entity.filters_include) {
            const targetId = entity.filters_include.id as string;
            const template = sourceMap.get(targetId);
            if (!template) return result;

            // Check remaining include filters (excluding 'id')
            const { id: _id, ...restInclude } = entity.filters_include;
            if (Object.keys(restInclude).length > 0 && !this.matchesFilter(template, restInclude, false)) {
                return result;
            }
            if (!this.matchesFilter(template, entity.filters_exclude, true)) {
                return result;
            }
            result.push(targetId);
            return result;
        }

        for (const [id, template] of sourceMap) {
            // Check include filters (must match all)
            if (!this.matchesFilter(template, entity.filters_include, false)) {
                continue;
            }
            // Check exclude filters (must not match any)
            if (!this.matchesFilter(template, entity.filters_exclude, true)) {
                continue;
            }
            result.push(id);
        }

        return result;
    }

    /**
     * Check if a template matches include/exclude filters.
     * Filter matching logic:
     * - ['a','b'] (array): OR logic - any overlap matches
     * - { $all: ['a','b'] }: AND logic - all values must be present
     * - { min, max }: Range filter for numeric values
     * - boolean: Direct equality check
     * - string: Direct equality check
     */
    private matchesFilter(
        template: any,
        filters: Record<string, any> | undefined,
        isExclude: boolean
    ): boolean {
        if (!filters) return true;

        for (const fieldPath in filters) {
            const filterValue = filters[fieldPath];
            const templateValue = this.getNestedValue(template, fieldPath);

            // Handle range filters (min/max)
            if (typeof filterValue === 'object' && filterValue !== null && ('min' in filterValue || 'max' in filterValue) && !('$all' in filterValue)) {
                const numValue = Number(templateValue);
                // Check if value is within range [min, max]
                const inRange = (filterValue.min === undefined || numValue >= filterValue.min) &&
                    (filterValue.max === undefined || numValue <= filterValue.max);

                if (isExclude && inRange) return false;  // Exclude items IN the range
                if (!isExclude && !inRange) return false; // Include only items IN the range
            }
            // Handle $all filter (AND logic) - { $all: ['a', 'b'] }
            else if (typeof filterValue === 'object' && filterValue !== null && '$all' in filterValue) {
                const requiredValues = filterValue.$all as any[];
                if (requiredValues.length === 0) continue;

                const templateArr = Array.isArray(templateValue) ? templateValue : [templateValue];
                const hasAll = requiredValues.every(v => templateArr.includes(v));

                if (isExclude && hasAll) return false;
                if (!isExclude && !hasAll) return false;
            }
            // Handle array filters (OR logic) - ['a', 'b']
            else if (Array.isArray(filterValue)) {
                if (filterValue.length === 0) continue;

                // Normalize template value to array (handles chooseOne → string case)
                const templateArr = Array.isArray(templateValue) ? templateValue : [templateValue];
                const hasAny = filterValue.some(v => templateArr.includes(v));

                if (isExclude && hasAny) return false;
                if (!isExclude && !hasAny) return false;
            }
            // Handle boolean
            else if (typeof filterValue === 'boolean') {
                if (isExclude && templateValue === filterValue) return false;
                if (!isExclude && templateValue !== filterValue) return false;
            }
            // Handle single value match (string)
            else {
                if (isExclude && templateValue === filterValue) return false;
                if (!isExclude && templateValue !== filterValue) return false;
            }
        }

        return true;
    }


    /**
     * Convert a Record<string, T> to an array of objects with id and value fields.
     * Useful for preparing data for drawFromCollection.
     * @param data Record to convert (e.g., { goblins: 50, orcs: 30 })
     * @param valueField Name for the value field (e.g., 'weight', 'amount', 'chance')
     * @returns Array of objects with id and value (e.g., [{ id: 'goblins', weight: 50 }, ...])
     */
    public toEntries<T>(data: Record<string, T>, valueField: string): { id: string;[key: string]: T | string }[] {
        return Object.entries(data).map(([id, value]) => ({ id, [valueField]: value }));
    }

    /**
     * Draw items from a collection based on random selection.
     * @param data Collection to draw from (Array, Map, or Record)
     * @param settings Draw settings (type, count, unique)
     * @returns Array of drawn items
     */
    public drawFromCollection<T>(
        data: T[] | Map<string, T> | Record<string, T>,
        settings?: CollectionSettings
    ): T[] {
        const type = settings?.type || 'uniform';
        const count = settings?.count || 1;
        const unique = settings?.unique ?? false;

        // Convert input to array of [key, value] pairs for uniform processing
        let entries: [string, T][];

        if (Array.isArray(data)) {
            entries = data.map((item, idx) => [(item as any).id || (item as any).uid || String(idx), item]);
        } else if (data instanceof Map) {
            entries = Array.from(data.entries());
        } else {
            entries = Object.entries(data) as [string, T][];
        }

        if (entries.length === 0) {
            gameLogger.warn('drawFromCollection: empty collection provided');
            return [];
        }

        let resultEntries: [string, T][];

        if (type === 'weight') {
            resultEntries = this.drawWeighted(entries, count, unique);
        } else if (type === 'chance') {
            resultEntries = this.drawChance(entries, count);
        } else {
            // uniform
            resultEntries = this.drawUniform(entries, count, unique);
        }

        // Always return array of values
        return resultEntries.map(([, value]) => value);
    }

    /**
     * Draw items using weighted random selection. Always returns exactly `count` items.
     */
    private drawWeighted(entries: [string, any][], count: number, unique: boolean): [string, any][] {
        const result: [string, any][] = [];
        const working = unique ? [...entries] : entries;

        if (unique && working.length < count) {
            gameLogger.warn(`drawFromCollection: requested ${count} unique items but only ${working.length} available`);
        }

        for (let i = 0; i < count; i++) {
            if (working.length === 0) break;

            const totalWeight = working.reduce((sum, [, item]) => sum + (item.weight ?? 1), 0);
            if (totalWeight <= 0) {
                gameLogger.warn('drawFromCollection: total weight is 0 or negative');
                break;
            }

            let random = Math.random() * totalWeight;
            let selectedIdx = working.length - 1; // fallback

            for (let j = 0; j < working.length; j++) {
                const weight = working[j][1].weight ?? 1;
                random -= weight;
                if (random <= 0) {
                    selectedIdx = j;
                    break;
                }
            }

            result.push(working[selectedIdx]);

            if (unique) {
                working.splice(selectedIdx, 1);
            }
        }

        return result;
    }

    /**
     * Draw items uniformly at random. Returns exactly `count` items.
     */
    private drawUniform(entries: [string, any][], count: number, unique: boolean): [string, any][] {
        const result: [string, any][] = [];
        const working = unique ? [...entries] : entries;

        if (unique && working.length < count) {
            gameLogger.warn(`drawFromCollection: requested ${count} unique items but only ${working.length} available`);
        }

        for (let i = 0; i < count; i++) {
            if (working.length === 0) break;

            const idx = Math.floor(Math.random() * working.length);
            result.push(working[idx]);

            if (unique) {
                working.splice(idx, 1);
            }
        }

        return result;
    }

    /**
     * Build auto-generated description lines for an ability's effects.
     * Uses ingame_description templates from ability definitions.
     * [v] = aspect's own value, [other_id] = sibling aspect value.
     */
    public buildAbilityEffectsDescription(
        abilityIdOrData: string | { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> },
        characterId?: string, isFlat?: boolean,
        baseData?: { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> }
    ): { name?: string, lines: string[] }[] | string[] {
        const definitionsMap = this.game.characterSystem.abilityDefinitionsMap;
        if (!definitionsMap) return [];

        const abilityData = typeof abilityIdOrData === 'string'
            ? this.resolveAbilityData(abilityIdOrData, characterId)
            : abilityIdOrData;
        if (!abilityData?.effects) return [];

        const character = (characterId ? this.game.getCharacter(characterId) : undefined) ?? undefined;

        const result: { id: string, order: number, name?: string, attach?: string, lines: string[] }[] = [];
        for (const effectId of sortEffectIds(abilityData.effects)) {
            const aspects = abilityData.effects[effectId];
            const fallback = baseData?.effects?.[effectId];
            const lines = this.buildDescriptionLines(aspects, definitionsMap, undefined, fallback, character, abilityData);
            // Authored text for behaviour no aspect can express (a script condition, a computed stat).
            // Kept separate from the generated lines so the UI can run placeholders over it — the
            // generated lines are machine-built and rendered with the resolver off.
            const attach = aspects.__description_attach ?? fallback?.__description_attach;
            if (lines.length > 0 || attach) {
                result.push({
                    id: effectId,
                    order: aspects.__order ?? fallback?.__order ?? 0,
                    name: aspects.__name || fallback?.__name,
                    attach, lines,
                });
            }
        }

        return isFlat ? result.flatMap(r => r.attach ? [r.attach, ...r.lines] : r.lines) : result;
    }

    public buildAbilityMetaDescription(
        abilityIdOrData: string | { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> },
        characterId?: string,
        baseData?: { meta?: Record<string, any>, effects?: Record<string, Record<string, any>> }
    ): string[] {
        const definitionsMap = this.game.characterSystem.abilityDefinitionsMap;
        if (!definitionsMap) return [];

        const abilityData = typeof abilityIdOrData === 'string'
            ? this.resolveAbilityData(abilityIdOrData, characterId)
            : abilityIdOrData;
        if (!abilityData?.meta) return [];

        const character = (characterId ? this.game.getCharacter(characterId) : undefined) ?? undefined;
        return this.buildDescriptionLines(abilityData.meta, definitionsMap, 'meta', baseData?.meta, character, abilityData);
    }

    /**
     * Resolve ability data from a character (merged with modifiers) or fall back to base template.
     */
    private resolveAbilityData(abilityId: string, characterId?: string): { meta: Record<string, any>; effects: Record<string, Record<string, any>> } | null {
        if (characterId) {
            const character = this.game.getCharacter(characterId);
            const ability = character?.getAbility(abilityId);
            if (ability) return ability;
        }

        const template = this.game.characterSystem.abilityTemplatesMap?.get(abilityId);
        if (!template) return null;

        const data: { meta: Record<string, any>; effects: Record<string, Record<string, any>> } = {
            meta: template.meta || {},
            effects: {}
        };
        data.effects = normalizeAbilityEffects(template.effects);
        return data;
    }

    /**
     * Build description lines from a flat key-value object using ability definitions' ingame_description.
     */
    private buildDescriptionLines(fields: Record<string, any>, definitionsMap: Map<string, any>, roleFilter?: string, fallbackFields?: Record<string, any>, character?: Character, ability?: { meta?: Record<string, any>, effects?: Record<string, any> }): string[] {
        const lines: string[] = [];

        // Sort fields by definition order (lower = first, default 0)
        const fieldIds = Object.keys(fields)
            .filter(id => !id.startsWith('__'))
            .sort((a, b) => {
                const orderA = definitionsMap.get(a)?.order ?? 0;
                const orderB = definitionsMap.get(b)?.order ?? 0;
                return orderA - orderB;
            });

        for (const fieldId of fieldIds) {
            const definition = definitionsMap.get(fieldId);
            if (!definition || !definition.ingame_description) continue;
            if (definition.ingame_hide) continue;
            if (roleFilter && definition.role !== roleFilter) continue;
            // A false boolean flag means "off" — its line ("Bonus Action", "(consumed)") would
            // state the opposite of the authored data.
            if (fields[fieldId] === false) continue;

            let line = definition.ingame_description as string;
            line = line.replace(/\[v(?::(id|status|character))?\]/g, (_m, mode) => {
                if (mode === 'id') return String(fields[fieldId] ?? '');
                if (mode === 'status') return this.resolveStatusLinks(fields[fieldId]);
                if (mode === 'character') return this.resolveCharacterName(fields[fieldId]);
                const renderer = this.aspectRendererRegistry.get(fieldId);
                if (renderer) return renderer({ value: fields[fieldId], aspects: fields, character, ability });
                return `<b>${this.resolveAspectValue(fields[fieldId], definition)}</b>`;
            });
            line = line.replace(/(?<!\[)\[([a-zA-Z0-9_]+)(?::(id|status|character))?\](?!\])/g, (match: string, siblingId: string, mode?: string) => {
                if (siblingId === 'v') return match;
                const value = fields[siblingId] ?? fallbackFields?.[siblingId];
                // false collapses like absence: a sibling ref to an off boolean flag must not
                // render the flag's template.
                if (value === undefined || value === false) return '';
                if (mode === 'id') return String(value);
                if (mode === 'status') return this.resolveStatusLinks(value);
                if (mode === 'character') return this.resolveCharacterName(value);
                const sibDef = definitionsMap.get(siblingId);
                const sibRenderer = this.aspectRendererRegistry.get(siblingId);
                // If sibling has its own ingame_description, render that template instead of raw value
                if (sibDef?.ingame_description) {
                    return (sibDef.ingame_description as string).replace(/\[v\]/g, () => {
                        if (sibRenderer) return sibRenderer({ value, aspects: fields, character, ability });
                        return `<b>${this.resolveAspectValue(value, sibDef)}</b>`;
                    });
                }
                if (sibRenderer) return sibRenderer({ value, aspects: fields, character, ability });
                return `<b>${this.resolveAspectValue(value, sibDef)}</b>`;
            });
            // Clean up extra whitespace from removed siblings
            line = line.replace(/\s{2,}/g, ' ').trim();
            line = this.resolveString(line, true).output;
            lines.push(line);
        }
        return lines;
    }

    /**
     * Render one or more status ids as clickable popup links.
     * For each id, looks up the status definition's display name and emits
     * `<span class='lore-link' data-lore-id='ID' data-lore-kind='status' tabindex='0'>NAME</span>`.
     * Arrays join with the locale's list separator. Unknown ids fall back to raw id + warning.
     */
    private resolveStatusLinks(value: any): string {
        if (value === undefined || value === null) return '';
        const statuses = this.game.getData('character_statuses', true);
        const renderOne = (id: string): string => {
            const def = statuses?.get(id);
            if (!def) {
                gameLogger.warn(`[v:status] unknown character_statuses id "${id}"`);
                return id;
            }
            const name = def.name || id;
            return `<span class='lore-link' data-lore-id='${id}' data-lore-kind='status' tabindex='0'>${name}</span>`;
        };
        if (Array.isArray(value)) return value.map((id: any) => renderOne(String(id))).join(Global.getInstance().getString('list_separator'));
        return renderOne(String(value));
    }

    /**
     * Resolve one or more character-template ids to their display name (`traits.name`, then
     * `name`, then the raw id), as bold text. Arrays join with the locale's list separator.
     */
    private resolveCharacterName(value: any): string {
        if (value === undefined || value === null) return '';
        const chars = this.game.getData('character_templates', true);
        const one = (id: string): string => {
            const def = chars?.get(id);
            const name = (def && (this.getNestedValue(def, 'traits.name') || def.name)) || id;
            return `<b>${name}</b>`;
        };
        if (Array.isArray(value)) return value.map((id: any) => one(String(id))).join(Global.getInstance().getString('list_separator'));
        return one(String(value));
    }

    /**
     * Resolve an aspect value to a display string.
     * For fromFile definitions, looks up the referenced item's display name.
     * If a narrative record exists with the same id, emits `[[id>name]]` so the
     * downstream resolveString pass renders it as a lore link.
     */
    private resolveAspectValue(value: any, definition?: any): string {
        if (value === undefined || value === null) return '';

        // Delta-overlaid numeric values arrive as { _base, _merged } from callers like
        // AbilityCard's modifier-merge pipeline. Render them as `base➜merged` for the
        // default (no-renderer) fallback path; aspect renderers handle these themselves.
        if (typeof value === 'object' && value !== null && '_base' in value && '_merged' in value) {
            return `${value._base}➜<span class="delta-value">${value._merged}</span>`;
        }

        if (definition?.fromFile) {
            const sourceData = this.game.getData(definition.fromFile, true);
            if (sourceData) {
                const refPath = definition.ingame_description_ref || 'name';
                const narrative = this.game.narrativeSystem;
                const linkify = (id: string, name: string): string => {
                    return narrative?.getRecord(id) ? `[[${id}>${name}]]` : name;
                };

                if (Array.isArray(value)) {
                    return value.map((id: string) => {
                        const item = sourceData.get(id);
                        if (!item) return id;
                        const name = this.getNestedValue(item, refPath) || id;
                        return linkify(id, name);
                    }).join(Global.getInstance().getString('list_separator'));
                } else {
                    const id = String(value);
                    const item = sourceData.get(id);
                    if (item) {
                        const name = this.getNestedValue(item, refPath) || id;
                        return linkify(id, name);
                    }
                }
            }
        }

        // Locale lookup for non-fromFile values
        if (Array.isArray(value)) {
            return value.map((v: any) => {
                const localeEntry = this.game.coreSystem.localeMap?.get(String(v));
                return localeEntry?.val || String(v);
            }).join(Global.getInstance().getString('list_separator'));
        }

        const localeEntry = this.game.coreSystem.localeMap?.get(String(value));
        return localeEntry?.val || String(value);
    }

    /**
     * Get a localized string by ID with placeholder substitution.
     * Looks up locale entry and replaces |placeholder| tokens with provided params.
     */
    public getLine(lineId: string, params: Record<string, any> = {}): string {
        const localeEntry = this.game.coreSystem.localeMap?.get(lineId);
        let string = localeEntry?.val || `[${lineId}]`;
        for (const key in params) {
            // Function replacement keeps $&, $1 and $$ literal – substituted values are user data
            // (item titles, player-chosen names) and must never be read as replacement patterns.
            string = string.replaceAll(`|${key}|`, () => String(params[key]));
        }
        return string;
    }

    /**
     * Draw items based on chance field. Each item is rolled `count` times independently.
     * May return 0 or more than `count` items.
     */
    private drawChance(entries: [string, any][], count: number): [string, any][] {
        const result: [string, any][] = [];

        for (const entry of entries) {
            const chancePercent = entry[1].chance ?? 50;

            for (let i = 0; i < count; i++) {
                if (Math.random() * 100 < chancePercent) {
                    result.push(entry);
                }
            }
        }

        return result;
    }

}

export type PoolDrawResult = {
    id: string;
    quantity: number;
}

export type PoolSettings = {
    type?: 'weight' | 'chance';
    draws?: number; // how many times to draw from the pool
    unique?: boolean; // if true, the drawn items will be removed from the pool when drawn
    customData?: Map<string, any> | any[]; // use runtime data instead of pool's source (array auto-converts using 'id' as key)
}

export type PoolEntityGroup = {
    id?: string;
    weight?: number;
    chance?: number;
    count?: number;
    delta?: number;
    unique?: boolean;
    filters_include?: Record<string, any>;
    filters_exclude?: Record<string, any>;
}

export type CollectionSettings = {
    type?: 'uniform' | 'weight' | 'chance';
    count?: number; // how many times to draw from the collection
    unique?: boolean; // if true, the drawn items will be removed from the collection when drawn
}



