# KeywordFlow

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy)

> **Automatic rank tracking is not implemented, and will not be.** KeywordFlow
> does not invent search engine rankings, search volume, keyword difficulty or
> traffic. There is no free Google ranking API available to Apps Script, and
> scraping Google's results violates their Terms of Service. An earlier version
> of this add-on generated those numbers with `Math.random()`, wrote them into
> the user's spreadsheet, and emailed them on a daily trigger. All of that has
> been removed.
>
> Every number KeywordFlow shows is either a value you typed in, or arithmetic
> over values you typed in — a delta between two of your own recorded
> positions, a count of your own rows. There is no predicted position, no
> estimated volume, no difficulty score, and blank never becomes a number.
>
> The one way a position can arrive without you typing it is the optional
> SerpApi integration in section 6, which is off until you paste in your own
> paid API key, and which tags every row it writes with the source `api`.
>
> If you had the old automated tracking enabled, its time-driven trigger still
> exists in your Apps Script project and now points at a function that no longer
> exists. Delete it from **Extensions → Apps Script → Triggers**.

## 1. Summary

KeywordFlow is a Google Sheets add-on that maintains a keyword tracking
worksheet. You keep the keyword list, you record the positions you observe (by
hand, or pasted from whichever rank tracker you use), and KeywordFlow keeps the
history, groups the keywords the way you labelled them, sits your competitors'
numbers next to your own, and summarises all of it.

It is a structured worksheet with a reporting layer, not a rank tracker.

## 2. Sheets it uses

| Sheet | Written by | Contents |
| --- | --- | --- |
| `KeywordFlow Tracking` | you, mostly | `Keyword`, `Domain`, `Position`, `Ranking URL`, `Notes`, `Last Updated`, `Intent`, `Topic`, plus one `Competitor: <name>` column per competitor |
| `KeywordFlow History` | append-only, one row per check | `Date (ISO)`, `Date`, `Keyword`, `Domain`, `Status`, `Position`, `Source`, `Notes` |
| `KeywordFlow History Report` | regenerated on demand | one row per keyword: checks logged, first and latest entry, latest change, places moved, the dates compared |

Setting up the tracking sheet only ever **adds** columns. A sheet built by an
older version keeps its data and gains the `Intent` and `Topic` columns; nothing
is moved, renamed or cleared.

## 3. What it actually does

*   **Tracking sheet setup** — creates or extends `KeywordFlow Tracking`.
*   **Keyword list management** — appends the keywords and domain you type,
    skipping duplicates. Every other column is left blank for you.
*   **Position history** — you log a check (date, one of *ranking* /
    *not ranking* / *not checked*, a position, optional notes) and it is
    appended to `KeywordFlow History`. Rows are never overwritten, so the series
    is genuinely yours.
    *   Position is nullable. *Not ranking* and *not checked* are recorded as
        themselves; they are never stored as 0 or 100 and never averaged in.
    *   Change indicators come only from your own consecutive observations:
        **up** (the number went down), **down**, **unchanged**, **new** (first
        observation for that keyword), **lost** (had a position, now not
        ranking), **back in results** (was not ranking, now has a position),
        and **no comparison yet** where there is only one entry. Each one shows
        the number of places and the two dates it spans. A *not checked* row is
        stepped over rather than treated as a movement.
    *   The per-keyword history is shown in the sidebar, newest first, and the
        same data can be written to `KeywordFlow History Report` in a single
        batched write.
*   **Grouping by intent or topic** — every keyword carries an intent
    (`informational`, `navigational`, `commercial`, `transactional`) and a
    free-text topic label, both of which **you** assign. KeywordFlow never
    guesses an intent from the keyword text. You can assign in bulk to the rows
    you selected on the sheet or to the rows matching a keyword/domain filter,
    in one batched write per column. The group views show, per intent and per
    topic, how many keywords are in the group and how they moved — for example
    *"4 improved, 2 declined, 3 unchanged since 2026-05-05"*, counted from each
    keyword's own last two observations. No average is presented as a ranking.
*   **Competitor columns** — you name your competitors (stored per document) and
    each one gets a `Competitor: <name>` column on the tracking sheet that you
    fill in yourself. The comparison view puts your recorded position next to
    each competitor position you entered and states the gap. A blank competitor
    cell stays blank and produces no gap. Renaming a competitor renames the
    column header and keeps the data. Removing one deletes the column and its
    contents, so it is guarded by a YES/NO confirmation naming the competitor,
    the sheet, the column letter and how many filled cells will be destroyed —
    and it refuses to delete anything at all when there is no UI to ask.
*   **SEO report** — reads the `Position` column and reports: total keywords,
    how many positions you have recorded, how many are still blank, the ranking
    distribution (top 1–3 / page 1 / page 2–3), your average recorded position,
    your best positions, and rows between position 4 and 20 as improvement
    opportunities. Blank rows are counted and reported as "Not Recorded" — they
    are never treated as a ranking.
*   **Keyword ideas** — expands a seed keyword using fixed naming patterns
    (`best X`, `X guide`, `X for beginners`, and a small synonym table). These
    are word combinations, not research results: no search volume, competition
    or CPC figures accompany them, because KeywordFlow has no source for them.

## 4. Dates, timezones and locales

KeywordFlow is used from every country, so nothing about dates is hardcoded.

*   The timezone defaults to `Session.getScriptTimeZone()` and can be set to any
    IANA zone name (`Africa/Lagos`, `Asia/Kolkata`, `America/Sao_Paulo`, `UTC`)
    in Settings. It is stored per document and the zone in effect is printed on
    both the Settings and History tabs.
*   The date format is your choice of `yyyy-MM-dd`, `dd/MM/yyyy` or
    `MM/dd/yyyy`. US ordering is never assumed.
