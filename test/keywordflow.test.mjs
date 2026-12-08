// Unit tests for KeywordFlow: the manual tracking worksheet (keywords, position history, groups,
// competitor columns, report, ideas), the optional SerpApi source, and the optional Google Search
// Console check, run against the in-memory Apps Script runtime. Search Console is replaced by the
// fake API in fake-search-console.mjs (the add-on's clock is fixed at Dec 1, 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';
import { SRC, API, DOMAIN, SHOP, CURRENT, PREVIOUS, newRuntime as newConsoleRuntime } from './fake-search-console.mjs';

const TRACKING = 'KeywordFlow Tracking';
const HISTORY = 'KeywordFlow History';
const column = (rt, sheet, name) => rt.values(sheet)[0].indexOf(name);
const cell = (rt, sheet, row, name) => rt.values(sheet)[row][column(rt, sheet, name)];

function newRuntime(options = {}) {
  return createAddonRuntime(SRC, { timeZone: 'America/New_York', ...options });
}

/** A runtime with the tracking sheet and the keywords of two domains. */
function withKeywords(options = {}) {
  const rt = options.console ? newConsoleRuntime({ timeZone: 'America/New_York', ...options.runtime }) : newRuntime(options.runtime);
  assert.equal(rt.call('addKeywords', { domain: 'example.com', keywords: ['running shoes', 'trail running tips', "women's running shoes", 'shoe cleaning guide'] }).success, true);
  assert.equal(rt.call('addKeywords', { domain: 'other.org', keywords: ['running shoes'] }).success, true);
  return rt;
}

const log = (rt, keyword, status, position, date, domain = 'example.com') =>
  rt.callFromClient('logPositionCheck', { keyword, domain, status, position, date, notes: '' });

test('the menu, the sidebar tabs and Help open without touching the spreadsheet', () => {
  const rt = newRuntime();
  rt.open('NONE');
  assert.deepEqual(rt.menuItems().map(i => i.functionName), [
    'showSidebar', 'setupKeywordSheetFromMenu', 'buildHistoryReportSheetFromMenu', 'showSearchConsoleSidebar', 'showReportSidebar', 'showSettingsSidebar', 'showHelp',
  ]);
  assert.deepEqual(rt.sheetNames(), ['Sheet1']);
  for (const [fn, tab] of [['showSidebar', 'list'], ['showReportSidebar', 'reports'], ['showSettingsSidebar', 'settings'], ['showSearchConsoleSidebar', 'console']]) {
    rt.call(fn);
    assert.equal(rt.lastUi().type, 'sidebar');
    assert.match(rt.lastUi().html, new RegExp(`data-initial-tab="${tab}"`), fn);
    assert.doesNotMatch(rt.lastUi().html, /<\?/);
    assert.doesNotMatch(rt.lastUi().html, /fonts\.googleapis|material-icons/);
  }
  rt.call('showHelp');
  assert.equal(rt.lastUi().type, 'modal');
  assert.match(rt.lastUi().html, /KeywordFlow 1\.1\.0/);
  rt.call('onInstall', rt.openEvent());
  assert.deepEqual(rt.sheetNames(), ['Sheet1'], 'nothing is created until the user asks');
});

test('setting up the tracking sheet only adds columns: an older sheet keeps its data', () => {
  const rt = newRuntime({ spreadsheet: { name: 'Old', sheets: { [TRACKING]: [['Keyword', 'Domain', 'Position', 'Notes'], ['blue widgets', 'example.com', 7, 'mine']] } } });
  assert.equal(rt.call('setupKeywordSheet').success, true);
  assert.deepEqual(rt.values(TRACKING)[0], ['Keyword', 'Domain', 'Position', 'Notes', 'Ranking URL', 'Last Updated', 'Intent', 'Topic']);
  assert.deepEqual(rt.values(TRACKING)[1].slice(0, 4), ['blue widgets', 'example.com', 7, 'mine']);
  rt.call('setupKeywordSheet');
  assert.equal(rt.values(TRACKING)[0].length, 8, 'a second run adds nothing');
  assert.match(rt.call('listTrackedKeywords').keywords[0].key, /^blue widgets\|example\.com$/);
});

