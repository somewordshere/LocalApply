import { defineContentScript } from 'wxt/utils/define-content-script';
import { browser } from 'wxt/browser';
import { pickAdapter } from '@/src/adapters';
import { fillPage, hasApplicationForm, undoLastFill, type FillResult } from '@/src/engine';
import { addBlocks, findAddButton, type BlockKind } from '@/src/engine/blocks';
import { fillField } from '@/src/engine/fill';
import { learnFrom, type Learned } from '@/src/engine/learn';
import { highlight } from '@/src/engine/report';
import { fieldOf, isVisible, scan } from '@/src/engine/scan';
import { snapshot } from '@/src/engine/snapshot';
import { stopKeeping } from '@/src/engine/stay';
import { logUrl } from '@/src/core/applications';
import { loadKeepFilling } from '@/src/core/fill';
import { fillPlaceholders, readJob, type Job } from '@/src/engine/job';
import type { Message, Notice } from '@/src/core/messages';
import { loadProfile } from '@/src/profile/store';
import { translator, type Translate } from '@/src/ui/i18n';
import { loadLanguage } from '@/src/ui/language';
import { keepInView } from '@/src/ui/keep-in-view';
import { learnCard } from '@/src/ui/learn-card';
import { DEFAULT_PALETTE, loadPalette, PALETTES } from '@/src/ui/palette';

const HOST_ID = 'localapply-ui';
/** The floating "Fill application" button on known job sites. Off for now: fills start from the toolbar popup or the shortcut. */
const SHOW_PAGE_BUTTON = false;
const BUTTON_CHECK_MS = 1500;
const TOAST_MS = 6000;
/** Long enough to look the form over before deciding to undo. */
const UNDO_TOAST_MS = 30000;
const TOAST_TICK_MS = 500;

let running = false;

function send(message: Message): void {
  try {
    browser.runtime.sendMessage(message).catch(() => {});
  } catch {
    // Pages open since before an update of the extension keep this script but can't reach the new one.
  }
}

