import { isVisible, shadowRoots } from '../engine/scan';
import { host, type Adapter } from './types';

const EASY_APPLY_MODAL =
  '.jobs-easy-apply-modal, .jobs-easy-apply-content, [data-test-modal-id="easy-apply-modal"], [role="dialog"][aria-labelledby*="easy-apply"]';
/** Any other window with a form in it counts when its text is about applying. */
const DIALOG = '[role="dialog"], dialog[open]';
const APPLYING = /\bappl(?:y|ication)|bewerb|postul|candidat|sollicit|aplik/i;

/** The Easy Apply window, also inside a shadow root; null while it is closed. */
function applyWindow(doc: Document): Element | null {
  const roots = shadowRoots(doc);
  for (const root of roots) {
    const modal = root.querySelector(EASY_APPLY_MODAL);
    if (modal) return modal;
  }
  for (const root of roots) {
    for (const dialog of root.querySelectorAll(DIALOG)) {
      if (
        dialog.querySelector('input, select, textarea') &&
        isVisible(dialog) &&
        APPLYING.test(dialog.textContent ?? '')
      )
        return dialog;
    }
  }
  return null;
}

export const linkedin: Adapter = {
  name: 'LinkedIn',
  matches: host(/(^|\.)linkedin\.com$/),
  hints: [
    { selector: '[id*="phoneNumber-nationalNumber"]', key: 'phone' },
    { selector: '[id*="phoneNumber-country"]', key: 'phoneCountryCode' },
  ],
  scope: applyWindow,
  ready: (doc) => Boolean(applyWindow(doc)),
};
