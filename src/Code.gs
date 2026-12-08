/**
 * KeywordFlow - Google Sheets keyword tracking worksheet
 * Author: Isreal Oyarinde
 *
 * KeywordFlow maintains a keyword tracking sheet that YOU fill in:
 * - Build and manage a keyword list for one or more domains
 * - Record the positions you observe yourself (or paste from another tool)
 * - Keep an append-only history of the checks you logged, with change
 *   indicators derived only from your own consecutive entries
 * - Group keywords by an intent and a topic label that you assign
 * - Keep one column per competitor that you fill in by hand
 * - Summarise that data into a ranking distribution report
 * - Expand seed keywords into keyword ideas using naming patterns
 *
 * KeywordFlow does NOT invent search rankings, search volume, difficulty or
 * traffic. There is no free Google ranking API available to Apps Script and
 * scraping Google's results violates their Terms of Service, so no such
 * numbers are produced. Every value shown is either one you entered or a
 * difference between two values you entered.
 *
 * The one exception is the optional SerpApi integration, which is disabled
 * until you enter your own paid SerpApi key. Positions it returns are written
 * to the history sheet tagged with the source "api" so you can always tell
 * which numbers came from where.
 */

function onInstall(e) {
  onOpen(e);
}

function onOpen(e) {
  const ui = SpreadsheetApp.getUi();
  ui.createAddonMenu()
    .addItem('📊 Open Dashboard', 'showSidebar')
    .addSeparator()
    .addItem('📝 Set Up Keyword Sheet', 'setupKeywordSheetFromMenu')
    .addItem('🕘 Write History Report Sheet', 'buildHistoryReportSheetFromMenu')
    .addItem('🔎 Search Console Check', 'showSearchConsoleSidebar')
    .addItem('📈 SEO Report', 'showReportSidebar')
    .addSeparator()
    .addItem('⚙️ Settings', 'showSettingsSidebar')
    .addItem('❓ Help', 'showHelp')
    .addToUi();
}

/**
 * Opens the sidebar, on the Keywords tab or on the tab named by `tab`. Menu handlers cannot take
 * arguments, so each tab has its own menu function below.
 */
function showSidebar(tab) {
  const template = HtmlService.createTemplateFromFile('Sidebar');
  template.initialTab = KF_TABS.indexOf(tab) === -1 ? 'list' : tab;
  SpreadsheetApp.getUi().showSidebar(template.evaluate().setTitle('KeywordFlow Dashboard'));
}

function showReportSidebar() {
  showSidebar('reports');
}

function showSettingsSidebar() {
  showSidebar('settings');
}

function showSearchConsoleSidebar() {
  showSidebar('console');
}

function showHelp() {
  const template = HtmlService.createTemplateFromFile('Help');
  template.version = KF_VERSION;
  SpreadsheetApp.getUi().showModalDialog(template.evaluate().setWidth(480).setHeight(600), 'KeywordFlow Help');
}

const KF_VERSION = '1.1.0';
const KF_TABS = ['list', 'ideas', 'history', 'groups', 'rivals', 'reports', 'console', 'settings'];

const KF_SHEET_NAME = 'KeywordFlow Tracking';
const KF_HISTORY_SHEET_NAME = 'KeywordFlow History';
const KF_HISTORY_REPORT_SHEET_NAME = 'KeywordFlow History Report';

const KF_HEADERS = ['Keyword', 'Domain', 'Position', 'Ranking URL', 'Notes', 'Last Updated', 'Intent', 'Topic'];
const KF_HISTORY_HEADERS = ['Date (ISO)', 'Date', 'Keyword', 'Domain', 'Status', 'Position', 'Source', 'Notes'];
const KF_HISTORY_REPORT_HEADERS = ['Keyword', 'Domain', 'Checks Logged', 'First Check', 'First Position',
  'Latest Check', 'Latest Position', 'Latest Change', 'Places Moved', 'Compared With'];

const KF_COMPETITOR_PREFIX = 'Competitor: ';
const KF_COMPETITORS_KEY = 'KF_competitors';
const KF_SETTINGS_KEY = 'KF_userSettings';
const KF_SERP_KEY = 'KF_serpApi';

const KF_INTENTS = ['informational', 'navigational', 'commercial', 'transactional'];
const KF_DATE_FORMATS = ['yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy'];
const KF_STATUS_RANKING = 'ranking';
const KF_STATUS_NOT_RANKING = 'not ranking';
const KF_STATUS_NOT_CHECKED = 'not checked';
const KF_STATUSES = [KF_STATUS_RANKING, KF_STATUS_NOT_RANKING, KF_STATUS_NOT_CHECKED];

const KF_SERP_ENDPOINT = 'https://serpapi.com/search.json';

// Longest keyword, domain, topic, competitor name or note KeywordFlow writes.
const KF_MAX_TEXT = 200;

/* ------------------------------------------------------------------ *
 * Small shared helpers
 * ------------------------------------------------------------------ */

/**
 * Returns the spreadsheet UI, or null when there is no UI context
 * (installable triggers, API executions). Callers must treat null as
 * "cannot ask the user". Same shape as ReviewFlow's helper.
 */
function getUiSafe_() {
  try {
    return SpreadsheetApp.getUi();
  } catch (e) {
    return null;
  }
}

function kfTrim_(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

/**
 * Text typed by the user is written as text. Sheets turns a string such as "=1+1", "+5", "2026-05-05",
 * "007" or "TRUE" into a formula, a number, a date or a boolean when it is written with setValues; a
 * leading apostrophe stores the literal text instead (the apostrophe is not part of the value).
 */
function kfText_(value) {
  if (typeof value !== 'string' || value === '') return value;
  const special = /^\s*[=+\-@']/.test(value) ||
    /^[\d\s.,$€£%()+-]+$/.test(value) ||
    /^\d{1,4}[\/.\-]\d{1,2}([\/.\-]\d{1,4})?$/.test(value) ||
    /^(true|false)$/i.test(value);
  return special ? "'" + value : value;
}

/**
 * A history date cell as yyyy-MM-dd. Cells written by KeywordFlow are text, but Sheets turns a typed
 * or pasted date into a real date: that is read in the spreadsheet's time zone, where Sheets read it.
 */
function kfIsoFromCell_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? '' : Utilities.formatDate(value, userTimeZone_(), 'yyyy-MM-dd');
  }
  return kfTrim_(value);
}

/** The message of an error without the "Error:" prefix of String(error). */
function kfMessage_(error) {
  return String(error && error.message ? error.message : error).replace(/^(Exception|Error):\s*/, '');
}

/** Runs fn while holding the document lock, so two people cannot interleave writes. */
function kfWithLock_(fn) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(15000)) throw new Error('KeywordFlow is busy with another change in this spreadsheet. Try again in a few seconds.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** Builds the "keyword|domain" identity used to join sheets together. */
function kfRowKey_(keyword, domain) {
  return kfTrim_(keyword).toLowerCase() + '|' + kfTrim_(domain).toLowerCase();
}

/** 1-based column number to its A1 letters, for messages about a column. */
function kfColumnLabel_(colIndex) {
  let n = colIndex;
  let label = '';
  while (n > 0) {
    const remainder = (n - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label || 'A';
}

/**
 * Maps a header row to zero-based column indexes, keyed by lowercase header.
 */
function kfIndexHeaders_(headerRow) {
  const index = {};
  for (let i = 0; i < headerRow.length; i++) {
    const name = kfTrim_(headerRow[i]).toLowerCase();
    if (name && !(name in index)) index[name] = i;
  }
  return index;
}

function kfHeaderInfo_(sheet) {
  const lastCol = sheet.getLastColumn();
  const width = lastCol > 0 ? lastCol : 1;
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return kfTrim_(h); });
  return { headers: headers, index: kfIndexHeaders_(headers), lastCol: lastCol };
}

/**
 * A position is a whole number of 1 or more. Anything else — blank, text,
 * zero, a decimal — is null, meaning "no position recorded". Null is never
 * turned into 0 or 100.
 */
function kfParsePosition_(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return isFinite(raw) && raw >= 1 && Math.floor(raw) === raw ? raw : null;
  }
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) return null;
  const value = parseInt(text, 10);
  return value >= 1 ? value : null;
}

function kfNormaliseStatus_(raw) {
  const text = kfTrim_(raw).toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  if (text === KF_STATUS_RANKING) return KF_STATUS_RANKING;
  if (text === KF_STATUS_NOT_RANKING || text === 'notranking') return KF_STATUS_NOT_RANKING;
  if (text === KF_STATUS_NOT_CHECKED || text === 'notchecked') return KF_STATUS_NOT_CHECKED;
  return '';
}

function kfIsIsoDate_(text) {
  return /^\d{4}-\d{2}-\d{2}$/.test(kfTrim_(text));
}

/**
 * Reformats a yyyy-MM-dd date into the user's chosen order. Dates the user
 * typed are reformatted as text so that no timezone shift can move them to a
 * neighbouring day; timestamps KeywordFlow generates itself go through
 * Utilities.formatDate with the user's timezone (kfToday_ below).
 */
