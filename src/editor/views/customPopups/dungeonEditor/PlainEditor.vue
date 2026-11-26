<script setup lang="ts">
import { ref, shallowRef, computed, nextTick, onBeforeUnmount, watch } from 'vue';
import { useFloating, offset, flip, shift, autoUpdate } from '@floating-ui/vue';
import { useStorage } from '@vueuse/core';
import { dungeonSearchQuery, dungeonStructuredFilter, findStructuredRanges } from './searchState';
import { useLazyMount } from './useLazyMount';
import { measureOffsetTop } from './textareaMeasure';
import type { RevealRequest } from './reveal';
import type { IssueRange } from './issueSeverity';
import type { AssistMode, ContentLink } from '../../../../utility/dungeonEditor/assist';
import { useContentAssist, useContentLinks } from './useContentAssist';
import {
  HL_BG, HL_COLORS, modelToInnerOffset, parseModelValue, serializeModelValue, shiftHighlight,
  type Highlight, type HighlightColor,
} from './highlightMarkup';
import { RESERVED_TEXT_TAGS, TEXT_TAG_REGEX_SOURCE } from '../../../../utility/textTags';
import { isCommentLine, stripCodeBlocks } from '../../../../utility/dungeonEditor/comments';

const editorSettings = useStorage<{ autoCurlyQuotes?: boolean; autoEnDash?: boolean }>('dungeonEditor_settings', {});

const props = defineProps<{
  modelValue: string;
  placeholder?: string;
  /**
   * Lint ranges to underline, in modelValue coordinates (highlight markup
   * included) — the editor maps them onto the text it displays.
   */
  issueRanges?: IssueRange[];
  /** Focus request for this editor; `null` for every editor that isn't the target. */
  reveal?: RevealRequest | null;
  /** Completion and hover for this text, and how to read it; none without. */
  assist?: AssistMode;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

// =====================================================================
// Token pattern finders (pure, over text strings)
// =====================================================================

const COND_KEYWORDS = ['ifOr', 'else', 'if', 'fi'] as const;

function findBalancedBraces(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (c === '}') {
      if (depth === 0) continue;
      depth--;
      if (depth === 0 && start !== -1) {
        let rangeStart = start;
        for (const kw of COND_KEYWORDS) {
          const kwStart = start - kw.length;
          if (kwStart >= 0 && text.substring(kwStart, start) === kw) {
            const prev = kwStart > 0 ? text[kwStart - 1] : '';
            if (!/\w/.test(prev)) {
              rangeStart = kwStart;
              break;
            }
          }
        }
        ranges.push([rangeStart, i + 1]);
        start = -1;
      }
    }
  }
  return ranges;
}

function findAnchorRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = /(^|\n)&\w+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const leadOffset = m[1] === '\n' ? 1 : 0;
    const start = m.index + leadOffset;
    ranges.push([start, m.index + m[0].length]);
  }
  return ranges;
}

// `[br]`, `[code]`, `[w]`, `[p=1]`, `[cps=*2]`… — layout and pacing tags (utility/textTags.ts).
function findTextTagRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = new RegExp(TEXT_TAG_REGEX_SOURCE, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

// `[shake]` … `[/shake]` — only the tags; the wrapped prose keeps its own color. Any `[name]` whose
// `[/name]` is in the same text counts, so a game's own effects light up too and a stray bracket
// stays plain. Layout and pacing tags keep their own color.
function findEffectTagRanges(text: string): Array<[number, number]> {
  const tags: Array<{ start: number; end: number; name: string }> = [];
  const opened = new Set<string>();
  const closed = new Set<string>();
  const re = /\[(\/?)([a-z][a-z0-9_-]*)\]/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const name = m[2].toLowerCase();
    if (RESERVED_TEXT_TAGS.includes(name)) continue;
    (m[1] ? closed : opened).add(name);
    tags.push({ start: m.index, end: m.index + m[0].length, name });
  }
  return tags
    .filter(tag => opened.has(tag.name) && closed.has(tag.name))
    .map((tag): [number, number] => [tag.start, tag.end]);
}

function findPlaceholderRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  // Mask record ranges first so `[[r3|Custom Name]]` doesn't break the
  // placeholder scan at the inner `|`.
  const recordRanges = findRecordRanges(text);
  let masked = text;
  for (const [s, e] of recordRanges) {
    masked = masked.slice(0, s) + ' '.repeat(e - s) + masked.slice(e);
  }
  const re = /\|[^|\n]+\|/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

function findRecordRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = /\[\[[^\[\]\n]+\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

// `>Label` inline choices. Only the sigil + label — the trailing `{…}` params
// are already covered by findBalancedBraces.
function findInlineChoiceRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = /^>[^\n{]*/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

function findCommentRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = /^[ \t]*\/\/[^\n]*/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

/**
 * `id:` / `id!:` opening the first line a paragraph shows: its speaker, read as the checks read it.
 * Comment lines drop out without breaking the paragraph; anchors, choices, row numbers and
 * action-only lines are passed over.
 */
function findSpeakerRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let atParagraphStart = true;
  let offset = 0;
  for (const line of stripCodeBlocks(text).split('\n')) {
    const t = line.trim();
    if (isCommentLine(line)) { /* dropped */ }
    else if (!t) atParagraphStart = true;
    else if (t.startsWith('&') || t.startsWith('>') || /^\d+$/.test(t) || (t.startsWith('{') && t.endsWith('}'))) { /* not prose */ }
    else if (atParagraphStart) {
      atParagraphStart = false;
      const m = /^(\w+)!?:(?=\s)/.exec(line);
      if (m && !/^\d+$/.test(m[1])) ranges.push([offset, offset + m[0].length]);
    }
    offset += line.length + 1;
  }
  return ranges;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findSearchRanges(text: string, query: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  if (!query) return ranges;
  const re = new RegExp(escapeRegex(query), 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) break;
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

function findEmphasisRanges(text: string): { double: Array<[number, number]>; single: Array<[number, number]> } {
  const double: Array<[number, number]> = [];
  const single: Array<[number, number]> = [];
  // Mask text tags first: the `*` in `[cps=*3]` is a multiplier, not an italic marker.
  for (const [s, e] of findTextTagRanges(text)) {
    text = text.slice(0, s) + ' '.repeat(e - s) + text.slice(e);
  }
  const doubleRe = /\*\*([^*\n]+?)\*\*/g;
  let m: RegExpExecArray | null;
  while ((m = doubleRe.exec(text)) !== null) {
    double.push([m.index, m.index + m[0].length]);
  }
  const singleRe = /\*([^*\n]+?)\*/g;
  while ((m = singleRe.exec(text)) !== null) {
    const s = m.index;
    const e = m.index + m[0].length;
    const overlaps = double.some(([ds, de]) => !(e <= ds || s >= de));
    if (!overlaps) single.push([s, e]);
  }
  return { double, single };
}

// `++text++` (altered state) / `+text+` (initial state) — mirrors the runtime
// resolveTextStyles guards, so what colors here is exactly what styles in game:
// the single-`+` opener can't follow a word char or lead into a digit, and the
// closer must end a word ("+43 health", "a+b+c", "C++" all stay plain).
function findStateRanges(text: string): { altered: Array<[number, number]>; initial: Array<[number, number]> } {
  const altered: Array<[number, number]> = [];
  const initial: Array<[number, number]> = [];
  let m: RegExpExecArray | null;
  const alteredRe = /\+\+([^+\n]+?)\+\+/g;
  while ((m = alteredRe.exec(text)) !== null) {
    altered.push([m.index, m.index + m[0].length]);
  }
  const initialRe = /(?<![\w+])\+([^\s+\d][^+\n]*?)\+(?![\w+])/g;
  while ((m = initialRe.exec(text)) !== null) {
    initial.push([m.index, m.index + m[0].length]);
  }
  return { altered, initial };
}

// Per-token visual style strings (paint into the overlay).
//
// IMPORTANT: paint-only properties here (color, background, text-shadow,
// box-shadow, border-radius, text-decoration). Anything that changes the font — `font-style`,
// `font-weight`, `font-variant`… — starts a new shaping run in the overlay,
// while the textarea shapes the line as one run. Kerning and contextual
// alternates then differ at the boundary (Inter swaps `*` for the 2px wider
// `asterisk.case` before a capital — an italic `Word` in `*Word*` cut the
// `*` off from the `W`, so only the textarea got the wide glyph), the
// textarea wraps a word earlier, and the caret sits a word away from the
// painted text for the rest of the paragraph. Faux-bold is a `text-shadow`,
// emphasis is a color.
const FAUX_BOLD = 'text-shadow:0.03em 0 0 currentColor';
const STYLE_EMPHASIS = 'color:var(--editor-ink-brown)';
const STYLE_BRACE = `color:var(--editor-ink-purple);${FAUX_BOLD}`;
const STYLE_ANCHOR = `color:var(--editor-ink-violet);${FAUX_BOLD}`;
const STYLE_TEXT_TAG = `color:var(--editor-ink-teal);${FAUX_BOLD}`;
const STYLE_EFFECT_TAG = `color:var(--editor-ink-orange);${FAUX_BOLD}`;
const STYLE_PLACEHOLDER = `color:var(--editor-ink-green);${FAUX_BOLD}`;
const STYLE_RECORD = `color:var(--editor-ink-blue);${FAUX_BOLD}`;
const STYLE_COMMENT = 'color:var(--editor-text-faint)';
const STYLE_CHOICE = `color:var(--editor-ink-red);${FAUX_BOLD}`;
// A name tag: a tinted chip, padded by a spread shadow so no glyph moves.
const SPEAKER_TINT = 'color-mix(in srgb, var(--editor-ink-pink) 14%, transparent)';
const STYLE_SPEAKER = `color:var(--editor-ink-pink);background:${SPEAKER_TINT};box-shadow:0 0 0 2px ${SPEAKER_TINT};border-radius:3px;${FAUX_BOLD}`;
// A scene, anchor, room or template a click opens: a link-blue chip, underlined.
const LINK_TINT = 'color-mix(in srgb, var(--editor-ink-blue) 18%, transparent)';
const STYLE_LINK = `background:${LINK_TINT};box-shadow:0 0 0 2px ${LINK_TINT};border-radius:3px;text-decoration:underline;text-decoration-color:color-mix(in srgb, var(--editor-ink-blue) 60%, transparent);text-underline-offset:2px`;
// Any other entry a click opens (an asset, item, record…): a tint of the ink it sits in.
const ENTRY_TINT = 'color-mix(in srgb, currentColor 13%, transparent)';
const STYLE_ENTRY_LINK = `background:${ENTRY_TINT};box-shadow:0 0 0 2px ${ENTRY_TINT};border-radius:3px`;
const STYLE_SEARCH = 'background:#fff59d;color:#000';
const STYLE_INITIAL = `color:#a100ff;${FAUX_BOLD}`;
const STYLE_ALTERED = `color:#c95500;${FAUX_BOLD}`;
// Lint marks are paint-only (underline + tint) so glyph metrics stay identical
// to the textarea's.
const STYLE_ISSUE = 'text-decoration:underline wavy #d32f2f;text-decoration-skip-ink:none;background:rgba(211,47,47,0.14)';
const STYLE_WARNING = 'text-decoration:underline wavy #d99a00;text-decoration-skip-ink:none;background:rgba(232,165,0,0.16)';

const LINK_MARK: Record<ContentLink['kind'], number> = { block: 1, character: 2, entry: 3 };
const LINK_STYLES = ['', STYLE_LINK, STYLE_SPEAKER, STYLE_ENTRY_LINK];

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderOverlay(
  text: string,
  hls: Highlight[],
  issues: IssueRange[],
  flash: [number, number] | null,
  links: ContentLink[],
): string {
  if (!text) return '';
  const len = text.length;
  const linkMark = new Uint8Array(len);
  const tokenStyle: Array<string | null> = new Array(len).fill(null);
  const emStyle: Array<string | null> = new Array(len).fill(null);
  const strongStyle: Array<string | null> = new Array(len).fill(null);
  const hlBg: Array<string | null> = new Array(len).fill(null);
  // 0 = plain, 1 = lint error, 2 = lint warning; an error wins where the two overlap. The issue
  // being revealed also flashes, in its own severity's color (an error's where it has none).
  const issueMark = new Uint8Array(len);
  const flashMark = new Uint8Array(len);
  for (const [s, e, sev] of issues) {
    const last = Math.min(e, len);
    const mark = sev === 'warning' ? 2 : 1;
    for (let i = Math.max(s, 0); i < last; i++) if (issueMark[i] !== 1) issueMark[i] = mark;
  }
  if (flash) {
    const last = Math.min(flash[1], len);
    for (let i = Math.max(flash[0], 0); i < last; i++) {
      flashMark[i] = 1;
      if (!issueMark[i]) issueMark[i] = 1;
    }
  }

  for (const r of hls) {
    const bg = HL_BG[r.color];
    if (!bg) continue;
    const last = Math.min(r.end, len);
    for (let i = Math.max(r.start, 0); i < last; i++) hlBg[i] = bg;
  }

  const setTok = (style: string, ranges: Array<[number, number]>) => {
    for (const [s, e] of ranges) {
      const last = Math.min(e, len);
      for (let i = Math.max(s, 0); i < last; i++) tokenStyle[i] = style;
    }
  };

  // Choice first: placeholders / records / braces inside a label keep their own
  // color by overwriting it per-character below. Same for +/++ state spans —
  // tokens nested inside (e.g. `++|$color|++`) overwrite per-char.
  setTok(STYLE_CHOICE, findInlineChoiceRanges(text));
  const stateRanges = findStateRanges(text);
  setTok(STYLE_ALTERED, stateRanges.altered);
  setTok(STYLE_INITIAL, stateRanges.initial);
  setTok(STYLE_BRACE, findBalancedBraces(text));
  setTok(STYLE_ANCHOR, findAnchorRanges(text));
  setTok(STYLE_TEXT_TAG, findTextTagRanges(text));
  setTok(STYLE_EFFECT_TAG, findEffectTagRanges(text));
  setTok(STYLE_PLACEHOLDER, findPlaceholderRanges(text));
  setTok(STYLE_RECORD, findRecordRanges(text));
  setTok(STYLE_COMMENT, findCommentRanges(text));
  setTok(STYLE_SPEAKER, findSpeakerRanges(text));

  // 0 = plain, 1 = a dungeon block (scene, anchor, room, template), 2 = character (a name tag), 3 = any
  // other entry. A speaker tag is a name tag already: one chip over `id:`, not a second one inside it.
  for (const { start, end, kind } of links) {
    if (kind === 'character' && tokenStyle[start] === STYLE_SPEAKER) continue;
    linkMark.fill(LINK_MARK[kind], Math.max(start, 0), Math.min(end, len));
  }

  const sq = dungeonSearchQuery.value.trim();
  if (sq) setTok(STYLE_SEARCH, findSearchRanges(text, sq));
  const sf = dungeonStructuredFilter.value;
  if (sf?.name) setTok(STYLE_SEARCH, findStructuredRanges(text, sf.kind, sf.name));

  const { double, single } = findEmphasisRanges(text);
  // Standard markdown: `**text**` → bold (faux, text-shadow), `*text*` →
  // italic (painted as a color — see the style constants above).
  // Markers (`*` / `**`) are EXCLUDED from the styled range so the asterisks
  // render in regular weight. Bolding them via text-shadow made the ink
  // bleed onto adjacent tall glyphs (capital letters), so `*Word*` looked
  // denser than `*word*`. With markers in regular weight only the inner
  // content carries emphasis and the markers read uniformly.
  for (const [s, e] of double) {
    if (e - s < 5) continue; // need at least `**x**`
    for (let i = s + 2; i < e - 2 && i < len; i++) strongStyle[i] = FAUX_BOLD;
  }
  for (const [s, e] of single) {
    if (e - s < 3) continue; // need at least `*x*`
    for (let i = s + 1; i < e - 1 && i < len; i++) emStyle[i] = STYLE_EMPHASIS;
  }

  let out = '';
  let i = 0;
  while (i < len) {
    const t = tokenStyle[i];
    const eS = emStyle[i];
    const sS = strongStyle[i];
    const h = hlBg[i];
    const im = issueMark[i];
    const fm = flashMark[i];
    const lm = linkMark[i];
    let j = i + 1;
    while (j < len
      && linkMark[j] === lm
      && tokenStyle[j] === t
      && emStyle[j] === eS
      && strongStyle[j] === sS
      && hlBg[j] === h
      && issueMark[j] === im
      && flashMark[j] === fm) {
      j++;
    }
    const chunk = escHtml(text.slice(i, j));
    const parts: string[] = [];
    if (t) parts.push(t);
    if (eS && !t) parts.push(eS);  // token color wins over emphasis color
    if (sS && !t) parts.push(sS);  // token bold wins; emph bold otherwise
    if (lm) parts.push(LINK_STYLES[lm]);
    if (h) parts.push(`background-color:${h}`);
    if (im) parts.push(im === 2 ? STYLE_WARNING : STYLE_ISSUE);
    // Search chunks carry a real class so the popup's match counter and
    // prev/next navigation can find them via querySelectorAll('.at-search').
    const classes: string[] = [];
    if (t === STYLE_SEARCH) classes.push('at-search');
    if (fm) classes.push(im === 2 ? 'at-issue-flash at-issue-flash--warning' : 'at-issue-flash');
    const cls = classes.length ? ` class="${classes.join(' ')}"` : '';
    out += parts.length ? `<span${cls} style="${parts.join(';')}">${chunk}</span>` : chunk;
    i = j;
  }
  // Trailing space so a final '\n' shows as a visible empty line in <pre>
  // (otherwise pre collapses the trailing newline).
  if (text.endsWith('\n')) out += ' ';
  return out;
}

// =====================================================================
// Reactive state — innerText is the textarea value; highlights live in a
// side-channel keyed by innerText offsets.
// =====================================================================

const innerText = ref('');
const highlights = ref<Highlight[]>([]);
const lastEmitted = ref('');

function syncFromModelValue(mv: string) {
  if (mv === lastEmitted.value) return;
  const { text, hls } = parseModelValue(mv ?? '');
  innerText.value = text;
  highlights.value = hls;
  lastEmitted.value = mv ?? '';
}
syncFromModelValue(props.modelValue ?? '');

watch(() => props.modelValue, (mv) => syncFromModelValue(mv ?? ''));

function commitState(newText: string, newHls: Highlight[]) {
  innerText.value = newText;
  highlights.value = newHls;
  const serialized = serializeModelValue(newText, newHls);
  if (serialized === lastEmitted.value) return;
  lastEmitted.value = serialized;
  emit('update:modelValue', serialized);
}

// Lint offsets arrive in modelValue coordinates; the textarea/overlay show
// innerText with the `<span class="hl-…">` markup removed. The parser records
// exactly which tag spans it stripped, so the mapping is exact for any
// incoming markup. Lazy: only evaluated while there are ranges to place.
const removedSpans = computed(() => parseModelValue(lastEmitted.value).removed);

const NO_RANGES: IssueRange[] = [];
const innerIssueRanges = computed<IssueRange[]>(() => {
  const ranges = props.issueRanges;
  if (!ranges || ranges.length === 0) return NO_RANGES;
  const spans = removedSpans.value;
  const len = innerText.value.length;
  return ranges.map(([s, e, sev]) => {
    const is = modelToInnerOffset(spans, s, len);
    const ie = Math.max(is + 1, modelToInnerOffset(spans, e, len));
    return [is, ie, sev] as IssueRange;
  });
});

const flashRange = ref<[number, number] | null>(null);
let flashTimer: number | null = null;

const overlayHtml = computed(() =>
  renderOverlay(innerText.value, highlights.value, innerIssueRanges.value, flashRange.value, contentLinks.value),
);

// =====================================================================
// Editor host + textarea + scroll sync
// =====================================================================

const hostRef = ref<HTMLElement | null>(null);
const taRef = ref<HTMLTextAreaElement | null>(null);
const overlayRef = ref<HTMLPreElement | null>(null);

const { isActive, activate } = useLazyMount(hostRef);

// Scene ids, anchors and characters that a click opens, painted as links (the textarea exists once active).
const contentLinks = useContentLinks(taRef, () => innerText.value, () => props.assist);

// Put the caret on a lint range, flash it, and scroll its line into view.
// The textarea is sized to its content (no inner scrolling), so the scroll
// has to happen on whichever ancestor scrolls — a throwaway marker at the
// caret's y lets scrollIntoView find that container for us.
async function revealRange(start: number, end: number) {
  activate();
  await nextTick();
  const ta = taRef.value;
  const host = hostRef.value;
  if (!ta || !host) return;
  const spans = removedSpans.value;
  const len = innerText.value.length;
  const s = modelToInnerOffset(spans, start, len);
  const e = Math.max(s + 1, modelToInnerOffset(spans, end, len));
  flashRange.value = [s, e];
  if (flashTimer !== null) window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => {
    flashRange.value = null;
    flashTimer = null;
  }, 1600);
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(s, s);
  const y = measureOffsetTop(ta, s);
  const marker = document.createElement('div');
  marker.style.cssText = `position:absolute;left:0;top:${y}px;width:1px;height:1px;pointer-events:none`;
  host.appendChild(marker);
  marker.scrollIntoView({ behavior: 'instant', block: 'center' });
  marker.remove();
}

watch(() => props.reveal, (r) => {
  if (!r) return;
  const start = r.at.start ?? 0;
  revealRange(start, r.at.end ?? start + 1);
});

function onInput(e: Event) {
  const ta = e.target as HTMLTextAreaElement;
  let newText = ta.value;
  const oldText = innerText.value;

  // Diff: longest common prefix / suffix.
  let prefix = 0;
  const minLen = Math.min(oldText.length, newText.length);
  while (prefix < minLen && oldText[prefix] === newText[prefix]) prefix++;
  let oldSuffix = oldText.length;
  let newSuffix = newText.length;
  while (oldSuffix > prefix && newSuffix > prefix
    && oldText[oldSuffix - 1] === newText[newSuffix - 1]) {
    oldSuffix--;
    newSuffix--;
  }
  let insertedLen = newSuffix - prefix;

  // Auto-curly-quote: substitute the inserted char in-place if it's a
  // single-char quote insertion and the surrounding context calls for it.
  let caretAfterCommit = -1;
  if (editorSettings.value?.autoCurlyQuotes
    && insertedLen === 1 && oldSuffix === prefix) {
    const inserted = newText[prefix];
    if (inserted === '"' || inserted === "'") {
      const prev = prefix >= 1 ? newText[prefix - 1] : '';
      const isOpening = prev === '' || /[\s(\[{<]/.test(prev);
      const replacement = inserted === '"'
        ? (isOpening ? '“' : '”')
        : (isOpening ? '‘' : '’');
      newText = newText.slice(0, prefix) + replacement + newText.slice(prefix + 1);
      caretAfterCommit = prefix + 1;
    }
  }

  // Auto en dash: when the user types the second `-` of a `--` pair, replace
  // both with `–`. Only fires on a single-char insertion (so paste of `--`
  // is preserved as-is). Caret lands after the inserted en dash.
  if (editorSettings.value?.autoEnDash
    && insertedLen === 1 && oldSuffix === prefix
    && newText[prefix] === '-' && prefix >= 1 && newText[prefix - 1] === '-') {
    newText = newText.slice(0, prefix - 1) + '–' + newText.slice(prefix + 1);
    caretAfterCommit = prefix;
  }

  const newHls = highlights.value
    .map((h) => shiftHighlight(h, prefix, oldSuffix, insertedLen))
    .filter((h): h is Highlight => h !== null);

  commitState(newText, newHls);

  if (caretAfterCommit >= 0) {
    nextTick(() => {
      if (taRef.value) {
        taRef.value.selectionStart = caretAfterCommit;
        taRef.value.selectionEnd = caretAfterCommit;
      }
    });
  }
}

function syncScroll() {
  if (!taRef.value || !overlayRef.value) return;
  overlayRef.value.scrollTop = taRef.value.scrollTop;
  overlayRef.value.scrollLeft = taRef.value.scrollLeft;
}

// =====================================================================
// Floating selection toolbar (manual highlight + bold/italic wrap)
// =====================================================================

useContentAssist(taRef, () => props.assist, undefined, contentLinks);

const floatingRef = ref<HTMLElement | null>(null);
const showToolbar = ref(false);
const virtualRef = shallowRef<{ getBoundingClientRect: () => DOMRect } | null>(null);

const { floatingStyles } = useFloating(virtualRef, floatingRef, {
  placement: 'top',
  middleware: [offset(8), flip(), shift({ padding: 8 })],
  whileElementsMounted: autoUpdate,
});

function updateToolbarFromSelection() {
  const ta = taRef.value;
  if (!ta) {
    showToolbar.value = false;
    virtualRef.value = null;
    return;
  }
  if (ta.selectionStart === ta.selectionEnd) {
    showToolbar.value = false;
    virtualRef.value = null;
    return;
  }
  const rect = ta.getBoundingClientRect();
  const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 20;
  const offsetTop = measureOffsetTop(ta, ta.selectionStart);
  // offsetTop is measured from the mirror's content origin (which mirrors
  // the textarea's). Add the textarea's viewport top, subtract its scroll.
  const top = rect.top + offsetTop - ta.scrollTop;
  virtualRef.value = {
    getBoundingClientRect: () => new DOMRect(rect.left + rect.width / 2, top, 1, lineHeight),
  };
  showToolbar.value = true;
}

function onSelect() {
  // Defer so selection state has settled.
  nextTick(updateToolbarFromSelection);
}

function onBlur() {
  // Hide on blur, but only if focus didn't move into the toolbar.
  setTimeout(() => {
    if (!floatingRef.value?.contains(document.activeElement)) {
      showToolbar.value = false;
      virtualRef.value = null;
    }
  }, 50);
}

// Replace a slice of innerText via `document.execCommand('insertText', ...)`.
// execCommand is the only programmatic textarea-edit path that enters the
// browser's native undo stack (setRangeText / direct `.value =` do not).
// It's deprecated but still universally supported on textareas. After it
// runs, the textarea fires a real `input` event → our onInput runs the
// usual prefix/suffix diff and shifts highlights. Ctrl+Z reverses it
// natively → fires `input` with the prior text → onInput diffs back and
// shifts highlights symmetrically.
function replaceTextRange(
  start: number,
  end: number,
  replacement: string,
  caretPolicy: 'end' | 'select',
) {
  const ta = taRef.value;
  if (!ta) return;
  ta.focus();
  ta.selectionStart = start;
  ta.selectionEnd = end;
  const ok = document.execCommand('insertText', false, replacement);
  if (!ok) {
    // Fallback for browsers / contexts where execCommand is blocked.
    // Loses native undo for this op but keeps the edit working.
    ta.setRangeText(replacement, start, end, caretPolicy === 'end' ? 'end' : 'select');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  // execCommand collapses the selection to the end of the inserted text.
  // Restore the 'select' caret policy if requested.
  if (caretPolicy === 'select') {
    ta.selectionStart = start;
    ta.selectionEnd = start + replacement.length;
  }
}

function wrapSelection(marker: '*' | '**') {
  const ta = taRef.value;
  if (!ta) return;
  const start = ta.selectionStart;
  const end = ta.selectionEnd;
  if (start === end) return;
  const sel = innerText.value.slice(start, end);
  replaceTextRange(start, end, `${marker}${sel}${marker}`, 'end');
  showToolbar.value = false;
}

// Collapse the selection to the end of the just-affected range and dismiss
// the toolbar. Called from applyHighlight after committing — without
// collapse, the still-non-empty selection would re-trigger the toolbar via
// the next select/mouseup event, causing visible flicker.
function dismissToolbarAndCollapse(end: number) {
  showToolbar.value = false;
  virtualRef.value = null;
  nextTick(() => {
    if (!taRef.value) return;
    taRef.value.selectionStart = end;
    taRef.value.selectionEnd = end;
    taRef.value.focus();
  });
}

function applyHighlight(color: HighlightColor | false) {
  const ta = taRef.value;
  if (!ta) return;
  const start = ta.selectionStart;
  const end = ta.selectionEnd;
  if (start === end) return;

  if (color === false) {
    // Clear: split / drop any highlight intersecting the selection.
    const newHls = highlights.value.flatMap((h): Highlight[] => {
      if (h.end <= start || h.start >= end) return [h];
      const out: Highlight[] = [];
      if (h.start < start) out.push({ start: h.start, end: start, color: h.color });
      if (h.end > end) out.push({ start: end, end: h.end, color: h.color });
      return out;
    });
    commitState(innerText.value, newHls);
    dismissToolbarAndCollapse(end);
    return;
  }

  // Toggle off if the selection EXACTLY matches a same-color highlight.
  const exact = highlights.value.find(
    (h) => h.start === start && h.end === end && h.color === color,
  );
  if (exact) {
    commitState(innerText.value, highlights.value.filter((h) => h !== exact));
    dismissToolbarAndCollapse(end);
    return;
  }

  // Drop / clip any overlap regardless of color — the new color wins for
  // the selected range. (If we only clipped same-color, re-coloring an
  // existing highlight would produce overlapping ranges, which the
  // serializer can't emit cleanly: nested spans whose offsets shift each
  // other's splice positions, producing corrupted markup like
  // `<span class="hl-yel</span>low">`.)
  const cleaned = highlights.value.flatMap((h): Highlight[] => {
    if (h.end <= start || h.start >= end) return [h];
    const out: Highlight[] = [];
    if (h.start < start) out.push({ start: h.start, end: start, color: h.color });
    if (h.end > end) out.push({ start: end, end: h.end, color: h.color });
    return out;
  });
  cleaned.push({ start, end, color });
  cleaned.sort((a, b) => a.start - b.start);
  commitState(innerText.value, cleaned);
  dismissToolbarAndCollapse(end);
}

onBeforeUnmount(() => {
  showToolbar.value = false;
  virtualRef.value = null;
  if (flashTimer !== null) window.clearTimeout(flashTimer);
});
</script>

<template>
  <div ref="hostRef" class="plain-editor">
    <template v-if="isActive">
      <pre ref="overlayRef" class="plain-overlay" v-html="overlayHtml" aria-hidden="true"></pre>
      <textarea
        ref="taRef"
        class="plain-input"
        spellcheck="false"
        :value="innerText"
        :placeholder="placeholder"
        @input="onInput"
        @scroll="syncScroll"
        @select="onSelect"
        @keyup="onSelect"
        @mouseup="onSelect"
        @blur="onBlur" />
    </template>
    <div v-else class="plain-placeholder" @click="activate()">{{ innerText || placeholder }}</div>

    <Teleport to="body">
      <div v-show="showToolbar" ref="floatingRef" class="hl-toolbar" :style="floatingStyles">
        <button type="button" class="hl-format hl-format--bold" title="Bold (**text**)"
          @mousedown.prevent="wrapSelection('**')">B</button>
        <button type="button" class="hl-format hl-format--italic" title="Italic (*text*)"
          @mousedown.prevent="wrapSelection('*')">I</button>
        <span class="hl-sep"></span>
        <button v-for="color in HL_COLORS" :key="color" type="button" class="hl-swatch"
          :class="`hl-swatch--${color}`" :title="color"
          @mousedown.prevent="applyHighlight(color)" />
        <button type="button" class="hl-swatch hl-swatch--clear" title="Clear highlight"
          @mousedown.prevent="applyHighlight(false)">
          <i class="pi pi-eraser"></i>
        </button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.plain-editor {
  position: relative;
  display: block;
  width: 100%;
  max-width: 800px;
}

.plain-overlay,
.plain-editor .plain-input {
  font-family: inherit;
  font-size: 0.95rem;
  line-height: 1.5;
  font-weight: 400;
  letter-spacing: 0;
  margin: 0;
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--editor-border);
  border-radius: 3px;
  box-sizing: border-box;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  tab-size: 2;
  -moz-tab-size: 2;
  word-break: break-word;
}

.plain-overlay {
  position: relative;
  margin: 0;
  background: var(--editor-surface);
  color: var(--editor-text);
  pointer-events: none;
  min-height: calc(1.5em + 0.8rem + 2px);
  /* Reset <pre> defaults */
  font-family: inherit;
}

.plain-editor .plain-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  resize: none;
  background: transparent;
  color: transparent;
  caret-color: var(--editor-text);
  outline: none;
  overflow: hidden;
  border-color: transparent;
}

.plain-editor .plain-input::placeholder {
  color: var(--editor-text-faint);
}

.plain-editor .plain-input::selection {
  background: rgba(33, 150, 243, 0.3);
  color: transparent;
}

.plain-placeholder {
  white-space: pre-wrap;
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--editor-border);
  border-radius: 3px;
  box-sizing: border-box;
  cursor: text;
  font-family: inherit;
  font-size: 0.95rem;
  line-height: 1.5;
  min-height: calc(1.5em + 0.8rem + 2px);
  color: var(--editor-text-muted);
  background: var(--editor-surface);
}
</style>

<style>
/* Lint reveal flash — painted into the v-html overlay, so it can't be scoped. */
.at-issue-flash {
  animation: at-issue-flash 1.6s ease-out;
}

@keyframes at-issue-flash {
  0% { background-color: rgba(255, 82, 82, 0.8); }
  40% { background-color: rgba(255, 82, 82, 0.6); }
  100% { background-color: rgba(211, 47, 47, 0.14); }
}

.at-issue-flash--warning {
  animation-name: at-issue-flash-warning;
}

@keyframes at-issue-flash-warning {
  0% { background-color: rgba(255, 190, 40, 0.85); }
  40% { background-color: rgba(255, 190, 40, 0.6); }
  100% { background-color: rgba(232, 165, 0, 0.16); }
}

/* Floating selection toolbar — teleported to <body>, so styles must be
   unscoped to reach it. */
.hl-toolbar {
  display: flex;
  gap: 0.2rem;
  padding: 0.25rem;
  background: #333;
  border-radius: 4px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
  z-index: 10000;
  pointer-events: auto;
}

.hl-swatch {
  width: 1.1rem;
  height: 1.1rem;
  padding: 0;
  border: 1px solid var(--editor-border);
  border-radius: 3px;
  cursor: pointer;
  transition: transform 0.08s ease;
  font-family: inherit;
}

.hl-swatch:hover {
  transform: scale(1.12);
}

.hl-swatch--yellow { background: #fff3a3; }
.hl-swatch--pink   { background: #ffb3b3; }
.hl-swatch--orange { background: #ffd9a3; }
.hl-swatch--green  { background: #b3f5c0; }
.hl-swatch--blue   { background: #cfe8ff; }
.hl-swatch--purple { background: #e5ccff; }

.hl-swatch--clear {
  width: auto;
  padding: 0 0.35rem;
  background: #555;
  color: #eee;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.hl-swatch--clear .pi {
  font-size: 0.78rem;
}

.hl-format {
  min-width: 1.4rem;
  height: 1.4rem;
  padding: 0 0.35rem;
  background: var(--editor-surface-sunken);
  border: 1px solid var(--editor-border);
  border-radius: 3px;
  cursor: pointer;
  color: var(--editor-text);
  font-family: inherit;
  font-size: 0.8rem;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.1s ease;
}

.hl-format:hover {
  background: var(--editor-surface);
}

.hl-format--bold {
  font-weight: 700;
}

.hl-format--italic {
  font-style: italic;
  font-weight: 600;
}

.hl-sep {
  width: 1px;
  align-self: stretch;
  margin: 0.1rem 0.15rem;
  background: var(--editor-surface-hover);
}
</style>
