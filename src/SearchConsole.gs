/**
 * KeywordFlow and Google Search Console (optional, on demand).
 *
 * Search Console is Google's own report on how YOUR site performs in Google Search: clicks, impressions,
 * click-through rate and the average position of your pages for each search. It is free, needs no
 * key and no third party, and the figures come from Google, not from KeywordFlow. This file reads it
 * with the user's own Google sign-in (ScriptApp.getOAuthToken and the read-only webmasters.readonly
 * scope) when the user asks, and writes the answer to its own sheet, "KeywordFlow Search Console".
 *
 * What it is not: an average position is an average over a period across every search that showed
 * the site, not a single rank check, and it is never written to the Position column or to the
 * history of positions you recorded yourself. A keyword Search Console has no data for is recorded
 * as "not found" with empty figures, never as zero.
 */

const KF_SC_API = 'https://searchconsole.googleapis.com/webmasters/v3';
const KF_SC_SHEET_NAME = 'KeywordFlow Search Console';
const KF_SC_SETTINGS_KEY = 'KF_searchConsole';
const KF_SC_HEADERS = ['Date (ISO)', 'Date', 'Property', 'Keyword', 'Clicks', 'Impressions', 'CTR', 'Avg Position',
  'Previous Avg Position', 'Change', 'Top Page', 'Period'];
const KF_SC_PERIODS = [7, 28, 90];
const KF_SC_DEVICES = ['', 'DESKTOP', 'MOBILE', 'TABLET'];
const KF_SC_DATA_DELAY_DAYS = 3;
const KF_SC_MAX_REGEX = 1500;
const KF_SC_MAX_ROWS = 25000;
const KF_SC_MAX_KEYWORDS = 500;

/* ------------------------------------------------------------------ *
 * Settings
 * ------------------------------------------------------------------ */

/** The chosen property, period and filters, stored per document. */
function getSearchConsoleSettings() {
  let stored = {};
  try {
    stored = JSON.parse(PropertiesService.getDocumentProperties().getProperty(KF_SC_SETTINGS_KEY) || '{}') || {};
  } catch (error) {
    stored = {};
  }
  return {
    siteUrl: kfIsSiteUrl_(stored.siteUrl) ? kfTrim_(stored.siteUrl) : '',
    days: KF_SC_PERIODS.indexOf(Number(stored.days)) !== -1 ? Number(stored.days) : 28,
    country: /^[a-z]{3}$/.test(kfTrim_(stored.country)) ? kfTrim_(stored.country) : '',
    device: KF_SC_DEVICES.indexOf(kfTrim_(stored.device)) !== -1 ? kfTrim_(stored.device) : ''
  };
}

/**
 * Saves any subset of siteUrl, days (7, 28 or 90), country (a three-letter ISO code such as usa) and
 * device (desktop, mobile, tablet or empty).
 */
function saveSearchConsoleSettings(changes) {
  try {
    if (!changes || typeof changes !== 'object') return { success: false, error: 'No settings were received.' };
    const next = getSearchConsoleSettings();
    if (changes.siteUrl !== undefined) {
      let siteUrl = kfTrim_(changes.siteUrl);
      if (siteUrl && !kfIsSiteUrl_(siteUrl)) {
        return { success: false, error: 'Enter a Search Console property such as sc-domain:example.com or https://www.example.com/.' };
      }
      if (/^https?:\/\/[^\/]+$/i.test(siteUrl)) siteUrl += '/';
      next.siteUrl = siteUrl;
    }
    if (changes.days !== undefined) {
      if (KF_SC_PERIODS.indexOf(Number(changes.days)) === -1) return { success: false, error: 'Choose a period of 7, 28 or 90 days.' };
      next.days = Number(changes.days);
    }
    if (changes.country !== undefined) {
      const country = kfTrim_(changes.country).toLowerCase();
      if (country && !/^[a-z]{3}$/.test(country)) return { success: false, error: 'Enter a country as a three-letter code such as usa, gbr or nga, or leave it empty.' };
      next.country = country;
    }
    if (changes.device !== undefined) {
      const device = kfTrim_(changes.device).toUpperCase();
      if (KF_SC_DEVICES.indexOf(device) === -1) return { success: false, error: 'Choose all devices, desktop, mobile or tablet.' };
      next.device = device;
    }
    PropertiesService.getDocumentProperties().setProperty(KF_SC_SETTINGS_KEY, JSON.stringify(next));
    return { success: true, settings: next, message: 'Search Console settings saved.' };
  } catch (error) {
    return { success: false, error: kfMessage_(error) };
  }
}