function kfDisplayFromIso_(iso, dateFormat) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(kfTrim_(iso));
  if (!parts) return kfTrim_(iso);
  if (dateFormat === 'dd/MM/yyyy') return parts[3] + '/' + parts[2] + '/' + parts[1];
  if (dateFormat === 'MM/dd/yyyy') return parts[2] + '/' + parts[3] + '/' + parts[1];
  return parts[1] + '-' + parts[2] + '-' + parts[3];
}

/** Today's date in the user's chosen timezone, as yyyy-MM-dd. */
function kfToday_(settings) {
  return Utilities.formatDate(new Date(), settings.timezone, 'yyyy-MM-dd');
}

/** Current timestamp in the user's chosen timezone and date format. */
function kfTimestamp_(settings) {
  return Utilities.formatDate(new Date(), settings.timezone, settings.dateFormat + ' HH:mm');
}

/* ------------------------------------------------------------------ *
 * Settings
 * ------------------------------------------------------------------ */

/**
 * Get user settings for KeywordFlow. The timezone defaults to the script
 * timezone and the date format to ISO; neither is hardcoded to a country.
 */
function getUserSettings() {
  const defaults = {
    defaultDomain: '',
    maxKeywords: 100,
    timezone: 'UTC',
    dateFormat: KF_DATE_FORMATS[0]
  };

  try {
    defaults.timezone = userTimeZone_() || 'UTC';
  } catch (e) {
    defaults.timezone = 'UTC';
  }

  try {
    const stored = PropertiesService.getDocumentProperties().getProperty(KF_SETTINGS_KEY);
    const saved = stored ? JSON.parse(stored) : {};
    const merged = {
      defaultDomain: kfTrim_(saved.defaultDomain) || defaults.defaultDomain,
      maxKeywords: parseInt(saved.maxKeywords, 10),
      timezone: kfTrim_(saved.timezone) || defaults.timezone,
      dateFormat: kfTrim_(saved.dateFormat)
    };
    if (isNaN(merged.maxKeywords) || merged.maxKeywords < 1) merged.maxKeywords = defaults.maxKeywords;
    if (KF_DATE_FORMATS.indexOf(merged.dateFormat) === -1) merged.dateFormat = defaults.dateFormat;
    merged.scriptTimezone = defaults.timezone;
    merged.dateFormatOptions = KF_DATE_FORMATS.slice();
    merged.intentOptions = KF_INTENTS.slice();
    return merged;
  } catch (error) {
    console.error('Error getting user settings:', error);
    defaults.scriptTimezone = defaults.timezone;
    defaults.dateFormatOptions = KF_DATE_FORMATS.slice();
    defaults.intentOptions = KF_INTENTS.slice();
    return defaults;
  }
}

/**
 * Save user settings for KeywordFlow.
 */
