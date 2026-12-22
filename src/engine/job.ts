import { countryCode, namedCountries } from './countries';
import { norm } from './text';

/** The posting an application belongs to, as far as the page tells. */
export interface Job {
  company?: string;
  position?: string;
  /** The posting page, as kept in the application log (see logUrl). Set by the top frame. */
  url?: string;
  /** The job description as plain text, from the posting's schema.org data; kept with the application. */
  description?: string;
  /** Two-letter codes of the countries it can be done in, when the posting's schema.org data says so. */
  countries?: string[];
  /** Whether the posting's own page holds the application form, and not a frame inside it. Set by the top frame. */
  hasForm?: boolean;
}

/** Longest job description kept with an application. */
const MAX_DESCRIPTION = 20000;

/** Text of a description that job boards write as HTML, with paragraph and list breaks kept as line breaks. */
function plainText(html: string): string {
  const breaks = html.replace(/<(br|\/p|\/li|\/h\d|\/div)\b[^>]*>/gi, (tag) => `${tag}\n`);
  const doc = new DOMParser().parseFromString(breaks, 'text/html');
  return (doc.body.textContent ?? '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_DESCRIPTION);
}

/** Hosts and site names that sit in titles and og:site_name but are not the employer. */
const NOT_THE_EMPLOYER =
  /^(?:greenhouse|lever|workday|ashby|personio|smartrecruiters|successfactors|sap successfactors|linkedin|indeed|teamtailor|recruitee|join|stepstone|xing|glassdoor|careers?|jobs?|karriere|stellenangebote?|emplois?|empleos?|lavora con noi|vacatures?|vagas?|praca|apply|application|job application|bewerbung)$/i;

/** What a page calls itself: "Application form", "Karriereseite und Stellenangebote". */
const PAGE_WORDS = new Set(
  (
    'application applications apply form for job jobs career careers page site portal offer offers opening openings ' +
    'vacancy vacancies position positions open current online your the and at our ' +
    'bewerbung bewerbungsformular bewerbungen bewerben bewerberportal karriere karriereseite karriereportal jobportal ' +
    'jobborse stellen stellenangebot stellenangebote stellenanzeige stellenmarkt stellenportal offene aktuelle und fur ' +
    'auf als bei deine ihre formulaire de candidature offre offres emploi emplois formulario solicitud candidatura oferta ' +
    'ofertas empleo modulo di offerte lavoro sollicitatie sollicitatieformulier vacature vacatures werken formularz ' +
    'aplikacyjny oferta pracy oferty kariera'
  ).split(' '),
);

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const isEmployer = (s: string) =>
  s.length > 1 &&
  !NOT_THE_EMPLOYER.test(s) &&
  !norm(s)
    .split(' ')
    .every((word) => PAGE_WORDS.has(word));

/** Words around an employer's name in a title: "Jobs bei Acme", "Acme Careers", "Careers at Acme". */
const AROUND_EMPLOYER =
  /^(?:(?:open |current )?(?:jobs?|careers?|karriere|stellenangebote?|emplois?|lavora|werken)(?: (?:at|bei|chez|presso|con|bij|@))(?: |$))|^(?:job|karriere|stellen|bewerber)-?portal (?:der |von )?|(?: (?:jobs?|careers?|karriere|(?:job|karriere|stellen|bewerber)-?portal|karriereseite))$/i;
const employerIn = (part: string) => clean(clean(part).replace(AROUND_EMPLOYER, ''));
/** The parts of a title that could be an employer: "Karriere – Acme GmbH | Lever" has one, "Acme GmbH". */
const employersIn = (text: string) =>
  text
    .split(/(?:^| )[|·–—-](?= |$)/)
    .map(employerIn)
    .filter(isEmployer);

type Data = Record<string, unknown>;
const listed = (value: unknown): Data[] =>
  (Array.isArray(value) ? value : [value]).map((v) => (typeof v === 'string' ? { name: v } : ((v ?? {}) as Data)));

/** Where the job is, and for remote ones where applicants may live. */
function countriesOf(posting: Data): string[] {
  const written = [
    ...listed(posting.jobLocation).flatMap((place) => {
      const address = listed(place.address)[0];
      return address.addressCountry ? listed(address.addressCountry) : [address];
    }),
    ...listed(posting.applicantLocationRequirements),
  ].map((country) => clean(country.name));
  return [...new Set(written.flatMap((name) => countryCode(name) ?? [...namedCountries(name)]))];
}

/** schema.org JobPosting, which most job boards embed for search engines. */
function fromStructuredData(doc: Document): Job {
  const found: Job = {};
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object' || (found.position && found.company)) return;
    if (Array.isArray(node)) return node.forEach(visit);
    const item = node as Record<string, unknown>;
    const type = item['@type'];
    if (type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'))) {
      const org = item.hiringOrganization;
      found.position ||= clean(item.title);
      found.company ||= clean(typeof org === 'string' ? org : (org as Record<string, unknown> | undefined)?.name);
      const countries = countriesOf(item);
      if (countries.length) found.countries ||= countries;
      if (typeof item.description === 'string') found.description ||= plainText(item.description);
    }
    visit(item['@graph']);
  };
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(script.textContent ?? ''));
    } catch {
      // Malformed JSON-LD is common; skip it.
    }
  }
  return found;
}