function kfIsSiteUrl_(value) {
  const text = kfTrim_(value);
  return /^sc-domain:[^\s\/]+\.[^\s\/]+$/i.test(text) || /^https?:\/\/[^\s\/]+\.[^\s]+$/i.test(text);
}

/** "example.com (domain)" for sc-domain properties, the URL otherwise. */
function kfSiteLabel_(siteUrl) {
  const url = kfTrim_(siteUrl);
  return url.indexOf('sc-domain:') === 0 ? url.slice('sc-domain:'.length) + ' (domain)' : url;
}

/** The host of a Domain cell: no scheme, www or path, lower case. */
function kfDomainHost_(domain) {
  return kfTrim_(domain).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[\/?#].*$/, '');
}

/** The host a property covers, for matching it with the Domain column of the tracking sheet. */
function kfSiteHost_(siteUrl) {
  const url = kfTrim_(siteUrl);
  if (url.indexOf('sc-domain:') === 0) return url.slice('sc-domain:'.length).toLowerCase();
  return kfHostOf_(url);
}

/* ------------------------------------------------------------------ *
 * The Search Console API
 * ------------------------------------------------------------------ */

/**
 * Lists the Search Console properties the signed-in Google account can read (verified ones only).
 * Failures come back as a message the user can act on.
 */
function getSearchConsoleSites() {
  try {
    const body = kfScRequest_('/sites', null);
    const sites = (body.siteEntry || [])
      .filter(function (entry) { return entry && entry.siteUrl && entry.permissionLevel !== 'siteUnverifiedUser'; })
      .map(function (entry) {
        return { siteUrl: String(entry.siteUrl), label: kfSiteLabel_(entry.siteUrl), permissionLevel: String(entry.permissionLevel || '') };
      })
      .sort(function (a, b) { return a.label.localeCompare(b.label); });
    return {
      success: true,
      sites: sites,
      message: sites.length ? '' : 'No Search Console properties were found for this Google account. Add and verify your site at search.google.com/search-console, then refresh the list.'
    };
  } catch (error) {
    return { success: false, error: kfMessage_(error) };
  }
}

function kfScRequest_(path, payload) {
  return kfScParse_(UrlFetchApp.fetch(KF_SC_API + path, kfScOptions_(payload)));
}

function kfScOptions_(payload) {
  const options = {
    method: payload ? 'post' : 'get',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  };
  if (payload) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(payload);
  }
  return options;
}

/** Turns an API response into its JSON body, or an error whose message says what to do. */
function kfScParse_(response) {
  const code = response.getResponseCode();
  const text = response.getContentText();
  let body = null;
  try {
    body = text ? JSON.parse(text) : {};
  } catch (error) {
    body = null;
  }
  if (code >= 200 && code < 300 && body) return body;
  const detail = body && body.error && body.error.message ? String(body.error.message) : String(text).substring(0, 200);
  if (code === 401) throw new Error('Google sign-in for Search Console has expired. Reload the spreadsheet and try again.');
  if (code === 403 && /has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(text)) {
    throw new Error('The Google Search Console API is not turned on for this add-on\'s Google Cloud project. Turn it on in the Google Cloud console (APIs & Services > Library > Google Search Console API) and try again.');
  }
  if (code === 403) throw new Error('Search Console refused access (' + detail + '). Check that this Google account can open the property in Search Console.');
  if (code === 404) throw new Error('Search Console does not know this property (' + detail + '). Pick a property from the list.');
  if (code === 429) throw new Error('The Search Console API quota is used up for now. Try again in a few minutes.');
  if (code >= 200 && code < 300) throw new Error('Search Console sent a response KeywordFlow could not read.');
  throw new Error('Search Console returned an error (' + code + '): ' + detail);
}

/** Adds days to a yyyy-MM-dd date. */
function kfScShift_(ymd, days) {
  const parts = ymd.split('-').map(Number);
  return Utilities.formatDate(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]) + days * 86400000), 'UTC', 'yyyy-MM-dd');
}

/**
 * The reporting period: `days` days ending three days ago (Search Console data arrives with a
 * delay; its days are Pacific Time days), and the period of the same length before it.
 */
function kfScPeriod_(days) {
  const end = kfScShift_(Utilities.formatDate(new Date(), userTimeZone_(), 'yyyy-MM-dd'), -KF_SC_DATA_DELAY_DAYS);
  const start = kfScShift_(end, -(days - 1));
  return {
    startDate: start,
    endDate: end,
    previousStartDate: kfScShift_(start, -days),
    previousEndDate: kfScShift_(start, -1)
  };
}

