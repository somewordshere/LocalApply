// End-to-end check of the built Chrome extension: profile page, popup, undo and shortcut path.
// Job pages are served from fixtures through request interception, so nothing goes to the network.
// Run with `npm run test:e2e`. The groups at the end don't depend on each other and run side by side, each in a
// browser of its own; within a group, later steps build on earlier ones.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '../..');
const extension = join(root, '.output/chrome-mv3');
const fixture = (name) => readFileSync(join(root, 'tests/fixtures', name), 'utf8');

const GREENHOUSE_PAGE = `<!doctype html><html lang="en"><body>
  <form id="application_form">
    <label for="first_name">First Name *</label><input id="first_name" name="job_application[first_name]" required />
    <label for="last_name">Last Name *</label><input id="last_name" name="job_application[last_name]" required />
    <label for="email">Email *</label><input id="email" name="job_application[email]" required />
    <label for="phone">Phone</label><input id="phone" name="job_application[phone]" />
    <label for="resume">Resume/CV</label><input id="resume" type="file" />
    <label for="li">LinkedIn Profile</label><input id="li" />
    <label for="why">Why do you want to join us?</label><textarea id="why"></textarea>
    <label><input type="checkbox" name="consent" required /> I agree to the privacy policy</label>
    <button type="submit">Submit application</button>
  </form>
  <script>window.submitted = false; document.forms[0].addEventListener('submit', (e) => { e.preventDefault(); window.submitted = true; });</script>
</body></html>`;

/** The applicant the first group types into the profile page. The other groups start with it saved, by the first version. */
const SAVED_PROFILE = {
  version: 1,
  salutation: 'Mr',
  firstName: 'Max',
  lastName: 'Muster',
  email: 'max@example.com',
  phoneCountryCode: '+49',
  phoneNumber: '151 2345678',
  street: 'Hauptstr.',
  houseNumber: '5',
  postcode: '10115',
  city: 'Berlin',
  country: 'Germany',
  linkedin: 'https://www.linkedin.com/in/max',
  salaryAmount: '65000',
};

/** Runs one group in its own browser with its own profile folder; returns a line per step. */
async function group(name, { saved }, run) {
  const results = [`\n${name}`];
  const step = async (title, fn) => {
    try {
      await fn();
      results.push(`ok    ${title}`);
    } catch (error) {
      results.push(`FAIL  ${title}\n      ${String(error.message).split('\n').join('\n      ')}`);
    }
  };
  const userData = mkdtempSync(join(tmpdir(), 'jaf-e2e-'));
  const cvPath = join(userData, 'cv.pdf');
  writeFileSync(cvPath, '%PDF-1.4 e2e test');
  const context = await chromium.launchPersistentContext(userData, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    await context.route('https://boards.greenhouse.io/**', (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: GREENHOUSE_PAGE }),
    );
    await context.route('https://karriere.example.de/**', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: fixture('generic-de.html').replace(
          '</form>',
          '<label for="z">Wie haben Sie von uns erfahren?</label><input id="z" /></form>',
        ),
      }),
    );

    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(worker.url()).host;
    // The active profile, as the extension stores it since 0.8.0 (one key per profile, plus an index).
    const storedProfile = () =>
      worker.evaluate(async () => {
        const { profileIndex } = await chrome.storage.local.get('profileIndex');
        const key = `profile:${profileIndex.active}`;
        return (await chrome.storage.local.get(key))[key];
      });
    // What the keyboard shortcut does: send `fill` to every frame of the active tab.
    const fillActiveTab = () =>
      worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await chrome.tabs.sendMessage(tab.id, { type: 'fill' });
      });

    if (saved) {
      await worker.evaluate(async (profile) => {
        const { local } = chrome.storage;
        while (!(await local.get('profileIndex')).profileIndex) await new Promise((r) => setTimeout(r, 50));
        const { active } = (await local.get('profileIndex')).profileIndex;
        await local.set({ [`profile:${active}`]: profile });
      }, SAVED_PROFILE);
    }
    await run({ context, worker, extensionId, storedProfile, fillActiveTab, step, userData, cvPath });
  } catch (error) {
    results.push(`FAIL  the group stopped early\n      ${error.stack}`);
  } finally {
    await context.close();
    rmSync(userData, { recursive: true, force: true });
  }
  return results;
}

