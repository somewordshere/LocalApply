import type { Profile } from '../profile/schema';
import { countryCode, inEu, namedCountries, namesEu } from './countries';
import { norm, phrases } from './text';

/** What allows someone to work: what the profile says, or `none` for who needs a visa or sponsorship first. */
type Status = Exclude<Profile['permitType'], ''> | 'none';
type Kind = 'citizen' | 'permanent' | 'permit' | 'none';

/** Phrases as norm() leaves them, by what an option of a "work authorization status" list says about its reader. */
const KINDS: Record<Kind, string[]> = {
  citizen: [
    'citizen\\p{L}*|(?:eu|eea|uk|us|foreign) nationals?|nationals? of|staats(?:burger|angehorig)\\p{L}*|(?:unions)?burger(?:in)?',
    'citoyen\\p{L}*|ressortissant\\p{L}*|nationalite|ciudadan\\p{L}*|nacionalidad|cittadin\\p{L}*',
    'cidada\\p{L}*|cidadao|nacionalidade|nationaliteit|obywatel\\p{L}*',
  ],
  permanent: [
    'permanent\\p{L}*|indefinite leave(?: to remain)?|settled status|green card',
    'unbefristet\\p{L}*|niederlassungserlaubnis|daueraufenthalt\\p{L}*|onbepaalde tijd',
    'pobyt\\p{L}* stal\\p{L}*|stal\\p{L}* pobyt\\p{L}*',
  ],
  permit: [
    'permit|visa|work authori[sz]ation|blue card|visum|blaue karte|aufenthalts\\p{L}*|arbeitserlaubnis|arbeitsgenehmigung',
    'titre de sejour|permis de (?:travail|sejour)|visado|permiso de (?:trabajo|residencia)|visto',
    'permesso di (?:lavoro|soggiorno)|\\p{L}*vergunning|autorizacao de (?:trabalho|residencia)',
    'wiz\\p{L}*|zezwoleni\\p{L}*|pozwoleni\\p{L}*|kart\\p{L}* pobytu',
  ],
  none: [
    'sponsor\\p{L}*|need\\p{L}*|requir\\p{L}*|without|no|not|none|benotig\\p{L}*|brauch\\p{L}*|ohne|kein\\p{L}*|nicht',
    'besoin|sans|pas|aucun\\p{L}*|necesit\\p{L}*|sin|bisogno|necessit\\p{L}*|senza|non|nodig|geen|zonder',
    'precis\\p{L}*|nao|sem|potrzebuj\\p{L}*|nie|bez|brak',
  ],
};
const IS = Object.fromEntries(Object.entries(KINDS).map(([kind, list]) => [kind, phrases(list)])) as Record<
  Kind,
  RegExp
>;

/** The "Yes" or "No" an option starts with answers the question; what follows says why. */
const ANSWER = /^(?:yes|no|ja|nein|oui|non|si|nee|sim|nao|tak|nie)(?= )/;
const NOT = '(?:no|not|don t|doesn t|without|never|kein\\p{L}*|nicht|pas|sans|sin|non|senza|geen|niet|nao|sem|nie)';
const NEED =
  '(?:need\\p{L}*|requir\\p{L}*|necessary|benotig\\p{L}*|brauch\\p{L}*|erforderlich|notwendig|notig|besoin|necessaire|necesit\\p{L}*|necesari\\p{L}*|bisogno|necessari\\p{L}*|nodig|precis\\p{L}*|potrzeb\\p{L}*|wymagan\\p{L}*)';
const PAPER = `(?:sponsor\\p{L}*|${KINDS.permit.join('|')})`;
/** "No work permit required", "I do not need a visa", "Ich benötige kein Visum": nothing about having one. */
const NOT_NEEDED = new RegExp(
  `(?<!\\p{L})(?:${NOT} (?:\\p{L}+ ){0,2}${PAPER}(?: \\p{L}+){0,3} ${NEED}|${NOT} (?:\\p{L}+ ){0,2}${NEED} (?:\\p{L}+ ){0,3}${PAPER}|${NEED} ${NOT} (?:\\p{L}+ ){0,2}${PAPER})(?!\\p{L})`,
  'gu',
);
/** "Non-EU citizen with a permit" is about the permit. */
const FROM_ELSEWHERE = new RegExp(
  `(?<!\\p{L})(?:(?:non|not an?|nicht|niet|hors|extra|spoza|outside(?: the)?) (?:eu|ue|eea|ewr)|third country|drittstaat\\p{L}*)(?: (?:${KINDS.citizen.join('|')}))?(?!\\p{L})`,
  'gu',
);

