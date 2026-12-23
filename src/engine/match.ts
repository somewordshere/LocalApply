import type { CustomAnswer, Profile } from '../profile/schema';
import { closestAcross } from './scan';
import { asksAboutElsewhere, namesACountry } from './countries';
import type { Job } from './job';
import { asksOtherPeriod, isPeriodList, isSalary } from './period';
import { isStatusList } from './permit';
import { WITHOUT_SPONSORSHIP } from './resolve';
import { NOT_THE_APPLICANT, RULES, YES_NO_KEYS } from './rules';
import { escapeRegex, norm, phrases } from './text';
import type { Field, FieldKey } from './types';

export interface Hint {
  selector: string;
  /** Null for a control to leave alone. */
  key: FieldKey | null;
  /** For a text box with its own list of suggestions that must be picked from: the suggestions' selector. */
  suggestions?: string;
}

const MAX_SHORT_LABEL = 60;

const CHOICE_KINDS = new Set(['select', 'radio', 'combobox']);

/** Details nobody picks from a list of options: a choice that names one asks something else. */
const TYPED_KEYS = new Set<FieldKey>(
  'firstName lastName fullName email phone street houseNumber postcode linkedin xing github website'.split(
    ' ',
  ) as FieldKey[],
);

/** Short facts, which a question about doing, explaining or having done something does not ask for. */
const FACT_KEYS = new Set<FieldKey>(
  'firstName lastName fullName street houseNumber postcode city state country school degree fieldOfStudy currentTitle currentEmployer'.split(
    ' ',
  ) as FieldKey[],
);
const ASKS_MORE =
  /^(?:how (?:would|do|did|have|can|will)|why|describe|explain|tell us (?:about|more|why|how)|please (?:describe|explain|tell us (?:about|more|why|how))|have you|did you|do you|are you|can you|could you|would you|will you|warum|wieso|weshalb|wie wurden|beschreib|erklar|erlauter|haben sie|sind sie|konnen sie|pourquoi|comment|decrivez|expliquez|avez vous|etes vous|por que|describ|explique|ha trabajado|perche|descriv|spieg|waarom|beschrijf|heb je|heeft u|descrev|dlaczego|opisz|czy)(?!\p{L})/u;

/** What the profile says about these holds where the applicant lives. */
export const PERMIT_KEYS = new Set<FieldKey>(['workAuthorized', 'needsSponsorship', 'permitType']);

/**
 * A question the profile has a word for but no answer to, which is left to the applicant or a saved answer.
 * Being allowed to work in Germany says nothing about the United States; a yearly salary is no monthly one,
 * and can't be turned into one either: a year has 12, 13 or 14 payments.
 */
export function asksSomethingElse(field: Field, key: FieldKey, profile: Profile, job?: Job): boolean {
  if (PERMIT_KEYS.has(key)) return asksAboutElsewhere(field.label, profile.country, job?.countries);
  return isSalary(key) && asksOtherPeriod(field, profile.salaryPeriod);
}

/** Whether the answer to such a question is worth saving: "the country of this job" is another one next time. */
export const worthSaving = (field: Field, key: FieldKey, profile: Profile): boolean =>
  asksSomethingElse(field, key, profile) && (!PERMIT_KEYS.has(key) || namesACountry(field.label));

/** The site-specific hint that names this field, if any. */
export const hintFor = (field: Field, hints: Hint[] = []): Hint | undefined =>
  hints.find((hint) => closestAcross(field.el, hint.selector));

/** Maps a field to a profile key, or null when no rule is confident enough. */
export function matchField(field: Field, hints: Hint[] = []): FieldKey | null {
  // A lone checkbox is a consent or opt-in; ticking it is the applicant's decision.
  if (field.kind === 'checkbox') return null;

  const hint = hintFor(field, hints);
  if (hint) return hint.key;
  if (CHOICE_KINDS.has(field.kind) && isPeriodList(field.options)) return 'salaryPeriod';

  const label = norm(field.label);
  const attrs = field.attrs.map(norm).filter(Boolean);
  const all = [label, ...attrs].join(' | ');
  if (NOT_THE_APPLICANT.test(all)) return null;
  if (CHOICE_KINDS.has(field.kind) && isStatusList(field.options.map((o) => o.text))) return 'permitType';
  if (CHOICE_KINDS.has(field.kind) && WITHOUT_SPONSORSHIP.test(label)) return 'workAuthorized';
  const asksMore = ASKS_MORE.test(label);
  const picked = field.kind === 'select' || field.kind === 'radio' || field.kind === 'checkgroup';

  let best: FieldKey | null = null;
  let bestScore = 0;
  for (const rule of RULES) {
    if (Boolean(rule.file) !== (field.kind === 'file')) continue;
    if (rule.kinds && !rule.kinds.includes(field.kind)) continue;
    // "Yes" typed into a free-text box answers nothing; only pick it from offered choices.
    if (YES_NO_KEYS.has(rule.key) && !CHOICE_KINDS.has(field.kind)) {
      // Nor does another detail the question happens to name: "Do you have the right to work in this country?"
      if (rule.key !== 'drivingLicence' && label && rule.re.test(label) && !rule.not?.test(all)) return null;
      continue;
    }
    if (picked && TYPED_KEYS.has(rule.key)) continue;

    const hit = (text: string) => rule.re.test(text) || Boolean(rule.exact?.includes(text));
    let score = 0;
    if (rule.auto && field.autocomplete.some((token) => rule.auto!.includes(token))) score = 100;
    else if (label && (label.length <= MAX_SHORT_LABEL || rule.long) && hit(label)) score = 70;
    else if (attrs.some(hit)) score = 50;
    else if (rule.types?.includes(field.type)) score = 40;

    if (score === 70 && asksMore && FACT_KEYS.has(rule.key)) score = 0;
    if (score && rule.not?.test(all)) score = 0;
    if (score > bestScore) {
      best = rule.key;
      bestScore = score;
    }
  }
  return best;
}

/** The saved answer whose keywords the field's label contains; one saved for exactly this label comes first. */
export function findCustom(field: Field, answers: CustomAnswer[]): CustomAnswer | null {
  const label = norm(field.label);
  if (!label) return null;
  const own = findOwn(field, answers);
  if (own) return own;
  for (const entry of answers) {
    const keys = entry.keywords.split(',').map(norm).filter(Boolean);
    if (entry.answer && keys.some((k) => phrases([escapeRegex(k)]).test(label))) return entry;
  }
  return null;
}

/** The answer saved for exactly this question, which beats anything the rules would guess from its words. */
export function findOwn(field: Field, answers: CustomAnswer[]): CustomAnswer | null {
  const label = norm(field.label);
  if (!label.includes(' ')) return null;
  return answers.find((entry) => entry.answer && norm(entry.keywords) === label) ?? null;
}

export function matchCustom(field: Field, answers: CustomAnswer[]): string | null {
  return findCustom(field, answers)?.answer ?? null;
}
