import { isChosen } from './choice';
import { fire, setNativeValue, typeInto } from './fill';
import type { Field } from './types';

/** When to look again, in ms after the fill. Server-rendered React forms can take a few seconds to come alive. */
const LOOKS = [400, 1000, 1800, 2800, 4000];

/** One answer of the last fill, and how to give it again. */
interface Kept {
  /** The controls it is made with: one box or list, or every button of a group. */
  controls: Element[];
  /** Whether the page threw it away: the box is empty again, or nothing is chosen. */
  lost: () => boolean;
  again: () => void;
  timesLeft: number;
}

function keptAnswer(field: Field): Kept | undefined {
  const el = field.el;
  const timesLeft = 2;
  if (field.kind === 'text' || field.kind === 'textarea' || field.kind === 'date') {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || !el.value) return;
    const { value } = el;
    return { controls: [el], lost: () => el.value === '', again: () => typeInto(el, [value]), timesLeft };
  }
  if (el instanceof HTMLSelectElement) {
    const { value, selectedIndex } = el;
    if (selectedIndex < 1 || !value) return;
    return {
      controls: [el],
      // A list whose options changed was rebuilt for a reason, another country's regions, say.
      lost: () => (el.selectedIndex < 1 || el.value === '') && el.options[selectedIndex]?.value === value,
      again: () => {
        setNativeValue(el, value);
        fire(el, 'input');
        fire(el, 'change');
      },
      timesLeft,
    };
  }
  if (field.kind === 'radio' && el instanceof HTMLInputElement) {
    const controls = field.options.map((o) => o.el);
    const chosen = controls.find(isChosen);
    if (!chosen) return;
    return { controls, lost: () => !controls.some(isChosen), again: () => chosen.click(), timesLeft };
  }
}

const kept = new Set<Kept>();
let timers: ReturnType<typeof setTimeout>[] = [];
let watched: Document | undefined;

/** A field the applicant has used is theirs from then on. */
function theirs(event: Event): void {
  if (!event.isTrusted) return;
  const target = event.composedPath()[0] as Element;
  for (const answer of kept) if (answer.controls.includes(target)) kept.delete(answer);
}

/** Stops looking after the last fill: it was undone, or another one began. */
export function stopKeeping(): void {
  timers.forEach(clearTimeout);
  timers = [];
  kept.clear();
  watched?.removeEventListener('input', theirs, true);
  watched = undefined;
}

function look(): void {
  for (const answer of kept) {
    if (!answer.timesLeft || !answer.controls.every((el) => el.isConnected) || !answer.lost()) continue;
    answer.timesLeft--;
    answer.again();
  }
}

/**
 * Forms drawn by the server and taken over by page code a moment later (Greenhouse) lose what was filled in
 * between. Called as a fill begins. `note` takes down each answer right after it is given: on a slow computer the
 * page can wipe it before the fill is over. `watch`, at the end, looks for a few seconds and gives again what the
 * page threw away, never more than twice. A fill that only `added` to the last one leaves its answers in here.
 */
export function keepFilled(doc: Document, added = false): { note: (field: Field) => void; watch: () => void } {
  if (!added) stopKeeping();
  timers.forEach(clearTimeout);
  watched = doc;
  doc.addEventListener('input', theirs, true);
  return {
    note: (field) => {
      const answer = keptAnswer(field);
      if (answer) kept.add(answer);
    },
    watch: () => {
      timers = LOOKS.map((ms) => setTimeout(look, ms));
      timers.push(setTimeout(stopKeeping, LOOKS.at(-1)! + 1));
    },
  };
}
