# Changelog

## 1.1.0 - 2026-12-08

### Fixed

- **The position history could not be read.** The `Date (ISO)` and `Date` cells were written as plain strings, so Google Sheets turned them into real dates; the history reader then saw "Tue May 05 2026 ..." instead of `2026-05-05`, skipped every row and reported "No checks logged for this keyword yet", and the history report, group movement and change indicators were all empty. Dates are now stored as text, and history rows that Sheets had already turned into dates (written by earlier builds) are read correctly in the spreadsheet's time zone.
- Text you type was written as typed, so a keyword, domain, topic or note such as `=IMPORTXML(...)`, `=HYPERLINK(...)` or `=1+1` became a live formula (and `2024` a number); keywords with such text could also vanish from the sheet. All typed text is stored as text.
- The SEO report put positions 31 to 100 in no group while counting them in the average, cut text positions such as `12.7` to 12 without saying so, rounded the average to a whole number, and read the first column whose header merely contained "keyword" or "position". It now counts 31-100 as its own group, reports blank cells, positions that are not whole numbers and positions above 100 separately instead of changing them, shows the average to one decimal and reads the Keyword and Position columns by name.
- **SEO Report** and **Settings** in the menu opened the same sidebar tab as the dashboard. Each menu item now opens its own tab (Console, SEO Report and Settings have their own items).
- The sidebar loaded Google Sans and Material Icons from Google Fonts (icon names appear as words when the request is blocked), switched tabs with inline `onclick` and the browser's global `event`, and removed every message, errors included, after eight seconds. It now uses system fonts and text labels (no third-party requests), tab buttons with keyboard support and no global `event`, and messages that stay until the next action.
- Assigning an intent or a topic rewrote the whole Intent and Topic columns from values read earlier, so a formula or value in a row that was not selected could be replaced. Only the selected rows are written, one call per run of neighbouring rows.
- Nothing prevented two people from interleaving writes (adding keywords, logging checks, assigning groups, changing competitors, the history report); these now run under the document lock.
- The keywords-per-add limit was only checked in the sidebar, keywords of any length were accepted, and a time zone such as `Mars/Phobos` passed the format check and then made every later date fail. The server checks the limit (at most 500) and the length (200 characters), rejects zones the platform does not know, and a default domain pasted as a URL is reduced to its host.
- The sidebar's width of 380 px was ignored by Google Sheets (sidebars are 300 px wide); the layout is built for 300 px.
- Errors were shown as `Error: Error: ...`; the prefix is removed.

### Added

- **Search Console (optional, on demand)**: the Console tab and the *Search Console Check* menu item list the Search Console properties of your Google account (verified ones) and, for the keywords on your tracking sheet whose Domain belongs to the chosen property, read Google's clicks, impressions, click-through rate and average position for the last 7, 28 or 90 days, the period before, the change and the page with the most clicks, with optional country and device filters. One row per keyword is appended to its own sheet, `KeywordFlow Search Console`; a keyword with no data is *not found* (or *lost*), never zero; the Position column and the history are never touched; a sheet with that name that holds other data is never used. Failures (expired sign-in, no access, API not turned on, unknown property, quota) are shown as messages and write nothing.
- **Keyword ideas from your site's real searches**: searches the property already appears for that you do not track yet (average position 4 to 20, top 10 or any; minimum impressions; text filter), each with an Add button.
- **Help dialog** (it was a message box) with step-by-step instructions, and `onInstall`.
- Messages in the sidebar and keyboard access to the tabs; the report shows what it left out.
- Unit tests (`test/keywordflow.test.mjs`), a fake Search Console API for the tests, browser flow tests (`test-ui/keywordflow-flows.test.mjs`), README, TESTING.md and the marketplace listing data.

### Changed

- The manifest asks for `spreadsheets.currentonly`, `script.container.ui` and `script.external_request` (as before) and adds the read-only `webmasters.readonly` scope for the Console tab; the manifest no longer pins a time zone (`Etc/UTC`).
- The history time zone still defaults to the spreadsheet's time zone (you can choose another one in Settings).
- The README no longer says that no Google source of ranking data exists: Google Search Console is such a source for your own site, and it is optional.

### Removed

- Nothing of the August 2026 feature set. The scheduled daily or weekly update that an independent review had added was **not** carried over: version 1.0.0's automation was removed on purpose (it wrote invented numbers and emailed them), and a schedule would need the `script.scriptapp` scope again. Likewise the comparison of several of your Search Console properties was not carried over (the Rivals tab holds competitor numbers you enter yourself).

## 1.0.0

- Original release: sidebar with keyword tracking, competitor analysis, keyword research, SEO report, automated tracking and settings. Its rankings, search volumes, competitor numbers and daily emailed summaries were generated with `Math.random()` and are gone.
