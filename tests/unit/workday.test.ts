import { beforeEach, describe, expect, it } from 'vitest';
import { fillPage } from '../../src/engine';
import { snapshot } from '../../src/engine/snapshot';
import { undoLastFill } from '../../src/engine/undo';
import { scan } from '../../src/engine/scan';
import { emptyEducation, emptyWork } from '../../src/profile/schema';
import { load, profile, value } from './helpers';

const LISTS: Record<string, string[]> = {
  'list-source': ['Associations', 'Job Board', 'Website', 'JobsDB', '51 Job', 'Linkedin Jobs', 'Friend'],
  'list-code': [
    'Afghanistan (+93)',
    'Germany (+49)',
    'United Kingdom (+44)',
    'United Arab Emirates (+971)',
    'United States of America (+1)',
  ],
};
/** How many rows Workday draws of a long list. */
const DRAWN = 3;

const chosen = (id: string) =>
  [...document.querySelectorAll(`#${id} [data-automation-id="selectedItem"] p`)].map((el) => el.textContent);

/** Workday's searchable list: Enter searches, a single match is chosen at once, and only a row's inside takes a click. */
function start(id: string): void {
  const container = document.getElementById(id)!;
  const input = container.querySelector('input')!;
  const close = () => document.querySelector(`[data-associated-widget="${id}"]`)?.remove();
  const choose = (text: string) => {
    container.querySelector('ul')?.remove();
    container.insertAdjacentHTML(
      'beforeend',
      `<ul role="listbox" data-automation-id="selectedItemList"><li><div role="option" data-automation-id="selectedItem"><div data-automation-id="DELETE_charm"></div><p>${text}</p></div></li></ul>`,
    );
    container.querySelector('[data-automation-id="DELETE_charm"]')!.addEventListener('click', () => setTimeout(clear));
    input.value = '';
    close();
  };
  const clear = () => container.querySelector('ul')?.remove();
  const show = (rows: string[]) => {
    close();
    const popup = document.createElement('div');
    popup.dataset.associatedWidget = id;
    popup.innerHTML = `<div role="listbox" data-automation-id="activeListContainer">${rows
      .slice(0, DRAWN)
      .map((r) => `<div role="option"><div data-automation-id="promptLeafNode">${r}</div></div>`)
      .join('')}</div>`;
    for (const leaf of popup.querySelectorAll('[data-automation-id="promptLeafNode"]'))
      leaf.addEventListener('click', () => setTimeout(() => choose(leaf.textContent!)));
    document.body.append(popup);
  };
  container.querySelector('[data-automation-id="DELETE_charm"]')?.addEventListener('click', () => setTimeout(clear));
  input.addEventListener('click', () => show(LISTS[id]));
  let down = false;
  input.addEventListener('keydown', (e) => (down = e.key === 'Enter'));
  input.addEventListener('keyup', (e) => {
    if (!down || e.key !== 'Enter' || !input.value) return;
    const found = LISTS[id].filter((o) => o.toLowerCase().includes(input.value.toLowerCase()));
    setTimeout(close, 20);
    setTimeout(() => show(found.length ? found : LISTS[id]), 150);
    // Listed for a moment before it is chosen.
    if (found.length === 1) setTimeout(() => choose(found[0]), 250);
  });
  document.body.addEventListener('mousedown', (e) => {
    const target = e.target as Element;
    if (!container.contains(target) && !target.closest('[data-associated-widget]')) close();
  });
}

describe('Workday, "My Information"', () => {
  const location = { hostname: 'acme.wd5.myworkdayjobs.com', pathname: '/x' };

  beforeEach(() => {
    load('workday.html');
    Object.keys(LISTS).forEach(start);
  });

  const open = () => document.querySelector('[data-associated-widget]');

  it('chooses in the searchable lists instead of typing into them', async () => {
    const result = await fillPage(document, profile, { location });
    expect(chosen('list-source')).toEqual(['Linkedin Jobs']);
    expect(chosen('list-code')).toEqual(['Germany (+49)']);
    expect(value('source--source') + value('phoneNumber--countryPhoneCode')).toBe('');
    expect(value('phoneNumber--phoneNumber')).toBe('151 2345678');
    expect(open()).toBeNull();
    expect(result.filled.map((f) => f.key)).toContain('phoneCountryCode');
  });

  it('picks among several matches', async () => {
    const person = { ...profile, phoneCountryCode: '+44', country: 'United Kingdom' };
    LISTS['list-code'].push('United Kingdom Overseas (+44)');
    await fillPage(document, person, { location });
    LISTS['list-code'].pop();
    expect(chosen('list-code')).toEqual(['United Kingdom (+44)']);
  });

  it('leaves the list as it was when nothing fits', async () => {
    const answers = [{ id: '1', keywords: 'hear about us', answer: 'Carrier pigeon' }];
    const person = { ...profile, customAnswers: answers, phoneCountryCode: '+81', country: 'Japan' };
    const result = await fillPage(document, person, { location });
    expect(chosen('list-source')).toEqual([]);
    expect(chosen('list-code')).toEqual(['United States of America (+1)']);
    expect(value('source--source') + value('phoneNumber--countryPhoneCode')).toBe('');
    expect(open()).toBeNull();
    expect(result.unmatched.map((u) => u.label).join()).toContain('How Did You Hear');
  });

  it('takes back a single match that is not the answer', async () => {
    const answers = [{ id: '1', keywords: 'hear about us', answer: 'end' }];
    await fillPage(document, { ...profile, customAnswers: answers }, { location });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(chosen('list-source')).toEqual([]);
  });

  it('does not touch a list the applicant has chosen in, and says Undo cannot put lists back', async () => {
    await fillPage(document, profile, { location });
    const again = await fillPage(document, { ...profile, customAnswers: [] }, { location });
    expect(again.unmatched.map((u) => u.label).join()).not.toContain('How Did You Hear');
    load('workday.html');
    Object.keys(LISTS).forEach(start);
    await fillPage(document, profile, { location });
    expect(undoLastFill(document).manual.map((m) => m.label)).toEqual(
      expect.arrayContaining([expect.stringContaining('How Did You Hear')]),
    );
  });

  it('keeps the choice out of a copy for a bug report', () => {
    expect(snapshot(document)).not.toContain('United States');
  });
});

