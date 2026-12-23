import { beforeEach, describe, expect, it } from 'vitest';
import { fillPage, undoLastFill } from '../../src/engine';
import { addBlocks, findAddButton } from '../../src/engine/blocks';
import { scan } from '../../src/engine/scan';
import { emptyEducation, emptyWork } from '../../src/profile/schema';
import { load, profile } from './helpers';

/** What each <spl-…> element holds, as opposed to what its box shows. */
const held = new Map<string, string>();

const shadow = (el: Element, html: string): ShadowRoot => {
  const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
  root.innerHTML = html;
  return root;
};
const LABEL = `<span><span><slot name="label-content"></slot></span></span>`;
const box = (el: Element, attrs = '') =>
  `<label for="${el.id}"><spl-typography-label>${el.getAttribute('label') ?? LABEL}${
    el.hasAttribute('required') ? '<span aria-hidden="true">*</span>' : ''
  }</spl-typography-label></label><input id="${el.id}" type="text" ${attrs}>`;

/** The parts of an option: the row is in one shadow root, its text in the slots of two others. */
function option(text: string, choose: () => void, disabled = false): HTMLElement {
  const el = document.createElement('spl-select-option');
  el.innerHTML = `<spl-truncate>${text}</spl-truncate>`;
  const item = shadow(el, '<spl-dropdown-item><slot></slot></spl-dropdown-item>').firstElementChild!;
  const row = shadow(item, `<div role="option" aria-disabled="${disabled}"><p><slot></slot></p></div>`);
  if (!disabled) row.firstElementChild!.addEventListener('click', choose);
  return el;
}

/** Its list is in one shadow root and its box in another below that; it stays open until a choice or Escape. */
function autocomplete(el: Element): void {
  const root = shadow(
    el,
    `<spl-input id="${el.id}" ${el.hasAttribute('required') ? 'required' : ''} ${el.hasAttribute('label') ? `label="${el.getAttribute('label')}"` : ''}>${
      el.hasAttribute('label') ? '' : '<slot name="label-content" slot="label-content"></slot>'
    }</spl-input><div id="menu-${el.id}" role="listbox"></div>`,
  );
  const inner = root.querySelector('spl-input')!;
  const input = shadow(
    inner,
    box(inner, `role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="menu-${el.id}"`),
  ).querySelector('input')!;
  const menu = root.querySelector('[role="listbox"]')!;
  const close = () => {
    menu.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
  };
  const show = () => {
    const all = (el.getAttribute('data-options') ?? '').split('|').filter(Boolean);
    const found = all.filter((o) => o.toLowerCase().includes(input.value.toLowerCase()));
    if (el.hasAttribute('allowcustomvalues') && input.value) found.push(input.value);
    const choose = (text: string) => () => {
      input.value = text;
      held.set(el.id, text);
      close();
    };
    menu.replaceChildren(
      ...(found.length ? found.map((o) => option(o, choose(o))) : [option('No matches', close, true)]),
    );
    input.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('click', show);
  input.addEventListener('input', () => setTimeout(show, 20));
  el.addEventListener('keydown', (e) => (e as KeyboardEvent).key === 'Escape' && close());
}

/** Reads only year-month-day; anything else becomes January of the year in it. */
function dateField(el: Element): void {
  const picker = shadow(el, `<spl-date-picker></spl-date-picker>`).firstElementChild!;
  const input = shadow(
    picker,
    `<input class="c-spl-date-picker-input flatpickr-input" aria-label="${el.getAttribute('label')}" placeholder="Pick a date" type="text">`,
  ).querySelector('input')!;
  input.addEventListener('change', () => {
    const [, y, m, d] = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.value) ?? [];
    held.set(el.id, y ? `${y}-${m}-${d}` : `${/\d{4}/.exec(input.value)?.[0]}-01`);
  });
}

