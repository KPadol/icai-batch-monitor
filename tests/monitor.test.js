import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractHiddenField,
  extractSelectOptions,
  parseGridViewBatches,
} from '../src/icai.js';
import { detectBatchEvents, detectSpomEvents } from '../src/diff.js';
import {
  formatSpomDateForForm,
  parseSpomAddressResponse,
  parseSpomDelimitedList,
  parseSpomTimeSlotsTable,
} from '../src/spom.js';
import { generateVapidKeys } from '../src/vapid.js';
import {
  formatAlertContent,
  formatBatchDetailsLines,
  isChannelMemberStatus,
  matchesSubscriberScope,
  normalizeNtfyTopic,
  buildNtfyActionUrls,
  buildNtfyMessage,
  buildNtfyWelcomeNotice,
  buildNtfyListNotice,
  shortHash8,
} from '../src/notify.js';
import {
  normalizeHandle,
  hashPasscode,
  verifyPasscode,
} from '../src/auth.js';
import { buildPushPayload } from '@block65/webcrypto-web-push';

const SAMPLE_HTML = `
<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="abc+123==" />
<input type="hidden" value="ev+456==" name="__EVENTVALIDATION" id="__EVENTVALIDATION" />
<select name="ddlPou" id="ddlPou">
  <option value="Select">Select</option>
  <option value="255">MUMBAI</option>
  <option value="256">PUNE</option>
</select>
<table id="GridView1">
  <tr class="gridRow">
    <td><span id="GridView1_lblBatchHeaderId_0">AdvICITSSMCS__MUMBAI_196</span></td>
    <td><span id="GridView1_lblPublishSize_0">0</span></td>
    <td><span id="GridView1_lblFromDate_0">04/01/2027</span></td>
    <td><span id="GridView1_lblTodate_0">22/01/2027</span></td>
    <td><span id="GridView1_lblBatchTiming_0">8-0-AM to 2-0-PM</span></td>
    <td><span id="GridView1_lblCityName_0">MUMBAI</span></td>
    <td><span id="GridView1_lblCourseName_0">Advanced (ICITSS) MCS Course</span></td>
    <td><span id="GridView1_lblbatchStatus_0">General</span></td>
  </tr>
  <tr class="gridAltRow">
    <td><span id="GridView1_lblBatchHeaderId_1">AdvICITSSMCS__MUMBAI_197</span></td>
    <td><span id="GridView1_lblPublishSize_1">12</span></td>
    <td><span id="GridView1_lblFromDate_1">06/01/2027</span></td>
    <td><span id="GridView1_lblTodate_1">24/01/2027</span></td>
    <td><span id="GridView1_lblBatchTiming_1">2-30-PM to 8-30-PM</span></td>
    <td><span id="GridView1_lblCityName_1">MUMBAI</span></td>
    <td><span id="GridView1_lblCourseName_1">Advanced (ICITSS) MCS Course</span></td>
    <td><span id="GridView1_lblbatchStatus_1">General</span></td>
  </tr>
</table>
`;

test('isChannelMemberStatus enforces Telegram channel membership cleanly', () => {
  assert.equal(isChannelMemberStatus('member'), true);
  assert.equal(isChannelMemberStatus('administrator'), true);
  assert.equal(isChannelMemberStatus('creator'), true);
  assert.equal(isChannelMemberStatus('restricted', true), true);
  assert.equal(isChannelMemberStatus('restricted', false), false);
  assert.equal(isChannelMemberStatus('left'), false);
  assert.equal(isChannelMemberStatus('kicked'), false);
  assert.equal(shortHash8('AdvICITSSMCS__MUMBAI_196').length, 8);
});

test('normalizeHandle and passcode hashing verify cleanly', async () => {
  assert.equal(normalizeHandle(' @Kartik.CA '), 'kartik.ca');
  assert.equal(normalizeHandle('admin'), null);
  assert.equal(normalizeHandle('ab'), null);

  const h = await hashPasscode('mysecret99');
  assert.equal(await verifyPasscode('mysecret99', h), true);
  assert.equal(await verifyPasscode('wrongpass', h), false);
});

