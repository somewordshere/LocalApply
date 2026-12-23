import { readFileSync } from 'node:fs';
import { pickOption } from '../../src/engine/text';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { pickAdapter } from '../../src/adapters';
import { startSteps, stepsHost, stopSteps } from '../../src/core/fill';
import { fillPage, hasApplicationForm, undoLastFill } from '../../src/engine';
import { readJob } from '../../src/engine/job';
import { matchField } from '../../src/engine/match';
import { rangeWith } from '../../src/engine/ranges';
import { scan } from '../../src/engine/scan';
import { stopKeeping } from '../../src/engine/stay';
import { emptyProfile, isProfileExport } from '../../src/profile/schema';
import { nowhere, profile, value } from './helpers';

vi.mock('wxt/browser', () => ({ browser: fakeBrowser }));

const fill = (person = profile, options = {}) => fillPage(document, person, { location: nowhere, ...options });
const labelled = (label: string, control = '<input id="q" />') => {
  document.body.innerHTML = `<label for="q">${label}</label>${control}`;
  return scan(document)[0];
};
const key = (label: string, control?: string) => matchField(labelled(label, control));
const YES_NO = '<select id="q"><option value="">-</option><option>Yes</option><option>No</option></select>';
const page = (title: string, body = '', site = '') => {
  document.head.innerHTML = site ? `<meta property="og:site_name" content="${site}">` : '';
  document.title = title;
  document.body.innerHTML = body;
};
/** A list that appears while its box is used, as custom dropdowns do; a click puts the option's text in the box. */
function searchable(options: string[], optionMarkup: (text: string) => string) {
  const box = document.getElementById('q') as HTMLInputElement;
  const list = document.createElement('div');
  list.className = 'dropdown-results';
  document.body.append(list);
  const typed: string[] = [];
  box.addEventListener('input', () => {
    typed.push(box.value);
    const shown = options.filter((o) => o.toLowerCase().startsWith(box.value.split(',')[0].toLowerCase()));
    list.innerHTML = box.value ? shown.map(optionMarkup).join('') : '';
    for (const option of list.children) option.addEventListener('click', () => (box.value = option.textContent!));
  });
  return typed;
}

afterEach(() => {
  stopKeeping();
  vi.useRealTimers();
});