test('keywords are added once, as text, within the limits; formulas and numbers stay text', () => {
  const rt = newRuntime();
  const result = rt.callFromClient('addKeywords', {
    domain: 'example.com',
    keywords: ['=IMPORTXML("http://x.example","//a")', '2024', '+5', "women's shoes", 'Running Shoes', 'running  shoes', 'running shoes', '  '],
  });
  assert.equal(result.success, true, result.error);
  assert.equal(result.added, 6, 'blank lines are dropped; keywords differing only in case are the same keyword');
  assert.equal(rt.formulas(TRACKING).length, 0, 'no keyword became a formula');
  assert.deepEqual(rt.values(TRACKING).slice(1).map(row => row[0]), ['=IMPORTXML("http://x.example","//a")', '2024', '+5', "women's shoes", 'Running Shoes', 'running  shoes']);
  assert.ok(rt.values(TRACKING).slice(1).every(row => typeof row[0] === 'string'), '2024 stays text, not a number');
  assert.equal(rt.callFromClient('addKeywords', { domain: 'example.com', keywords: ['running shoes', 'brand new'] }).skipped, 1);
  assert.equal(rt.callFromClient('addKeywords', { domain: 'example.com', keywords: ['brand new'] }).message, 'All of those keywords are already in the sheet.');

  assert.match(rt.callFromClient('addKeywords', { domain: 'x.com', keywords: [] }).error, /No keywords provided/);
  assert.match(rt.callFromClient('addKeywords', { domain: 'x.com', keywords: ['a'.repeat(201)] }).error, /at most 200 characters/);
  assert.equal(rt.call('saveUserSettings', { maxKeywords: 3, timezone: 'UTC', dateFormat: 'yyyy-MM-dd' }).success, true);
  const tooMany = rt.callFromClient('addKeywords', { domain: 'x.com', keywords: ['a', 'b', 'c', 'd'] });
  assert.match(tooMany.error, /limit for one add is 3.*Nothing was added/);
  assert.equal(rt.values(TRACKING).length, 8, 'a refused add writes nothing');
});

test('position checks are stored as text and read back; changes come only from your own entries', () => {
  const rt = withKeywords();
  assert.match(log(rt, '', 'ranking', 5).error, /Choose a keyword/);
  assert.match(log(rt, 'running shoes', 'maybe', 5).error, /Choose a status/);
  assert.match(log(rt, 'running shoes', 'ranking', '').error, /Enter the position/);
  assert.match(log(rt, 'running shoes', 'ranking', '0').error, /whole number of 1 or more/);
  assert.match(log(rt, 'running shoes', 'ranking', '7.5').error, /whole number of 1 or more/);
  assert.match(log(rt, 'running shoes', 'ranking', 5, '12/05/2026').error, /yyyy-MM-dd/);
  assert.equal(rt.sheetNames().includes(HISTORY), false, 'invalid checks write nothing (the history sheet is not even created)');

  assert.equal(log(rt, 'running shoes', 'ranking', 8, '2026-05-05').success, true);
  assert.equal(log(rt, 'running shoes', 'ranking', 5, '2026-05-12').success, true);
  assert.equal(log(rt, 'running shoes', 'not ranking', '', '2026-05-19').success, true);
  assert.equal(log(rt, 'running shoes', 'not checked', '', '2026-05-26').success, true);
  assert.equal(log(rt, 'running shoes', 'ranking', 6, '2026-06-02').success, true);
  assert.equal(log(rt, 'running shoes', 'ranking', 6, '2026-06-09').success, true);
  assert.equal(log(rt, 'running shoes', 'ranking', 4, '2026-06-10', 'other.org').success, true);

  const rows = rt.values(HISTORY);
  assert.deepEqual(rows[0], ['Date (ISO)', 'Date', 'Keyword', 'Domain', 'Status', 'Position', 'Source', 'Notes']);
  assert.equal(typeof rows[1][0], 'string', 'the ISO date is text: Sheets would otherwise turn it into a date');
  assert.deepEqual([rows[1][0], rows[1][1], rows[1][4], rows[1][5], rows[1][6]], ['2026-05-05', '2026-05-05', 'ranking', 8, 'manual']);
  assert.equal(rows[3][5], '', 'not ranking is stored as itself, never as 0 or 100');

  const history = rt.callFromClient('getKeywordHistory', { keyword: 'running shoes', domain: 'example.com' });
  assert.equal(history.success, true, history.error);
  assert.equal(history.skipped, 0);
  assert.deepEqual(history.entries.map(e => [e.iso, e.changeType]), [
    ['2026-05-05', 'new'], ['2026-05-12', 'up'], ['2026-05-19', 'lost'], ['2026-05-26', 'none'], ['2026-06-02', 'returned'], ['2026-06-09', 'unchanged'],
  ]);
  assert.equal(history.entries[1].changeLabel, 'up 3 places');
  assert.equal(history.entries[1].delta, 3);
  assert.match(history.entries[2].changeLabel, /^lost/);
  assert.match(history.entries[4].changeLabel, /back in results at position 6/);
  assert.equal(history.entries[4].changeFrom, '2026-05-19', 'the comparison is with the previous observation: "not ranking" counts, the "not checked" row in between is stepped over');
  assert.equal(rt.callFromClient('getKeywordHistory', { keyword: 'running shoes', domain: 'other.org' }).count, 1, 'another domain has its own series');
  assert.equal(rt.callFromClient('getKeywordHistory', { keyword: 'nothing yet' }).entries.length, 0);
});

