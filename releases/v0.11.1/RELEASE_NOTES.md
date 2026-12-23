# LocalApply 0.11.1

Released 2026-12-23.

### Fixed

- LinkedIn Easy Apply, tried on a real form for the first time: yes/no questions weren't recognised, and the notice with Undo was stuck behind LinkedIn's window.
- Workday, tried on a real form for the first time: searchable lists such as "How Did You Hear About Us?" and "Country Phone Code" got text typed into them and nothing chosen. They are searched and chosen from now.
- Workday: a job's location was the applicant's home town, its dates stayed empty, and a company's own questions weren't read at all.
- SmartRecruiters, tried on a real form for the first time: town, phone country, job title, company and school are chosen from their lists, and the questions on the second page are read and answered. Before, all of these stayed empty.
- SmartRecruiters: dates are written the way its boxes read them; any other order became January of that year.
- SmartRecruiters: the CV goes into the CV upload only, and jobs are added one at a time, since the page leaves an empty entry behind otherwise.
- "No matches" in a list is never taken for the answer "No".
- Years of experience are looked up in the whole list, so "4 to 8 years" is found in lists you can search, too.
- Undo empties boxes the page has replaced in the meantime, instead of only saying so.
- Pressing Fill twice no longer uploads the CV twice where the page takes it at once (Workday).
- "Add" buttons for more jobs and schools are found on Workday.
- A saved answer such as "LinkedIn" now also finds the option "Linkedin", in every dropdown.
