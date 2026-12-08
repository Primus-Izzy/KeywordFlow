# KeywordFlow

**A keyword tracking worksheet for Google Sheets: your keyword list, your own position checks with a real history, groups, competitor columns, a report, and optional real data from your own Google Search Console.**

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy)
Repository: <https://github.com/Primus-Izzy/KeywordFlow> · Website: <https://primus-izzy.github.io/KeywordFlow/>

> **KeywordFlow does not invent search engine rankings, search volume, keyword difficulty or traffic.** Scraping Google's results breaks Google's Terms of Service, so KeywordFlow never checks rankings by itself and never fills in a number it does not have. Every number it shows is one of four things: a value you typed, the difference between two values you typed, a figure **Google Search Console** reported for your own site (when you ask for it, with your own Google sign-in), or a position **your own SerpApi key** reported (off until you paste a key). Rows that came from Search Console or SerpApi say so. A blank stays blank and is never turned into 0 or 100.
>
> An earlier version generated those numbers with `Math.random()`, wrote them into the spreadsheet and emailed them every day. All of that is gone. If you used its automatic tracking, its time-driven trigger still exists in your Apps Script project and has no function to call any more: delete it in **Extensions > Apps Script > Triggers**.

## Features

- **Tracking sheet**: **Set Up Tracking Sheet** creates `KeywordFlow Tracking` (Keyword, Domain, Position, Ranking URL, Notes, Last Updated, Intent, Topic and one column per competitor). It only ever adds columns: a sheet from an older version keeps its data. **Add Keywords** appends the keywords and domain you type, skipping duplicates (ignoring case), and leaves every other column for you. Text is stored as text, so a keyword such as `=SUM(A1)` or `2024` never turns into a formula or a number.
- **Position history**: log a check (date, *ranking*, *not ranking* or *not checked*, position, notes) and it is appended to `KeywordFlow History`; nothing is overwritten. Dates are stored as text (an ISO `yyyy-MM-dd` column and a display column in your chosen order). **Change indicators** come only from your own consecutive entries: *up*, *down*, *unchanged*, *new*, *lost*, *back in results*, with the number of places and the two dates; a *not checked* row is stepped over. The per-keyword history is shown newest first and **Write History Report Sheet** writes one row per keyword to `KeywordFlow History Report`.
- **Groups**: give keywords an intent (*informational*, *navigational*, *commercial*, *transactional*, never guessed from the text) and a free-text topic, for the rows you selected on the sheet or the rows matching a filter. Only those rows are written. The group views count how many keywords moved up, down or stayed, using each keyword's own last two entries.
- **Competitor columns**: name your competitors and each gets a `Competitor: <name>` column that you fill in. The comparison shows your position beside theirs and the gap; a blank cell stays blank. Renaming keeps the data; removing a competitor deletes its column and asks YES/NO first, naming the column and how many filled cells go (and refuses when it cannot ask).
- **SEO report**: reads the Position column: keywords, recorded positions, top 1-3, page 1 (4-10), page 2-3 (11-30), 31-100, the average to one decimal, the best positions and the keywords between 4 and 20. Blank cells, positions that are not whole numbers (`12.7`, `n/a`, `0`) and positions above 100 are counted separately and left out, never rounded or guessed.
- **Keyword ideas**: expands a seed keyword with fixed patterns (`best X`, `X guide`, `X for beginners`, a small synonym table). These are word combinations, not research: no volume, competition or CPC figures come with them.
- **Search Console (optional, on demand)**: the **Console** tab lists the Search Console properties of your Google account and, for the keywords on your tracking sheet whose Domain belongs to the chosen property, reads Google's clicks, impressions, click-through rate and average position for the last 7, 28 or 90 days (ending three days ago), the same figures for the period before, the change and the page with the most clicks, with optional country and device filters. Each check adds rows to its own sheet, `KeywordFlow Search Console`, and **never** touches your Position column or your history. The average position is an average over the period across all searches that showed your site, not a one-off rank. A keyword Search Console has no data for is recorded as *not found*, never as zero. It also lists **searches your site already appears for that you do not track yet** (average position 4 to 20 by default), each with an Add button.
- **SerpApi (optional, paid, your own key)**: paste your own SerpApi key in Settings and *Fetch Position* checks one keyword per click, billed to your SerpApi account; the position is written to the history with source `api`. The key is kept in your user properties (never in a sheet), is shown only masked, and is removed from every error message. Any failure (no key, HTTP error, quota, no result on your domain...) writes nothing.
- **Dates and time zones**: the time zone defaults to the spreadsheet's and can be set to any IANA zone; the date order is `yyyy-MM-dd`, `dd/MM/yyyy` or `MM/dd/yyyy`. Dates are never converted in a way that can move them to a neighbouring day.
- **Help** dialog, a menu item for each of Console, SEO Report and Settings, a sidebar that fits the 300 px width, messages that stay until the next action, and no third-party fonts or icons.

## Your sheets

| Sheet | Written by | Contents |
|---|---|---|
| `KeywordFlow Tracking` | you, mostly | `Keyword`, `Domain`, `Position`, `Ranking URL`, `Notes`, `Last Updated`, `Intent`, `Topic`, plus one `Competitor: <name>` column per competitor |
| `KeywordFlow History` | append-only, one row per check | `Date (ISO)`, `Date`, `Keyword`, `Domain`, `Status`, `Position`, `Source` (`manual` or `api`), `Notes` |
| `KeywordFlow History Report` | rewritten on demand | one row per keyword: checks logged, first and latest entry, latest change, places moved, the dates compared |
| `KeywordFlow Search Console` | appended by a Console check | `Date (ISO)`, `Date`, `Property`, `Keyword`, `Clicks`, `Impressions`, `CTR`, `Avg Position`, `Previous Avg Position`, `Change`, `Top Page`, `Period` |

