# KeywordFlow test report

Version 1.1.0, tested 2026-12-08. This version starts from the owner's August 2026 revision, which turned KeywordFlow into an honest manual tracking worksheet (keyword list, position history, groups, competitor columns, report, optional SerpApi), and adds the fixes of an independent review and an optional Google Search Console source.

## How it was tested

| Layer | Command | What it covers | Result |
|---|---|---|---|
| Static checks | `npm run check` (also part of `npm test`) | Syntax, sidebar to server wiring, menu handlers, Apps Script API usage typechecked against `@types/google-apps-script`, manifest scopes, inline handlers, unescaped `innerHTML` | 0 errors, 0 warnings |
| Runtime smoke tests | `npm test` | The add-on loads, `onOpen` builds the menu in `AuthMode.NONE` and `FULL`, `onInstall` works, every menu item runs on a sample spreadsheet, alone and one after another | pass |
| Unit tests | `npm test` (`test/keywordflow.test.mjs`) | 17 tests, listed below | 17/17 pass |
| Browser tests | `npm run test:ui` | The generic walk opens the sidebar and Help and clicks every button; `test-ui/keywordflow-flows.test.mjs` runs three flows at 300 px width | pass |
| The owner's checkers | `tools/*.js` of the August revision on the final `src/` | see "The owner's checkers" | clean, with one disagreement explained |

Totals: `npm test` 32 tests, 32 pass, 0 fail; `npm run test:ui` 6 tests, 6 pass, 0 fail.

The Search Console API is replaced by a fake (`test/fake-search-console.mjs`) that answers `sites.list` and `searchAnalytics.query` from a small data set, applies the request's dates, dimensions and filters like the real API, and checks every request (the `Authorization: Bearer` token from `ScriptApp.getOAuthToken()`, `muteHttpExceptions`, POST with JSON, only documented fields, a row limit of at most 25,000, regular expressions under 4,096 characters). The add-on's clock is fixed at Dec 1, 2026. SerpApi is replaced by the mock's `fetch` option. The real APIs were not called from this environment (see the manual checklist).

### Unit tests (`test/keywordflow.test.mjs`)

