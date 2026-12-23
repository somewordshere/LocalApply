import { norm, phrases } from './text';

/** The languages LocalApply knows labels in; a country is recognised and offered under its name in each. */
const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'pl'];

/** Region codes the browser has names for that aren't countries, or no longer are. */
const NOT_COUNTRIES = new Set('AC AN BU CP CS DD DG EA EU EZ FX IC NT QO SU TA TP UK UN XA XB YD YU ZR ZZ'.split(' '));

/** Other names forms use, beyond the browser's own, and three-letter codes where job sites show those. */
const ALSO: Record<string, string[]> = {
  AT: ['AUT'],
  AU: ['AUS'],
  BE: ['BEL'],
  BG: ['BGR'],
  BR: ['BRA'],
  CA: ['CAN'],
  CH: ['CHE'],
  CN: ['CHN'],
  CZ: ['CZE', 'Czech Republic', 'Tschechische Republik'],
  DE: ['DEU'],
  DK: ['DNK'],
  EE: ['EST'],
  ES: ['ESP'],
  FI: ['FIN'],
  FR: ['FRA'],
  GB: ['GBR', 'UK', 'Great Britain', 'Großbritannien'],
  GR: ['GRC'],
  HR: ['HRV'],
  HU: ['HUN'],
  IE: ['IRL', 'Republic of Ireland'],
  IN: ['IND'],
  IT: ['ITA'],
  LT: ['LTU'],
  LU: ['LUX'],
  LV: ['LVA'],
  MX: ['MEX'],
  NL: ['NLD', 'The Netherlands', 'Holland'],
  NO: ['NOR'],
  PL: ['POL'],
  PT: ['PRT'],
  RO: ['ROU'],
  RU: ['RUS', 'Russian Federation'],
  SE: ['SWE'],
  SI: ['SVN'],
  SK: ['SVK', 'Slovak Republic'],
  TR: ['TUR', 'Turkey'],
  UA: ['UKR'],
  US: ['USA', 'United States of America'],
};

/** The country (or countries) behind a calling code, most likely first. */
const DIAL_CODES: Record<string, string[]> = Object.fromEntries(
  (
    '1 US CA|7 RU KZ|20 EG|27 ZA|30 GR|31 NL|32 BE|33 FR|34 ES|36 HU|39 IT|40 RO|41 CH|43 AT|44 GB|45 DK|46 SE|47 NO|' +
    '48 PL|49 DE|51 PE|52 MX|54 AR|55 BR|56 CL|57 CO|58 VE|60 MY|61 AU|62 ID|63 PH|64 NZ|65 SG|66 TH|81 JP|82 KR|84 VN|' +
    '86 CN|90 TR|91 IN|92 PK|93 AF|94 LK|98 IR|212 MA|213 DZ|216 TN|218 LY|220 GM|221 SN|225 CI|233 GH|234 NG|237 CM|' +
    '249 SD|250 RW|251 ET|254 KE|255 TZ|256 UG|260 ZM|263 ZW|351 PT|352 LU|353 IE|354 IS|355 AL|356 MT|357 CY|358 FI|' +
    '359 BG|370 LT|371 LV|372 EE|373 MD|374 AM|375 BY|376 AD|377 MC|380 UA|381 RS|382 ME|383 XK|385 HR|386 SI|387 BA|' +
    '389 MK|420 CZ|421 SK|423 LI|852 HK|880 BD|886 TW|961 LB|962 JO|963 SY|964 IQ|965 KW|966 SA|968 OM|971 AE|972 IL|' +
    '973 BH|974 QA|977 NP|992 TJ|993 TM|994 AZ|995 GE|996 KG|998 UZ'
  )
    .split('|')
    .map((entry) => entry.split(' '))
    .map(([dial, ...codes]) => [dial, codes]),
);

let names: Intl.DisplayNames[] | undefined;
const displayNames = () =>
  (names ??= LANGUAGES.map((l) => new Intl.DisplayNames([l], { type: 'region', fallback: 'none' })));

/** Every name of the country with this two-letter code, English first, then its codes. */
function namesOf(code: string): string[] {
  const own = displayNames().map((n) => n.of(code));
  return [...new Set([...own, code, ...(ALSO[code] ?? [])].filter((n): n is string => Boolean(n)))];
}

/** Two-letter code by every normalised name; built once, on first use. */
let byName: Map<string, string> | undefined;
function index(): Map<string, string> {
  if (byName) return byName;
  byName = new Map();
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of letters)
    for (const b of letters) {
      const code = a + b;
      if (NOT_COUNTRIES.has(code) || !displayNames()[0].of(code)) continue;
      for (const name of namesOf(code)) if (!byName.has(norm(name))) byName.set(norm(name), code);
    }
  return byName;
}

export const countryCode = (name: string): string | undefined => index().get(norm(name));

