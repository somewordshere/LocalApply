import { closestAcross } from '../engine/scan';
import { host, type Adapter } from './types';

/**
 * The one-page form ("oneclick-ui"), seen live in December 2026. Every control sits in the shadow roots of
 * elements such as <spl-input>; what surrounds those tells the fields of a job from those of a school.
 */
const JOB = 'oc-experience-edit-form';
const STUDY = 'oc-education-edit-form';

export const smartrecruiters: Adapter = {
  name: 'SmartRecruiters',
  matches: host(/(^|\.)smartrecruiters\.com$/),
  hints: [
    { selector: '#first-name-input', key: 'firstName' },
    { selector: '#last-name-input', key: 'lastName' },
    { selector: '#email-input, #confirm-email-input', key: 'email' },
    { selector: '#linkedin-input', key: 'linkedin' },
    { selector: '#website-input', key: 'website' },
    { selector: '#hiring-manager-message-input', key: 'coverLetterText' },
    // The upload at the top reads a CV to fill in the form by itself, over what is there.
    { selector: 'oc-apply-with-resume', key: null },
    { selector: 'oc-resume-upload', key: 'cv' },
    { selector: 'sr-question-field-files', key: null },
    { selector: `${JOB} oc-job-title-autocomplete`, key: 'currentTitle' },
    { selector: `${JOB} oc-company-autocomplete`, key: 'currentEmployer' },
    { selector: `${JOB} oc-location-autocomplete`, key: 'workLocation' },
    { selector: `${JOB} [id^="exp-desc-"]`, key: 'workDescription' },
    { selector: `${JOB} [id^="exp-from-"]`, key: 'workStart' },
    { selector: `${JOB} [id^="exp-to-"]`, key: 'workEnd' },
    { selector: `${STUDY} oc-institution-autocomplete`, key: 'school' },
    { selector: `${STUDY} [id^="edu-major-"]`, key: 'fieldOfStudy' },
    { selector: `${STUDY} [id^="edu-degree-"]`, key: 'degree' },
    { selector: `${STUDY} [id^="edu-from-"]`, key: 'educationStart' },
    { selector: `${STUDY} [id^="edu-to-"]`, key: 'educationEnd' },
    { selector: `${STUDY} oc-location-autocomplete, ${STUDY} [id^="edu-desc-"]`, key: null },
  ],
  blockIndex: (el) => {
    const entry = closestAcross(el, 'oc-experience-entry, oc-education-entry');
    return entry?.parentElement ? entry.parentElement.querySelectorAll(entry.localName).length - 1 : undefined;
  },
};
