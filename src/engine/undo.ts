import { isChosen } from './choice';
import { chosenIn, fire, setNativeValue, typeIntoEditor } from './fill';
import { clearHighlights, highlight } from './report';
import { current } from './scan';
import type { Field } from './types';

/** Puts a field back the way it was before the fill. Resolves to false when that was not possible. */
type Restore = () => boolean;

export interface UndoResult {
  /** Fields put back the way they were. */
  restored: number;
  /** Fields the applicant has to change back by hand (custom dropdowns). */
  manual: { label: string }[];
}

export interface Change {
  field: Field;
  restore: Restore;
}

/** What the most recent fill in this frame changed, in fill order. */
let lastFill: Change[] = [];

function setChecked(input: HTMLInputElement, checked: boolean): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set;
  if (setter) setter.call(input, checked);
  else input.checked = checked;
  fire(input, 'input');
  fire(input, 'change');
}

/** Captures what the field holds right now so the fill can be taken back. */
export function remember(field: Field): Restore {
  const el = field.el;
  switch (field.kind) {
    case 'radio':
    case 'checkgroup': {
      if (!(el instanceof HTMLInputElement)) {
        // Yes/no buttons: an earlier choice can be pressed again, but pressing can't make "nothing chosen".
        const before = field.options.find((o) => isChosen(o.el))?.el;
        return () => {
          if (before && !isChosen(before)) before.click();
          return Boolean(before);
        };
      }
      const controls = field.options.map((o) => o.el as HTMLInputElement);
      const before = controls.map((i) => i.checked);
      return () => {
        const inputs = controls.map(current);
        // Clicking goes through the page's own handlers; a radio can only be unticked directly.
        inputs.forEach((input, i) => {
          if (input.checked !== before[i] && (field.kind === 'checkgroup' || before[i])) input.click();
        });
        inputs.forEach((input, i) => {
          if (input.checked !== before[i]) setChecked(input, before[i]);
        });
        return inputs.every((input, i) => input.checked === before[i]);
      };
    }
    case 'file': {
      const input = el as HTMLInputElement;
      const before = input.files;
      return () => {
        // Emptied by the page, which has sent the file off: only its own "remove" can take that back.
        if (!input.files?.length) return false;
        if (before?.length) input.files = before;
        else input.value = '';
        fire(input, 'input');
        fire(input, 'change');
        return (input.files?.length ?? 0) === (before?.length ?? 0);
      };
    }
    case 'select': {
      const { selectedIndex: index, value } = el as HTMLSelectElement;
      return () => {
        const select = current(el as HTMLSelectElement);
        setNativeValue(select, value);
        select.selectedIndex = index;
        fire(select, 'input');
        fire(select, 'change');
        return select.selectedIndex === index;
      };
    }
    case 'combobox': {
      // The choice lives in the widget's own state, out of reach once an option was clicked.
      // Only a dropdown that still shows what it showed before counts as put back.
      const shown = () =>
        el instanceof HTMLInputElement
          ? [el.value, el.closest('[class*="control"]')?.textContent, ...chosenIn(el).map((c) => c.textContent)].join(
              '|',
            )
          : (el.textContent ?? '');
      const before = shown();
      return () => shown() === before;
    }
    default: {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const before = el.value;
        return () => {
          const box = current(el);
          setNativeValue(box, before);
          fire(box, 'input');
          fire(box, 'change');
          return box.value === before;
        };
      }
      const before = el.textContent ?? '';
      return () => {
        typeIntoEditor(el, before);
        return (el.textContent ?? '').trim() === before.trim();
      };
    }
  }
}

/**
 * Makes these changes the ones Undo takes back. A fill that changed nothing keeps the previous record, and one
 * that only added to it (a question that appeared because of an answer) is undone together with it.
 */
export function rememberFill(changes: Change[], added = false): void {
  if (!changes.length) return;
  lastFill = added ? [...lastFill.filter((c) => current(c.field.el).isConnected), ...changes] : changes;
}

/** Puts back every field the most recent fill changed. Fields it cannot put back stay outlined. */
export function undoLastFill(doc: Document): UndoResult {
  const result: UndoResult = { restored: 0, manual: [] };
  clearHighlights(doc);
  for (const { field, restore } of [...lastFill].reverse()) {
    if (current(field.el).isConnected && restore()) {
      result.restored++;
    } else {
      result.manual.push({ label: field.label || field.placeholder || 'Unlabelled field' });
      highlight(field, 'attention');
    }
  }
  lastFill = [];
  return result;
}
