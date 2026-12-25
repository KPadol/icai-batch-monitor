import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { calendarFile, isoDay, results } from '../public/finder.js';

// Run the actual store queries on SQLite with a stand-in for the Workers base class.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject {}' };
    }
    return next(specifier, context);
  },
});
const { MonitorStore, dispatchPollEvents, syncTelegramMenu } = await import('../src/index.js').finally(() => hooks.deregister());
const { handleTelegramWebhook } = await import('../src/tgbot.js');

test('batch searches exclude unlisted snapshots, including after an empty search', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {
    exec(query, ...params) {
      if (!params.length && query.includes('CREATE TABLE')) {
        db.exec(query);
        return;
      }
      const rows = db.prepare(query).all(...params);
      return { toArray: () => rows };
    },
  };
  const store = new MonitorStore({ storage: { sql }, blockConcurrencyWhile: fn => fn() }, {});
  const batches = [
    { batchNo: 'A', courseId: '47', availableSeats: 4 },
    { batchNo: 'B', courseId: '47', availableSeats: 0 },
  ];
  const search = () => store.getCachedBatches('2', '255', 'ALL');
  store.cacheLiveBatches('2', '255', 'ALL', batches);
  assert.equal(search().batches.length, 2);
  store.cacheLiveBatches('2', '255', 'ALL', [batches[0]]);
  assert.deepEqual(search().batches.map(row => row.batchNo), ['A']);
  store.cacheLiveBatches('2', '255', 'ALL', []);
  assert.equal(search().fresh, true);
  assert.deepEqual(search().batches, []);
  assert.equal(store.getCachedBatches('2', '255', '47').batches.length, 2);
  store.setMeta('batch_cache_2:255:ALL', Date.now());
  assert.equal(search().fresh, false);
});

test('seat and date filters retain the original watch target and count only matching SPOM dates', () => {
  const filters = { openOnly: true, from: '2027-01-03', sort: 'seats' };
  const rows = [
    { fromDate: '02/01/2027', availableSeats: 9 },
    { fromDate: '04/01/2027', availableSeats: 1 },
    { fromDate: '05/01/2027', availableSeats: 5 },
    { fromDate: '06/01/2027', availableSeats: 0 },
  ];
  assert.deepEqual(results(rows, false, filters).map(item => item.index), [2, 1]);
  const dates = rows.map(row => ({ date: row.fromDate, totalSeats: row.availableSeats }));
  assert.equal(results([{ dates }], true, filters)[0].seats, 6);
});

test('calendar exports handle both ICAI date formats, invalid days and year boundaries', () => {
  assert.equal(isoDay('31-FEB-2027'), '');
  const file = calendarFile({
    start: '28/12/2026', end: '31-DEC-2026', id: 'B1',
    title: 'IT, Mumbai', location: 'Mumbai', note: 'Morning',
  });
  assert.ok(file.includes('DTSTART;VALUE=DATE:20261228'));
  assert.ok(file.includes('DTEND;VALUE=DATE:20270101'));
  assert.ok(file.includes('SUMMARY:IT\\, Mumbai'));
});