/** The country as written, then every other name and code it appears under in dropdowns. */
export function countryNames(name: string): string[] {
  const written = name.trim();
  if (!written) return [];
  const code = countryCode(written);
  return code ? [...new Set([written, ...namesOf(code)])] : [written];
}

/**
 * Names of the country a calling code belongs to. Where several share one (+1), the applicant's own country
 * decides if it is among them. A code that isn't listed falls back to the applicant's country.
 */
export function dialCountryNames(dial: string, home: string): string[] {
  const codes = DIAL_CODES[dial.replace(/\D/g, '').replace(/^00/, '')];
  if (!codes) return countryNames(home);
  const own = countryCode(home);
  return namesOf(own && codes.includes(own) ? own : codes[0]);
}

const EU = new Set('AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '));
const EU_NAMES =
  /\b(?:european union|europaischen? union|union europeenne|union europea|unione europea|europese unie|uniao europeia|uni[ai] europejsk(?:a|iej))\b/;

/** How questions write a country after "in", where that differs from its name. */
const INFLECTED: Record<string, string> = {
  'vereinigten staaten': 'US',
  'vereinigten konigreich': 'GB',
  austrii: 'AT',
  czechach: 'CZ',
  francji: 'FR',
  hiszpanii: 'ES',
  holandii: 'NL',
  irlandii: 'IE',
  niemczech: 'DE',
  polsce: 'PL',
  'stanach zjednoczonych': 'US',
  szwajcarii: 'CH',
  'wielkiej brytanii': 'GB',
  wloszech: 'IT',
};
const LONGEST_NAME_WORDS = 5;

/** Codes of the countries a sentence names. Short forms count only in capitals: "US", never "us". */
export function namedCountries(text: string): Set<string> {
  const found = new Set<string>();
  if (/(?<![\p{L}.])U\.?S\.?(?:A\.?)?(?!\p{L})/u.test(text)) found.add('US');
  if (/(?<![\p{L}.])U\.?K\.?(?!\p{L})/u.test(text)) found.add('GB');
  const words = norm(text).split(' ');
  for (let i = 0; i < words.length; i++)
    // The longest name first, so that "Papua New Guinea" isn't Guinea as well.
    for (let n = Math.min(LONGEST_NAME_WORDS, words.length - i); n > 0; n--) {
      const name = words.slice(i, i + n).join(' ');
      const code = name.length > 3 ? (INFLECTED[name] ?? index().get(name)) : undefined;
      if (!code) continue;
      found.add(code);
      i += n - 1;
      break;
    }
  return found;
}

export const inEu = (code: string): boolean => EU.has(code);
export const namesEu = (text: string): boolean => /\b(?:EU|UE)\b/.test(text) || EU_NAMES.test(norm(text));

/** "The country where this job is located", "in dem Land, in dem …": a country, but not which. */
const COUNTRY_OF_THE_JOB = phrases([
  '(?:country|countries|location|jurisdiction) (?:where|in which|to which|for which|(?:that )?you|this|the|of (?:the |this )?(?:job|role|position|employment|work))',
  '(?:job|work) location',
  '(?:this|that|job s|hiring) (?:country|location)',
  'land (?:in dem|fur das|der (?:stelle|position|beschaftigung))|(?:diesem|jeweiligen) land|einsatzland|beschaftigungsland',
  'pays (?:ou|dans lequel|du poste|de l emploi|concerne)|ce pays',
  'pais (?:donde|en el que|onde|em que|del puesto|da vaga)|(?:este|neste) pais',
  'paese (?:in cui|dove|della posizione)|questo paese',
  'land waar(?:in|voor)?|dit land',
  'kraju? (?:w ktorym|gdzie|zatrudnienia)|tym kraju',
]);

/** "Your country of residence": the applicant's own, wherever the job is. */
const HOME_COUNTRY = phrases([
  'country of residence|(?:country|where) you (?:currently )?(?:live|reside)|your (?:current|home) (?:country|location)',
  'wohnsitzland|land in dem (?:du|sie) (?:derzeit |aktuell )?(?:lebst|leben|wohnst|wohnen)|pays de residence',
]);

/** Whether a question names a country, so that its answer holds for the next application too. */
export const namesACountry = (question: string): boolean => namedCountries(question).size > 0 || namesEu(question);

/**
 * Whether a permit question is about another country than the applicant's own, as far as can be told: the
 * country it names, else the countries of the job. One that points at the job's country without a posting
 * that says which counts as elsewhere, too. Never when the applicant's own country isn't known.
 */
export function asksAboutElsewhere(question: string, home: string, ofTheJob: string[] = []): boolean {
  const own = countryCode(home);
  if (!own) return false;
  const named = namedCountries(question);
  if (named.has(own) || (namesEu(question) && EU.has(own))) return false;
  if (named.size || namesEu(question)) return true;
  if (HOME_COUNTRY.test(norm(question))) return false;
  if (ofTheJob.length) return !ofTheJob.includes(own);
  return COUNTRY_OF_THE_JOB.test(norm(question));
}
