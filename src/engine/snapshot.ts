import { escapeRegex } from './text';

/** Elements a copy of the form can do without: code, styling, media, embedded pages and LocalApply's own notice. */
const DROPPED =
  'script, style, link, meta, noscript, template, iframe, frame, object, embed, img, picture, video, audio, canvas, svg, #localapply-ui';
/** Attributes that can carry tokens, addresses or tracking: dropped everywhere. */
const DROPPED_ATTRIBUTES =
  /^(on|style$|src$|srcset$|href$|action$|formaction$|value$|data-value$|aria-value|nonce$|integrity$)/i;
/** Where custom dropdowns show the choice made, and where pages announce it to screen readers. */
const SHOWS_CHOICE =
  '[class*="single-value"], [class*="singleValue"], [class*="multi-value"], [class*="multiValue"], [data-automation-id="selectedItemList"], [data-automation-id="promptAriaInstruction"], [aria-live], [role="status"], [role="log"], [role="alert"]';
const CHOICE_BUTTONS = 'button[aria-haspopup="listbox"], [role="combobox"]:not(input)';
/** Shorter texts are left: cutting out "of" or "DE" would spoil labels and give nothing away. */
const MIN_SECRET = 3;

/** Everything typed, picked for upload or shown as chosen on the page right now. */
function entered(doc: Document): string[] {
  const texts: (string | null | undefined)[] = [];
  for (const el of doc.querySelectorAll('input, textarea')) {
    const input = el as HTMLInputElement;
    if (!/^(?:radio|checkbox|submit|button|hidden)$/.test(input.type)) texts.push(input.value);
    for (const file of input.files ?? []) texts.push(file.name);
  }
  for (const el of doc.querySelectorAll('[contenteditable]')) texts.push(el.textContent);
  return [...new Set(texts.map((s) => s?.trim() ?? ''))]
    .filter((s) => s.length >= MIN_SECRET)
    .sort((a, b) => b.length - a.length);
}

/**
 * A copy of the page for a bug report about a form LocalApply didn't fill well: its structure, labels,
 * names and ids, without what was typed or chosen, and without scripts, images, links or hidden values.
 * The applicant saves it themselves and can read it before sharing it.
 */
export function snapshot(doc: Document): string {
  const copy = doc.documentElement.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll(DROPPED)) el.remove();
  for (const el of copy.querySelectorAll('*')) {
    for (const { name } of [...el.attributes]) if (DROPPED_ATTRIBUTES.test(name)) el.removeAttribute(name);
  }
  for (const el of copy.querySelectorAll('input')) el.removeAttribute('checked');
  for (const el of copy.querySelectorAll('option')) el.removeAttribute('selected');
  for (const el of copy.querySelectorAll(`textarea, [contenteditable], ${SHOWS_CHOICE}`)) el.textContent = '';
  for (const el of copy.querySelectorAll(CHOICE_BUTTONS)) {
    el.textContent = '';
    // "Country Germany Required": the choice is part of the name.
    el.removeAttribute('aria-label');
    el.removeAttribute('title');
  }
  // Pages repeat what was entered elsewhere: a file name under the upload, "Hello Max" above the form.
  const secrets = entered(doc);
  if (secrets.length) {
    const any = new RegExp(`(?<![\\p{L}\\p{N}])(?:${secrets.map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
    const walker = doc.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      node.textContent = (node.textContent ?? '').replace(any, '…');
    }
    for (const el of copy.querySelectorAll('[title], [aria-label]')) {
      for (const name of ['title', 'aria-label']) {
        const text = el.getAttribute(name);
        if (text) el.setAttribute(name, text.replace(any, '…'));
      }
    }
  }
  return `<!doctype html>\n${copy.outerHTML}\n`;
}