test('extractHiddenField parses regardless of attribute order', () => {
  assert.equal(extractHiddenField(SAMPLE_HTML, '__VIEWSTATE'), 'abc+123==');
  assert.equal(extractHiddenField(SAMPLE_HTML, '__EVENTVALIDATION'), 'ev+456==');
});

test('extractSelectOptions skips Select placeholder and returns POUs', () => {
  const pous = extractSelectOptions(SAMPLE_HTML, 'ddlPou');
  assert.deepEqual(pous, [
    { id: '255', name: 'MUMBAI' },
    { id: '256', name: 'PUNE' },
  ]);
});

test('parseGridViewBatches extracts all columns cleanly', () => {
  const rows = parseGridViewBatches(SAMPLE_HTML);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    batchNo: 'AdvICITSSMCS__MUMBAI_196',
    availableSeats: 0,
    fromDate: '04/01/2027',
    toDate: '22/01/2027',
    batchTime: '8-0-AM to 2-0-PM',
    pouName: 'MUMBAI',
    courseName: 'Advanced (ICITSS) MCS Course',
    openFor: 'General',
  });
  assert.equal(rows[1].availableSeats, 12);
});

test('parseGridViewBatches handles empty GridView gracefully', () => {
  assert.deepEqual(parseGridViewBatches('<div id="upd_grid">No records found</div>'), []);
});

test('detectBatchEvents seeds unseeded city watch silently, then fires NEW_BATCH with matchedProfileIds', () => {
  const snapshotsMap = new Map();
  const watches = [
    { id: 'stu_a::2:255:45', profile_id: 'stu_a', region_id: '2', pou_id: '255', course_id: '45', seeded: 0, active: 1 },
    { id: 'stu_b::2:255:ALL', profile_id: 'stu_b', region_id: '2', pou_id: '255', course_id: 'ALL', seeded: 1, active: 1 },
  ];

  // First pass: stu_a unseeded, stu_b already seeded
  const first = detectBatchEvents({
    batchesByTarget: [{
      regionId: '2',
      pouId: '255',
      courseId: '45',
      courseName: 'Advanced (ICITSS) MCS Course',
      batches: [{ batchNo: 'B1', availableSeats: 10, pouName: 'MUMBAI' }],
    }],
    cityWatches: watches,
    batchPins: [],
    snapshotsMap,
    nowIso: '2026-12-13T00:00:00Z',
  });

  assert.equal(first.events.length, 1);
  assert.deepEqual(first.events[0].matchedProfileIds, ['stu_b']);
  assert.deepEqual(first.seededWatchIds, ['stu_a::2:255:45']);

  // Mark stu_a seeded and introduce B2
  watches[0].seeded = 1;
  const second = detectBatchEvents({
    batchesByTarget: [{
      regionId: '2',
      pouId: '255',
      courseId: '45',
      courseName: 'Advanced (ICITSS) MCS Course',
      batches: [
        { batchNo: 'B1', availableSeats: 10, pouName: 'MUMBAI' },
        { batchNo: 'B2', availableSeats: 25, pouName: 'MUMBAI', fromDate: '10/01/2027', toDate: '28/01/2027', batchTime: '8 AM - 2 PM' },
      ],
    }],
    cityWatches: watches,
    batchPins: [],
    snapshotsMap,
    nowIso: '2026-12-13T00:02:00Z',
  });

  assert.equal(second.events.length, 1);
  assert.equal(second.events[0].eventType, 'NEW_BATCH');
  assert.equal(second.events[0].batchNo, 'B2');
  assert.deepEqual(second.events[0].matchedProfileIds.sort(), ['stu_a', 'stu_b']);
});

