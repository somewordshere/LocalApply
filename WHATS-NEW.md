# What's new in LocalApply

Changes you can see, newest first. The technical history for developers is in [CHANGELOG.md](CHANGELOG.md).

## 0.11.1 · December 23, 2026

LocalApply was tried on real application forms on Workday, LinkedIn and SmartRecruiters, and what went wrong there is fixed.

- **Workday:** searchable lists, the dates and places of your jobs, and the company's own questions are filled now.
- **LinkedIn Easy Apply:** yes/no questions are recognised, and the notice with Undo is no longer hidden behind LinkedIn's window.
- **SmartRecruiters:** town, phone country, jobs, schools and the questions on the second page are filled now. Save each job there before you add the next.
- **Fewer wrong answers:** a "No matches" line in a list is never taken for "No", and your CV is no longer uploaded twice when you press Fill again.
- **Undo** also empties boxes the page has redrawn in the meantime.

## 0.11.0 · December 22, 2026

A big round of bug hunting: LocalApply was tried on real application forms from eleven systems, and many bugs that turned up are fixed.

- **Work permit questions are answered with more care.** They go by the country they ask about. If it is another country than yours, or the page doesn't say which, the question is left for you.
- **Two new details in your profile:** whether your salary is per year or per month, and what your right to work rests on (citizenship, permanent residence or a permit). Forms that ask for these get the right choice; a form that wants another salary period is left for you.
- **Undo is easy to find:** after a fill, a notice in the corner of the window has an Undo button and stays for 30 seconds. On career pages with an embedded form it used to be out of sight, and so was the card that offers to save your answers.
- **More gets filled:** yes/no buttons, place boxes that suggest towns, ranges such as "5-7 years", and every country by name in all eight languages.
- **Fewer wrong answers:** your total years of experience no longer stand in for a single skill, your name stays out of boxes for a school or employer, your CV out of photo uploads, and salaries like "65.000" and phone numbers with a leading 0 come out right.
- **Answers stay put** on pages that are still loading when you fill them, and dropdowns that open late are tried again.
- **Chats and newsletters** beside an application no longer get your details.
- **Your data is safer:** importing the wrong file can't empty your profile any more, and changes made right before closing the profile page are kept.
- **Your application log** links back to the right job on more sites and keeps two jobs from one day apart.

If you used LocalApply before, open your profile once and check the two new fields under **Job preferences**.

## 0.10.3 · December 8, 2026

- Fixed: nothing was filled on some application sites, including Umantis application forms, used by many German and Swiss employers. LocalApply mistook the whole page for a cookie notice and left it alone.

## 0.10.2 · October 28, 2026

- No changes you can see: this version has the same features as 0.10.1.

## 0.10.1 · October 28, 2026

- The practice form on the welcome page now shows a fill with a made-up applicant, typed in box by box, so you can watch what LocalApply does before you have set up your profile. Your own details are never used there.

## 0.10.0 · October 28, 2026

- **Applications over several pages:** after you fill the first step, LocalApply fills the next steps of the same application as they appear, on that site. Turn it off in the popup under "Keep filling the next steps". It still never presses Next or Submit.
- **Your log is a small tracker:** give each application a status (applied, interview, offer, rejected) and your own notes, and read the job description again later, kept from the posting. The popup shows the status when you open a company you applied to before.
- **More job blocks:** when a form has fewer job or school blocks than your profile, the popup offers to add them with the form's own Add button and fill them.
- **Why wasn't something filled?** The popup can now show every field and what happened to it, and save a copy of the form, without what you typed, to attach to a bug report.
- **Answers from dropdowns and choices** are learned too, and you can right-click a field and choose **Save what's in this field as an answer**. Your saved answers can be searched and show how often they were used.
- **Try it on the welcome page:** a practice form shows what a fill does before you use a real application.
- Workable, iCIMS, Taleo, softgarden, d.vinci, rexx, Umantis and JOIN are now recognised.

## 0.9.1 · October 28, 2026

- Dropdowns on the profile page, the popup and the welcome page have a new arrow that matches the other boxes and your colour theme.
- The phone boxes on the profile page line up with the fields above and below them.
- The welcome page title looks crisp again in dark mode.

## 0.9.0 · October 28, 2026

- **LocalApply learns your answers.** After a fill, type your answer to a question it couldn't answer, such as "Why do you want to join us?", and a small card in the corner offers to save it. Check it, change it or leave it out, then press Save; the next form that asks gets it. The company name and job title in your answer are swapped for {company} and {position}, so it fits the next employer. Nothing is kept unless you press Save.
- **Fill any single field:** right-click a form field and choose **Fill this field with** to pick one of your details or saved answers.
- **Applied there before?** When you open LocalApply on a job page, it tells you if your application log already has that company, with the dates and job titles.
- **A welcome page** opens when you install LocalApply and explains how it works in three steps. Find it again on the profile page under **How LocalApply works**.

## 0.8.2 · October 26, 2026

