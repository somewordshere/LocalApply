import { pickAdapter } from '../adapters';
import type { Profile } from '../profile/schema';
import { fillPlaceholders, type Job } from './job';
import { countBlocks } from './blocks';
import { splitsAnswer } from './choice';
import {
  attachFile,
  DIAL_CODE_ONLY,
  fillField,
  formatDate,
  hasValue,
  isAttached,
  monthCandidates,
  type FillRules,
} from './fill';
import { asksSomethingElse, findCustom, findOwn, hintFor, matchField, PERMIT_KEYS } from './match';
import { isSalary, periodChoices, showsPeriod } from './period';
import { isStatusList, statusChoice } from './permit';
import { rangeWith } from './ranges';
import { clearHighlights, highlight } from './report';
import { resolve } from './resolve';
import { APPLICATION_KEYS, DATE_KEYS, MONTH_KEYS, YES_NO_KEYS } from './rules';
import { current, scan } from './scan';
import { norm } from './text';
import type { Field, FieldKey, FieldOutcome, FillResult } from './types';
import { keepFilled } from './stay';
import { remember, rememberFill, type Change } from './undo';
import { mayTakeCv } from './uploads';

export interface FillOptions {
  /** Replace values that are already present. */
  overwrite?: boolean;
  location?: { hostname: string; pathname: string };
  /** The posting, for {company} and {position} in the cover letter and saved answers. */
  job?: Job;
  /** Fill only inside this element (the welcome page's practice form) instead of the whole page. */
  root?: ParentNode;
  /** Fill only these controls, new since the last fill, and leave alone what the applicant emptied elsewhere. */
  only?: Set<Element>;
  /** This document is a frame of another site, inside a page that may hold the application form itself. */
  embedded?: { besideForm: boolean };
  /**
   * The page has only just loaded and its own code may still be starting: dropdowns that don't open are tried once
   * more at the end, and answers the page wipes are given again. Later on, a box that empties itself does so on
   * purpose (a "Clear" button, say).
   */
  startingUp?: boolean;
}

const DIGITS_ONLY_HINT =
  /numeric only|numbers only|digits only|nur (ziffern|zahl(en)?)|uniquement des chiffres|solo n[uú]meros/i;
const CURRENCY_HINT = /[€$£]|\b(eur|euro|usd|gbp|chf|pln)\b/i;

/** A form with at least this many recognised fields is taken to be the application. */
const APPLICATION_FORM_MIN = 3;
/** How long after a dropdown didn't open to try it again on a page that is starting up. */
const TRY_AGAIN_MS = 2500;

function isNumeric(field: Field): boolean {
  const mode = field.el.getAttribute('inputmode');
  return field.type === 'number' || mode === 'numeric' || mode === 'decimal' || DIGITS_ONLY_HINT.test(field.label);
}

/** "Current company" beside the company boxes of a work history is a question of its own. */
const CURRENT =
  /(?<!\p{L})(?:current\p{L}*|present|aktuell\p{L}*|derzeitig\p{L}*|momentan\p{L}*|actuel\p{L}*|actual|attual\p{L}*|huidige?|atual|obecn\p{L}*)(?!\p{L})/u;
const JOB_KEYS = new Set<FieldKey>(['currentEmployer', 'currentTitle']);

const nothing = (adapter: string | null): FillResult => ({
  adapter,
  total: 0,
  filled: [],
  missing: [],
  unmatched: [],
  skipped: 0,
  fields: [],
  usedAnswers: [],
});

/** What the kind of detail asks for beyond its values. */
function rulesFor(
  key: FieldKey,
  candidates: string[],
  profile: Profile,
  searched: boolean,
  suggestions?: string,
): FillRules {
  // A bare number may only match an option's hidden value where that value is known to be one: months.
  const rules: FillRules = { numericValues: MONTH_KEYS.has(key), suggestions };
  if (key === 'location' || (key === 'city' && searched)) {
    const city = profile.city.trim();
    return { ...rules, slow: true, allWords: true, exactly: [city], search: [candidates[0], city].filter(Boolean) };
  }
  if (key === 'phoneCountryCode') {
    const [name, ...others] = candidates;
    return { ...rules, search: [name, profile.phoneCountryCode.trim(), ...others] };
  }
  const several = (options: string[]) =>
    YES_NO_KEYS.has(key) && key !== 'veteran' && splitsAnswer(options, candidates) ? [] : undefined;
  // A custom dropdown can turn out to list statuses once it is open. Looked at whole first, not by searching "Yes".
  if (PERMIT_KEYS.has(key)) {
    const search = key === 'permitType' ? [''] : ['', ...candidates];
    const onceShown = (options: string[]) =>
      isStatusList(options) ? statusChoice(options, profile) : key === 'permitType' ? [] : several(options);
    return { ...rules, search, onceShown };
  }
  if (YES_NO_KEYS.has(key)) return { ...rules, onceShown: several };
  if (key === 'yearsOfExperience') {
    const onceShown = (options: string[]) => {
      const range = rangeWith(options, candidates[0]);
      return range === undefined ? undefined : [range];
    };
    // The whole list first: searching for "6" would hide "4 to 8 years".
    return { ...rules, search: ['', ...candidates], onceShown };
  }
  return rules;
}