function kfScPeriodLabel_(period) {
  const label = function (ymd) { return Utilities.formatDate(new Date(ymd + 'T12:00:00Z'), 'UTC', 'MMM d, yyyy'); };
  return label(period.startDate) + ' - ' + label(period.endDate);
}

function kfScEscapeRegex_(text) {
  return String(text).replace(/[\\.+*?()|[\]{}^$]/g, '\\$&');
}

/** Splits keywords into groups whose "^(a|b|c)$" expression stays short enough for the API. */
function kfScGroups_(keywords) {
  const groups = [];
  let current = [];
  let length = 0;
  keywords.forEach(function (keyword) {
    const piece = kfScEscapeRegex_(keyword);
    if (current.length && length + piece.length + 1 > KF_SC_MAX_REGEX) {
      groups.push(current);
      current = [];
      length = 0;
    }
    current.push(keyword);
    length += piece.length + 1;
  });
  if (current.length) groups.push(current);
  return groups;
}

function kfScKeywordFilter_(keywords) {
  return { dimension: 'query', operator: 'includingRegex', expression: '(?i)^(' + keywords.map(kfScEscapeRegex_).join('|') + ')$' };
}

/** The Search Analytics request body for a period, dimensions and extra filters. */
function kfScRequestBody_(settings, startDate, endDate, dimensions, filters, rowLimit) {
  const all = filters.slice();
  if (settings.country) all.push({ dimension: 'country', operator: 'equals', expression: settings.country });
  if (settings.device) all.push({ dimension: 'device', operator: 'equals', expression: settings.device });
  const request = { startDate: startDate, endDate: endDate, dimensions: dimensions, type: 'web', rowLimit: rowLimit || KF_SC_MAX_ROWS };
  if (all.length) request.dimensionFilterGroups = [{ groupType: 'and', filters: all }];
  return request;
}

/** Runs several Search Analytics queries for one property in parallel. */
function kfScQueries_(siteUrl, requests) {
  if (!requests.length) return [];
  const url = KF_SC_API + '/sites/' + encodeURIComponent(siteUrl) + '/searchAnalytics/query';
  const responses = UrlFetchApp.fetchAll(requests.map(function (payload) {
    const options = kfScOptions_(payload);
    options.url = url;
    return options;
  }));
  return responses.map(function (response) { return kfScParse_(response).rows || []; });
}

/**
 * Search Console figures for exact keywords on one property: totals for the period, the previous
 * period's position and the page that got the most clicks. Returns an object keyed by the
 * lower-cased keyword.
 */
function kfScKeywordData_(siteUrl, keywords, settings, period) {
  const groups = kfScGroups_(keywords);
  const requests = [];
  groups.forEach(function (group) {
    const filter = kfScKeywordFilter_(group);
    requests.push(kfScRequestBody_(settings, period.startDate, period.endDate, ['query'], [filter]));
    requests.push(kfScRequestBody_(settings, period.startDate, period.endDate, ['query', 'page'], [filter]));
    requests.push(kfScRequestBody_(settings, period.previousStartDate, period.previousEndDate, ['query'], [filter]));
  });
  const results = kfScQueries_(siteUrl, requests);
  const data = {};
  groups.forEach(function (group, g) {
    (results[g * 3] || []).forEach(function (row) {
      data[String(row.keys[0]).toLowerCase()] = {
        clicks: Number(row.clicks) || 0,
        impressions: Number(row.impressions) || 0,
        ctr: Number(row.ctr) || 0,
        position: Number(row.position) || 0,
        previousPosition: null,
        topPage: ''
      };
    });
    const bestPage = {};
    (results[g * 3 + 1] || []).forEach(function (row) {
      const key = String(row.keys[0]).toLowerCase();
      const best = bestPage[key];
      if (!best || row.clicks > best.clicks || (row.clicks === best.clicks && row.impressions > best.impressions)) bestPage[key] = row;
    });
    Object.keys(bestPage).forEach(function (key) {
      if (data[key]) data[key].topPage = String(bestPage[key].keys[1]);
    });
    (results[g * 3 + 2] || []).forEach(function (row) {
      const key = String(row.keys[0]).toLowerCase();
      if (data[key]) data[key].previousPosition = Number(row.position) || null;
      else data[key] = { clicks: 0, impressions: 0, ctr: 0, position: 0, previousPosition: Number(row.position) || null, topPage: '', lost: true };
    });
  });
  return data;
}

/**
 * The change label for one keyword: positions are averages and a smaller number is better. "new" has
 * no data in the previous period, "lost" had data then but none now, "not found" has none in either.
 */
