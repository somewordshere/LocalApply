import { NO, norm, YES } from './text';

const YES_WORDS = new Set(YES.map(norm));
const NO_WORDS = new Set(NO.map(norm));

/** Whether an option is the chosen one: a ticked radio button or checkbox, or a pressed button. */
export const isChosen = (el: Element): boolean =>
  el instanceof HTMLInputElement
    ? el.checked
    : el.getAttribute(el.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-pressed') === 'true';

/** Radio buttons that are elements of the page's own (SmartRecruiters' <spl-radio>), by the group around them. */
export function radioElements(roots: ParentNode[]): Map<Element, HTMLElement[]> {
  const groups = new Map<Element, HTMLElement[]>();
  for (const root of roots) {
    for (const el of root.querySelectorAll<HTMLElement>('[role="radio"]')) {
      const group = el.closest('[role="radiogroup"]') ?? el.parentElement;
      if (el.localName.includes('-') && group) groups.set(group, [...(groups.get(group) ?? []), el]);
    }
  }
  return groups;
}

/**
 * Whether several choices start with the applicant's "Yes" (or "No") and differ in what follows: "Yes, for good /
 * Yes, for a time / No". Taking the first would be a guess.
 */
export function splitsAnswer(options: string[], answer: string[]): boolean {
  const words = answer.map(norm);
  const texts = options.map(norm);
  return !texts.some((t) => words.includes(t)) && texts.filter((t) => words.includes(t.split(' ')[0])).length > 1;
}

/**
 * Yes/no questions answered with two buttons instead of radio buttons (Ashby): every element that holds
 * exactly one "Yes" and one "No" button that say whether they are pressed.
 */
export function buttonPairs(roots: ParentNode[]): Map<Element, HTMLButtonElement[]> {
  const byParent = new Map<Element, HTMLButtonElement[]>();
  for (const root of roots) {
    for (const button of root.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')) {
      const parent = button.parentElement;
      if (parent) byParent.set(parent, [...(byParent.get(parent) ?? []), button]);
    }
  }
  for (const [parent, buttons] of byParent) {
    const words = buttons.map((b) => norm(b.textContent ?? ''));
    const pair = words.length === 2 && words.some((w) => YES_WORDS.has(w)) && words.some((w) => NO_WORDS.has(w));
    if (!pair) byParent.delete(parent);
  }
  return byParent;
}