test('detectBatchEvents detects SEAT_REOPENED, SEAT_CHANGE, and BATCH_FULL per profile pin', () => {
  const snapshotsMap = new Map([
    ['P1', { batch_no: 'P1', available_seats: 0 }],
    ['P2', { batch_no: 'P2', available_seats: 8 }],
    ['P3', { batch_no: 'P3', available_seats: 2 }],
  ]);

  const pins = [
    { id: 'stu_a::P1', profile_id: 'stu_a', batch_no: 'P1', last_seats: 0, alert_on_reopen: 1, alert_on_any_change: 1, pou_name: 'MUMBAI', course_name: 'MCS' },
    { id: 'stu_b::P2', profile_id: 'stu_b', batch_no: 'P2', last_seats: 8, alert_on_reopen: 1, alert_on_any_change: 1, pou_name: 'PUNE', course_name: 'AIT' },
    { id: 'stu_c::P3', profile_id: 'stu_c', batch_no: 'P3', last_seats: 2, alert_on_reopen: 1, alert_on_any_change: 1, pou_name: 'MUMBAI', course_name: 'OC' },
  ];

  const res = detectBatchEvents({
    batchesByTarget: [{
      regionId: '2',
      pouId: '255',
      courseId: '45',
      courseName: 'MCS',
      batches: [
        { batchNo: 'P1', availableSeats: 3, pouName: 'MUMBAI' },
        { batchNo: 'P2', availableSeats: 4, pouName: 'PUNE' },
        { batchNo: 'P3', availableSeats: 0, pouName: 'MUMBAI' },
      ],
    }],
    cityWatches: [],
    batchPins: pins,
    snapshotsMap,
    nowIso: '2026-12-13T00:04:00Z',
  });

  assert.deepEqual(
    res.events.map((e) => [e.batchNo, e.eventType, e.prevSeats, e.newSeats, e.matchedProfileIds]),
    [
      ['P1', 'SEAT_REOPENED', 0, 3, ['stu_a']],
      ['P2', 'SEAT_CHANGE', 8, 4, ['stu_b']],
      ['P3', 'BATCH_FULL', 2, 0, ['stu_c']],
    ],
  );
});

test('matchesSubscriberScope routes strictly per profile_id unless mode=all', () => {
  const ev = { regionId: '2', pouId: '255', courseId: '45', batchNo: 'B_196', matchedProfileIds: ['stu_a'] };
  assert.equal(matchesSubscriberScope({ mode: 'all' }, ev, 'stu_b'), true);
  assert.equal(matchesSubscriberScope({ mode: 'profile' }, ev, 'stu_a'), true);
  assert.equal(matchesSubscriberScope({ mode: 'profile' }, ev, 'stu_b'), false);
});

test('generateVapidKeys works with @block65/webcrypto-web-push buildPushPayload', async () => {
  const vapid = await generateVapidKeys();
  assert.ok(vapid.publicKey.length > 80);
  assert.ok(vapid.privateKey.length > 30);

  // Create synthetic client P-256 subscription keys
  const clientKp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', clientKp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const toB64Url = (u8) => Buffer.from(u8).toString('base64url');

  const { pushPayload, telegramHtml } = formatAlertContent({
    eventType: 'SEAT_REOPENED',
    batchNo: 'AdvICITSSMCS__MUMBAI_196',
    pouName: 'MUMBAI',
    courseName: 'Advanced (ICITSS) MCS Course',
    prevSeats: 0,
    newSeats: 2,
    fromDate: '04/01/2027',
    toDate: '22/01/2027',
    batchTime: '8-0-AM to 2-0-PM',
    createdAt: '2026-12-13T00:05:00Z',
  });
  assert.match(telegramHtml, /Seats Reopened/);
  assert.match(telegramHtml, /AdvICITSSMCS__MUMBAI_196/);
  assert.match(telegramHtml, /0 → 2 seats/);
  const lines = formatBatchDetailsLines({
    batchNo: 'B1',
    pouName: 'MUMBAI',
    courseName: 'MCS',
    availableSeats: 5,
    batchTime: '8-0-AM to 2-0-PM',
    fromDate: '04/01/2027',
    toDate: '22/01/2027',
    openFor: 'General',
  });
  assert.match(lines, /Timing:.*8-0-AM to 2-0-PM/);
  assert.match(lines, /Dates:.*04\/01\/2027 → 22\/01\/2027/);

  const req = await buildPushPayload(
    { data: JSON.stringify(pushPayload), options: { ttl: 60, urgency: 'high' } },
    {
      endpoint: 'https://fcm.googleapis.com/fcm/send/fake-test-endpoint',
      expirationTime: null,
      keys: { p256dh: toB64Url(rawPub), auth: toB64Url(auth) },
    },
    { ...vapid, subject: 'mailto:test@example.com' },
  );

  assert.equal(req.method.toUpperCase(), 'POST');
  assert.ok(req.headers.authorization.startsWith('vapid t='));
  assert.equal(req.headers['content-encoding'], 'aes128gcm');
  assert.ok(req.body.byteLength > 0);
});