A sheet with one of these names that holds other data is never used or overwritten by the Search Console check (it says so).

## Install

**Google Workspace Marketplace:** coming soon.

### Try it from source

The Console tab calls the Google Search Console API, so the Apps Script project needs a Google Cloud project where that API is turned on. The rest of KeywordFlow works without it.

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project (or pick one), set up its **OAuth consent screen** (for personal use: *External*, with your own account as a test user) and turn on the **Google Search Console API** under **APIs & Services > Library**.
2. Note the project **number**. After creating the Apps Script project below, open **Project Settings** (gear icon) > **Google Cloud Platform (GCP) Project** > **Change project** and enter that number.

**(a) Without any tools**

1. Create a new Google Sheets spreadsheet.
2. Open **Extensions > Apps Script**.
3. In **Project Settings**, tick **Show "appsscript.json" manifest file in editor** (and connect the Google Cloud project as above if you want the Console tab).
4. For every file in [`src/`](src/), create a file with the same name in the editor and paste its contents: the script files `Code` and `SearchConsole` (**+ > Script**, name without `.gs`), the HTML files `Sidebar` and `Help` (**+ > HTML**, name without `.html`), and `appsscript.json` (replace the existing content).
5. Save, then reload the spreadsheet. The menu appears under **Extensions**.
6. The first time you use a menu item, Google asks you to authorize the script, including read-only access to Search Console.

**(b) With [clasp](https://github.com/google/clasp)** (Node.js 20 or later)

```bash
npm install
npm run deploy -- login
npm run deploy -- setup
npm run deploy -- push
```

Then connect the Google Cloud project, choose **Deploy > Test deployments > Install** in the Apps Script editor, open a spreadsheet and use **Extensions > KeywordFlow**.

## Usage

1. **Extensions > KeywordFlow > Open Dashboard**. On the **Keywords** tab click **Set Up Tracking Sheet**, enter your domain (for example `example.com`) and your keywords, one per line, and click **Add Keywords to Sheet**.
2. Fill in the **Position** column of the tracking sheet yourself, or use the **History** tab: choose a keyword, enter the date, what you observed and the position, and click **Log This Check**. The card list shows the change from your previous entry.
3. **Groups**: set intent and topic for the rows you selected on the sheet or that match a filter. **Rivals**: add competitors, fill their columns in, and compare one keyword.
4. **Reports** (or **SEO Report** in the menu) summarises the Position column.
5. **Console** (or **Search Console Check** in the menu): choose your property, period and optional country or device, click **Check My Tracked Keywords**, or **Find Keyword Ideas From My Site** and click **Add** on the ones you want.
6. **Settings**: default domain, keywords per add (at most 500), time zone and date format, and the optional SerpApi key.
7. **Help** explains every tab.

## Permissions

| Scope | Why |
|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | Read and write the KeywordFlow sheets in the spreadsheet where you use the add-on. No other files. |
| `https://www.googleapis.com/auth/script.container.ui` | Show the KeywordFlow menu, sidebar and help dialog inside Google Sheets. |
| `https://www.googleapis.com/auth/script.external_request` | Call the Search Console API when you use the Console tab and, only if you turn it on with your own key, SerpApi. Nothing is requested otherwise. |
| `https://www.googleapis.com/auth/webmasters.readonly` | List your Search Console properties and read their search performance for the keywords you track. Read-only: nothing in Search Console is changed. This is a sensitive scope, so a Marketplace listing needs Google's OAuth verification; the rest of the add-on does not use it. |

Gmail, `script.scriptapp` and `userinfo.email` are not requested.

## Privacy

KeywordFlow keeps your keywords, history, groups and competitor columns in sheets of the spreadsheet you use it in, and its settings and competitor names in that spreadsheet's document properties. **It makes no external request until you use the Console tab or enable SerpApi.** The Console tab calls only Google's Search Console API (`searchconsole.googleapis.com`) with your own Google sign-in and reads data about sites you can already open in Search Console. SerpApi (`serpapi.com`) is called only after you paste your own key; the keyword you check is sent to it and billed to your SerpApi account, and the key is stored in your user properties. Nothing is sent to the developer. The sidebar loads no third-party fonts, icons or scripts.

## Development

```bash
npm install
npm test          # static checks, runtime smoke tests and unit tests (node:test)
npm run test:ui   # renders the sidebar and Help in headless Chromium and runs the sidebar flows
npm run check     # readable static-check report
```

`npm run test:ui` needs Chromium for Playwright: `npx playwright install chromium`.

Layout:

- `src/` - the add-on: `Code.gs` (menu, settings, tracking sheet, history, groups, competitors, SerpApi, report, ideas), `SearchConsole.gs` (the optional Search Console client and the Console tab's server functions), `Sidebar.html`, `Help.html` and `appsscript.json`.
- `test/` - static, smoke and unit tests (`keywordflow.test.mjs`) against an in-memory Apps Script mock; `fake-search-console.mjs` is a fake Search Console API that answers from a small data set and checks every request.
- `test-ui/` - browser tests, including the sidebar flows (`keywordflow-flows.test.mjs`).
- `tools/` - the Apps Script mock (`gas-mock`), the static checker, the browser harness and the clasp deploy helper.

See [TESTING.md](TESTING.md) for the test report and [CHANGELOG.md](CHANGELOG.md) for changes.

## Contributing

Issues and pull requests are welcome on GitHub: <https://github.com/Primus-Izzy/KeywordFlow/issues>. Please run `npm test` and `npm run test:ui` before opening a pull request.

## License

MIT - see [LICENSE](LICENSE).