- A new icon: a small filled-in form with a check, in your toolbar, the popup, the profile page and the store pages. It still follows the colours you choose on the profile page. Nothing else changes.

## 0.8.1 · October 22, 2026

- The extension's name and description in your browser and on the store pages now say up front that LocalApply is free and needs no account or subscription. Nothing else changes.

## 0.8.0 · October 22, 2026

- **Work experience** and **Education** are now lists: add every job and school with dates, newest first. Forms that ask for several jobs or schools get one per block, in that order. Add the blocks on the form first, then fill. Your current job and school from before are already in the lists.
- **Several profiles**: keep one per language or kind of job, such as a German CV. Make a new one (empty or as a copy) at the top of the profile page, and choose which one fills in the popup.

## 0.7.0 · October 22, 2026

- New **Languages** card: add the languages you speak and how well. Forms that ask for your languages, or how good your German or English is, get the right answer in their own wording.
- New in **Job preferences**: driving licence and classes, willingness to travel, and a minimum and maximum salary for forms that ask for a range.
- Write **{company}** and **{position}** in your cover letter or saved answers, and LocalApply puts in the employer and job title from the posting. If the page doesn't say, that text is left for you instead of being filled with a gap.
- New **Applications** section: every form you fill is noted with date, company, job title and link, so you know where you applied. It stays in your browser; turn it off, clear it or export it as a spreadsheet file.

## 0.6.2 · October 22, 2026

- After you install LocalApply, the profile page opens by itself, with a short note on where to start.
- The LocalApply button in the toolbar takes the colour of the palette you chose, and so does the logo in the popup and on the profile page.
- The store pages and the extension's name in your browser are now in all eight languages.

## 0.6.1 · October 22, 2026

- New **Theme** switch at the top of the profile page: **System**, **Light** or **Dark**. System follows your computer's setting, as before; Light and Dark keep LocalApply that way whatever the computer uses. The popup, dropdowns and date pickers follow your choice.

## 0.6.0 · October 22, 2026

- The phone number has three boxes that fill each other in: **Country code**, **Number** and **Full number**. Type +48791532218 into Full number and the code and number appear on their own; change either part and the full number follows.
- New **Sexual orientation** in the voluntary disclosures. Like the others, it stays blank unless you set it and is only used when a form asks.
- On wide screens the profile sits in the middle of the window, with the list of sections to its left.

## 0.5.0 · October 22, 2026

- New **Highest education level** on the profile page, from high school to PhD. LocalApply picks the matching option when a form asks, in any of its eight languages, and also uses it for **Degree** dropdowns that list levels such as Bachelor and Master. An MBA counts as a master's on forms that don't list it.
- Five colour palettes: Forest, Ocean, Plum, Clay and Graphite, each with a dark version. Pick one with the swatches at the top of the profile page; the popup and the message shown after filling use it too.

## 0.4.1 · October 21, 2026

- A security release with no visible changes: the part of the interface toolkit that could write raw HTML into a page is now removed from the extension.

## 0.4.0 · October 20, 2026

- LocalApply speaks your language: the profile page, the popup and the message shown after filling are in English, German, French, Spanish, Italian, Dutch, Portuguese or Polish. It starts in your browser's language; change it with the **Language** menu at the top of the profile page.
- A new look in light and dark mode, with a warm paper-and-ink palette and new typefaces.
- The profile page reads like one document with numbered sections. An index beside it shows how much of each section is filled in.
- After each change, **All changes saved** briefly turns green with a check mark.

## 0.3.0 · October 16, 2026

- Enter your phone number either as country code and number in two boxes, or as one full number such as +442079460123. Forms that ask either way are filled.
- When a form doesn't show which date order it expects, dates are filled as DD-MM-YYYY.

## 0.2.1 · October 16, 2026

- The Firefox version can now be installed from addons.mozilla.org. If you installed an earlier version by hand, export your profile before updating and import it afterwards.

## 0.2.0 · October 16, 2026

- New **Undo**: in the popup and in the message shown after filling, it puts every filled field back the way it was.
- Outlines differ in line style as well as colour: solid green for filled, dashed amber for questions that need you. The popup explains them.
- The section links and the save status on the profile page stay in view while you scroll.
- Many fixes: visa questions answered with the opposite answer, address line 2 filled with the street, searchable dropdowns that only tried your exact wording, rich text boxes that looked filled but submitted empty, and more.

## 0.1.0 · October 14, 2026

- First release, for Chrome, Edge, Brave and Firefox.
- Save your details once on the profile page: personal details, address, links, salary, notice period, start date, work authorisation, education, CV and cover letter.
- Fill a form with one click from the toolbar, or with **Alt+Shift+F**. LocalApply never submits a form and never ticks consent boxes.
- Recognises form labels in eight languages and works with Greenhouse, Lever, Ashby, Workday, Personio, SmartRecruiters, SAP SuccessFactors and LinkedIn Easy Apply as well as ordinary career pages.
- Questions it can't answer are listed in the popup, where you can save an answer for next time.
