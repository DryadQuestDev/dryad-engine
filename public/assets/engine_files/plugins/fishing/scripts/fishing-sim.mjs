// The fishing session's simulation: fish, bobber, bite and the reel fight. No DOM and no engine, so
// a headless check can play it. Step it at a fixed 60 steps a second (FishingScreen does) so a slow
// phone plays exactly like a PC. Positions are [x, y] in fractions of the background picture;
// distances are in picture heights (see fishing-geometry.mjs).
import { inside, insideView, bounds, randomPoint, nearEdge } from './fishing-geometry.mjs';

/**
 * How each rarity fights. s: pull strength; size: shadow length; every: seconds between thrashes;
 * len: thrash length; nib: nibbles before the bite. Tuned so holding the whole fight lands every
 * common, about a third of uncommons and no rare; an unknown rarity fights as common.
 * @type {Record<string, FishRarity>}
 */
export const RARITY = {
  common: { s: 0.85, size: 1.0, every: [2.6, 4.0], len: [0.5, 0.9], nib: [0, 2] },
  uncommon: { s: 1.0, size: 1.25, every: [2.0, 3.2], len: [0.6, 1.1], nib: [1, 2] },
  rare: { s: 1.2, size: 1.55, every: [1.5, 2.6], len: [0.7, 1.2], nib: [1, 3] },
  epic: { s: 1.33, size: 1.8, every: [1.3, 2.3], len: [0.75, 1.3], nib: [2, 3] },
  legendary: { s: 1.45, size: 2.3, every: [1.2, 2.2], len: [0.8, 1.3], nib: [2, 4] },
};

export function rarityOf(rarity) {
  return RARITY[rarity] || RARITY.common;
}

/** Junk (the item trait fishing_junk) takes the hook at once and comes up limp: no thrash, no warning, no snap. */
const JUNK = { nib: [0, 0] };

const ROAM = 0.075;          // picture heights a second, a common fish swimming sideways
const APPROACH = 0.17;
const FLEE = 0.5;
const NOTICE = 0.3;          // how far a fish notices the bobber
const FLY = 0.45;            // seconds the cast flies
const HOOK = 0.85;           // seconds to tap once it bites
const WARN = 0.45;           // seconds of warning before a thrash
const WARN_COACH = 0.75;     // the coached first fish warns earlier
const DONE_GUARD = 0.6;      // a tap this soon after the end card shows does not close it

/**
 * @param {FishingSimOptions} o
 */
