import { markRaw, type Directive } from 'vue';
import { Game } from '../game';
import {
    pushTransient,
    hideTransient,
    clickTransient,
    registerLoreKindCard,
    resolveLoreKindCard,
} from '../views/popups/popupStore';
import RecordCard from '../views/popups/cards/RecordCard.vue';
import StatusCard from '../views/popups/cards/StatusCard.vue';
import SkillCard from '../views/popups/cards/SkillCard.vue';
import ItemCard from '../views/progression/ItemCard.vue';

/**
 * Directive `v-script` — render DryadScript text on any element with full lore-link interactivity.
 *
 * - Resolves the input through the engine's text pipeline by default (`resolver: true`).
 * - Attaches event delegation on the host element so `<span class="lore-link">` children
 *   produced by `[[id]]` syntax open lore popups on hover/click.
 * - One-time event listeners (mount/unmount); `updated` only re-renders innerHTML.
 *
 * The resolver always runs with `noExecuteActions: true` — rendering must never fire side
 * effects like `{lore: ...}`. Sites that rely on action firing (scene encounters,
 * quest log entries) must call `game.resolveString(...)` explicitly upstream and pass the
 * result with `{ resolver: false }`.
 *
 * Usage:
 *   <div v-script="rawText" />                                            // resolve + render
 *   <div v-script="{ html, resolver: false }" />                          // already resolved upstream
 *   <div v-script="{ html, navMode: true, onNavigate: handler }" />       // encyclopedia
 *   <div v-script="{ html, disabled: typingAnim.isAnimating.value }" />   // suppress hover/click
 *   <div v-script="{ html: null }" />                                     // host owns innerHTML; delegation only
 */
export type ScriptDirectiveValue = string | {
    /** The HTML to render. `null`: the host writes the element's content itself and only wants the lore-link delegation. */
    html: string | null;
    resolver?: boolean;
    /**
     * Resolve context passed through to `resolveString` as its third argument. Use this
     * when the text contains context-aware placeholders like `|stat(...)|` that read from
     * `game.getResolveContext()?.character`. Required for any popup that renders a
     * character-bound description (status / ability / skill descriptions).
     *
     * @example
     * <div v-script="{ html: status.description, context: { character: props.character } }" />
     */
    context?: Record<string, any>;
    navMode?: boolean;
    onNavigate?: (recordId: string) => void;
    disabled?: boolean;
};

const OPTS = Symbol('de-script-opts');
const HANDLERS = Symbol('de-script-handlers');
const LAST_HTML = Symbol('de-script-last-html');

type NormalizedOpts = {
    html: string | null;
    resolver: boolean;
    context?: Record<string, any>;
    navMode: boolean;
    onNavigate?: (recordId: string) => void;
    disabled: boolean;
};

// ── Built-in lore-link kind → card factories ──
// scriptDirective owns these registrations because it's where the .lore-link delegation lives.

registerLoreKindCard('record', {
    component: markRaw(RecordCard),
    mapProps: (id) => ({ recordId: id }),
    closable: true,
});

registerLoreKindCard('status', {
    component: markRaw(StatusCard),
    mapProps: (id, ctx) => {
        const character = ctx?.character as { id: string } | undefined;
        return { statusId: id, characterId: character?.id, sourceItem: ctx?.item };
    },
    closable: true,
});

registerLoreKindCard('item', {
    component: markRaw(ItemCard),
    mapProps: (id) => ({ item: Game.getInstance().createItem(id) }),
    closable: true,
});

registerLoreKindCard('skill', {
    component: markRaw(SkillCard),
    mapProps: (id, ctx) => {
        // `tree_id.slot_id` or `character_id.tree_id.slot_id`; without a character, the text's own
        // character, then the selected one.
        const parts = id.split('.');
        const [owner, treeId = '', slotId = ''] = parts.length === 3 ? parts : [undefined, ...parts];
        const character = ctx?.character as { id: string } | undefined;
        const characterId = owner ?? character?.id ?? Game.getInstance().getState('selected_character');
        // Read-only: a card opened from prose or the log must not buy or refund the skill.
        return { treeId, slotId, characterId, readonly: true };
    },
    closable: true,
});

