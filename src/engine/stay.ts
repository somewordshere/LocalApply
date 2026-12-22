import { isChosen } from './choice';
import { fire, setNativeValue, typeInto } from './fill';
import type { Change } from './undo';

/** When to look again, in ms after the fill. Server-rendered React forms can take a few seconds to come alive. */
const LOOKS = [400, 1000, 1800, 2800, 4000];

let stopWatching: (() => void) | undefined;

/** Stops looking after the last fill: it was undone, or another one began. */
export function stopKeeping(): void {
  stopWatching?.();
  stopWatching = undefined;
}

/** One answer of the last fill, and how to give it again. */
interface Kept {
  /** The controls it is made with: one box or list, or every button of a group. */
  controls: Element[];
  /** Whether the page threw it away: the box is empty again, or nothing is chosen. */
  lost: () => boolean;
  again: () => void;
  timesLeft: number;
}

function keptAnswer({ field }: Change): Kept | undefined {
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

/**
 * Forms drawn by the server and taken over by page code a moment later (Greenhouse) lose what was filled in
 * between. For a few seconds after a fill, gives the answers again that the page threw away. A field the
 * applicant has used is theirs, and no answer is given again more than twice.
 */
export function keepFilled(doc: Document, changes: readonly Change[]): void {
  stopKeeping();
  const kept = new Set(changes.map(keptAnswer).filter((answer) => answer !== undefined));
  if (!kept.size) return;

  const theirs = (event: Event) => {
    if (!event.isTrusted) return;
    const target = event.composedPath()[0] as Element;
    for (const answer of kept) if (answer.controls.includes(target)) kept.delete(answer);
  };
  doc.addEventListener('input', theirs, true);
  const timers = LOOKS.map((ms, i) =>
    setTimeout(() => {
      for (const answer of kept) {
        if (!answer.timesLeft || !answer.controls.every((el) => el.isConnected) || !answer.lost()) continue;
        answer.timesLeft--;
        answer.again();
      }
      if (i === LOOKS.length - 1) stopKeeping();
    }, ms),
  );
  stopWatching = () => {
    timers.forEach(clearTimeout);
    doc.removeEventListener('input', theirs, true);
  };
}
