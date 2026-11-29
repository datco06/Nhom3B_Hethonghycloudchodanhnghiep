import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInventory, filterItems, stockStatus, loadDashboard, requestJSON } from '../assets/js/api-service.js';

const config = { liveApiEnabled: true, apiBase: '/api', timeoutMs: 25 };
const inventory = { source: 'on-premises', items: [{ code: 'SP001', name: 'Màn hình', quantity: 15 }, { code: 'SP002', name: 'Ổ cứng', quantity: 0 }] };
const response = (value, status = 200) => ({ ok: status === 200, status, json: async () => value });

test('validates the agreed backend contract and normalizes display metadata', () => {
  const result = normalizeInventory(inventory);
  assert.equal(result[0].category, 'Chưa phân loại');
  assert.equal(result[0].quantity, 15);
  for (const payload of [{ items: [] }, { source: 'on-premises', items: [{ code: 'X', name: 'X', quantity: -1 }] }, { ...inventory, items: [inventory.items[0], inventory.items[0]] }, { source: 'on-premises', items: [{ code: 'X', name: 'X', quantity: '15' }] }]) {
    assert.throws(() => normalizeInventory(payload));
  }
  assert.deepEqual(normalizeInventory({ source: 'on-premises', items: [] }), []);
});

test('search ignores Vietnamese accents, filters compose, sorting does not mutate source', () => {
  const items = [{ code: 'SP003', name: 'Ổ cứng', quantity: 8, category: 'Lưu trữ' }, { code: 'SP001', name: 'Màn hình', quantity: 0, category: 'Màn hình' }, { code: 'SP002', name: 'Ổ cứng 2', quantity: 31, category: 'Lưu trữ' }];
  assert.deepEqual(filterItems(items, { query: 'o cung', stock: 'low', category: 'Lưu trữ' }).map(i => i.code), ['SP003']);
  assert.deepEqual(filterItems(items, { sort: 'quantity-desc' }).map(i => i.quantity), [31, 8, 0]);
  assert.equal(items[0].code, 'SP003');
  assert.equal(stockStatus(0).key, 'out');
  assert.equal(stockStatus(10).key, 'low');
  assert.equal(stockStatus(11).key, 'available');
});

test('MOCK is isolated, labeled, and does not call the network', async () => {
  const result = await loadDashboard('MOCK', { fetchImpl: () => { throw Error('Network must not be called'); } });
  assert.equal(result.source, 'demo');
  assert.equal(result.health, null);
  assert.equal(result.items.length, 12);
  assert.ok(result.telemetry);
  result.items[0].quantity = -1;
  assert.equal((await loadDashboard('MOCK')).items[0].quantity, 42);
});

test('LIVE is gated and never falls back to mock data', async () => {
  const result = await loadDashboard('LIVE', { config: { ...config, liveApiEnabled: false }, fetchImpl: () => { throw Error('Must not call fetch'); } });
  assert.equal(result.items, null);
  assert.equal(result.health, null);
  assert.equal(result.telemetry, null);
  assert.equal(result.events.length, 0);
  assert.ok(result.errors[0].includes('chưa được bật'));
});

test('LIVE uses exact same-origin routes and credentials', async () => {
  const calls = [];
  const result = await loadDashboard('LIVE', { config, fetchImpl: async (url, options) => { calls.push([url, options]); return response(url.endsWith('/health') ? { status: 'ok', location: 'on-premises' } : inventory); } });
  assert.deepEqual(calls.map(c => c[0]), ['/api/health', '/api/inventory']);
  assert.ok(calls.every(c => c[1].credentials === 'same-origin' && c[1].cache === 'no-store'));
  assert.equal(result.health.status, 'ok');
  assert.equal(result.items.length, 2);
  assert.deepEqual(result.errors, []);
  assert.equal(result.telemetry, null);
});

test('a partial failure preserves successful inventory but does not mark health online', async () => {
  const result = await loadDashboard('LIVE', { config, fetchImpl: async url => url.endsWith('/health') ? response({}, 503) : response(inventory) });
  assert.equal(result.health, null);
  assert.equal(result.items.length, 2);
  assert.equal(result.errors.length, 1);
});

test('malformed health and inventory produce explicit errors', async () => {
  const result = await loadDashboard('LIVE', { config, fetchImpl: async url => response(url.endsWith('/health') ? { status: 'ok', location: 'cloud' } : { items: [] }) });
  assert.equal(result.health, null);
  assert.equal(result.items, null);
  assert.equal(result.errors.length, 2);
});

test('timeouts abort, access failures and invalid JSON are reported', async () => {
  await assert.rejects(requestJSON('/health', { config, fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))) }), error => error.code === 'TIMEOUT');
  await assert.rejects(requestJSON('/health', { config, fetchImpl: async (_url, { signal }) => ({ ok: true, json: () => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Body aborted', 'AbortError')))) }) }), error => error.code === 'TIMEOUT');
  await assert.rejects(requestJSON('/health', { config, fetchImpl: async () => response({}, 403) }), error => error.code === 'HTTP_403');
  await assert.rejects(requestJSON('/health', { config, fetchImpl: async () => ({ ok: true, json: () => { throw Error(); } }) }), error => error.code === 'SCHEMA');
  await assert.rejects(requestJSON('/health', { config: { ...config, apiBase: 'http://10.77.0.2:8000' } }), error => error.code === 'CONFIG');
});