test('history written by an older build (ISO cells that Sheets turned into dates) is still read', () => {
  const rt = newRuntime();
  rt.call('addKeywords', { domain: 'example.com', keywords: ['legacy'] });
  const midnight = key => new Date(rt.eval(`Utilities.parseDate('${key}', 'America/New_York', 'yyyy-MM-dd')`).getTime());
  rt.setValues(HISTORY, [
    ['Date (ISO)', 'Date', 'Keyword', 'Domain', 'Status', 'Position', 'Source', 'Notes'],
    [midnight('2026-03-01'), midnight('2026-03-01'), 'legacy', 'example.com', 'ranking', 9, 'manual', ''],
    [midnight('2026-03-08'), midnight('2026-03-08'), 'legacy', 'example.com', 'ranking', 6, 'manual', ''],
    ['not a date', '', 'legacy', 'example.com', 'ranking', 2, 'manual', ''],
  ]);
  const history = rt.callFromClient('getKeywordHistory', { keyword: 'legacy', domain: 'example.com' });
  assert.deepEqual(history.entries.map(e => [e.iso, e.position, e.changeType]), [['2026-03-01', 9, 'new'], ['2026-03-08', 6, 'up']]);
  assert.equal(history.skipped, 1, 'a row without a usable date is skipped and counted');
  assert.equal(log(rt, 'legacy', 'ranking', 3, '2026-03-15').success, true, 'new rows are appended to the older sheet');
  assert.equal(rt.callFromClient('getKeywordHistory', { keyword: 'legacy', domain: 'example.com' }).entries.length, 3);
});

test('the history report sheet has one row per keyword and is rewritten, not duplicated', () => {
  const rt = withKeywords();
  assert.match(rt.call('buildHistoryReportSheet').error, /No "KeywordFlow History" sheet yet/);
  rt.callFromClient('addKeywords', { domain: 'example.com', keywords: ['=HYPERLINK("http://evil.example")'] });
  log(rt, 'running shoes', 'ranking', 8, '2026-05-05');
  log(rt, 'running shoes', 'ranking', 5, '2026-05-12');
  log(rt, '=HYPERLINK("http://evil.example")', 'ranking', 20, '2026-05-12');
  const result = rt.call('buildHistoryReportSheet');
  assert.equal(result.success, true, result.error);
  assert.equal(result.keywords, 2);
  const rows = rt.values('KeywordFlow History Report');
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[2].slice(0, 8), ['running shoes', 'example.com', 2, '2026-05-05', 8, '2026-05-12', 5, 'up 3 places']);
  assert.equal(rows[1][0], '=HYPERLINK("http://evil.example")');
  assert.equal(rt.formulas('KeywordFlow History Report').length, 0);
  log(rt, 'running shoes', 'ranking', 3, '2026-05-19');
  rt.call('buildHistoryReportSheet');
  assert.equal(rt.values('KeywordFlow History Report').length, 3, 'a second run replaces the rows');
  assert.equal(rt.values('KeywordFlow History Report')[2][6], 3);
});