test('normalizeNtfyTopic and ntfy action buttons format change alerts cleanly', () => {
  assert.equal(normalizeNtfyTopic('https://ntfy.sh/icai-kartik-1'), 'icai-kartik-1');
  assert.equal(normalizeNtfyTopic('icai_alerts_2027'), 'icai_alerts_2027');
  assert.equal(normalizeNtfyTopic('bad'), null);
  assert.equal(normalizeNtfyTopic('has spaces!'), null);

  const actionUrls = buildNtfyActionUrls({
    publicOrigin: 'https://icai-batch-monitor.pages.dev',
    profileId: 'stu_123',
    topic: 'icai-123456',
    actionToken: 'tok_abc123',
  });

  const payload = buildNtfyMessage(
    {
      eventType: 'SEAT_REOPENED',
      batchNo: 'AdvICITSSMCS__MUMBAI_196',
      pouName: 'MUMBAI',
      courseName: 'MCS',
      prevSeats: 0,
      newSeats: 3,
      fromDate: '04/01/2027',
      toDate: '22/01/2027',
      batchTime: '8-0-AM to 2-0-PM',
      openFor: 'General',
      createdAt: '2026-12-13T00:00:00Z',
    },
    'https://icai-batch-monitor.pages.dev/?p=stu_123',
    actionUrls,
  );
  assert.equal(payload.priority, 5);
  assert.deepEqual(payload.tags, ['rotating_light']);
  assert.match(payload.message, /0 -> 3 seats/);
  assert.match(payload.message, /Dates: 04\/01\/2027 to 22\/01\/2027/);
  assert.match(payload.message, /Timing: 8-0-AM to 2-0-PM/);
  assert.equal(payload.actions.length, 3);
  assert.equal(payload.actions[0].label, 'My List');
  assert.equal(payload.actions[0].action, 'http');
  assert.equal(payload.actions[1].label, 'Live Check');
  assert.equal(payload.actions[1].action, 'http');
  assert.equal(payload.actions[2].label, 'Manage Web');
  assert.equal(payload.actions[2].url, 'https://icai-batch-monitor.pages.dev/?p=stu_123');

  const welcome = buildNtfyWelcomeNotice(
    {
      pins: [{ batch_no: 'B1', pou_name: 'MUMBAI', last_seats: 2, from_date: '04/01/2027', to_date: '22/01/2027', batch_time: '8-0-AM to 2-0-PM' }],
      watches: [{ id: 'w1', pou_name: 'MUMBAI', course_name: 'MCS' }],
    },
    'https://icai-batch-monitor.pages.dev/?p=stu_123',
    actionUrls,
  );
  assert.equal(welcome.title, 'ICAI Batch Monitor — ntfy Active!');
  assert.match(welcome.message, /Currently Monitoring \(1\)/);
  assert.match(welcome.message, /Monitoring Batches in City \(1\)/);
  assert.equal(welcome.actions.length, 3);

  const listMsg = buildNtfyListNotice({
    summary: { pins: [], watches: [] },
    manageUrl: 'https://icai-batch-monitor.pages.dev/?p=stu_123',
    actionUrls,
  });
  assert.match(listMsg.message, /Currently Monitoring: None yet/);
  assert.equal(listMsg.actions[0].label, 'My List');
});

