import { buttonPairs, radioElements } from './choice';
import { isNamedTrap, isOutOfSight } from './trap';
import type { Field, FieldKind, FieldOption } from './types';

const FIELD_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="combobox"], button[aria-haspopup="listbox"]';

const JUNK = `${FIELD_SELECTOR}, option, script, style, noscript, template, button, svg, [role="listbox"]`;

const SKIPPED_INPUT_TYPES = new Set([
  'hidden',
  'submit',
  'button',
  'reset',
  'image',
  'password',
  'search',
  'range',
  'color',
]);

/** Site navigation and search are never part of an application. */
const PAGE_CHROME = 'nav, header, footer, [role="navigation"], [role="banner"], [role="contentinfo"], [role="search"]';
/** Cookie dialogs aren't either, but pages also put such names on wrappers around everything ("has-cookie-banner"). */
const COOKIES = '[id*="ookie"], [class*="ookie"]';
/** An element with at least this many boxes to type in is no cookie dialog. */
const NOT_A_DIALOG = 3;
const TYPED_CONTROLS =
  'textarea, select, input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="submit"], [type="button"])';

/**
 * Whether the control sits in page chrome. The page itself never counts: feature detection and consent scripts
 * put classes such as Modernizr's "cookies" on <html> or <body>, around the whole form.
 */
function inPageChrome(el: Element): boolean {
  const chrome = el.closest(PAGE_CHROME);
  if (chrome !== null && !chrome.matches('html, body')) return true;
  for (let node = el.closest(COOKIES); node; node = node.parentElement?.closest(COOKIES) ?? null) {
    if (node.matches('html, body')) return false;
    if (node.querySelectorAll(TYPED_CONTROLS).length < NOT_A_DIALOG) return true;
  }
  return false;
}

const REQUIRED_MARK =
  /\*|\b(required|erforderlich|pflichtfeld|obligatoire|obligatorio|obbligatorio|verplicht|wymagane)\b/i;
/** The search box of a Workday list. Nothing about it says so to a screen reader, and it never holds the answer. */
export const SEARCH_LIST = 'input[data-uxi-widget-type="selectinput"]';
const LANGUAGE_SWITCH = /^((select|choose|change) language|sprache (aus)?w[aä]hlen)\b|^(language|sprache)$/i;

const MAX_LABEL = 200;

/** LocalApply's own notice and answer card (entrypoints/content.ts): never part of the form. */
const OWN_UI_ID = 'localapply-ui';

/** The root and every open shadow root below it, LocalApply's own left out. */
export function shadowRoots(root: ParentNode): ParentNode[] {
  const roots = [root];
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    if (el.shadowRoot && el.id !== OWN_UI_ID) roots.push(...shadowRoots(el.shadowRoot));
  }
  return roots;
}

/** closest(), also past the shadow roots the element sits in. */
export function closestAcross(el: Element, selector: string): Element | null {
  for (let node: Element | null = el; node; node = (node.getRootNode() as ShadowRoot).host ?? null) {
    const found = node.closest(selector);
    if (found) return found;
  }
  return null;
}

/** What the page draws inside a node: a shadow root in place of the children, and what was put into a slot. */
export function drawnIn(node: Node): Node[] {
  if (node instanceof HTMLSlotElement) {
    const given = node.assignedNodes();
    return given.length ? given : [...node.childNodes];
  }
  return [...((node as Element).shadowRoot ?? node).childNodes];
}

export function isVisible(el: Element): boolean {
  const check = (el as Element & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  if (typeof check === 'function') return check.call(el, { visibilityProperty: true });
  for (let node: Element | null = el; node; node = node.parentElement) {
    const html = node as HTMLElement;
    if (html.hidden || html.style?.display === 'none' || html.style?.visibility === 'hidden') return false;
  }
  return true;
}

/** The control itself or, where the page has drawn it anew (Workday does so after a date), the one now in its place. */
export function current<T extends Element>(el: T): T {
  if (el.isConnected || !el.id) return el;
  const twin = el.ownerDocument.getElementById(el.id);
  return twin?.tagName === el.tagName && twin.getAttribute('type') === el.getAttribute('type')
    ? (twin as Element as T)
    : el;
}

function clean(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
}

/** The element with that id, looked for beside the control first, then in every root around it. */
export function byId(el: Element, id: string): HTMLElement | null {
  for (let node: Element | null = el; node; node = (node.getRootNode() as ShadowRoot).host ?? null) {
    const found = (node.getRootNode() as Document | ShadowRoot).getElementById?.(id);
    if (found) return found;
  }
  return el.ownerDocument.getElementById(id);
}

/** Visible text of a container, leaving out form controls and anything `skip` rejects. */
function textOf(node: Element, skip: (el: Element) => boolean = () => false): string {
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      out += n.textContent;
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    if (el.matches(JUNK) || skip(el)) return;
    for (const child of el instanceof HTMLSlotElement ? drawnIn(el) : el.childNodes) walk(child);
    out += ' ';
  };
  walk(node);
  return clean(out);
}

