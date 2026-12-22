import { describe, expect, it } from 'vitest';
import { fillPage } from '../../src/engine';
import { readJob } from '../../src/engine/job';
import { learnFrom } from '../../src/engine/learn';
import { isStatusList } from '../../src/engine/permit';
import type { Profile } from '../../src/profile/schema';
import { nowhere, profile } from './helpers';

const inGermany: Profile = { ...profile, country: 'Germany', workAuthorized: 'yes', needsSponsorship: 'no' };
const chosen = () => {
  const list = document.getElementById('q') as HTMLSelectElement;
  return list.selectedIndex > 0 ? list.selectedOptions[0].text : 'open';
};
const pick = async (label: string, options: string[], person: Profile, countries?: string[]) => {
  document.body.innerHTML = `<label for="q">${label}</label><select id="q"><option value="">-</option>${options
    .map((o) => `<option>${o}</option>`)
    .join('')}</select>`;
  await fillPage(document, person, { location: nowhere, job: { countries } });
  return chosen();
};
const yesNo = (label: string, countries?: string[], person = inGermany) =>
  pick(label, ['Yes', 'No'], person, countries);

describe('permit questions about the country of the job', () => {
  const ABOUT_THE_JOB = [
    'Are you legally authorized to work in the country where this job is located?',
    'Do you have the right to work in the country you are applying to?',
    'Are you authorized to work in the country of employment?',
    'Hast du eine Arbeitserlaubnis für das Land, in dem die Stelle ist?',
    'Avez-vous un permis de travail pour le pays où se trouve le poste ?',
  ];

  it('are answered only when the job is where the applicant lives', async () => {
    for (const label of ABOUT_THE_JOB) {
      expect(await yesNo(label, ['DE']), label).toBe('Yes');
      expect(await yesNo(label, ['US', 'DE']), label).toBe('Yes');
      expect(await yesNo(label, ['US']), label).toBe('open');
      expect(await yesNo(label), label).toBe('open');
    }
  });

  it('that name no country are about the job’s, when the posting tells it', async () => {
    for (const [label, own] of [
      ['Do you have a work permit?', 'Yes'],
      ['Will you require visa sponsorship?', 'No'],
    ]) {
      expect(await yesNo(label, ['US'])).toBe('open');
      expect(await yesNo(label, ['DE'])).toBe(own);
      expect(await yesNo(label)).toBe(own);
    }
    // A country in the question itself says more than the posting.
    expect(await yesNo('Are you authorized to work in Germany?', ['US'])).toBe('Yes');
    expect(await yesNo('Do you have a work permit for your country of residence?', ['US'])).toBe('Yes');
    expect(await yesNo('Do you require sponsorship for a visa to remain in your current location?', ['US'])).toBe('No');
    // Without a country in the profile there is nothing to compare.
    expect(await yesNo(ABOUT_THE_JOB[0], ['US'], { ...inGermany, country: '' })).toBe('Yes');
  });

  it('are not learned: the next job may be somewhere else', async () => {
    await yesNo(ABOUT_THE_JOB[0], ['US']);
    const list = document.getElementById('q') as HTMLSelectElement;
    list.selectedIndex = 2;
    expect(learnFrom(list, inGermany)).toBeNull();
    await yesNo('Are you authorized to work in Canada?');
    const other = document.getElementById('q') as HTMLSelectElement;
    other.selectedIndex = 2;
    expect(learnFrom(other, inGermany)?.answer).toBe('No');
    // Any other question the profile has no answer to, although "yes" and "no" are in it.
    await yesNo('Do you have a car?');
    const car = document.getElementById('q') as HTMLSelectElement;
    car.selectedIndex = 1;
    expect(learnFrom(car, inGermany)?.answer).toBe('Yes');
  });

  it('read the country from the posting’s own data, in every shape it comes in', () => {
    const countries = (data: object) => {
      document.head.innerHTML = `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'QA', ...data })}</script>`;
      return readJob(document).countries;
    };
    const place = (address: unknown) => ({ '@type': 'Place', address });
    expect(countries({ jobLocation: place({ addressCountry: 'DE' }) })).toEqual(['DE']);
    expect(countries({ jobLocation: place({ addressCountry: { name: 'United States' } }) })).toEqual(['US']);
    expect(countries({ jobLocation: [place({ addressCountry: 'GBR' }), place('Berlin, Germany')] })).toEqual([
      'GB',
      'DE',
    ]);
    expect(
      countries({
        jobLocation: place({ addressCountry: 'US' }),
        applicantLocationRequirements: [{ '@type': 'Country', name: 'Poland' }],
      }),
    ).toEqual(['US', 'PL']);
    expect(countries({ jobLocation: place({ addressLocality: 'Berlin' }) })).toBeUndefined();
    document.head.innerHTML = '';
  });

  it('or from the location beside the job’s title, as Greenhouse, Lever and Workable show it', () => {
    const countries = (body: string) => {
      document.body.innerHTML = body;
      return readJob(document).countries;
    };
    expect(countries('<div><h1>QA</h1><div class="job__location">Remote, Netherlands</div></div>')).toEqual(['NL']);
    expect(
      countries(
        '<div><h2>QA</h2><div><div class="posting-category location">Austin, TX, United States</div></div></div>',
      ),
    ).toEqual(['US']);
    // A town alone doesn't say; another job's location, or a question on the form, isn't this job's.
    const others = '<ul><li class="location">Paris, France</li></ul>';
    expect(countries(`<main><div><h1>QA</h1><div class="location">Munich</div></div>${others}</main>`)).toBeUndefined();
    expect(
      countries('<div><h1>QA</h1><form><label class="location">Work in Poland?</label></form></div>'),
    ).toBeUndefined();
  });
});