function phoneField(el: Element): void {
  const root = shadow(el, `<spl-select id="cc"></spl-select><spl-input><input></spl-input>`);
  shadow(root.querySelector('spl-input')!, `<input type="tel" aria-label="Phone number" id="${el.id}">`);
  const select = root.querySelector('spl-select')!;
  const button = shadow(
    select,
    `<button role="combobox" aria-haspopup="listbox" aria-label="Country code" aria-expanded="false" aria-controls="cc-menu"></button><div id="cc-menu" role="listbox"><slot></slot></div>`,
  ).querySelector('button')!;
  button.addEventListener('click', () => {
    select.append(
      ...['Afghanistan +93', 'Germany +49', 'Mexico +52'].map((o) =>
        option(o, () => {
          held.set('cc', o);
          select.replaceChildren();
        }),
      ),
    );
  });
}

function radioGroup(el: Element): void {
  shadow(
    el,
    `<label>${LABEL}<span aria-hidden="true">*</span></label><fieldset role="radiogroup"><slot></slot></fieldset>`,
  );
  for (const radio of el.querySelectorAll('spl-radio')) {
    shadow(radio, `<label>${radio.getAttribute('label')}</label>`);
    radio.addEventListener('click', () => {
      for (const r of el.querySelectorAll('spl-radio')) r.setAttribute('aria-checked', String(r === radio));
    });
  }
}

function start(root: ParentNode): void {
  root.querySelectorAll('spl-input').forEach((el) => shadow(el, box(el)));
  root.querySelectorAll('spl-autocomplete').forEach(autocomplete);
  root.querySelectorAll('spl-date-field').forEach(dateField);
  root.querySelectorAll('spl-phone-field').forEach(phoneField);
  root.querySelectorAll('spl-radio-group').forEach(radioGroup);
  root.querySelectorAll('spl-button').forEach((el) => shadow(el, '<button type="button"><slot></slot></button>'));
  root
    .querySelectorAll('spl-dropzone')
    .forEach((el) => shadow(el, '<label for="f"><span>Choose a file</span></label><input type="file" id="f">'));
}

/** Pressing "Add": the open entry is closed, empty or not, and a new one opens above it. */
function open(kind: 'job' | 'school'): void {
  const list = document.getElementById(`${kind}s`)!;
  list.querySelectorAll('oc-experience-edit-form, oc-education-edit-form').forEach((f) => f.remove());
  list.prepend((document.getElementById(kind) as HTMLTemplateElement).content.cloneNode(true));
  start(list.firstElementChild!);
}

/** Page 2. The question none of whose choices fits takes a while to give up on, so it is only there when asked for. */
function showQuestions(withUnanswerable = false): void {
  const questions = (document.getElementById('questions') as HTMLTemplateElement).content.cloneNode(true);
  document.querySelector('main')!.replaceChildren(questions);
  if (!withUnanswerable) document.getElementById('permit')!.remove();
  start(document);
}

const shown = (host: Element | null) => {
  let input = host?.shadowRoot?.querySelector('input');
  input ??= host?.shadowRoot?.querySelector('spl-input')?.shadowRoot?.querySelector('input');
  return input?.value;
};
const text = (id: string) => shown(document.getElementById(id));

const applicant = {
  ...profile,
  yearsOfExperience: '6',
  willingToRelocate: 'no' as const,
  willingToTravel: 'yes' as const,
  experience: [
    {
      ...emptyWork('w1'),
      title: 'QA Engineer',
      employer: 'Example Labs',
      location: 'Hamburg',
      start: '2021-03',
      end: '2024-06',
      description: 'Testing.',
    },
    {
      ...emptyWork('w2'),
      title: 'Tester',
      employer: 'Sample Works',
      location: 'Berlin',
      start: '2018-05',
      end: '2021-02',
    },
  ],
  education: [
    {
      ...emptyEducation('e1'),
      school: 'Example University',
      degree: 'B.Sc.',
      fieldOfStudy: 'Computer Science',
      start: '2010-10',
      end: '2013-09-01',
    },
  ],
};
const location = { hostname: 'jobs.smartrecruiters.com', pathname: '/oneclick-ui/company/x' };