export function createFishingSim(o) {
  const rand = o.rand || Math.random;
  const poly = o.polygon;
  const aspect = o.aspect || 16 / 9;
  const bb = bounds(poly);
  const between = (a, b) => a + rand() * (b - a);
  const betweenInt = (a, b) => Math.floor(between(a, b + 1));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const dist = (ax, ay, bx, by, ky = 1) => Math.hypot((ax - bx) * aspect, (ay - by) * ky);
  const emit = (type, data) => o.onEvent?.(type, data || {});

  /** @type {FishingSimState} */
  const st = {
    phase: 'aim',
    // the spot's fish not yet hooked; every shadow is one of them
    stock: [...o.stock],
    fishLeft: o.stock.length,
    caught: [],
    lost: 0,
    shadows: [],
    bob: null,
    fly: null,
    waitT: 0,
    target: null,
    biteT: 0,
    hooked: null,
    holding: false,
    frozen: false,
    paused: false,
    msgT: 0,
    t: 0,
    hint: '',
    hintNow: false,
    coach: !!o.coach,
    view: null,
    shore: [bb.l + bb.w * 0.76, bb.b],
  };
  let after = null;
  let nextUid = 1;

  function setHint(key, now = false) {
    if (st.hint === key && st.hintNow === now) return;
    st.hint = key;
    st.hintNow = now;
    emit('hint', { key, now });
  }


  // ── shadows ──
  /** @param {FishingCatchEntry} entry one of the stock @param {boolean} fadeIn */
  function spawn(entry, fadeIn) {
    const at = randomPoint(poly, st.view, rand) || [bb.l + bb.w / 2, bb.t + bb.h / 2];
    const s = {
      uid: nextUid++, entry, id: entry.id, rarity: entry.rarity,
      p: entry.junk ? { ...rarityOf(entry.rarity), ...JUNK } : rarityOf(entry.rarity),
      x: at[0], y: at[1], tx: at[0], ty: at[1], a: rand() * Math.PI * 2,
      state: 'roam', t: 0, cool: fadeIn ? 1 : 0, alpha: fadeIn ? 0 : 1, nib: 0, nibT: 0,
    };
    retarget(s);
    st.shadows.push(s);
    emit('shadow_add', { shadow: s });
    return s;
  }
  function retarget(s) {
    const p = randomPoint(poly, st.view, rand, [s.x, s.y]);
    if (p) [s.tx, s.ty] = p;
  }
  // Every fish the spot holds swims in the water. A fish that swims off (spooked, or its bait stolen)
  // stays in the stock, so it swims back in.
  function fillShadows(fresh) {
    const onScreen = new Set(st.shadows.filter((s) => s.state !== 'flee').map((s) => s.entry));
    const free = st.stock.filter((e) => !onScreen.has(e));
    while (free.length) spawn(free.splice(Math.floor(rand() * free.length), 1)[0], !fresh);
  }
  /** A landed fish leaves the spot for good. One that gets away stays in the stock and can bite again. */
  function consume(s) {
    st.stock = st.stock.filter((e) => e !== s.entry);
    st.fishLeft = st.stock.length;
  }
  function removeShadow(s) {
    st.shadows = st.shadows.filter((x) => x !== s);
    emit('shadow_remove', { shadow: s });
  }
  function flee(s) {
    s.state = 'flee';
    s.t = 0;
    s.tx = s.x < bb.l + bb.w / 2 ? bb.l - 0.3 : bb.r + 0.3;
    s.ty = s.y - 0.15;
  }

  // ── phases ──
  function toAim(fresh = false) {
    if (o.bait && !o.bait.has()) {
      finish('no_bait');
      return;
    }
    st.phase = 'aim';
    st.target = null;
    st.hooked = null;
    st.bob = null;
    fillShadows(fresh);
    setHint(st.coach ? 'coach_cast' : 'cast');
  }
  function message(key, then, wait) {
    st.phase = 'msg';
    st.msgT = wait;
    after = then;
    setHint(key);
  }
  function afterFight() {
    if (st.fishLeft > 0) toAim();
    else finish('spent');
  }
  /** @param {'spent' | 'left' | 'no_bait'} reason */
  function finish(reason) {
    st.phase = 'done';
    st.bob = null;
    st.hooked = null;
    st.holding = false;
    st.msgT = DONE_GUARD;
    setHint('');
    emit('done', { caught: [...st.caught], lost: st.lost, fishLeft: st.fishLeft, reason });
  }

  /** @param {[number, number]} p */
  function onWater(p) {
    return !!p && insideView(p[0], p[1], poly, st.view);
  }
  function cast(p) {
    // every cast puts a bait on the hook, whatever comes of it
    if (o.bait && !o.bait.use()) {
      finish('no_bait');
      return;
    }
    st.bob = [p[0], p[1]];
    st.phase = 'flying';
    st.fly = { t: 0 };
    setHint('');
    emit('cast', { at: st.bob });
  }

  function hook(s) {
    st.phase = 'reel';
    s.state = 'hooked';
    const v = clamp((st.bob[1] - bb.t) / (bb.h || 1), 0, 1);
    const d0 = 0.42 + 0.33 * (1 - v);
    const junk = !!s.entry.junk;
    st.hooked = {
      s, d: d0, d0, T: 0.3, thrash: false, warn: false, tNext: junk ? Infinity : between(...s.p.every) * 0.6, tLen: 0,
      cast: [st.bob[0], st.bob[1]], coached: !st.coach || junk, junk,
    };
    setHint(junk ? 'limp' : 'reel');
    emit('hooked', { id: s.id });
  }

  /** @param {'caught' | 'snap' | 'escape'} kind */
  function endFight(kind) {
    const h = st.hooked, s = h.s;
    [s.x, s.y] = fishPos();
    st.holding = false;
    st.frozen = false;
    // the coached first fish is one fish; junk teaches nothing, so the coaching waits for a real one
    const coached = st.coach && !h.junk;
    if (coached) st.coach = false;
    st.hooked = null;
    st.bob = null;
    if (kind === 'caught') {
      consume(s);
      removeShadow(s);
      st.caught.push(s.id);
      st.phase = 'card';
      st.msgT = 0;   // the catch card waits for Continue
      after = afterFight;
      setHint('');
      emit('caught', { id: s.id, fishLeft: st.fishLeft, coached });
    } else {
      flee(s);
      st.lost++;
      emit('lost', { id: s.id, reason: kind, fishLeft: st.fishLeft, coached });
      message(kind === 'snap' ? 'snap' : 'escape', afterFight, 1.6);
    }
  }

  /** The hooked fish: from where it bit toward the near edge as the line comes in. */
  function fishPos() {
    const h = st.hooked;
    if (!h) return st.bob ? [st.bob[0], st.bob[1]] : [bb.l, bb.t];
    const k = clamp(h.d / h.d0, 0, 1.25);
    let x = lerp(st.shore[0], h.cast[0], k), y = lerp(st.shore[1], h.cast[1], k);
    x += (Math.sin(st.t * 1.7) * (h.junk ? 0.008 : 0.03) + (h.thrash ? Math.sin(st.t * 17) * 0.022 : 0)) / aspect;
    return [x, y];
  }

  // ── input ──
  /** @param {[number, number] | null} p where the player tapped, in picture fractions; null = a key */
  function press(p) {
    if (st.paused) return;
    switch (st.phase) {
      case 'aim': {
        if (!p) {
          const s = st.shadows.find((x) => x.state === 'roam');
          p = s ? [s.x, s.y - 0.03] : [bb.l + bb.w / 2, bb.t + bb.h / 2];
          if (!onWater(p) && s) p = [s.x, s.y];
        }
        if (onWater(p)) cast(p);
        else setHint(st.coach ? 'coach_cast' : 'cast');
        break;
      }
      case 'wait':
        if (st.target) {
          const s = st.target;
          st.target = null;
          flee(s);
          st.bob = null;
          emit('spooked', { id: s.id });
          message('spooked', () => toAim(), 1.1);
        } else toAim();
        break;
      case 'bite': {
        const s = st.target;
        st.target = null;
        hook(s);
        break;
      }
      case 'reel':
        st.holding = true;
        emit('hold', { on: true });
        break;
      case 'msg':
        if (after) {
          const a = after;
          after = null;
          a();
        }
        break;
      case 'card':
        break;   // only Continue moves on from a catch (proceed)
      case 'done':
        if (st.msgT <= 0) emit('close');
        break;
    }
  }
  /** Continue from the catch card. */
  function proceed() {
    if (st.phase !== 'card' || !after) return;
    const a = after;
    after = null;
    emit('card_hide');
    a();
  }
  function release() {
    if (st.holding) emit('hold', { on: false });
    st.holding = false;
  }

  /** Stop fishing. A fish on the line gets away (it stays in the spot); the fish left wait for later. */
  function leave() {
    if (st.phase === 'done') {
      emit('close');
      return;
    }
    if (st.phase === 'card') emit('card_hide');
    after = null;
    if (st.hooked) {
      const s = st.hooked.s;
      [s.x, s.y] = fishPos();
      flee(s);
      st.lost++;
      st.hooked = null;
      emit('lost', { id: s.id, reason: 'escape', fishLeft: st.fishLeft, coached: false });
    }
    if (st.target) {
      flee(st.target);
      st.target = null;
    }
    finish(st.fishLeft > 0 ? 'left' : 'spent');
  }

  // ── simulation ──
  function stepShadows(dt) {
    for (const s of [...st.shadows]) {
      s.cool = Math.max(0, s.cool - dt);
      if (s.state === 'roam') {
        s.alpha = Math.min(1, s.alpha + dt * 1.5);
        const d = dist(s.tx, s.ty, s.x, s.y);
        if (d < 0.012 || !inside(s.x, s.y, poly)) retarget(s);
        moveToward(s, s.tx, s.ty, ROAM / Math.max(0.5, s.p.size * 0.8), dt, 0.45);
      } else if (s.state === 'approach' || s.state === 'nibble' || s.state === 'bite') {
        const tx = st.bob[0] + (0.045 / aspect) * (s.x < st.bob[0] ? -1 : 1), ty = st.bob[1] + 0.006;
        if (s.state === 'approach') {
          if (dist(tx, ty, s.x, s.y) < 0.008) {
            s.state = 'nibble';
            s.nib = betweenInt(...s.p.nib);
            s.nibT = between(0.5, 1.1);
          } else moveToward(s, tx, ty, APPROACH, dt, 0.5);
        }
        s.a = Math.atan2(st.bob[1] - s.y, (st.bob[0] - s.x) * aspect);
        if (s.state === 'nibble') {
          s.nibT -= dt;
          if (s.nibT <= 0) {
            if (s.nib > 0) {
              s.nib--;
              s.nibT = between(0.55, 1.25);
              emit('nibble', { at: st.bob });
              if (st.coach) setHint('coach_nibble');
            } else {
              s.state = 'bite';
              st.phase = 'bite';
              st.biteT = HOOK * (st.coach ? 2 : 1);
              setHint('now', true);
              emit('bite', { at: st.bob, id: s.id });
            }
          }
        }
      } else if (s.state === 'flee') {
        s.t += dt;
        s.alpha = Math.max(0, s.alpha - dt * 1.4);
        moveToward(s, s.tx, s.ty, FLEE, dt, 1);
        if (s.alpha <= 0) removeShadow(s);
      }
    }
  }
  function moveToward(s, tx, ty, speed, dt, vertical) {
    const dx = (tx - s.x) * aspect, dy = ty - s.y, d = Math.hypot(dx, dy);
    if (d < 1e-6) return;
    const ux = dx / d, uy = dy / d;
    // fish cross the river faster than they swim up or down it: the far bank is a perspective
    const step = Math.min(d, speed * lerp(1, vertical, Math.abs(uy)) * dt);
    s.x += (ux * step) / aspect;
    s.y += uy * step;
    s.a = Math.atan2(dy, dx);
  }

  function stepReel(dt) {
    const h = st.hooked, p = h.s.p;
    if (!h.coached && h.warn) {
      // the coached fish holds still at its first warning until the player lets go
      if (st.holding) {
        st.frozen = true;
        setHint('coach_letgo', true);
        return;
      }
      h.coached = true;
      st.frozen = false;
    }
    // the coached fish cannot snap the line or run off before its first warning has been taught
    const rx = !h.coached;
    const s = p.s * (0.55 + 0.45 * Math.min(1, h.d));   // a fish tires as it comes closer
    h.tNext -= dt;
    if (!h.thrash) {
      h.warn = h.tNext < (rx ? WARN_COACH : WARN);
      if (h.tNext <= 0) {
        h.thrash = true;
        h.tLen = between(...p.len);
        emit('thrash', { at: fishPos() });
      }
    } else {
      h.tLen -= dt;
      if (rand() < dt * 6) emit('splash', { at: fishPos(), n: 3 });
      if (h.tLen <= 0) {
        h.thrash = false;
        h.warn = false;
        h.tNext = between(...p.every);
      }
    }
    if (st.holding) {
      if (h.thrash) {
        h.T += 1.3 * s * dt;
        h.d -= (rx ? 0 : 0.02) * dt;
      } else {
        h.T += (0.45 * s - h.T) * 1.2 * dt;
        h.d -= 0.18 * dt;
      }
    } else if (h.thrash) {
      h.T += (0.25 - h.T) * 1.5 * dt;
      h.d += 0.08 * s * dt;
    } else {
      h.T += (0.08 - h.T) * 2 * dt;
      h.d += 0.015 * s * dt;
    }
    if (rx) {
      h.T = Math.min(h.T, 0.97);
      h.d = Math.min(h.d, 0.99);
    }
    if (h.T >= 1) return endFight('snap');
    if (h.d >= 1) return endFight('escape');
    if (h.d <= 0) return endFight('caught');
    if (h.warn || h.thrash) setHint('let_go', true);
    else if (h.junk) setHint('limp');
    else if (h.d > 0.85) setHint('running');
    else setHint('reel');
  }

  /** @param {number} dt seconds; call with 1/60 */
  function step(dt) {
    if (st.paused) return;
    st.t += dt;
    if (!st.frozen) stepShadows(dt);
    switch (st.phase) {
      case 'flying':
        st.fly.t += dt / FLY;
        if (st.fly.t >= 1) {
          st.phase = 'wait';
          st.waitT = 0;
          st.target = null;
          setHint('wait');
          emit('land', { at: st.bob });
        }
        break;
      case 'wait': {
        st.waitT += dt;
        if (st.target) break;
        let best = null, bd = NOTICE;
        for (const s of st.shadows) {
          if (s.state !== 'roam' || s.cool > 0 || s.alpha < 0.6) continue;
          const d = dist(s.x, s.y, st.bob[0], st.bob[1], 1.8);
          if (d < bd) {
            bd = d;
            best = s;
          }
        }
        if (best) {
          st.target = best;
          best.state = 'approach';
          setHint('coming');
        } else if (st.waitT > 3.5) setHint(st.coach ? 'coach_far' : 'nothing');
        break;
      }
      case 'bite':
        st.biteT -= dt;
        if (st.biteT <= 0) {
          const s = st.target;
          st.target = null;
          flee(s);
          st.bob = null;
          emit('stolen', { id: s.id });
          message('stolen', () => toAim(), 1.3);
        }
        break;
      case 'reel':
        stepReel(dt);
        break;
      case 'msg':
      case 'card':
      case 'done':
        if (st.msgT > 0) {
          st.msgT -= dt;
          if (st.msgT <= 0 && after && st.phase !== 'done') {
            const a = after;
            after = null;
            if (st.phase === 'card') emit('card_hide');
            a();
          }
        }
        break;
    }
  }

  /**
   * The part of the picture the player can see and reach (picture fractions), and the point the
   * rod reels toward. Call on every resize; the first call fills the water with fish.
   * @param {{ l: number, t: number, r: number, b: number }} rect
   * @param {number} rodX the rod tip's x, in picture fractions
   */
  function setView(rect, rodX) {
    const first = !st.view;
    st.view = rect;
    st.shore = nearEdge(poly, rodX, rect);
    if (first) toAim(true);
  }

  /**
   * Take one fish off the water as landed, with no fight (the debug tab's catch). Never the fish on
   * the hook or the one the bobber is waiting on: those finish their own way.
   * @param {string} id
   * @param {() => void} [landed] records the catch; runs before a last fish ends the spot, so the
   *   spot-is-fished-out card already counts it
   * @returns {boolean} false when no free fish of that kind is left
   */
  function take(id, landed) {
    const busy = new Set([st.hooked?.s?.entry, st.target?.entry].filter(Boolean));
    const entry = st.stock.find((e) => e.id === id && !busy.has(e));
    if (!entry) return false;
    const shadow = st.shadows.find((s) => s.entry === entry);
    if (shadow) removeShadow(shadow);
    st.stock = st.stock.filter((e) => e !== entry);
    st.fishLeft = st.stock.length;
    st.caught.push(id);
    landed?.();
    if (st.phase === 'aim') {
      if (st.fishLeft > 0) fillShadows(false);
      else finish('spent');
    }
    return true;
  }

  return {
    state: st,
    polygon: poly,
    aspect,
    bounds: bb,
    setView,
    press,
    proceed,
    release,
    leave,
    take,
    step,
    fishPos,
    onWater,
    /** @param {boolean} paused */
    setPaused(paused) {
      st.paused = paused;
      if (paused) release();
    },
  };
}
