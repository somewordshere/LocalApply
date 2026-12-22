import type { Profile } from '../profile/schema';
import { isChosen } from './choice';
import { norm, phrases } from './text';
import type { Field, FieldKey, FieldOption } from './types';

/** What a salary is counted by. `other` is an hour or a day, which the profile has no amount for. */
type Period = Profile['salaryPeriod'] | 'other';

/** Phrases as norm() leaves them: lowercase, no accents, "€/Jahr" as "€ jahr". */
const PHRASES: Record<Period, RegExp> = {
  year: phrases([
    'year(?:ly)?|annual(?:ly|i[sz]ed)?|annum|p a|pa|yr',
    '\\p{L}*jahr|jahrlich\\p{L}*|\\p{L}*jahres\\p{L}*',
    'par an(?:nee)?|annuel(?:le)?s?|annuellement|(?:brut|net|eur|euros?|k?€) an',
    'ano|anual(?:es|mente)?|anuais',
    'anno|annu[aeio]|annual[ei]|annualmente|ral',
    'jaar|jaarlijks\\p{L}*|\\p{L}*jaarsalaris',
    'rok|rocznie|roczn\\p{L}*',
  ]),
  month: phrases([
    'month(?:ly)?|p m|pcm|mo|mth',
    '\\p{L}*monat|monatlich\\p{L}*|\\p{L}*monats(?!gehalter)\\p{L}*',
    'mois|mensuel(?:le)?s?|mensuellement',
    // Not "mes" alone, which is French for "my": "Mes prétentions salariales".
    '(?:al|por|cada|ao|bruto|neto|eur|euros?|€) mes|mensual(?:es|mente)?|mensa(?:l|is)|mensalmente',
    'mese|mensil[ei]|mensilmente',
    'maand|maandelijks\\p{L}*|\\p{L}*maand(?:salaris|loon)',
    'miesiac\\p{L}*|miesieczn\\p{L}*|mies',
  ]),
  // Never a bare "hour", "Stunden" or "week": those say how much someone works ("40 Stunden pro Woche").
  other: phrases([
    'hourly|(?:per|an) hour|daily|day rate|(?<!hours )per day|weekly (?:pay|salary|wage|rate)',
    'stundenlohn|stundensatz|(?:pro|je) stunde|tagessatz|(?<!stunden )pro tag',
    'par heure|taux horaire|par jour|taux journalier|tjm',
    '(?:por|la) hora|(?:por|al) dia|all ora|paga oraria|al giorno',
    'per uur|uurloon|uurtarief|per dag|dagtarief|za godzine|godzinow\\p{L}*|dzienn\\p{L}*',
  ]),
};
/** "13 Monatsgehälter", "sur 12 mois": how a year is paid out, or a length of time. */
const COUNTED = /\d+(?:th|st|nd|rd|e|eme|o|a)? (?:month|monat|mois|mes|mese|maand)\b/g;

/** For lists that show their options only once opened. */
const NAMES: Record<Profile['salaryPeriod'], string[]> = {
  year: 'Per year|Yearly|Annually|Annual|Year|Pro Jahr|Jährlich|Par an|Annuel|Al año|Anual|Por ano|All’anno|Annuale|Per jaar|Jaarlijks|Rocznie'.split(
    '|',
  ),
  month:
    'Per month|Monthly|Month|Pro Monat|Monatlich|Par mois|Mensuel|Al mes|Mensual|Por mês|Mensal|Al mese|Mensile|Per maand|Maandelijks|Miesięcznie'.split(
      '|',
    ),
};

const SALARY_KEYS = new Set<FieldKey | null>(['salary', 'salaryMin', 'salaryMax']);
export const isSalary = (key: FieldKey | null | undefined): boolean => SALARY_KEYS.has(key ?? null);

function periodsIn(text: string): Set<Period> {
  const words = norm(text).replace(COUNTED, ' ');
  return new Set((Object.keys(PHRASES) as Period[]).filter((period) => PHRASES[period].test(words)));
}

/** A salary question that asks for another period than the profile's amount is for: "Monthly salary" and a yearly 65000. */
export function asksOtherPeriod(field: Field, own: Profile['salaryPeriod']): boolean {
  let named = periodsIn(`${field.label} ${field.placeholder}`);
  if (!named.size) named = periodsIn(field.options.map((o) => o.text).join(' | '));
  return named.size > 0 && !named.has(own);
}

/** "pro Jahr / pro Monat": told by its options, since such a list often has no label. Lengths of time have numbers. */
export function isPeriodList(options: FieldOption[]): boolean {
  if (options.some((o) => /\d/.test(o.text))) return false;
  const offered = options.map((o) => periodsIn(o.text)).filter((periods) => periods.size === 1);
  return new Set(offered.flatMap((periods) => [...periods])).size > 1;
}

/** What to choose in a list of periods, best first; empty when the list doesn't offer it. */
export function periodChoices(options: FieldOption[], own: Profile['salaryPeriod']): string[] {
  return options.length ? options.filter((o) => periodsIn(o.text).has(own)).map((o) => o.text) : NAMES[own];
}

/** Whether the list beside the amount shows this period now. */
export function showsPeriod(list: Field, own: Profile['salaryPeriod']): boolean {
  const el = list.el;
  const shown =
    el instanceof HTMLSelectElement
      ? el.selectedOptions[0]?.text
      : list.options.length
        ? list.options.find((o) => isChosen(o.el))?.text
        : `${el instanceof HTMLInputElement ? el.value : ''} ${(el.closest('[class*="control"]') ?? el).textContent}`;
  return periodsIn(shown ?? '').has(own);
}