/**
 * Walks up from the control looking for nearby text, stopping once a container
 * holds other fields as well (its text would no longer describe just this one).
 */
function nearbyText(start: Element, own: Set<Element>, skip?: (el: Element) => boolean): string {
  let child: Element = start;
  for (let depth = 0; depth < 5 && child.parentElement; depth++) {
    const parent = child.parentElement;
    const foreign = [...parent.querySelectorAll(FIELD_SELECTOR)].some(
      (f) => !own.has(f) && (f as HTMLInputElement).type !== 'hidden',
    );
    if (foreign) {
      const prev = child.previousElementSibling;
      if (prev && !prev.querySelector(FIELD_SELECTOR) && !prev.matches(FIELD_SELECTOR)) return textOf(prev, skip);
      return '';
    }
    const text = textOf(parent, skip);
    if (text) return text;
    child = parent;
  }
  return '';
}

function referencedText(el: Element): string {
  const ids = el.getAttribute('aria-labelledby');
  if (!ids) return '';
  return clean(
    ids
      .split(/\s+/)
      .map((id) => byId(el, id))
      .map((named) => (named?.querySelector('slot') ? textOf(named) : (named?.textContent ?? '')))
      .join(' '),
  );
}

/** Whether a dropdown button is named after what it shows ("Select One Required"), not after its question. */
function namesOnlyItsChoice(el: HTMLElement, name: string): boolean {
  if (el instanceof HTMLInputElement) return false;
  const shown = clean(el.textContent);
  return shown !== '' && name.replace(shown, '').replace(REQUIRED_MARK, '').trim() === '';
}

/** The legend of a fieldset around this control alone, as Workday puts one around every question. */
function legendOf(el: HTMLElement): string {
  const fieldset = el.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  if (!fieldset || !legend || legend.contains(el)) return '';
  const others = [...fieldset.querySelectorAll(FIELD_SELECTOR)].some((f) => f !== el && isVisible(f));
  return others ? '' : textOf(legend);
}

function labelOf(el: HTMLElement): string {
  const referenced = referencedText(el);
  if (referenced) return referenced;
  const labels = (el as HTMLInputElement).labels;
  if (labels?.length) {
    const text = textOf(labels[0]);
    if (text) return text;
  }
  const aria = clean(el.getAttribute('aria-label'));
  if (aria && !namesOnlyItsChoice(el, aria)) return aria;
  const legend = legendOf(el);
  if (legend) return legend;
  const near = nearbyText(el, new Set([el]));
  if (near) return near;
  return clean(el.getAttribute('placeholder') || el.getAttribute('title'));
}

/** Question text of a radio or checkbox group: what surrounds the options, minus their own labels. */
function groupLabel(inputs: HTMLInputElement[]): string {
  const optionLabels = new Set<Element>();
  for (const input of inputs) for (const label of input.labels ?? []) optionLabels.add(label);
  const skip = (el: Element) => optionLabels.has(el);

  const first = inputs[0];
  const own = new Set<Element>(inputs);
  let common: Element | null = first.parentElement;
  while (common && !inputs.every((i) => common!.contains(i))) common = common.parentElement;
  const nearby = () => (common ? textOf(common, skip) || nearbyText(common, own, skip) : '');

  const group = first.closest('[role="radiogroup"], [role="group"], fieldset');
  if (group && inputs.every((i) => group.contains(i))) {
    const named =
      clean(group.querySelector('legend')?.textContent) ||
      referencedText(group) ||
      clean(group.getAttribute('aria-label'));
    // A fieldset around a whole section ("Personal details") names the section, not this question.
    const others = [...group.querySelectorAll(FIELD_SELECTOR)].some(
      (f) => !own.has(f) && (f as HTMLInputElement).type !== 'hidden',
    );
    if (named) return (others && common !== group && nearby()) || named;
  }
  return nearby();
}