function normalize(value: ScriptDirectiveValue | undefined): NormalizedOpts {
    if (typeof value === 'string') {
        return { html: value, resolver: true, navMode: false, disabled: false };
    }
    return {
        html: value?.html === null ? null : (value?.html ?? ''),
        resolver: value?.resolver !== false,
        context: value?.context,
        navMode: value?.navMode === true,
        onNavigate: value?.onNavigate,
        disabled: value?.disabled === true,
    };
}

function applyBinding(el: HTMLElement, value: ScriptDirectiveValue | undefined) {
    const opts = normalize(value);
    (el as any)[OPTS] = opts;

    if (opts.html === null) {
        return;
    }

    if (!opts.resolver && (el as any)[LAST_HTML] === opts.html) {
        return;
    }

    const html = opts.resolver
        ? Game.getInstance().resolveString(opts.html, true, opts.context).output
        : opts.html;
    el.innerHTML = html;
    (el as any)[LAST_HTML] = opts.html;
}

function findLink(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof HTMLElement)) return null;
    return target.closest('.lore-link') as HTMLElement | null;
}

function buildEntry(link: HTMLElement, opts: NormalizedOpts): { key: string; component: any; props: any; closable?: boolean } | null {
    const id = link.getAttribute('data-lore-id');
    if (!id) return null;
    const kind = link.getAttribute('data-lore-kind') || 'record';
    const factory = resolveLoreKindCard(kind);
    if (!factory) return null;
    return {
        key: `${kind}:${id}`,
        component: factory.component,
        props: factory.mapProps(id, opts.context),
        closable: factory.closable,
    };
}

function attachListeners(el: HTMLElement) {
    // Mouse only — a tap synthesizes mouseover before click and never sends the matching out.
    const onOver = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse') return;
        const opts = (el as any)[OPTS] as NormalizedOpts | undefined;
        if (!opts || opts.disabled || opts.navMode) return;
        const link = findLink(e.target);
        if (!link) return;
        const entry = buildEntry(link, opts);
        if (entry) pushTransient({ ...entry, anchorEl: link, interactive: true });
    };
    const onOut = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse') return;
        const opts = (el as any)[OPTS] as NormalizedOpts | undefined;
        if (!opts || opts.disabled || opts.navMode) return;
        const link = findLink(e.target);
        if (link) hideTransient(link);
    };
    const onClick = (e: MouseEvent) => {
        const opts = (el as any)[OPTS] as NormalizedOpts | undefined;
        if (!opts || opts.disabled) return;
        const link = findLink(e.target);
        if (!link) return;
        const id = link.getAttribute('data-lore-id');
        if (!id) return;
        e.preventDefault();
        e.stopPropagation();
        if (opts.navMode) {
            opts.onNavigate?.(id);
            return;
        }
        const entry = buildEntry(link, opts);
        if (entry) clickTransient({ ...entry, anchorEl: link, interactive: true });
    };
    el.addEventListener('pointerover', onOver);
    el.addEventListener('pointerout', onOut);
    el.addEventListener('click', onClick);
    (el as any)[HANDLERS] = { onOver, onOut, onClick };
}

function detachListeners(el: HTMLElement) {
    const h = (el as any)[HANDLERS] as { onOver: any; onOut: any; onClick: any } | undefined;
    if (!h) return;
    el.removeEventListener('pointerover', h.onOver);
    el.removeEventListener('pointerout', h.onOut);
    el.removeEventListener('click', h.onClick);
    delete (el as any)[HANDLERS];
}

export const script: Directive<HTMLElement, ScriptDirectiveValue> = {
    mounted(el, binding) {
        applyBinding(el, binding.value);
        attachListeners(el);
    },
    updated(el, binding) {
        applyBinding(el, binding.value);
    },
    beforeUnmount(el) {
        detachListeners(el);
    },
};