// What real postings on Greenhouse, Lever, Ashby, Workable, Recruitee and Personio showed (docs/debug-plan.md).
describe('live forms: questions', () => {
  it('leaves permit questions about another country to the applicant', async () => {
    const person = { ...profile, country: 'Germany', workAuthorized: 'yes' as const, needsSponsorship: 'no' as const };
    const answerTo = async (label: string, who = person) => {
      labelled(label, YES_NO);
      const result = await fill(who);
      return value('q') || (result.unmatched.length ? 'open' : 'nothing');
    };
    for (const label of [
      'Are you legally authorized to work in the United States?',
      'Are you authorized to work in the U.S.?',
      'Do you have the right to work in the UK?',
      'Will you require visa sponsorship to work in Canada?',
      'Haben Sie eine Arbeitserlaubnis für die Schweiz?',
      'Avez-vous une autorisation de travail aux États-Unis ?',
      'Czy posiadasz pozwolenie na pracę w Polsce?',
    ])
      expect(await answerTo(label), label).toBe('open');
    for (const label of [
      'Are you legally authorized to work in Germany?',
      'Are you authorized to work in the EU?',
      'Are you authorized to work in the United States or Germany?',
    ])
      expect(await answerTo(label), label).toBe('Yes');
    expect(await answerTo('Do you need us to sponsor your visa?')).toBe('No');
    expect(await answerTo('Are you authorized to work in the EU?', { ...person, country: 'USA' })).toBe('open');
    expect(await answerTo('Are you authorized to work in the United States?', { ...person, country: 'USA' })).toBe(
      'Yes',
    );
    expect(await answerTo('Are you authorized to work in the United States?', { ...person, country: '' })).toBe('Yes');
  });

  it('takes needing help with a work permit for needing sponsorship', () => {
    for (const label of [
      'Will you now or in the future require our support with your work authorization?',
      'Do you need a work permit?',
      'Benötigen Sie eine Arbeitserlaubnis?',
      'Avez-vous besoin d’un permis de travail ?',
      '¿Necesita permiso de trabajo?',
      'Ha bisogno di un permesso di lavoro?',
      'Heeft u een werkvergunning nodig?',
      'Precisa de autorização de trabalho?',
      'Czy potrzebujesz pozwolenia na pracę?',
    ]) {
      expect(key(label, YES_NO), label).toBe('needsSponsorship');
    }
    for (const label of ['Do you have a valid work permit?', 'Haben Sie eine Arbeitserlaubnis?']) {
      expect(key(label, YES_NO), label).toBe('workAuthorized');
    }
  });

  it('leaves the pronunciation of the name open, and knows where someone lives', () => {
    expect(key('Name Pronunciation | How do you pronounce your name?')).toBeNull();
    expect(key('Where do you live?')).toBe('location');
    expect(key('What is your current city and country of residence?')).toBe('location');
  });

  it('does not tick "Company website" as the source because the profile has a website', async () => {
    document.body.innerHTML = `<fieldset><legend>Website or other source</legend>
      <label><input type="checkbox" name="s" value="a" /> Website</label>
      <label><input type="checkbox" name="s" value="b" /> Friend</label></fieldset>`;
    await fill();
    expect(document.querySelectorAll(':checked')).toHaveLength(0);
  });

  it('answers yes/no questions made of two buttons, and leaves an answered one alone', async () => {
    document.body.innerHTML = `
      <form><label for="u1">Will you require visa sponsorship?</label>
      <div role="group"><button type="button" aria-pressed="false">Yes</button><button type="button" aria-pressed="false">No</button>
        <input type="checkbox" tabindex="-1" name="u1" /></div>
      <label for="u2">Do you agree to our terms?</label>
      <div role="group"><button type="button" aria-pressed="false">Yes</button><button type="button" aria-pressed="false">No</button>
        <input type="checkbox" tabindex="-1" name="u2" /></div></form>`;
    const buttons = [...document.querySelectorAll('button')];
    for (const b of buttons) {
      // Page code marks the pressed button a moment later.
      b.addEventListener('click', () =>
        setTimeout(() => {
          for (const other of b.parentElement!.querySelectorAll('button'))
            other.setAttribute('aria-pressed', String(other === b));
        }, 20),
      );
    }
    const pressed = () => buttons.map((b) => b.getAttribute('aria-pressed') === 'true');
    const result = await fill();
    expect(result.filled.map((f) => f.key)).toEqual(['needsSponsorship']);
    expect(pressed()).toEqual([false, true, false, false]);
    expect((await fill()).skipped).toBe(1);
    // Two buttons can't be put back to "nothing chosen": say so rather than claim it.
    await fill({ ...profile, needsSponsorship: 'yes' }, { overwrite: true });
    expect(undoLastFill(document)).toMatchObject({ restored: 1, manual: [] });
  });

  it('picks the statement a veteran question offers', async () => {
    const options = [
      'I identify as one or more of the classifications of a protected veteran',
      'I am not a protected veteran',
      "I don't wish to answer",
    ];
    labelled(
      'Veteran status',
      `<select id="q"><option value="">-</option>${options.map((o) => `<option>${o}</option>`)}</select>`,
    );
    await fill({ ...profile, veteran: 'no' });
    expect(value('q')).toBe(options[1]);
    await fill({ ...profile, veteran: 'yes' }, { overwrite: true });
    expect(value('q')).toBe(options[0]);
  });

  it('chooses the range the years of experience fall into, never a position in the list', async () => {
    const options = ['0-1 years', '2-4 years', '5-7 years', '8-10 years', '10+ years'];
    const list = options.map((text, i) => `<option value="${i + 1}">${text}</option>`).join('');
    for (const [years, wanted] of [
      ['1', '0-1 years'],
      ['3', '2-4 years'],
      ['5', '5-7 years'],
      ['12', '10+ years'],
    ]) {
      labelled('Years of professional experience', `<select id="q"><option value="">-</option>${list}</select>`);
      await fill({ ...profile, yearsOfExperience: years });
      expect((document.getElementById('q') as HTMLSelectElement).selectedOptions[0].text, years).toBe(wanted);
    }
    expect(rangeWith(['Less than 2 years', 'More than 2 years'], '3')).toBe('More than 2 years');
    expect(rangeWith(['Yes', 'No'], '3')).toBeUndefined();
  });

  it('uses a saved answer when the profile has nothing for a recognised question', async () => {
    labelled('What are your salary expectations?');
    const customAnswers = [{ id: '1', keywords: 'salary', answer: 'Negotiable' }];
    const result = await fill({ ...profile, salaryAmount: '', customAnswers });
    expect([value('q'), result.missing, result.usedAnswers]).toEqual(['Negotiable', [], ['1']]);
  });
});

