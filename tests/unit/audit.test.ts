import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { loadLog, recordApplication } from '../../src/core/applications';
import { fillPage } from '../../src/engine';
import { fillPlaceholders, readJob, withPlaceholders } from '../../src/engine/job';
import { learnFrom } from '../../src/engine/learn';
import { matchField } from '../../src/engine/match';
import { scan } from '../../src/engine/scan';
import { snapshot } from '../../src/engine/snapshot';
import { emptyWork, type Profile } from '../../src/profile/schema';
import { nowhere, profile, value } from './helpers';

vi.mock('wxt/browser', () => ({ browser: fakeBrowser }));

const fill = (person: Profile = profile, options = {}) => fillPage(document, person, { location: nowhere, ...options });
const keys = () => scan(document).map((f) => matchField(f));
/** One labelled text box per label, with ids t0, t1, … */
const boxes = (...labels: string[]) => {
  document.body.innerHTML = labels
    .map((l, i) => `<div><label for="t${i}">${l}</label><input id="t${i}" /></div>`)
    .join('');
};
const yesNo = (id: string, label: string) =>
  `<div><label for="${id}">${label}</label><select id="${id}"><option value="">Select</option><option>Yes</option><option>No</option></select></div>`;

// Found in the 0.10.3 audit (docs/debug-plan.md), each reproduced before it was fixed.
describe('audit: answers that would have been wrong', () => {
  it('answers "authorized to work without sponsorship" as an authorisation question', async () => {
    document.body.innerHTML = [
      yesNo('a', 'Are you legally authorized to work in the US without visa sponsorship?'),
      yesNo('b', 'Will you now or in the future require sponsorship?'),
    ].join('');
    const inTheUS = { ...profile, country: 'United States', workAuthorized: 'yes' as const };
    await fill({ ...inTheUS, needsSponsorship: 'no' });
    expect([value('a'), value('b')]).toEqual(['Yes', 'No']);
    document.querySelectorAll('select').forEach((s) => (s.selectedIndex = 0));
    await fill({ ...inTheUS, needsSponsorship: 'yes' });
    expect([value('a'), value('b')]).toEqual(['No', 'Yes']);
  });

  it('does not claim the total years of experience for one skill', () => {
    boxes(
      'How many years of experience do you have with Python?',
      'Years of Java experience',
      'Wie viele Jahre Erfahrung haben Sie mit SAP?',
      'Years of professional experience',
      'How many years of experience do you have?',
      'Berufserfahrung in Jahren',
    );
    expect(keys()).toEqual([null, null, null, 'yearsOfExperience', 'yearsOfExperience', 'yearsOfExperience']);
  });

  it('does not take the need for relocation help for willingness to relocate', () => {
    document.body.innerHTML = [
      yesNo('a', 'Do you need relocation assistance?'),
      yesNo('b', 'Are you willing to relocate?'),
    ].join('');
    expect(keys()).toEqual([null, 'willingToRelocate']);
  });

  it('does not put a detail into a question that merely contains its word', () => {
    boxes(
      'Please state your reason for applying',
      'How would you address a difficult client?',
      'What was your major achievement?',
      'To what degree are you familiar with Excel?',
      'Applied via',
      'Phone extension',
      'Gender pronouns',
      'Portfolio password',
      'Have you worked for this company before?',
      'Do you have the right to work in this country?',
    );
    expect(keys()).toEqual(Array(10).fill(null));
  });

  it('does not put the applicant into the name of a school or employer', () => {
    boxes(
      "Nom de l'école",
      "Nom de l'employeur",
      'Nombre de la universidad',
      'Nome della scuola',
      'Nombre del empleador',
    );
    for (const key of keys()) expect(['firstName', 'lastName', 'fullName']).not.toContain(key);
  });

  it('reads thousands separators, decimals and "k" in a salary', async () => {
    for (const [typed, wanted] of [
      ['65.000,00 €', '65000'],
      ['65,000.50', '65000'],
      ['65k', '65000'],
      ['65 000', '65000'],
      ['4.500', '4500'],
    ]) {
      document.body.innerHTML = '<label for="s">Expected salary</label><input id="s" type="number" />';
      await fill({ ...profile, salaryAmount: typed });
      expect(value('s'), typed).toBe(wanted);
    }
  });

  it('drops the leading 0 of a number written behind its country code', async () => {
    boxes('Phone');
    await fill({ ...profile, phoneNumber: '0151 2345678' });
    expect(value('t0')).toBe('+49 151 2345678');
    boxes('Telefono');
    await fill({ ...profile, phoneCountryCode: '+39', phoneNumber: '06 698 1234' });
    expect(value('t0')).toBe('+39 06 698 1234');
  });

  it('never cuts a value short to fit a box', async () => {
    document.body.innerHTML = `
      <label for="p">Phone</label><input id="p" maxlength="12" />
      <label for="c">Country</label><input id="c" maxlength="2" />
      <label for="l">Cover letter</label><textarea id="l" maxlength="10"></textarea>`;
    const result = await fill();
    expect(value('p')).toBe('');
    expect(value('c')).toBe('DE');
    expect(value('l')).toBe('');
    expect(result.unmatched.map((u) => u.label)).toEqual(['Phone', 'Cover letter']);
  });

  it('chooses the phone country by the code, not by where the applicant lives', async () => {
    document.body.innerHTML = `
      <label for="c">Phone country code</label>
      <select id="c"><option value="">Select</option><option value="DE">Germany</option><option value="PL">Poland</option></select>
      <label for="p">Phone</label><input id="p" />`;
    await fill({ ...profile, phoneCountryCode: '+48', country: 'Germany' });
    expect(value('c')).toBe('PL');
  });

  it('finds countries beyond the common ones in any of the eight languages', async () => {
    document.body.innerHTML = `
      <label for="c">Land</label>
      <select id="c"><option value="">Bitte wählen</option><option>Indien</option><option>Rumänien</option></select>`;
    await fill({ ...profile, country: 'Romania' });
    expect(value('c')).toBe('Rumänien');
  });

  it('gives a job block the first job when the form also asks for the current employer', async () => {
    boxes('Current company', 'Company', 'Company');
    const experience = ['One', 'Two'].map((employer, i) => ({ ...emptyWork(`w${i}`), employer }));
    await fill({ ...profile, experience });
    expect(['t0', 't1', 't2'].map(value)).toEqual(['One', 'One', 'Two']);
  });
});