test('groups: intent and topic are only set on the matching rows and the movement is counted per group', () => {
  const rt = withKeywords();
  rt.setValues(TRACKING, rt.values(TRACKING).map((row, i) => i === 0 ? row : row));
  // a formula in the Topic cell of a row that must not be touched
  const topicCol = column(rt, TRACKING, 'Topic') + 1;
  rt.eval(`SpreadsheetApp.getActive().getSheetByName('${TRACKING}').getRange(3, ${topicCol}).setFormula('=LEFT(A3,4)')`);

  assert.match(rt.callFromClient('assignIntentAndTopic', { intentMode: 'keep', topicMode: 'keep' }).error, /Choose an intent/);
  assert.match(rt.callFromClient('assignIntentAndTopic', { intentMode: 'set', intent: 'buying', topicMode: 'keep' }).error, /Intent must be one of/);
  assert.match(rt.callFromClient('assignIntentAndTopic', { intentMode: 'keep', topicMode: 'set', topic: '' }).error, /Enter the topic label/);
  assert.match(rt.callFromClient('assignIntentAndTopic', { scope: 'filter', filterText: 'zzz', intentMode: 'set', intent: 'commercial', topicMode: 'keep' }).error, /No keyword rows matched/);

  const result = rt.callFromClient('assignIntentAndTopic', { scope: 'filter', filterText: 'running shoes', intentMode: 'set', intent: 'commercial', topicMode: 'set', topic: '=HYPERLINK("x")' });
  assert.equal(result.success, true, result.error);
  assert.equal(result.updated, 3, '"running shoes", "women\'s running shoes" and the other domain');
  assert.deepEqual(rt.values(TRACKING).slice(1).map(row => row[6]), ['commercial', '', 'commercial', '', 'commercial']);
  assert.equal(rt.values(TRACKING)[3][7], '=HYPERLINK("x")', 'a topic that looks like a formula is stored as text');
  assert.equal(rt.formulas(TRACKING).filter(f => f.row === 4 && f.col === topicCol).length, 0);
  assert.equal(rt.formulas(TRACKING).filter(f => f.row === 3 && f.col === topicCol).length, 1, 'the formula of the row that was not selected is still a formula');
  assert.equal(rt.values(TRACKING)[2][7], 'trai', 'the formula of the row that was not selected is untouched');

  rt.select(`${TRACKING}!A5:C5`);
  rt.callFromClient('assignIntentAndTopic', { scope: 'selection', intentMode: 'set', intent: 'informational', topicMode: 'clear' });
  assert.equal(rt.values(TRACKING)[4][6], 'informational');

  log(rt, 'running shoes', 'ranking', 8, '2026-05-05');
  log(rt, 'running shoes', 'ranking', 5, '2026-05-12');
  log(rt, "women's running shoes", 'ranking', 5, '2026-05-05');
  log(rt, "women's running shoes", 'ranking', 9, '2026-05-12');
  const groups = rt.callFromClient('getKeywordGroups');
  assert.equal(groups.success, true, groups.error);
  const commercial = groups.byIntent.find(g => g.label === 'commercial');
  assert.equal(commercial.keywords, 3);
  assert.equal(commercial.movement.improved, 1);
  assert.equal(commercial.movement.declined, 1);
  assert.match(commercial.summary, /1 improved, 1 declined.* since 2026-05-05/);
  assert.equal(groups.byIntent.find(g => g.label === '(no intent assigned)').keywords, 1);
});

test('competitor columns: you fill them in, renaming keeps the data, removing asks first', () => {
  const rt = createAddonRuntime(SRC, { timeZone: 'America/New_York', uiResponses: { alert: 'NO' } });
  rt.call('addKeywords', { domain: 'example.com', keywords: ['running shoes'] });
  const added = rt.callFromClient('addCompetitor', { name: 'rival.com' });
  assert.equal(added.success, true, added.error);
  assert.match(added.message, /Column I of "KeywordFlow Tracking"/);
  assert.match(rt.callFromClient('addCompetitor', { name: 'RIVAL.com' }).error, /already one of your competitors/);
  assert.match(rt.callFromClient('addCompetitor', { name: 'x'.repeat(61) }).error, /60 characters/);
  assert.equal(rt.values(TRACKING)[0][8], 'Competitor: rival.com');

  assert.equal(rt.callFromClient('getCompetitorComparison', { keyword: 'running shoes', domain: 'example.com' }).competitors[0].gapLabel.startsWith('blank'), true);
  rt.setValues(TRACKING, rt.values(TRACKING).map((row, i) => (i === 1 ? row.map((v, c) => (c === 2 ? 5 : c === 8 ? 9 : v)) : row)));
  const comparison = rt.callFromClient('getCompetitorComparison', { keyword: 'running shoes', domain: 'example.com' });
  assert.deepEqual([comparison.ownPosition, comparison.competitors[0].position, comparison.competitors[0].gap], [5, 9, 4]);
  assert.equal(comparison.competitors[0].gapLabel, 'you are 4 places ahead');
  rt.setValues(TRACKING, rt.values(TRACKING).map((row, i) => (i === 1 ? row.map((v, c) => (c === 8 ? 'n/a' : v)) : row)));
  assert.equal(rt.callFromClient('getCompetitorComparison', { keyword: 'running shoes', domain: 'example.com' }).competitors[0].gapLabel, 'not a position number');

  assert.equal(rt.callFromClient('renameCompetitor', { oldName: 'rival.com', newName: 'new-rival.com' }).success, true);
  assert.equal(rt.values(TRACKING)[0][8], 'Competitor: new-rival.com');
  assert.equal(rt.values(TRACKING)[1][8], 'n/a', 'the data stays in the renamed column');
  assert.match(rt.callFromClient('renameCompetitor', { oldName: 'ghost', newName: 'x' }).error, /not in your competitor list/);

  const refused = rt.callFromClient('removeCompetitor', { name: 'new-rival.com' });
  assert.match(refused.error, /Cancelled\. Nothing was deleted/);
  assert.match(rt.state.alerts.at(-1).prompt, /Column: I[\s\S]*Filled cells that will be deleted: 1/);
  assert.equal(rt.values(TRACKING)[0][8], 'Competitor: new-rival.com');

  const confirmed = createAddonRuntime(SRC, { timeZone: 'America/New_York', uiResponses: { alert: 'YES' } });
  confirmed.call('addKeywords', { domain: 'example.com', keywords: ['running shoes'] });
  confirmed.call('addCompetitor', { name: 'rival.com' });
  confirmed.setValues(TRACKING, confirmed.values(TRACKING).map((row, i) => (i === 1 ? row.map((v, c) => (c === 8 ? 3 : v)) : row)));
  const removed = confirmed.callFromClient('removeCompetitor', { name: 'rival.com' });
  assert.equal(removed.success, true, removed.error);
  assert.equal(removed.deletedCells, 1);
  assert.equal(confirmed.values(TRACKING)[0].length, 8);
  assert.deepEqual(confirmed.callFromClient('getCompetitors').competitors, []);
});