/** Boards that host many employers and name them early in the path. Elsewhere those parts are often the job. */
const SHARED_BOARD =
  /(?:^|\.)(?:lever\.co|greenhouse\.io|ashbyhq\.com|workable\.com|smartrecruiters\.com|join\.com|breezy\.hr|jobvite\.com)$/i;

/** The names an address gives away: "careers.acme.com" and "jobs.lever.co/acme" are both about "acme". */
function addressNames(doc: Document): string[] {
  const { hostname = '', pathname = '' } = doc.location ?? {};
  const names = hostname.split('.').slice(0, -1);
  if (SHARED_BOARD.test(hostname)) names.push(...pathname.split('/').slice(1, 3));
  return names.map((s) => companyKey(s).replace(/ /g, ''));
}

/**
 * "Job Application for QA Engineer at Acme", "QA Engineer · Acme", "Acme - QA Engineer | Lever". Only the
 * English, German, French, Italian and Dutch words for "at": the others also occur inside job titles.
 * A title with more parts than a job and an employer ("QA Engineer - Berlin - Acme") names the employer only
 * when the site's own name or address confirms which part it is: a wrong name in a letter is worse than none.
 */
function fromTitle(doc: Document, site: string): Job {
  const title = clean(doc.title);
  const known = addressNames(doc);
  const isKnown = (name: string) => {
    const key = companyKey(name).replace(/ /g, '');
    return key.length > 1 && (key === companyKey(site).replace(/ /g, '') || known.includes(key));
  };
  const pick = (parts: string[]) => parts.find(isKnown) ?? (parts.length === 1 ? parts[0] : undefined);

  // The job is the page heading, when the title repeats it.
  const heading = ['h1', 'h2']
    .flatMap((level) => [...doc.querySelectorAll(level)].map((h) => clean(h.textContent)))
    .find((h) => h.length > 2 && isEmployer(h) && !isKnown(h) && title.toLowerCase().includes(h.toLowerCase()));
  if (heading) {
    const at = title.toLowerCase().indexOf(heading.toLowerCase());
    const before = title.slice(0, at);
    const after = title.slice(at + heading.length);
    const named = /^\s*(?:at|@|bei|chez|presso|bij) (.+?)(?: [|·–—-] .*)?$/i.exec(after);
    if (named && isEmployer(employerIn(named[1]))) return { position: heading, company: employerIn(named[1]) };
    const intro = /^(?:job )?(?:application|apply) for\s*$/i;
    return {
      position: heading,
      company: pick([...employersIn(intro.test(before) ? '' : before), ...employersIn(after)]),
    };
  }

  const at =
    /^(?:job application for |application for |apply for )?(.+?) (?:at|@|bei|chez|presso|bij) (.+?)(?: [|·–—-] .*)?$/i.exec(
      title,
    );
  if (at && isEmployer(employerIn(at[2]))) return { position: clean(at[1]), company: employerIn(at[2]) };
  const parts = employersIn(title);
  if (parts.length < 2) return {};
  const employer = parts.find(isKnown);
  const position = parts.find((p) => p !== employer);
  return { position, company: employer ?? pick(parts.filter((p) => p !== position)) };
}

