import type { Profile, YesNo } from '../profile/schema';
import { languageFor, languageList, levelNames } from './languages';
import { countryNames, dialCountryNames } from './countries';
import { ownStatus } from './permit';
import { NO, norm, YES } from './text';
import type { FieldKey } from './types';

const GENDERS: string[][] = [
  [
    'Male',
    'Man',
    'Männlich',
    'Mann',
    'Homme',
    'Masculin',
    'Hombre',
    'Masculino',
    'Uomo',
    'Maschio',
    'Mężczyzna',
    'M',
    'Herr',
    'Mr',
    'Monsieur',
    'Señor',
    'Signor',
    'De heer',
    'Pan',
  ],
  [
    'Female',
    'Woman',
    'Weiblich',
    'Frau',
    'Femme',
    'Féminin',
    'Mujer',
    'Femenino',
    'Donna',
    'Femmina',
    'Vrouw',
    'Feminino',
    'Kobieta',
    'F',
    'W',
    'Ms',
    'Mrs',
    'Madame',
    'Señora',
    'Signora',
    'Mevrouw',
    'Pani',
  ],
  [
    'Non-binary',
    'Nonbinary',
    'Diverse',
    'Divers',
    'Other',
    'Andere',
    'Autre',
    'Otro',
    'Altro',
    'Anders',
    'Outro',
    'X',
    'D',
  ],
  [
    'Prefer not to say',
    'Decline to self-identify',
    "I don't wish to answer",
    'Keine Angabe',
    'Ne souhaite pas répondre',
    'Prefiero no decirlo',
  ],
];

const SALUTATIONS: string[][] = [
  ['Mr', 'Mr.', 'Herr', 'Monsieur', 'M.', 'Señor', 'Sr.', 'Sr', 'Signor', 'Sig.', 'De heer', 'Dhr.', 'Pan'],
  [
    'Ms',
    'Ms.',
    'Mrs',
    'Mrs.',
    'Frau',
    'Madame',
    'Mme',
    'Señora',
    'Sra.',
    'Sra',
    'Signora',
    'Sig.ra',
    'Mevrouw',
    'Mevr.',
    'Pani',
  ],
  ['Mx', 'Mx.', 'Divers', 'Diverse', 'Other', 'Keine Angabe'],
];

/** Names under which each education level appears in dropdowns and radio groups. Profile values come first. */
const EDUCATION_LEVELS: string[][] = [
  [
    'High school',
    'High school diploma',
    'Secondary school',
    'Secondary education',
    'GED',
    'Abitur',
    'Allgemeine Hochschulreife',
    'Fachhochschulreife',
    'Fachabitur',
    'Baccalauréat',
    'Bac',
    'Bachillerato',
    'Diploma di scuola superiore',
    'Maturità',
    'Middelbare school',
    'VWO',
    'HAVO',
    'Ensino secundário',
    'Ensino médio',
    'Średnie',
    'Matura',
  ],
  [
    'Vocational training',
    'Vocational qualification',
    'Vocational',
    'Apprenticeship',
    'Trade school',
    'Technical certification',
    'Certification',
    'Berufsausbildung',
    'Abgeschlossene Berufsausbildung',
    'Ausbildung',
    'Formation professionnelle',
    'CAP',
    'Formación profesional',
    'Formazione professionale',
    'MBO',
    'Ensino profissional',
    'Zawodowe',
  ],
  [
    'Associate degree',
    "Associate's degree",
    'Associate',
    'Bac +2',
    'BTS',
    'DUT',
    'Técnico superior',
    'Diploma ITS',
    'CTeSP',
    'Policealne',
  ],
  [
    "Bachelor's degree",
    'Bachelor degree',
    'Bachelors degree',
    'Bachelor',
    'Bachelors',
    'Undergraduate degree',
    'BSc',
    'BA',
    'Bachelorabschluss',
    'Licence',
    'Bac +3',
    'Grado',
    'Laurea triennale',
    'Licenciatura',
    'Licencjat',
    'Inżynier',
  ],
  [
    "Master's degree",
    'Master degree',
    'Masters degree',
    'Master',
    'Masters',
    'Graduate degree',
    'Postgraduate degree',
    'MSc',
    'MA',
    'Masterabschluss',
    'Diplom',
    'Magister',
    'Staatsexamen',
    'Bac +5',
    'Máster',
    'Laurea magistrale',
    'Mestrado',
  ],
  ['MBA', 'Master of Business Administration'],
  [
    'PhD',
    'Doctorate',
    'Doctoral degree',
    'Doctor',
    'Promotion',
    'Doktor',
    'Doktorat',
    'Doctorat',
    'Doctorado',
    'Dottorato',
    'Doctoraat',
    'Promotie',
    'Doutoramento',
    'Doutorado',
  ],
  ['Other', 'Sonstiges', 'Sonstige', 'Andere', 'Autre', 'Otro', 'Altro', 'Anders', 'Outro', 'Inne'],
];