test('the SEO report counts only positions you recorded and says what it left out', () => {
  const rt = newRuntime();
  assert.match(rt.callFromClient('generateSEOReport').error, /No "KeywordFlow Tracking" sheet/);
  rt.call('setupKeywordSheet');
  assert.match(rt.callFromClient('generateSEOReport').error, /No keyword rows/);
  const positions = [1, 3, 4, 10, 12, 20, 25, 30, 31, 80, 100, 101, '', '12.7', 'n/r', 0, 7];
  rt.call('addKeywords', { domain: 'example.com', keywords: positions.map((_, i) => `kw ${i}`) });
  const rows = rt.values(TRACKING);
  rt.setValues(TRACKING, rows.map((row, i) => (i === 0 ? row : row.map((v, c) => (c === 2 ? positions[i - 1] : v)))));
  const { report } = rt.callFromClient('generateSEOReport');
  assert.deepEqual(
    [report.totalKeywords, report.recordedPositions, report.topRankings, report.page1Rankings, report.page2Rankings, report.page3Rankings, report.deeperRankings],
    [17, 12, 2, 3, 2, 2, 3]
  );
  assert.deepEqual([report.blankPositions, report.unreadablePositions, report.notRanking], [1, 3, 1], 'blank, not a whole position (12.7, n/r, 0) and above 100');
  assert.equal(report.averagePosition, 26.9, 'the average of the 12 recorded positions, to one decimal');
  assert.deepEqual(report.topKeywords.map(k => k.position), [1, 3, 4, 7, 10]);
  assert.deepEqual(report.improvementOpportunities.map(k => k.position), [4, 7, 10, 12, 20]);
});

test('keyword ideas are word patterns only, with no volume, and are validated', () => {
  const rt = newRuntime();
  const result = rt.callFromClient('generateKeywordIdeas', { seedKeywords: ['seo tool', '  ', 'free online tool'] });
  assert.equal(result.success, true, result.error);
  const ideas = result.ideas;
  assert.ok(ideas.suggestions.includes('best seo tool') && ideas.suggestions.includes('how to free online tool'));
  assert.ok(ideas.relatedKeywords.includes('seo software'));
  assert.ok(ideas.longTailKeywords.includes('seo tool for beginners'));
  assert.equal(new Set(ideas.suggestions).size, ideas.suggestions.length);
  assert.equal(JSON.stringify(ideas).match(/volume|cpc|competition|difficulty/i), null);
  assert.match(rt.callFromClient('generateKeywordIdeas', { seedKeywords: [] }).error, /Seed keywords are required/);
  assert.match(rt.callFromClient('generateKeywordIdeas', { seedKeywords: Array(21).fill('a') }).error, /at most 20/);
  assert.match(rt.callFromClient('generateKeywordIdeas', { seedKeywords: ['a'.repeat(201)] }).error, /at most 200/);
});