function kfScChange_(found, position, previousPosition) {
  if (!found) return previousPosition ? 'lost' : 'not found';
  if (!previousPosition) return 'new';
  const moved = Math.round((previousPosition - position) * 10) / 10;
  if (moved > 0) return 'up ' + moved;
  if (moved < 0) return 'down ' + Math.abs(moved);
  return 'unchanged';
}

/* ------------------------------------------------------------------ *
 * Checking the tracked keywords
 * ------------------------------------------------------------------ */

/**
 * Asks Search Console about the tracked keywords whose Domain matches the chosen property and appends
 * one row per keyword to the "KeywordFlow Search Console" sheet. Nothing is written to the Position
 * column or to the history. On any failure nothing is written.
 * @param {{siteUrl?: string, days?: number, country?: string, device?: string}} config Optional
 *     changes to the saved settings, applied before the check
 */
function checkWithSearchConsole(config) {
  try {
    if (config && typeof config === 'object' && Object.keys(config).length) {
      const saved = saveSearchConsoleSettings(config);
      if (!saved.success) return saved;
    }
    const settings = getSearchConsoleSettings();
    if (!settings.siteUrl) return { success: false, error: 'Choose your Search Console property first.' };
    const tracked = listTrackedKeywords();
    if (!tracked.success) return tracked;

    const host = kfSiteHost_(settings.siteUrl);
    const keywords = [];
    const seen = {};
    tracked.keywords.forEach(function (row) {
      const lower = row.keyword.toLowerCase();
      if (seen[lower] || !kfDomainMatches_(kfDomainHost_(row.domain), host)) return;
      seen[lower] = true;
      keywords.push(row.keyword);
    });
    if (keywords.length === 0) {
      return {
        success: false,
        error: 'None of the keywords on "' + KF_SHEET_NAME + '" has the domain ' + host + ', so there is nothing to look up. Add keywords with that domain first.'
      };
    }
    if (keywords.length > KF_SC_MAX_KEYWORDS) {
      return { success: false, error: 'That property has ' + keywords.length + ' tracked keywords; a check handles at most ' + KF_SC_MAX_KEYWORDS + '. Nothing was checked.' };
    }

    const period = kfScPeriod_(settings.days);
    const data = kfScKeywordData_(settings.siteUrl, keywords, settings, period);
    const results = keywords.map(function (keyword) {
      const entry = data[keyword.toLowerCase()];
      const found = !!entry && !entry.lost && entry.impressions > 0;
      return {
        keyword: keyword,
        found: found,
        clicks: found ? entry.clicks : null,
        impressions: found ? entry.impressions : null,
        ctr: found ? entry.ctr : null,
        position: found ? Math.round(entry.position * 10) / 10 : null,
        previousPosition: entry && entry.previousPosition ? Math.round(entry.previousPosition * 10) / 10 : null,
        change: kfScChange_(found, found ? entry.position : 0, entry ? entry.previousPosition : null),
        topPage: found ? entry.topPage : ''
      };
    });

    kfWithLock_(function () {
      kfScWriteRows_(settings.siteUrl, period, results);
    });

    const foundCount = results.filter(function (result) { return result.found; }).length;
    const periodLabel = kfScPeriodLabel_(period);
    return {
      success: true,
      sheetName: KF_SC_SHEET_NAME,
      results: results,
      period: periodLabel,
      message: 'Search Console had data for ' + foundCount + ' of ' + results.length + ' keyword' + (results.length === 1 ? '' : 's') +
        ' on ' + kfSiteLabel_(settings.siteUrl) + ' for ' + periodLabel + '. The figures were added to "' + KF_SC_SHEET_NAME + '".'
    };
  } catch (error) {
    return { success: false, error: kfMessage_(error) };
  }
}

/** The Search Console sheet; a sheet with that name holding other data is never used. */
function kfScSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(KF_SC_SHEET_NAME);
  if (sheet && sheet.getLastRow() > 0) {
    const header = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (value) { return kfTrim_(value); });
    if (header.indexOf('Property') === -1 || header.indexOf('Avg Position') === -1) {
      throw new Error('The sheet "' + KF_SC_SHEET_NAME + '" holds other data. Rename it so KeywordFlow can create its own sheet.');
    }
    return sheet;
  }
  if (!sheet) sheet = spreadsheet.insertSheet(KF_SC_SHEET_NAME);
  const range = sheet.getRange(1, 1, 1, KF_SC_HEADERS.length);
  range.setValues([KF_SC_HEADERS]);
  range.setFontWeight('bold');
  sheet.setFrozenRows(1);
  return sheet;
}