/** Names under which each sexual orientation appears in dropdowns and radio groups. */
const ORIENTATIONS: string[][] = [
  [
    'Heterosexual',
    'Straight',
    'Heterosexual / straight',
    'Heterosexual or straight',
    'Hetero',
    'Heterosexuell',
    'Hétérosexuel',
    'Hétérosexuelle',
    'Eterosessuale',
    'Heteroseksueel',
    'Heteroseksualna',
    'Heteroseksualny',
    'Heterossexual',
  ],
  [
    'Gay',
    'Gay man',
    'Schwul',
    'Homo',
    'Gej',
    'Homosexual',
    'Homosexuell',
    'Homosexuel',
    'Omosessuale',
    'Homoseksueel',
    'Homossexual',
  ],
  [
    'Lesbian',
    'Lesbisch',
    'Lesbienne',
    'Lesbiana',
    'Lesbica',
    'Lesbijka',
    'Lésbica',
    'Homosexual',
    'Homosexuell',
    'Homosexuelle',
    'Omosessuale',
    'Homoseksueel',
    'Homossexual',
  ],
  [
    'Bisexual',
    'Bisexuell',
    'Bisexuel',
    'Bisexuelle',
    'Bisessuale',
    'Biseksueel',
    'Biseksualna',
    'Biseksualny',
    'Bissexual',
  ],
  [
    'Pansexual',
    'Pansexuell',
    'Pansexuel',
    'Pansexuelle',
    'Pansessuale',
    'Panseksueel',
    'Panseksualna',
    'Panseksualny',
    'Panssexual',
  ],
  ['Asexual', 'Asexuell', 'Asexuel', 'Asexuelle', 'Asessuale', 'Aseksueel', 'Aseksualna', 'Aseksualny', 'Assexual'],
  ['Queer'],
  [
    'Prefer not to say',
    "I don't wish to answer",
    'Decline to self-identify',
    'Decline to answer',
    'Prefer not to answer',
    'Keine Angabe',
    'Ne souhaite pas répondre',
    'Je préfère ne pas répondre',
    'Prefiero no decirlo',
    'Prefiero no responder',
    'Preferisco non dirlo',
    'Preferisco non rispondere',
    'Zeg ik liever niet',
    'Wolę nie podawać',
    'Prefiro não dizer',
  ],
];

/** Veteran questions (US forms) offer statements rather than Yes and No. */
const VETERAN: Record<'yes' | 'no', string[]> = {
  yes: [
    'I identify as one or more of the classifications of a protected veteran',
    'I identify as one or more of the classifications of protected veteran',
    'I am a protected veteran',
    'I am a veteran',
    'Protected veteran',
  ],
  no: ['I am not a protected veteran', 'I am not a veteran', 'Not a protected veteran', 'Not a veteran'],
};

/** "Authorized to work without sponsorship?": asks about both at once, so both answers decide. */
export const WITHOUT_SPONSORSHIP =
  /\b(?:without|ohne|sans|sin|senza|zonder|sem|bez) [^.?]{0,60}(?:sponsor|visa\b|visum)/i;

/** Countries whose numbers keep their leading 0 behind the country code. */
const KEEPS_ZERO = new Set(['39', '378', '379', '225', '229', '241', '242']);