test('SerpApi: off until you add your own key; the key stays out of sheets and messages; failures write nothing', () => {
  const requests = [];
  let reply = { code: 200, body: { organic_results: [{ position: 1, link: 'https://other.com/' }, { position: 4, link: 'https://www.example.com/shoes' }] } };
  const rt = newRuntime({ fetch: (url, params) => { requests.push({ url, params }); return typeof reply === 'function' ? reply(url) : reply; } });
  rt.call('addKeywords', { domain: 'example.com', keywords: ['running shoes'] });
  const check = () => rt.callFromClient('checkPositionWithSerpApi', { keyword: 'running shoes', domain: 'example.com' });

  assert.match(check().error, /integration is off/);
  assert.match(rt.callFromClient('saveSerpApiSettings', { enabled: true }).error, /Paste your own SerpApi key/);
  const saved = rt.callFromClient('saveSerpApiSettings', { enabled: true, apiKey: 'sk_live_ABCDEFGH1234', country: 'US', language: 'en' });
  assert.equal(saved.success, true, saved.error);
  assert.equal(saved.settings.maskedKey, '••••••••1234');
  assert.equal(JSON.stringify(saved).includes('sk_live'), false, 'the key is never sent back to the sidebar');
  assert.ok(rt.state.properties.user.get('KF_serpApi').includes('sk_live_ABCDEFGH1234'), 'the key lives in user properties');
  assert.equal(rt.state.properties.document.has('KF_serpApi'), false);
  assert.equal(rt.callFromClient('saveSerpApiSettings', { enabled: true, country: 'us' }).success, true, 'an empty key field keeps the stored key');

  const ok = check();
  assert.equal(ok.success, true, ok.error);
  assert.equal(ok.position, 4);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /^https:\/\/serpapi\.com\/search\.json\?engine=google&q=running%20shoes&api_key=sk_live_ABCDEFGH1234&gl=us/);
  const history = rt.values(HISTORY);
  assert.deepEqual([history[1][2], history[1][4], history[1][5], history[1][6]], ['running shoes', 'ranking', 4, 'api']);

  const failures = [
    [{ code: 429, body: 'quota sk_live_ABCDEFGH1234 used up' }, /HTTP 429: quota \[key hidden\] used up/],
    [{ code: 200, body: { error: 'Invalid API key' } }, /SerpApi reported: Invalid API key/],
    [{ code: 200, body: {} }, /no organic_results/],
    [{ code: 200, body: { organic_results: [{ position: 1, link: 'https://other.com/' }] } }, /none of them is on example\.com/],
    [{ code: 200, body: { organic_results: [{ link: 'https://example.com/' }] } }, /without a usable position/],
  ];
  for (const [response, message] of failures) {
    reply = response;
    const failed = check();
    assert.equal(failed.success, false);
    assert.match(failed.error, message);
    assert.doesNotMatch(failed.error, /sk_live/);
  }
  assert.equal(rt.values(HISTORY).length, 2, 'only the one successful check was written');
  assert.equal(rt.callFromClient('saveSerpApiSettings', { enabled: false, clearKey: true }).settings.hasKey, false);
});