describe('live forms: places and phone numbers', () => {
  it('picks the applicant’s town from a list of places, never its namesake elsewhere', async () => {
    const markup = (text: string) => `<div role="option">${text}</div>`;
    labelled('Location (City)', '<input id="q" role="combobox" />');
    const typed = searchable(['Berlin, CT, USA', 'Berlin, Berlin, Germany'], markup);
    await fill();
    expect(value('q')).toBe('Berlin, Berlin, Germany');
    expect(typed[0]).toBe('Berlin, Germany');

    labelled('Location (City)', '<input id="q" role="combobox" />');
    searchable(['Berlin, CT, USA', 'Berlin, MD, USA'], markup);
    const result = await fill();
    expect([value('q'), result.unmatched.map((u) => u.label)]).toEqual(['', ['Location (City)']]);
  }, 15000);

  it('chooses from the list Lever shows under its location box', async () => {
    document.body.innerHTML =
      '<form id="application-form"><label for="q">Current location</label><input id="q" name="location" /></form>';
    searchable(['Berlin, CT, USA', 'Berlin, DEU'], (text) => `<div class="dropdown-location">${text}</div>`);
    const result = await fill(profile, { location: { hostname: 'jobs.lever.co', pathname: '/acme/1/apply' } });
    expect([result.adapter, value('q')]).toEqual(['Lever', 'Berlin, DEU']);
  });

  it('opens lists that need a moment after focus, and searches lists that listen to keys', async () => {
    labelled('Location', '<input id="q" role="combobox" aria-expanded="false" />');
    const box = document.getElementById('q') as HTMLInputElement;
    const list = document.createElement('div');
    document.body.append(list);
    let focused = false;
    let open = false;
    // React applies the new state after the event, so a press in the same moment still finds the box without focus.
    box.addEventListener('focus', () => setTimeout(() => (focused = true)));
    box.addEventListener('mousedown', () => (open = focused));
    box.addEventListener('keyup', () => {
      list.innerHTML = open ? '<div role="option">Berlin, Germany</div>' : '';
      list.firstElementChild?.addEventListener('click', () => (box.value = 'chosen'));
    });
    await fill();
    expect(value('q')).toBe('chosen');
  });

  it('recognises Lever although its form has the id Greenhouse uses', () => {
    document.body.innerHTML = '<form id="application-form"></form>';
    expect(pickAdapter({ hostname: 'jobs.lever.co', pathname: '/' }, document)?.name).toBe('Lever');
    expect(pickAdapter(nowhere, document)?.name).toBe('Greenhouse');
  });

  const PICKER = (options: string[]) => `
    <label for="c">Country code</label><select id="c"><option value="">-</option>${options.map((o) => `<option>${o}</option>`)}</select>
    <label for="p">Phone</label><input id="p" />`;

  it('writes the full number when the country picker has no entry for it, and then leaves the picker be', async () => {
    document.body.innerHTML = PICKER(['Austria (+43)', 'Poland (+48)']);
    const result = await fill();
    expect([value('p'), result.unmatched]).toEqual(['+49 151 2345678', []]);
    document.body.innerHTML = PICKER(['Austria (+43)', 'Germany (+49)']);
    await fill();
    expect([value('c'), value('p')]).toEqual(['Germany (+49)', '151 2345678']);
  });

  it('tells countries with one calling code apart', async () => {
    const options = ['Canada (+1)', 'Guernsey (+44)', 'United Kingdom (+44)', 'United States (+1)'];
    document.body.innerHTML = PICKER(options);
    await fill({ ...profile, phoneCountryCode: '+44', country: 'United Kingdom' });
    expect(value('c')).toBe('United Kingdom (+44)');
    document.body.innerHTML = PICKER(options);
    await fill({ ...profile, phoneCountryCode: '+1', country: 'USA' });
    expect(value('c')).toBe('United States (+1)');
  });

  it('changes a preselected phone country, but not one beside a number already there', async () => {
    document.body.innerHTML = PICKER(['Germany (+49)', 'United States (+1)']);
    (document.getElementById('c') as HTMLSelectElement).selectedIndex = 2;
    await fill();
    expect([value('c'), value('p')]).toEqual(['Germany (+49)', '151 2345678']);
    (document.getElementById('c') as HTMLSelectElement).selectedIndex = 2;
    await fill();
    expect(value('c')).toBe('United States (+1)');
  });
});

