// Browser flows for the KeywordFlow sidebar (headless Chromium, google.script.run wired to the real
// server code, Search Console replaced by the fake API of test/fake-search-console.mjs): adding
// keywords with quotes and HTML, logging checks and reading the history, groups, competitors, the
// report, the Search Console tab and what the user sees when it fails, and the settings. The generic
// ui.test.mjs only clicks through sample data.
//
// Requires Playwright with Chromium: npx playwright install chromium
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlaywright } from '../tools/ui-harness.mjs';
import { DOMAIN, SHOP, newRuntime } from '../test/fake-search-console.mjs';

const pw = loadPlaywright();

async function openUi(browser, rt, ui, viewport = { width: 300, height: 1400 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', e => errors.push(`page error: ${e.message}`));
  page.on('console', m => m.type() === 'error' && errors.push(`console.error: ${m.text()}`));
  page.on('dialog', d => {
    errors.push(`unexpected browser dialog: ${d.message()}`);
    d.dismiss();
  });
  let inflight = 0;
  await page.exposeBinding('__gasCall', async (_source, name, argsJson) => {
    inflight++;
    try {
      const value = rt.callFromClient(name, ...JSON.parse(argsJson));
      for (const p of rt.state.clientProblems.splice(0)) errors.push(`unsendable: ${p.problems.join('; ')}`);
      return JSON.stringify({ ok: true, value: value === undefined ? null : value });
    } catch (e) {
      if (/TypeError|ReferenceError|AssertionError|is not a function|is not defined/.test(`${e.name} ${e.message}`)) errors.push(`server bug: ${name}: ${e.message}`);
      return JSON.stringify({ ok: false, error: e.message });
    } finally {
      inflight--;
    }
  });
  const names = JSON.stringify(rt.functionNames().filter(n => !n.endsWith('_')));
  const bridge = `<script>(function () {
    function runner(onOk, onFail) {
      var r = { withSuccessHandler: function (f) { return runner(f, onFail); }, withFailureHandler: function (f) { return runner(onOk, f); } };
      ${names}.forEach(function (n) {
        r[n] = function () {
          window.__gasCall(n, JSON.stringify([].slice.call(arguments))).then(function (raw) {
            var res = JSON.parse(raw);
            setTimeout(function () { if (res.ok) { if (onOk) onOk(res.value); } else if (onFail) { onFail(new Error(res.error)); } }, 0);
          });
        };
      });
      return r;
    }
    window.google = { script: { run: runner(null, null), host: { close: function () {} } } };
  })();</script>`;
  await page.setContent(ui.html.replace(/<head[^>]*>/i, m => m + bridge), { waitUntil: 'load' });
  const settle = async () => {
    await page.waitForTimeout(150);
    for (let i = 0; i < 200 && inflight > 0; i++) await page.waitForTimeout(50);
    await page.waitForTimeout(250);
  };
  await settle();
  return { page, errors, settle };
}

const texts = (page, selector) => page.$$eval(selector, els => els.map(el => el.innerText.replace(/\s+/g, ' ').trim()));

test('keywords, history, groups, rivals and the report work in the sidebar', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const rt = newRuntime({ timeZone: 'America/New_York' });
  rt.call('showSidebar');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors, settle } = await openUi(browser, rt, rt.lastUi());
    const status = () => page.textContent('#status-message');

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'no horizontal scroll at 300 px');
    assert.deepEqual(await texts(page, '.tab'), ['Keywords', 'Ideas', 'History', 'Groups', 'Rivals', 'Reports', 'Console', 'Settings']);
    assert.equal(await page.locator('.material-icons').count(), 0, 'no icon font is needed');

    // Keywords: validation, then an add with an apostrophe, HTML and a formula
    await page.click('#track-btn');
    assert.equal(await status(), 'Please enter your domain.');
    await page.fill('#track-domain', 'example.com');
    await page.click('#track-btn');
    assert.equal(await status(), 'Please enter at least one keyword.');
    await page.fill('#track-keywords', "women's shoes\n<b>bold</b> keyword\n=IMPORTXML(\"http://x.example\",\"//a\")\nrunning shoes");
    await page.click('#track-btn');
    await settle();
    assert.match(await status(), /Added 4 keywords to "KeywordFlow Tracking"/);
    assert.equal(rt.formulas('KeywordFlow Tracking').length, 0);
    assert.equal(await page.locator('#status-message b').count(), 0);

    // History: log two checks and read the movement
    await page.click('.tab[data-tab="history"]');
    await settle();
    assert.deepEqual((await texts(page, '#history-keyword option')).slice(0, 3), ['— choose a keyword —', "women's shoes (example.com)", '<b>bold</b> keyword (example.com)']);
    await page.click('#log-check-btn');
    assert.equal(await status(), 'Choose a keyword first.');
    await page.selectOption('#history-keyword', { label: 'running shoes (example.com)' });
    await page.fill('#check-date', '2026-05-05');
    await page.fill('#check-position', '8');
    await page.click('#log-check-btn');
    await settle();
    assert.match(await status(), /Logged ranking at position 8 for "running shoes" on 2026-05-05/);
    await page.fill('#check-date', '2026-05-12');
    await page.fill('#check-position', '5');
    await page.fill('#check-notes', '<i>after the update</i>');
    await page.click('#log-check-btn');
    await settle();
    const entries = await texts(page, '#history-entries .entry-card');
    assert.equal(entries.length, 2);
    assert.match(entries[0], /2026-05-12 up 3 places position 5 · source manual 2026-05-05 → 2026-05-12 <i>after the update<\/i>/);
    assert.match(entries[1], /2026-05-05 first entry position 8/);
    assert.equal(await page.locator('#history-entries i').count(), 0, 'notes are shown as text');
    await page.selectOption('#check-status', 'not ranking');
    await page.fill('#check-date', '2026-05-19');
    await page.click('#log-check-btn');
    await settle();
    assert.match((await texts(page, '#history-entries .entry-card'))[0], /lost — was position 5, now not ranking/);
    assert.equal(typeof rt.values('KeywordFlow History')[1][0], 'string', 'the history dates are stored as text');
    await page.click('#history-report-btn');
    await settle();
    assert.match(await status(), /Wrote 1 keyword to "KeywordFlow History Report"/);

    // Groups
    await page.click('.tab[data-tab="groups"]');
    await settle();
    await page.fill('#assign-filter', 'running');
    await page.selectOption('#assign-intent-mode', 'set');
    await page.selectOption('#assign-intent', 'commercial');
    await page.selectOption('#assign-topic-mode', 'set');
    await page.fill('#assign-topic', 'footwear');
    await page.click('#assign-btn');
    await settle();
    assert.match(await status(), /Applied intent "commercial" and topic "footwear" to 1 row/);
    assert.match(await page.textContent('#groups-intent'), /commercial\s*1 keyword\(s\)[\s\S]*lost/);
    assert.match(await page.textContent('#groups-topic'), /footwear/);

    // Rivals
    await page.click('.tab[data-tab="rivals"]');
    await page.fill('#competitor-name', 'rival.com');
    await page.click('#add-competitor-btn');
    await settle();
    assert.match(await status(), /Added "rival\.com"\. Column I/);
    assert.match(await page.textContent('#competitor-list'), /rival\.com\s*column present/);
    await page.selectOption('#compare-keyword', { label: 'running shoes (example.com)' });
    await page.click('#compare-btn');
    await settle();
    assert.match(await page.textContent('#comparison-results'), /rival\.com\s*blank[\s\S]*blank — you have not entered a position/);

    // Reports: positions typed into the sheet
    const rows = rt.values('KeywordFlow Tracking');
    rt.setValues('KeywordFlow Tracking', rows.map((row, i) => (i === 0 ? row : row.map((v, c) => (c === 2 ? [2, 7, 40, ''][i - 1] : c === 0 && /^=/.test(v) ? "'" + v : v)))));
    await page.click('.tab[data-tab="reports"]');
    await settle();
    assert.equal(await page.textContent('#total-tracked'), '4');
    assert.equal(await page.textContent('#avg-position'), '16.3');
    assert.deepEqual(await texts(page, '.ranking-count'), ['1', '1', '0', '1']);
    assert.match(await page.textContent('#report-left-out'), /1 keyword\(s\) have no position recorded/);

    // Keyboard: a tab opens with Enter
    await page.focus('.tab[data-tab="ideas"]');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#ideas-tab.active').count(), 1);
    await page.fill('#seed-keywords', 'seo tool');
    await page.click('#research-btn');
    await settle();
    assert.match(await status(), /Generated \d+ keyword ideas/);
    await page.click('#keyword-suggestions .keyword-add >> nth=0');
    assert.equal(await page.locator('#list-tab.active').count(), 1, 'adding an idea switches to the Keywords tab');
    assert.match(await page.inputValue('#track-keywords'), /seo tool guide/);

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('the Search Console tab lists properties, checks tracked keywords, finds ideas and explains failures', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const rt = newRuntime({ timeZone: 'America/New_York' });
  rt.call('addKeywords', { domain: 'example.com', keywords: ['running shoes', 'trail running tips', 'shoe cleaning guide'] });
  rt.call('showSearchConsoleSidebar');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors, settle } = await openUi(browser, rt, rt.lastUi());
    const status = () => page.textContent('#status-message');

    assert.equal(await page.locator('#console-tab.active').count(), 1, 'the menu item opens the sidebar on this tab');
    assert.deepEqual(await texts(page, '#sc-site option'), ['Choose a property', 'example.com (domain)', 'https://shop.example.com/']);
    await page.click('#sc-check-btn');
    assert.equal(await status(), 'Choose your Search Console property first.');

    await page.selectOption('#sc-site', DOMAIN);
    await page.click('#sc-check-btn');
    await settle();
    assert.match(await status(), /Search Console had data for 2 of 3 keywords on example\.com \(domain\) for Nov 1, 2026 - Nov 28, 2026/);
    const cards = await texts(page, '#sc-results .entry-card');
    assert.equal(cards.length, 3);
    assert.match(cards[0], /running shoes up 2\.4 average position 4\.4 · 150 clicks · 4,?000 impressions · CTR 3\.75%/);
    assert.match(cards[2], /shoe cleaning guide lost Search Console has no data for this keyword in this period/);
    assert.equal(rt.values('KeywordFlow Search Console').length, 4);
    assert.equal(rt.callFromClient('getSearchConsoleSettings').siteUrl, DOMAIN, 'the property is remembered');

    await page.selectOption('#sc-days', '7');
    await page.fill('#sc-country', 'usa');
    await page.selectOption('#sc-device', 'MOBILE');
    await page.click('#sc-ideas-btn');
    await settle();
    assert.deepEqual(rt.callFromClient('getSearchConsoleSettings'), { siteUrl: DOMAIN, days: 7, country: 'usa', device: 'MOBILE' });
    assert.match(await status(), /No untracked searches matched|Found \d+ search/);

    await page.selectOption('#sc-days', '28');
    await page.fill('#sc-country', '');
    await page.selectOption('#sc-device', '');
    await page.fill('#sc-ideas-min', '100');
    await page.click('#sc-ideas-btn');
    await settle();
    const ideas = await texts(page, '#sc-ideas-results .keyword-suggestion');
    assert.match(ideas[0], /marathon training plan position 11\.3 · 2,?500 impressions · 20 clicks/);
    await page.click('#sc-ideas-results .keyword-add >> nth=0');
    assert.equal(await page.inputValue('#track-keywords'), 'marathon training plan');

    // A failing API: the message is shown and nothing is written
    await page.click('.tab[data-tab="console"]');
    rt.server.override = url => (url.endsWith('/searchAnalytics/query') ? { code: 403, body: { error: { message: 'Google Search Console API has not been used in project 1 before or it is disabled.' } } } : null);
    const before = rt.values('KeywordFlow Search Console').length;
    await page.click('#sc-check-btn');
    await settle();
    assert.match(await status(), /not turned on for this add-on's Google Cloud project/);
    assert.equal(await page.locator('#sc-check-btn').isDisabled(), false, 'the button is usable again');
    assert.equal(rt.values('KeywordFlow Search Console').length, before);
    rt.server.override = url => (url.endsWith('/sites') ? { code: 401, body: {} } : null);
    await page.click('#sc-refresh-btn');
    await settle();
    assert.match(await status(), /sign-in for Search Console has expired/);
    assert.deepEqual(await texts(page, '#sc-site option'), ['Property list unavailable']);
    rt.server.override = null;
    await page.fill('#sc-site-typed', 'not a property');
    await page.click('#sc-check-btn');
    await settle();
    assert.match(await status(), /Enter a Search Console property such as sc-domain:example\.com/);

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('settings are saved, the SerpApi button needs your own key, and the key is never shown back', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const requests = [];
  const rt = newRuntime({ timeZone: 'America/New_York' });
  rt.server.override = url => {
    if (!url.startsWith('https://serpapi.com/')) return null;
    requests.push(url);
    return { code: 200, body: { organic_results: [{ position: 6, link: 'https://example.com/shoes' }] } };
  };
  rt.call('addKeywords', { domain: 'example.com', keywords: ['running shoes'] });
  rt.call('showSettingsSidebar');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors, settle } = await openUi(browser, rt, rt.lastUi());
    const status = () => page.textContent('#status-message');
    assert.equal(await page.locator('#settings-tab.active').count(), 1);
    assert.equal(await page.inputValue('#setting-timezone'), 'America/New_York', 'the time zone defaults to the spreadsheet\'s');

    await page.fill('#setting-timezone', 'not a zone');
    await page.click('text=Save Settings');
    await settle();
    assert.match(await status(), /Timezone must be an IANA zone name/);
    await page.fill('#setting-timezone', 'Europe/Lisbon');
    await page.selectOption('#setting-date-format', 'dd/MM/yyyy');
    await page.fill('#default-domain', 'https://www.example.com/');
    await page.click('text=Save Settings');
    await settle();
    assert.match(await status(), /Settings saved/);
    assert.equal(await page.inputValue('#track-domain'), 'www.example.com', 'the default domain fills the Keywords tab, without the scheme and path');

    // SerpApi is off until a key is saved and enabled
    await page.click('.tab[data-tab="history"]');
    await settle();
    assert.equal(await page.locator('#serp-check-btn').isDisabled(), true);
    await page.click('.tab[data-tab="settings"]');
    await page.check('#serp-enabled');
    await page.click('#serp-save-btn');
    await settle();
    assert.match(await status(), /Paste your own SerpApi key/);
    await page.fill('#serp-api-key', 'sk_test_SECRET9999');
    await page.click('#serp-save-btn');
    await settle();
    assert.match(await status(), /SerpApi settings saved\. The integration is on/);
    assert.equal(await page.inputValue('#serp-api-key'), '');
    assert.match(await page.textContent('#serp-key-state'), /Key stored: ••••••••9999/);
    assert.equal((await page.content()).includes('sk_test_SECRET9999'), false);
    await page.click('.tab[data-tab="history"]');
    await settle();
    assert.equal(await page.locator('#serp-check-btn').isDisabled(), false);
    await page.selectOption('#history-keyword', { label: 'running shoes (example.com)' });
    await page.click('#serp-check-btn');
    await settle();
    assert.match(await status(), /SerpApi reported position 6 for "running shoes" on example\.com/);
    assert.equal(requests.length, 1);
    assert.match((await texts(page, '#history-entries .entry-card'))[0], /position 6 · source api/);
    await page.click('.tab[data-tab="settings"]');
    await page.click('#serp-clear-btn');
    await settle();
    assert.match(await status(), /Stored key deleted/);

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