test('SPOM parsers handle delimited lists, dates, capacities, and slot tables', () => {
  const cities = parseSpomDelimitedList('\n357$$Mumbai##364$$Pune##-1$$Select City\n');
  assert.deepEqual(cities, [
    { id: '357', name: 'Mumbai' },
    { id: '364', name: 'Pune' },
  ]);
  assert.deepEqual(parseSpomDelimitedList('null'), []);

  assert.equal(formatSpomDateForForm('28-DEC-2026'), '28-Dec-26');
  assert.equal(formatSpomDateForForm('4-JAN-2027'), '04-Jan-27');

  const parsedAvail = parseSpomAddressResponse(
    'BUILDING NO 2, KONDHWA PUNE##,28-DEC-2026&&0,26-DEC-2026&&0,28-DEC-2026&&22,26-DEC-2026&&0',
  );
  assert.equal(parsedAvail.address, 'BUILDING NO 2, KONDHWA PUNE');
  assert.equal(parsedAvail.noSlotsMessage, '');
  assert.equal(parsedAvail.dates.length, 2);
  assert.equal(parsedAvail.dates[0].date, '26-DEC-2026');
  assert.equal(parsedAvail.dates[0].totalSeats, 0);
  assert.equal(parsedAvail.dates[0].slotCount, 2);
  assert.equal(parsedAvail.dates[0].status, 'full');
  assert.equal(parsedAvail.dates[1].date, '28-DEC-2026');
  assert.equal(parsedAvail.dates[1].totalSeats, 22);
  assert.equal(parsedAvail.dates[1].openSlotCount, 1);
  assert.equal(parsedAvail.dates[1].status, 'available');

  const noSlots = parseSpomAddressResponse(
    'DAHISAR EAST##,NoDatesAvlMsg=No slots available for booking, please contact the Helpdesk Team.',
  );
  assert.equal(noSlots.dates.length, 0);
  assert.match(noSlots.noSlotsMessage, /No slots available/);

  const slotHtml = `
    <table id="slotDetails1">
      <thead><tr><th>Sr. No.</th><th>Time Slot</th><th>Available Seats</th></tr></thead>
      <tr><td>1</td><td>08:00 AM - 11:00 AM</td><td>0</td></tr>
      <tr><td>2</td><td>12:00 PM - 03:00 PM</td><td>22</td></tr>
    </table>
  `;
  assert.deepEqual(parseSpomTimeSlotsTable(slotHtml), [
    { srNo: '1', timeSlot: '08:00 AM - 11:00 AM', availableSeats: 0 },
    { srNo: '2', timeSlot: '12:00 PM - 03:00 PM', availableSeats: 22 },
  ]);
});

