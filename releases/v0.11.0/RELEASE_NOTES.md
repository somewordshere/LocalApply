# LocalApply 0.11.0

Released 2026-12-22.

A hunt for bugs across the whole extension; [docs/debug-plan.md](https://github.com/somewordshere/LocalApply/blob/main/docs/debug-plan.md) has the method, every finding and what is still open.

### Added

- Yes/no questions made of two buttons (Ashby), place boxes that suggest towns while you type (Lever, Ashby), and years-of-experience ranges ("5-7 years") are filled.
- Every country is recognised by name in all eight languages, in address and phone-code pickers; before, it was 17.
- The profile says whether your salary is per year or per month (per year unless you change it). Lists such as "pro Jahr / pro Monat" beside the amount are set to match.
- "Right to work through" on the profile page: citizenship, permanent residence, or a residence or work permit. Forms that list these instead of asking yes or no get the one that is true of you, and stay open when none is for certain.
- Links at the end of the profile page to rate LocalApply and to report a problem.
- `npm run audit:live` tries the engine on public postings of eleven application systems, now with softgarden, d.vinci, rexx and Umantis, and prints what each field received. It uses a made-up applicant and can't send anything.

### Changed

- Filling the next steps of an application stops after an undo, after half an hour without a new step, and on pages that ask for a password or card details. A later step fills only fields that are new, so a box you emptied stays empty.
- A value that is too long for its box is left out instead of cut short.
- A frame of another site inside the page, such as a chat or a newsletter, is filled only when it asks for something only an application asks for, or is the only form there and asks for more than a name and an address.
- The notice after a fill has a proper Undo button and a button to close it, and stays for 30 seconds instead of 12. The time stands still while you point at the notice or are in the popup.
- Links in the application log keep the part that says which job it is (`?gh_jid=…`), so they open the posting again. Everything else after the "?" is still left out.
- The store texts are rewritten in all eight languages and lead with what sets LocalApply apart: free, private, nothing made up. The names contain what people search for in each language.

### Fixed

- Questions about a work permit or visa for another country than the one in your address got the answer meant for home. They are now left for you, or answered from a saved answer. Questions about "the country where this job is located" go by the country the posting names, and are left for you when it names none.
- When a question offers several kinds of "Yes" ("Yes, permanent / Yes, temporary"), the first one was chosen. It is now left for you.
- Wrong answers: needing help with a work permit was read as being allowed to work; "authorised without sponsorship" as a sponsorship question; needing relocation help as willingness to relocate; the total years of experience were given for a single skill; the applicant's name went into boxes for a school or employer.
- A yearly salary went into boxes that ask for a monthly or hourly one, and the other way round. Such a box is now left for you, or filled from a saved answer.
- Salaries written as "65.000", "65 000" or "65k" were misread, and the leading 0 stayed in phone numbers behind a country code. The phone country now follows the number instead of the address.
- A town could be matched to its namesake in another country.
- The CV was attached to photo uploads and to uploads that ask for another document.
- Boxes meant to catch bots were filled.
- Lever forms were taken for Greenhouse ones, LinkedIn's Easy Apply window wasn't found inside a shadow root, and forms in a wrapper whose class mentions cookies were skipped.
- Answers disappeared on pages that start their own code after the fill; they are now put back, unless you changed them yourself. Dropdowns that don't open yet are tried once more. On a slow computer, where such a page wipes its form or draws it anew while the fill is still going, the answers are given again, too.
- {company} and {position} came out wrong on Lever, Workable, Personio and softgarden, where a letter could begin with "Dear Application form team".
- Dropdowns on d.vinci stayed empty, a CV that rexx had already taken was reported as missing, and Umantis got "Mr" in the box for an academic title.
- A "Yes" or "No" you picked for a question LocalApply doesn't know was never offered for saving.
- Importing a file that isn't a LocalApply export replaced the profile with an empty one. It is now refused.
- Changes made right before closing the profile page, or at the same moment as a fill, could be lost.
- Two jobs applied for at the same address on one day were logged as one.
- The copy of a form for bug reports could still contain chosen options and typed text.
- On pages that embed their form from another site, the notice with Undo appeared at the bottom of the form, usually out of sight. It is now always in the corner of the window and counts all parts of the page together. The card that offers to save your answers had the same problem and now stays in the visible part of the form.
- Undo left questions behind that had appeared because of an answer.
- The popup mixed in results from other tabs, and the CSV export showed broken umlauts in Excel.