const results = (
  await Promise.all([
    group(
      'the popup, the log and several profiles',
      { saved: false },
      async ({ context, worker, extensionId, storedProfile, fillActiveTab, step, cvPath }) => {
        await step('installing opens the welcome page, which leads to the profile page', async () => {
          // The tab may already exist, still loading, by the time this runs; look for it rather than wait for a new one.
          let welcome;
          for (let tries = 0; !welcome && tries < 50; tries++) {
            welcome = context.pages().find((page) => page.url() === `chrome-extension://${extensionId}/welcome.html`);
            if (!welcome) await new Promise((r) => setTimeout(r, 100));
          }
          assert.ok(welcome, 'the welcome page opened by itself');
          await welcome.getByRole('heading', { name: 'Welcome to LocalApply' }).waitFor();
          await welcome.getByText('Alt+Shift+F').waitFor();
          const opened = context.waitForEvent('page');
          await welcome.getByRole('button', { name: 'Set up your profile' }).first().click();
          const options = await opened;
          await options.waitForURL(`chrome-extension://${extensionId}/options.html`);
          await options.getByText(/^Start here:/).waitFor();
          await options.close();
          await welcome.close();
        });

        await step('profile page saves details and the CV', async () => {
          const options = await context.newPage();
          await options.goto(`chrome-extension://${extensionId}/options.html`);
          await options.getByLabel('First name', { exact: true }).fill('Max');
          await options.getByLabel('Last name', { exact: true }).fill('Muster');
          await options.getByLabel('Email', { exact: true }).fill('max@example.com');
          await options.getByLabel('Country code', { exact: true }).fill('+49');
          await options.getByLabel('Number', { exact: true }).fill('151 2345678');
          await options.getByLabel('Street', { exact: true }).fill('Hauptstr.');
          await options.getByLabel('House number', { exact: true }).fill('5');
          await options.getByLabel('Postcode', { exact: true }).fill('10115');
          await options.getByLabel('City', { exact: true }).fill('Berlin');
          await options.getByLabel('Country', { exact: true }).fill('Germany');
          await options.getByLabel('LinkedIn', { exact: true }).fill('https://www.linkedin.com/in/max');
          await options.getByLabel('Salary expectation', { exact: true }).fill('65000');
          await options.getByLabel('Salary period').selectOption('Per month');
          await options.getByLabel('Salutation').selectOption('Mr');
          await options.locator('input[type=file]').first().setInputFiles(cvPath);
          await options.getByText('cv.pdf').waitFor();
          await options.getByText('All changes saved').waitFor();
          const profile = await storedProfile();
          assert.equal(profile.firstName, 'Max');
          assert.equal(profile.salaryAmount, '65000');
          assert.equal(profile.salaryPeriod, 'month');
          assert.equal(profile.cv.name, 'cv.pdf');
          await options.getByLabel('Salary period').selectOption('Per year');
          for (let i = 0; i < 20 && (await storedProfile()).salaryPeriod !== 'year'; i++)
            await options.waitForTimeout(100);
          assert.equal((await storedProfile()).salaryPeriod, 'year');
          await options.close();
        });

        await step(
          'fills a Greenhouse form, attaches the CV, does not submit, and undoes from the notice',
          async () => {
            const page = await context.newPage();
            await page.goto('https://boards.greenhouse.io/acme/jobs/1');
            await page.bringToFront();
            await page.waitForTimeout(2000);
            assert.equal(await page.getByRole('button', { name: 'Fill application' }).count(), 0, 'no floating button');
            await fillActiveTab();
            const notice = page.getByRole('status').filter({ hasText: 'Filled' });
            await notice.waitFor();
            assert.equal(await page.inputValue('#first_name'), 'Max');
            assert.equal(await page.inputValue('#last_name'), 'Muster');
            assert.equal(await page.inputValue('#email'), 'max@example.com');
            assert.equal(await page.inputValue('#phone'), '+49 151 2345678');
            assert.equal(await page.inputValue('#li'), 'https://www.linkedin.com/in/max');
            assert.equal(await page.$eval('#resume', (el) => el.files[0]?.name), 'cv.pdf');
            assert.equal(await page.isChecked('[name=consent]'), false);
            assert.equal(await page.evaluate(() => window.submitted), false);
            assert.equal(await page.$eval('#first_name', (el) => el.style.outlineStyle), 'solid');
            assert.equal(
              await page.$eval('#why', (el) => el.style.outlineStyle),
              '',
              'optional open question is not outlined',
            );

            await notice.getByRole('button', { name: 'Undo' }).click();
            await page.getByRole('status').filter({ hasText: 'Undid' }).waitFor();
            assert.equal(await page.inputValue('#first_name'), '');
            assert.equal(await page.inputValue('#phone'), '');
            assert.equal(await page.$eval('#resume', (el) => el.files.length), 0);
            assert.equal(await page.$eval('#first_name', (el) => el.style.outlineStyle), '');
            await page.close();
          },
        );

        await step('popup fills the active tab and lists what is left', async () => {
          const job = await context.newPage();
          await job.goto('https://karriere.example.de/stelle/1');
          const popup = await context.newPage();
          await popup.goto(`chrome-extension://${extensionId}/popup.html`);
          await job.bringToFront();
          await popup.getByRole('button', { name: 'Fill this page' }).click();
          await popup.getByText(/\d+ filled/).waitFor();
          assert.equal(await job.inputValue('#a'), 'Max');
          assert.equal(await job.inputValue('#v'), 'DE');
          assert.equal(await job.inputValue('#d'), '151 2345678');
          assert.equal(await job.inputValue('#e'), 'Hauptstr.');
          assert.equal(await job.inputValue('#anrede'), 'm');
          assert.equal(await job.inputValue('#k'), '65000 EUR');
          await popup.getByText('Not in your profile yet').waitFor();

          await popup.getByRole('button', { name: 'Save answer' }).first().click();
          await popup.getByPlaceholder('Your answer').fill('LinkedIn');
          await popup.getByRole('button', { name: 'Save', exact: true }).click();
          await popup.getByText('Saved').waitFor();
          assert.deepEqual(
            (await storedProfile()).customAnswers.map((a) => [a.keywords, a.answer]),
            [['Wie haben Sie von uns erfahren?', 'LinkedIn']],
          );

          await popup.getByRole('button', { name: 'Undo fill' }).click();
          await popup.getByText('Fill undone.').waitFor();
          await job.waitForFunction(() => document.querySelector('#a')?.value === '');
          assert.equal(await job.inputValue('#k'), '');
          await popup.close();
          await job.close();
        });

        await step('a second profile is created on the profile page and chosen in the popup', async () => {
          const options = await context.newPage();
          await options.goto(`chrome-extension://${extensionId}/options.html`);
          await options.getByRole('button', { name: 'New profile' }).click();
          await options.getByLabel('Profile name').fill('Second');
          await options.getByLabel('Start as a copy of this profile').uncheck();
          await options.getByRole('button', { name: 'Create' }).click();
          // The page now shows the new, empty profile.
          await options.waitForFunction(() => document.querySelector('input[type=email]')?.value === '');
          await options.getByLabel('First name', { exact: true }).fill('Erika');
          await options.getByText('All changes saved').waitFor();
          assert.equal((await storedProfile()).firstName, 'Erika');

          const job = await context.newPage();
          await job.goto('https://karriere.example.de/stelle/3');
          const popup = await context.newPage();
          await popup.goto(`chrome-extension://${extensionId}/popup.html`);
          await job.bringToFront();
          const choice = popup.getByLabel('Profile', { exact: true });
          assert.equal(
            await choice.inputValue(),
            await worker.evaluate(() => chrome.storage.local.get('profileIndex').then((r) => r.profileIndex.active)),
          );
          await popup.getByRole('button', { name: 'Fill this page' }).click();
          await job.waitForFunction(() => document.querySelector('#a')?.value === 'Erika');

          // Back to the first profile, which the profile page follows.
          await choice.selectOption({ label: 'Main' });
          await options.waitForFunction(() => document.querySelector('input[type=email]')?.value === 'max@example.com');
          assert.equal((await storedProfile()).firstName, 'Max');
          await popup.close();
          await job.close();
          await options.close();
        });

        await step('keyboard-shortcut path fills the page and reuses the saved answer', async () => {
          const page = await context.newPage();
          await page.goto('https://karriere.example.de/stelle/2');
          await page.bringToFront();
          await fillActiveTab();
          await page.waitForFunction(() => document.querySelector('#b')?.value === 'Muster');
          assert.equal(await page.inputValue('#z'), 'LinkedIn', 'answer saved from the popup is reused');
          await page.close();
        });

        await step('a form in an iframe gets {company} and {position} from the posting around it', async () => {
          await context.route('https://jobs.example.com/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: `<!doctype html><html><head><title>Careers</title>
          <script type="application/ld+json">{"@type":"JobPosting","title":"QA Engineer","hiringOrganization":{"name":"Acme"}}</script>
          </head><body><h1>QA Engineer</h1><iframe src="https://forms.example.org/apply" width="600" height="300"></iframe></body></html>`,
            }),
          );
          await context.route('https://forms.example.org/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: '<!doctype html><html><body><form><label for="cl">Cover letter</label><textarea id="cl"></textarea></form></body></html>',
            }),
          );
          await worker.evaluate(async () => {
            const { profileIndex } = await chrome.storage.local.get('profileIndex');
            const key = `profile:${profileIndex.active}`;
            const { [key]: profile } = await chrome.storage.local.get(key);
            await chrome.storage.local.set({
              [key]: { ...profile, coverLetterText: 'Dear {company} team, about the {position} role.' },
            });
          });
          const page = await context.newPage();
          await page.goto('https://jobs.example.com/acme/qa');
          await page.bringToFront();
          // What the popup and the shortcut do (src/core/fill.ts): ask the top frame for the job, then fill every frame.
          await worker.evaluate(async () => {
            const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            const job = await chrome.tabs.sendMessage(tab.id, { type: 'read-job' }, { frameId: 0 });
            await chrome.tabs.sendMessage(tab.id, { type: 'fill', job });
          });
          const form = page.frameLocator('iframe').locator('#cl');
          await form.evaluate(
            (el) =>
              new Promise((resolve) => {
                const check = () => (el.value ? resolve() : setTimeout(check, 50));
                check();
              }),
          );
          assert.equal(await form.inputValue(), 'Dear Acme team, about the QA Engineer role.');
          await page.close();
        });

        await step('the application log notes the fill and shows it on the profile page', async () => {
          // The background waits for every frame to report before logging; poll for the entry.
          let entry;
          for (let tries = 0; !entry && tries < 40; tries++) {
            const log = await worker.evaluate(() =>
              chrome.storage.local.get('applicationLog').then((r) => r.applicationLog ?? []),
            );
            entry = log.find((a) => a.url === 'https://jobs.example.com/acme/qa');
            if (!entry) await new Promise((r) => setTimeout(r, 100));
          }
          assert.ok(entry, 'the iframe fill was logged');
          assert.equal(entry.company, 'Acme');
          assert.equal(entry.position, 'QA Engineer');

          const options = await context.newPage();
          await options.goto(`chrome-extension://${extensionId}/options.html#applications`);
          await options.getByRole('cell', { name: 'Acme', exact: true }).waitFor();
          await options.getByLabel('Keep a log of the applications I fill').uncheck();
          assert.equal(
            await worker.evaluate(() => chrome.storage.local.get('logApplications').then((r) => r.logApplications)),
            false,
          );
          await options.getByLabel('Keep a log of the applications I fill').check();
          await options.close();
        });

        await step('the popup says when the log holds an earlier application to the same employer', async () => {
          // Another posting of the same employer (the route above serves Acme's posting for every path).
          const job = await context.newPage();
          await job.goto('https://jobs.example.com/acme/developer');
          const popup = await context.newPage();
          await popup.goto(`chrome-extension://${extensionId}/popup.html`);
          // The popup looks at the active tab when it opens: open it again while the posting is in front.
          await job.bringToFront();
          await popup.reload();
          await popup.getByText('You applied to Acme before').waitFor();
          await popup.getByText(/QA Engineer/).waitFor();
          await popup.close();
          await job.close();
        });

        await step('the log keeps a status and notes for each application', async () => {
          const options = await context.newPage();
          await options.goto(`chrome-extension://${extensionId}/options.html#applications`);
          await options
            .getByRole('combobox', { name: 'Status of the application to Acme' })
            .first()
            .selectOption('interview');
          await options
            .getByRole('row')
            .filter({ hasText: 'Acme' })
            .first()
            .getByRole('button', { name: 'Details' })
            .click();
          await options.getByLabel('Notes').fill('Call Kim on Monday');
          await options.getByRole('button', { name: 'Hide' }).click();
          let entry;
          for (let tries = 0; !entry?.notes && tries < 30; tries++) {
            const log = await worker.evaluate(() =>
              chrome.storage.local.get('applicationLog').then((r) => r.applicationLog),
            );
            entry = log.find((a) => a.company === 'Acme');
            if (!entry?.notes) await new Promise((r) => setTimeout(r, 100));
          }
          assert.equal(entry.status, 'interview');
          assert.equal(entry.notes, 'Call Kim on Monday');
          await options.close();
        });
      },
    ),

    group(
      'the profile page and what it saves',
      { saved: true },
      async ({ context, worker, extensionId, storedProfile, step, userData }) => {
        await step('work experience: jobs are added, reordered and saved as a list', async () => {
          const options = await context.newPage();
          await options.goto(`chrome-extension://${extensionId}/options.html#experience`);
          const job = (n) => options.getByRole('listitem', { name: `Job ${n}`, exact: true });
          await options.getByRole('button', { name: 'Add job' }).click();
          await job(1).getByLabel('Job title').fill('Tester');
          await job(1).getByLabel('Employer').fill('Acme');
          await options.getByRole('button', { name: 'Add job' }).click();
          await job(2).getByLabel('Job title').fill('QA Engineer');
          await job(2).getByLabel('Employer').fill('Brightline');
          await job(2).getByLabel('I currently work here').check();
          await options.getByRole('button', { name: 'Move up: Job 2' }).click();
          await options.getByText('All changes saved').waitFor();
          const profile = await storedProfile();
          assert.deepEqual(
            profile.experience.map((j) => [j.title, j.employer, j.current]),
            [
              ['QA Engineer', 'Brightline', true],
              ['Tester', 'Acme', false],
            ],
          );
          await options.close();
        });

        await step('the popup adds the job blocks a form is missing and fills them', async () => {
          await context.route('https://blocks.example.com/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: `<!doctype html><html><body><form><h2>Work experience</h2><div id="jobs">
          <label for="e0">Employer</label><input id="e0"></div>
          <button type="button" id="add">+ Add another job</button></form>
          <script>let n = 1; document.getElementById('add').onclick = () => document.getElementById('jobs')
            .insertAdjacentHTML('beforeend', '<label for="e' + n + '">Employer</label><input id="e' + n++ + '">');</script>
          </body></html>`,
            }),
          );
          const job = await context.newPage();
          await job.goto('https://blocks.example.com/apply');
          const popup = await context.newPage();
          await popup.goto(`chrome-extension://${extensionId}/popup.html`);
          await job.bringToFront();
          await popup.getByRole('button', { name: 'Fill this page' }).click();
          await popup.getByText('This form has room for 1 of your 2 jobs.').waitFor();
          await popup.getByRole('button', { name: 'Add 1 more and fill' }).click();
          await job.waitForFunction(() => document.querySelector('#e1')?.value === 'Acme');
          assert.equal(await job.inputValue('#e0'), 'Brightline');
          await popup.getByText("Why wasn't something filled?").click();
          await popup.getByText('currentEmployer').first().waitFor();
          await popup.close();
          await job.close();
        });

        await step('profile page links the phone boxes: a full number fills code and number, and back', async () => {
          const options = await context.newPage();
          await options.goto(`chrome-extension://${extensionId}/options.html`);
          const code = options.getByLabel('Country code', { exact: true });
          const number = options.getByLabel('Number', { exact: true });
          const full = options.getByLabel('Full number', { exact: true });
          assert.equal(await full.inputValue(), '+49 151 2345678');

          await full.fill('+48791532218');
          assert.equal(await code.inputValue(), '+48');
          assert.equal(await number.inputValue(), '791532218');
          await options.getByText('All changes saved').waitFor();
          let profile = await storedProfile();
          assert.equal(profile.phoneCountryCode, '+48');
          assert.equal(profile.phoneNumber, '791532218');

          await code.fill('+49');
          await number.fill('151 2345678');
          assert.equal(await full.inputValue(), '+49 151 2345678');
          await options.getByText('All changes saved').waitFor();
          profile = await storedProfile();
          assert.equal(profile.phoneCountryCode, '+49');
          assert.equal(profile.phoneNumber, '151 2345678');
          await options.close();
        });

        await step('language switch translates the profile page and the popup', async () => {
          const options = await context.newPage();
          await options.goto(`chrome-extension://${extensionId}/options.html`);
          await options.getByRole('combobox', { name: 'Language' }).selectOption('pl');
          await options.getByRole('heading', { name: 'Twój profil' }).waitFor();
          await options.getByLabel('Imię', { exact: true }).waitFor();
          assert.equal(await options.evaluate(() => document.documentElement.lang), 'pl');
          assert.equal(
            await worker.evaluate(() => chrome.storage.local.get('uiLanguage').then((r) => r.uiLanguage)),
            'pl',
          );

          const popup = await context.newPage();
          await popup.goto(`chrome-extension://${extensionId}/popup.html`);
          await popup.getByRole('button', { name: 'Wypełnij tę stronę' }).waitFor();
          await popup.close();

          await options.getByRole('combobox', { name: 'Język' }).selectOption('en');
          await options.getByRole('heading', { name: 'Your profile' }).waitFor();
          await options.close();
        });

        await step('colour palette applies to the profile page and the popup', async () => {
          const options = await context.newPage();
          await options.goto(`chrome-extension://${extensionId}/options.html`);
          const accent = (page) =>
            page.evaluate(() =>
              globalThis.getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim(),
            );
          const forest = await accent(options);
          // The radio itself is visually hidden; people click its swatch.
          await options.getByTitle('Ocean').click();
          assert.equal(await options.getByRole('radio', { name: 'Ocean' }).isChecked(), true);
          assert.notEqual(await accent(options), forest);
          assert.equal(
            await worker.evaluate(() => chrome.storage.local.get('uiPalette').then((r) => r.uiPalette)),
            'ocean',
          );
          // The logo follows; the toolbar icon is set by the background script from the same setting.
          await options.locator('img[src="/icon/ocean/48.png"]').waitFor();

          const popup = await context.newPage();
          await popup.goto(`chrome-extension://${extensionId}/popup.html`);
          await popup.getByRole('button', { name: 'Fill this page' }).waitFor();
          assert.equal(await popup.evaluate(() => document.documentElement.dataset.palette), 'ocean');
          await popup.close();

          await options.getByTitle('Forest').click();
          assert.equal(await accent(options), forest);
          await options.close();
        });

        await step('theme switch forces light or dark, and System follows the system', async () => {
          const options = await context.newPage();
          await options.emulateMedia({ colorScheme: 'light' });
          await options.goto(`chrome-extension://${extensionId}/options.html`);
          const scheme = (page) => page.evaluate(() => document.documentElement.dataset.scheme);
          const paper = (page) => page.evaluate(() => globalThis.getComputedStyle(document.body).backgroundColor);
          assert.equal(await scheme(options), 'light');
          const light = await paper(options);

          await options.getByText('Dark', { exact: true }).click();
          assert.equal(await scheme(options), 'dark');
          assert.notEqual(await paper(options), light);
          assert.equal(await worker.evaluate(() => chrome.storage.local.get('uiTheme').then((r) => r.uiTheme)), 'dark');

          const popup = await context.newPage();
          await popup.emulateMedia({ colorScheme: 'light' });
          await popup.goto(`chrome-extension://${extensionId}/popup.html`);
          await popup.getByRole('button', { name: 'Fill this page' }).waitFor();
          assert.equal(await scheme(popup), 'dark');
          await popup.close();

          await options.getByText('System', { exact: true }).click();
          assert.equal(await scheme(options), 'light');
          await options.emulateMedia({ colorScheme: 'dark' });
          await options.waitForFunction(() => document.documentElement.dataset.scheme === 'dark');
          await options.emulateMedia({ colorScheme: 'light' });
          await options.getByText('Light', { exact: true }).click();
          assert.equal(await paper(options), light);
          await options.close();
        });

        await step(
          'importing a file that is no profile changes nothing; the exported one comes back whole',
          async () => {
            const options = await context.newPage();
            await options.goto(`chrome-extension://${extensionId}/options.html#data`);
            const before = await storedProfile();
            const input = options.locator('input[accept*="json"]');
            const other = join(userData, 'other.json');
            writeFileSync(other, '{"name":"package"}');
            await input.setInputFiles(other);
            await options.getByText('That file is not a valid profile export.').waitFor();
            assert.deepEqual(await storedProfile(), before);
            const exported = join(userData, 'profile.json');
            writeFileSync(exported, JSON.stringify({ ...before, city: 'Hamburg' }));
            await input.setInputFiles(exported);
            const savedCity = async (city) => {
              for (let tries = 0; (await storedProfile()).city !== city && tries < 30; tries++)
                await new Promise((r) => setTimeout(r, 100));
              assert.equal((await storedProfile()).city, city);
            };
            await savedCity('Hamburg');
            // The same file again, after a change made here.
            await options.getByLabel('City', { exact: true }).fill('Berlin');
            await input.setInputFiles(exported);
            await options.waitForFunction(() =>
              [...document.querySelectorAll('input')].some((i) => i.value === 'Hamburg'),
            );
            // Closing the page right after typing keeps the last words.
            await options.getByLabel('City', { exact: true }).fill('Berlin');
            await options.close({ runBeforeUnload: true });
            await savedCity('Berlin');
          },
        );

        await step('the welcome page types a made-up applicant into its practice form', async () => {
          const welcome = await context.newPage();
          await welcome.goto(`chrome-extension://${extensionId}/welcome.html`);
          const form = welcome.getByRole('form', { name: 'Try it here' });
          await welcome.getByRole('button', { name: 'Fill this practice form' }).click();
          // Typed in field by field: part way through, the first name is there and the last box is still empty.
          await welcome.waitForFunction(() => document.querySelector('[name="firstName"]')?.value === 'Sam');
          assert.equal(await form.locator('[name="motivation"]').inputValue(), '');
          await welcome.getByRole('status').filter({ hasText: 'Filled 8 fields' }).waitFor();
          assert.equal(await form.locator('[name="email"]').inputValue(), 'sam.taylor@example.com');
          assert.equal(await form.locator('[name="source"]').inputValue(), 'LinkedIn');
          assert.match(await form.locator('[name="motivation"]').inputValue(), /QA Engineer role at Northwind Labs/);
          // The demonstration never touches the saved profile.
          assert.equal((await storedProfile()).firstName, 'Max');
          await welcome.getByRole('button', { name: 'Clear' }).click();
          await welcome.waitForTimeout(1200);
          assert.equal(await form.locator('[name="firstName"]').inputValue(), '', 'cleared stays cleared');
          assert.equal(await welcome.getByRole('combobox', { name: 'Language' }).inputValue(), 'en');
          await welcome.close();
        });
      },
    ),

    group(
      'filling and what comes after',
      { saved: true },
      async ({ context, worker, storedProfile, fillActiveTab, step }) => {
        await step('an answer typed into the form after a fill is offered, edited and saved', async () => {
          const page = await context.newPage();
          await page.goto('https://boards.greenhouse.io/acme/jobs/1');
          await page.bringToFront();
          await fillActiveTab();
          await page.getByRole('status').filter({ hasText: 'Filled' }).waitFor();
          await page.fill('#why', 'I have used the product for years.');
          await page.press('#why', 'Tab');
          const card = page.getByRole('region', { name: 'Save these answers for next time?' });
          await card.getByText('You answered 1 new question. Save it for next time?').waitFor();
          await card.getByRole('button', { name: 'Review' }).click();
          await card.getByLabel('Answer for Why do you want to join us?').fill('I have used the product since 2020.');
          await card.getByRole('button', { name: 'Save', exact: true }).click();
          await page.getByRole('status').filter({ hasText: 'Saved 1 answer' }).waitFor();
          assert.deepEqual(
            (await storedProfile()).customAnswers.find((a) => a.keywords === 'Why do you want to join us?')?.answer,
            'I have used the product since 2020.',
          );
          // Leaving the box again offers nothing: the answer is saved.
          await page.focus('#why');
          await page.press('#why', 'Tab');
          await page.waitForTimeout(300);
          assert.equal(await card.count(), 0);
          await page.close();
        });

        await step('"Fill this field with" puts the chosen text into the right-clicked box', async () => {
          const page = await context.newPage();
          await page.goto('https://boards.greenhouse.io/acme/jobs/2');
          await page.bringToFront();
          await page.click('#why', { button: 'right' }).catch(() => {});
          await page.keyboard.press('Escape');
          // What the background does when a menu item is chosen (entrypoints/background.ts).
          await worker.evaluate(async () => {
            const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            await chrome.tabs.sendMessage(tab.id, {
              type: 'fill-field',
              value: 'Hello {company}',
              job: { company: 'Acme' },
            });
          });
          await page.waitForFunction(() => document.querySelector('#why')?.value === 'Hello Acme');
          assert.equal(await page.inputValue('#first_name'), '', 'only the clicked box');
          await page.close();
        });

        // A two-page application: page 1 swaps in a second step without loading (like Workday), then links to page 2.
        await context.route('https://steps.example.com/**', (route) => {
          const second = route.request().url().endsWith('/2');
          route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: second
              ? '<!doctype html><html><body><form><label for="city">City</label><input id="city"></form></body></html>'
              : `<!doctype html><html><body><form id="f"><label for="fn">First name</label><input id="fn">
           <button type="button" id="next">Continue</button></form>
           <script>document.getElementById('next').onclick = () => {
             document.getElementById('f').innerHTML = '<label for="em">Email</label><input id="em"><a id="page2" href="/apply/2">Next page</a>';
           };</script></body></html>`,
          });
        });

        await step('after a fill, the next steps of the same application are filled as they appear', async () => {
          const page = await context.newPage();
          await page.goto('https://steps.example.com/apply/1');
          await page.bringToFront();
          await fillActiveTab();
          await page.waitForFunction(() => document.querySelector('#fn')?.value === 'Max');
          // A step that replaces the form on the same page.
          await page.click('#next');
          await page.waitForFunction(() => document.querySelector('#em')?.value === 'max@example.com');
          await page.getByRole('status').filter({ hasText: 'Next step: filled 1 field' }).waitFor();
          // A step on a new page of the same site.
          await page.click('#page2');
          await page.waitForFunction(() => document.querySelector('#city')?.value === 'Berlin');
          // Only the first fill is an application in the log.
          const log = await worker.evaluate(() =>
            chrome.storage.local.get('applicationLog').then((r) => r.applicationLog),
          );
          assert.equal(log.filter((a) => a.url.startsWith('https://steps.example.com/')).length, 1);
          await page.close();
        });

        await step('a box the applicant emptied stays empty, and undoing a fill stops the next steps', async () => {
          const page = await context.newPage();
          await page.goto('https://steps.example.com/apply/1');
          await page.bringToFront();
          await fillActiveTab();
          await page.waitForFunction(() => document.querySelector('#fn')?.value === 'Max');
          await page.fill('#fn', '');
          // A question appears in the same form, as when an answer reveals another.
          await page.evaluate(() =>
            document.querySelector('#f').insertAdjacentHTML('beforeend', '<label for="ci">City</label><input id="ci">'),
          );
          await page.waitForFunction(() => document.querySelector('#ci')?.value === 'Berlin');
          assert.equal(await page.inputValue('#fn'), '', 'the emptied box is not filled again');

          await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
          await page.waitForFunction(() => document.querySelector('#ci')?.value === '');
          await page.click('#next');
          await page.waitForTimeout(1500);
          assert.equal(await page.inputValue('#em'), '', 'no next step is filled after an undo');
          await page.click('#page2');
          await page.waitForTimeout(2000);
          assert.equal(await page.inputValue('#city'), '', 'nor the next page');
          await page.close();
        });

        await step('boxes people cannot see, helper frames and sign-in pages get nothing', async () => {
          await context.route('https://traps.example.com/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: `<!doctype html><html><body><form>
          <label for="fn">First name</label><input id="fn">
          <div style="position:absolute;left:-9999px"><label for="h1">Website</label><input id="h1"></div>
          <div style="height:0;overflow:hidden"><label for="h2">Email</label><input id="h2"></div>
          <label for="h3" style="opacity:0">City</label><input id="h3" style="opacity:0">
          <div style="height:120px;overflow:auto" id="box"><label for="top">Last name</label><input id="top">
            <div style="height:900px"></div><label for="low">Email</label><input id="low"></div></form>
          <iframe src="https://traps.example.com/frame" width="1" height="1"></iframe></body></html>`,
            }),
          );
          await context.route('https://traps.example.com/frame', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: '<!doctype html><html><body><label for="e">Email</label><input id="e"></body></html>',
            }),
          );
          const page = await context.newPage();
          await page.goto('https://traps.example.com/apply');
          await page.bringToFront();
          await page.evaluate(() => (document.querySelector('#box').scrollTop = 900));
          await fillActiveTab();
          await page.waitForFunction(() => document.querySelector('#low')?.value === 'max@example.com');
          assert.equal(await page.inputValue('#top'), 'Muster', 'scrolled out of view is not hidden');
          for (const trap of ['#h1', '#h2', '#h3']) assert.equal(await page.inputValue(trap), '', trap);
          assert.equal(await page.frameLocator('iframe').locator('#e').inputValue(), '', 'the 1 × 1 frame');
          // A sign-in form that appears later is no next step.
          await page.evaluate(() =>
            document.body.insertAdjacentHTML(
              'beforeend',
              '<form><label for="u">Email</label><input id="u"><input type="password"></form>',
            ),
          );
          await page.waitForTimeout(1500);
          assert.equal(await page.inputValue('#u'), '', 'sign-in');
          await page.close();
        });

        await step('a chat of another site beside the form gets nothing, a form of another site does', async () => {
          const person = `<form><label for="n">Name</label><input id="n" autocomplete="name"><label for="e">Email</label><input id="e" type="email">
            <label for="p">Phone</label><input id="p" type="tel"></form>`;
          const html = (body) => ({
            contentType: 'text/html; charset=utf-8',
            body: `<!doctype html><html><body>${body}</body></html>`,
          });
          const frame = (host) => `<iframe src="https://${host}/" width="400" height="300"></iframe>`;
          await context.route('https://widget.example.net/**', (route) => route.fulfill(html(person)));
          await context.route('https://careers.example.com/form*', (route) =>
            route.fulfill(
              html(`<label for="s">Salary expectation</label><input id="s">${person}${frame('widget.example.net')}`),
            ),
          );
          await context.route('https://careers.example.com/posting*', (route) =>
            route.fulfill(html(`<h1>QA Engineer</h1>${frame('widget.example.net')}`)),
          );
          // As the popup does it: the top frame's answer travels with the fill.
          const fillWithJob = () =>
            worker.evaluate(async () => {
              const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
              const job = await chrome.tabs.sendMessage(tab.id, { type: 'read-job' }, { frameId: 0 });
              await chrome.tabs.sendMessage(tab.id, { type: 'fill', job });
              return job;
            });
          const page = await context.newPage();
          const inFrame = page.frameLocator('iframe').locator('#e');
          await page.goto('https://careers.example.com/form?gh_jid=42&token=secret');
          await inFrame.waitFor();
          await page.bringToFront();
          const job = await fillWithJob();
          assert.equal(job.url, 'https://careers.example.com/form?gh_jid=42', 'the log link names the job only');
          await page.waitForFunction(() => document.querySelector('#e').value && document.querySelector('#s').value);
          await page.waitForTimeout(500);
          assert.equal(await inFrame.inputValue(), '', 'the chat beside the form');
          await page.goto('https://careers.example.com/posting');
          await inFrame.waitFor();
          await fillWithJob();
          for (let tries = 0; !(await inFrame.inputValue()) && tries < 40; tries++) await page.waitForTimeout(100);
          assert.notEqual(await inFrame.inputValue(), '', 'the only form on the page');
          await page.close();
        });

        await step(
          'for a form in a tall frame, the notice with Undo and the card for new answers are on screen',
          async () => {
            const html = (body) => ({
              contentType: 'text/html; charset=utf-8',
              body: `<!doctype html><html><body>${body}</body></html>`,
            });
            await context.route('https://embed.example.org/**', (route) =>
              route.fulfill(
                html(
                  '<form><label>First name <input id="f"></label><label>Salary expectation <input id="s"></label><label>What drives you? <textarea id="w"></textarea></label></form>',
                ),
              ),
            );
            await context.route('https://tall.example.com/**', (route) =>
              route.fulfill(
                html(
                  '<h1>QA Engineer</h1><iframe src="https://embed.example.org/" width="600" height="3000"></iframe>',
                ),
              ),
            );
            const page = await context.newPage();
            await page.goto('https://tall.example.com/jobs/1');
            const box = page.frameLocator('iframe').locator('#f');
            await box.waitFor();
            await page.bringToFront();
            await fillActiveTab();
            const notice = page.getByRole('status').filter({ hasText: 'Filled 2 fields' });
            await notice.waitFor();
            const { y, height } = await notice.boundingBox();
            assert.ok(y >= 0 && y + height <= page.viewportSize().height, `on screen, not at ${y}`);
            assert.equal(
              await page.frameLocator('iframe').getByRole('status').count(),
              0,
              'no second one in the frame',
            );
            assert.equal(await box.inputValue(), 'Max');
            await notice.getByRole('button', { name: 'Undo' }).click();
            await page.getByRole('status').filter({ hasText: 'Undid 2 fields' }).waitFor();
            assert.equal(await box.inputValue(), '');
            await fillActiveTab();
            await notice.waitFor();

            // The card for a typed answer stays in the frame, in the part of it that is on screen, clear of the notice.
            const inFrame = page.frameLocator('iframe');
            const card = inFrame.getByRole('region', { name: 'Save these answers for next time?' });
            const { width, height: screen } = page.viewportSize();
            const onScreen = async (what) => {
              await page.waitForTimeout(600);
              const place = await card.boundingBox();
              assert.ok(
                place.y >= 0 && place.y + place.height <= screen && place.x >= 0 && place.x + place.width <= width,
                `${what}: on screen, not at ${JSON.stringify(place)}`,
              );
              return place;
            };
            await inFrame.locator('#w').fill('Tests that fail for a reason.');
            await inFrame.locator('#w').press('Tab');
            await card.waitFor();
            const folded = await onScreen('folded');
            assert.ok(folded.y + folded.height <= (await notice.boundingBox()).y, 'not under the notice');
            await page.evaluate(() => window.scrollTo(0, 1200));
            await onScreen('after scrolling');
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            await onScreen('at the end of the page');
            await card.getByRole('button', { name: 'Review' }).click();
            await onScreen('open');
            await card.getByRole('button', { name: 'Save', exact: true }).click();
            await page.getByRole('status').filter({ hasText: 'Saved 1 answer' }).waitFor();
            assert.equal(await card.count(), 0);

            // The notice with Undo is still there; closing it leaves the answers alone.
            await notice.getByRole('button', { name: 'Close' }).click();
            assert.equal(await notice.count(), 0);
            assert.equal(await box.inputValue(), 'Max');
            await page.close();
          },
        );

        await step('a dropdown whose page code starts late is tried again', async () => {
          await context.route('https://late.example.com/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: `<!doctype html><html><body><label for="e">Email</label><input id="e" type="email">
                <label id="l">Country</label><button type="button" id="c" role="combobox" aria-labelledby="l" aria-controls="o">Select</button><div id="o"></div>
                <script>setTimeout(() => { const c = document.querySelector('#c'), o = document.querySelector('#o');
                  c.onclick = () => { o.innerHTML = '<div role="option">France</div><div role="option">Germany</div>';
                    for (const x of o.children) x.onclick = () => { c.textContent = x.textContent; o.innerHTML = ''; }; }; }, 3000);</script></body></html>`,
            }),
          );
          const page = await context.newPage();
          await page.goto('https://late.example.com/apply');
          await page.bringToFront();
          await fillActiveTab();
          await page.waitForFunction(() => document.querySelector('#c').textContent === 'Germany', null, {
            timeout: 9000,
          });
          await page.close();
        });

        await step('in a modal window (LinkedIn), the notice is on top and its Undo works', async () => {
          await context.route('https://www.linkedin.com/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: `<!doctype html><html><body><h1>QA</h1>${fixture('linkedin-dialog.html')}<script>document.querySelector('dialog').showModal()</script></body></html>`,
            }),
          );
          const page = await context.newPage();
          await page.goto('https://www.linkedin.com/jobs/view/1/apply/');
          await page.bringToFront();
          await fillActiveTab();
          const notice = page.getByRole('status').filter({ hasText: 'Filled' });
          await notice.waitFor();
          assert.notEqual(await page.inputValue('#t'), '');
          const place = await notice.boundingBox();
          assert.ok(place.y > page.viewportSize().height - 150, `in the corner of the screen, not at ${place.y}`);
          await notice.getByRole('button', { name: 'Undo' }).click({ timeout: 3000 });
          await page.getByRole('status').filter({ hasText: 'Undid' }).waitFor();
          assert.equal(await page.inputValue('#t'), '');
          await page.close();
        });

        await step('a form the page draws anew in the middle of a fill is filled again', async () => {
          await context.route('https://redrawn.example.com/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: `<!doctype html><html><body><div id="app"><label for="f">First name</label><input id="f"><label for="e">Email</label><input id="e" type="email">
                <label id="l">Country</label><button type="button" role="combobox" aria-labelledby="l">Select</button>
                <label id="s">Salary expectation</label><input aria-labelledby="s" id="sal"></div>
                <script>const app = document.querySelector('#app'), form = app.innerHTML;
                  document.querySelector('#f').addEventListener('input', () => setTimeout(() => { app.innerHTML = form; window.redrawn = true; }, 700), { once: true });</script></body></html>`,
            }),
          );
          const page = await context.newPage();
          await page.goto('https://redrawn.example.com/jobs/1');
          await page.bringToFront();
          await fillActiveTab();
          await page.getByRole('status').filter({ hasText: 'Filled' }).waitFor();
          assert.equal(await page.evaluate(() => window.redrawn), true);
          assert.deepEqual(
            [await page.inputValue('#f'), await page.inputValue('#e'), await page.inputValue('#sal')],
            ['Max', 'max@example.com', '65000 EUR'],
          );
          await page.close();
        });

        await step('text the page wipes while it starts up is put back', async () => {
          await context.route('https://late.example.com/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: `<!doctype html><html><body><form><label for="fn">First name</label><input id="fn"></form>
          <script>window.wiped = false; document.getElementById('fn').addEventListener('input', () => setTimeout(() => {
            if (!window.wiped) { window.wiped = true; document.getElementById('fn').value = ''; } }, 600));</script></body></html>`,
            }),
          );
          const page = await context.newPage();
          await page.goto('https://late.example.com/apply');
          await page.bringToFront();
          await fillActiveTab();
          await page.waitForFunction(() => window.wiped && document.querySelector('#fn')?.value === 'Max');
          await page.close();
        });

        await step('"Save what\'s in this field as an answer" saves without a fill', async () => {
          await context.route('https://save.example.com/**', (route) =>
            route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: '<!doctype html><html><body><form><label for="q">What motivates you?</label><textarea id="q"></textarea></form></body></html>',
            }),
          );
          const page = await context.newPage();
          await page.goto('https://save.example.com/form');
          await page.bringToFront();
          await page.fill('#q', 'Shipping things people use.');
          await page.click('#q', { button: 'right' }).catch(() => {});
          await page.keyboard.press('Escape');
          // What the background does when the menu item is chosen.
          await worker.evaluate(async () => {
            const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            await chrome.tabs.sendMessage(tab.id, { type: 'save-field' });
          });
          await page.getByRole('status').filter({ hasText: 'Saved 1 answer' }).waitFor();
          const answers = (await storedProfile()).customAnswers;
          assert.ok(
            answers.some((a) => a.keywords === 'What motivates you?' && a.answer === 'Shipping things people use.'),
          );
          await page.close();
        });

        await step('no button and no errors on an ordinary page', async () => {
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', (e) => errors.push(e.message));
          await page.route('https://news.example.com/**', (route) =>
            route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<p>hello</p><input type="search">' }),
          );
          await page.goto('https://news.example.com/');
          await page.waitForTimeout(2000);
          assert.equal(await page.getByRole('button', { name: 'Fill application' }).count(), 0);
          assert.deepEqual(errors, []);
          await page.close();
        });
      },
    ),
  ])
).flat();

console.log(results.join('\n'));
if (results.some((r) => r.startsWith('FAIL'))) process.exit(1);
