<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import type { AssistMode, ContentLink } from '../../../../utility/dungeonEditor/assist';
import { useContentAssist, useContentLinks } from './useContentAssist';

/**
 * The `{params}` field.
 *
 * A textarea purely so a long value soft-wraps instead of scrolling out of
 * sight — the stored value is still ONE line, and must stay that way:
 * `parseText` splits the document on newlines before it matches `/\{.*\}/`,
 * so a params object broken across two lines stops being params, and the
 * half below it lands as prose (on a `~`/`#`/row line that also shifts every
 * id beneath it). Any newline that arrives is therefore folded to a space
 * rather than kept.
 *
 * The author's params run to 170 characters at the top end — mostly one long
 * `if:` condition list rather than many keys — which is why wrapping, not
 * one-key-per-line, is what makes them readable in a narrow column.
 */
const props = defineProps<{
  modelValue?: string;
  placeholder?: string;
  /** Completion and hover for these params, read as this kind; none without. */
  assist?: AssistMode;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const fieldRef = ref<any>(null);

function nativeEl(): HTMLTextAreaElement | null {
  const el = fieldRef.value?.$el ?? fieldRef.value;
  return el instanceof HTMLTextAreaElement ? el : null;
}

const textareaEl = computed(() => nativeEl());

// Scene ids, anchors and characters a click opens: painted by a layer laid over the field with
// the field's own metrics, so each tint sits on its id. The rest of the layer's text is invisible.
const contentLinks = useContentLinks(textareaEl, () => props.modelValue ?? '', () => props.assist);
useContentAssist(textareaEl, () => props.assist, undefined, contentLinks);
const linkSegments = computed(() => {
  const text = props.modelValue ?? '';
  const out: Array<{ text: string; link: ContentLink['kind'] | null }> = [];
  let at = 0;
  for (const { start, end, kind } of contentLinks.value) {
    if (start > at) out.push({ text: text.slice(at, start), link: null });
    out.push({ text: text.slice(start, end), link: kind });
    at = end;
  }
  if (at < text.length) out.push({ text: text.slice(at), link: null });
  return out;
});
const LAYER_PROPS = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'wordSpacing', 'lineHeight', 'tabSize',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'whiteSpace', 'wordBreak', 'overflowWrap', 'textIndent',
] as const;
const layerStyle = shallowRef<Record<string, string>>({});
watch(() => contentLinks.value.length > 0, (has) => {
  const el = nativeEl();
  if (!has || !el) return;
  const cs = getComputedStyle(el);
  layerStyle.value = Object.fromEntries(LAYER_PROPS.map((p) => [p, cs[p]]));
}, { immediate: true });

/**
 * Grow to fit the wrapped text.
 *
 * Not PrimeVue's own `auto-resize`: that sets `height = scrollHeight`, which
 * lands 2px short under `box-sizing: border-box` (the borders it just enclosed
 * are inside that height), so the last line sits clipped behind a scrollbar.
 * Hence the `offsetHeight - clientHeight` border correction.
 */
// Sized by CSS where the browser can (the desktop app can). The JS fallback reads the height back
// after setting it, a forced layout per field: on a big dungeon that froze a switch for seconds.
const sizedByCss = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');

function grow() {
  if (sizedByCss) return;
  const el = nativeEl();
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + (el.offsetHeight - el.clientHeight) + 'px';
}

onMounted(() => nextTick(grow));
// Covers an external change (undo, POV convert, a lint fix) and a card that
// was measured while its lazy-mounted block was still off screen at 0 height.
watch(() => props.modelValue, () => nextTick(grow));

// Paste is the realistic way a newline gets in (copying a line out of the Raw
// view brings its ending along); Enter is intercepted below so the caret
// never sees a break at all.
function onUpdate(value: string | undefined) {
  emit('update:modelValue', (value ?? '').replace(/[\r\n]+/g, ' '));
  nextTick(grow);
}

function onEnter(e: KeyboardEvent) {
  (e.target as HTMLTextAreaElement).blur();
}
</script>

<template>
  <!-- A plain textarea in PrimeVue's dress: a big dungeon mounts hundreds of these, and the
       PrimeVue component cost ten times as much to create (its CSS is loaded by the editor).
       The wrapper takes the parent's classes (size, outline, ink), the textarea inherits the ink. -->
  <div class="params-field">
    <textarea ref="fieldRef" class="p-textarea p-component" :value="props.modelValue ?? ''"
      @input="onUpdate(($event.target as HTMLTextAreaElement).value)"
      :placeholder="props.placeholder ?? '{params}'" rows="1" spellcheck="false"
      @focus="grow" @keydown.enter.prevent="onEnter" />
    <div v-if="contentLinks.length" class="params-links" :style="layerStyle" aria-hidden="true"><template
      v-for="(seg, i) in linkSegments" :key="i"><span v-if="seg.link" class="params-link"
      :class="`params-link--${seg.link}`">{{ seg.text }}</span><template v-else>{{ seg.text }}</template></template></div>
  </div>
</template>

<style scoped>
/* Sized by the parent's classes (flex, min-width), which land on this wrapper. */
.params-field {
  position: relative;
  display: flex;
}

.params-links {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  border-style: solid;
  border-color: transparent;
  color: transparent;
  pointer-events: none;
  overflow: hidden;
}

/* Over the text, so a light tint: the field's own text and caret show through it. */
.params-link {
  border-radius: 3px;
}

.params-link--block {
  background: color-mix(in srgb, var(--editor-ink-blue) 18%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--editor-ink-blue) 18%, transparent);
  text-decoration: underline;
  text-decoration-color: var(--editor-ink-blue);
  text-underline-offset: 2px;
}

/* Any other entry: a tint of the field's own ink. */
.params-link--entry {
  background: color-mix(in srgb, var(--editor-ink-purple) 13%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--editor-ink-purple) 13%, transparent);
}

/* A name tag, as a speaker shows: its pink is painted right over the field's own glyphs. */
.params-link--character {
  color: var(--editor-ink-pink);
  background: color-mix(in srgb, var(--editor-ink-pink) 14%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--editor-ink-pink) 14%, transparent);
  text-shadow: 0.03em 0 0 currentColor;
}

textarea {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  /* The parent colors and weighs the field through the wrapper's classes. */
  color: inherit;
  font-weight: inherit;
  /* The box sizes itself; a manual drag would leave a height the row never
     gets back. `overflow-y: hidden` keeps a scrollbar from flashing in
     during the grow. */
  resize: none;
  overflow: hidden;
  field-sizing: content;
}
</style>