/** Question text of a pair of yes/no buttons: the label of the hidden control between them, or what is above. */
function pairLabel(parent: Element, buttons: HTMLElement[]): string {
  const hidden = parent.querySelector('input');
  const root = parent.getRootNode() as Document | ShadowRoot;
  const linked =
    hidden?.labels?.[0] ??
    [...root.querySelectorAll('label[for]')].find((l) => hidden?.name && l.getAttribute('for') === hidden.name);
  const own = new Set<Element>([...buttons, ...parent.querySelectorAll('input')]);
  return (
    clean(linked?.textContent) ||
    referencedText(parent) ||
    clean(parent.getAttribute('aria-label')) ||
    nearbyText(parent, own)
  );
}

/** The question above radio buttons that are elements of the page's own, and what each one is called. */
function radioField(group: Element, radios: HTMLElement[]): Field {
  const named = group.shadowRoot?.querySelector('label, legend');
  const label =
    referencedText(group) ||
    clean(group.getAttribute('aria-label')) ||
    (named && textOf(named)) ||
    nearbyText(group, new Set(radios), (el) => el.matches('[role="radio"]'));
  const options = radios.map((el) => ({
    text: clean(el.getAttribute('aria-label') || el.getAttribute('label') || el.textContent),
    value: el.getAttribute('value') ?? '',
    el,
  }));
  const field = describe(radios[0], 'radio', label, options);
  field.required ||= group.hasAttribute('required') || group.getAttribute('aria-required') === 'true';
  return field;
}

function optionLabel(el: HTMLInputElement): string {
  const label = el.labels?.[0];
  return (
    clean(label?.textContent) || clean(el.getAttribute('aria-label')) || clean(el.nextSibling?.textContent) || el.value
  );
}

/**
 * The question and options of a radio or checkbox group. LinkedIn names every button after the question; what
 * each one stands for is then only in the text beside it.
 */
function groupOf(inputs: HTMLInputElement[]): { label: string; options: FieldOption[] } {
  let texts = inputs.map(optionLabel);
  let label: string | undefined;
  if (inputs.length > 1 && new Set(texts).size === 1 && inputs.every((i) => i.getAttribute('aria-label'))) {
    label = texts[0];
    texts = inputs.map((i) => nearbyText(i, new Set([i])));
  }
  return {
    label: label ?? groupLabel(inputs),
    options: inputs.map((el, i) => ({ text: texts[i], value: el.value, el })),
  };
}

function kindOf(el: HTMLElement): FieldKind | null {
  if (el instanceof HTMLSelectElement) return 'select';
  if (el instanceof HTMLTextAreaElement) return 'textarea';
  if (el instanceof HTMLInputElement) {
    const type = el.type.toLowerCase();
    if (SKIPPED_INPUT_TYPES.has(type)) return null;
    if (type === 'radio') return 'radio';
    if (type === 'checkbox') return 'checkbox';
    if (type === 'file') return 'file';
    if (type === 'date' || type === 'month') return 'date';
    if (el.matches(SEARCH_LIST)) return 'combobox';
    if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list') return 'combobox';
    return 'text';
  }
  if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox') return 'combobox';
  if (el.hasAttribute('contenteditable')) return 'textarea';
  return null;
}

function usable(el: HTMLElement, kind: FieldKind): boolean {
  const control = el as HTMLInputElement;
  if (inPageChrome(el)) return false;
  if (control.disabled || el.getAttribute('aria-disabled') === 'true') return false;
  // A disabled fieldset disables everything in it but its legend.
  const disabled = el.closest('fieldset[disabled]');
  if (disabled && !disabled.querySelector('legend')?.contains(el)) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (control.readOnly && kind !== 'combobox') return false;
  // File inputs, radios and checkboxes are routinely hidden behind styled replacements.
  if (kind === 'file') return true;
  if (kind === 'radio' || kind === 'checkbox')
    return isVisible(el) || (el.parentElement ? isVisible(el.parentElement) : false);
  if (!isVisible(el)) return false;
  // Only boxes to type in: the inputs of custom dropdowns are often tiny or see-through by design.
  const typed = kind === 'text' || kind === 'textarea' || kind === 'date';
  return !(typed && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && isOutOfSight(el));
}

function describe(el: HTMLElement, kind: FieldKind, label: string, options: FieldOption[]): Field {
  const control = el as HTMLInputElement;
  return {
    el,
    kind,
    type: el instanceof HTMLInputElement ? el.type.toLowerCase() : '',
    label,
    attrs: [
      el.getAttribute('name'),
      el.id,
      el.getAttribute('data-automation-id'),
      el.getAttribute('data-testid'),
      el.getAttribute('data-qa'),
    ].filter((a): a is string => Boolean(a)),
    autocomplete: (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).filter(Boolean),
    placeholder: el.getAttribute('placeholder') ?? '',
    required: Boolean(control.required) || el.getAttribute('aria-required') === 'true' || REQUIRED_MARK.test(label),
    options,
  };
}