const LOCATION = '[class*="location" i], [data-ui*="location" i], [itemprop*="location" i], [class*="standort" i]';
const LONGEST_LOCATION = 120;
/** How far around the job's title its location is looked for. Further out come other jobs with theirs. */
const NEAR = 4;

/** The countries named by the location beside the job's title: "Remote, Netherlands". For pages without data. */
function countriesByTitle(doc: Document): string[] {
  let around: Element | null = doc.querySelector('h1') ?? doc.querySelector('h2');
  for (let i = 0; around && i <= NEAR; i++, around = around.parentElement) {
    const place = [...around.querySelectorAll(LOCATION)].find((el) => {
      const text = clean(el.textContent);
      return text && text.length <= LONGEST_LOCATION && !el.closest('form') && !el.querySelector('input, select');
    });
    if (place) return [...namedCountries(clean(place.textContent))];
  }
  return [];
}

/** Reads the employer and job title from the page, best source first. Either may be missing. */
export function readJob(doc: Document): Job {
  const heading = clean(doc.querySelector('h1')?.textContent);
  const structured = fromStructuredData(doc);
  const sites = employersIn(clean(doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content')));
  const site = sites.length === 1 ? sites[0] : '';
  const titled = fromTitle(doc, site);
  const countries = structured.countries ?? countriesByTitle(doc);
  return {
    position: structured.position || titled.position || heading || undefined,
    company: structured.company || titled.company || site || undefined,
    ...(structured.description ? { description: structured.description } : {}),
    ...(countries.length ? { countries } : {}),
  };
}

/** "GmbH", "Inc.", "Sp. z o.o." and the like at the end of a company name. */
const LEGAL_FORM =
  /[\s,]+(?:gmbh(?:\s*&\s*co\.?\s*kg)?|ag|se|kg|ohg|ug(?:\s*\(haftungsbeschränkt\))?|e\.\s?v\.|inc\.?|llc|ltd\.?|limited|plc|corp\.?|corporation|s\.\s?a\.|sas|s\.?r\.?l\.?|s\.?p\.?a\.?|b\.\s?v\.|bv|n\.\s?v\.|nv|sp\.\s?z\s?o\.\s?o\.|s\.\s?l\.|lda\.?)$/i;

/** The company name without its legal form: "Acme GmbH" is "Acme". */
export function shortCompany(name: string): string {
  return clean(name).replace(LEGAL_FORM, '').trim();
}

/** A company name reduced for comparing: "ACME GmbH", "Acme" and "acme." are the same employer. */
export function companyKey(name: string): string {
  return shortCompany(name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const asWord = (s: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu');

/** Puts the placeholder where the name stands. "next" is not the company "Next"; "ACME" is still "Acme". */
const replaceName = (text: string, name: string, placeholder: string) =>
  text.replace(asWord(name), (found) => (found === name || found !== found.toLowerCase() ? placeholder : found));

/**
 * The reverse of fillPlaceholders: the posting's job title and employer in a text become {position} and
 * {company}, so an answer written for one application fits the next.
 */
export function withPlaceholders(text: string, job: Job | undefined): string {
  let out = text;
  const position = clean(job?.position);
  if (position.length > 1) out = replaceName(out, position, '{position}');
  const company = clean(job?.company);
  for (const name of new Set([company, shortCompany(company)])) {
    if (name.length > 1) out = replaceName(out, name, '{company}');
  }
  return out;
}

const PLACEHOLDER = /\{\s*(company|employer|position|role|job|title)\s*\}/gi;

/**
 * Replaces {company} and {position} (also {employer}, {role}, {job}, {title}) with the posting's values.
 * Returns null when the text needs a value the page didn't give, so nothing half-finished is typed.
 */
export function fillPlaceholders(text: string, job: Job | undefined): string | null {
  let missing = false;
  const result = text.replace(PLACEHOLDER, (_, name: string) => {
    const value = /^(company|employer)$/i.test(name) ? job?.company : job?.position;
    if (!value) missing = true;
    return value ?? '';
  });
  return missing ? null : result;
}