test('settings: the time zone defaults to the spreadsheet, bad zones and limits are rejected, dates follow your format', () => {
  const rt = newRuntime({ timeZone: 'Asia/Tokyo' });
  const defaults = rt.call('getUserSettings');
  assert.deepEqual([defaults.timezone, defaults.dateFormat, defaults.maxKeywords], ['Asia/Tokyo', 'yyyy-MM-dd', 100]);
  assert.match(rt.call('saveUserSettings', { timezone: 'not a zone' }).error, /IANA zone name/);
  assert.match(rt.call('saveUserSettings', { maxKeywords: 900 }).error, /at most 500/);
  const saved = rt.call('saveUserSettings', { defaultDomain: 'https://www.example.com/path', timezone: 'Europe/Lisbon', dateFormat: 'dd/MM/yyyy', maxKeywords: 25 });
  assert.equal(saved.success, true, saved.error);
  assert.deepEqual([saved.settings.defaultDomain, saved.settings.timezone, saved.settings.dateFormat, saved.settings.maxKeywords], ['https://www.example.com/path'.replace(/^https?:\/\//, '').replace(/\/.*$/, ''), 'Europe/Lisbon', 'dd/MM/yyyy', 25]);
  rt.call('addKeywords', { domain: 'example.com', keywords: ['k'] });
  assert.equal(log(rt, 'k', 'ranking', 3, '2026-05-05').success, true);
  assert.deepEqual([rt.values(HISTORY)[1][0], rt.values(HISTORY)[1][1]], ['2026-05-05', '05/05/2026'], 'the ISO column is always yyyy-MM-dd, the display column follows your format');
  const entry = rt.callFromClient('getKeywordHistory', { keyword: 'k', domain: 'example.com' }).entries[0];
  assert.deepEqual([entry.iso, entry.date], ['2026-05-05', '05/05/2026']);
  assert.equal(log(rt, 'k', 'ranking', 3, '').date, new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon' }).format(new Date()), 'the date of a check made today is in the chosen zone and format');
  assert.match(log(rt, 'k', 'ranking', 3, '').message, /\(Europe\/Lisbon\)/);
});

test('Search Console: only verified properties are listed, and every failure is a message', () => {
  const rt = newConsoleRuntime();
  const sites = rt.callFromClient('getSearchConsoleSites');
  assert.deepEqual(sites.sites.map(s => s.label), ['example.com (domain)', 'https://shop.example.com/'], 'the unverified property is left out');
  assert.deepEqual(rt.callFromClient('getSearchConsoleSites').sites[0].siteUrl, DOMAIN);

  const errors = [
    [{ code: 401, body: {} }, /sign-in for Search Console has expired/],
    [{ code: 403, body: { error: { message: 'Google Search Console API has not been used in project 1 before or it is disabled.', status: 'PERMISSION_DENIED' } } }, /not turned on for this add-on's Google Cloud project/],
    [{ code: 403, body: { error: { message: 'Forbidden' } } }, /refused access \(Forbidden\)/],
    [{ code: 404, body: { error: { message: 'Not found' } } }, /does not know this property/],
    [{ code: 429, body: {} }, /quota is used up/],
    [{ code: 500, body: '<html>oops</html>' }, /returned an error \(500\)/],
    [{ code: 200, body: '<html>not json</html>' }, /could not read/],
  ];
  for (const [response, message] of errors) {
    rt.server.override = () => response;
    const result = rt.callFromClient('getSearchConsoleSites');
    assert.equal(result.success, false);
    assert.match(result.error, message);
  }
  rt.server.override = null;

  assert.match(rt.callFromClient('saveSearchConsoleSettings', { siteUrl: 'example.com' }).error, /sc-domain:example\.com/);
  assert.match(rt.callFromClient('saveSearchConsoleSettings', { days: 14 }).error, /7, 28 or 90/);
  assert.match(rt.callFromClient('saveSearchConsoleSettings', { country: 'us' }).error, /three-letter code/);
  assert.match(rt.callFromClient('saveSearchConsoleSettings', { device: 'watch' }).error, /desktop, mobile or tablet/);
  assert.deepEqual(rt.callFromClient('saveSearchConsoleSettings', { siteUrl: 'https://shop.example.com', days: 7, country: 'USA', device: 'mobile' }).settings,
    { siteUrl: SHOP, days: 7, country: 'usa', device: 'MOBILE' });
});

test('Search Console check: real figures for the tracked keywords of the property go to their own sheet', () => {
  const rt = withKeywords({ console: true });
  assert.match(rt.callFromClient('checkWithSearchConsole', {}).error, /Choose your Search Console property/);
  rt.callFromClient('saveSearchConsoleSettings', { siteUrl: DOMAIN });
  rt.setValues(TRACKING, rt.values(TRACKING).map((row, i) => (i === 1 ? row.map((v, c) => (c === 2 ? 99 : v)) : row)));
  const result = rt.callFromClient('checkWithSearchConsole', {});
  assert.equal(result.success, true, result.error);
  assert.equal(result.period, 'Nov 1, 2026 - Nov 28, 2026');
  const byKeyword = Object.fromEntries(result.results.map(r => [r.keyword, r]));
  assert.deepEqual(Object.keys(byKeyword), ['running shoes', 'trail running tips', "women's running shoes", 'shoe cleaning guide'], 'the other.org keyword is not looked up on this property');
  assert.deepEqual(
    [byKeyword['running shoes'].clicks, byKeyword['running shoes'].impressions, byKeyword['running shoes'].position, byKeyword['running shoes'].previousPosition, byKeyword['running shoes'].change, byKeyword['running shoes'].topPage],
    [150, 4000, 4.4, 6.8, 'up 2.4', 'https://example.com/shoes']
  );
  assert.equal(byKeyword['trail running tips'].change, 'down 0.5');
  assert.deepEqual([byKeyword["women's running shoes"].found, byKeyword["women's running shoes"].change], [true, 'new']);
  assert.deepEqual([byKeyword['shoe cleaning guide'].found, byKeyword['shoe cleaning guide'].change, byKeyword['shoe cleaning guide'].clicks], [false, 'lost', null]);

  const requests = rt.server.requests.filter(r => r.site === DOMAIN);
  assert.equal(requests.length, 3, 'this period by query, by query and page, and the previous period');
  assert.ok(requests.some(r => `${r.startDate}..${r.endDate}` === PREVIOUS));
  assert.ok(requests.every(r => r.dimensionFilterGroups[0].filters.some(f => f.dimension === 'query' && f.operator === 'includingRegex')));

  const sheet = rt.values('KeywordFlow Search Console');
  assert.deepEqual(sheet[0], ['Date (ISO)', 'Date', 'Property', 'Keyword', 'Clicks', 'Impressions', 'CTR', 'Avg Position', 'Previous Avg Position', 'Change', 'Top Page', 'Period']);
  assert.equal(sheet.length, 5);
  assert.deepEqual(sheet[1].slice(0, 4), ['2026-12-01', '2026-12-01', DOMAIN, 'running shoes']);
  assert.deepEqual([sheet[1][4], sheet[1][5], sheet[1][7], sheet[1][8]], [150, 4000, 4.4, 6.8]);
  assert.deepEqual(sheet[4].slice(4, 10), ['', '', '', '', 9.2, 'lost'], 'a keyword Search Console has nothing for is recorded as not found, not as zero');
  assert.equal(rt.values(TRACKING)[1][2], 99, 'the Position column the user typed is never written');
  assert.equal(rt.sheetNames().includes(HISTORY), false, 'and neither is the history of positions the user recorded');

  rt.callFromClient('checkWithSearchConsole', { days: 7 });
  assert.equal(rt.values('KeywordFlow Search Console').length, 9, 'a second check is appended below the first');
  assert.equal(rt.callFromClient('getSearchConsoleSettings').days, 7);
});

test('Search Console check: filters go into every request, and nothing is written when it fails or finds nothing to look up', () => {
  const rt = withKeywords({ console: true });
  rt.callFromClient('saveSearchConsoleSettings', { siteUrl: DOMAIN, country: 'usa', device: 'mobile' });
  assert.equal(rt.callFromClient('checkWithSearchConsole', {}).success, true);
  const requests = rt.server.requests.filter(r => r.site === DOMAIN);
  assert.ok(requests.every(r => r.dimensionFilterGroups[0].filters.some(f => f.dimension === 'country' && f.expression === 'usa') &&
    r.dimensionFilterGroups[0].filters.some(f => f.dimension === 'device' && f.expression === 'MOBILE')));

  const before = rt.values('KeywordFlow Search Console').length;
  rt.server.override = url => (url.endsWith('/searchAnalytics/query') ? { code: 429, body: {} } : null);
  const failed = rt.callFromClient('checkWithSearchConsole', {});
  assert.match(failed.error, /quota is used up/);
  assert.equal(rt.values('KeywordFlow Search Console').length, before, 'a failed check writes nothing');
  rt.server.override = null;

  rt.callFromClient('saveSearchConsoleSettings', { siteUrl: 'https://nothing-tracked.example.net/' });
  assert.match(rt.callFromClient('checkWithSearchConsole', {}).error, /None of the keywords .* has the domain nothing-tracked\.example\.net/);

  const guarded = withKeywords({ console: true, runtime: { spreadsheet: { name: 'Own', sheets: { 'KeywordFlow Search Console': [['My', 'Notes'], ['keep', 'me']] } } } });
  guarded.callFromClient('saveSearchConsoleSettings', { siteUrl: DOMAIN });
  assert.match(guarded.callFromClient('checkWithSearchConsole', {}).error, /holds other data/);
  assert.deepEqual(guarded.values('KeywordFlow Search Console'), [['My', 'Notes'], ['keep', 'me']]);
});

test('Search Console ideas: searches the site already appears for, not tracked yet, in the chosen range', () => {
  const rt = withKeywords({ console: true });
  assert.match(rt.callFromClient('findSearchConsoleIdeas', {}).error, /Choose your Search Console property/);
  rt.callFromClient('saveSearchConsoleSettings', { siteUrl: DOMAIN });
  const striking = rt.callFromClient('findSearchConsoleIdeas', { positions: 'striking', minImpressions: 100 });
  assert.equal(striking.success, true, striking.error);
  assert.deepEqual(striking.ideas.map(i => [i.query, i.position]), [['marathon training plan', 11.3], ['best running socks', 7.5]], 'most impressions first, tracked keywords left out, positions 4 to 20');
  assert.deepEqual(rt.callFromClient('findSearchConsoleIdeas', { positions: 'top10' }).ideas.map(i => i.query), ['best running socks', 'running shoes sale', 'how to tie running shoes']);
  assert.equal(rt.callFromClient('findSearchConsoleIdeas', { positions: 'all' }).ideas.length, 5);
  assert.deepEqual(rt.callFromClient('findSearchConsoleIdeas', { positions: 'all', containing: 'RUNNING SH' }).ideas.map(i => i.query), ['running shoes sale', 'how to tie running shoes']);
  assert.match(rt.callFromClient('findSearchConsoleIdeas', { positions: 'weird' }).error, /Choose which positions/);
  assert.match(rt.callFromClient('findSearchConsoleIdeas', { positions: 'striking', containing: 'no such text' }).message, /No untracked searches matched/);
});

test('the manifest asks for the narrow scopes the code uses, and there is no simulated data or e-mail', async () => {
  const manifest = JSON.parse((await import('node:fs')).readFileSync(new URL('../src/appsscript.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.oauthScopes.slice().sort(), [
    'https://www.googleapis.com/auth/script.container.ui',
    'https://www.googleapis.com/auth/script.external_request',
    'https://www.googleapis.com/auth/spreadsheets.currentonly',
    'https://www.googleapis.com/auth/webmasters.readonly',
  ]);
  assert.equal(manifest.timeZone, 'Etc/UTC');
  const code = ['Code.gs', 'SearchConsole.gs'].map(name => (async () => (await import('node:fs')).readFileSync(new URL('../src/' + name, import.meta.url), 'utf8'))());
  const text = (await Promise.all(code)).join('\n');
  assert.doesNotMatch(text, /Math\.random|simulate|GmailApp|MailApp|getUserTriggers|ScriptApp\.newTrigger|America\/Los_Angeles|Africa\/Lagos/);
});
