/**
 * Lowercases, splits camelCase, strips accents and punctuation so that
 * "firstName", "first_name", "Prénom *" and "Straße" compare as plain words.
 */
export function norm(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ł/g, 'l')
    .replace(/ø/g, 'o')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[_\-[\](){}/\\.:*?!¿¡,;|'’´`"“”<>=]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Regex matching any of the phrases as whole words in normalised text. */
export function phrases(list: string[]): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{N}])`, 'u');
}

/** "Yes" and "No" as options and buttons offer them. */
export const YES = ['Yes', 'Ja', 'Oui', 'Sí', 'Si', 'Sim', 'Tak', 'true', 'y'];
export const NO = ['No', 'Nein', 'Non', 'Nee', 'Não', 'Nie', 'false', 'n'];

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface Option<T> {
  text: string;
  value?: string;
  ref: T;
}

export interface PickRules {
  /** Whether a bare number may match an option's hidden value. Off where values are often just positions in the list. */
  numericValues?: boolean;
  /** Also take an option that has all words of a candidate, with others between: "Berlin, Berlin, Germany". */
  allWords?: boolean;
  /** Last resort: an option that is one of these and nothing more. */
  exactly?: string[];
}

/** Picks the option that best matches one of the candidates, earlier candidates first. */
export function pickOption<T>(options: Option<T>[], candidates: string[], rules: PickRules = {}): T | undefined {
  // Names are capitalised as people please: "LinkedIn" is also "Linkedin", which norm() takes for one word less.
  return pickBy(norm, options, candidates, rules) ?? pickBy((s) => norm(s.toLowerCase()), options, candidates, rules);
}

function pickBy<T>(
  norm: (s: string) => string,
  options: Option<T>[],
  candidates: string[],
  { numericValues = true, allWords = false, exactly = [] }: PickRules,
): T | undefined {
  const opts = options.map((o) => ({ t: norm(o.text), v: norm(o.value ?? ''), ref: o.ref })).filter((o) => o.t || o.v);
  const cands = candidates.map(norm).filter(Boolean);
  for (const c of cands) {
    const byValue = numericValues || !/^\d+$/.test(c);
    const exact = opts.find((o) => o.t === c || (byValue && o.v === c));
    if (exact) return exact.ref;
  }
  for (const c of cands) {
    const starts = opts.find((o) => o.t.startsWith(c + ' '));
    if (starts) return starts.ref;
    if (c.length < 3) continue;
    const re = phrases([escapeRegex(c)]);
    const contains = opts.find((o) => re.test(o.t));
    if (contains) return contains.ref;
  }
  if (allWords) {
    for (const c of cands) {
      const words = c.split(' ');
      const all = words.length > 1 && opts.find((o) => words.every((w) => o.t.split(' ').includes(w)));
      if (all) return all.ref;
    }
  }
  return opts.find((o) => exactly.some((e) => o.t === norm(e)))?.ref;
}
