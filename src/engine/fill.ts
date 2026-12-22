import type { StoredFile } from '../profile/schema';
import { isChosen } from './choice';
import { isVisible } from './scan';
import { norm, pickOption, type PickRules } from './text';
import type { Field } from './types';

export function fire(el: Element, type: string): void {
  el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
}

function press(el: Element): void {
  for (const type of ['mousedown', 'mouseup', 'click']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true }));
  }
}

/**
 * Sets the value through the prototype setter. Frameworks such as React replace the
 * setter on the element itself to track changes; going around it makes the following
 * input event register as a real edit.
 */
export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

/** Types the first candidate the box has room for. Half a phone number or letter is worse than none. */
export function typeInto(el: HTMLInputElement | HTMLTextAreaElement, candidates: string[]): boolean {
  const max = el.maxLength > 0 ? el.maxLength : Infinity;
  const value = candidates.find((c) => c.length <= max);
  if (value === undefined) return false;
  fire(el, 'focus');
  fire(el, 'focusin');
  setNativeValue(el, value);
  fire(el, 'input');
  fire(el, 'change');
  fire(el, 'blur');
  fire(el, 'focusout');
  return el.value !== '';
}

/**
 * Rich text editors (ProseMirror, Draft.js, Quill) keep their own copy of the text and
 * ignore direct DOM changes, so the text goes in as an edit the editor sees, replacing
 * whatever is selected. Plain contenteditable elements get their text set directly.
 * An empty value clears the editor.
 */
export function typeIntoEditor(el: HTMLElement, value: string): boolean {
  const doc = el.ownerDocument;
  el.focus();
  const selection = doc.getSelection();
  let inserted = false;
  if (selection && typeof doc.execCommand === 'function') {
    const range = doc.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
    try {
      inserted = value ? doc.execCommand('insertText', false, value) : doc.execCommand('delete');
    } catch {
      inserted = false;
    }
  }
  if (!inserted) {
    el.textContent = value;
    fire(el, 'input');
  }
  fire(el, 'blur');
  return (el.textContent ?? '').trim() !== '';
}

function toFile(stored: StoredFile): File {
  const base64 = stored.dataUrl.slice(stored.dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], stored.name, { type: stored.type || 'application/pdf' });
}

/** How long a page that uploads a file by itself has to show its name. */
const UPLOAD_MS = 4000;

/**
 * Puts the file into the upload. Some pages send it off at once and empty the box again (rexx systems): there it
 * counts as attached once the form shows its name.
 */