function saveUserSettings(settings) {
  try {
    const current = getUserSettings();
    const clean = {
      defaultDomain: kfTrim_(settings && settings.defaultDomain).replace(/^https?:\/\//i, '').replace(/\/.*$/, ''),
      maxKeywords: settings && settings.maxKeywords ? parseInt(settings.maxKeywords, 10) : 100,
      timezone: kfTrim_(settings && settings.timezone) || current.scriptTimezone,
      dateFormat: kfTrim_(settings && settings.dateFormat)
    };
    if (isNaN(clean.maxKeywords) || clean.maxKeywords < 1) clean.maxKeywords = 100;
    if (clean.maxKeywords > 500) {
      return { success: false, error: 'The limit for one add can be at most 500 keywords.' };
    }
    if (KF_DATE_FORMATS.indexOf(clean.dateFormat) === -1) clean.dateFormat = KF_DATE_FORMATS[0];

    // An IANA zone name ("Europe/Lisbon", "Asia/Kolkata"), or UTC/GMT.
    let zoneKnown = /^(UTC|GMT|[A-Za-z]+\/[A-Za-z0-9_+\-]+(\/[A-Za-z0-9_+\-]+)?)$/.test(clean.timezone);
    if (zoneKnown) {
      try {
        Utilities.formatDate(new Date(), clean.timezone, 'yyyy');
      } catch (zoneError) {
        zoneKnown = false;
      }
    }
    if (!zoneKnown) {
      return {
        success: false,
        error: 'Timezone must be an IANA zone name such as Europe/Lisbon, Asia/Kolkata or America/Sao_Paulo, or UTC.'
      };
    }

    PropertiesService.getDocumentProperties().setProperty(KF_SETTINGS_KEY, JSON.stringify(clean));
    return { success: true, message: 'Settings saved successfully', settings: getUserSettings() };
  } catch (error) {
    console.error('Error saving settings:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/* ------------------------------------------------------------------ *
 * Tracking sheet
 * ------------------------------------------------------------------ */

/**
 * Adds any base column this sheet does not have yet, at the end of the header
 * row, in a single write. Existing columns are never moved or renamed, so a
 * sheet created by an older version keeps its data.
 */
function ensureTrackingColumns_(sheet) {
  let info = kfHeaderInfo_(sheet);
  const missing = [];

  for (let i = 0; i < KF_HEADERS.length; i++) {
    if (!(KF_HEADERS[i].toLowerCase() in info.index)) missing.push(KF_HEADERS[i]);
  }

  if (missing.length > 0) {
    const startCol = info.lastCol + 1;
    const range = sheet.getRange(1, startCol, 1, missing.length);
    range.setValues([missing]);
    range.setFontWeight('bold');
    info = kfHeaderInfo_(sheet);
  }

  return info;
}

/**
 * Adds one column per stored competitor that the sheet does not have yet.
 */
function ensureCompetitorColumns_(sheet) {
  const names = kfReadCompetitors_();
  if (names.length === 0) return kfHeaderInfo_(sheet);

  let info = kfHeaderInfo_(sheet);
  const missing = [];

  for (let i = 0; i < names.length; i++) {
    const header = KF_COMPETITOR_PREFIX + names[i];
    if (!(header.toLowerCase() in info.index)) missing.push(header);
  }

  if (missing.length > 0) {
    const startCol = info.lastCol + 1;
    const range = sheet.getRange(1, startCol, 1, missing.length);
    range.setValues([missing]);
    range.setFontWeight('bold');
    info = kfHeaderInfo_(sheet);
  }

  return info;
}

/**
 * Returns the tracking sheet, creating it with headers if it does not exist.
 * Never clears anything: columns are only ever added.
 */
function getOrCreateKeywordSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(KF_SHEET_NAME);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(KF_SHEET_NAME);
  }

  ensureTrackingColumns_(sheet);
  const info = ensureCompetitorColumns_(sheet);

  const width = Math.max(info.headers.length, 1);
  sheet.getRange(1, 1, 1, width).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.autoResizeColumns(1, width);

  return sheet;
}

/**
 * Creates the tracking sheet (sidebar entry point).
 */
function setupKeywordSheet() {
  try {
    const sheet = getOrCreateKeywordSheet_();
    return {
      success: true,
      sheetName: sheet.getName(),
      message: `Sheet "${sheet.getName()}" is ready. Enter positions in the Position column yourself.`
    };
  } catch (error) {
    console.error('Error setting up keyword sheet:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/**
 * Creates the tracking sheet (menu entry point).
 */
function setupKeywordSheetFromMenu() {
  const ui = SpreadsheetApp.getUi();
  const result = setupKeywordSheet();
  if (result.success) {
    ui.alert('KeywordFlow', result.message, ui.ButtonSet.OK);
  } else {
    ui.alert('KeywordFlow', 'Could not set up the sheet: ' + result.error, ui.ButtonSet.OK);
  }
}

/**
 * Reads the tracking sheet once and returns its rows plus the header layout.
 */
function kfReadTracking_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(KF_SHEET_NAME);

  if (!sheet) {
    return { ok: false, error: `No "${KF_SHEET_NAME}" sheet found. Use "Set Up Keyword Sheet" first.` };
  }

  const lastRow = sheet.getLastRow();
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const values = sheet.getRange(1, 1, Math.max(lastRow, 1), lastCol).getValues();
  const index = kfIndexHeaders_(values[0]);

  if (!('keyword' in index)) {
    return { ok: false, error: `The "${KF_SHEET_NAME}" sheet has no Keyword column.` };
  }

  return {
    ok: true,
    sheet: sheet,
    values: values,
    headers: values[0],
    index: index,
    lastRow: lastRow,
    lastCol: lastCol
  };
}

/**
 * Appends the user's own keywords to the tracking sheet. Only the keyword and
 * domain the user typed are written; every other column is left blank for the
 * user to fill in.
 */
function addKeywords(config) {
  try {
    return kfWithLock_(function () {
      return addKeywordsLocked_(config);
    });
  } catch (error) {
    console.error('Error adding keywords:', error);
    return { success: false, error: error.message };
  }
}

function addKeywordsLocked_(config) {
  try {
    const domain = kfTrim_(config && config.domain);
    const rawKeywords = Array.isArray(config && config.keywords) ? config.keywords : [];

    const keywords = [];
    for (let i = 0; i < rawKeywords.length; i++) {
      const keyword = kfTrim_(rawKeywords[i]);
      if (keyword) keywords.push(keyword);
    }

    if (keywords.length === 0) {
      return { success: false, error: 'No keywords provided.' };
    }
    if (domain.length > KF_MAX_TEXT) {
      return { success: false, error: 'The domain is too long (at most ' + KF_MAX_TEXT + ' characters).' };
    }
    const tooLong = keywords.filter(function (keyword) { return keyword.length > KF_MAX_TEXT; });
    if (tooLong.length > 0) {
      return { success: false, error: 'A keyword can have at most ' + KF_MAX_TEXT + ' characters ("' + tooLong[0].substring(0, 40) + '..." is longer). Nothing was added.' };
    }
    const limit = getUserSettings().maxKeywords;
    if (keywords.length > limit) {
      return {
        success: false,
        error: 'That is ' + keywords.length + ' keywords; the limit for one add is ' + limit + '. Raise it in Settings or add fewer. Nothing was added.'
      };
    }

    const sheet = getOrCreateKeywordSheet_();
    const info = kfHeaderInfo_(sheet);
    const width = Math.max(info.headers.length, KF_HEADERS.length);
    const keywordCol = info.index['keyword'];
    const domainCol = info.index['domain'];

    if (keywordCol === undefined) {
      return { success: false, error: `The "${KF_SHEET_NAME}" sheet has no Keyword column.` };
    }

    // Read existing keyword/domain pairs once so duplicates are skipped.
    const existing = {};
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const existingValues = sheet.getRange(2, 1, lastRow - 1, info.headers.length).getValues();
      for (let i = 0; i < existingValues.length; i++) {
        const key = kfRowKey_(existingValues[i][keywordCol],
          domainCol === undefined ? '' : existingValues[i][domainCol]);
        existing[key] = true;
      }
    }

    const rows = [];
    const skipped = [];
    for (let i = 0; i < keywords.length; i++) {
      const key = kfRowKey_(keywords[i], domain);
      if (existing[key]) {
        skipped.push(keywords[i]);
        continue;
      }
      existing[key] = true;

      const row = [];
      for (let c = 0; c < width; c++) row.push('');
      row[keywordCol] = kfText_(keywords[i]);
      if (domainCol !== undefined) row[domainCol] = kfText_(domain);
      rows.push(row);
    }

    if (rows.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, width).setValues(rows);
    }

    return {
      success: true,
      sheetName: sheet.getName(),
      added: rows.length,
      skipped: skipped.length,
      message: rows.length === 0
        ? 'All of those keywords are already in the sheet.'
        : `Added ${rows.length} keyword${rows.length === 1 ? '' : 's'} to "${sheet.getName()}"` +
          (skipped.length ? `, skipped ${skipped.length} already present.` : '. Fill in the Position column yourself.')
    };

  } catch (error) {
    console.error('Error adding keywords:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/**
 * Lists the keyword/domain pairs on the tracking sheet so the sidebar can
 * offer them for history, grouping and competitor comparison.
 */
function listTrackedKeywords() {
  try {
    const data = kfReadTracking_();
    if (!data.ok) return { success: false, error: data.error };

    const keywordCol = data.index['keyword'];
    const domainCol = data.index['domain'];
    const positionCol = data.index['position'];
    const intentCol = data.index['intent'];
    const topicCol = data.index['topic'];

    const keywords = [];
    for (let i = 1; i < data.values.length; i++) {
      const row = data.values[i];
      const keyword = kfTrim_(row[keywordCol]);
      if (!keyword) continue;
      const domain = domainCol === undefined ? '' : kfTrim_(row[domainCol]);
      keywords.push({
        keyword: keyword,
        domain: domain,
        key: kfRowKey_(keyword, domain),
        position: positionCol === undefined ? null : kfParsePosition_(row[positionCol]),
        intent: intentCol === undefined ? '' : kfTrim_(row[intentCol]),
        topic: topicCol === undefined ? '' : kfTrim_(row[topicCol])
      });
    }

    return { success: true, keywords: keywords, count: keywords.length };
  } catch (error) {
    console.error('Error listing tracked keywords:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/* ------------------------------------------------------------------ *
 * Position history (append-only)
 * ------------------------------------------------------------------ */

function getOrCreateHistorySheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(KF_HISTORY_SHEET_NAME);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(KF_HISTORY_SHEET_NAME);
  }

  const info = kfHeaderInfo_(sheet);
  if (!('date (iso)' in info.index)) {
    const startCol = info.lastCol + 1;
    const range = sheet.getRange(1, startCol, 1, KF_HISTORY_HEADERS.length);
    range.setValues([KF_HISTORY_HEADERS]);
    range.setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, KF_HISTORY_HEADERS.length);
  }

  return sheet;
}

/**
 * Reads the whole history sheet once, groups the rows by keyword+domain,
 * sorts each series oldest-first and works out the change between each pair
 * of consecutive observations. Every number here comes from a row the user
 * (or their own SerpApi key) put there.
 */
function kfHistoryIndex_() {
  const settings = getUserSettings();
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(KF_HISTORY_SHEET_NAME);
  const index = { byKey: {}, total: 0, skipped: 0, settings: settings, exists: !!sheet };

  if (!sheet || sheet.getLastRow() < 2) return index;

  const lastCol = Math.max(sheet.getLastColumn(), KF_HISTORY_HEADERS.length);
  const values = sheet.getRange(1, 1, sheet.getLastRow(), lastCol).getValues();
  const cols = kfIndexHeaders_(values[0]);

  const isoCol = cols['date (iso)'];
  const keywordCol = cols['keyword'];
  if (isoCol === undefined || keywordCol === undefined) return index;

  const domainCol = cols['domain'];
  const statusCol = cols['status'];
  const positionCol = cols['position'];
  const sourceCol = cols['source'];
  const notesCol = cols['notes'];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const keyword = kfTrim_(row[keywordCol]);
    if (!keyword) continue;

    const iso = kfIsoFromCell_(row[isoCol]);
    if (!kfIsIsoDate_(iso)) {
      index.skipped++;
      continue;
    }

    const domain = domainCol === undefined ? '' : kfTrim_(row[domainCol]);
    const position = positionCol === undefined ? null : kfParsePosition_(row[positionCol]);
    let status = statusCol === undefined ? '' : kfNormaliseStatus_(row[statusCol]);
    if (!status) status = position === null ? KF_STATUS_NOT_CHECKED : KF_STATUS_RANKING;
    if (status === KF_STATUS_RANKING && position === null) status = KF_STATUS_NOT_CHECKED;

    const key = kfRowKey_(keyword, domain);
    if (!index.byKey[key]) {
      index.byKey[key] = { key: key, keyword: keyword, domain: domain, entries: [] };
    }

    index.byKey[key].entries.push({
      iso: iso,
      date: kfDisplayFromIso_(iso, settings.dateFormat),
      keyword: keyword,
      domain: domain,
      status: status,
      position: position,
      source: sourceCol === undefined ? '' : kfTrim_(row[sourceCol]),
      notes: notesCol === undefined ? '' : kfTrim_(row[notesCol]),
      row: i + 1
    });
    index.total++;
  }

  Object.keys(index.byKey).forEach(function (key) {
    const series = index.byKey[key];
    series.entries.sort(function (a, b) {
      if (a.iso === b.iso) return a.row - b.row;
      return a.iso < b.iso ? -1 : 1;
    });
    kfApplyChanges_(series.entries);
    series.latest = series.entries[series.entries.length - 1];
    series.first = series.entries[0];
    series.count = series.entries.length;
  });

  return index;
}

/**
 * Attaches a change indicator to each entry, comparing it with the previous
 * OBSERVATION in the same series ("not checked" rows are skipped over rather
 * than treated as a movement). Nothing is interpolated: an entry with no
 * earlier observation is "new", and a keyword with a single entry has no
 * comparison at all.
 */
function kfApplyChanges_(entries) {
  let previous = null;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];

    if (entry.status === KF_STATUS_NOT_CHECKED) {
      entry.change = {
        type: 'none', delta: null, fromDate: '', toDate: entry.date,
        fromIso: '', toIso: entry.iso, fromPosition: null, toPosition: null
      };
      continue;
    }

    if (!previous) {
      entry.change = {
        type: 'new',
        delta: null,
        fromDate: '',
        toDate: entry.date,
        fromIso: '',
        toIso: entry.iso,
        fromPosition: null,
        toPosition: entry.position
      };
      previous = entry;
      continue;
    }

    const change = {
      type: 'unchanged',
      delta: null,
      fromDate: previous.date,
      toDate: entry.date,
      fromIso: previous.iso,
      toIso: entry.iso,
      fromPosition: previous.position,
      toPosition: entry.position
    };

    if (previous.position !== null && entry.position !== null) {
      const moved = previous.position - entry.position;
      change.delta = Math.abs(moved);
      change.type = moved > 0 ? 'up' : (moved < 0 ? 'down' : 'unchanged');
    } else if (previous.position !== null && entry.position === null) {
      change.type = 'lost';
    } else if (previous.position === null && entry.position !== null) {
      change.type = 'returned';
    } else {
      change.type = 'unchanged';
    }

    entry.change = change;
    previous = entry;
  }
}

function kfChangeLabel_(change) {
  if (!change) return 'no comparison yet';
  if (change.type === 'up') return 'up ' + change.delta + ' place' + (change.delta === 1 ? '' : 's');
  if (change.type === 'down') return 'down ' + change.delta + ' place' + (change.delta === 1 ? '' : 's');
  if (change.type === 'unchanged') {
    return change.toPosition === null ? 'still not ranking' : 'unchanged';
  }
  if (change.type === 'lost') return 'lost — was position ' + change.fromPosition + ', now not ranking';
  if (change.type === 'returned') return 'back in results at position ' + change.toPosition;
  if (change.type === 'new') {
    return change.toPosition === null ? 'first entry, not ranking' : 'first entry';
  }
  if (change.type === 'none') return 'not checked — nothing to compare';
  return 'no comparison yet';
}

/**
 * Appends one check to the history sheet. Nothing is ever overwritten, and a
 * blank position stays blank — "not ranking" and "not checked" are recorded
 * as themselves, not as a position number.
 */
function logPositionCheck(config) {
  try {
    const settings = getUserSettings();
    const keyword = kfTrim_(config && config.keyword);
    const domain = kfTrim_(config && config.domain);

    if (!keyword) {
      return { success: false, error: 'Choose a keyword before logging a check.' };
    }

    const status = kfNormaliseStatus_(config && config.status);
    if (!status) {
      return { success: false, error: 'Choose a status: ranking, not ranking, or not checked.' };
    }

    let position = '';
    if (status === KF_STATUS_RANKING) {
      const raw = kfTrim_(config && config.position);
      if (raw === '') {
        return {
          success: false,
          error: 'Enter the position you observed, or choose "not ranking" / "not checked" instead.'
        };
      }
      const parsed = kfParsePosition_(raw);
      if (parsed === null) {
        return { success: false, error: 'Position must be a whole number of 1 or more. Nothing was recorded.' };
      }
      position = parsed;
    }

    let iso = kfTrim_(config && config.date);
    if (iso === '') {
      iso = kfToday_(settings);
    } else if (!kfIsIsoDate_(iso)) {
      return { success: false, error: 'The check date must be a yyyy-MM-dd date. Nothing was recorded.' };
    }

    const notes = kfTrim_(config && config.notes);
    if (notes.length > 500 || keyword.length > KF_MAX_TEXT || domain.length > KF_MAX_TEXT) {
      return { success: false, error: 'The keyword, domain or notes are too long. Nothing was recorded.' };
    }

    const written = kfWithLock_(function () {
      return kfAppendHistoryRows_([{
        iso: iso,
        keyword: keyword,
        domain: domain,
        status: status,
        position: position,
        source: 'manual',
        notes: notes
      }], settings);
    });

    return {
      success: true,
      sheetName: written.sheetName,
      date: kfDisplayFromIso_(iso, settings.dateFormat),
      timezone: settings.timezone,
      message: 'Logged ' + status + (position === '' ? '' : ' at position ' + position) +
        ' for "' + keyword + '" on ' + kfDisplayFromIso_(iso, settings.dateFormat) +
        ' (' + settings.timezone + ').'
    };

  } catch (error) {
    console.error('Error logging position check:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/**
 * Writes history rows in one batched append.
 */
function kfAppendHistoryRows_(records, settings) {
  const sheet = getOrCreateHistorySheet_();
  const info = kfHeaderInfo_(sheet);
  const width = Math.max(info.headers.length, KF_HISTORY_HEADERS.length);

  const rows = records.map(function (record) {
    const row = [];
    for (let c = 0; c < width; c++) row.push('');
    // Dates, keywords and notes are written as text: Sheets would otherwise turn the ISO date and
    // the display date into real dates (which the history reader then could not tell apart).
    row[info.index['date (iso)']] = "'" + record.iso;
    if (info.index['date'] !== undefined) row[info.index['date']] = "'" + kfDisplayFromIso_(record.iso, settings.dateFormat);
    if (info.index['keyword'] !== undefined) row[info.index['keyword']] = kfText_(record.keyword);
    if (info.index['domain'] !== undefined) row[info.index['domain']] = kfText_(record.domain);
    if (info.index['status'] !== undefined) row[info.index['status']] = record.status;
    if (info.index['position'] !== undefined) row[info.index['position']] = record.position;
    if (info.index['source'] !== undefined) row[info.index['source']] = record.source;
    if (info.index['notes'] !== undefined) row[info.index['notes']] = kfText_(record.notes);
    return row;
  });

  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, width).setValues(rows);
  return { sheetName: sheet.getName(), rows: rows.length };
}

/**
 * The history of one keyword, oldest first, with the change between each pair
 * of consecutive observations the user recorded.
 */
function getKeywordHistory(config) {
  try {
    const keyword = kfTrim_(config && config.keyword);
    const domain = kfTrim_(config && config.domain);

    if (!keyword) return { success: false, error: 'Choose a keyword first.' };

    const index = kfHistoryIndex_();
    const series = index.byKey[kfRowKey_(keyword, domain)];

    if (!series) {
      return {
        success: true,
        keyword: keyword,
        domain: domain,
        entries: [],
        timezone: index.settings.timezone,
        dateFormat: index.settings.dateFormat,
        skipped: index.skipped,
        message: 'No checks logged for this keyword yet.'
      };
    }

    const entries = series.entries.map(function (entry) {
      return {
        date: entry.date,
        iso: entry.iso,
        status: entry.status,
        position: entry.position,
        source: entry.source,
        notes: entry.notes,
        changeType: entry.change ? entry.change.type : 'none',
        changeLabel: kfChangeLabel_(entry.change),
        changeFrom: entry.change ? entry.change.fromDate : '',
        changeTo: entry.change ? entry.change.toDate : '',
        delta: entry.change ? entry.change.delta : null
      };
    });

    return {
      success: true,
      keyword: series.keyword,
      domain: series.domain,
      entries: entries,
      count: entries.length,
      timezone: index.settings.timezone,
      dateFormat: index.settings.dateFormat,
      skipped: index.skipped,
      latestChange: kfChangeLabel_(series.latest.change),
      message: entries.length === 1 ? 'One check logged — no comparison yet.' : ''
    };

  } catch (error) {
    console.error('Error reading keyword history:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/**
 * Writes one row per keyword to a history report sheet: how many checks were
 * logged, the first and latest of them, and the movement between the last two
 * observations. Every column is a value the user entered or a difference
 * between two of them. Written in a single batched setValues.
 */
function buildHistoryReportSheet() {
  try {
    return kfWithLock_(buildHistoryReportSheetLocked_);
  } catch (error) {
    console.error('Error building history report sheet:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function buildHistoryReportSheetLocked_() {
  try {
    const index = kfHistoryIndex_();
    const keys = Object.keys(index.byKey);

    if (keys.length === 0) {
      return {
        success: false,
        error: index.exists
          ? `No usable rows in "${KF_HISTORY_SHEET_NAME}" yet. Log a check first.`
          : `No "${KF_HISTORY_SHEET_NAME}" sheet yet. Log a check first.`
      };
    }

    keys.sort(function (a, b) {
      const left = index.byKey[a];
      const right = index.byKey[b];
      if (left.keyword === right.keyword) return String(left.domain).localeCompare(String(right.domain));
      return String(left.keyword).localeCompare(String(right.keyword));
    });

    const rows = keys.map(function (key) {
      const series = index.byKey[key];
      const change = series.latest.change;
      return [
        kfText_(series.keyword),
        kfText_(series.domain),
        series.count,
        "'" + series.first.date,
        series.first.position === null ? series.first.status : series.first.position,
        "'" + series.latest.date,
        series.latest.position === null ? series.latest.status : series.latest.position,
        kfChangeLabel_(change),
        change && change.delta !== null ? change.delta : '',
        change && change.fromDate ? change.fromDate + ' → ' + change.toDate : ''
      ];
    });

    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = spreadsheet.getSheetByName(KF_HISTORY_REPORT_SHEET_NAME);
    if (!sheet) sheet = spreadsheet.insertSheet(KF_HISTORY_REPORT_SHEET_NAME);

    const previousRows = sheet.getLastRow();
    if (previousRows > 1) {
      sheet.getRange(2, 1, previousRows - 1, Math.max(sheet.getLastColumn(), KF_HISTORY_REPORT_HEADERS.length)).clearContent();
    }

    const headerRange = sheet.getRange(1, 1, 1, KF_HISTORY_REPORT_HEADERS.length);
    headerRange.setValues([KF_HISTORY_REPORT_HEADERS]);
    headerRange.setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange(2, 1, rows.length, KF_HISTORY_REPORT_HEADERS.length).setValues(rows);
    sheet.autoResizeColumns(1, KF_HISTORY_REPORT_HEADERS.length);

    return {
      success: true,
      sheetName: sheet.getName(),
      keywords: rows.length,
      skipped: index.skipped,
      message: `Wrote ${rows.length} keyword${rows.length === 1 ? '' : 's'} to "${sheet.getName()}"` +
        (index.skipped ? `. ${index.skipped} history row${index.skipped === 1 ? ' was' : 's were'} skipped for having no yyyy-MM-dd date.` : '.')
    };

  } catch (error) {
    console.error('Error building history report sheet:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function buildHistoryReportSheetFromMenu() {
  const ui = SpreadsheetApp.getUi();
  const result = buildHistoryReportSheet();
  if (result.success) {
    ui.alert('KeywordFlow', result.message, ui.ButtonSet.OK);
  } else {
    ui.alert('KeywordFlow', result.error, ui.ButtonSet.OK);
  }
}

/* ------------------------------------------------------------------ *
 * Grouping by intent and topic
 * ------------------------------------------------------------------ */

/**
 * Assigns an intent and/or a topic to every row that matches the chosen scope,
 * in one batched write per column. Intent is only ever a value the user picked
 * from the four standard intents — nothing is guessed from the keyword text.
 */
function assignIntentAndTopic(config) {
  try {
    return kfWithLock_(function () {
      return assignIntentAndTopicLocked_(config);
    });
  } catch (error) {
    console.error('Error assigning intent/topic:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function assignIntentAndTopicLocked_(config) {
  try {
    const data = kfReadTracking_();
    if (!data.ok) return { success: false, error: data.error };

    const intentCol = data.index['intent'];
    const topicCol = data.index['topic'];
    if (intentCol === undefined || topicCol === undefined) {
      return { success: false, error: 'The tracking sheet has no Intent/Topic columns. Run "Set Up Keyword Sheet" to add them.' };
    }

    const intentMode = kfTrim_(config && config.intentMode) || 'keep';
    const topicMode = kfTrim_(config && config.topicMode) || 'keep';

    if (intentMode === 'keep' && topicMode === 'keep') {
      return { success: false, error: 'Choose an intent to set, a topic to set, or both.' };
    }

    let intentValue = '';
    if (intentMode === 'set') {
      intentValue = kfTrim_(config && config.intent).toLowerCase();
      if (KF_INTENTS.indexOf(intentValue) === -1) {
        return { success: false, error: 'Intent must be one of: ' + KF_INTENTS.join(', ') + '.' };
      }
    } else if (intentMode !== 'clear' && intentMode !== 'keep') {
      return { success: false, error: 'Unrecognised intent action.' };
    }

    let topicValue = '';
    if (topicMode === 'set') {
      topicValue = kfTrim_(config && config.topic);
      if (!topicValue) return { success: false, error: 'Enter the topic label to apply.' };
      if (topicValue.length > KF_MAX_TEXT) return { success: false, error: 'The topic label can have at most ' + KF_MAX_TEXT + ' characters.' };
    } else if (topicMode !== 'clear' && topicMode !== 'keep') {
      return { success: false, error: 'Unrecognised topic action.' };
    }

    if (data.lastRow < 2) return { success: false, error: 'The tracking sheet has no keyword rows yet.' };

    const scope = kfTrim_(config && config.scope) || 'filter';
    const keywordCol = data.index['keyword'];
    const domainCol = data.index['domain'];

    const targets = {};
    let scopeLabel = '';

    if (scope === 'selection') {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      const activeSheet = spreadsheet.getActiveSheet();
      if (activeSheet.getName() !== KF_SHEET_NAME) {
        return { success: false, error: `Select rows on the "${KF_SHEET_NAME}" sheet first — the active sheet is "${activeSheet.getName()}".` };
      }
      const range = spreadsheet.getActiveRange();
      if (!range) return { success: false, error: 'Select the rows you want to assign first.' };
      const firstRow = Math.max(range.getRow(), 2);
      const lastRow = Math.min(range.getLastRow(), data.lastRow);
      if (lastRow < firstRow) return { success: false, error: 'The selection contains no keyword rows.' };
      for (let r = firstRow; r <= lastRow; r++) targets[r] = true;
      scopeLabel = 'the ' + (lastRow - firstRow + 1) + ' selected row' + (lastRow - firstRow === 0 ? '' : 's');
    } else {
      const filterText = kfTrim_(config && config.filterText).toLowerCase();
      const filterDomain = kfTrim_(config && config.filterDomain).toLowerCase();
      for (let i = 1; i < data.values.length; i++) {
        const keyword = kfTrim_(data.values[i][keywordCol]);
        if (!keyword) continue;
        const domain = domainCol === undefined ? '' : kfTrim_(data.values[i][domainCol]).toLowerCase();
        if (filterText && keyword.toLowerCase().indexOf(filterText) === -1) continue;
        if (filterDomain && domain !== filterDomain) continue;
        targets[i + 1] = true;
      }
      scopeLabel = filterText || filterDomain
        ? 'rows matching your filter'
        : 'every keyword row';
    }

    // Only the matching rows are written, in one call per run of neighbouring rows, so formulas and
    // values in the other rows of the Intent and Topic columns are never touched.
    const targetRows = [];
    for (let i = 1; i < data.values.length; i++) {
      if (targets[i + 1] && kfTrim_(data.values[i][keywordCol])) targetRows.push(i + 1);
    }
    const matched = targetRows.length;

    if (matched === 0) {
      return { success: false, error: 'No keyword rows matched, so nothing was changed.' };
    }

    const runs = [];
    targetRows.forEach(function (row) {
      const last = runs[runs.length - 1];
      if (last && last.end === row - 1) last.end = row;
      else runs.push({ start: row, end: row });
    });
    runs.forEach(function (run) {
      const height = run.end - run.start + 1;
      if (intentMode !== 'keep') {
        const intents = [];
        for (let r = 0; r < height; r++) intents.push([intentMode === 'set' ? intentValue : '']);
        data.sheet.getRange(run.start, intentCol + 1, height, 1).setValues(intents);
      }
      if (topicMode !== 'keep') {
        const topics = [];
        for (let r = 0; r < height; r++) topics.push([topicMode === 'set' ? kfText_(topicValue) : '']);
        data.sheet.getRange(run.start, topicCol + 1, height, 1).setValues(topics);
      }
    });

    const parts = [];
    if (intentMode === 'set') parts.push('intent "' + intentValue + '"');
    if (intentMode === 'clear') parts.push('cleared intent');
    if (topicMode === 'set') parts.push('topic "' + topicValue + '"');
    if (topicMode === 'clear') parts.push('cleared topic');

    return {
      success: true,
      updated: matched,
      message: 'Applied ' + parts.join(' and ') + ' to ' + matched + ' row' + (matched === 1 ? '' : 's') +
        ' (' + scopeLabel + ').'
    };

  } catch (error) {
    console.error('Error assigning intent/topic:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function kfEmptyMovement_() {
  return { improved: 0, declined: 0, unchanged: 0, newlyLogged: 0, lost: 0, returned: 0, noComparison: 0 };
}

function kfTallyMovement_(movement, change) {
  if (!change) { movement.noComparison++; return; }
  if (change.type === 'up') movement.improved++;
  else if (change.type === 'down') movement.declined++;
  else if (change.type === 'unchanged') movement.unchanged++;
  else if (change.type === 'lost') movement.lost++;
  else if (change.type === 'returned') movement.returned++;
  else if (change.type === 'new') movement.newlyLogged++;
  else movement.noComparison++;
}

function kfMovementSentence_(movement, sinceDate) {
  const parts = [];
  if (movement.improved) parts.push(movement.improved + ' improved');
  if (movement.declined) parts.push(movement.declined + ' declined');
  if (movement.unchanged) parts.push(movement.unchanged + ' unchanged');
  if (movement.lost) parts.push(movement.lost + ' lost');
  if (movement.returned) parts.push(movement.returned + ' back in results');
  if (movement.newlyLogged) parts.push(movement.newlyLogged + ' with a first entry only');
  if (movement.noComparison) parts.push(movement.noComparison + ' with no comparison yet');

  if (parts.length === 0) return 'No checks logged for this group yet.';
  const moved = movement.improved + movement.declined + movement.unchanged + movement.lost + movement.returned;
  return parts.join(', ') + (moved > 0 && sinceDate ? ' since ' + sinceDate : '');
}

/**
 * Groups the keyword rows by the intent and by the topic the user assigned,
 * and reports the movement of each group using each keyword's own last two
 * observations. No average is presented as a ranking.
 */
function getKeywordGroups() {
  try {
    const data = kfReadTracking_();
    if (!data.ok) return { success: false, error: data.error };

    const settings = getUserSettings();
    const history = kfHistoryIndex_();

    const keywordCol = data.index['keyword'];
    const domainCol = data.index['domain'];
    const intentCol = data.index['intent'];
    const topicCol = data.index['topic'];

    const byIntent = {};
    const byTopic = {};
    let total = 0;
    let withoutIntent = 0;
    let withoutTopic = 0;

    function bucket(store, label) {
      if (!store[label]) {
        store[label] = { label: label, keywords: 0, movement: kfEmptyMovement_(), since: '' };
      }
      return store[label];
    }

    for (let i = 1; i < data.values.length; i++) {
      const row = data.values[i];
      const keyword = kfTrim_(row[keywordCol]);
      if (!keyword) continue;
      total++;

      const domain = domainCol === undefined ? '' : kfTrim_(row[domainCol]);
      const intent = intentCol === undefined ? '' : kfTrim_(row[intentCol]).toLowerCase();
      const topic = topicCol === undefined ? '' : kfTrim_(row[topicCol]);
      if (!intent) withoutIntent++;
      if (!topic) withoutTopic++;

      const series = history.byKey[kfRowKey_(keyword, domain)];
      const change = series && series.latest ? series.latest.change : null;

      const groups = [
        bucket(byIntent, intent || '(no intent assigned)'),
        bucket(byTopic, topic || '(no topic assigned)')
      ];

      for (let g = 0; g < groups.length; g++) {
        groups[g].keywords++;
        kfTallyMovement_(groups[g].movement, change);
        // "since" is the earliest date any keyword in this group was last
        // compared against, in ISO so the comparison is order-independent.
        if (change && change.fromIso) {
          if (!groups[g].sinceIso || change.fromIso < groups[g].sinceIso) {
            groups[g].sinceIso = change.fromIso;
            groups[g].since = change.fromDate;
          }
        }
      }
    }

    function finish(store) {
      return Object.keys(store).sort().map(function (label) {
        const group = store[label];
        group.summary = kfMovementSentence_(group.movement, group.since);
        return group;
      });
    }

    return {
      success: true,
      totalKeywords: total,
      withoutIntent: withoutIntent,
      withoutTopic: withoutTopic,
      byIntent: finish(byIntent),
      byTopic: finish(byTopic),
      timezone: settings.timezone,
      dateFormat: settings.dateFormat,
      historyEntries: history.total
    };

  } catch (error) {
    console.error('Error grouping keywords:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/* ------------------------------------------------------------------ *
 * Competitor columns
 * ------------------------------------------------------------------ */

function kfReadCompetitors_() {
  try {
    const stored = PropertiesService.getDocumentProperties().getProperty(KF_COMPETITORS_KEY);
    const parsed = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(parsed)) return [];
    const names = [];
    for (let i = 0; i < parsed.length; i++) {
      const name = kfTrim_(parsed[i]);
      if (name) names.push(name);
    }
    return names;
  } catch (e) {
    console.error('Error reading competitors:', e);
    return [];
  }
}

function kfWriteCompetitors_(names) {
  PropertiesService.getDocumentProperties().setProperty(KF_COMPETITORS_KEY, JSON.stringify(names));
}

/**
 * Competitor columns actually present on the tracking sheet, read from the
 * header row so a column the user renamed by hand is still recognised.
 */
function kfCompetitorColumns_(headers) {
  const columns = [];
  for (let i = 0; i < headers.length; i++) {
    const header = kfTrim_(headers[i]);
    if (header.toLowerCase().indexOf(KF_COMPETITOR_PREFIX.toLowerCase()) === 0) {
      columns.push({ name: header.substring(KF_COMPETITOR_PREFIX.length).trim(), colIndex: i });
    }
  }
  return columns;
}

function getCompetitors() {
  try {
    const names = kfReadCompetitors_();
    const data = kfReadTracking_();
    const onSheet = data.ok ? kfCompetitorColumns_(data.headers).map(function (c) { return c.name; }) : [];

    return {
      success: true,
      competitors: names,
      onSheet: onSheet,
      sheetReady: data.ok,
      sheetName: KF_SHEET_NAME
    };
  } catch (error) {
    console.error('Error reading competitors:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function addCompetitor(config) {
  try {
    return kfWithLock_(function () {
      return addCompetitorLocked_(config);
    });
  } catch (error) {
    console.error('Error in addCompetitor:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function addCompetitorLocked_(config) {
  try {
    const name = kfTrim_(config && config.name);
    if (!name) return { success: false, error: 'Enter the competitor name.' };
    if (name.length > 60) return { success: false, error: 'Competitor names are limited to 60 characters.' };

    const names = kfReadCompetitors_();
    for (let i = 0; i < names.length; i++) {
      if (names[i].toLowerCase() === name.toLowerCase()) {
        return { success: false, error: '"' + name + '" is already one of your competitors.' };
      }
    }

    names.push(name);
    kfWriteCompetitors_(names);

    const sheet = getOrCreateKeywordSheet_();
    const info = kfHeaderInfo_(sheet);
    const colIndex = info.index[(KF_COMPETITOR_PREFIX + name).toLowerCase()];

    return {
      success: true,
      competitors: names,
      column: colIndex === undefined ? '' : kfColumnLabel_(colIndex + 1),
      message: 'Added "' + name + '". Column ' + (colIndex === undefined ? '' : kfColumnLabel_(colIndex + 1)) +
        ' of "' + sheet.getName() + '" is yours to fill in — KeywordFlow never writes a position there.'
    };
  } catch (error) {
    console.error('Error adding competitor:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function renameCompetitor(config) {
  try {
    return kfWithLock_(function () {
      return renameCompetitorLocked_(config);
    });
  } catch (error) {
    console.error('Error in renameCompetitor:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function renameCompetitorLocked_(config) {
  try {
    const oldName = kfTrim_(config && config.oldName);
    const newName = kfTrim_(config && config.newName);

    if (!oldName) return { success: false, error: 'Choose the competitor to rename.' };
    if (!newName) return { success: false, error: 'Enter the new name.' };
    if (newName.length > 60) return { success: false, error: 'Competitor names are limited to 60 characters.' };

    const names = kfReadCompetitors_();
    let found = -1;
    for (let i = 0; i < names.length; i++) {
      if (names[i].toLowerCase() === oldName.toLowerCase()) found = i;
      else if (names[i].toLowerCase() === newName.toLowerCase()) {
        return { success: false, error: '"' + newName + '" is already one of your competitors.' };
      }
    }
    if (found === -1) return { success: false, error: '"' + oldName + '" is not in your competitor list.' };

    const data = kfReadTracking_();
    if (!data.ok) return { success: false, error: data.error };

    const colIndex = data.index[(KF_COMPETITOR_PREFIX + oldName).toLowerCase()];
    if (colIndex !== undefined) {
      data.sheet.getRange(1, colIndex + 1).setValue(KF_COMPETITOR_PREFIX + newName);
    }

    names[found] = newName;
    kfWriteCompetitors_(names);

    return {
      success: true,
      competitors: names,
      message: colIndex === undefined
        ? 'Renamed "' + oldName + '" to "' + newName + '". No column with the old header was on the sheet, so one for the new name will be added on the next setup.'
        : 'Renamed "' + oldName + '" to "' + newName + '". Column ' + kfColumnLabel_(colIndex + 1) + ' keeps every value you entered.'
    };
  } catch (error) {
    console.error('Error renaming competitor:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/**
 * Guards the one destructive action in KeywordFlow: deleting a competitor
 * column takes the data in it with it. Same shape as ReviewFlow's
 * confirmDestructiveSetup_ — silent when there is nothing to lose, a YES/NO
 * alert naming what goes when there is, and never destructive without a UI.
 */
function confirmDestructiveColumnRemoval_(competitorName, columnLabel, populatedCells) {
  if (populatedCells === 0) {
    return { proceed: true, message: '' };
  }

  const ui = getUiSafe_();
  if (!ui) {
    return {
      proceed: false,
      message: 'Nothing was deleted: removing "' + competitorName + '" would erase column ' + columnLabel +
        ' of "' + KF_SHEET_NAME + '" and the ' + populatedCells + ' value' + (populatedCells === 1 ? '' : 's') +
        ' in it, and there is no UI available to confirm that. Run this from the KeywordFlow sidebar.'
    };
  }

  const response = ui.alert('Delete this competitor column?',
    'Removing this competitor deletes its column and everything you entered in it.\n\n' +
    '• Competitor: ' + competitorName + '\n' +
    '• Sheet: ' + KF_SHEET_NAME + '\n' +
    '• Column: ' + columnLabel + '\n' +
    '• Filled cells that will be deleted: ' + populatedCells + '\n\n' +
    'This cannot be undone. Delete it?',
    ui.ButtonSet.YES_NO);

  if (response !== ui.Button.YES) {
    return { proceed: false, message: 'Cancelled. Nothing was deleted.' };
  }

  return { proceed: true, message: '' };
}

function removeCompetitor(config) {
  try {
    return kfWithLock_(function () {
      return removeCompetitorLocked_(config);
    });
  } catch (error) {
    console.error('Error in removeCompetitor:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function removeCompetitorLocked_(config) {
  try {
    const name = kfTrim_(config && config.name);
    if (!name) return { success: false, error: 'Choose the competitor to remove.' };

    const names = kfReadCompetitors_();
    let found = -1;
    for (let i = 0; i < names.length; i++) {
      if (names[i].toLowerCase() === name.toLowerCase()) found = i;
    }

    const data = kfReadTracking_();
    let colIndex;
    let populated = 0;

    if (data.ok) {
      colIndex = data.index[(KF_COMPETITOR_PREFIX + name).toLowerCase()];
      if (colIndex !== undefined) {
        for (let i = 1; i < data.values.length; i++) {
          if (kfTrim_(data.values[i][colIndex]) !== '') populated++;
        }
      }
    }

    if (found === -1 && colIndex === undefined) {
      return { success: false, error: '"' + name + '" is not in your competitor list and has no column on the sheet.' };
    }

    const columnLabel = colIndex === undefined ? '(none)' : kfColumnLabel_(colIndex + 1);
    const confirmation = confirmDestructiveColumnRemoval_(name, columnLabel, populated);
    if (!confirmation.proceed) {
      return { success: false, error: confirmation.message };
    }

    if (colIndex !== undefined) {
      data.sheet.deleteColumns(colIndex + 1, 1);
    }
    if (found !== -1) {
      names.splice(found, 1);
      kfWriteCompetitors_(names);
    }

    return {
      success: true,
      competitors: names,
      deletedCells: populated,
      message: colIndex === undefined
        ? 'Removed "' + name + '" from your competitor list. There was no column for it on the sheet.'
        : 'Removed "' + name + '": column ' + columnLabel + ' and the ' + populated + ' value' +
          (populated === 1 ? '' : 's') + ' in it were deleted.'
    };
  } catch (error) {
    console.error('Error removing competitor:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/**
 * Your own recorded position for one keyword next to each competitor position
 * you entered, with the gap between them. A blank competitor cell stays blank
 * and produces no gap — KeywordFlow never fills one in.
 */
function getCompetitorComparison(config) {
  try {
    const keyword = kfTrim_(config && config.keyword);
    const domain = kfTrim_(config && config.domain);
    if (!keyword) return { success: false, error: 'Choose a keyword first.' };

    const data = kfReadTracking_();
    if (!data.ok) return { success: false, error: data.error };

    const keywordCol = data.index['keyword'];
    const domainCol = data.index['domain'];
    const positionCol = data.index['position'];
    const competitorColumns = kfCompetitorColumns_(data.headers);

    let matchedRow = null;
    for (let i = 1; i < data.values.length; i++) {
      const rowKeyword = kfTrim_(data.values[i][keywordCol]);
      if (!rowKeyword) continue;
      const rowDomain = domainCol === undefined ? '' : kfTrim_(data.values[i][domainCol]);
      if (kfRowKey_(rowKeyword, rowDomain) === kfRowKey_(keyword, domain)) {
        matchedRow = data.values[i];
        break;
      }
    }

    if (!matchedRow) {
      return { success: false, error: 'That keyword is not on the tracking sheet.' };
    }

    const ownPosition = positionCol === undefined ? null : kfParsePosition_(matchedRow[positionCol]);

    const competitors = competitorColumns.map(function (column) {
      const raw = kfTrim_(matchedRow[column.colIndex]);
      const position = kfParsePosition_(matchedRow[column.colIndex]);
      let gap = null;
      let gapLabel = '';

      if (raw === '') {
        gapLabel = 'blank — you have not entered a position for this competitor';
      } else if (position === null) {
        gapLabel = 'not a position number';
      } else if (ownPosition === null) {
        gapLabel = 'you have no position recorded to compare with';
      } else {
        gap = position - ownPosition;
        if (gap > 0) gapLabel = 'you are ' + gap + ' place' + (gap === 1 ? '' : 's') + ' ahead';
        else if (gap < 0) gapLabel = 'you are ' + Math.abs(gap) + ' place' + (Math.abs(gap) === 1 ? '' : 's') + ' behind';
        else gapLabel = 'same position recorded';
      }

      return {
        name: column.name,
        column: kfColumnLabel_(column.colIndex + 1),
        raw: raw,
        position: position,
        gap: gap,
        gapLabel: gapLabel
      };
    });

    return {
      success: true,
      keyword: keyword,
      domain: domain,
      ownPosition: ownPosition,
      competitors: competitors,
      message: competitors.length === 0 ? 'No competitor columns yet — add a competitor first.' : ''
    };

  } catch (error) {
    console.error('Error comparing competitors:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/* ------------------------------------------------------------------ *
 * Optional SerpApi integration (off until the user supplies their own key)
 * ------------------------------------------------------------------ */

function kfReadSerpConfig_() {
  const config = { enabled: false, apiKey: '', country: '', language: '', location: '' };
  try {
    const stored = PropertiesService.getUserProperties().getProperty(KF_SERP_KEY);
    if (!stored) return config;
    const saved = JSON.parse(stored);
    config.enabled = saved.enabled === true;
    config.apiKey = kfTrim_(saved.apiKey);
    config.country = kfTrim_(saved.country);
    config.language = kfTrim_(saved.language);
    config.location = kfTrim_(saved.location);
    return config;
  } catch (e) {
    return config;
  }
}

function kfMaskKey_(apiKey) {
  const key = kfTrim_(apiKey);
  if (!key) return '';
  const tail = key.length <= 4 ? key : key.substring(key.length - 4);
  return '••••••••' + tail;
}

/** Keeps the key out of any message that leaves this file. */
function kfScrubKey_(text, apiKey) {
  const value = String(text === null || text === undefined ? '' : text);
  const key = kfTrim_(apiKey);
  if (!key) return value;
  return value.split(key).join('[key hidden]');
}

/**
 * The SerpApi panel state. The stored key is never returned in full.
 */
function getSerpApiSettings() {
  try {
    const config = kfReadSerpConfig_();
    return {
      success: true,
      enabled: config.enabled,
      hasKey: config.apiKey !== '',
      maskedKey: kfMaskKey_(config.apiKey),
      country: config.country,
      language: config.language,
      location: config.location,
      endpoint: KF_SERP_ENDPOINT
    };
  } catch (error) {
    console.error('Error reading SerpApi settings:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/**
 * Stores the SerpApi settings in USER properties (never in a sheet, never in
 * document properties). An empty key field leaves any stored key untouched.
 */
function saveSerpApiSettings(config) {
  try {
    const current = kfReadSerpConfig_();
    const submittedKey = kfTrim_(config && config.apiKey);
    const clearKey = !!(config && config.clearKey);

    let apiKey = current.apiKey;
    if (clearKey) apiKey = '';
    else if (submittedKey) apiKey = submittedKey;

    const enabled = !!(config && config.enabled);
    if (enabled && !apiKey) {
      return { success: false, error: 'Paste your own SerpApi key before turning the integration on. Nothing was saved.' };
    }

    const next = {
      enabled: enabled,
      apiKey: apiKey,
      country: kfTrim_(config && config.country).toLowerCase(),
      language: kfTrim_(config && config.language).toLowerCase(),
      location: kfTrim_(config && config.location)
    };

    PropertiesService.getUserProperties().setProperty(KF_SERP_KEY, JSON.stringify(next));

    return {
      success: true,
      settings: getSerpApiSettings(),
      message: clearKey
        ? 'Stored key deleted. The SerpApi integration is off.'
        : 'SerpApi settings saved. The integration is ' + (next.enabled ? 'on' : 'off') + '.'
    };
  } catch (error) {
    console.error('Error saving SerpApi settings:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function kfHostOf_(link) {
  const match = /^https?:\/\/([^\/?#]+)/i.exec(kfTrim_(link));
  if (!match) return '';
  return match[1].toLowerCase().replace(/^www\./, '');
}

function kfDomainMatches_(host, domain) {
  const target = kfTrim_(domain).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  if (!host || !target) return false;
  return host === target || host.length > target.length && host.substring(host.length - target.length - 1) === '.' + target;
}

/**
 * Checks ONE keyword through the user's own SerpApi account: one API call,
 * billed to them. A position is written to the history sheet tagged "api"
 * only when SerpApi itself reported that position for a result on the user's
 * domain. Every failure — no key, HTTP error, quota, unparseable body, no
 * organic results, no result on the domain — is reported as it came back and
 * writes nothing at all.
 */
function checkPositionWithSerpApi(config) {
  const serp = kfReadSerpConfig_();

  try {
    if (!serp.enabled) {
      return { success: false, error: 'The SerpApi integration is off. Turn it on in Settings with your own key. Nothing was recorded.' };
    }
    if (!serp.apiKey) {
      return { success: false, error: 'No SerpApi key is stored. Nothing was recorded.' };
    }

    const keyword = kfTrim_(config && config.keyword);
    const domain = kfTrim_(config && config.domain);
    if (!keyword) return { success: false, error: 'Choose a keyword first. Nothing was recorded.' };
    if (!domain) return { success: false, error: 'This keyword has no domain on the tracking sheet, so there is nothing to match a result against. Nothing was recorded.' };

    const params = [
      'engine=google',
      'q=' + encodeURIComponent(keyword),
      'api_key=' + encodeURIComponent(serp.apiKey)
    ];
    if (serp.country) params.push('gl=' + encodeURIComponent(serp.country));
    if (serp.language) params.push('hl=' + encodeURIComponent(serp.language));
    if (serp.location) params.push('location=' + encodeURIComponent(serp.location));

    let response;
    try {
      response = UrlFetchApp.fetch(KF_SERP_ENDPOINT + '?' + params.join('&'), {
        method: 'get',
        muteHttpExceptions: true
      });
    } catch (fetchError) {
      return {
        success: false,
        error: 'The request to SerpApi failed: ' + kfScrubKey_(fetchError, serp.apiKey) + '. Nothing was recorded.'
      };
    }

    const status = response.getResponseCode();
    const body = kfScrubKey_(response.getContentText(), serp.apiKey);

    if (status !== 200) {
      return {
        success: false,
        error: 'SerpApi returned HTTP ' + status + ': ' + body.substring(0, 500) + ' — nothing was recorded.'
      };
    }

    let data;
    try {
      data = JSON.parse(body);
    } catch (parseError) {
      return {
        success: false,
        error: 'SerpApi returned a body that is not JSON: ' + body.substring(0, 300) + ' — nothing was recorded.'
      };
    }

    if (data.error) {
      return { success: false, error: 'SerpApi reported: ' + String(data.error) + ' — nothing was recorded.' };
    }

    if (!Array.isArray(data.organic_results)) {
      return {
        success: false,
        error: 'SerpApi returned no organic_results array for this query, so there is no position to record. Nothing was recorded.'
      };
    }

    let match = null;
    for (let i = 0; i < data.organic_results.length; i++) {
      const result = data.organic_results[i];
      if (result && kfDomainMatches_(kfHostOf_(result.link), domain)) {
        match = result;
        break;
      }
    }

    if (!match) {
      return {
        success: false,
        error: 'SerpApi returned ' + data.organic_results.length + ' organic results and none of them is on ' +
          domain + '. No position was recorded — KeywordFlow does not guess one.'
      };
    }

    const position = kfParsePosition_(match.position);
    if (position === null) {
      return {
        success: false,
        error: 'SerpApi returned a result on ' + domain + ' without a usable position field, so nothing was recorded.'
      };
    }

    const settings = getUserSettings();
    const iso = kfToday_(settings);
    kfWithLock_(function () {
      return kfAppendHistoryRows_([{
        iso: iso,
        keyword: keyword,
        domain: domain,
        status: KF_STATUS_RANKING,
        position: position,
        source: 'api',
        notes: 'SerpApi google' +
          (serp.country ? ' gl=' + serp.country : '') +
          (serp.language ? ' hl=' + serp.language : '') +
          (serp.location ? ' location=' + serp.location : '')
      }], settings);
    });

    return {
      success: true,
      keyword: keyword,
      domain: domain,
      position: position,
      url: kfTrim_(match.link),
      date: kfDisplayFromIso_(iso, settings.dateFormat),
      message: 'SerpApi reported position ' + position + ' for "' + keyword + '" on ' + domain +
        '. Recorded in "' + KF_HISTORY_SHEET_NAME + '" with source "api". That was one search billed to your SerpApi account.'
    };

  } catch (error) {
    return {
      success: false,
      error: 'The SerpApi check failed: ' + kfScrubKey_(error, serp.apiKey) + '. Nothing was recorded.'
    };
  }
}

/* ------------------------------------------------------------------ *
 * Reporting and keyword ideas
 * ------------------------------------------------------------------ */

/**
 * Summarises the positions recorded in the tracking sheet. Every number in the report is derived
 * from data the user entered: nothing is fetched or invented. A position is a whole number from 1
 * to 100; a blank cell is "not recorded", and anything else in the Position column is counted as
 * "unreadable" and left out, never rounded or guessed.
 */
function generateSEOReport() {
  try {
    const data = kfReadTracking_();
    if (!data.ok) return { success: false, error: data.error };

    if (data.lastRow <= 1) {
      return { success: false, error: 'No keyword rows found in the tracking sheet.' };
    }

    const keywordIndex = data.index['keyword'];
    const positionIndex = data.index['position'];
    const domainIndex = data.index['domain'];

    if (positionIndex === undefined) {
      return { success: false, error: 'Required columns (Keyword, Position) not found in the sheet.' };
    }

    const report = {
      totalKeywords: 0,
      recordedPositions: 0,
      blankPositions: 0,
      topRankings: 0,
      page1Rankings: 0,
      page2Rankings: 0,
      page3Rankings: 0,
      deeperRankings: 0,
      notRanking: 0,
      unreadablePositions: 0,
      averagePosition: 0,
      topKeywords: [],
      improvementOpportunities: [],
      timestamp: kfTimestamp_(getUserSettings())
    };

    let totalPositions = 0;

    for (let i = 1; i < data.values.length; i++) {
      const row = data.values[i];
      const keyword = kfTrim_(row[keywordIndex]);
      const rawPosition = row[positionIndex];
      const domain = domainIndex === undefined ? '' : kfTrim_(row[domainIndex]);

      if (!keyword) continue;
      report.totalKeywords++;

      if (kfTrim_(rawPosition) === '') {
        report.blankPositions++;
        continue;
      }

      const position = kfParsePosition_(rawPosition);
      if (position === null) {
        report.unreadablePositions++;
        continue;
      }
      if (position > 100) {
        report.notRanking++;
        continue;
      }

      report.recordedPositions++;
      totalPositions += position;

      if (position <= 3) report.topRankings++;
      else if (position <= 10) report.page1Rankings++;
      else if (position <= 20) report.page2Rankings++;
      else if (position <= 30) report.page3Rankings++;
      else report.deeperRankings++;

      if (position <= 10) {
        report.topKeywords.push({ keyword: keyword, position: position, domain: domain });
      }

      if (position >= 4 && position <= 20) {
        report.improvementOpportunities.push({ keyword: keyword, position: position, domain: domain });
      }
    }

    report.averagePosition = report.recordedPositions > 0
      ? Math.round(totalPositions / report.recordedPositions * 10) / 10
      : 0;
    report.topKeywords = report.topKeywords.sort((a, b) => a.position - b.position).slice(0, 10);
    report.improvementOpportunities = report.improvementOpportunities.sort((a, b) => a.position - b.position).slice(0, 15);

    return { success: true, report: report };

  } catch (error) {
    console.error('Error generating SEO report:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

/**
 * Expands seed keywords into keyword ideas using fixed naming patterns.
 * These are string permutations only — no search volume, competition or CPC
 * figures are produced, because KeywordFlow has no source for them.
 */
function generateKeywordIdeas(config) {
  try {
    const seedKeywords = (Array.isArray(config && config.seedKeywords) ? config.seedKeywords : [])
      .map(function (seed) { return kfTrim_(seed); })
      .filter(function (seed) { return seed !== ''; });

    if (seedKeywords.length === 0) {
      return { success: false, error: 'Seed keywords are required.' };
    }
    if (seedKeywords.length > 20) {
      return { success: false, error: 'Use at most 20 seed keywords at a time.' };
    }
    if (seedKeywords.some(function (seed) { return seed.length > KF_MAX_TEXT; })) {
      return { success: false, error: 'A seed keyword can have at most ' + KF_MAX_TEXT + ' characters.' };
    }

    const ideas = {
      seedKeywords: seedKeywords,
      suggestions: [],
      relatedKeywords: [],
      longTailKeywords: [],
      totalIdeas: 0,
      timestamp: kfTimestamp_(getUserSettings())
    };

    for (let i = 0; i < seedKeywords.length; i++) {
      const seedKeyword = String(seedKeywords[i]).trim();
      if (!seedKeyword) continue;

      ideas.suggestions.push(...generateKeywordSuggestions(seedKeyword));
      ideas.relatedKeywords.push(...generateRelatedKeywords(seedKeyword));
      ideas.longTailKeywords.push(...generateLongTailKeywords(seedKeyword));
    }

    ideas.suggestions = [...new Set(ideas.suggestions)].slice(0, 50);
    ideas.relatedKeywords = [...new Set(ideas.relatedKeywords)].slice(0, 30);
    ideas.longTailKeywords = [...new Set(ideas.longTailKeywords)].slice(0, 20);
    ideas.totalIdeas = ideas.suggestions.length + ideas.relatedKeywords.length + ideas.longTailKeywords.length;

    return { success: true, ideas: ideas };

  } catch (error) {
    console.error('Error generating keyword ideas:', error);
    return { success: false, error: kfMessage_(error) };
  }
}

function generateKeywordSuggestions(seedKeyword) {
  return [
    `${seedKeyword} guide`,
    `${seedKeyword} tips`,
    `best ${seedKeyword}`,
    `how to ${seedKeyword}`,
    `${seedKeyword} tool`,
    `${seedKeyword} software`,
    `${seedKeyword} review`,
    `free ${seedKeyword}`
  ];
}

function generateRelatedKeywords(seedKeyword) {
  const related = [];
  const words = seedKeyword.split(' ');
  const synonyms = {
    'tool': ['software', 'app', 'platform', 'solution'],
    'best': ['top', 'great', 'excellent', 'quality'],
    'free': ['open source', 'no cost', 'gratis'],
    'online': ['web', 'internet', 'digital', 'cloud']
  };

  words.forEach(word => {
    if (synonyms[word]) {
      synonyms[word].forEach(synonym => {
        related.push(seedKeyword.replace(word, synonym));
      });
    }
  });

  return related.slice(0, 10);
}

function generateLongTailKeywords(seedKeyword) {
  const longTail = [];
  const modifiers = ['for beginners', 'step by step', 'complete guide', 'checklist', 'vs alternatives'];

  modifiers.forEach(modifier => {
    longTail.push(`${seedKeyword} ${modifier}`);
  });

  return longTail;
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}


/**
 * The timezone the user is actually looking at.
 *
 * Session.getScriptTimeZone() returns whatever the manifest pins, which is one
 * fixed zone for everyone. Rendering a date with it shows the wrong time to
 * every user outside that zone, and near midnight the wrong DAY — a wrong
 * invoice date, a wrong due date. The spreadsheet's own timezone is the one the
 * user set and the one the sheet displays, so dates are rendered in that.
 *
 * The script zone is used only where there is no active spreadsheet at all (an
 * installable trigger, an API execution), because nothing better exists there.
 */
function userTimeZone_() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) return ss.getSpreadsheetTimeZone();
  } catch (error) {
    // no active spreadsheet; fall back below
  }
  return Session.getScriptTimeZone();
}