1. **Menu, sidebar tabs and Help**: the seven menu items in `AuthMode.NONE`; each menu function opens the sidebar on its tab; no third-party font or icon references; Help shows the version; nothing is created in the spreadsheet until the user asks.
2. **Tracking sheet setup** only adds columns: an older sheet keeps its data; running it twice adds nothing.
3. **Adding keywords**: text stored as text (formulas, `2024`, `+5`), duplicates ignored regardless of case, blank lines dropped, the per-add limit, the length limit; a refused add writes nothing.
4. **Position checks**: validation (keyword, status, whole-number position, ISO date); invalid checks create no sheet; rows stored as text with source `manual`; *not ranking* stored as itself; change indicators (new, up, lost, none, returned, unchanged) with labels and the dates compared; one series per keyword and domain.
5. **History from older builds** (ISO cells that Sheets turned into dates) is read in the spreadsheet's zone; an unusable date is skipped and counted; new rows are appended to the older sheet.
6. **History report sheet**: one row per keyword, formula-like keywords stored as text, rewritten (not duplicated) on the second run, an explanatory error without history.
7. **Groups**: validation of intent and topic, only the matching rows are written (a formula in a row that is not selected survives), selection scope, movement counts and the "since" date per group.
8. **Competitor columns**: add (column letter in the message), duplicates, length, comparison with gap and blank / not-a-number labels, rename keeps the data, remove asks YES/NO and names the column and the number of cells, and deletes only after YES.
9. **SEO report**: every bucket (top 3, 4-10, 11-20, 21-30, 31-100), blank, unreadable (`12.7`, `n/r`, `0`) and above 100 counted separately, the average to one decimal, the best positions and the opportunities.
10. **Keyword ideas**: patterns only (no volume, CPC, competition or difficulty), de-duplicated, validated (none, more than 20, too long).
11. **SerpApi**: off by default, a key is required to turn it on, stored in user properties (not document properties), never returned (masked), an empty key field keeps the stored key, the request, the written `api` row and each failure (HTTP 429 with the key scrubbed from the message, error field, no organic results, no result on the domain, no position) writing nothing.
12. **Settings**: the time zone defaults to the spreadsheet's, invalid zones and limits are rejected, a default domain given as a URL is reduced to its host, the ISO date column is always `yyyy-MM-dd` while the display column follows the chosen order, the date of a check made today is in the chosen zone.
13. **Search Console properties and errors**: verified properties only with readable labels; 401, 403 (API off and other), 404, 429, 500 and unreadable bodies each give an actionable message; the settings are validated and the URL-prefix property gets its trailing slash.
14. **Search Console check**: the tracked keywords of the property only (the other domain's keyword is left out), found / new / lost / not found with clicks, impressions, positions and top page, three requests, rows in the dedicated sheet with number formats, *not found* stored as empty cells and never zero, the Position column and the history untouched, a second check appended.
15. **Filters and failures**: country and device in every request, a failed check writes nothing, no matching domain gives a clear message, a user's own sheet with the name is never overwritten.
16. **Search Console ideas**: not tracked, most impressions first, positions 4-20 / top 10 / any, text filter, minimum impressions, validation.
17. **Manifest and honesty**: the four scopes, `Etc/UTC`, and no `Math.random`, simulation, Gmail, triggers or fixed time zone in the code.

### Browser flows (`test-ui/keywordflow-flows.test.mjs`)

1. **The worksheet**: 300 px without horizontal scroll, eight tabs, no icon font; validation messages; keywords with an apostrophe, HTML and a formula (shown as text, none live); log two checks with a note containing HTML and read "up 3 places"; a "not ranking" entry gives "lost"; the history report; groups (intent and topic applied and counted); a competitor column and the comparison; the report after positions are typed into the sheet (average and what was left out); the Enter key opens a tab; an idea added with its button lands in the Keywords tab.
2. **Search Console tab**: the menu item opens on it, properties listed (unverified left out), the check with figures, change and "lost", settings remembered, filters saved, ideas with an Add button, the API-off message and an expired sign-in shown with usable buttons and nothing written, a mistyped property rejected.
3. **Settings and SerpApi**: an invalid zone is rejected, settings saved and the default domain fills the Keywords tab, the SerpApi button is disabled until a key is saved and enabled, the key never appears in the page, one SerpApi request per click, the `api` row appears in the history, the key can be deleted.

## What the owner's version had already fixed

Of the 25 bugs of the independent review, the owner's August revision had fixed 20 and 5 were still present.

| # | Bug | Owner's fix | Decision |
|---|---|---|---|
| 1 | `createMenu` with emoji, no Extensions menu | `createAddonMenu()` (Code.gs:31-43), emoji captions kept | Kept (emoji captions are the owner's choice) |
| 3 | Help pointed to settings that did not exist | An accurate alert (Code.gs:52-74) | Replaced by a Help dialog with step-by-step instructions |
| 4-7, 9, 10, 12, 15 | Random rankings, random competitors and keyword research, pauses, the report on the active sheet, header crash, discarded sort, clobbering of the active sheet | The simulated code was removed; honest manual worksheet with history, groups, rivals, report, patterns-only ideas | Kept; this is the owner's decision (no invented numbers) |
| 8 | Results written over the active sheet | Dedicated sheets, columns only ever added | Kept |
| 13-16 | Triggers deleted across spreadsheets, trigger hour, automatic clobbering, Gmail email | Automation, triggers and mail removed; scopes dropped | Kept. Not re-added (see "Features") |
| 17 | Settings that connected to nothing | Replaced by settings that are used (domain, limit, time zone, date format) and the optional SerpApi panel | Kept (the limit was only enforced in the sidebar: fixed below) |
| 20, 21 | Unescaped values, apostrophes in inline handlers | `escapeHtml` and `data-` attributes | Kept |
| 22, 23 | The report ran on the active sheet, automation used the settings domain | Report reads the tracking sheet; no automation | Kept |
| 25 | No manifest | A manifest with `spreadsheets.currentonly`, `script.container.ui`, `script.external_request` | Kept; `webmasters.readonly` added for the optional Console tab; time zone `Etc/UTC` |

## Bugs still present in the owner's version (fixed)

Owner's file:line refers to `/home/user/gsheet/KeywordFlow/` as received.

| # | Where (owner's) | Symptom | Fix |
|---|---|---|---|
| 2 | Code.gs:38, 40 | The menu items **SEO Report** and **Settings** both called `showSidebar`, so they opened the dashboard on the Keywords tab | One menu function per tab: `showReportSidebar`, `showSettingsSidebar`, `showSearchConsoleSidebar`; the sidebar reads its initial tab |
| 11 | Code.gs:1786-1878 | Positions 31 to 100 were in no group but in the average; text such as `12.7` was cut to 12 by `parseInt`; the average was rounded to a whole number; columns were found by `indexOf('keyword')` | A 31-100 group; non-whole positions counted as "not a whole number" and left out; the average to one decimal; columns by exact name |
| 18 | Sidebar.html:8-9 | Google Sans and Material Icons were loaded from Google Fonts (icon names print as words when blocked) | System font, text buttons, no third-party request |
| 19 | Sidebar.html:106-112, 550-553, 744-757 | Tabs used inline `onclick` and the global `event`; adding an idea switched tabs by hand | `data-tab` buttons with a delegated listener and keyboard support; `switchTab(name)` without `event` |
| 24 | Sidebar.html:1320-1323 | Every message, errors included, was removed after eight seconds | Messages stay until the next action |

## New bugs found in the owner's version (fixed)

| # | Where (owner's) | Symptom | Fix |
|---|---|---|---|
| N1 | Code.gs:797-818 (`kfAppendHistoryRows_`), 572-628 (`kfHistoryIndex_`, the `isoCol` read at 599) | The ISO date and the display date were written as strings, so Sheets stored real dates; the reader (`kfIsIsoDate_` on a `Date`) skipped every row. Reproduced in the mock: after two `logPositionCheck` calls, `getKeywordHistory` returned no entries and `skipped: 2`, and the report, groups and change indicators were empty | Dates written as text (`'` prefix); the reader converts date cells to `yyyy-MM-dd` in the spreadsheet's zone, so history written by earlier builds is read too |
| N2 | Code.gs:477-478, 805-812, 902-917, 1065-1078 | Keywords, domains, notes, topics and report rows were written with `setValues` as typed: `=IMPORTXML("...")` became a live formula (reproduced), notes `=1+1` became 2, a keyword `2024` a number | `kfText_` stores such text as text everywhere (the apostrophe guard is confirmed against real Google in the portfolio's `LIVE_TEST_FINDINGS.md`) |
| N3 | Code.gs:1053-1078 | `assignIntentAndTopic` read both columns and wrote them back whole: formulas and values in rows that were not selected were replaced by what `getValues` returned | Only the target rows are written, one call per run of neighbouring rows |
| N4 | whole file | No lock around any write | `LockService.getDocumentLock()` around adding keywords, logging checks, groups, competitor changes, the report sheet and the SerpApi history row |
| N5 | Code.gs:257-283, 428-501, Sidebar.html:611 | The keywords-per-add limit existed only in the sidebar; the server accepted any number and any length; a zone like `Mars/Phobos` passed the format check and then broke every later `Utilities.formatDate`; a default domain with `https://` and a path was stored as is | Server-side limit (500), length limit (200), zones validated with `Utilities.formatDate`, the default domain reduced to its host |
| N6 | Code.gs:48 | `setWidth(380)` on a sidebar (always 300 px) | Removed; layout for 300 px |
| N7 | Code.gs (all `error.toString()`) | Messages read "Error: Error: ..." | `kfMessage_` |

## Features

**Kept (owner's):** the whole honest worksheet: tracking sheet that only adds columns, append-only history with source and change indicators, history report sheet, intent and topic groups with movement, competitor columns (rename keeps data, remove asks first and refuses without a UI), SEO report, pattern-based ideas, settings (default domain, limit, time zone, date format), the optional SerpApi panel (key in user properties, masked, scrubbed from errors, off by default), `onInstall`, the emoji menu captions. Unit tests 2-12 and browser flows 1 and 3 cover them.

**Ported from the independent review (and made to fit the owner's design):**

- **Search Console as an optional, separate source** (`SearchConsole.gs`, the Console tab, `Search Console Check` menu item): Google's own data for your own site through your sign-in and the read-only `webmasters.readonly` scope. It replaces nothing: the figures go to `KeywordFlow Search Console` and are never written to the Position column or the history, because an average position over a period is not the single observed position the owner's history records. The owner's README statement that no Google source exists was true for a free *ranking checker*; Search Console is not one, and the README now says what it is.
- **Keyword ideas from real searches** (positions 4-20) beside the pattern-based ideas.
- **Help dialog**, one menu item per tab, messages, keyboard access, the 300 px layout.

**Not ported, and why:**

- *Scheduled daily or weekly checks*: the owner removed all automation (its time-driven trigger wrote invented numbers and emailed them), and a schedule needs the `script.scriptapp` scope back; Search Console figures are available on demand.
- *Comparison of several of your own Search Console properties* and the *KeywordFlow Keywords* sheet with search volume, CPC and competition columns: they belong to the review's separate design; the owner's Rivals tab and Tracking sheet cover tracking competitors by hand.
- *A 180-day period*: the Console tab offers 7, 28 and 90 days.

**Removed from the owner's version:** Google Fonts and Material Icons (finding 18); the alert-based Help (replaced by a dialog with the same facts); nothing else.

## The owner's checkers

Run on the final `src/` laid out as their root: `wiring`, `smoke`, `ux`, `xss`, `honesty`, `callgraph`, `apisig`, `run`, `idtest`, `crud`, `formula`, `injection`, `undo`, `logic`, `tz`, `locale`, `silent`, `stub`, `dead`, `blast`, `preview`: all clean (`injection`: 16 payloads stored as text; `tz`: every date is rendered in the spreadsheet's zone). One disagreement, a false positive:

- `scopes.js` reports `webmasters.readonly` as EXCESS. It infers scopes from Apps Script service calls, and the Console tab uses no built-in service: it calls the Search Console REST API with `ScriptApp.getOAuthToken()`, whose token carries exactly the scopes in the manifest. Without `webmasters.readonly` the API answers 403, so the scope is needed (and only for the Console tab). The independent review's static test (`manifest does not ask for scopes the code does not use`) knows this and passes. The timezone note: Search Console's own days are Pacific Time days; the add-on does not hard-code a zone, it ends the period three days before today in the spreadsheet's zone.
- `idtest.js` and `crud.js` report "needs arguments" / "No keywords provided" for `generateKeywordIdeas` and `addKeywords`: validation working.

## Known limitations

- Search Console reports the **average position** of the site for a search over the chosen period, not a live rank, and its data ends about three days ago. Keywords are matched exactly (ignoring case); Search Console leaves out very rare searches for privacy, so a keyword can be "not found" although the site appears for it. Competitors' rankings are not available.
- The Console tab needs a Google Cloud project with the Search Console API turned on and, for a Marketplace listing, Google's OAuth verification for the sensitive `webmasters.readonly` scope. The rest of the add-on does not use that scope.
- One check handles at most 500 tracked keywords of a property (three requests per group of keywords) and the API has per-user quotas; when the quota is used up it says so and nothing is written.
- SerpApi is a paid third-party service: each click is one search billed to your SerpApi account. The positions it returns depend on the country, language and location you set.
- If you used version 1.0.0's automatic tracking, its trigger remains in your Apps Script project and must be deleted by hand (removing it from the add-on would need the `script.scriptapp` scope).
- The mock's `Utilities.formatDate` does not reject an unknown time zone as the real one does (it throws), so the unknown-zone path is covered only by the format check in the tests.
- The fake Search Console API follows the documented request and response format; the real API was not called from this environment.

## Manual checklist for real Google Sheets

1. Install the test deployment, open a new spreadsheet and check that **Extensions > KeywordFlow** lists Open Dashboard, Set Up Keyword Sheet, Write History Report Sheet, Search Console Check, SEO Report, Settings and Help before authorizing, and that nothing is created in the spreadsheet.
2. **Keywords**: Set Up Tracking Sheet, then add a domain and keywords including `women's shoes`, `=SUM(1,2)` and `2024`: they appear as typed text (no formula, no number).
3. **History**: log two checks on different dates for one keyword (use a date picker, and again with a different spreadsheet time zone): the history lists both, with the right dates and "up N places"; the `KeywordFlow History` sheet shows the dates as text. This was broken in the owner's build because Sheets converted the dates.
4. Click **Write History Report Sheet**; open **Groups**, assign an intent and a topic to the rows you selected, and check that a formula you typed into the Topic cell of another row is still there.
5. **Rivals**: add a competitor, type positions into its column, compare; remove it and answer NO (nothing deleted), then YES (column deleted).
6. **Reports** after typing positions (including a blank, `12.7` and `150`): the left-out line names them.
7. **Search Console** (optional): connect the Google Cloud project with the API turned on, open **Console**, choose a property, click **Check My Tracked Keywords** and compare one keyword with Search Console's Performance report for the same dates and an exact query filter (clicks, impressions, CTR and average position match). The sheet `KeywordFlow Search Console` gets one row per keyword; your Position column and history are unchanged. Turn the API off in the Cloud project: a clear message appears and nothing is written.
8. **Find Keyword Ideas From My Site**: the searches match Search Console's Queries table for positions 4 to 20 and Add puts one in the Keywords tab.
9. **SerpApi** (optional): paste your own key in Settings, enable it, fetch one keyword and confirm the `api` row and your SerpApi usage; delete the key.
10. Delete a leftover trigger from version 1.0.0 in Extensions > Apps Script > Triggers if there is one.
11. Live-test findings that apply: menu items show their result (Set Up Keyword Sheet and Write History Report Sheet alert), no operation turns typed text into a formula, and writing groups does not flatten formulas in other rows.