describe('SmartRecruiters', () => {
  beforeEach(() => {
    held.clear();
    load('smartrecruiters.html');
    start(document);
    document
      .querySelector('[aria-label="Add experience entry"]')!
      .shadowRoot!.querySelector('button')!
      .addEventListener('click', () => open('job'));
  });

  it('chooses the town and the phone country from lists made of nested shadow roots', async () => {
    await fillPage(document, applicant, { location });
    expect(text('first-name-input')).toBe('Max');
    expect(text('confirm-email-input')).toBe('max@example.com');
    expect(held.get('home')).toBe('Berlin, Germany');
    expect(held.get('cc')).toBe('Germany +49');
    expect(text('facebook-input')).toBe('');
  });

  it('fills an open job and school, with dates the page reads correctly', async () => {
    open('job');
    open('school');
    await fillPage(document, applicant, { location });
    expect(Object.fromEntries(held)).toMatchObject({
      title: 'QA Engineer',
      company: 'Example Labs',
      office: 'Hamburg, Germany',
      'exp-from-1': '2021-03-01',
      'exp-to-1': '2024-06-01',
      institution: 'Example University',
      'edu-from-1': '2010-10-01',
      'edu-to-1': '2013-09-01',
    });
    expect(text('exp-desc-1')).toBe('Testing.');
    expect(text('edu-major-1')).toBe('Computer Science');
    expect(text('edu-degree-1')).toBe('B.Sc.');
    expect(held.has('campus')).toBe(false);
  });

  it('opens one job at a time and goes on with the next one once the first is saved', async () => {
    expect(await addBlocks(document, 'experience', 2, 0)).toBe(1);
    expect(document.querySelectorAll('oc-experience-entry')).toHaveLength(1);
    expect(findAddButton(document, 'experience')).toBeNull();
    // Saved: the entry stays, its form goes.
    document.querySelector('oc-experience-edit-form')!.remove();
    expect(findAddButton(document, 'experience')).not.toBeNull();
    await addBlocks(document, 'experience', 1, 0);
    const result = await fillPage(document, applicant, { location });
    expect(held.get('title')).toBe('Tester');
    expect(held.get('exp-from-1')).toBe('2018-05-01');
    expect(result.blocks?.experience).toBe(2);
  });

  it('puts the CV into the CV upload only', async () => {
    const keys = async () => {
      const result = await fillPage(document, applicant, { location });
      return result.fields!.filter((f) => /file/i.test(f.label)).map((f) => f.key);
    };
    expect(await keys()).toEqual([null, 'cv']);
    showQuestions();
    expect(await keys()).toEqual([null]);
  });

  describe('questions', () => {
    beforeEach(() => {
      showQuestions();
    });

    it('reads questions that sit in slots', () => {
      const labels = scan(document).map((f) => f.label);
      expect(labels).toContain('Are you willing to relocate to another city for the position? *');
      expect(labels.some((l) => l.startsWith('Are you willing to travel?'))).toBe(true);
      expect(
        scan(document)
          .filter((f) => /willing/.test(f.label))
          .every((f) => f.required),
      ).toBe(true);
    });

    it('answers them', async () => {
      await fillPage(document, applicant, { location });
      expect(held.get('years')).toBe('4 to 8 years / 4 a 8 años');
      expect(held.get('relocate')).toBe('No');
      expect(document.querySelector('spl-radio[label="Yes"]')!.getAttribute('aria-checked')).toBe('true');
    });

    it('gives a whole date in the order the page reads', async () => {
      document.querySelector('main')!.innerHTML =
        '<spl-date-field id="begin" label="What is your earliest start date?"></spl-date-field>';
      start(document);
      await fillPage(document, applicant, { location });
      expect(held.get('begin')).toBe('2027-01-01');
    });

    it('never takes "No matches" for a "No"', async () => {
      showQuestions(true);
      for (const el of document.querySelectorAll('#years, #relocate, #travel')) el.remove();
      await fillPage(document, applicant, { location });
      expect(held.has('permit')).toBe(false);
      // Nothing left in the box, and no list left lying over the form.
      expect(text('permit')).toBe('');
      expect(document.getElementById('permit')!.shadowRoot!.querySelector('spl-select-option')).toBeNull();
    }, 10_000);

    it('says that these choices have to be taken back by hand', async () => {
      await fillPage(document, applicant, { location });
      expect(
        undoLastFill(document)
          .manual.map((m) => m.label)
          .join(),
      ).toMatch(/travel/);
    });
  });
});