test('detectSpomEvents seeds silently then emits NEW_SLOT, SEAT_REOPENED, SEAT_CHANGE, and FULL transitions', () => {
  const spomSnapshotsMap = new Map();
  const spomWatches = [
    { id: 'stu_1::spom::364:ALL', profile_id: 'stu_1', city_id: '364', centre_id: 'ALL', active: 1, seeded: 0 },
    { id: 'stu_2::spom::364:8430', profile_id: 'stu_2', city_id: '364', centre_id: '8430', active: 1, seeded: 1 },
  ];

  // Pass 1: stu_1 is unseeded (silent), stu_2 gets NEW_SLOT for 8430 only
  const pass1 = detectSpomEvents({
    centresByCity: [{
      countryId: '1',
      stateId: '16',
      stateName: 'Maharashtra',
      cityId: '364',
      cityName: 'Pune',
      centres: [
        {
          centreId: '8430',
          centreName: 'VISHWAKARMA',
          address: 'Kondhwa',
          dates: [{ date: '28-DEC-2026', totalSeats: 0, slotCount: 2, openSlotCount: 0 }],
        },
        {
          centreId: '1263',
          centreName: 'DEXIT PUNE',
          address: 'Swargate',
          dates: [{ date: '29-DEC-2026', totalSeats: 5, slotCount: 2, openSlotCount: 1 }],
        },
      ],
    }],
    spomWatches,
    spomSnapshotsMap,
    nowIso: '2026-12-18T11:30:00Z',
  });

  assert.deepEqual(pass1.seededWatchIds, ['stu_1::spom::364:ALL']);
  assert.equal(pass1.events.length, 1);
  assert.equal(pass1.events[0].eventType, 'SPOM_NEW_SLOT');
  assert.deepEqual(pass1.events[0].matchedProfileIds, ['stu_2']);

  spomWatches[0].seeded = 1;

  // Pass 2: 8430 reopens (0 -> 22), 1263 drops to full (5 -> 0), and new date opens on 8430 (29-DEC-2026 with 14 seats)
  const pass2 = detectSpomEvents({
    centresByCity: [{
      countryId: '1',
      stateId: '16',
      stateName: 'Maharashtra',
      cityId: '364',
      cityName: 'Pune',
      centres: [
        {
          centreId: '8430',
          centreName: 'VISHWAKARMA',
          address: 'Kondhwa',
          dates: [
            { date: '28-DEC-2026', totalSeats: 22, slotCount: 2, openSlotCount: 1 },
            { date: '29-DEC-2026', totalSeats: 14, slotCount: 2, openSlotCount: 1 },
          ],
        },
        {
          centreId: '1263',
          centreName: 'DEXIT PUNE',
          address: 'Swargate',
          dates: [{ date: '29-DEC-2026', totalSeats: 0, slotCount: 2, openSlotCount: 0 }],
        },
      ],
    }],
    spomWatches,
    spomSnapshotsMap,
    nowIso: '2026-12-18T11:32:00Z',
  });

  assert.equal(pass2.events.length, 3);
  const byType = Object.fromEntries(pass2.events.map((e) => [e.eventType, e]));
  assert.deepEqual(byType.SPOM_SEAT_REOPENED.matchedProfileIds.sort(), ['stu_1', 'stu_2']);
  assert.equal(byType.SPOM_SEAT_REOPENED.newSeats, 22);
  assert.deepEqual(byType.SPOM_NEW_SLOT.matchedProfileIds.sort(), ['stu_1', 'stu_2']);
  assert.deepEqual(byType.SPOM_FULL.matchedProfileIds, ['stu_1']);
  assert.equal(byType.SPOM_FULL.prevSeats, 5);
  assert.equal(byType.SPOM_FULL.newSeats, 0);

  const formatted = formatAlertContent({
    ...byType.SPOM_SEAT_REOPENED,
    timeSlots: [
      { timeSlot: '08:00 AM - 11:00 AM', availableSeats: 0 },
      { timeSlot: '12:00 PM - 03:00 PM', availableSeats: 22 },
    ],
  });
  assert.match(formatted.telegramHtml, /12:00 PM - 03:00 PM.*22/);
  assert.match(formatted.telegramHtml, /spmt\.icai\.org/);

  const ntfyPayload = buildNtfyMessage({
    ...byType.SPOM_SEAT_REOPENED,
    timeSlots: [{ timeSlot: '12:00 PM - 03:00 PM', availableSeats: 22 }],
  });
  assert.equal(ntfyPayload.priority, 5);
  assert.match(ntfyPayload.message, /12:00 PM - 03:00 PM \(22\)/);
});
