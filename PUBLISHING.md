# Publishing KeywordFlow on the Google Workspace Marketplace

This guide takes KeywordFlow from this repository to a public listing on the
[Google Workspace Marketplace](https://workspace.google.com/marketplace). Steps 1 to 3 are done once
per Google account; the rest once per add-on. Google's reference:
[Publish an add-on](https://developers.google.com/workspace/add-ons/how-tos/publish-add-on-overview),
[Configure the Marketplace SDK](https://developers.google.com/workspace/marketplace/enable-configure-sdk),
[Create a store listing](https://developers.google.com/workspace/marketplace/create-listing).

**OAuth verification needed:** yes, sensitive-scope verification (free; Google asks for a demo video and it typically takes up to about 10 days).
Check the classification Google shows for each scope on the consent screen's Data Access page; it is authoritative.

## 1. Prepare your computer (once)

1. Install [Node.js](https://nodejs.org) 22 or later and [Git](https://git-scm.com).
2. Turn on the Apps Script API for your Google account: <https://script.google.com/home/usersettings>.
3. In this folder: `npm install`, then `npm run deploy -- login` (opens a browser to sign in).

## 2. Website and domain (once for all add-ons)

The listing needs a homepage, privacy policy, terms of service and support URL. They are already
written for KeywordFlow and served by GitHub Pages:

| Page | URL |
|---|---|
| Homepage | https://primus-izzy.github.io/KeywordFlow/ |
| Privacy policy | https://primus-izzy.github.io/KeywordFlow/privacy.html |
| Terms of service | https://primus-izzy.github.io/KeywordFlow/terms.html |
| Support | https://github.com/Primus-Izzy/KeywordFlow/issues |

They are published from the `Primus-Izzy.github.io` repository (Settings > Pages > Deploy from
branch `main`, folder `/`). For the OAuth consent screen, Google must see that you own the domain:
in [Google Search Console](https://search.google.com/search-console) add the URL-prefix property
`https://primus-izzy.github.io/`, choose *HTML file* verification, and put the downloaded file in `publish/site-extra/` of
the GSheet-Addons repository (the website is rebuilt from that repository each time it is published,
so a file committed straight to `Primus-Izzy.github.io` would be removed). Once the website has been
published again with the file, press Verify. One verification covers all add-ons.

## 3. Create the Apps Script project

```bash
npm run deploy -- setup
npm run deploy -- push
```

`setup` creates a standalone Apps Script project called "KeywordFlow" and writes `.clasp.json`
(keep it; it is ignored by git). To try the add-on before publishing: `npm run deploy -- open`, then
in the Apps Script editor **Deploy > Test deployments > Install**, open any spreadsheet and use
**Extensions > KeywordFlow**.

## 4. Google Cloud project

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate) create a project
   named `keywordflow`. Note its **project number** (Dashboard).
   Publishing needs this *standard* project; the default one Apps Script creates cannot be used.
2. In the Apps Script editor: **Project Settings > Google Cloud Platform (GCP) Project > Change
   project**, paste the project number, and confirm.

## 5. OAuth consent screen (Google Auth Platform)

In the Cloud console open **Google Auth Platform** (formerly *OAuth consent screen*):

- **Branding**: App name `KeywordFlow` (50 characters max, must not contain "Google"); user support
  email; app logo `docs/assets/logo-120.png`; app homepage, privacy policy and terms links from the
  table above; authorized domain `primus-izzy.github.io`; developer contact email.
- **Audience**: User type **External**, then **Publish app** so the status is *In production* (an app
  left in *Testing* or set to *Internal* is a common rejection reason).
- **Data access**: add exactly these scopes (the same list as `src/appsscript.json`):

| Scope | What users see | Justification to paste |
|---|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | View and manage the spreadsheet you use the add-on in | Reads and writes the KeywordFlow Tracking, History, History Report and Search Console sheets in the spreadsheet where the add-on is used. No other files are accessed. |
| `https://www.googleapis.com/auth/script.container.ui` | Display and run third-party web content in prompts and sidebars inside Google applications | Shows the KeywordFlow menu, sidebar and help dialog inside Google Sheets. |
| `https://www.googleapis.com/auth/script.external_request` | Connect to an external service | Calls the Google Search Console API (searchconsole.googleapis.com) when you use the Console tab and, only if you enable it with your own key, SerpApi (serpapi.com). No request is made otherwise. |
| `https://www.googleapis.com/auth/webmasters.readonly` | View Search Console data for your verified sites | Lists your Google Search Console properties and reads their search performance (clicks, impressions, CTR and average position) for the keywords you track, when you use the Console tab. Read-only: nothing in Search Console is changed. |

- **Verification**: submit the app for verification. Record a short screen video (unlisted YouTube
  link) that shows installing KeywordFlow, the consent screen with the scopes above, and each feature
  that uses them.
  You can configure the Marketplace listing while verification is pending, but cannot publish until
  it is approved.

## 6. Google Workspace Marketplace SDK

1. **APIs & Services > Library**: enable **Google Workspace Marketplace SDK**.
2. Create a version to publish:
   ```bash
   npm run deploy -- release "KeywordFlow 1.1.0"
   ```
   It prints the **Script ID** and **version number**.
3. Marketplace SDK > **App Configuration**:
   - App visibility: **Public**. This choice is permanent.
   - Installation settings: Individual + Admin install.
   - App integration: **Google Workspace add-on > Editor add-on > Sheets add-on**: enter the Script
     ID and the version number.
   - OAuth scopes: the same scopes as in step 5.
   - Developer information: name, website `https://primus-izzy.github.io/KeywordFlow/`, email.
4. Marketplace SDK > **Store Listing**:

| Field | Value |
|---|---|
| App name | KeywordFlow |
| Short description (200 characters max) | Track keywords in Sheets: log your own position checks with history and change indicators, group keywords, compare competitors, and optionally add your site's real Search Console data. |
| Detailed description | the `description` text in `marketplace.json` (copy below) |
| Category | Marketing & analytics |
| Application icon 128x128 | `docs/assets/icon-128.png` |
| Application icon 32x32 | `docs/assets/icon-32.png` |
| Card banner 220x140 | `docs/assets/banner-220x140.png` |
| Screenshots (1280x800) | `docs/assets/screenshot-1.png`; add real screenshots from your own spreadsheets too |
| Terms of service URL | https://primus-izzy.github.io/KeywordFlow/terms.html |
| Privacy policy URL | https://primus-izzy.github.io/KeywordFlow/privacy.html |
| Support URL | https://github.com/Primus-Izzy/KeywordFlow/issues |

Detailed description to paste:

```text
KeywordFlow turns a Google Sheets spreadsheet into a keyword tracking worksheet. You keep the keyword list, you record the positions you observe (or paste them from the tool you already use), and KeywordFlow keeps the history, shows what moved up or down, groups your keywords by intent and topic, sits your competitors' numbers beside your own, and summarises it all in a report.

KeywordFlow never invents rankings, search volume, difficulty or traffic. Every figure is something you typed, the difference between two of your own entries, or a figure that Google Search Console or your own SerpApi key reported, and those rows say where they came from. A blank stays blank; "not ranking" and "not checked" are recorded as themselves, never as 0 or 100.

The optional Console tab connects to your own Google Search Console with your Google sign-in. For the keywords on your tracking sheet it reads Google's clicks, impressions, click-through rate and average position for the last 7, 28 or 90 days, compares them with the period before, and lists searches your site already appears for that you do not track yet. These figures go to their own sheet and are never mixed into your own position history. Nothing is requested from Google until you use that tab.

Everything is stored in ordinary sheets, so you can sort, filter and chart your data. KeywordFlow only accesses the spreadsheet you use it in; it calls Google's Search Console API when you ask, and a third-party service (SerpApi) only if you paste your own paid key.

Features:
- Tracking sheet with keyword, domain, position, intent, topic and competitor columns; setup only ever adds columns
- Append-only position history with up, down, unchanged, new, lost and back-in-results indicators from your own entries
- History report sheet with one row per keyword
- Group keywords by intent and topic you choose, with movement counts per group
- Competitor columns you fill in, with the gap to your own position; deleting a column asks first
- SEO report: top 3, page 1, pages 2-3, deeper positions, average and opportunities, with what was left out
- Keyword ideas from fixed word patterns (no invented volume)
- Optional Search Console check: clicks, impressions, CTR and average position of your tracked keywords, in their own sheet
- Searches your site already appears for that you do not track yet
- Optional SerpApi position check with your own key (off by default, billed by SerpApi to you)
- Time zone and date order of your choice; no third-party fonts or icons

How to use:
1. Choose Extensions > KeywordFlow > Open Dashboard, click Set Up Tracking Sheet on the Keywords tab, then enter your domain and keywords and click Add Keywords to Sheet.
2. On the History tab choose a keyword and log the position you observed, with the date; the card list shows the change from your previous entry.
3. On the Groups tab assign an intent and a topic to the rows you selected or that match a filter; on the Rivals tab add competitor columns and fill them in.
4. Open Reports (or SEO Report in the menu) for a summary of the positions you recorded.
5. Optional: on the Console tab choose your Search Console property and click Check My Tracked Keywords, or find keyword ideas from searches your site already appears for.
6. Optional: in Settings choose your time zone and date order, or paste your own SerpApi key.

KeywordFlow is free and open source: https://github.com/Primus-Izzy/KeywordFlow
```

5. Press **Publish**. Google reviews the listing (and the OAuth verification if needed) and emails
   you the result.

## 7. Releasing updates

```bash
npm test && npm run test:ui
npm run deploy -- release "What changed"
```

Then change the version number on the Marketplace SDK **App Configuration** page and save. Do not
create a new *deployment* for updates; editor add-ons are published by version number.