/** Shadow-rooted container so page styles and ours do not affect each other. */
function ui(): ShadowRoot {
  let host = document.getElementById(HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; z-index: 2147483647; right: 16px; bottom: 16px;';
    host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      /* The host is reset with "all: initial", which beats :host rules, so the font is set here.
         Colours follow the palette chosen on the profile page (see paint()); the page's own fonts are not touched. */
      .stack { font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
      button { all: unset; cursor: pointer; background: var(--accent, #1f6b4f); color: #fff; padding: 9px 14px; border-radius: 8px;
        font-weight: 600; box-shadow: 0 6px 18px rgba(28,26,22,.22); }
      button:hover { background: var(--accent-hover, #175a41); }
      button:focus-visible { outline: 2px solid var(--light, #74c79f); outline-offset: 2px; }
      .toast { display: flex; align-items: center; gap: 12px; background: #1c1a16; color: #eee9df; padding: 11px 14px; border-radius: 8px; max-width: 360px;
        border-left: 3px solid var(--light, #74c79f); box-shadow: 0 6px 18px rgba(28,26,22,.28); }
      .toast button { flex: none; background: var(--light, #74c79f); color: #1c1a16; box-shadow: none; padding: 7px 14px; border-radius: 6px; }
      .toast button:hover { background: var(--lighter, #93d6b5); }
      .toast button.close { background: none; color: #b3ac9f; padding: 4px 6px; margin: 0 -6px 0 -4px; font-size: 18px; line-height: 1; }
      .toast button.close:hover { background: none; color: #fff; }
      .learn { background: #1c1a16; color: #eee9df; padding: 12px 14px; border-radius: 8px; width: 320px; max-width: calc(100vw - 64px);
        border-left: 3px solid var(--light, #74c79f); box-shadow: 0 6px 18px rgba(28,26,22,.28); }
      .learn.open { width: 360px; }
      .learn p { margin: 0; }
      .learn .title { font-weight: 600; }
      .learn .note { color: #b3ac9f; font-size: 12px; margin-top: 4px; }
      .learn ul { list-style: none; margin: 10px 0 0; padding: 0; max-height: calc(var(--seen, 100vh) * .45); overflow-y: auto; }
      .learn li { padding: 8px 0; border-top: 1px solid #2d2a25; }
      .learn .question { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; font-weight: 600; }
      .learn input[type=checkbox] { margin: 2px 0 0; accent-color: var(--light, #74c79f); }
      .learn textarea { display: block; box-sizing: border-box; width: 100%; margin-top: 6px; padding: 6px 8px; resize: vertical;
        font: inherit; color: #eee9df; background: #2a2721; border: 1px solid #423e36; border-radius: 6px; }
      .learn textarea:focus { outline: 2px solid var(--light, #74c79f); outline-offset: 0; }
      .learn .actions { display: flex; gap: 14px; align-items: center; margin-top: 10px; }
      .learn button { padding: 6px 12px; box-shadow: none; font-weight: 600; }
      .learn button.quiet { background: none; padding: 0; border-radius: 0; color: var(--lighter, #93d6b5);
        text-decoration: underline; text-underline-offset: 3px; }
      .learn button.quiet:hover { background: none; color: #fff; }
    `;
    const stack = document.createElement('div');
    stack.className = 'stack';
    host.shadowRoot!.append(style, stack);
  }
  place(host);
  return host.shadowRoot!;
}

/**
 * Behind a modal window (LinkedIn's Easy Apply) nothing can be seen or clicked, so the notices go into it, and as
 * a popover they are still placed by the corner of the screen.
 */
function place(host: HTMLElement): void {
  const modal = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1);
  const parent = modal ?? document.documentElement;
  if (host.parentElement === parent) return;
  parent.append(host);
  if (modal && 'showPopover' in host) {
    host.popover = 'manual';
    host.showPopover();
  } else {
    host.removeAttribute('popover');
  }
}

/** Gives the notice the palette chosen on the profile page. Custom properties pass into the shadow root. */
async function paint(): Promise<void> {
  const colours = PALETTES[await loadPalette().catch(() => DEFAULT_PALETTE)];
  const host = ui().host as HTMLElement;
  host.style.setProperty('--accent', colours.accent);
  host.style.setProperty('--accent-hover', colours.hover);
  host.style.setProperty('--light', colours.light);
  host.style.setProperty('--lighter', colours.lighter);
}

const shownToast = (kind = '') =>
  document.getElementById(HOST_ID)?.shadowRoot?.querySelector<HTMLElement>(`.toast${kind}`);

/** Removes a notice after its time, which stands still while the applicant points at it, or is in the popup or another tab. */
function expire(el: HTMLElement, ms: number): void {
  let left = ms;
  const timer = setInterval(() => {
    if (!el.isConnected) return clearInterval(timer);
    if (el.matches(':hover, :focus-within') || !document.hasFocus()) return;
    left -= TOAST_TICK_MS;
    if (left <= 0) el.remove();
  }, TOAST_TICK_MS);
}

/** Shows a notice in the top frame. One given the texts for it offers Undo, and other notices don't push it away. */
function toast(text: string, undoable?: Translate): void {
  const stack = ui().querySelector('.stack')!;
  for (const old of stack.querySelectorAll(undoable ? '.toast' : '.toast:not(.undoable)')) old.remove();
  const el = document.createElement('div');
  el.className = undoable ? 'toast undoable' : 'toast';
  el.setAttribute('role', 'status');
  const words = document.createElement('span');
  words.textContent = text;
  el.append(words);
  if (undoable) {
    const undoButton = document.createElement('button');
    undoButton.type = 'button';
    undoButton.textContent = undoable('notice.undo');
    undoButton.addEventListener('click', () => {
      el.remove();
      send({ type: 'relay-undo' });
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = '×';
    close.setAttribute('aria-label', undoable('notice.close'));
    close.addEventListener('click', () => el.remove());
    el.append(undoButton, close);
  }
  stack.prepend(el);
  expire(el, undoable ? UNDO_TOAST_MS : TOAST_MS);
}

/** The notices speak the interface language chosen on the profile page. */
async function texts(): Promise<Translate> {
  return translator(await loadLanguage().catch(() => 'en' as const));
}

/** What the last fill, and taking it back, did in all frames together. Only the top frame keeps count. */
const NOTHING_FILLED = { filled: 0, open: 0, skipped: 0 };
const NOTHING_UNDONE = { restored: 0, manual: 0 };
let filled = NOTHING_FILLED;
let undone = NOTHING_UNDONE;

function summary({ filled, open, skipped }: typeof NOTHING_FILLED, t: Translate): string {
  const parts = [t('notice.filled', { n: filled })];
  if (open) parts.push(t('notice.open', { n: open }));
  if (skipped) parts.push(t('notice.skipped', { n: skipped }));
  return parts.join(' · ');
}

function undoSummary({ restored, manual }: typeof NOTHING_UNDONE, t: Translate): string {
  const undid = t('notice.undid', { n: restored });
  return manual ? `${undid} · ${t('notice.manual', { n: manual })}` : undid;
}

/** Tells the applicant something from any frame; the top frame shows it. */
function announce(notice: Notice): void {
  if (window === window.top) void show(notice);
  else send({ type: 'relay-notice', notice });
}

async function show(notice: Notice): Promise<void> {
  // Counted before anything is awaited, so frames reporting at the same moment all end up in the last notice.
  if (notice.type === 'notice-filled' && !notice.auto) {
    filled = {
      filled: filled.filled + notice.filled,
      open: filled.open + notice.open,
      skipped: filled.skipped + notice.skipped,
    };
  } else if (notice.type === 'notice-undone') {
    undone = { restored: undone.restored + notice.restored, manual: undone.manual + notice.manual };
  }
  const [t] = await Promise.all([texts(), paint()]);
  if (notice.type === 'notice') toast(notice.text);
  else if (notice.type === 'notice-undone') toast(undoSummary(undone, t));
  else if (notice.auto) toast(t('notice.nextStep', { n: notice.filled }), t);
  else toast(summary(filled, t), filled.filled ? t : undefined);
}

function undo(): void {
  stopKeeping();
  // What was just taken back, and whatever comes next, waits until the applicant asks for a fill again.
  stepsPaused = true;
  undone = NOTHING_UNDONE;
  shownToast('.undoable')?.remove();
  const result = undoLastFill(document);
  send({ type: 'undo-result', result });
  if (!result.restored && !result.manual.length) return;
  announce({ type: 'notice-undone', restored: result.restored, manual: result.manual.length });
}

/** The posting this page shows, with its address; only the top frame can tell. */
function thisJob(): Job {
  return { ...readJob(document), url: logUrl(location.href), hasForm: hasApplicationForm(document, location) };
}

/** "jobs.acme.com" and "www.acme.com" are the same site; good enough here for "acme.co.uk", too. */
const siteOf = (host: string) => host.split('.').slice(-2).join('.');

/** Set when this frame belongs to another site than the page around it, which may have the form itself. */
function embeddedIn(job: Job | undefined): { besideForm: boolean } | undefined {
  if (window === window.top || !job?.url || !location.hostname) return undefined;
  if (siteOf(new URL(job.url).hostname) === siteOf(location.hostname)) return undefined;
  return { besideForm: Boolean(job.hasForm) };
}

/*
 * Learning answers. After a fill, what the applicant types into questions LocalApply couldn't answer is
 * kept here, in this frame's memory only, and offered for saving. Nothing is written unless they press Save,
 * and nothing is watched on a page that wasn't filled.
 */
let learning = false;
let fillJob: Job | undefined;
/** Answers on offer, by question. */
const learned = new Map<string, Learned>();
/**
 * Answers already offered, by question, as they stand in the form: whether saved, edited in the card or
 * turned down, they are not offered again unless the applicant changes them in the form.
 */
const offered = new Map<string, string>();
let card: HTMLElement | null = null;

function closeCard(): void {
  card?.remove();
  card = null;
}

async function showCard(): Promise<void> {
  const [t] = await Promise.all([texts(), paint()]);
  // An open list keeps what the applicant is editing; it is rebuilt the next time.
  if (card?.classList.contains('open')) return;
  closeCard();
  if (!learned.size) return;
  const items = [...learned.values()];
  const settle = () => {
    for (const item of items) {
      offered.set(item.label, item.answer);
      learned.delete(item.label);
    }
    closeCard();
  };
  card = learnCard(items, t, {
    dismiss: settle,
    save: (picked) => {
      settle();
      if (!picked.length) return;
      const message: Message = { type: 'save-answers', answers: picked };
      browser.runtime
        .sendMessage(message)
        .then(() => announce({ type: 'notice', text: t('learn.saved', { n: picked.length }) }))
        .catch(() => announce({ type: 'notice', text: t('options.saveError') }));
    },
  });
  ui().querySelector('.stack')!.append(card);
  // Typed answers stay in the frame they were typed in: the page around it may belong to another site.
  if (window !== window.top) keepInView(ui().host as HTMLElement, card);
}

/** The control an event really happened on, also inside shadow roots; null for LocalApply's own notice. */
function eventTarget(event: Event): HTMLElement | null {
  const target = event.composedPath()[0];
  if (!(target instanceof HTMLElement)) return null;
  const root = target.getRootNode();
  return root instanceof ShadowRoot && (root.host as HTMLElement).id === HOST_ID ? null : target;
}

async function noticeAnswer(event: Event): Promise<void> {
  // LocalApply typing is not the applicant answering.
  const target = running ? null : eventTarget(event);
  if (!target) return;
  const answer = learnFrom(target, await loadProfile(), {
    hints: pickAdapter(location, document)?.hints,
    job: fillJob,
  });
  if (!answer) {
    // Emptied again: no longer an answer to offer.
    const label = fieldOf(target)?.label;
    if (label && learned.delete(label)) void showCard();
    return;
  }
  if (offered.get(answer.label) === answer.answer || learned.get(answer.label)?.answer === answer.answer) return;
  learned.set(answer.label, answer);
  void showCard();
}

function startLearning(job: Job | undefined): void {
  fillJob = job;
  if (learning) return;
  learning = true;
  // Storage is out of reach once the extension was updated under an open page; then there is nothing to offer.
  const notice = (event: Event) => void noticeAnswer(event).catch(() => {});
  document.addEventListener('focusout', notice, true);
  // Dropdowns and radio buttons answer on change, sometimes without taking focus.
  document.addEventListener('change', notice, true);
}

/** "Save what's in this field as an answer" from the right-click menu: no fill needed first. */
async function saveMenuTarget(job: Job | undefined): Promise<void> {
  const t = await texts();
  const answer =
    menuTarget &&
    learnFrom(menuTarget, await loadProfile(), { hints: pickAdapter(location, document)?.hints, job: job ?? fillJob });
  if (!answer) return announce({ type: 'notice', text: t('notice.nothingToSave') });
  offered.set(answer.label, answer.answer);
  if (learned.delete(answer.label)) void showCard();
  const message: Message = { type: 'save-answers', answers: [answer] };
  browser.runtime
    .sendMessage(message)
    .then(() => announce({ type: 'notice', text: t('learn.saved', { n: 1 }) }))
    .catch(() => announce({ type: 'notice', text: t('options.saveError') }));
}

/*
 * Steps of a multi-page application that swap the form without loading a page (Workday, SuccessFactors):
 * after a fill, form fields that appear later in this frame are filled too, while "keep filling" is on.
 * Steps that load a new page are filled by the background script.
 */
const STEP_SETTLE_MS = 800;
/**
 * Fills in a row without a click or key press from the applicant. A step can reveal further questions, but a
 * page that rebuilds its form after every change must not keep LocalApply going for ever.
 */
const MAX_UNASKED = 3;
let unasked = 0;
let stepsPaused = false;
let watchingSteps = false;
let stepJob: Job | undefined;
const knownFields = new WeakSet<Element>();

/** Signing in or paying is never a step of an application to fill unasked. */
function asksForSecrets(): boolean {
  const secrets = document.querySelectorAll('input[type="password"], [autocomplete^="cc-"]');
  return [...secrets].some(isVisible);
}

/** Fills the fields that appeared since the last look, and only those: a box the applicant emptied stays empty. */
async function fillNewFields(): Promise<void> {
  if (running || stepsPaused || unasked >= MAX_UNASKED || !(await loadKeepFilling())) return;
  const fresh = newFields();
  if (!fresh.length || running || asksForSecrets()) return;
  unasked++;
  await run(false, stepJob, true, new Set(fresh));
}

/** Notes every field now on the page; returns those not seen before, leaving out open dropdown lists. */
function newFields(): Element[] {
  const fresh: Element[] = [];
  for (const { el } of scan(document)) {
    if (knownFields.has(el)) continue;
    knownFields.add(el);
    if (!el.closest('[role="listbox"], [role="menu"]')) fresh.push(el);
  }
  return fresh;
}

function watchSteps(job: Job | undefined): void {
  stepJob = job;
  if (watchingSteps) return;
  watchingSteps = true;
  for (const type of ['pointerdown', 'keydown']) {
    document.addEventListener(type, (event) => event.isTrusted && (unasked = 0), true);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    // Rejects once the extension was updated under this page.
    timer = setTimeout(() => void fillNewFields().catch(() => observer.disconnect()), STEP_SETTLE_MS);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
}

/** Presses the form's "add" button for jobs or schools as often as asked in the popup, then fills. */
async function addAndFill(kind: BlockKind, count: number, job: Job | undefined): Promise<void> {
  // The button may be in another frame, which then reports what it filled.
  if (!running) filled = NOTHING_FILLED;
  if (running || !findAddButton(document, kind)) return;
  await addBlocks(document, kind, count);
  await run(false, job);
}

/*
 * "Fill this field with" from the right-click menu. The menu says only which frame was clicked, so each
 * frame remembers the control its last right-click was on.
 */
let menuTarget: HTMLElement | null = null;

async function fillMenuTarget(value: string, job: Job | undefined): Promise<void> {
  const field = menuTarget && fieldOf(menuTarget);
  if (!field) return;
  const text = fillPlaceholders(value, job);
  // Asked for this text by name: put it in even when the page doesn't say the employer, and say what to finish.
  if (await fillField(field, [text ?? value])) highlight(field, 'filled');
  if (text === null) {
    const t = await texts();
    announce({ type: 'notice', text: t('notice.placeholdersLeft') });
  }
}

/** How long after it began to load a page may still be starting its own code. */
const STARTING_UP_MS = 15000;
/** On a slow computer that code can throw the form away in the middle of a fill and draw it anew. */
const REDRAWN_SETTLE_MS = 500;
const MAX_REDRAWN = 2;

/** Too small to show a form: counters, ads and other helpers of the page, which get nothing about the applicant. */
const isHelperFrame = () => window !== window.top && (window.innerWidth < 120 || window.innerHeight < 40);

async function run(overwrite: boolean, given?: Job, auto = false, only?: Set<Element>): Promise<void> {
  if (running || isHelperFrame() || (auto && asksForSecrets())) return;
  // A fill started without the job (an older popup) can still read it here in the top frame.
  const job = given ?? (window === window.top ? thisJob() : undefined);
  running = true;
  if (!auto) {
    stepsPaused = false;
    unasked = 0;
    filled = NOTHING_FILLED;
  }
  // From here on, a field not on this list appeared because of this fill or after it.
  if (!only) newFields();
  send({ type: 'fill-start', ...(auto ? { auto } : {}) });
  let result: FillResult = { adapter: null, total: 0, filled: [], missing: [], unmatched: [], skipped: 0 };
  try {
    const profile = await loadProfile();
    const startingUp = performance.now() < STARTING_UP_MS;
    const fillNow = () =>
      fillPage(document, profile, { overwrite, location, job, only, embedded: embeddedIn(job), startingUp });
    result = await fillNow();
    for (let i = 0; result.replaced && startingUp && !only && i < MAX_REDRAWN; i++) {
      await new Promise((resolve) => setTimeout(resolve, REDRAWN_SETTLE_MS));
      newFields();
      result = await fillNow();
    }
    if (result.total > 0) {
      startLearning(job);
      watchSteps(job);
    }
    // A next step or a frame inside the page speaks up only when something was filled there.
    if (result.filled.length > 0 || (result.total > 0 && !auto && window === window.top)) {
      announce({
        type: 'notice-filled',
        filled: result.filled.length,
        open: result.unmatched.length + result.missing.length,
        skipped: result.skipped,
        ...(auto ? { auto } : {}),
      });
    }
  } catch (error) {
    console.error('[LocalApply]', error);
  } finally {
    running = false;
    send({ type: 'fill-result', result, job, ...(auto ? { auto } : {}) });
    // Answers can reveal questions ("If yes, …") while the fill is still going.
    if (watchingSteps) setTimeout(() => void fillNewFields().catch(() => {}), STEP_SETTLE_MS);
  }
}

/** Shows a one-click button while a known application form is on screen. */
function watchForForm(): void {
  const update = () => {
    const adapter = pickAdapter(location, document);
    const show =
      Boolean(adapter) &&
      (adapter!.ready?.(document) ?? true) &&
      Boolean(document.querySelector('input, textarea, select'));
    const existing = document.getElementById(HOST_ID)?.shadowRoot?.querySelector('button.fill');
    if (show && !existing) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'fill';
      button.textContent = 'Fill application';
      void texts().then((t) => (button.textContent = t('notice.fillButton')));
      void paint();
      button.addEventListener('click', () => send({ type: 'relay-fill' }));
      ui().querySelector('.stack')!.append(button);
    } else if (!show && existing) {
      existing.remove();
    }
  };
  update();
  setInterval(update, BUTTON_CHECK_MS);
}

export default defineContentScript({
  matches: ['<all_urls>'],
  allFrames: true,
  runAt: 'document_idle',
  main() {
    browser.runtime.onMessage.addListener((message: Message) => {
      if (message?.type === 'fill') void run(Boolean(message.overwrite), message.job, Boolean(message.auto));
      if (message?.type === 'add-blocks') void addAndFill(message.kind, message.count, message.job);
      if (message?.type === 'save-field') void saveMenuTarget(message.job);
      if (message?.type === 'snapshot' && scan(document).length) {
        send({ type: 'snapshot-part', html: snapshot(document), url: logUrl(location.href) });
      }
      if (message?.type === 'undo' && !running) undo();
      if (message?.type === 'notice' || message?.type === 'notice-filled' || message?.type === 'notice-undone') {
        void show(message);
      }
      if (message?.type === 'fill-field') void fillMenuTarget(message.value, message.job);
      // Only the top frame is asked; its answer is the reply.
      if (message?.type === 'read-job') return Promise.resolve(thisJob());
    });
    // Only remembers where the menu opened; nothing on the page is read until an item is chosen.
    document.addEventListener('contextmenu', (event) => (menuTarget = eventTarget(event)), true);
    // The next page of an application being filled is filled too; the background knows whether this is one.
    if (window === window.top) send({ type: 'page-loaded', host: location.hostname });
    if (SHOW_PAGE_BUTTON) watchForForm();
  },
});
