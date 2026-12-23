# Debug plan

How bugs in LocalApply are looked for, what the hunt after 0.10.3 found, and what is still open. First run: December 2026, on 0.10.3.

A form filler has one kind of bug that matters more than the rest: an answer that is wrong and looks right. An empty box gets noticed before Submit; a wrong "Yes" to a visa question doesn't. So findings are ranked by what they do to an application, not by how hard they are to fix:

1. **Wrong answer** given in the applicant's name.
2. **Lost or exposed data**: the profile, the log, or what the applicant typed.
3. **Nothing filled** where LocalApply claims to work.
4. **Left open or awkward**: a box it could have filled, a confusing notice.

## How to look

| Pass               | What it catches                                                | How                                                                                                                                                                                                                                                          |
| ------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Read the rules  | Words that match too much ("experience", "city", "via", "cap") | For each key, write down questions that contain its word but ask something else, in all eight languages. Each becomes a test.                                                                                                                                |
| 2. Follow the data | Values changed on the way: salary, phone, dates, countries     | Take one odd profile (`tests/fixtures/applicant.json`) and check what each box receives, including length limits and pickers.                                                                                                                                |
| 3. Break the page  | Late scripts, wiped fields, shadow roots, disabled groups      | Fixture pages that behave badly on purpose, in jsdom and in the end-to-end test.                                                                                                                                                                             |
| 4. Use it wrongly  | Races, double clicks, two tabs, undo halfway, a wrong import   | Go through each message in `src/core/messages.ts` and ask what happens when it arrives twice, late, or from another tab.                                                                                                                                     |
| 5. Real postings   | Everything nobody thought of                                   | `npm run audit:live` fills public forms for a made-up person and prints every field. Read it line by line; "filled" is not the same as right. Look at the regenerated store screenshots too: one of them showed the employer and the job swapped in the log. |
| 6. Compare         | Missing features, recurring complaints                         | Read the reviews of other autofill extensions, then try the complaint on LocalApply.                                                                                                                                                                         |

Every bug gets a failing test before its fix: `tests/unit/audit.test.ts` for passes 1 to 4, `tests/unit/live.test.ts` for bugs seen on real postings. Before the fixes, 25 of the first 27 audit tests failed.

### The live audit

```bash
npm run audit:live                  # every system
npm run audit:live -- lever ashby   # only these
```

It opens public postings with the engine from `src/`. The applicant is invented, nothing presses Submit, and once filling starts every request that could send something is blocked. It takes about a minute. Postings come and go, so a system that loads nothing is not a failure by itself; read the reason it prints.

Run it before each minor release and after any change to `src/engine/` or `src/adapters/`.

## Found and fixed

### 1. Wrong answers

| Finding                                                                                                                                                                 | Where                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| "Do you need our support with a work permit?" was answered as "Are you allowed to work?", so "No" became "Yes"                                                          | rules, `resolve.ts`        |
| "Are you authorised to work in the United States?" got the "yes" saved for the country the applicant lives in                                                           | `countries.ts`, `index.ts` |
| "The country where this job is located" was taken for the applicant's own. On the live forms that said "No sponsorship needed" for jobs in Singapore, the UK and the US | `countries.ts`, `job.ts`   |
| Of several kinds of "Yes" ("Yes, permanent / Yes, temporary") the first was chosen                                                                                      | `choice.ts`, `permit.ts`   |
| "Authorised to work without sponsorship" was taken for a sponsorship question                                                                                           | `resolve.ts`               |
| Total years of experience were given for a single skill, and a number could pick a position in a list of ranges                                                         | rules, `ranges.ts`         |
| "Do you need help relocating?" was answered with the willingness to relocate                                                                                            | rules                      |
| The applicant's name went into "Name of school", "Name of employer" and similar                                                                                         | rules                      |
| "65.000", "65,5k" and "65 000" were misread                                                                                                                             | `resolve.ts`               |
| A yearly salary went into boxes that ask for a monthly or hourly one. It is not converted: a year has 12, 13 or 14 payments                                             | `period.ts`                |
| A value too long for its box was cut short instead of left out                                                                                                          | `fill.ts`                  |
| The leading 0 stayed behind a country code; the phone country followed the address instead of the number                                                                | `resolve.ts`, `index.ts`   |
| A town was matched to its namesake in another country ("Berlin, CT, USA")                                                                                               | `index.ts`                 |
| The CV was attached to photo uploads and to uploads that name another document                                                                                          | `uploads.ts`               |
| {company} became a place, a heading or the job board's name on Lever, Workable and Personio                                                                             | `job.ts`                   |
| {company} became "Application form" on softgarden                                                                                                                       | `job.ts`                   |
| "Mr" went into the box for an academic title on Umantis                                                                                                                 | rules                      |
| "Company website" was ticked as the source of the application because the profile has a website                                                                         | `match.ts`                 |
| Boxes that exist to catch bots were filled, which can get an application discarded                                                                                      | `trap.ts`                  |
| When the form also asks for the current employer, the first job block got the second job                                                                                | `index.ts`                 |

### 2. Lost or exposed data