describe('audit: what gets touched', () => {
  it('never attaches the CV to a photo or an upload that names another document', async () => {
    document.body.innerHTML = '<label for="f">Profile photo</label><input type="file" id="f" accept="image/*" />';
    expect((await fill()).missing).toEqual([]);
    document.body.innerHTML = '<label for="f">Certificates</label><input type="file" id="f" />';
    expect((await fill()).missing).toEqual([]);
    document.body.innerHTML = '<input type="file" id="f" />';
    expect((await fill()).missing.map((m) => m.key)).toEqual(['cv']);
  });

  it('fills nothing on LinkedIn while no Easy Apply window is open', async () => {
    document.body.innerHTML =
      '<label for="m">Message to the hiring team</label><textarea id="m"></textarea><label for="c">City</label><input id="c" />';
    const result = await fill(profile, { location: { hostname: 'www.linkedin.com', pathname: '/jobs/view/1' } });
    expect([value('m'), value('c'), result.total]).toEqual(['', '', 0]);
  });

  it('finds the Easy Apply window inside a shadow root', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    host.attachShadow({ mode: 'open' }).innerHTML =
      '<div class="jobs-easy-apply-modal"><label for="c">City</label><input id="c" /></div>';
    const result = await fill(profile, { location: { hostname: 'www.linkedin.com', pathname: '/jobs/view/1' } });
    expect(result.filled.map((f) => f.key)).toEqual(['city']);
  });

  it('fills a form inside a wrapper whose class mentions cookies', async () => {
    document.body.innerHTML = `
      <div id="app" class="has-cookie-banner"><form>
        <label for="f">First name</label><input id="f" /><label for="l">Last name</label><input id="l" />
        <label for="e">Email</label><input id="e" /></form>
        <div class="cookie-banner"><label for="x">Email</label><input id="x" /></div></div>`;
    await fill();
    expect([value('f'), value('e'), value('x')]).toEqual(['Max', 'max@example.com', '']);
  });

  it('leaves traps for bots alone', async () => {
    document.body.innerHTML = `
      <label for="a">Leave this field blank</label><input id="a" name="website" />
      <label for="b">Website</label><input id="b" name="honeypot_url" />
      <label for="c">Website</label><input id="c" name="site" />`;
    await fill();
    expect([value('a'), value('b'), value('c')]).toEqual(['', '', profile.website]);
  });

  it('skips controls of a disabled fieldset', () => {
    document.body.innerHTML = '<fieldset disabled><label for="c">City</label><input id="c" /></fieldset>';
    expect(scan(document)).toEqual([]);
  });

  it('fills only the fields it is given, so a cleared box stays cleared when the next step appears', async () => {
    boxes('First name', 'City');
    const only = new Set<Element>([document.getElementById('t1')!]);
    await fill(profile, { only });
    expect([value('t0'), value('t1')]).toEqual(['', 'Berlin']);
  });
});

