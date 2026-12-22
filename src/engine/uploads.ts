import { norm, phrases } from './text';
import type { Field } from './types';

/** Uploads for something other than the CV, in the eight languages. */
const OTHER_DOCUMENT = phrases([
  'photo\\p{L}*|picture|image|avatar|portrait|headshot|logo|video|foto\\p{L}*|lichtbild|passbild|bewerbungsfoto|zdjecie',
  'certificat\\p{L}*|zertifikat\\p{L}*|certyfikat\\p{L}*|\\p{L}*zeugnis\\p{L}*|transcript\\p{L}*|diplom\\p{L}*',
  'portfolio|work samples?|arbeitsprobe\\p{L}*|referen\\p{L}*',
  'other|additional|further|supporting|weitere\\p{L}*|sonstige\\p{L}*|zusatzliche\\p{L}*',
  'autres?|otros?|otras?|altri|altre|andere|overige|outros?|inne|dodatkow\\p{L}*',
  'passport|reisepass|ausweis|visa|visum|id card|work permit|arbeitserlaubnis',
]);
const IMAGE_TYPE = /^(?:image\/.*|\.(?:jpe?g|png|gif|webp|heic|bmp|svg))$/i;

/** Whether an upload nobody called a CV could be for one: not a photo, nor another document by name. */
export function mayTakeCv(field: Field): boolean {
  const accept = (field.el.getAttribute('accept') ?? '').split(',').map((a) => a.trim());
  if (accept.some(Boolean) && accept.filter(Boolean).every((a) => IMAGE_TYPE.test(a))) return false;
  return ![field.label, ...field.attrs].some((text) => OTHER_DOCUMENT.test(norm(text)));
}
