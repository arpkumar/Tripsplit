import test from 'node:test';
import assert from 'node:assert/strict';
import { createRajasthanDemoBundle } from '../data/demoTrip';
import { insertStopAt, reorderStops, updateLegTravelMode } from './routeUtils';
import {
  classifySyncError,
  computeBackoffDelayMs,
  createBackupEnvelope,
  detectVersionConflict,
  enqueueSyncMutation,
  generateTripCsvReport,
  parseAndValidateBackupJson,
  resolveRecordConflict,
} from './syncAndBackup';
import type { SyncQueueItem } from '../types/trip';

test('Edge Case 8 & 9: Inserting stop between existing stops and changing travel mode updates order & legs', () => {
  const demo = createRajasthanDemoBundle();
  const initialCount = demo.stops.length;

  // Insert Kishangarh between Jaipur (index 1) and Ajmer (index 2)
  const inserted = insertStopAt(
    demo.stops,
    2,
    {
      id: 'stop-kishangarh',
      tripId: demo.trip.id,
      name: 'Kishangarh',
      travelModeFromPrev: 'bike',
      plannedArrival: '2026-12-12T10:00',
      plannedDeparture: '2026-12-12T11:30',
      durationLabel: '1.5 hours',
      notes: 'Marble dumping yard photo stop',
      estimatedTravelMinutes: 90,
      updatedBy: 'mem-riya',
    },
    '2026-12-12T08:30:00.000Z'
  );

  assert.equal(inserted.length, initialCount + 1);
  assert.deepEqual(
    inserted.map((s) => s.name),
    ['Delhi', 'Jaipur', 'Kishangarh', 'Ajmer', 'Pushkar', 'Udaipur']
  );
  assert.deepEqual(
    inserted.map((s) => s.orderIndex),
    [0, 1, 2, 3, 4, 5]
  );
  assert.equal(inserted[2].travelModeFromPrev, 'bike');

  // Change travel mode for leg into Udaipur from bus -> train
  const modeChanged = updateLegTravelMode(inserted, 'stop-udaipur', 'train', 'mem-aman', '2026-12-12T09:00:00.000Z');
  const udaipur = modeChanged.find((s) => s.id === 'stop-udaipur');
  assert.equal(udaipur?.travelModeFromPrev, 'train');
  assert.equal(udaipur?.version, 3);

  // Reorder Pushkar ahead of Ajmer
  const reordered = reorderStops(modeChanged, 4, 3, 'mem-aman', '2026-12-12T09:10:00.000Z');
  assert.deepEqual(
    reordered.map((s) => s.name),
    ['Delhi', 'Jaipur', 'Kishangarh', 'Pushkar', 'Ajmer', 'Udaipur']
  );

  // Edge case: moving stop 1 into origin slot 0 sets new origin mode to 'none' and assigns valid mode to displaced origin
  const swappedOrigin = reorderStops(reordered, 1, 0, 'mem-aman', '2026-12-12T09:15:00.000Z');
  assert.equal(swappedOrigin[0].name, 'Jaipur');
  assert.equal(swappedOrigin[0].orderIndex, 0);
  assert.equal(swappedOrigin[0].travelModeFromPrev, 'none');
  assert.equal(swappedOrigin[1].name, 'Delhi');
  assert.notEqual(swappedOrigin[1].travelModeFromPrev, 'none');
});

test('Edge Case 7: Concurrent edit conflict detection, queue coalescing, and 3-way resolution', () => {
  const localExpense = {
    id: 'exp-1',
    title: 'Jaipur Dinner + Dessert',
    amountCents: 260_000,
    notes: 'Added kulfi at the end',
    version: 2,
    updatedAt: '2026-12-11T21:10:00Z',
  };
  const remoteExpense = {
    id: 'exp-1',
    title: 'Jaipur Traditional Dinner',
    amountCents: 240_000,
    notes: 'Includes service charge',
    version: 2,
    updatedAt: '2026-12-11T21:08:00Z',
  };

  // Client edited based on version 1 while remote advanced to version 2
  const conflict = detectVersionConflict(1, localExpense, remoteExpense);
  assert.equal(conflict.hasConflict, true);
  assert.ok(conflict.changedFields.includes('amountCents'));
  assert.ok(conflict.changedFields.includes('notes'));

  // Merge strategy preserves remote baseline + merges differing notes cleanly with incremented version
  const merged = resolveRecordConflict(localExpense, remoteExpense, 'merge', '2026-12-11T21:15:00Z');
  assert.equal(merged.version, 3);
  assert.match(String(merged.notes), /Includes service charge/);
  assert.match(String(merged.notes), /Added kulfi/);

  // Accept-remote restores remote cleanly
  const accepted = resolveRecordConflict(localExpense, remoteExpense, 'accept-remote', '2026-12-11T21:15:00Z');
  assert.equal(accepted.amountCents, 240_000);

  // Queue coalescing: create + delete offline cancels out completely
  const createItem: SyncQueueItem = {
    id: 'q1',
    tripId: 't1',
    entityType: 'expense',
    entityId: 'exp-temp',
    action: 'create',
    payload: { title: 'Draft' },
    baseVersion: 0,
    queuedAt: '2026-12-11T21:00:00Z',
    retryCount: 0,
    nextRetryAt: null,
    status: 'pending',
  };
  const deleteItem: SyncQueueItem = {
    ...createItem,
    id: 'q2',
    action: 'delete',
  };
  const qAfterCreate = enqueueSyncMutation([], createItem);
  assert.equal(qAfterCreate.length, 1);
  const qAfterDelete = enqueueSyncMutation(qAfterCreate, deleteItem);
  assert.equal(qAfterDelete.length, 0);
});

test('Backup export, integrity checksum validation, corrupt JSON rejection, and error classification', () => {
  const demo = createRajasthanDemoBundle();
  const envelope = createBackupEnvelope(demo, '2026-12-15T10:00:00.000Z');
  const json = JSON.stringify(envelope);

  // Valid round-trip passes checksum & schema validation
  const validRes = parseAndValidateBackupJson(json);
  assert.equal(validRes.valid, true);
  assert.equal(validRes.bundle?.trip.name, demo.trip.name);

  // Tampered payload fails integrity checksum check
  const tampered = JSON.parse(json);
  tampered.bundle.expenses[0].amountCents = 999_999;
  const tamperedRes = parseAndValidateBackupJson(JSON.stringify(tampered));
  assert.equal(tamperedRes.valid, false);
  assert.ok(tamperedRes.errors.some((e) => e.includes('checksum') || e.includes('shares sum')));

  // Malformed JSON fails gracefully
  const badJsonRes = parseAndValidateBackupJson('{not valid json');
  assert.equal(badJsonRes.valid, false);
  assert.ok(badJsonRes.errors[0].includes('Invalid JSON'));

  // Error classifier & backoff math
  assert.equal(classifySyncError(new Error('Failed to fetch: client is offline')).code, 'OFFLINE');
  assert.equal(classifySyncError(new Error('Missing or insufficient permissions')).code, 'PERMISSION_DENIED');
  assert.equal(classifySyncError(new Error('QuotaExceededError')).code, 'QUOTA_EXCEEDED');
  assert.equal(computeBackoffDelayMs(0), 1500);
  assert.equal(computeBackoffDelayMs(2), 6000);
  assert.equal(computeBackoffDelayMs(9), 30000);

  // CSV export contains both expenses and simplified settlements
  const csv = generateTripCsvReport(demo);
  assert.match(csv, /Jaipur Heritage Haveli Booking/);
  assert.match(csv, /Settlement/);
});