*   Every date KeywordFlow generates goes through
    `Utilities.formatDate(date, timezone, pattern)` with an explicit timezone.
    Dates you type are entered as `yyyy-MM-dd` through a date field and are
    reformatted as text for display, so no timezone conversion can shift them
    onto a neighbouring day.
*   Each history row keeps both a `Date (ISO)` column, which is always
    `yyyy-MM-dd` and therefore sorts unambiguously, and a `Date` column in your
    chosen format. History rows whose ISO cell is not a `yyyy-MM-dd` date are
    skipped and counted, never guessed at.

## 5. Server functions

| Feature | Functions |
| --- | --- |
| Setup and keyword list | `setupKeywordSheet`, `setupKeywordSheetFromMenu`, `addKeywords`, `listTrackedKeywords` |
| Position history | `logPositionCheck`, `getKeywordHistory`, `buildHistoryReportSheet`, `buildHistoryReportSheetFromMenu` |
| Grouping | `assignIntentAndTopic`, `getKeywordGroups` |
| Competitors | `getCompetitors`, `addCompetitor`, `renameCompetitor`, `removeCompetitor`, `getCompetitorComparison` |
| Optional SerpApi | `getSerpApiSettings`, `saveSerpApiSettings`, `checkPositionWithSerpApi` |
| Reporting and ideas | `generateSEOReport`, `generateKeywordIdeas` |
| Settings | `getUserSettings`, `saveUserSettings` |

Stored properties: document properties hold `KF_userSettings` (default domain,
keyword-per-add limit, timezone, date format) and `KF_competitors` (your
competitor names). User properties hold `KF_serpApi`.

## 6. Optional: your own SerpApi key

This is **off by default and stays off** until you enter a key.

*   SerpApi (`https://serpapi.com/search.json`, `engine=google`) is a **paid
    third-party service billed to your own SerpApi account**. KeywordFlow does
    not provide, resell or subsidise it. Each keyword you check costs you
    exactly one SerpApi search from your own quota — one API call per keyword.
*   The key is stored in **user** properties, never in a sheet, never in
    document properties, never logged, and never sent back to the sidebar in
    full: the UI only ever shows a masked form such as `••••••••1234`. If a key
    ever appears in an error body it is replaced with `[key hidden]` before the
    message is shown.
*   Country, language and location are your inputs, passed straight through as
    SerpApi's `gl`, `hl` and `location`. There is no default country.
*   A position that comes back is appended to `KeywordFlow History` with
    `Source = api`, so you can always tell it apart from a manual entry.
*   On **any** failure — integration off, no key, HTTP error, quota exhausted,
    an error field in the response, a body that is not JSON, no
    `organic_results`, no result on your domain, or a result with no usable
    position field — the failure is reported as it came back and **nothing is
    written**. There is no fallback value, no retry into an estimate, and no row
    that implies a check happened.

Leave it off and KeywordFlow makes no external requests at all.

## 7. Technical Stack

*   **Backend:** Google Apps Script. Spreadsheet reads and writes, plus a single
    optional `UrlFetchApp` call to SerpApi that only runs when you have supplied
    your own key.
*   **Frontend:** A sidebar built with HTML Service (Keywords, Ideas, History,
    Groups, Rivals, Reports, Settings).
*   **Data Storage:** Keyword, history and competitor data live in your sheets.
    Settings and competitor names live in `PropertiesService`.

## 8. OAuth Scopes

*   `spreadsheets.currentonly` — read and write the KeywordFlow sheets in the
    current spreadsheet.
*   `script.container.ui` — show the sidebar and menu.
*   `script.external_request` — the optional SerpApi call, and only that.

That is the complete list. The previous `gmail.send`, `script.scriptapp` and
`userinfo.email` scopes were dropped along with the automated email trigger.

## 9. What was removed

| Removed | Why |
| --- | --- |
| `simulateKeywordRanking()` | Returned `Math.random()` positions, search volume, CPC, competition and week-over-week change. |
| `trackKeywords()` / `writeKeywordData()` | Wrote those invented values into the user's spreadsheet. |
| `analyzeCompetitors()` and the old Competitors tab | Ranked competitor domains entirely from the same random generator. The Rivals tab that replaced it holds only numbers you type in yourself. |
| `setupAutomatedTracking()`, `automaticKeywordUpdate()`, `deleteTriggers()` and the Automation tab | A daily/weekly time trigger that regenerated the fake data, clobbered rows from row 2 of `getActiveSheet()` (undefined in trigger context) instead of appending, and emailed the user a summary of the invented numbers. |
| Search volume / competition / CPC on keyword research results | Invented per-keyword metrics attached to generated word combinations. |
| The old API key field, tracking location and language selectors, notification toggle in Settings | Collected input that connected to nothing. The SerpApi panel in section 6 is the replacement, and it is wired to a real, documented endpoint. |

## 10. Market and Competition

*   **Target Audience:** SEO practitioners and small site owners who already
    have a source of ranking data and want a structured place to keep it, with
    real history and grouping.
*   **Key Competitors:** SEMrush, Ahrefs and Moz do the actual rank checking;
    KeywordFlow does not compete with them and is not a substitute.
*   **Honest positioning:** a free, tidy tracking sheet with history, grouping,
    competitor columns and a reporting layer. If you need rankings fetched for
    you, use a paid rank tracker — or your own SerpApi key — and let KeywordFlow
    keep the record.

## 11. Quotas and Limits

*   With SerpApi off there are no external API calls, so no third-party quotas
    apply. With it on, one check costs one SerpApi search against your plan.
*   Adding keywords, logging a check, assigning intent/topic in bulk and writing
    the history report are each a single batched read plus a single batched
    write. None is at risk of the 6-minute execution cap at realistic list
    sizes.