export async function attachFile(el: HTMLInputElement, stored: StoredFile): Promise<boolean> {
  if (typeof DataTransfer === 'undefined') return false;
  const around = el.form ?? el.ownerDocument.body;
  const timesNamed = () => (around.textContent ?? '').split(stored.name).length;
  const before = timesNamed();
  try {
    const transfer = new DataTransfer();
    transfer.items.add(toFile(stored));
    el.files = transfer.files;
  } catch {
    return false;
  }
  if (el.files?.length !== 1) return false;
  fire(el, 'input');
  fire(el, 'change');
  for (const deadline = Date.now() + UPLOAD_MS; el.files.length !== 1 && timesNamed() <= before;) {
    if (Date.now() > deadline) return false;
    await sleep(100);
  }
  return true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** How to go about a field, beyond the values to try. */
export interface FillRules extends PickRules {
  /** What to type into a searchable dropdown, when that differs from the values to look for in its list. */
  search?: string[];
  /** A plain text box with its own list of suggestions, one of which must be picked: their selector. */
  suggestions?: string;
  /** The list comes from a server, as for places, and may take longer. */
  slow?: boolean;
  /** What to choose instead, once a custom dropdown shows its choices; undefined when they call for nothing special. */
  onceShown?: (options: string[]) => string[] | undefined;
  /** Called when a custom dropdown showed no choices at all: its page code may not have started yet. */
  stayedShut?: () => void;
}

function listOptions(el: HTMLElement, selector = '[role="option"]'): HTMLElement[] {
  const controlled = (el.getAttribute('aria-controls') || el.getAttribute('aria-owns') || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => el.ownerDocument.getElementById(id))
    .filter((n): n is HTMLElement => Boolean(n));
  // select2 points at the box that shows the choice instead of the list; that says nothing about where the list is.
  const lists = controlled.filter((n) => !el.contains(n));
  const roots: ParentNode[] = lists.length ? lists : [el.getRootNode() as ParentNode, el.ownerDocument];
  const seen = new Set<HTMLElement>();
  for (const root of roots) {
    // Hidden options belong to other dropdowns that are closed, not to the one just opened.
    for (const option of root.querySelectorAll<HTMLElement>(selector)) {
      if (isVisible(option)) seen.add(option);
    }
  }
  return [...seen];
}

const COMBOBOX_TIMEOUT_MS = 1500;
/** Later search terms get less time: the list has usually loaded by then. */
const RETYPE_TIMEOUT_MS = 600;
/** Lists that come from a server. */
const SLOW_TIMEOUT_MS = 3000;
const MAX_SEARCH_TERMS = 5;
const FOCUS_SETTLE_MS = 30;

/** Opens a custom dropdown, waits for its options and clicks the matching one. */
async function fillCombobox(el: HTMLElement, candidates: string[], rules: FillRules): Promise<boolean> {
  const typed = el instanceof HTMLInputElement && !el.readOnly;
  // A dropdown button that already shows the wanted choice (a preselected phone country, say).
  if (!(el instanceof HTMLInputElement)) {
    const shown = `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`;
    if (pickOption([{ text: shown, ref: true }], candidates, rules)) return true;
  }
  el.focus();
  // react-select opens on a press only once it knows it has the focus, which takes React a moment.
  await sleep(FOCUS_SETTLE_MS);
  if (el.getAttribute('aria-expanded') !== 'true') press(el);

  // A searchable dropdown only lists what matches the typed text, so each alternative
  // ("Deutschland", then "Germany") gets typed in turn. A plain one lists everything at once.
  const search = rules.search ?? candidates;
  let shown = false;
  const terms = typed ? [...new Map(search.map((c) => [norm(c), c])).values()].slice(0, MAX_SEARCH_TERMS) : [''];
  for (const [i, term] of terms.entries()) {
    if (typed) {
      // Some lists (Lever's) start searching on the keys, not on the text.
      const key = { key: term.slice(-1), bubbles: true, composed: true };
      el.dispatchEvent(new KeyboardEvent('keydown', key));
      setNativeValue(el as HTMLInputElement, term);
      fire(el, 'input');
      el.dispatchEvent(new KeyboardEvent('keyup', key));
    }
    const wait = rules.slow ? SLOW_TIMEOUT_MS : i === 0 ? COMBOBOX_TIMEOUT_MS : RETYPE_TIMEOUT_MS;
    const deadline = Date.now() + wait;
    while (Date.now() < deadline) {
      await sleep(100);
      if (!el.isConnected) return false;
      const options = listOptions(el, rules.suggestions);
      if (!options.length) continue;
      shown = true;
      const match = pickOption(
        options.map((o) => ({ text: o.textContent ?? '', ref: o })),
        rules.onceShown?.(options.map((o) => o.textContent ?? '')) ?? candidates,
        rules,
      );
      if (match) {
        press(match);
        return true;
      }
    }
  }

  if (!shown) rules.stayedShut?.();
  // Nothing matched: take the search text back out and close the list rather than leave it covering the form.
  if (typed) {
    setNativeValue(el as HTMLInputElement, '');
    fire(el, 'input');
  } else {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    if (el.getAttribute('aria-expanded') === 'true') press(el);
  }
  fire(el, 'blur');
  return false;
}

export const DIAL_CODE_ONLY = /^\s*\+?\d{0,4}\s*$/;

/** Text a dropdown shows before anything is picked, in the languages the rules cover. */
const PROMPT =
  /^[-–—.…\s]*(?:$|(?:please )?(?:select|choose|pick)|none\b|bitte|(?:aus)?w[aä]hlen|s[ée]lectionne|choisi|selecciona|elige|seleziona|scegli|selecteer|kies|selecion|escolha|wybierz)/i;

/** True when the control already holds a value the user (or the site) put there. */
export function hasValue(field: Field): boolean {
  const el = field.el;
  switch (field.kind) {
    case 'radio':
    case 'checkgroup':
      return field.options.some((o) => isChosen(o.el));
    case 'checkbox':
      return (el as HTMLInputElement).checked;
    case 'file':
      return ((el as HTMLInputElement).files?.length ?? 0) > 0;
    case 'select': {
      const select = el as HTMLSelectElement;
      return select.selectedIndex > 0 && select.value !== '';
    }
    case 'combobox':
      if (el instanceof HTMLInputElement && el.value.trim() !== '') return true;
      // A dropdown button shows the current choice as its text, or a prompt while nothing is chosen.
      if (!(el instanceof HTMLInputElement)) {
        const shown = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        return shown !== '' && !PROMPT.test(shown) && shown !== field.label;
      }
      // react-select keeps the chosen value in a sibling element, not in the input.
      return Boolean(
        el
          .closest('[class*="control"]')
          ?.querySelector(
            '[class*="single-value"], [class*="singleValue"], [class*="multi-value"], [class*="multiValue"]',
          ),
      );
    default:
      // Phone widgets prefill the dial code; that is not an answer yet.
      if (field.type === 'tel' && DIAL_CODE_ONLY.test((el as HTMLInputElement).value)) return false;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value.trim() !== '';
      return (el.textContent ?? '').trim() !== '';
  }
}

/** Page code marks a pressed button a moment after the click. */
const PRESSED_TIMEOUT_MS = 500;

/** Chooses a radio button, checkbox or yes/no button. Resolves to whether it ended up chosen. */
async function choose(option: HTMLElement): Promise<boolean> {
  if (isChosen(option)) return true;
  option.click();
  if (option instanceof HTMLInputElement) return option.checked;
  for (const deadline = Date.now() + PRESSED_TIMEOUT_MS; !isChosen(option) && Date.now() < deadline;) await sleep(25);
  return isChosen(option);
}

/** Writes the first usable candidate into the field. Resolves to whether a value was set. */
export async function fillField(field: Field, candidates: string[], rules: FillRules = {}): Promise<boolean> {
  const el = field.el;
  if (!candidates.length) return false;
  if (rules.suggestions && el instanceof HTMLInputElement) return fillCombobox(el, candidates, rules);
  // Only in searched lists: in a fixed one a bare city may be an office to choose, not where someone lives.
  const fixed = { ...rules, exactly: [] };

  switch (field.kind) {
    case 'select': {
      const select = el as HTMLSelectElement;
      const usable = field.options.filter(
        (o) => !(o.el as HTMLOptionElement).disabled && (o.value !== '' || o !== field.options[0]),
      );
      const option = pickOption(
        usable.map((o) => ({ text: o.text, value: o.value, ref: o })),
        candidates,
        fixed,
      );
      if (!option) return false;
      setNativeValue(select, option.value);
      (option.el as HTMLOptionElement).selected = true;
      fire(select, 'input');
      fire(select, 'change');
      return true;
    }
    case 'radio':
    case 'checkgroup': {
      const option = pickOption(
        field.options.map((o) => ({ text: o.text, value: o.value, ref: o })),
        candidates,
        fixed,
      );
      return option ? choose(option.el) : false;
    }
    case 'checkbox':
      return false;
    case 'combobox':
      return fillCombobox(el, candidates, rules);
    default: {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return typeInto(el, candidates);
      return typeIntoEditor(el, candidates[0]);
    }
  }
}

const MONTH_WORDS = /(?<!\p{L})(?:month|monat|mois|mes|mese|maand|miesiac|mm)(?!\p{L})/u;
const YEAR_WORDS = /(?<!\p{L})(?:year|jahr|annee|ano|anno|jaar|rok|yyyy|jjjj|aaaa|rrrr)(?!\p{L})/u;

/**
 * Values to try for a month (yyyy-mm) in this field, best first: a month input takes it as is; a box for the
 * month alone (Workday's "MM") gets 03, 3 or the month's name; a year box gets the year; otherwise MM/YYYY in
 * the order and separator the placeholder shows.
 */
export function monthCandidates(ym: string, field: Field): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!match) return ym.trim() ? [ym.trim()] : [];
  const [, y, m] = match;
  if (field.type === 'month') return [`${y}-${m}`];
  if (field.type === 'date') return [`${y}-${m}-01`];

  const shown = `${field.placeholder} ${field.label}`.toLowerCase();
  const pattern = /(yyyy|jjjj|aaaa|rrrr|mm)([./-])(yyyy|jjjj|aaaa|rrrr|mm)/.exec(shown);
  if (pattern && pattern[1] !== pattern[3]) {
    return [[pattern[1], pattern[3]].map((token) => (token === 'mm' ? m : y)).join(pattern[2])];
  }

  const hint = norm(`${field.placeholder} ${field.label} ${field.attrs.join(' ')}`);
  const maxLength = (field.el as HTMLInputElement).maxLength;
  const years = field.options.filter((o) => /^\d{4}$/.test(o.text.trim())).length;
  if (
    maxLength === 4 ||
    (YEAR_WORDS.test(hint) && !MONTH_WORDS.test(hint)) ||
    (years > 3 && years * 2 > field.options.length)
  ) {
    return [y];
  }
  if (maxLength === 2 || (MONTH_WORDS.test(hint) && !YEAR_WORDS.test(hint))) {
    const lang = field.el.ownerDocument.documentElement.lang || 'en';
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, 15));
    const names = [lang, 'en'].flatMap((l) =>
      (['long', 'short'] as const).map((month) => new Intl.DateTimeFormat(l, { month, timeZone: 'UTC' }).format(date)),
    );
    return [m, String(Number(m)), ...new Set(names)];
  }
  const lang = (field.el.ownerDocument.documentElement.lang || '').toLowerCase();
  return [/^(de|pl)/.test(lang) ? `${m}.${y}` : `${m}/${y}`];
}