describe('permit questions with a list of statuses', () => {
  const STATUS = 'What is your work authorization status?';
  const citizen: Profile = { ...inGermany, permitType: 'citizen' };
  const eu: Profile = { ...inGermany, permitType: 'eu' };
  const resident: Profile = { ...inGermany, permitType: 'permanent' };
  const permit: Profile = { ...inGermany, permitType: 'permit' };
  const needs: Profile = { ...inGermany, workAuthorized: 'no', needsSponsorship: 'yes' };

  it('take the one the profile gives', async () => {
    const lists: [string[], Record<string, Profile>][] = [
      [
        ['I am an EU citizen', 'I have a valid work permit', 'I need visa sponsorship'],
        { 'I am an EU citizen': eu, 'I have a valid work permit': permit, 'I need visa sponsorship': needs },
      ],
      [
        ['Yes, I am a citizen', 'Yes, permanent resident', 'Yes, with a visa', 'No, I require sponsorship'],
        {
          'Yes, I am a citizen': citizen,
          'Yes, permanent resident': resident,
          'Yes, with a visa': permit,
          'No, I require sponsorship': needs,
        },
      ],
      [
        [
          'EU-Bürger (keine Arbeitserlaubnis erforderlich)',
          'Nicht-EU-Bürger mit Arbeitserlaubnis',
          'Unbefristete Aufenthaltserlaubnis',
          'Ich benötige ein Visum',
        ],
        {
          'EU-Bürger (keine Arbeitserlaubnis erforderlich)': eu,
          'Nicht-EU-Bürger mit Arbeitserlaubnis': permit,
          'Unbefristete Aufenthaltserlaubnis': resident,
          'Ich benötige ein Visum': needs,
        },
      ],
      [
        ['Citoyen de l’UE', 'Titre de séjour', 'Sans permis de travail'],
        { 'Citoyen de l’UE': citizen, 'Titre de séjour': permit, 'Sans permis de travail': needs },
      ],
    ];
    for (const [options, wanted] of lists)
      for (const [option, person] of Object.entries(wanted))
        expect(await pick(STATUS, options, person), option).toBe(option);
  });

  it('stay open when the profile doesn’t say, or none fits for certain', async () => {
    const options = ['Yes, I am a citizen', 'Yes, I have a permit', 'No'];
    expect(await pick('Are you authorized to work?', options, inGermany)).toBe('open');
    // Whose citizen?
    expect(await pick(STATUS, ['Swiss citizen', 'EU citizen', 'Work permit'], citizen)).toBe('open');
    expect(await pick(STATUS, ['U.S. citizen', 'Green card', 'Need sponsorship'], citizen)).toBe('open');
    expect(await pick(STATUS, ['German citizen', 'Work permit'], eu)).toBe('open');
    expect(await pick(STATUS, ['Student visa', 'Work visa', 'Citizen'], permit)).toBe('open');
    // One kind of permit isn't any permit, and a list about another country isn't about the applicant's.
    expect(await pick(STATUS, ['Citizen', 'Permanent resident', 'H-1B visa'], permit)).toBe('open');
    expect(await pick(STATUS, ['Citizen', 'Settled status', 'No right to work in the UK'], resident)).toBe('open');
    // A job somewhere else asks about that country's permits.
    expect(await pick(STATUS, ['Citizen', 'Permanent resident', 'Work visa'], citizen, ['US'])).toBe('open');
    const german = { ...citizen, nationality: 'German' };
    expect(await pick(STATUS, ['German citizen', 'EU citizen', 'Work permit'], german)).toBe('German citizen');
  });

  it('stay open when "Yes" comes in several kinds', async () => {
    expect(await pick('Do you have a work permit?', ['Yes, permanent', 'Yes, temporary', 'No'], permit)).toBe('open');
    const mobile: Profile = { ...inGermany, willingToRelocate: 'yes' };
    expect(await pick('Are you willing to relocate?', ['Yes, within Europe', 'Yes, anywhere', 'No'], mobile)).toBe(
      'open',
    );
    expect(await pick('Are you willing to relocate?', ['Yes', 'Yes, with support', 'No'], mobile)).toBe('Yes');
  });

  it('are not seen in long lists of other things', () => {
    const schools = ['Permanent Academy', 'Citizens College', 'Visa University'];
    expect(isStatusList(schools)).toBe(true);
    expect(isStatusList([...schools, ...Array.from({ length: 20 }, (_, i) => `School ${i}`)])).toBe(false);
    expect(isStatusList(['National University', 'Permit College', 'Other'])).toBe(false);
  });

  it('leave plain yes/no lists as they were', async () => {
    expect(await pick('Do you have a work permit?', ['Yes, I have a permit', 'No, I have no permit'], citizen)).toBe(
      'Yes, I have a permit',
    );
    expect(
      await pick('Do you need a visa?', ['Yes, I require a visa', 'No, I do not require a visa'], {
        ...citizen,
        needsSponsorship: 'no',
      }),
    ).toBe('No, I do not require a visa');
  });

  it('work in a custom dropdown, whose choices show only once it is open', async () => {
    const open = async (label: string, options: string[], person: Profile) => {
      document.body.innerHTML = `<label id="l">${label}</label>
        <button type="button" id="q" role="combobox" aria-labelledby="l" aria-expanded="false" aria-controls="list">Select</button>
        <div id="list" role="listbox"></div>`;
      const button = document.getElementById('q')!;
      button.addEventListener('click', () => {
        const list = document.getElementById('list')!;
        list.innerHTML = options.map((o) => `<div role="option">${o}</div>`).join('');
        for (const o of list.children) o.addEventListener('click', () => (button.textContent = o.textContent));
      });
      await fillPage(document, person, { location: nowhere });
      return button.textContent;
    };
    const statuses = ['Yes, citizen', 'Yes, work permit', 'No, I need sponsorship'];
    expect(await open('Are you authorized to work?', statuses, permit)).toBe('Yes, work permit');
    expect(await open('Are you authorized to work?', ['Yes', 'No'], permit)).toBe('Yes');
    expect(await open('Visa status', statuses, needs)).toBe('No, I need sponsorship');
  });
});
