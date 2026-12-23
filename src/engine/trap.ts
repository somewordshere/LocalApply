import { norm, phrases } from './text';

/** What a trap for bots asks people to do: leave it empty. "Leave blank if …" is an ordinary hint. */
const LEAVE_EMPTY = phrases([
  'leave (?:this )?(?:field |box |input )?(?:blank|empty)(?! (?:if|when|unless))',
  '(?:do not|don t|dont) (?:fill|complete)(?: (?:in|out|this)){0,2}',
  '(?:feld )?(?:bitte )?(?:nicht ausfullen|(?:frei|leer) lassen)',
  'ne (?:pas remplir|remplissez pas)',
  'laisse[rz] (?:ce champ )?vide',
  'no (?:rellenar|rellene|completar)',
  'dejar (?:en blanco|vacio)',
  'non compilare',
  'lascia(?:re|te)? (?:il campo )?vuoto',
  'niet invullen',
  'leeg laten',
  'nao preench\\p{L}*',
  'nie wypelnia\\p{L}*',
  'if you (?:are|re) (?:a )?human',
]);
const TRAP_NAME = phrases(['honey ?pots?', 'bot ?(?:field|trap|check)', 'spam ?(?:trap|check)', 'gotcha']);

/** A field made to catch bots by its own words. Filling one gets an application thrown away unseen. */
export function isNamedTrap(label: string, attrs: string[]): boolean {
  return LEAVE_EMPTY.test(norm(label)) || attrs.some((a) => TRAP_NAME.test(norm(a)));
}

/** How far up a hidden wrapper around a trap is looked for. */
const WRAPPERS = 3;

/**
 * A text box people can't see although it isn't hidden outright: moved off the page, see-through, or shrunk
 * to nothing. Says no where there is no layout to measure.
 */
export function isOutOfSight(el: HTMLElement): boolean {
  // Workday draws the digits of a date beside a box of no size, which is still where they are typed.
  if (el.getAttribute('role') === 'spinbutton' && el.getAttribute('aria-label')) return false;
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view || !doc.documentElement.getBoundingClientRect().width) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 1 || rect.height <= 1) return true;

  // Position on the page, not in the window: a box scrolled out of view is still there for people.
  let right = rect.right;
  let bottom = rect.bottom;
  let depth = 0;
  for (let node: Element | null = el; node; node = node.parentElement, depth++) {
    right += node.scrollLeft;
    bottom += node.scrollTop;
    if (depth > WRAPPERS) continue;
    const style = view.getComputedStyle(node);
    if (depth <= 1 && style.opacity === '0') return true;
    const box = node.getBoundingClientRect();
    if (style.overflow !== 'visible' && (box.width <= 1 || box.height <= 1)) return true;
  }
  return right <= 0 || bottom <= 0;
}