describe('live forms: the posting', () => {
  it('reads employer and job from the titles of Lever, Workable and Personio', () => {
    page('Mistral - Administrative Business Partner', '<h2>Administrative Business Partner</h2>');
    expect(readJob(document)).toEqual({ position: 'Administrative Business Partner', company: 'Mistral' });
    page('Cloud Engineer - EMEA Remote - Hugging Face - Application', '<h1>Cloud Engineer - EMEA Remote</h1>');
    expect(readJob(document)).toEqual({ position: 'Cloud Engineer - EMEA Remote', company: 'Hugging Face' });
    const job = 'Account Executive - Small Business DACH (d/f/m)';
    page(`${job} | Jobs bei Weber Sensorik`, `<h1>${job}</h1>`);
    expect(readJob(document)).toEqual({ position: job, company: 'Weber Sensorik' });
    page(`${job} | Jobs bei`, `<h1>${job}</h1>`);
    expect(readJob(document)).toEqual({ position: job, company: undefined });
    page('Product Designer @ Linear', '<h1>Product Designer</h1>');
    expect(readJob(document)).toEqual({ position: 'Product Designer', company: 'Linear' });
    page('Acme Careers - QA Engineer', '<h1>QA Engineer</h1>');
    expect(readJob(document).company).toBe('Acme');
  });

  it('tells the job from the employer when the address names either', () => {
    const { jsdom } = globalThis as unknown as { jsdom: { reconfigure(options: { url: string }): void } };
    const before = document.location.href;
    const read = (url: string, title: string, heading: string) => {
      jsdom.reconfigure({ url });
      page(title, `<h1>${heading}</h1>`);
      const { company, position } = readJob(document);
      return [company, position];
    };
    try {
      const expected = ['Brightwave Health', 'Test Automation Engineer'];
      const title = 'Test Automation Engineer · Brightwave Health';
      for (const url of [
        'https://jobs.brightwave-health.example/test-automation-engineer',
        'https://brightwave.example/test-automation-engineer/apply',
        'https://jobs.lever.co/brightwavehealth/1234/apply',
      ])
        expect(read(url, title, 'Test Automation Engineer'), url).toEqual(expected);
      // A board's page whose heading is the employer.
      expect(
        read('https://jobs.lever.co/brightwavehealth/1', 'Brightwave Health - Test Automation Engineer', expected[0]),
      ).toEqual(expected);
    } finally {
      jsdom.reconfigure({ url: before });
    }
  });

  it('does not take a heading with the employer’s name for the job', () => {
    page('Acme - QA Engineer', '<h1>Acme</h1><h2>QA Engineer</h2>', 'Acme');
    expect(readJob(document)).toEqual({ position: 'QA Engineer', company: 'Acme' });
  });
});

