// Where a paragraph can lead, which quest logs it adds and which actions it runs, read out of its text
// when the content is parsed. The game connects these into its content graph when it loads, so nothing has to scan the
// text again.

/** One way out of a paragraph, written in its text as an action, with the inline condition around it. */
export type ContentLink = {
  /** `exit` and `enter` end the flow here; the others lead to `to`. */
  kind: 'scene' | 'redirect' | 'choices' | 'choices_over' | 'exit' | 'enter';
  /** The action's value as written: a scene, an `&anchor`, `next`, `shift: 1`. */
  to?: string;
  /** The `if{…}` the action sits in: it only fires while this holds. */
  if?: string;
  /** The `ifOr{…}` the action sits in. */
  ifOr?: string;
};

/** A quest log a paragraph's text adds with `{quest: "…"}`, with the inline condition around it. */
export type ContentQuest = {
  /** As written: `quest.goal.log`, or `dungeon.quest.goal.log`. */
  log: string;
  if?: string;
  ifOr?: string;
};

type InlineCondition = Pick<ContentLink, 'if' | 'ifOr'>;

const JUMP = /(?:^|[\s,{])(scene|redirect|choices|choices_over)\s*:\s*["“”']([^"“”']*)["“”']/g;
const END = /(?:^|[\s,{])(exit|enter)\s*:/g;
const QUEST = /(?:^|[\s,{])quest\s*:\s*["“”']([^"“”']*)["“”']/g;
const FLAG = /(?:^|[\s,{])flag\s*:\s*["“”']([^"“”']*)["“”']/g;
const INLINE_KEYWORDS = ['ifOr', 'if', 'else', 'fi'];

/** The index of the brace that closes the one at `open`, skipping quoted text. -1 when unclosed. */
function closingBrace(text: string, open: number): number {
  let depth = 0;
  let quote = '';
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote || (quote === '“' && c === '”')) quote = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '“') quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

/** The inline keyword (`if`, `ifOr`, `else`, `fi`) a brace at `open` belongs to, if any. */
function keywordBefore(text: string, open: number): string {
  for (const word of INLINE_KEYWORDS) {
    const start = open - word.length;
    if (start < 0 || text.slice(start, open) !== word) continue;
    if (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1])) continue;
    return word;
  }
  return '';
}

/**
 * Calls `visit` with the inside of every action brace in the text, together with the inline
 * `if{…}` it sits in. An `else{}` branch is passed without a condition: it may or may not be the
 * one that runs.
 */
function eachAction(val: string, visit: (inside: string, condition: InlineCondition) => void): void {
  if (!val || !val.includes('{')) return;
  let condition: InlineCondition = {};
  for (let i = val.indexOf('{'); i !== -1; i = val.indexOf('{', i + 1)) {
    const close = closingBrace(val, i);
    if (close === -1) break;
    const inside = val.slice(i + 1, close);
    const keyword = keywordBefore(val, i);
    if (keyword) {
      const text = inside.trim();
      if (keyword === 'if') condition = text ? { if: text } : {};
      else if (keyword === 'ifOr') condition = text ? { ifOr: text } : {};
      else if (keyword === 'else') condition = text ? { if: text } : {};
      else condition = {};
    } else {
      visit(inside, condition);
    }
    i = close;
  }
}

/** Every jump and ending a paragraph's text can fire, each with the inline `if{…}` it sits in. */
export function extractLinks(val: string): ContentLink[] {
  const links: ContentLink[] = [];
  eachAction(val, (inside, condition) => {
    for (const match of inside.matchAll(JUMP)) {
      links.push({ kind: match[1] as ContentLink['kind'], to: match[2].trim(), ...condition });
    }
    for (const match of inside.matchAll(END)) {
      links.push({ kind: match[1] as ContentLink['kind'], ...condition });
    }
  });
  return links;
}

/** Every `{flag: "…"}` the text runs, as written (`a = 1, town.b += 1`), whatever inline `if{…}` it sits in. */
export function extractFlagWrites(val: string): string[] {
  const writes: string[] = [];
  eachAction(val, (inside) => {
    for (const match of inside.matchAll(FLAG)) {
      if (match[1].trim()) writes.push(match[1].trim());
    }
  });
  return writes;
}

/** Every quest log the text adds, one entry per log of a comma-separated `quest`, each with its inline `if{…}`. */
export function extractQuests(val: string): ContentQuest[] {
  const quests: ContentQuest[] = [];
  eachAction(val, (inside, condition) => {
    for (const match of inside.matchAll(QUEST)) {
      for (const log of match[1].split(',')) {
        const trimmed = log.trim().replace(/^\$/, '');
        if (trimmed) quests.push({ log: trimmed, ...condition });
      }
    }
  });
  return quests;
}

/**
 * The names of the actions the text runs (`attr`, `cum`, `arousal`…), each once, whatever inline
 * `if{…}` they sit in: the top-level keys of its action braces, with quoted values and nested objects
 * skipped. Mark kinds with an `action` light where content leads to them.
 */
export function extractActionNames(val: string): string[] {
  const names = new Set<string>();
  eachAction(val, (inside) => {
    let depth = 0;
    let quote = '';
    let word = '';
    for (const c of inside) {
      if (quote) {
        if (c === quote || (quote === '“' && c === '”')) quote = '';
        continue;
      }
      if (c === '"' || c === "'" || c === '“') { quote = c; word = ''; continue; }
      if (c === '{' || c === '[') { depth++; word = ''; continue; }
      if (c === '}' || c === ']') { depth--; word = ''; continue; }
      if (depth === 0 && /[A-Za-z0-9_]/.test(c)) { word += c; continue; }
      if (c === ':' && depth === 0 && word && /^[A-Za-z_]/.test(word)) names.add(word);
      if (!/\s/.test(c)) word = '';
    }
  });
  return [...names];
}