test('batch and SPOM alerts only reach matched private chats, even with old broadcast settings', async t => {
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('getChatMember')) {
      const user = new URL(url).searchParams.get('user_id');
      return Response.json({ ok: true, result: { status: user === '103' ? 'left' : 'member' } });
    }
    messages.push(JSON.parse(options.body));
    return Response.json({ ok: true });
  });
  const store = {
    getVapidKeys: () => ({}),
    getPushSubscriptions: () => [],
    getActiveNtfySubscribers: () => [],
    getTelegramRuntime: () => ({
      botToken: 'mock', defaultChatId: '@icaibatchalerts', channelMode: 'all',
      subscribers: [
        { chat_id: '101', profile_id: 'studentA' },
        { chat_id: '101', profile_id: 'studentA' },
        { chat_id: '102', profile_id: 'studentB', scope: { mode: 'all' } },
        { chat_id: '103', profile_id: 'studentA' },
        { chat_id: '-100123', profile_id: 'studentA' },
        { chat_id: '@icaibatchalerts', profile_id: 'studentA' },
      ],
    }),
    markAlertDelivery: () => {},
  };
  await dispatchPollEvents(store, {}, [
    { eventType: 'SEAT_REOPENED', regionId: '2', pouId: '255', courseId: '47', batchNo: 'B1',
      pouName: 'Pune & Nashik', prevSeats: 0, newSeats: 1, matchedProfileIds: ['studentA'] },
    { eventType: 'SPOM_NEW_SLOT', cityId: '12', stateId: '14', examDate: '30-DEC-2026',
      centreName: 'Centre <A>', newSeats: 4, matchedProfileIds: ['studentB'] },
    { eventType: 'NEW_BATCH', matchedProfileIds: [] },
  ]);
  assert.deepEqual(messages.map(m => m.chat_id), ['101', '102']);
  assert.match(messages[0].text, /0 → 1 seat<\/b> · Pune &amp; Nashik/);
  assert.match(messages[1].text, /30 Dec 2026/);
  assert.match(messages[1].text, /Centre &lt;A&gt;/);
  assert.deepEqual(messages.map(m => m.reply_markup.inline_keyboard[1][0].callback_data),
    ['a:w:ref:2:255:47', 'a:s:ref:14:12']);
  assert.equal(messages[0].reply_markup.inline_keyboard[1][1].callback_data, 'a:m:list');
});

test('alert buttons preserve the original message and cannot reactivate stopped chats', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ method: url.split('/').at(-1), ...JSON.parse(options.body) });
    return Response.json({ ok: true });
  });
  let active = true;
  const store = {
    getMeta: () => '',
    getTelegramSubscriberByChatId: (_, includePaused) => active || includePaused ? { profile_id: 'studentA' } : null,
    pauseTelegramSubscriber: () => { active = false; },
    registerTelegramSubscriber: ({ profileId }) => {
      assert.equal(profileId, 'studentA');
      active = true;
    },
    getProfileSummary: () => ({ pins: [], watches: [], spomWatches: [] }),
  };
  const chat = { type: 'private', id: 101 };
  const run = update => handleTelegramWebhook({ update, store, env: {}, tg: { botToken: 'mock' }, originUrl: 'https://example.org' });
  const callback = { id: 'cb', from: { id: 101 }, message: { chat, message_id: 5 }, data: 'a:m:list' };
  await run({ callback_query: callback });
  assert.equal(calls.at(-1).method, 'sendMessage');
  assert.match(calls.at(-1).text, /My watchlist/);
  await run({ message: { chat, text: '/stop' } });
  await run({ callback_query: callback });
  assert.equal(calls.at(-1).method, 'answerCallbackQuery');
  assert.match(calls.at(-1).text, /\/start/);
  await run({ message: { chat, text: '/help' } });
  assert.match(calls.at(-1).text, /\/menu/);
  await run({ message: { chat, text: '/menu' } });
  assert.match(calls.at(-1).text, /\/start/);
  await run({ message: { chat, text: '/start' } });
  assert.equal(active, true);
  assert.match(calls.at(-1).text, /ICAI Batch Monitor/);
  const count = calls.length;
  await run({ message: { chat: { type: 'group', id: -100 }, text: '/start' } });
  assert.equal(calls.length, count);
});

test('scheduled bot command refresh retries failures and stops after confirmation', async t => {
  const meta = new Map();
  const store = {
    getMeta: key => meta.get(key),
    setMeta: (key, value) => meta.set(key, value),
    getTelegramRuntime: () => ({ botToken: 'mock' }),
  };
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.ok(url.endsWith('/setMyCommands'));
    const commands = JSON.parse(options.body).commands.map(entry => entry.command);
    assert.deepEqual(commands, ['start', 'menu', 'watch', 'spom', 'list', 'help', 'stop']);
    return Response.json({ ok: ++attempts > 1 });
  });
  await syncTelegramMenu(store, {});
  await syncTelegramMenu(store, {});
  await syncTelegramMenu(store, {});
  assert.equal(attempts, 2);
});