describe('live forms: page code that starts late', () => {
  it('puts text back that the page wiped, but not what the applicant emptied', async () => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<label for="a">First name</label><input id="a" /><label for="b">City</label><input id="b" />';
    await fill(profile, { startingUp: true });
    const [first, city] = ['a', 'b'].map((id) => document.getElementById(id) as HTMLInputElement);
    first.value = '';
    await vi.advanceTimersByTimeAsync(5000);
    expect([first.value, city.value]).toEqual(['Max', 'Berlin']);
    city.value = '';
    await vi.advanceTimersByTimeAsync(10000);
    expect(city.value).toBe('');
  });

  it('puts back what a slow page wipes while the fill is still going', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<label for="a">First name</label><input id="a" /><label for="b">City</label><input id="b" />
      <label id="l">Country</label><button type="button" id="c" role="combobox" aria-labelledby="l">Select</button>`;
    const [first, city] = ['a', 'b'].map((id) => document.getElementById(id) as HTMLInputElement);
    // The dropdown never opens, so the fill is still waiting for it when the page's own code takes over.
    const filling = fill(profile, { startingUp: true });
    await vi.advanceTimersByTimeAsync(100);
    expect([first.value, city.value]).toEqual(['Max', 'Berlin']);
    first.value = '';
    city.value = '';
    await vi.advanceTimersByTimeAsync(20000);
    await filling;
    await vi.advanceTimersByTimeAsync(5000);
    expect([first.value, city.value]).toEqual(['Max', 'Berlin']);
  });

  it('says so when the page draws its form anew in the middle of a fill, instead of going on with the old one', async () => {
    vi.useFakeTimers();
    const form = `<label for="a">First name</label><input id="a" />
      <label id="l">Country</label><button type="button" role="combobox" aria-labelledby="l">Select</button>
      <label id="m">Gender</label><button type="button" role="combobox" aria-labelledby="m">Select</button>`;
    document.body.innerHTML = form;
    const filling = fill({ ...profile, gender: 'male' }, { startingUp: true });
    await vi.advanceTimersByTimeAsync(300);
    document.body.innerHTML = form;
    await vi.advanceTimersByTimeAsync(200);
    expect(await filling).toMatchObject({ replaced: true });
    // One box drawn anew is not the whole form.
    document.body.innerHTML = `<div id="part"><label for="b">City</label><input id="b" /></div>${form}`;
    const second = fill(profile, { startingUp: true });
    await vi.advanceTimersByTimeAsync(300);
    document.getElementById('part')!.innerHTML = '<label for="b">City</label><input id="b" />';
    await vi.advanceTimersByTimeAsync(20000);
    expect((await second).replaced).toBeUndefined();
    expect(value('a')).toBe('Max');
  });

  it('stops putting text back once the fill is undone', async () => {
    vi.useFakeTimers();
    labelled('First name');
    await fill(profile, { startingUp: true });
    stopKeeping();
    undoLastFill(document);
    await vi.advanceTimersByTimeAsync(5000);
    expect(value('q')).toBe('');
  });

  it('undoes a question that appeared because of an answer together with the rest', async () => {
    document.body.innerHTML = '<label for="a">First name</label><input id="a" /><div id="more"></div>';
    await fill();
    document.getElementById('more')!.innerHTML = '<label for="b">City</label><input id="b" />';
    await fill(profile, { only: new Set([document.getElementById('b')!]) });
    expect([value('a'), value('b')]).toEqual(['Max', 'Berlin']);
    expect(undoLastFill(document).restored).toBe(2);
    expect([value('a'), value('b')]).toEqual(['', '']);
  });
});

describe('around the form', () => {
  it('forgets after half an hour that a tab was filling an application', async () => {
    fakeBrowser.reset();
    const start = Date.UTC(2026, 11, 22, 10);
    await startSteps(7, 'jobs.example.com', start);
    expect(await stepsHost(7, start + 29 * 60_000)).toBe('jobs.example.com');
    expect(await stepsHost(7, start + 31 * 60_000)).toBeUndefined();
    await stopSteps(7);
    expect(await stepsHost(7, start)).toBeUndefined();
  });

  it('takes only an exported profile for one, so another file can’t wipe it', () => {
    expect(isProfileExport(JSON.parse(JSON.stringify(emptyProfile)))).toBe(true);
    expect(isProfileExport({ firstName: 'Max', lastName: 'M', email: '', city: '', country: '' })).toBe(true);
    for (const other of [{}, [], null, 'text', { name: 'package', version: '1.0.0' }]) {
      expect(isProfileExport(other)).toBe(false);
    }
  });
});

describe('frames of other sites', () => {
  const CHAT = `<form><label for="n">Name</label><input id="n" autocomplete="name" /><label for="e">Email</label><input id="e" type="email" />
    <label for="p">Phone</label><input id="p" type="tel" /></form>`;
  const got = () => ['n', 'e', 'p'].map(value).filter(Boolean).length;

  it('stay empty beside an application, or when they ask for little', async () => {
    document.body.innerHTML = CHAT;
    const result = await fill(profile, { embedded: { besideForm: true } });
    expect([got(), result.total]).toEqual([0, 0]);
    document.body.innerHTML = '<label for="e">Email</label><input id="e" type="email" />';
    await fill(profile, { embedded: { besideForm: false } });
    expect(value('e')).toBe('');
  });

  it('are filled when they hold the application', async () => {
    document.body.innerHTML = CHAT;
    await fill(profile, { embedded: { besideForm: false } });
    expect(got()).toBe(3);
    document.body.innerHTML = `<label for="e">Email</label><input id="e" type="email" />
      <label for="n">Notice period</label><input id="n" />`;
    await fill(profile, { embedded: { besideForm: true } });
    expect(value('e')).toBe(profile.email);
  });

  it('are told apart by what only an application asks for', () => {
    document.body.innerHTML = CHAT;
    expect(hasApplicationForm(document, nowhere)).toBe(false);
    document.body.innerHTML = `${CHAT}<label for="cv">CV</label><input id="cv" type="file" />`;
    expect(hasApplicationForm(document, nowhere)).toBe(true);
  });
});

describe('a page still starting up', () => {
  /** A custom dropdown whose page code starts late. */
  const lateList = (after: number) => {
    document.body.innerHTML = `<label id="l">Country</label>
      <button type="button" id="q" role="combobox" aria-labelledby="l" aria-controls="list">Select</button><div id="list"></div>`;
    const button = document.getElementById('q')!;
    setTimeout(
      () =>
        button.addEventListener('click', () => {
          document.getElementById('list')!.innerHTML = '<div role="option">Germany</div>';
          document.querySelector('[role="option"]')!.addEventListener('click', () => (button.textContent = 'Germany'));
        }),
      after,
    );
    return button;
  };
  const filling = async (options: object) => {
    const run = fill({ ...profile, country: 'Germany' }, options);
    await vi.advanceTimersByTimeAsync(12000);
    return run;
  };

  it('gets a second try at lists that didn’t open', async () => {
    vi.useFakeTimers();
    const button = lateList(1800);
    const result = await filling({ startingUp: true });
    expect(button.textContent).toBe('Germany');
    expect([result.filled.length, result.unmatched.length, result.fields!.length]).toEqual([1, 0, 1]);
  });

  it('tries once only when the page had long started, or the list stays shut', async () => {
    vi.useFakeTimers();
    let button = lateList(1800);
    expect((await filling({})).unmatched).toHaveLength(1);
    expect(button.textContent).toBe('Select');
    button = lateList(60000);
    expect((await filling({ startingUp: true })).unmatched).toHaveLength(1);
    expect(button.textContent).toBe('Select');
  });

  it('puts back choices the page threw away, but not the applicant’s own', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<label for="c">Country</label><select id="c"><option value="">-</option><option>Germany</option><option>France</option></select>
      <fieldset><legend>Do you have a work permit?</legend><label><input type="radio" name="w" value="y" />Yes</label><label><input type="radio" name="w" value="n" />No</label></fieldset>`;
    const person = { ...profile, country: 'Germany', workAuthorized: 'yes' as const };
    await fill(person, { startingUp: true });
    const list = document.getElementById('c') as HTMLSelectElement;
    const yes = document.querySelector<HTMLInputElement>('[value="y"]')!;
    expect([list.value, yes.checked]).toEqual(['Germany', true]);
    list.selectedIndex = 0;
    yes.checked = false;
    await vi.advanceTimersByTimeAsync(500);
    expect([list.value, yes.checked]).toEqual(['Germany', true]);
    // Another choice is somebody's choice; a list without the option has changed on purpose.
    list.value = 'France';
    yes.checked = false;
    document.querySelector<HTMLInputElement>('[value="n"]')!.checked = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect([list.value, yes.checked]).toEqual(['France', false]);
  });
});

