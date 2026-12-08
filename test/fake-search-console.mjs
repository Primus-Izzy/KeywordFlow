// A fake Google Search Console API for the KeywordFlow tests (unit and browser tests). It answers
// sites.list and searchAnalytics.query from a small data set through the mock's fetch option,
// applying the request's dates, dimensions and filters like the real API, and checks that every
// request is well formed and carries the user's OAuth token. The add-on's clock is fixed to
// Dec 1, 2026, 7:00 in California, so the default 28-day period is Nov 1 to Nov 28.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';

export const SRC = fileURLToPath(new URL('../src/', import.meta.url));
export const API = 'https://searchconsole.googleapis.com/webmasters/v3';
export const DOMAIN = 'sc-domain:example.com';
export const SHOP = 'https://shop.example.com/';
export const NOW = '2026-12-01T15:00:00Z';
export const CURRENT = '2026-11-01..2026-11-28';
export const PREVIOUS = '2026-10-04..2026-10-31';

const row = (query, page, clicks, impressions, position, extra = {}) => ({ query, page, clicks, impressions, position, country: 'usa', device: 'MOBILE', ...extra });

export const DATA = () => ({
  [DOMAIN]: {
    current: [
      row('running shoes', 'https://example.com/shoes', 120, 3000, 4.2),
      row('running shoes', 'https://example.com/blog/best-running-shoes', 30, 1000, 5),
      row('trail running tips', 'https://example.com/blog/trail', 45, 900, 2.04),
      row("women's running shoes", 'https://example.com/shoes/women', 3, 410, 14.66, { device: 'DESKTOP' }),
      row('marathon training plan', 'https://example.com/blog/marathon', 20, 2500, 11.3),
      row('best running socks', 'https://example.com/socks', 12, 600, 7.5, { country: 'gbr' }),
      row('running shoes sale', 'https://example.com/sale', 40, 300, 2.1),
      row('running', 'https://example.com/', 5, 9000, 25.4),
      row('how to tie running shoes', 'https://example.com/blog/laces', 0, 50, 8.9),
    ],
    previous: [
      row('running shoes', 'https://example.com/shoes', 100, 2800, 6.8),
      row('trail running tips', 'https://example.com/blog/trail', 50, 950, 1.5),
      row('shoe cleaning guide', 'https://example.com/blog/cleaning', 8, 200, 9.2),
    ],
  },
  [SHOP]: {
    current: [
      row('running shoes', 'https://shop.example.com/running', 300, 5000, 2.3),
      row("women's running shoes", 'https://shop.example.com/women', 10, 700, 9),
    ],
    previous: [],
  },
});

export const SITES = [
  { siteUrl: SHOP, permissionLevel: 'siteFullUser' },
  { siteUrl: DOMAIN, permissionLevel: 'siteOwner' },
  { siteUrl: 'https://old.example.org/', permissionLevel: 'siteUnverifiedUser' },
];

function matches(item, filter) {
  const value = String(item[filter.dimension]);
  if (filter.operator === 'equals') return value === filter.expression;
  if (filter.operator === 'contains') return value.toLowerCase().includes(filter.expression.toLowerCase());
  assert.equal(filter.operator, 'includingRegex');
  assert.ok(filter.expression.length < 4096, 'Search Console accepts regular expressions of up to 4096 characters');
  const caseless = filter.expression.startsWith('(?i)');
  return new RegExp(caseless ? filter.expression.slice(4) : filter.expression, caseless ? 'i' : '').test(value);
}

/** A fake Search Console API: sites.list and searchAnalytics.query over the data set. */
export function fakeSearchConsole(server, url, params) {
  const override = server.override && server.override(url, params);
  if (override) return override;
  assert.equal(params.headers.Authorization, 'Bearer mock-oauth-token', "every request carries the user's OAuth token");
  assert.equal(params.muteHttpExceptions, true);
  if (url === `${API}/sites`) {
    assert.equal(params.method, 'get');
    return { code: 200, body: { siteEntry: server.sites } };
  }
  const match = /^https:\/\/searchconsole\.googleapis\.com\/webmasters\/v3\/sites\/([^/]+)\/searchAnalytics\/query$/.exec(url);
  assert.ok(match, `unexpected URL ${url}`);
  assert.equal(params.method, 'post');
  assert.equal(params.contentType, 'application/json');
  const site = decodeURIComponent(match[1]);
  const request = JSON.parse(params.payload);
  assert.deepEqual(Object.keys(request).filter(key => !['startDate', 'endDate', 'dimensions', 'type', 'rowLimit', 'dimensionFilterGroups'].includes(key)), []);
  assert.ok(request.rowLimit >= 1 && request.rowLimit <= 25000);
  server.requests.push({ site, ...request });
  const set = server.data[site];
  if (!set) return { code: 403, body: { error: { code: 403, message: `User does not have sufficient permission for site '${site}'.`, status: 'PERMISSION_DENIED' } } };
  const dates = `${request.startDate}..${request.endDate}`;
  const source = dates === CURRENT ? set.current : dates === PREVIOUS ? set.previous : [];
  const rows = source.filter(item => (request.dimensionFilterGroups || []).every(group => group.groupType === 'and' && group.filters.every(filter => matches(item, filter))));
  const totals = new Map();
  for (const item of rows) {
    const keys = request.dimensions.map(dimension => item[dimension]);
    const total = totals.get(JSON.stringify(keys)) || { keys, clicks: 0, impressions: 0, weighted: 0 };
    total.clicks += item.clicks;
    total.impressions += item.impressions;
    total.weighted += item.position * item.impressions;
    totals.set(JSON.stringify(keys), total);
  }
  const out = [...totals.values()]
    .map(total => ({ keys: total.keys, clicks: total.clicks, impressions: total.impressions, ctr: total.clicks / total.impressions, position: total.weighted / total.impressions }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, request.rowLimit);
  return { code: 200, body: out.length ? { rows: out, responseAggregationType: 'byProperty' } : { responseAggregationType: 'byProperty' } };
}

/** Fixes the add-on's clock (new Date() and Date.now()) at an ISO time. */
export function setClock(rt, iso) {
  rt.context.__now = Date.parse(iso);
  if (rt.context.__clock) return;
  rt.eval(`(() => {
    const RealDate = Date;
    globalThis.Date = class extends RealDate {
      constructor(...args) {
        if (args.length) super(...args);
        else super(globalThis.__now);
      }
      static now() {
        return globalThis.__now;
      }
    };
    globalThis.__clock = true;
  })()`);
}

/** A runtime whose UrlFetchApp talks to the fake API (rt.server), with the clock fixed at NOW. */
export function newRuntime(options = {}) {
  const { sites = SITES, data = DATA(), sheets = {}, ...rest } = options;
  const server = { sites, data, override: null, requests: [] };
  const rt = createAddonRuntime(SRC, {
    spreadsheet: { name: 'SEO plan', sheets: { Notes: [['Plan'], ['Grow organic traffic']], ...sheets } },
    fetch: (url, params) => fakeSearchConsole(server, url, params),
    ...rest,
  });
  rt.server = server;
  setClock(rt, NOW);
  return rt;
}