/** Formats an ISO date (yyyy-mm-dd) the way the field expects it. */
export function formatDate(iso: string, field: Field): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const [, y, m, d] = match;
  if (field.type === 'date') return iso;
  if (field.type === 'month') return `${y}-${m}`;

  const hint = `${field.placeholder} ${field.label}`.toLowerCase();
  // Day/month/year placeholders as written in en, de, fr, es, it, nl, pt and pl (longest tokens first).
  const pattern = /(yyyy|jjjj|aaaa|rrrr|dd|tt|jj|gg|mm)([./-])(dd|tt|jj|gg|mm)\2(yyyy|jjjj|aaaa|rrrr|dd|tt|jj|gg)/.exec(
    hint,
  );
  if (pattern) {
    const part = (token: string) => (token.length === 4 ? y : token === 'mm' ? m : d);
    return [part(pattern[1]), part(pattern[3]), part(pattern[4])].join(pattern[2]);
  }
  const lang = (field.el.ownerDocument.documentElement.lang || '').toLowerCase();
  if (/^(de|pl)/.test(lang)) return `${d}.${m}.${y}`;
  if (/^(fr|es|it|pt|nl|en-gb)/.test(lang)) return `${d}/${m}/${y}`;
  if (/^en-us/.test(lang)) return `${m}/${d}/${y}`;
  // Nothing says which order the form wants: day first, as most of the world writes dates.
  return `${d}-${m}-${y}`;
}