function kfScWriteRows_(siteUrl, period, results) {
  const sheet = kfScSheet_();
  const info = kfHeaderInfo_(sheet);
  const settings = getUserSettings();
  const iso = kfToday_(settings);
  const periodText = "'" + kfScPeriodLabel_(period);
  const width = Math.max(info.headers.length, KF_SC_HEADERS.length);
  const rows = results.map(function (result) {
    const row = [];
    for (let c = 0; c < width; c++) row.push('');
    const put = function (header, value) {
      const col = info.index[header.toLowerCase()];
      if (col !== undefined) row[col] = value;
    };
    put('Date (ISO)', "'" + iso);
    put('Date', "'" + kfDisplayFromIso_(iso, settings.dateFormat));
    put('Property', kfText_(siteUrl));
    put('Keyword', kfText_(result.keyword));
    put('Clicks', result.found ? result.clicks : '');
    put('Impressions', result.found ? result.impressions : '');
    put('CTR', result.found ? result.ctr : '');
    put('Avg Position', result.found ? result.position : '');
    put('Previous Avg Position', result.previousPosition === null ? '' : result.previousPosition);
    put('Change', result.change);
    put('Top Page', result.topPage ? kfText_(result.topPage) : '');
    put('Period', periodText);
    return row;
  });
  const start = sheet.getLastRow() + 1;
  if (sheet.getMaxRows() < start + rows.length - 1) sheet.insertRowsAfter(sheet.getMaxRows(), start + rows.length - 1 - sheet.getMaxRows());
  sheet.getRange(start, 1, rows.length, width).setValues(rows);
  const formats = { 'Clicks': '#,##0', 'Impressions': '#,##0', 'CTR': '0.00%', 'Avg Position': '0.0', 'Previous Avg Position': '0.0' };
  Object.keys(formats).forEach(function (header) {
    const col = info.index[header.toLowerCase()];
    if (col !== undefined) sheet.getRange(start, col + 1, rows.length, 1).setNumberFormat(formats[header]);
  });
}

/* ------------------------------------------------------------------ *
 * Keyword ideas from the site's real searches
 * ------------------------------------------------------------------ */

/**
 * Searches the property already appears for that are not tracked yet, most impressions first.
 * @param {{containing?: string, positions?: string, minImpressions?: number}} config positions is
 *     'striking' (average position 4 to 20, the default), 'top10' or 'all'
 */
function findSearchConsoleIdeas(config) {
  try {
    const opts = config && typeof config === 'object' ? config : {};
    const settings = getSearchConsoleSettings();
    if (!settings.siteUrl) return { success: false, error: 'Choose your Search Console property first.' };
    const containing = kfTrim_(opts.containing);
    if (containing.length > KF_MAX_TEXT) return { success: false, error: 'The search text is too long.' };
    const positions = kfTrim_(opts.positions) || 'striking';
    if (['striking', 'top10', 'all'].indexOf(positions) === -1) return { success: false, error: 'Choose which positions to show.' };
    const minImpressions = Math.max(0, Math.round(Number(opts.minImpressions) || 0));

    const tracked = {};
    const trackedList = listTrackedKeywords();
    (trackedList.keywords || []).forEach(function (row) { tracked[row.keyword.toLowerCase()] = true; });

    const period = kfScPeriod_(settings.days);
    const filters = containing ? [{ dimension: 'query', operator: 'contains', expression: containing }] : [];
    const request = kfScRequestBody_(settings, period.startDate, period.endDate, ['query'], filters, 5000);
    const rows = kfScQueries_(settings.siteUrl, [request])[0] || [];
    const inRange = function (position) {
      if (positions === 'all') return true;
      if (positions === 'top10') return position <= 10;
      return position > 3 && position <= 20;
    };
    const ideas = rows
      .map(function (row) {
        return {
          query: String(row.keys[0]),
          clicks: Number(row.clicks) || 0,
          impressions: Number(row.impressions) || 0,
          ctr: Number(row.ctr) || 0,
          position: Math.round(Number(row.position) * 10) / 10
        };
      })
      .filter(function (idea) { return !tracked[idea.query.toLowerCase()] && idea.impressions >= minImpressions && inRange(idea.position); })
      .sort(function (a, b) { return b.impressions - a.impressions; })
      .slice(0, 50);
    const periodLabel = kfScPeriodLabel_(period);
    return {
      success: true,
      ideas: ideas,
      period: periodLabel,
      message: ideas.length
        ? 'Found ' + ideas.length + ' search' + (ideas.length === 1 ? '' : 'es') + ' on ' + kfSiteLabel_(settings.siteUrl) + ' for ' + periodLabel + '.'
        : 'No untracked searches matched for ' + periodLabel + '. Try other positions, a lower minimum or different text.'
    };
  } catch (error) {
    return { success: false, error: kfMessage_(error) };
  }
}