function addTo(groups: Map<string, HTMLInputElement[]>, key: string, input: HTMLInputElement): void {
  const group = groups.get(key);
  if (group) group.push(input);
  else groups.set(key, [input]);
}

/**
 * The field one control (or something inside it, such as a paragraph of a rich text editor) belongs to,
 * described as scan() would; null for anything scan() skips. Radios and checkboxes come back on their own.
 */
export function fieldOf(target: Element): Field | null {
  const el = target.closest<HTMLElement>(FIELD_SELECTOR);
  if (!el) return null;
  const kind = kindOf(el);
  if (!kind || !usable(el, kind)) return null;
  const options: FieldOption[] =
    el instanceof HTMLSelectElement ? [...el.options].map((o) => ({ text: o.text, value: o.value, el: o })) : [];
  return describe(el, kind, labelOf(el), options);
}

/** Finds every fillable control under root, including inside open shadow roots. */
export function scan(root: ParentNode): Field[] {
  const roots = shadowRoots(root);
  const elements = [...new Set(roots.flatMap((r) => [...r.querySelectorAll<HTMLElement>(FIELD_SELECTOR)]))];
  const all = new Set<Element>(elements);
  const pairs = buttonPairs(roots);

  const fields: Field[] = [];
  const radioGroups = new Map<string, HTMLInputElement[]>();
  const checkGroups = new Map<string, HTMLInputElement[]>();

  for (const el of elements) {
    const kind = kindOf(el);
    if (!kind || !usable(el, kind)) continue;
    // The hidden checkbox behind a pair of yes/no buttons is not a question of its own.
    if (el.parentElement && pairs.has(el.parentElement)) continue;

    if (kind === 'radio') {
      const radio = el as HTMLInputElement;
      addTo(radioGroups, radio.name || `#${radio.id || radioGroups.size}`, radio);
      continue;
    }
    if (kind === 'checkbox') {
      const box = el as HTMLInputElement;
      addTo(checkGroups, box.name || `#${checkGroups.size}`, box);
      continue;
    }

    // A wrapper marked as combobox around a real input: keep only the input.
    if (kind === 'combobox' && !(el instanceof HTMLInputElement)) {
      if (
        [...el.querySelectorAll('input, select, textarea')].some(
          (inner) => all.has(inner) && kindOf(inner as HTMLElement),
        )
      )
        continue;
    }

    const options: FieldOption[] =
      el instanceof HTMLSelectElement ? [...el.options].map((o) => ({ text: o.text, value: o.value, el: o })) : [];
    const label = labelOf(el);
    if (LANGUAGE_SWITCH.test(label)) continue;
    const field = describe(el, kind, label, options);
    if (!isNamedTrap(`${label} ${field.placeholder}`, field.attrs)) fields.push(field);
  }

  for (const [parent, buttons] of pairs) {
    if (inPageChrome(parent) || !isVisible(parent) || buttons.some((b) => b.disabled)) continue;
    const options = buttons.map((b) => ({ text: clean(b.textContent), value: b.value, el: b }));
    fields.push(describe(buttons[0], 'radio', pairLabel(parent, buttons), options));
  }

  for (const [group, radios] of radioElements(roots)) {
    if (inPageChrome(group) || !isVisible(group)) continue;
    if (radios.some((r) => r.getAttribute('aria-disabled') === 'true')) continue;
    fields.push(radioField(group, radios));
  }

  for (const radios of radioGroups.values()) {
    const { label, options } = groupOf(radios);
    const field = describe(radios[0], 'radio', label, options);
    field.required = field.required || radios.some((r) => r.required);
    fields.push(field);
  }

  // Several checkboxes sharing a name are one multiple-choice question; a lone one stands by itself.
  for (const boxes of checkGroups.values()) {
    // "I currently work here" in every block of a work history: one question each time, not one with many answers.
    if (new Set(boxes.map(labelOf)).size === 1) {
      for (const box of boxes) fields.push(describe(box, 'checkbox', labelOf(box), []));
      continue;
    }
    const { label, options } = groupOf(boxes);
    const field = describe(boxes[0], 'checkgroup', label, options);
    field.required = field.required || boxes.some((b) => b.required);
    fields.push(field);
  }

  return fields;
}