/** Whether the document holds an application form: it asks for something only an application asks for. */
export function hasApplicationForm(doc: Document, location: FillOptions['location'] = doc.location): boolean {
  const adapter = pickAdapter(location, doc);
  const root = adapter?.scope ? adapter.scope(doc) : doc;
  return Boolean(root) && scan(root!).some((field) => APPLICATION_KEYS.has(matchField(field, adapter?.hints)));
}

/** Fills every recognised field in the document. Never clicks submit or navigation buttons. */
export async function fillPage(doc: Document, profile: Profile, options: FillOptions = {}): Promise<FillResult> {
  const location = options.location ?? doc.location ?? { hostname: '', pathname: '' };
  const adapter = pickAdapter(location, doc);
  // A site whose form sits in a window of its own has nothing to fill while that window is closed.
  const root = options.root ?? (adapter?.scope ? adapter.scope(doc) : doc);

  clearHighlights(doc);
  const result = nothing(adapter?.name ?? null);
  if (!root) return result;
  let fields = scan(root);
  const keys = new Map<Field, FieldKey | null>();
  for (const field of fields) keys.set(field, matchField(field, adapter?.hints));

  // A chat or a newsletter often sits in a frame of its own. An application there is one of a known system, asks
  // for something only applications do, or is the only form around and asks for more than a name and an address.
  if (options.embedded && !adapter && !fields.some((f) => APPLICATION_KEYS.has(keys.get(f)!))) {
    const matched = fields.filter((f) => keys.get(f)).length;
    if (options.embedded.besideForm || matched < APPLICATION_FORM_MIN) return result;
  }

  // Newsletter and contact forms share the page with the application; leave them alone.
  // Uploads stay: some job sites put the CV upload in a form of its own.
  const formOf = (field: Field) => field.el.closest('form');
  const matchedPerForm = new Map<Element | null, number>();
  for (const field of fields) {
    if (keys.get(field)) matchedPerForm.set(formOf(field), (matchedPerForm.get(formOf(field)) ?? 0) + 1);
  }
  if (Math.max(0, ...matchedPerForm.values()) >= APPLICATION_FORM_MIN) {
    fields = fields.filter((field) => {
      const form = formOf(field);
      return form === null || field.kind === 'file' || (matchedPerForm.get(form) ?? 0) > 1;
    });
  }

  // A lone upload that doesn't say what it is for is almost always the CV.
  if (!fields.some((f) => keys.get(f) === 'cv')) {
    const uploads = fields.filter((f) => f.kind === 'file' && !keys.get(f) && !hintFor(f, adapter?.hints));
    if (uploads.length === 1 && mayTakeCv(uploads[0])) keys.set(uploads[0], 'cv');
  }

  // The phone number depends on whether its country picker could be set, so the picker goes first.
  const phoneAt = fields.findIndex((f) => keys.get(f) === 'phone');
  const phoneFilled = phoneAt >= 0 && hasValue(fields[phoneAt]);
  const pickerAt = fields.findIndex((f) => keys.get(f) === 'phoneCountryCode');
  if (phoneAt >= 0 && pickerAt > phoneAt) fields.splice(phoneAt, 0, ...fields.splice(pickerAt, 1));

  // Likewise the list of pay periods beside a salary: an amount goes in only once the list says what it is for.
  const amounts = fields.filter((f) => isSalary(keys.get(f)));
  for (const f of fields) if (keys.get(f) === 'salaryPeriod' && !amounts.length) keys.set(f, null);
  const periodAt = fields.findIndex((f) => keys.get(f) === 'salaryPeriod');
  const periodList = fields[periodAt] as Field | undefined;
  if (periodList) fields.splice(fields.indexOf(amounts[0]), 0, ...fields.splice(periodAt, 1));
  /** Whether an amount is going in; beside one that is already there, the list is the applicant's own choice. */
  const setsAmount =
    (options.overwrite || !amounts.some(hasValue)) &&
    [profile.salaryAmount, profile.salaryMin, profile.salaryMax].some((amount) => amount.trim());

  const saysCurrent = (f: Field) => JOB_KEYS.has(keys.get(f)!) && CURRENT.test(norm(f.label));
  /** Asked apart from the work history, whose blocks count from the first job all the same. */
  const standsApart = (field: Field) =>
    saysCurrent(field) && fields.some((f) => keys.get(f) === keys.get(field) && !saysCurrent(f));

  const present = new Set(fields.map((f) => keys.get(f)).filter((k): k is FieldKey => Boolean(k)));
  result.total = fields.length;
  const note = (field: Field, key: string | null, outcome: FieldOutcome) =>
    result.fields!.push({ label: field.label || field.placeholder || key || '', key, outcome });
  const changes: Change[] = [];
  const kept = options.startingUp ? keepFilled(doc, Boolean(options.only)) : undefined;
  const filled = (field: Field, key: string, restore: Change['restore']) => {
    changes.push({ field, restore });
    kept?.note(field);
    result.filled.push({ label: field.label || field.placeholder || key, key });
    note(field, key, 'filled');
    highlight(field, 'filled');
  };
  const flagUnmatched = (field: Field, key: FieldKey | null) => {
    // Optional consent boxes and controls nobody labelled are not worth the applicant's attention.
    note(field, key, 'unmatched');
    const label = field.label || field.placeholder;
    if (!label || (field.kind === 'checkbox' && !field.required)) return;
    result.unmatched.push({ label, required: field.required });
    if (field.required) highlight(field, 'attention');
  };
  const flagMissing = (field: Field, key: FieldKey) => {
    result.missing.push({ label: field.label || field.placeholder || key, key });
    note(field, key, 'missing');
    if (field.required) highlight(field, 'attention');
  };
  /** Fills the field with the applicant's saved answer to its question. Resolves to whether there was one that fits. */
  const trySavedAnswer = async (field: Field): Promise<boolean> => {
    if (field.kind === 'file' || field.kind === 'checkbox') return false;
    const saved = findCustom(field, profile.customAnswers);
    const answer = saved && fillPlaceholders(saved.answer, options.job);
    if (!answer) return false;
    const restore = remember(field);
    if (!(await fillField(field, [answer], { numericValues: false }))) return false;
    filled(field, 'custom answer', restore);
    result.usedAnswers!.push(saved.id);
    return true;
  };

  // The n-th field of a key gets the n-th entry of a list (languages now, work history later).
  const seen = new Map<FieldKey, number>();
  /** A phone country picker that couldn't be set; the number then has to say its country itself. */
  let stuckPicker: Field | undefined;
  let fullNumber = false;

  /** Dropdowns that didn't open, by the place their value has in a list; they come around again at the end. */
  const triedBefore = new Map<Field, number>();
  let tryAgainAt = 0;

  const replaced = () => fields.length > 0 && fields.every((f) => !f.el.isConnected);

  for (const field of fields) {
    const again = triedBefore.has(field);
    if (again) await new Promise((resolve) => setTimeout(resolve, tryAgainAt - Date.now()));
    // Redrawn by the page since the scan: the box now in its place, or a new field for another time.
    if (!field.el.isConnected) {
      if (replaced()) break;
      if (!field.options.length) field.el = current(field.el);
      if (!field.el.isConnected) continue;
    }
    const key = keys.get(field) ?? null;
    // Phone country pickers show a preselected country; like a prefilled dial code, that is not an answer yet.
    const presetPicker =
      key === 'phoneCountryCode' && (field.kind === 'combobox' || field.kind === 'select') && !phoneFilled;
    const presetPeriod = key === 'salaryPeriod' && setsAmount;
    // The n-th field of a key is the n-th block, also when an earlier block was already filled and is skipped.
    const index = triedBefore.get(field) ?? adapter?.blockIndex?.(field.el) ?? (key ? (seen.get(key) ?? 0) : 0);
    const apart = key !== null && standsApart(field);
    if (key && !apart && !again) seen.set(key, index + 1);
    if (options.only && !options.only.has(field.el) && !field.options.some((o) => options.only!.has(o.el))) continue;
    if (!options.overwrite && !presetPicker && !presetPeriod && hasValue(field)) {
      result.skipped++;
      note(field, key, 'skipped');
      continue;
    }

    // An answer saved for exactly this question beats what its words suggest.
    if ((!key || findOwn(field, profile.customAnswers)) && (await trySavedAnswer(field))) continue;
    if (!key) {
      flagUnmatched(field, key);
      continue;
    }

    const otherPeriod = isSalary(key) && periodList !== undefined && !showsPeriod(periodList, profile.salaryPeriod);
    if (otherPeriod || asksSomethingElse(field, key, profile, options.job) || (key === 'salaryPeriod' && !setsAmount)) {
      if (!(await trySavedAnswer(field))) flagUnmatched(field, key);
      continue;
    }

    // A phone box prefilled with "+49" wants the full international number even beside a country picker.
    const dialCodePrefilled =
      key === 'phone' &&
      DIAL_CODE_ONLY.test((field.el as HTMLInputElement).value ?? '') &&
      (field.el as HTMLInputElement).value.includes('+');
    let candidates = resolve(key, profile, {
      label: field.label || field.placeholder,
      index: apart ? 0 : index,
      has: (k) => present.has(k) && !(k === 'phoneCountryCode' && (dialCodePrefilled || stuckPicker)),
      numeric: isNumeric(field) || (key === 'salary' && CURRENCY_HINT.test(field.label)),
      choice: field.kind === 'select' || field.kind === 'radio' || field.kind === 'combobox',
    });
    if (key === 'coverLetterText' && candidates.length) {
      // The page didn't say which company or job this is; a letter with a gap is worse than none.
      const letter = fillPlaceholders(candidates[0], options.job);
      candidates = letter === null ? [] : [letter];
    }
    if (!candidates.length) {
      if (!(await trySavedAnswer(field))) flagMissing(field, key);
      continue;
    }
    // A searchable list of towns has the namesakes too: "Berlin, CT, USA". The country tells them apart.
    if (key === 'city' && field.kind === 'combobox' && profile.country.trim()) {
      candidates = resolve('location', profile, { has: () => false, numeric: false });
    }
    if (key === 'salaryPeriod') candidates = periodChoices(field.options, profile.salaryPeriod);
    const offered = field.options.map((o) => o.text);
    if (key === 'permitType' && offered.length) candidates = statusChoice(offered, profile);
    // The veteran question comes with wordings of its own, tried before a plain yes or no.
    if (YES_NO_KEYS.has(key) && key !== 'veteran' && splitsAnswer(offered, candidates)) candidates = [];
    if (key === 'yearsOfExperience') {
      const range = rangeWith(offered, candidates[0]);
      if (range) candidates = [range];
    }
    if (MONTH_KEYS.has(key)) candidates = monthCandidates(candidates[0], field);
    if (DATE_KEYS.has(key) && (field.kind === 'text' || field.kind === 'date')) {
      candidates = [formatDate(candidates[0], field)];
    }

    const stored = key === 'coverLetterFile' ? profile.coverLetterFile : profile.cv;
    if (field.kind === 'file' && stored && isAttached(field.el as HTMLInputElement, stored.name)) {
      result.skipped++;
      note(field, key, 'skipped');
      continue;
    }

    const restore = remember(field);
    let stayedShut = false;
    let done: boolean;
    if (field.kind === 'file') {
      done = stored ? await attachFile(field.el as HTMLInputElement, stored) : false;
    } else {
      const suggestions = hintFor(field, adapter?.hints)?.suggestions;
      const searched = field.kind === 'combobox';
      done = await fillField(field, candidates, {
        ...rulesFor(key, candidates, profile, searched, suggestions),
        stayedShut: () => (stayedShut = true),
      });
    }
    if (!done && stayedShut && options.startingUp && !again) {
      triedBefore.set(field, index);
      tryAgainAt = Date.now() + TRY_AGAIN_MS;
      fields.push(field);
      continue;
    }

    if (done) {
      filled(field, key, restore);
      if (key === 'phone') fullNumber = (field.el as HTMLInputElement).value?.trim().startsWith('+') ?? false;
    } else if (key === 'phoneCountryCode') {
      stuckPicker = field;
    } else if (!(await trySavedAnswer(field))) {
      flagUnmatched(field, key);
    }
  }

  if (replaced()) return { ...result, replaced: true };

  // With "+49 …" in the phone box the picker has nothing left to say; many then follow the number by themselves.
  if (stuckPicker && fullNumber && (!stuckPicker.required || hasValue(stuckPicker)))
    note(stuckPicker, 'phoneCountryCode', 'unmatched');
  else if (stuckPicker) flagUnmatched(stuckPicker, 'phoneCountryCode');

  rememberFill(changes, Boolean(options.only));
  kept?.watch();
  result.blocks = countBlocks(seen, root);
  return result;
}

export type { FillResult } from './types';
export { undoLastFill, type UndoResult } from './undo';