/** The number as dialled from abroad: "0151 234" behind +49 is "151 234". */
function withoutTrunkZero(code: string, number: string): string {
  if (!code || KEEPS_ZERO.has(code.replace(/\D/g, '').replace(/^00/, ''))) return number;
  return number.replace(/^\(?0\)?[\s\-/.]*(?=[1-9(])/, '');
}

/**
 * The whole number in an amount as people write it: "65.000,00 €", "65,000.50" and "65k" are all 65000.
 * A separator before one or two last digits starts the decimals; any other groups thousands.
 */
export function wholeAmount(text: string): string {
  const match = /(\d(?:[\d.,'’\s]*\d)?)\s*(k\b|tsd\b|tys\b|mil\b)?/i.exec(text);
  if (!match) return '';
  const digits = match[1].replace(/['’\s]/g, '');
  const decimals = /[.,](\d{1,2})$/.exec(digits);
  const whole = (decimals ? digits.slice(0, decimals.index) : digits).replace(/\D/g, '');
  if (!match[2]) return whole;
  return String(Math.round(Number(`${whole}.${decimals?.[1] ?? 0}`) * 1000));
}

function withSynonyms(value: string, table: string[][]): string[] {
  const v = norm(value);
  if (!v) return [];
  const group = table.find((g) => g.some((name) => norm(name) === v));
  return group ? [value, ...group] : [value];
}

function yesNo(value: YesNo): string[] {
  return value === 'yes' ? YES : value === 'no' ? NO : [];
}

export interface ResolveContext {
  /** Whether another field on the page maps to the given key. */
  has: (key: FieldKey) => boolean;
  /** The field only accepts digits. */
  numeric: boolean;
  /** The field offers a list to choose from instead of a box to type in. */
  choice?: boolean;
  /** The field's label, for questions that name what they ask about ("German proficiency"). */
  label?: string;
  /** How many fields with the same key came before this one on the page. */
  index?: number;
}

/**
 * Values to try for a key, best first. The first entry is what gets typed into text fields;
 * the rest are alternatives for matching dropdown and radio options. Empty when the profile has no value.
 */
export function resolve(key: FieldKey, p: Profile, ctx: ResolveContext): string[] {
  const job = p.experience[ctx.index ?? 0];
  const study = p.education[ctx.index ?? 0];
  const year = (ym: string | undefined) => one((ym ?? '').slice(0, 4));
  const one = (s: string) => (s.trim() ? [s.trim()] : []);
  const join = (...parts: string[]) =>
    parts
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');

  const salary = (amount: string): string[] => {
    const digits = wholeAmount(amount);
    if (ctx.numeric) return one(digits);
    // "65.000 €" already says its currency.
    const named = /[€$£]|[a-z]{3}\s*$/i.test(amount);
    if (named || ctx.has('salaryCurrency')) return [amount, digits];
    return [join(amount, p.salaryCurrency), amount, digits];
  };

  switch (key) {
    case 'fullName':
      return one(join(p.firstName, p.lastName));
    case 'phone': {
      if (!p.phoneNumber.trim()) return [];
      if (ctx.has('phoneCountryCode')) return one(p.phoneNumber);
      const full = join(p.phoneCountryCode, withoutTrunkZero(p.phoneCountryCode.trim(), p.phoneNumber.trim()));
      if (ctx.numeric) return one(full.replace(/^\+/, '00').replace(/\D/g, ''));
      // Without the spaces for boxes too short for them.
      return [full, full.replace(/[^\d+]/g, '')];
    }
    case 'phoneCountryCode': {
      const code = p.phoneCountryCode.trim();
      if (!code) return [];
      const codes = [code, code.replace(/^\+/, '00'), code.replace(/^\+/, '')];
      // Several places share some codes ("Guernsey +44", "Canada +1"), so in a list the country's name decides.
      return ctx.choice ? [...dialCountryNames(code, p.country), ...codes] : codes;
    }
    case 'street':
      return one(ctx.has('houseNumber') ? p.street : join(p.street, p.houseNumber));
    case 'website':
      return one(p.website || p.github);
    case 'country':
      return countryNames(p.country);
    case 'nationality':
      return one(p.nationality);
    case 'location': {
      const city = p.city.trim();
      const countries = countryNames(p.country);
      // Place pickers name the country in their own language or by its code ("Berlin, DEU").
      // Two letters are as likely a US state: "Ontario, CA" is not in Canada.
      const clear = countries.filter((c, i) => i === 0 || c.length > 2 || /^(?:UK|US|GB)$/.test(c));
      return city && clear.length ? clear.map((c) => `${city}, ${c}`) : one(city || p.country);
    }
    case 'salaryMin':
    case 'salaryMax': {
      const amount = (key === 'salaryMin' ? p.salaryMin : p.salaryMax).trim() || p.salaryAmount.trim();
      if (!amount) return [];
      return salary(amount);
    }
    case 'salary': {
      const amount = p.salaryAmount.trim();
      if (!amount) return [];
      return salary(amount);
    }
    case 'salaryCurrency':
      return one(p.salaryCurrency);
    // The list's own wording is picked where its options are known (src/engine/period.ts).
    case 'salaryPeriod':
      return [p.salaryPeriod];
    case 'yearsOfExperience': {
      const years = p.yearsOfExperience.trim();
      return years ? [years, `${years} years`, `${years}+`] : [];
    }
    case 'workAuthorized':
      if (WITHOUT_SPONSORSHIP.test(ctx.label ?? '')) {
        if (p.needsSponsorship === 'yes' || p.workAuthorized === 'no') return NO;
        return p.needsSponsorship === 'no' ? yesNo(p.workAuthorized) : [];
      }
      return yesNo(p.workAuthorized);
    // Which option says so depends on the list (statusChoice in src/engine/permit.ts).
    case 'permitType':
      return one(ownStatus(p) ?? '');
    case 'veteran':
      return p.veteran ? [...VETERAN[p.veteran], ...yesNo(p.veteran)] : [];
    case 'needsSponsorship':
    case 'willingToRelocate':
    case 'willingToTravel':
    case 'drivingLicence':
    case 'disability':
      return yesNo(p[key]);
    // Forms mix the two up ("Geschlecht: Herr / Frau"), so each also offers the other's wording to dropdowns.
    case 'gender':
      return p.gender ? [...withSynonyms(p.gender, GENDERS), ...withSynonyms(p.salutation, SALUTATIONS)] : [];
    case 'salutation':
      return p.salutation ? [...withSynonyms(p.salutation, SALUTATIONS), ...withSynonyms(p.gender, GENDERS)] : [];
    case 'educationLevel': {
      const level = withSynonyms(p.educationLevel, EDUCATION_LEVELS);
      // An MBA is a master's to forms that don't list it on its own.
      if (norm(p.educationLevel) === 'mba') level.push(...withSynonyms("Master's degree", EDUCATION_LEVELS));
      return level.length ? level : one(p.education[0]?.degree ?? '');
    }
    // A "Degree" dropdown usually lists levels (Bachelor, Master), which the free-text degree rarely matches.
    // The highest level only stands in for the first (most recent) degree.
    case 'degree':
      return [
        ...one(study?.degree ?? ''),
        ...((ctx.index ?? 0) === 0 ? withSynonyms(p.educationLevel, EDUCATION_LEVELS) : []),
      ];
    case 'currentTitle':
      return one(job?.title ?? '');
    case 'currentEmployer':
      return one(job?.employer ?? '');
    case 'workLocation':
      return one(job?.location ?? '');
    case 'workDescription':
      return one(job?.description ?? '');
    case 'workStart':
      return one(job?.start ?? '');
    case 'workStartYear':
      return year(job?.start);
    // A current job has no end; the form's "I currently work here" box is the person's to tick.
    case 'workEnd':
      return job?.current ? [] : one(job?.end ?? '');
    case 'workEndYear':
      return job?.current ? [] : year(job?.end);
    case 'school':
      return one(study?.school ?? '');
    case 'fieldOfStudy':
      return one(study?.fieldOfStudy ?? '');
    case 'educationStart':
      return one(study?.start ?? '');
    case 'educationStartYear':
      return year(study?.start);
    case 'educationEnd':
      return one(study?.end ?? '');
    case 'educationEndYear':
      return year(study?.end);
    case 'drivingLicenceClass': {
      const classes = p.drivingLicenceClass.trim();
      // "B, BE" goes into a text box as written; a list of classes is tried one by one.
      return classes ? [classes, ...classes.split(/[\s,;/]+/).filter(Boolean)] : [];
    }
    case 'languages':
      return one(languageList(p.languages));
    case 'languageLevel':
      return levelNames(languageFor(p.languages, ctx.label ?? '', ctx.index ?? 0)?.level ?? '');
    case 'sexualOrientation':
      return withSynonyms(p.sexualOrientation, ORIENTATIONS);
    case 'cv':
    case 'coverLetterFile':
      return p[key] ? [p[key]!.name] : [];
    default:
      return one(p[key]);
  }
}
