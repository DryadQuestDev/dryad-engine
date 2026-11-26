/// <reference path="../dtypes.d.ts" />

// The fishing screen, in the game_state slot. It draws the water's background with the cover fit and
// maps the simulation's picture fractions onto it, so the fish stay on the water on any screen shape.
// The rod, line, bobber and shadows are positioned elements and one SVG, moved every frame by hand
// (no reactive render at 60 fps); the hint, counters and cards are reactive. Styles in css/fishing.css.

import { session } from '../fishing-session.mjs';
import { createFishingSim } from '../fishing-sim.mjs';
import { coverFit } from '../fishing-geometry.mjs';

const { game, vue } = window.engine;
const { defineComponent, ref, reactive, computed, onMounted, onBeforeUnmount, markRaw } = vue;
const { ItemCard, ItemSlot } = window.engine.components;

const STEP = 1 / 60;

/** @param {string} key */
const line = (key, params) => game.getLine(`fishing.${key}`, params);

/** @param {number | number[]} pattern */
function buzz(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch (e) { /* no vibration */ }
}

function reducedEffects() {
  return document.body.classList.contains('reduced-effects');
}

/**
 * Display items for a list of item ids, one per kind with its count, for the engine's ItemSlot (icon,
 * rarity border, count, and the item card on hover). Never added to any inventory.
 * @param {string[]} ids
 * @returns {Item[]}
 */
function displayItems(ids) {
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  const out = [];
  for (const [id, n] of counts) {
    try {
      const item = game.createItem(id);
      item.quantity = n;
      out.push(markRaw(item));
    } catch (e) {
      console.error(`[fishing] cannot show "${id}"`, e);
    }
  }
  return out;
}

