import { host, type Adapter } from './types';

/**
 * Repeating "My Experience" blocks. Workday labels their dates only "From" and "To", in a month box and a
 * year box, so these fields are known by their ids. Blocks carry `data-fkit-id="workExperience-23--jobTitle"`
 * (seen live in December 2026) or, on older sites, an automation id around the whole block.
 */
const inBlock = (block: string, field: string) =>
  `[data-fkit-id^="${block}-"][data-fkit-id$="--${field}"], [data-automation-id*="${block}"] [data-automation-id="formField-${field}"]`;
const datePart = (block: string, field: string, part: 'Month' | 'Year') =>
  `:is(${inBlock(block, field)}) [data-automation-id="dateSection${part}-input"]`;
const JOB = 'workExperience';
const STUDY = 'education';

export const workday: Adapter = {
  name: 'Workday',
  matches: host(/(^|\.)(myworkdayjobs|myworkdaysite|workday)\.com$/),
  hints: [
    { selector: '[data-automation-id="legalNameSection_firstName"], [id$="--firstName"]', key: 'firstName' },
    { selector: '[data-automation-id="legalNameSection_lastName"], [id$="--lastName"]', key: 'lastName' },
    { selector: '[data-automation-id="addressSection_addressLine1"], [id$="--addressLine1"]', key: 'street' },
    { selector: '[data-automation-id="addressSection_city"], [id$="--city"]', key: 'city' },
    { selector: '[data-automation-id="addressSection_postalCode"], [id$="--postalCode"]', key: 'postcode' },
    { selector: '[data-automation-id="addressSection_countryRegion"], [id$="--countryRegion"]', key: 'state' },
    { selector: '[data-automation-id="countryDropdown"], [id$="--country"]', key: 'country' },
    { selector: '[data-automation-id="phone-number"], [id$="--phoneNumber"]', key: 'phone' },
    { selector: '[data-automation-id="country-phone-code"], [id$="--countryPhoneCode"]', key: 'phoneCountryCode' },
    { selector: '[data-automation-id="email"]', key: 'email' },
    { selector: '[data-automation-id="file-upload-input-ref"]', key: 'cv' },
    { selector: inBlock(JOB, 'jobTitle'), key: 'currentTitle' },
    { selector: inBlock(JOB, 'companyName'), key: 'currentEmployer' },
    { selector: inBlock(JOB, 'location'), key: 'workLocation' },
    { selector: inBlock(JOB, 'roleDescription'), key: 'workDescription' },
    { selector: datePart(JOB, 'startDate', 'Month'), key: 'workStart' },
    { selector: datePart(JOB, 'startDate', 'Year'), key: 'workStartYear' },
    { selector: datePart(JOB, 'endDate', 'Month'), key: 'workEnd' },
    { selector: datePart(JOB, 'endDate', 'Year'), key: 'workEndYear' },
    {
      selector: `${inBlock(STUDY, 'schoolName')}, ${inBlock(STUDY, 'school')}`,
      key: 'school',
    },
    { selector: inBlock(STUDY, 'degree'), key: 'degree' },
    { selector: inBlock(STUDY, 'fieldOfStudy'), key: 'fieldOfStudy' },
    { selector: inBlock(STUDY, 'firstYearAttended'), key: 'educationStartYear' },
    { selector: inBlock(STUDY, 'lastYearAttended'), key: 'educationEndYear' },
    // Only the first: a second website is one the profile doesn't know.
    { selector: '[aria-labelledby="Websites-1-panel"] [data-fkit-id$="--url"]', key: 'website' },
  ],
};