const readable = (option: string) =>
  norm(option).replace(ANSWER, '').replace(FROM_ELSEWHERE, ' ').replace(NOT_NEEDED, ' ').trim();

function kindsIn(option: string): Set<Kind> {
  const words = readable(option);
  if (IS.none.test(words)) return new Set(['none']);
  return new Set((Object.keys(KINDS) as Kind[]).filter((kind) => IS[kind].test(words)));
}

/** Longer lists are of universities, countries or jobs, where any word can turn up. */
const LONGEST_STATUS_LIST = 15;

/** "EU citizen / valid work permit / need sponsorship": told by its options, since the question can be a plain yes/no one. */
export function isStatusList(options: string[]): boolean {
  if (options.length > LONGEST_STATUS_LIST) return false;
  const said = new Set(options.flatMap((o) => [...kindsIn(o)]));
  const yesNo = options.some((o) => ANSWER.test(`${norm(o)} `));
  return said.size - (said.has('none') ? 1 : 0) > 1 || (said.size > 1 && !yesNo);
}

/** Undefined when the profile doesn't say, or says two things: allowed to work, and in need of sponsorship. */
export function ownStatus(p: Profile): Status | undefined {
  if (p.workAuthorized === 'no') return 'none';
  if (p.needsSponsorship === 'yes') return p.workAuthorized === 'yes' ? undefined : 'none';
  return p.permitType || undefined;
}

/** Permits of one kind only: someone with "a permit" may have another. */
const SPECIAL_PERMIT =
  /\d|(?<!\p{L})(?:stud\p{L}*|etud\p{L}*|estud\p{L}*|spous\p{L}*|partner|famil\p{L}*|depend\p{L}*|graduate|skilled|blue card|blaue karte|asyl\p{L}*|asil\p{L}*|refug\p{L}*|holiday|touris\p{L}*|season\p{L}*|intern\p{L}*)(?!\p{L})/u;

/** Words that leave "citizen" as general as it is. Any other says of where: "Swiss citizen". */
const GENERAL = new Set(
  (
    'i m am a an the of or and in with this my own country hold have valid residence resident eu ue eea ewr eta efta member state ' +
    'ich bin habe ein eine einer eines der die das des oder und mit im in diesem dieses landes land besitze ' +
    'je suis un une de du des la le les l et ou ce pays soy ciudadania o y del pais este sono di un una questo paese ' +
    'ik ben een van het of en dit land sou um uma do da deste pais jestem lub i tego kraju'
  ).split(' '),
);
const ANY_KIND = new RegExp(IS.citizen.source + '|' + IS.permanent.source + '|' + IS.permit.source, 'gu');

/** The option for a citizen: one that names their country, or names none. Open when another may be meant for them. */
function forCitizen(options: string[], p: Profile, status: Status): string[] {
  const home = countryCode(p.country);
  const nationality = norm(p.nationality);
  const eu = options.filter(namesEu);
  const euCitizen = Boolean(home) && inEu(home!);
  if (status === 'eu') return euCitizen ? eu : [];

  const own = options.filter(
    (o) =>
      (home && namedCountries(o).has(home)) ||
      (nationality.length > 3 && phrases([nationality.replace(/[^\p{L} ]/gu, '')]).test(norm(o))),
  );
  if (own.length) return own;
  const general = options.filter((o) =>
    readable(o)
      .replace(ANY_KIND, ' ')
      .split(' ')
      .every((word) => !word || GENERAL.has(word)),
  );
  if (general.length < options.length) return [];
  const anywhere = general.filter((o) => !namesEu(o));
  return anywhere.length ? anywhere : euCitizen ? eu : [];
}

/** The option of a status list that is true of the applicant; empty when none is for certain. */
export function statusChoice(options: string[], p: Profile): string[] {
  const status = ownStatus(p);
  const home = countryCode(p.country);
  // "U.S. citizen / green card / visa" is about the United States, whatever the question says.
  const about = new Set(options.flatMap((o) => [...namedCountries(o)]));
  if (!status || (home && about.size && !about.has(home))) return [];
  const kind: Kind = status === 'eu' ? 'citizen' : status;
  const said = new Map(options.map((o) => [o, kindsIn(o)]));
  let fitting = options.filter((o) => said.get(o)!.has(kind));
  if (kind === 'citizen') fitting = forCitizen(fitting, p, status);
  // "Permanent residence permit" beside "Temporary residence permit": the one that says just this.
  const exact = fitting.filter((o) => said.get(o)!.size === 1);
  const best = exact.length ? exact : fitting;
  return best.length === 1 && !(kind === 'permit' && SPECIAL_PERMIT.test(norm(best[0]))) ? best : [];
}