describe('systems tried live in December 2026', () => {
  it('tells radio buttons apart that are all named after their question (LinkedIn)', async () => {
    document.body.innerHTML = readFileSync('tests/fixtures/linkedin-dialog.html', 'utf8');
    document.querySelector('dialog')!.setAttribute('open', '');
    const radios = scan(document).filter((f) => f.kind === 'radio');
    expect(radios.map((f) => [f.label, f.options.map((o) => o.text)])).toEqual([
      ['Are you legally authorized to work in Germany?', ['Yes', 'No']],
      ['Are you comfortable working in an onsite setting?', ['Yes', 'No']],
    ]);
    await fill({ ...profile, country: 'Germany', workAuthorized: 'yes' });
    expect([...document.querySelectorAll('input:checked')].map((el) => el.id)).toEqual(['authYes']);
  });

  it('does not take what the page calls itself for the employer (softgarden, rexx, Umantis)', () => {
    const job = 'Key Account Manager (m/w/d)';
    page(
      `Bewerbungsformular – ${job}`,
      `<h1>${job}</h1>`,
      'Karriereseite und Stellenangebote – softgarden e-recruiting GmbH',
    );
    expect(readJob(document)).toMatchObject({ company: 'softgarden e-recruiting GmbH', position: job });
    page(`Application form – ${job}`, `<h1>${job}</h1>`);
    expect(readJob(document).company).toBeUndefined();
    page(`Stellenangebot ${job} bei JobPortal Muster & Sohn`, `<h1>${job}</h1>`);
    expect(readJob(document).company).toBe('Muster & Sohn');
    page('Pflegefachkraft - Bewerbung | Vivantes Bewerberportal');
    expect(readJob(document)).toMatchObject({ company: 'Vivantes', position: 'Pflegefachkraft' });
    document.head.innerHTML = '';
  });

  it('leaves the academic title alone (Umantis)', async () => {
    labelled('Titel vor Name', '<input id="q" autocomplete="honorific-prefix" />');
    await fill();
    expect(value('q')).toBe('');
    expect(key('Anrede')).toBe('salutation');
    expect(key('Bewerbungsschreiben', '<input id="q" type="file" />')).toBe('coverLetterFile');
  });

  it('finds the choices of a dropdown that points at itself instead of its list (select2 on d.vinci)', async () => {
    document.body.innerHTML = `<label id="l">Anrede</label>
      <span id="q" role="combobox" tabindex="0" aria-labelledby="l" aria-controls="shown" aria-owns="shown" aria-expanded="false"><span id="shown">Bitte wählen</span></span>
      <ul role="listbox" id="results"></ul>`;
    const shown = document.getElementById('shown')!;
    document.getElementById('q')!.addEventListener('mousedown', () => {
      const list = document.getElementById('results')!;
      list.innerHTML = '<li role="option">Bitte wählen</li><li role="option">Herr</li><li role="option">Frau</li>';
      for (const option of list.children)
        option.addEventListener('mouseup', () => (shown.textContent = option.textContent));
    });
    await fill();
    expect(shown.textContent).toBe('Herr');
  });

  it('chooses the range of years in a custom dropdown (rexx)', async () => {
    labelled('Berufserfahrung', '<input id="q" role="combobox" aria-expanded="true" />');
    const box = document.getElementById('q') as HTMLInputElement;
    const list = document.createElement('div');
    list.innerHTML = ['Keine', '1-2 Jahre', '3-5 Jahre', '6-10 Jahren', '>10 Jahre']
      .map((o) => `<div role="option">${o}</div>`)
      .join('');
    document.body.append(list);
    for (const option of list.children) option.addEventListener('click', () => (box.value = option.textContent!));
    await fill({ ...profile, yearsOfExperience: '8' });
    expect(box.value).toBe('6-10 Jahren');
  });

  describe('an upload the page sends off at once (rexx)', () => {
    const cv = { name: 'cv.pdf', type: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERg==' };
    /** An upload that empties itself, with the file's name showing up beside it after a moment, or never. */
    const uploader = (shows: boolean) => {
      vi.stubGlobal(
        'DataTransfer',
        class {
          files: File[] = [];
          items = { add: (file: File) => this.files.push(file) };
        },
      );
      document.body.innerHTML =
        '<form><label for="f">Lebenslauf</label><input id="f" type="file" /><span id="s">Datei hochladen</span></form>';
      const input = document.getElementById('f') as HTMLInputElement;
      let files: File[] = [];
      Object.defineProperty(input, 'files', { get: () => files, set: (list: File[]) => (files = list) });
      input.addEventListener('change', () => {
        files = [];
        if (shows) setTimeout(() => (document.getElementById('s')!.textContent = 'cv.pdf'), 800);
      });
    };
    const attach = async () => {
      const run = fill({ ...profile, cv });
      await vi.advanceTimersByTimeAsync(6000);
      return run;
    };
    afterEach(() => vi.unstubAllGlobals());

    it('counts once the page shows the file, and undo says it has to be removed by hand', async () => {
      vi.useFakeTimers();
      uploader(true);
      expect((await attach()).filled.map((f) => f.key)).toEqual(['cv']);
      expect(undoLastFill(document)).toEqual({ restored: 0, manual: [{ label: 'Lebenslauf' }] });
    });

    it('is not handed in twice when Fill is pressed again (Workday)', async () => {
      vi.useFakeTimers();
      uploader(true);
      await attach();
      const sent = vi.fn();
      document.getElementById('f')!.addEventListener('change', sent);
      expect(await attach()).toMatchObject({ filled: [], skipped: 1 });
      expect(sent).not.toHaveBeenCalled();
    });

    it('is reported when the page never shows it', async () => {
      vi.useFakeTimers();
      uploader(false);
      expect((await attach()).unmatched).toHaveLength(1);
    });
  });

  it('leaves alone the upload that reads a CV over the answers (rexx)', () => {
    document.body.innerHTML =
      '<div id="btn_cvparser"><label for="q">Upload Lebenslauf</label><input id="q" type="file" name="cv_lebenslauf" /></div>';
    const adapter = pickAdapter({ hostname: 'acme.rexx-systems.com', pathname: '/x-de-f1.html' }, document);
    expect(matchField(scan(document)[0], adapter!.hints)).toBeNull();
  });
});

describe('option names', () => {
  it('finds a name however it is capitalised', () => {
    const options = ['Indeed', 'Linkedin Jobs', 'Github'].map((text) => ({ text, ref: text }));
    expect(pickOption(options, ['LinkedIn'])).toBe('Linkedin Jobs');
    expect(pickOption(options, ['GitHub'])).toBe('Github');
    expect(pickOption(options, ['StepStone'])).toBeUndefined();
  });
});