describe('Workday, "My Experience"', () => {
  const location = { hostname: 'acme.wd5.myworkdayjobs.com', pathname: '/x' };
  const person = {
    ...profile,
    experience: [
      {
        ...emptyWork('w1'),
        title: 'QA Engineer',
        employer: 'Brightline',
        location: 'Hamburg',
        start: '2021-03',
        current: true,
        description: 'Tests',
      },
      { ...emptyWork('w2'), title: 'Tester', employer: 'Acme', start: '2018-09', end: '2021-02' },
    ],
    education: [{ ...emptyEducation('e1'), school: 'TU Berlin', start: '2012-10', end: '2015-09' }],
  };

  beforeEach(() => load('workday-experience.html'));

  it('gives every block its own job, with the place of the job and not where the applicant lives', async () => {
    const result = await fillPage(document, person, { location });
    const block = (id: string) =>
      [
        'jobTitle',
        'companyName',
        'location',
        'startDate-dateSectionMonth-input',
        'startDate-dateSectionYear-input',
        'endDate-dateSectionMonth-input',
        'endDate-dateSectionYear-input',
        'roleDescription',
      ].map((name) => value(`workExperience-${id}--${name}`));
    expect(block('23')).toEqual(['QA Engineer', 'Brightline', 'Hamburg', '03', '2021', '', '', 'Tests']);
    expect(block('32')).toEqual(['Tester', 'Acme', '', '09', '2018', '02', '2021', '']);
    expect(value('education-12--schoolName')).toBe('TU Berlin');
    expect(value('education-12--firstYearAttended-dateSectionYear-input')).toBe('2012');
    expect(value('education-12--lastYearAttended-dateSectionYear-input')).toBe('2015');
    expect([value('webAddress-45--url'), value('webAddress-46--url')]).toEqual([profile.website, '']);
    expect(result.blocks).toMatchObject({ experience: 2, education: 1, addExperience: true });
  });

  it('sees "I currently work here" in each block as a box of its own', () => {
    const boxes = scan(document).filter((f) => f.label === 'I currently work here');
    expect(boxes.map((f) => f.kind)).toEqual(['checkbox', 'checkbox']);
  });
});

describe('Workday, "Application Questions"', () => {
  const location = { hostname: 'acme.wd5.myworkdayjobs.com', pathname: '/x' };
  const shown = () => [...document.querySelectorAll('button')].map((b) => b.textContent);

  beforeEach(() => {
    load('workday-questions.html');
    for (const button of document.querySelectorAll('button')) {
      button.addEventListener('click', () => {
        document.querySelector('#list')?.remove();
        document.body.insertAdjacentHTML('beforeend', '<ul id="list" role="listbox"></ul>');
        for (const text of ['Select One', 'Yes', 'No']) {
          const option = Object.assign(document.createElement('li'), { role: 'option', textContent: text });
          option.setAttribute('role', 'option');
          option.addEventListener('click', () => {
            button.textContent = text;
            button.setAttribute('aria-label', ` ${text} Required`);
            document.querySelector('#list')!.remove();
          });
          document.querySelector('#list')!.append(option);
        }
      });
    }
  });

  it('reads the question from above the button, before and after it is answered', async () => {
    const labels = () => scan(document).map((f) => f.label);
    const before = labels();
    expect(before[0]).toBe('Are you legally authorized to work in the country where this position is located?*');
    expect(before[2]).toBe('Are you willing to relocate?*');
    await fillPage(
      document,
      { ...profile, willingToRelocate: 'yes' },
      { location, job: { countries: ['DE'] } as never },
    );
    expect(shown()).toEqual(['Yes', 'No', 'Yes']);
    expect(labels()).toEqual(before);
  });

  it('leaves the permit questions open when nobody says which country the job is in', async () => {
    await fillPage(document, { ...profile, willingToRelocate: 'yes' }, { location });
    expect(shown()).toEqual(['Select One', 'Select One', 'Yes']);
  });

  it('leaves the permit questions open for a job in another country', async () => {
    await fillPage(
      document,
      { ...profile, willingToRelocate: 'yes' },
      { location, job: { countries: ['IL'] } as never },
    );
    expect(shown()).toEqual(['Select One', 'Select One', 'Yes']);
  });
});
