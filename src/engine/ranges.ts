const BETWEEN = /(\d+)\s*(?:-|–|—|to|bis|à|a|tot|do|until)\s*(\d+)/i;
const FROM =
  /(\d+)\s*(?:\+|or more|and more|oder mehr|und mehr|et plus|ou plus|o más|y más|o più|of meer|ou mais|lub więcej)/i;
const ABOVE = /(?:more than|over|above|mehr als|über|plus de|más de|più di|oltre|meer dan|mais de|ponad|>)\s*(\d+)/i;
const BELOW =
  /(?:less than|under|below|up to|weniger als|unter|bis zu|moins de|menos de|meno di|minder dan|mniej niż|<)\s*(\d+)/i;

/**
 * The option whose range holds the number: "5" is in "5-7 years", "3+" and "more than 4". Of ranges that
 * meet at the number the higher one counts. Undefined when the options are no ranges, or none fits.
 */
export function rangeWith(options: string[], amount: string): string | undefined {
  if (!/^\s*\d/.test(amount)) return undefined;
  const n = Number.parseInt(amount, 10);
  let best: { text: string; low: number } | undefined;
  for (const text of options) {
    const between = BETWEEN.exec(text);
    const from = FROM.exec(text);
    const above = ABOVE.exec(text);
    const below = BELOW.exec(text);
    const [low, high] = between
      ? [Number(between[1]), Number(between[2])]
      : from
        ? [Number(from[1]), Infinity]
        : above
          ? [Number(above[1]) + 1, Infinity]
          : below
            ? [0, Number(below[1]) - 1]
            : [NaN, NaN];
    if (n >= low && n <= high && (!best || low > best.low)) best = { text, low };
  }
  return best?.text;
}