| Finding                                                                                                      | Where                            |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| Importing any other JSON file replaced the profile with an empty one                                         | `schema.ts`, `BackupSection.tsx` |
| Two saves at the same moment (log entry, saved answers) could overwrite each other                           | `background.ts`                  |
| Closing the profile page right after typing lost the last change                                             | `useProfile.ts`                  |
| The form copy for bug reports still held chosen options and some typed text                                  | `snapshot.ts`                    |
| A box the applicant had emptied was filled again when the next step appeared                                 | `content.ts`                     |
| Step filling went on for as long as the tab stayed on the site, also on pages with a password or card number | `core/fill.ts`, `content.ts`     |
| Two jobs applied for on one address on the same day became one log entry                                     | `applications.ts`                |
| A chat or newsletter in a frame of another site got name, email and phone number                             | `index.ts`, `content.ts`         |
| Log links lost the part that names the job; now that part alone is kept                                      | `applications.ts`                |

### 3. Nothing filled

| Finding                                                                                                    | Where                  |
| ---------------------------------------------------------------------------------------------------------- | ---------------------- |
| Lever was taken for Greenhouse, because both use the same form id                                          | `adapters/`            |
| LinkedIn's Easy Apply window was not found inside a shadow root; without it, the page around it was used   | `adapters/linkedin.ts` |
| Forms inside a wrapper whose class mentions cookies were skipped                                           | `scan.ts`              |
| Yes/no questions made of two buttons (Ashby) were not seen as questions                                    | `choice.ts`            |
| Text was wiped by pages whose own code starts after the fill                                               | `stay.ts`              |
| Lists that load from a server or open a moment after focus stayed empty                                    | `fill.ts`              |
| Only 17 countries were known by name                                                                       | `countries.ts`         |
| Dropdowns stayed empty when the page's own code started late                                               | `index.ts`, `fill.ts`  |
| Dropdowns made with select2 (d.vinci) stayed empty, because they point at themselves instead of their list | `fill.ts`              |
| Permit questions that list statuses stayed open                                                            | `permit.ts`            |
| A CV that the page sends off at once (rexx) was reported as not attached                                   | `fill.ts`              |

### 4. Left open or awkward

- On a slow computer, a page that wiped its form or drew it anew in the middle of a fill (Greenhouse) stayed empty. Found by running the live audit on a busy machine; slowing the browser down on purpose (`Emulation.setCPUThrottlingRate`, 4 to 10 times) shows it every time.
- Undo left questions behind that had only appeared because of an answer.
- For a form in a tall frame, the notice with Undo and the card that offers to save answers appeared at the bottom of the frame, out of sight.
- Veteran questions that offer statements instead of yes and no stayed open.
- The popup mixed in results from other tabs.
- The CSV export showed broken umlauts in Excel.
- The same file could not be imported twice in a row.
- A picked "Yes" or "No" was never offered for saving, because the profile holds a yes and a no of its own.

## Tried on real postings

Filled for a made-up person, never submitted, in December 2026.

| System                                                                                                  | State                                                                                            |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Ashby, Greenhouse, Lever, Personio, Recruitee, Teamtailor, Workable, softgarden, d.vinci, rexx, Umantis | Filled; every line of the output read                                                            |
| SmartRecruiters                                                                                         | Both pages opened by hand and their controls tried; the filling itself ran on a copy of the form |
| Workday                                                                                                 | Filled on a real form up to step 4 of 5; the last step needs the company's terms accepted        |
| LinkedIn Easy Apply                                                                                     | Steps 1 to 3 looked at; the filling itself ran on a copy of the form                             |
| SAP SuccessFactors, Taleo, iCIMS                                                                        | Not tried: they want an account first. Built from their markup and fixtures only                 |
| JOIN                                                                                                    | Tried by the maintainer by hand: works                                                           |

## Still open

Most useful first.

| #   | What                                                                                                                                         | Rank | Idea                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------- |
| 1   | SuccessFactors, Taleo and iCIMS have never been tried on a real posting.                                                                     | 1, 3 | One applicant account per system, by hand, with **Save a copy of this form** at every step as a fixture. |
| 2   | When a posting names only a town ("Munich"), permit questions about "the country of this job" stay open.                                     | 4    | Compare the town with the applicant's own; a list of towns would be guesswork.                           |
| 3   | Notice periods in lists ("3 months to the end of the quarter") are matched by their words only.                                              | 4    | Read number and unit, and choose only when one option has both.                                          |
| 4   | Undo can't return a pair of yes/no buttons to "nothing chosen", or take back a file the page has already sent off. It says so in the notice. | 4    | Limit of the page; keep the notice.                                                                      |

## What others get criticised for

From the reviews and comparisons of Simplify, JobWizard, SpeedyApply, OwlApply and others:

- **AI that makes up answers.** LocalApply only writes what the applicant saved. Keep it that way, and prefer leaving a box open over guessing.
- **Billing and accounts.** There is neither. This is the clearest difference and belongs at the top of the store pages.
- **Fields left out on multi-step forms**, Workday above all. That makes trying the systems behind a login the most valuable item for new users.

Sources: [a comparison of eight tools](https://dev.to/bigfiiish/simplify-alternatives-in-2026-8-tools-compared-by-what-each-one-says-it-does-1f5n), [a Simplify review](https://www.weekday.works/post/simplify-jobs-review), [Simplify's reviews on Firefox](https://addons.mozilla.org/en-US/firefox/addon/simplify-jobs/reviews).