describe('audit: reading the page', () => {
  it('reads the question of a radio group, not the title of the section around it', () => {
    document.body.innerHTML = `
      <fieldset><legend>Personal details</legend>
        <div><label for="n">First name</label><input id="n" /></div>
        <div><p>Are you willing to relocate?</p>
          <label><input type="radio" name="r" value="y" /> Yes</label><label><input type="radio" name="r" value="n" /> No</label></div>
      </fieldset>`;
    expect(scan(document).map((f) => f.label)).toEqual(['First name', 'Are you willing to relocate?']);
  });

  it('does not take a place in the page title for the employer', () => {
    document.head.innerHTML = '<meta property="og:site_name" content="Northwind">';
    document.title = 'QA Engineer - Berlin - Northwind';
    document.body.innerHTML = '<h1>QA Engineer</h1>';
    expect(readJob(document)).toEqual({ position: 'QA Engineer', company: 'Northwind' });
    document.head.innerHTML = '';
    document.title = 'QA Engineer - Berlin - Northwind';
    expect(readJob(document).company).not.toBe('Berlin');
  });

  it('leaves ordinary words alone when the employer is called like one', () => {
    const job = { company: 'Next', position: 'Engineer' };
    expect(withPlaceholders('My next step is Next, as an engineer.', job)).toBe(
      'My next step is {company}, as an engineer.',
    );
  });

  it('puts "$" signs of a company name in as they are', () => {
    expect(fillPlaceholders('Dear {company}', { company: 'A$$P $& Co' })).toBe('Dear A$$P $& Co');
  });

  it('keeps chosen and typed text out of the form copy', () => {
    document.body.innerHTML = `
      <div class="select__control"><div class="select__single-value">Secret choice</div>
        <div class="select__input-container" data-value="typed secret"><input role="combobox" /></div></div>
      <button aria-haspopup="listbox">Secret country</button>
      <input placeholder="City" title="ok" />`;
    const copy = snapshot(document);
    expect(copy).not.toMatch(/secret/i);
    expect(copy).toContain('placeholder="City"');
  });
});

describe('audit: learning and the log', () => {
  it('does not take a dropdown prompt with a value for an answer', () => {
    document.body.innerHTML = `<label for="s">Favourite tool</label>
      <select id="s"><option value="0">-- Please select --</option><option value="1">Hammer</option></select>`;
    expect(learnFrom(document.getElementById('s')!, profile)).toBeNull();
  });

  it('does not offer to replace a saved answer with the option it picked', async () => {
    document.body.innerHTML = `<label for="s">Do you accept shift work?</label>
      <select id="s"><option value="">Select</option><option value="1">Yes, I do</option><option value="2">No</option></select>`;
    const person = { ...profile, customAnswers: [{ id: '1', keywords: 'shift work', answer: 'Yes' }] };
    await fill(person);
    expect(value('s')).toBe('1');
    expect(learnFrom(document.getElementById('s')!, person)).toBeNull();
  });

  it('prefers an answer saved for exactly this question over a guess', async () => {
    boxes('What is your notice period?');
    await fill({
      ...profile,
      customAnswers: [{ id: '1', keywords: 'What is your notice period?', answer: 'Two weeks' }],
    });
    expect(value('t0')).toBe('Two weeks');
  });

  it('keeps two jobs applied for on one address on the same day', async () => {
    fakeBrowser.reset();
    const url = 'https://careers.example.com/apply';
    await recordApplication({ company: 'Acme', position: 'QA Engineer', url });
    await recordApplication({ company: 'Acme', position: 'Developer', url });
    await recordApplication({ company: 'Acme', position: 'Developer', url });
    expect((await loadLog()).map((a) => a.position)).toEqual(['Developer', 'QA Engineer']);
  });
});
