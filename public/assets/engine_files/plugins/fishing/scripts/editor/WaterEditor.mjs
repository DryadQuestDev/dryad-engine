// Water Editor: the popup of the fishing Spots tab. The spot's background with its water outline drawn
// over it: click to add a corner, drag a corner to move it, right-click a corner (or select it and
// press Delete) to remove it. The outline is saved to water_area as x1, y1, x2, y2… in fractions of
// the picture, the space the fishing screen maps through its cover fit. Dashed frames show what part
// of the picture a 16:9 screen and a phone in a browser show.
// @ts-ignore — editor globals are not typed
const { ref, reactive, computed, watch, onMounted, onBeforeUnmount, defineComponent } = window.__editorVue;
// @ts-ignore
const { editor, FormFieldRenderer, importPluginModule } = window.__editorUtils;

const FIELDS = ['id', 'name', 'background', 'pool'];
// Screen shapes to frame on the picture: [label, width / height]
/** @type {[label: string, aspect: number][]} */
const SHAPES = [['PC 16:9', 16 / 9], ['Phone in a browser', 1554 / 612]];
const HIT = 9;        // px: a click this close to a corner grabs it
const EDGE_HIT = 8;   // px: a click this close to an edge adds a corner on it

export default defineComponent({
  components: { FormFieldRenderer },
  props: ['item', 'coreItem', 'schema', 'subtabId'],
  emits: ['update:item'],
  setup(props, { emit }) {
    const geo = ref(null);
    const assets = ref([]);
    const loadError = ref('');
    const wrap = ref(null);
    const img = reactive({ w: 0, h: 0, ok: false, failed: false });
    const box = reactive({ w: 0, h: 0 });
    const selected = ref(-1);
    const showShapes = ref(true);
    const history = [];

    const water = computed(() => ({ ...(props.coreItem || {}), ...(props.item || {}) }));
    const schema = computed(() => props.schema || {});
    const fields = computed(() => FIELDS.filter((k) => schema.value[k]));
    const extra = computed(() => Object.keys(schema.value).filter((k) => !FIELDS.includes(k) && k !== 'uid' && k !== 'water_area'));

    const asset = computed(() => assets.value.find((a) => a.id === water.value.background) || null);
    const url = computed(() => asset.value?.file_image || '');
    const points = computed(() => (geo.value ? geo.value.toPoints(water.value.water_area) : []));

    function setField(key, value) {
      props.item[key] = value;
      emit('update:item', props.item);
    }
    function setPoints(list, record = true) {
      if (record) history.push(JSON.stringify(water.value.water_area || []));
      if (history.length > 100) history.shift();
      setField('water_area', geo.value.toFlat(list));
    }
    function undo() {
      if (!history.length) return;
      setField('water_area', JSON.parse(history.pop()));
      selected.value = -1;
    }
    function clear() {
      if (!points.value.length) return;
      setPoints([]);
      selected.value = -1;
    }

    // ── the picture, fitted into the panel ──
    watch(url, (u) => {
      img.ok = false;
      img.failed = false;
      if (!u) return;
      const el = new Image();
      el.onload = () => {
        if (url.value !== u) return;
        img.w = el.naturalWidth;
        img.h = el.naturalHeight;
        img.ok = true;
        fit();
      };
      el.onerror = () => {
        if (url.value === u) img.failed = true;
      };
      el.src = u;
    }, { immediate: true });

    let observer = null;
    function fit() {
      const el = wrap.value;
      if (!el || !img.ok) return;
      const r = el.getBoundingClientRect();
      // a margin, so a corner on the picture's edge is not clipped by the panel
      const scale = Math.min((r.width - 20) / img.w, (r.height - 20) / img.h);
      box.w = Math.max(1, Math.floor(img.w * scale));
      box.h = Math.max(1, Math.floor(img.h * scale));
    }

    // picture fractions ↔ box pixels
    const toPx = (p) => [p[0] * box.w, p[1] * box.h];
    const svgPoints = computed(() => points.value.map((p) => toPx(p).map((v) => v.toFixed(1)).join(',')).join(' '));

    // What a screen of this shape shows of the picture with the cover fit, centred.
    const frames = computed(() => {
      if (!img.ok) return [];
      const aspect = img.w / img.h;
      return SHAPES.map(([label, screen]) => {
        let w = 1, h = 1;
        if (screen > aspect) h = aspect / screen;
        else w = screen / aspect;
        return { label, x: ((1 - w) / 2) * box.w, y: ((1 - h) / 2) * box.h, w: w * box.w, h: h * box.h };
      });
    });

    const stats = computed(() => {
      const g = geo.value, list = points.value;
      if (!g || list.length < 3) return '';
      return `${list.length} corners · ${(g.area(list) * 100).toFixed(1)}% of the picture`;
    });

    // ── editing ──
    let drag = null;   // { index, moved, before }
    function local(e) {
      const r = e.currentTarget.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    }
    function hitCorner(px, py) {
      let best = -1, bd = HIT;
      points.value.forEach((p, i) => {
        const [x, y] = toPx(p), d = Math.hypot(x - px, y - py);
        if (d <= bd) {
          bd = d;
          best = i;
        }
      });
      return best;
    }
    // The edge a click lands on: index of the corner to insert after, or -1.
    function hitEdge(px, py) {
      const list = points.value.map(toPx);
      if (list.length < 3) return -1;
      let best = -1, bd = EDGE_HIT;
      for (let i = 0; i < list.length; i++) {
        const a = list[i], b = list[(i + 1) % list.length];
        const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy || 1;
        const k = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
        const d = Math.hypot(a[0] + dx * k - px, a[1] + dy * k - py);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      return best;
    }
    const clamp01 = (v) => Math.max(0, Math.min(1, v));
    function onDown(e) {
      if (e.button === 2) return;
      const [px, py] = local(e);
      const at = [clamp01(px / box.w), clamp01(py / box.h)];
      let index = hitCorner(px, py);
      const before = JSON.stringify(water.value.water_area || []);
      if (index < 0) {
        const list = points.value.slice();
        const edge = hitEdge(px, py);
        if (edge >= 0) {
          list.splice(edge + 1, 0, at);
          index = edge + 1;
        } else {
          list.push(at);
          index = list.length - 1;
        }
        setPoints(list, false);
        drag = { index, moved: true, before };
      } else {
        drag = { index, moved: false, before };
      }
      selected.value = index;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    }
    function onMove(e) {
      if (!drag) return;
      const [px, py] = local(e);
      const list = points.value.slice();
      if (!list[drag.index]) return;
      list[drag.index] = [clamp01(px / box.w), clamp01(py / box.h)];
      drag.moved = true;
      setPoints(list, false);
    }
    function onUp() {
      if (drag?.moved) {
        history.push(drag.before);
        if (history.length > 100) history.shift();
      }
      drag = null;
    }
    function onContext(e) {
      e.preventDefault();
      const [px, py] = local(e);
      const index = hitCorner(px, py);
      if (index >= 0) removeCorner(index);
    }
    function removeCorner(index) {
      const list = points.value.slice();
      list.splice(index, 1);
      setPoints(list);
      selected.value = -1;
    }
    function onKey(e) {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected.value >= 0) {
        e.preventDefault();
        removeCorner(selected.value);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      }
    }

    onMounted(async () => {
      try {
        geo.value = await importPluginModule('fishing', 'scripts/fishing-geometry.mjs');
      } catch (e) {
        loadError.value = `Could not load the fishing geometry: ${e?.message || e}`;
      }
      try {
        assets.value = (await editor.loadFullData('assets')) || [];
      } catch (e) { /* no assets */ }
      observer = new ResizeObserver(fit);
      if (wrap.value) observer.observe(wrap.value);
      window.addEventListener('keydown', onKey);
    });
    onBeforeUnmount(() => {
      observer?.disconnect();
      window.removeEventListener('keydown', onKey);
    });

    return {
      water, schema, fields, extra, asset, url, img, box, wrap, points, svgPoints, frames, stats, selected,
      showShapes, loadError, setField, undo, clear, toPx, onDown, onMove, onUp, onContext,
    };
  },
  template: /*html*/ `
    <div class="fwe">
      <div class="fwe-main">
        <div class="fwe-bar">
          <button class="fwe-btn" @click="undo" title="Undo (Ctrl+Z)">Undo</button>
          <button class="fwe-btn" @click="clear" :disabled="!points.length">Clear</button>
          <button class="fwe-btn" :class="{ on: showShapes }" @click="showShapes = !showShapes" title="What part of the picture each screen shape shows">Screen frames</button>
          <span class="fwe-stats">{{ stats }}</span>
        </div>
        <p class="fwe-hint">Click to add a corner, or on an edge to add one there. Drag a corner to move it; right-click it, or select it and press Delete, to remove it. Outline only the water the fish swim in.</p>
        <div class="fwe-wrap" ref="wrap">
          <div v-if="loadError" class="fwe-msg">{{ loadError }}</div>
          <div v-else-if="!water.background" class="fwe-msg">Pick the spot's background first: the water is outlined on that picture.</div>
          <div v-else-if="img.failed" class="fwe-msg">Cannot load {{ url || water.background }}.</div>
          <div v-else-if="img.ok" class="fwe-stage" :style="{ width: box.w + 'px', height: box.h + 'px' }">
            <img :src="url" alt="" draggable="false">
            <svg :width="box.w" :height="box.h" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp"
              @pointercancel="onUp" @contextmenu="onContext">
              <g v-if="showShapes" class="fwe-frames">
                <g v-for="f in frames" :key="f.label">
                  <rect :x="f.x" :y="f.y" :width="f.w" :height="f.h" />
                  <text :x="f.x + 6" :y="f.y + 14">{{ f.label }}</text>
                </g>
              </g>
              <polygon v-if="points.length > 2" class="fwe-area" :points="svgPoints" />
              <polyline v-else-if="points.length > 1" class="fwe-area open" :points="svgPoints" />
              <circle v-for="(p, i) in points" :key="i" class="fwe-corner" :class="{ sel: i === selected, first: i === 0 }"
                :cx="toPx(p)[0]" :cy="toPx(p)[1]" r="6" />
            </svg>
          </div>
          <div v-else class="fwe-msg">Loading…</div>
        </div>
      </div>
      <div class="fwe-fields">
        <FormFieldRenderer v-for="key in fields" :key="key" :base-field-schema="schema[key]" :field-key="key"
          :item-data="item" :root-schema="schema" :field-id="'fwe-' + key" :modelValue="item[key]"
          @update:modelValue="(v) => setField(key, v)" :is-array-item-id="key === 'id'"
          :parent-core-data-item="coreItem || null" :form-data="item" :force-active="true" />
        <FormFieldRenderer v-for="key in extra" :key="key" :base-field-schema="schema[key]" :field-key="key"
          :item-data="item" :root-schema="schema" :field-id="'fwe-' + key" :modelValue="item[key]"
          @update:modelValue="(v) => setField(key, v)"
          :parent-core-data-item="coreItem || null" :form-data="item" :force-active="true" />
      </div>
    </div>
  `,
});
