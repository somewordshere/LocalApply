// Tries the engine on public job postings and prints what each field was taken for and what ended up in it.
// Run with `npm run audit:live` (add names to try only some systems: `npm run audit:live -- lever ashby`).
//
// Nothing can be sent: the applicant is made up, nothing presses Submit, and from just before the fill every request
// except GET and a place search is blocked. (Some sites load the empty form itself with a POST, so those pass until then.)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rolldown } from 'rolldown';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '..');
const PARALLEL = 5;
const PAGE_LIMIT_MS = 25000;
/** Requests that only look something up although they aren't GET: Ashby's list of places. */
const LOOKUPS = /[?&]op=ApiAutocompleteGeoLocation\b/;
/** Where forms upload files to. They are told it worked; nothing is sent. */
const FILE_STORES = /^https:\/\/[^/]+\.amazonaws\.com\//;

const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${res.status}`);
  return (res.headers.get('content-type') ?? '').includes('json') ? res.json() : res.text();
};
const take = (list, n = 1) => (list ?? []).slice(0, n);

const first = (text, pattern) => pattern.exec(typeof text === 'string' ? text : JSON.stringify(text))?.[0];

/**
 * Not here: SmartRecruiters answers automated browsers with a CAPTCHA, and JOIN asks for an email address and a
 * security check before it shows its form. Both can only be tried by hand.
 *
 * For each system: companies with public boards, and how to get application form addresses from one. */
const SYSTEMS = {
  greenhouse: [
    ['gitlab', 'figma', 'n26', 'getyourguide', 'celonis'],
    async (c) =>
      take((await get(`https://boards-api.greenhouse.io/v1/boards/${c}/jobs`)).jobs).map(
        (j) => `https://job-boards.greenhouse.io/${c}/jobs/${j.id}`,
      ),
  ],
  lever: [
    ['spotify', 'palantir', 'mistral', 'qonto'],
    async (c) => take(await get(`https://api.lever.co/v0/postings/${c}?mode=json&limit=1`)).map((j) => j.applyUrl),
  ],
  ashby: [
    ['linear', 'deepl', 'notion', 'ramp'],
    async (c) => take((await get(`https://api.ashbyhq.com/posting-api/job-board/${c}`)).jobs).map((j) => j.applyUrl),
  ],
  workable: [
    ['huggingface', 'blueground', 'skroutz', 'workable'],
    async (c) =>
      take((await get(`https://apply.workable.com/api/v1/widget/accounts/${c}`)).jobs).map(
        (j) => `https://apply.workable.com/${c}/j/${j.shortcode}/apply/`,
      ),
  ],
  recruitee: [
    ['bunq', 'channable', 'hostinger', 'sendcloud', 'careers'],
    async (c) =>
      take((await get(`https://${c}.recruitee.com/api/offers/`)).offers).map((o) => `${o.careers_url}/c/new`),
  ],
  personio: [
    ['personio', 'enpal', 'finn', 'holidu', 'flixbus', 'demodesk'],
    async (c) => {
      const id = /<id>(\d+)<\/id>/.exec(await get(`https://${c}.jobs.personio.de/xml`))?.[1];
      return id ? [`https://${c}.jobs.personio.de/job/${id}?display=de#apply`] : [];
    },
  ],
  softgarden: [
    ['softgarden', 'demo'],
    async (c) => {
      const site = `https://${c}.career.softgarden.de`;
      const job = first(await get(`${site}/jobs.feed.json`), /\/jobs\/\d+\//);
      const form = job && first(await get(site + job), /\/application\/[^"'\s<>]+/);
      return form ? [site + form.replaceAll('&amp;', '&')] : [];
    },
  ],
  dvinci: [
    ['dein-weg-zu.dvinci.de'],
    async (c) => {
      const [job] = await get(`https://${c}/jobPublication/list.json`);
      return job ? [`https://${c}/${job.language}/jobs/${job.id}/form`] : [];
    },
  ],
  rexx: [
    ['ems-power-portal', 'cancom-portal', 'cratos-portal', 'nobix-portal', 'rrc-ps-portal'],
    async (c) => {
      const site = `https://${c}.rexx-systems.com/`;
      const job = first(await get(`${site}stellenangebote.html`), /[\w%-]+-de-j\d+\.html/);
      return job ? [site + job.replace(/-j(\d+\.html)$/, '-f$1')] : [];
    },
  ],
  umantis: [
    ['recruitingapp-5065.de', 'recruitingapp-5079.de', 'recruitingapp-5252.de'],
    async (c) => {
      const site = `https://${c}.umantis.com`;
      const job = first(await get(`${site}/Jobs/All?lang=ger`), /\/Vacancies\/\d+(?=\/Description)/);
      return job ? [`${site}${job}/Application/CheckLogin/31?lang=ger`] : [];
    },
  ],
  teamtailor: [
    ['career.teamtailor.com', 'careers.polestar.com', 'career.voi.com'],
    async (c) => {
      const link = /href="(https:\/\/[^"]+\/jobs\/\d+[^"]*)"/.exec(await get(`https://${c}/jobs`))?.[1];
      return link ? [`${link}/applications/new`] : [];
    },
  ],
};

/** The engine as one script that leaves its functions on `window.LA`. */
async function engine() {
  const entry = '\0audit-entry';
  const src = (file) => JSON.stringify(resolve(root, 'src', file));
  const bundle = await rolldown({
    input: entry,
    logLevel: 'silent',
    plugins: [
      {
        name: 'entry',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? `export { fillPage } from ${src('engine/index.ts')}; export { scan } from ${src('engine/scan.ts')};
               export { readJob } from ${src('engine/job.ts')}; export { migrate } from ${src('profile/schema.ts')};`
            : null,
      },
    ],
  });
  const { output } = await bundle.generate({ format: 'iife', name: 'LA' });
  return `${output[0].code}\n;globalThis.LA = LA;`;
}

const PERSON = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/applicant.json'), 'utf8'));

/** Runs in the page: fills it and reads every field back. */
async function tryFill(person) {
  const { fillPage, scan, readJob, migrate } = globalThis.LA;
  const { document } = globalThis;
  const job = readJob(document);
  // As the extension does it on a page that has just loaded, with a moment to give wiped answers again.
  const fill = () => fillPage(document, migrate(person), { job, startingUp: true });
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let result = await fill();
  for (let i = 0; result.replaced && i < 2; i++) {
    await pause(500);
    result = await fill();
  }
  await pause(1100);
  const shown = (f) => {
    const el = f.el;
    if (f.kind === 'radio' || f.kind === 'checkgroup')
      return f.options
        .filter((o) => o.el.checked || o.el.getAttribute('aria-pressed') === 'true')
        .map((o) => o.text)
        .join(' + ');
    if (f.kind === 'select') return el.selectedOptions[0]?.text ?? '';
    if (f.kind === 'file') return el.files?.[0]?.name ?? '';
    if (f.kind === 'checkbox') return el.checked ? 'TICKED' : '';
    return el.value || el.closest('[class*="control"]')?.textContent || el.textContent || '';
  };
  const now = scan(document).map((f) => ({ label: f.label, kind: f.kind, value: shown(f).trim().slice(0, 60) }));
  return {
    job: { company: job.company, position: job.position, countries: job.countries?.join('+') },
    adapter: result.adapter,
    fields: result.fields.map((f) => ({
      ...f,
      kind: now.find((n) => n.label === f.label)?.kind,
      value: now.find((n) => n.label === f.label)?.value,
    })),
  };
}

async function main() {
  const wanted = process.argv.slice(2);
  const names = Object.keys(SYSTEMS).filter((name) => !wanted.length || wanted.includes(name));
  const found = await Promise.all(
    names.flatMap((name) => {
      const [companies, list] = SYSTEMS[name];
      return companies.map((c) =>
        list(c).then(
          (urls) => urls.map((url) => ({ name, url })),
          () => [],
        ),
      );
    }),
  );
  // Up to three postings per system keep the run at about a minute.
  const perSystem = {};
  const pages = found.flat().filter(({ name }) => (perSystem[name] = (perSystem[name] ?? 0) + 1) <= 3);
  const code = await engine();
  const browser = await chromium.launch();
  const lines = [];
  const visit = async ({ name, url }) => {
    const context = await browser.newContext({ locale: 'en-US', bypassCSP: true, serviceWorkers: 'block' });
    let filling = false;
    await context.route('**/*', (route) => {
      const request = route.request();
      if (!filling || request.method() === 'GET' || LOOKUPS.test(request.url())) return route.continue();
      // Workable sends a CV off as soon as it is attached, and shows an error page instead of the form if that fails.
      if (FILE_STORES.test(request.url()))
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
      return route.abort();
    });
    const page = await context.newPage();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: PAGE_LIMIT_MS });
      await page.waitForSelector('input:not([type=hidden]):not([type=search])', { timeout: 9000, state: 'attached' });
      // Server-rendered forms throw away what is typed before their page code has taken over.
      await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(1000);
      filling = true;
      const out = [];
      for (const frame of page.frames()) {
        await frame.evaluate(code).catch(() => {});
        const r = await Promise.race([
          frame.evaluate(tryFill, PERSON).catch((e) => ({ error: String(e).slice(0, 200) })),
          new Promise((r) => setTimeout(() => r({ error: 'timed out' }), PAGE_LIMIT_MS)),
        ]);
        if (r?.fields?.length || (r?.error && frame === page.mainFrame())) out.push(r);
      }
      lines.push({ name, url, out });
    } catch (error) {
      lines.push({ name, url, out: [], error: String(error.message).split('\n')[0] });
    } finally {
      await context.close();
    }
  };
  const queue = [...pages];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (queue.length) await visit(queue.shift());
    }),
  );
  await browser.close();

  lines.sort((a, b) => a.name.localeCompare(b.name));
  for (const { name, url, out, error } of lines) {
    console.log(`\n### ${name}  ${url}${error ? `  !! ${error}` : ''}`);
    for (const r of out) {
      if (r.error) console.log(`  !! ${r.error}`);
      else
        console.log(
          `  adapter=${r.adapter} company=${r.job.company} position=${r.job.position} countries=${r.job.countries}`,
        );
      for (const f of r.fields ?? [])
        console.log(
          `  ${f.outcome.padEnd(9)} ${String(f.key ?? '-').padEnd(18)} ${String(f.kind).padEnd(10)} ${f.label.slice(0, 90)}  =>  ${f.value ?? ''}`,
        );
    }
  }
}

await main();