export const FishingScreen = defineComponent({
  components: { ItemCard, ItemSlot },
  setup() {
    const s = session.value;
    const cfg = (() => {
      try {
        return game.getData('plugins_data/fishing/config') || {};
      } catch (e) {
        return {};
      }
    })();
    const dev = game.isDevMode();

    const stage = ref(null), shadowsEl = ref(null), rodPath = ref(null), gripPath = ref(null), linePath = ref(null);
    const rodGroup = ref(null), bob = ref(null), drops = ref(null), tensionFill = ref(null), svg = ref(null);
    const cue = ref(null), rodImg = ref(null);
    const rodImage = cfg.rod_image || '', bobberImage = cfg.bobber_image || '';
    let cueKey = '';

    const ui = reactive({
      hint: '',
      now: false,
      fishLeft: s?.stock.length ?? 0,
      bait: session.hooks?.baitCount() ?? 0,
      baitImage: session.hooks?.baitImage() ?? '',
      reeling: false,
      danger: false,
      /** @type {null | { kind: 'catch', item: Item | null, isNew: boolean } | { kind: 'done', items: Item[], reason: string }} */
      card: null,
      areaPoints: '',
      fontSize: 14,
    });

    const box = { W: 0, H: 0, fit: { scale: 1, ox: 0, oy: 0, dw: 1, dh: 1 } };
    const bgStyle = ref({});
    /** @type {Map<number, HTMLElement>} */
    const shadowEls = new Map();
    let sim = null, raf = 0, last = 0, acc = 0, observer = null, holdingSound = false;

    function sound(key) {
      const id = cfg[`sound_${key}`];
      if (id) game.playSounds(id);
    }

    // picture fractions ↔ stage pixels
    const toPx = (x, y) => [box.fit.ox + x * box.fit.dw, box.fit.oy + y * box.fit.dh];
    const toPic = (px, py) => [(px - box.fit.ox) / box.fit.dw, (py - box.fit.oy) / box.fit.dh];

    function splash(at, n) {
      if (reducedEffects() || !drops.value) return;
      const [x, y] = toPx(at[0], at[1]);
      for (let i = 0; i < n; i++) {
        const d = document.createElement('div');
        d.className = 'fishing-drop';
        d.style.left = `${x}px`;
        d.style.top = `${y}px`;
        d.style.setProperty('--dx', `${(Math.random() * 3.2 - 1.6).toFixed(2)}em`);
        d.style.setProperty('--dy', `${(-0.8 - Math.random() * 1.6).toFixed(2)}em`);
        drops.value.appendChild(d);
        setTimeout(() => d.remove(), 600);
      }
    }

    function dip() {
      bob.value?.classList.add('dip');
      setTimeout(() => bob.value?.classList.remove('dip'), 170);
    }

    /** @param {string} type @param {any} e */
    function onEvent(type, e) {
      const hooks = session.hooks;
      switch (type) {
        case 'hint':
          ui.hint = e.key ? line(e.key) : '';
          ui.now = !!e.now;
          break;
        case 'shadow_add': {
          const el = document.createElement('div');
          el.className = `fishing-shadow${e.shadow.p.size > 1.6 ? ' big' : ''}`;
          el.innerHTML = '<i></i>';
          shadowsEl.value?.appendChild(el);
          shadowEls.set(e.shadow.uid, el);
          break;
        }
        case 'shadow_remove':
          shadowEls.get(e.shadow.uid)?.remove();
          shadowEls.delete(e.shadow.uid);
          break;
        case 'cast':
          sound('cast');
          break;
        case 'land':
          splash(e.at, 4);
          sound('splash');
          break;
        case 'nibble':
          dip();
          buzz(8);
          break;
        case 'bite':
          splash(e.at, 5);
          buzz(45);
          sound('bite');
          break;
        case 'hooked':
          ui.reeling = true;
          buzz(25);
          hooks?.hooked(e.id);
          break;
        case 'hold':
          if (e.on && !holdingSound && cfg.sound_reel) {
            game.playSounds(cfg.sound_reel);
            holdingSound = true;
          } else if (!e.on && holdingSound) {
            game.stopSounds(cfg.sound_reel);
            holdingSound = false;
          }
          break;
        case 'thrash':
          splash(e.at, 7);
          buzz(18);
          sound('splash');
          break;
        case 'splash':
          splash(e.at, e.n);
          break;
        case 'caught': {
          stopReel();
          buzz([30, 40, 30]);
          sound('catch');
          const landed = hooks?.land(e.id);
          ui.fishLeft = e.fishLeft;
          ui.card = { kind: 'catch', item: landed?.item ? markRaw(landed.item) : null, isNew: !!landed?.isNew };
          if (e.coached) hooks?.coached();
          break;
        }
        case 'lost':
          stopReel();
          if (e.reason === 'snap') {
            buzz(140);
            sound('snap');
          }
          ui.fishLeft = e.fishLeft;
          hooks?.lose(e.id, e.reason);
          if (e.coached) hooks?.coached();
          break;
        case 'card_hide':
          ui.card = null;
          break;
        case 'done':
          stopReel();
          // Stopping (✕, Esc) just leaves. The card is for a spot fished out or a bag out of bait,
          // and lists every fish landed at this spot, on this visit and before.
          if (e.reason === 'left') {
            close();
            break;
          }
          ui.card = {
            kind: 'done',
            items: displayItems(hooks?.spotCaught() ?? e.caught),
            reason: e.reason,
          };
          break;
        case 'close':
          close();
          break;
      }
    }

    function stopReel() {
      ui.reeling = false;
      ui.danger = false;
      if (holdingSound) {
        game.stopSounds(cfg.sound_reel);
        holdingSound = false;
      }
    }

    function layout() {
      const el = stage.value;
      if (!el || !s) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      box.W = r.width;
      box.H = r.height;
      box.fit = coverFit(box.W, box.H, s.imageWidth, s.imageHeight);
      bgStyle.value = {
        left: `${box.fit.ox}px`, top: `${box.fit.oy}px`, width: `${box.fit.dw}px`, height: `${box.fit.dh}px`,
      };
      ui.fontSize = Math.max(10, Math.min(22, box.H / 26));
      svg.value?.setAttribute('viewBox', `0 0 ${box.W} ${box.H}`);
      ui.areaPoints = s.polygon.map(([x, y]) => toPx(x, y).map((v) => v.toFixed(1)).join(',')).join(' ');
      // The water the player can reach: on screen, under the HUD band, clear of the edges.
      const [l, t] = toPic(box.W * 0.02, box.H * 0.17);
      const [rr, b] = toPic(box.W * 0.98, box.H * 0.96);
      sim?.setView({ l, t, r: rr, b }, toPic(box.W * 0.76, 0)[0]);
    }

    // ── render ──
    function tipRest() {
      return [box.W * 0.76, box.H * 0.5];
    }
    function persp(y) {
      const bb = sim.bounds;
      const v = (y - bb.t) / (bb.h || 1);
      return 0.62 + 0.5 * Math.max(0, Math.min(1.1, v));
    }
    function render() {
      if (!sim || !box.W) return;
      const st = sim.state, H = box.H, W = box.W;
      const hookedUid = st.hooked?.s.uid;
      for (const sh of st.shadows) {
        const el = shadowEls.get(sh.uid);
        if (!el) continue;
        let x, y, a = sh.a, pyFrac;
        if (sh.uid === hookedUid) {
          const p = sim.fishPos();
          [x, y] = toPx(p[0], p[1]);
          pyFrac = p[1];
          const tip = tipRest();
          a = Math.atan2(y - tip[1], x - tip[0]);
        } else {
          [x, y] = toPx(sh.x, sh.y);
          pyFrac = sh.y;
        }
        const len = H * 0.085 * sh.p.size;
        el.style.setProperty('--len', `${len.toFixed(1)}px`);
        el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${a.toFixed(3)}rad) scale(${persp(pyFrac).toFixed(3)})`;
        el.style.opacity = sh.alpha.toFixed(2);
        el.classList.toggle('shiver', sh.uid === hookedUid && !!(st.hooked.warn || st.hooked.thrash));
      }

      const tip = tipRest(), base = [W * 0.9, H * 1.04];
      const bobEl = bob.value;
      let bx = 0, by = 0, T = 0, show = false;
      if (st.phase === 'flying' && st.bob) {
        const k = Math.min(1, st.fly.t), [tx, ty] = toPx(st.bob[0], st.bob[1]);
        bx = tip[0] + (tx - tip[0]) * k;
        by = tip[1] + (ty - tip[1]) * k - Math.sin(k * Math.PI) * H * 0.16;
        show = true;
      } else if (st.hooked) {
        const p = sim.fishPos();
        [bx, by] = toPx(p[0], p[1]);
        T = st.hooked.T;
        show = true;
      } else if (st.bob) {
        [bx, by] = toPx(st.bob[0], st.bob[1]);
        show = true;
      }
      if (bobEl) {
        bobEl.style.display = show ? 'block' : 'none';
        bobEl.classList.toggle('float', st.phase === 'wait');
        bobEl.classList.toggle('sunk', st.phase === 'bite' || !!st.hooked);
        bobEl.classList.toggle('hooked', !!st.hooked);
        if (show) bobEl.style.transform = `translate(${bx.toFixed(1)}px,${by.toFixed(1)}px)`;
      }
      // The move to make sits beside the bobber, where the player is looking: Tap! on the bite, Hold
      // while reeling, Let go! on a thrash. It flips to the bobber's left near the rod.
      const cueEl = cue.value;
      if (cueEl) {
        const key = st.phase === 'bite' ? 'cue_tap'
          : st.hooked ? (st.hooked.warn || st.hooked.thrash ? 'let_go' : 'cue_hold') : '';
        if (key !== cueKey) {
          cueKey = key;
          cueEl.style.display = key ? 'block' : 'none';
          cueEl.classList.toggle('tap', key === 'cue_tap');
          cueEl.classList.toggle('warn', key === 'let_go');
          if (key) cueEl.firstElementChild.textContent = line(key);
        }
        if (key) {
          const left = bx > W * 0.72;
          cueEl.style.transform = `translate(${bx.toFixed(1)}px,${by.toFixed(1)}px) translate(${left ? 'calc(-100% - 1.1em)' : '1.1em'},-50%)`;
        }
      }
      // the tip leans toward the fish as the tension rises
      const tx = tip[0] + (show ? (bx - tip[0]) * 0.06 * T : 0), ty = tip[1] + T * H * 0.05;
      const mx = (base[0] + tx) / 2, my = (base[1] + ty) / 2;
      const bend = H * (0.02 + 0.09 * T), cx = mx - bend * 0.55, cy = my - bend;
      const img = rodImg.value;
      if (img && img.naturalWidth) {
        // The picture's bottom-right corner is the butt and its top-left the tip: turn and scale it so
        // the butt sits on the rod's base and the tip on the leaning tip, where the line starts.
        const w = img.naturalWidth, h = img.naturalHeight;
        const angle = Math.atan2(ty - base[1], tx - base[0]) - Math.atan2(-h, -w);
        const k = Math.hypot(tx - base[0], ty - base[1]) / Math.hypot(w, h);
        img.style.width = `${w}px`;
        img.style.height = `${h}px`;
        img.style.left = `${(base[0] - w).toFixed(1)}px`;
        img.style.top = `${(base[1] - h).toFixed(1)}px`;
        img.style.transform = `rotate(${angle.toFixed(4)}rad) scale(${k.toFixed(4)})`;
        img.classList.toggle('shake', !!(st.hooked && st.hooked.thrash) && !reducedEffects());
      } else {
        rodPath.value?.setAttribute('d', `M${base[0]},${base[1]} Q${cx},${cy} ${tx},${ty}`);
        rodPath.value?.setAttribute('stroke-width', Math.max(2.5, H * 0.014).toFixed(1));
        gripPath.value?.setAttribute('d', `M${base[0]},${base[1]} L${base[0] + (cx - base[0]) * 0.32},${base[1] + (cy - base[1]) * 0.32}`);
        gripPath.value?.setAttribute('stroke-width', Math.max(4, H * 0.022).toFixed(1));
      }
      if (show) {
        const sag = st.phase === 'flying' ? H * 0.02 : H * (0.09 * (1 - T) + 0.005);
        linePath.value?.setAttribute('d', `M${tx},${ty} Q${(tx + bx) / 2},${Math.max(ty, by) + sag} ${bx},${by}`);
      } else {
        linePath.value?.setAttribute('d', `M${tx},${ty} L${tx},${ty + H * 0.12}`);
      }
      rodGroup.value?.classList.toggle('shake', !!(st.hooked && st.hooked.thrash) && !reducedEffects());
      if (st.hooked && tensionFill.value) {
        tensionFill.value.style.clipPath = `inset(0 ${((1 - st.hooked.T) * 100).toFixed(1)}% 0 0)`;
        ui.danger = st.hooked.T > 0.8;
      }
    }

    function frame(now) {
      acc += Math.min(0.1, (now - last) / 1000);
      last = now;
      while (acc >= STEP) {
        sim.step(STEP);
        acc -= STEP;
      }
      render();
      raf = requestAnimationFrame(frame);
    }

    // ── input ──
    function local(e) {
      const r = stage.value.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    }
    let lastPic = null;
    function onPointerDown(e) {
      if (e.target.closest?.('.fishing-ui, .fishing-card-items')) return;
      if (e.button !== undefined && e.button > 0) return;
      e.preventDefault();
      stage.value?.focus({ preventScroll: true });
      try {
        stage.value.setPointerCapture(e.pointerId);
      } catch (err) { /* capture unavailable */ }
      const [px, py] = local(e);
      lastPic = toPic(px, py);
      sim?.press(lastPic);
    }
    function onRelease() {
      sim?.release();
    }
    function onKeyDown(e) {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat || !sim) return;
        if (sim.state.phase === 'card') sim.proceed();
        else sim.press(sim.state.phase === 'aim' && lastPic && sim.onWater(lastPic) ? lastPic : null);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        leave();
      }
    }
    function onKeyUp(e) {
      if (e.code === 'Space' || e.code === 'Enter') onRelease();
    }
    function onVisibility() {
      sim?.setPaused(document.hidden);
    }

    function leave() {
      sim?.leave();
    }
    function proceed() {
      sim?.proceed();
    }
    function close() {
      // a pinned item card from the end card would outlive the screen
      window.engine.popups?.closePopupsByKey('item:');
      session.hooks?.end();
    }

    // One icon per fish the spot gives, dimmed as they are used: the spot's whole count, so a second
    // visit shows the ones already taken.
    const fishIcons = computed(() => {
      const max = s?.maxFish ?? 0;
      return Array.from({ length: max }, (_, i) => i >= max - ui.fishLeft);
    });
    const doneTitle = computed(() => {
      const c = ui.card;
      if (!c || c.kind !== 'done') return '';
      return c.reason === 'no_bait' ? line('out_of_bait') : c.reason === 'spent' ? line('done_spent') : line('done_left');
    });

    onMounted(() => {
      if (!s) return;
      session.screen = {
        leave,
        /** @param {string} id @param {() => void} [landed] */
        take(id, landed) {
          if (!sim?.take(id, landed)) return false;
          ui.fishLeft = sim.state.fishLeft;
          return true;
        },
      };
      sim = createFishingSim({
        polygon: s.polygon,
        aspect: s.imageWidth / s.imageHeight,
        stock: s.stock,
        bait: s.bait ? {
          has: () => !!session.hooks?.hasBait(),
          use: () => {
            const ok = !!session.hooks?.useBait();
            ui.bait = session.hooks?.baitCount() ?? 0;
            ui.baitImage = session.hooks?.baitImage() ?? ui.baitImage;
            return ok;
          },
        } : null,
        coach: s.coach,
        onEvent,
      });
      observer = new ResizeObserver(layout);
      observer.observe(stage.value);
      layout();
      window.addEventListener('blur', onRelease);
      document.addEventListener('visibilitychange', onVisibility);
      stage.value.focus({ preventScroll: true });
      last = performance.now();
      raf = requestAnimationFrame(frame);
      if (dev) /** @type {any} */ (window).__fishing = sim;
    });

    onBeforeUnmount(() => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('blur', onRelease);
      document.removeEventListener('visibilitychange', onVisibility);
      stopReel();
      if (session.screen?.leave === leave) session.screen = null;
      if (dev && /** @type {any} */ (window).__fishing === sim) delete /** @type {any} */ (window).__fishing;
    });

    return {
      s, dev, ui, bgStyle, fishIcons, doneTitle, line,
      stage, shadowsEl, rodPath, gripPath, linePath, rodGroup, bob, drops, tensionFill, svg, cue, rodImg, rodImage, bobberImage,
      onPointerDown, onRelease, onKeyDown, onKeyUp, leave, close, proceed,
    };
  },
  template: `
    <div class="fishing-screen" ref="stage" tabindex="0" :style="{ fontSize: ui.fontSize + 'px' }"
      @pointerdown="onPointerDown" @pointerup="onRelease" @pointercancel="onRelease" @lostpointercapture="onRelease"
      @contextmenu.prevent @keydown="onKeyDown" @keyup="onKeyUp">
      <img v-if="s && s.background" class="fishing-bg" :src="s.background" :style="bgStyle" alt="" draggable="false">
      <div class="fishing-shadows" ref="shadowsEl"></div>
      <svg class="fishing-svg" ref="svg">
        <polygon v-if="dev" class="fishing-area" :points="ui.areaPoints" />
        <g class="fishing-rod-group" ref="rodGroup">
          <path class="fishing-line" ref="linePath" />
          <path v-if="!rodImage" class="fishing-rod" ref="rodPath" />
          <path v-if="!rodImage" class="fishing-grip" ref="gripPath" />
        </g>
      </svg>
      <img v-if="rodImage" class="fishing-rod-img" ref="rodImg" :src="rodImage" alt="" draggable="false">
      <div class="fishing-bob" ref="bob"><img v-if="bobberImage" :src="bobberImage" alt="" draggable="false"><i v-else></i></div>
      <div class="fishing-cue" ref="cue"><span></span></div>
      <div class="fishing-drops" ref="drops"></div>

      <div class="fishing-hint" :class="{ now: ui.now }" v-show="ui.hint">{{ ui.hint }}</div>
      <div class="fishing-tension" v-show="ui.reeling" :class="{ danger: ui.danger }">
        <div class="fishing-tension-fill" ref="tensionFill"></div>
      </div>
      <div class="fishing-counters" v-if="s">
        <div class="fishing-count" :title="line('fish_left')">
          <span v-for="(on, i) in fishIcons" :key="i" class="fishing-count-fish" :class="{ used: !on }"></span>
        </div>
        <div v-if="s.bait" class="fishing-count fishing-bait" :class="{ low: ui.bait <= 2 }" :title="line('bait_left')">
          <img v-if="ui.baitImage" :src="ui.baitImage" alt="">
          <span>×{{ ui.bait }}</span>
        </div>
      </div>
      <button class="fishing-ui fishing-leave" type="button" :title="line('stop')" @pointerdown.stop="leave">✕</button>

      <div class="fishing-card" :class="{ on: !!ui.card, catch: ui.card?.kind === 'catch' }">
        <template v-if="ui.card && ui.card.kind === 'catch'">
          <div v-if="ui.card.isNew" class="fishing-card-new">{{ line('new') }}</div>
          <ItemCard v-if="ui.card.item" class="fishing-card-item" :item="ui.card.item" />
          <div class="fishing-card-sub">{{ line('added') }}</div>
          <button class="fishing-ui fishing-card-close fishing-card-continue" type="button" @pointerdown.stop="proceed">{{ line('continue') }}</button>
        </template>
        <template v-else-if="ui.card && ui.card.kind === 'done'">
          <div class="fishing-card-title">{{ doneTitle }}</div>
          <div v-if="ui.card.items.length" class="fishing-card-row fishing-card-items">
            <ItemSlot v-for="it in ui.card.items" :key="it.id" :item="it" :disabled="true" popup-placement="top" />
          </div>
          <div v-else class="fishing-card-sub">{{ line('nothing_caught') }}</div>
          <button class="fishing-ui fishing-card-close" type="button" @pointerdown.stop="close">{{ line('close') }}</button>
        </template>
      </div>
    </div>
  `,
});
