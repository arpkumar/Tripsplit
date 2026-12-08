import {
  BLUEPRINT_LIMITS,
  CATEGORY_META,
  type ExportedBackupEnvelope,
  type LocalBackupSnapshot,
  type SyncErrorCode,
  type SyncQueueItem,
  type TripBundle,
} from '../types/trip';
import { computeTripAnalytics, formatCents } from './ledger';

export type ConflictResolutionStrategy = 'keep-local' | 'accept-remote' | 'merge';

export interface ConflictDetectionResult {
  hasConflict: boolean;
  changedFields: string[];
  localVersion: number;
  remoteVersion: number;
}

export interface BackupValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  bundle?: TripBundle;
}

/**
 * Deterministic 32-bit FNV-1a checksum encoded as 8-char hex string.
 * Verifies backup integrity without requiring WebCrypto async calls (works in Node tests and browsers).
 */
export function computeDeterministicChecksum(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Canonical JSON serialization with sorted keys so checksums match identically across reloads and platforms.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`)
    .join(',')}}`;
}

export function createBackupEnvelope(bundle: TripBundle, exportedAt = new Date().toISOString()): ExportedBackupEnvelope {
  const checksum = computeDeterministicChecksum(canonicalStringify(bundle));
  return {
    schemaVersion: 'tripsplit-backup-v1',
    exportedAt,
    checksum,
    bundle,
  };
}

/**
 * Strictly validates an imported backup JSON string against TripSplit's schema and integrity checksum.
 * Prevents corrupt, truncated, or tampered backup files from overwriting live trip data.
 */
export function parseAndValidateBackupJson(rawJson: string): BackupValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!rawJson || !rawJson.trim()) {
    return { valid: false, errors: ['Backup file is empty.'], warnings };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      valid: false,
      errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse file.'}`],
      warnings,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, errors: ['Backup root must be a JSON object.'], warnings };
  }

  const env = parsed as Partial<ExportedBackupEnvelope>;
  if (env.schemaVersion !== 'tripsplit-backup-v1') {
    errors.push(`Unsupported or missing backup schemaVersion (expected "tripsplit-backup-v1", got "${String(env.schemaVersion)}").`);
  }

  if (!env.bundle || typeof env.bundle !== 'object') {
    errors.push('Missing "bundle" payload in backup.');
    return { valid: false, errors, warnings };
  }

  const bundle = env.bundle as Partial<TripBundle>;
  if (!bundle.trip || typeof bundle.trip !== 'object') {
    errors.push('Backup is missing trip metadata.');
  } else {
    if (!bundle.trip.id || !BLUEPRINT_LIMITS.ID_PATTERN.test(bundle.trip.id)) {
      errors.push('Trip ID is missing or contains invalid characters.');
    }
    if (!bundle.trip.name || bundle.trip.name.trim().length === 0) {
      errors.push('Trip name is required.');
    }
    if (!bundle.trip.origin || !bundle.trip.destination) {
      errors.push('Trip origin and destination are required.');
    }
    if (!bundle.trip.startDate || !bundle.trip.endDate) {
      errors.push('Trip start and end dates are required.');
    }
  }

  if (!Array.isArray(bundle.members)) {
    errors.push('Backup "members" must be an array.');
  } else if (bundle.members.length === 0) {
    errors.push('Backup must contain at least one trip member.');
  }

  if (!Array.isArray(bundle.stops)) {
    errors.push('Backup "stops" must be an array.');
  }

  if (!Array.isArray(bundle.expenses)) {
    errors.push('Backup "expenses" must be an array.');
  } else {
    bundle.expenses.forEach((exp, idx) => {
      if (!exp || typeof exp.amountCents !== 'number' || !Number.isInteger(exp.amountCents) || exp.amountCents <= 0) {
        errors.push(`Expense #${idx + 1} (${exp?.title || 'untitled'}) has an invalid amount.`);
      } else {
        const shareSum = Object.values(exp.shares || {}).reduce((acc, v) => acc + (Number.isInteger(v) ? v : 0), 0);
        if (shareSum !== exp.amountCents) {
          errors.push(`Expense "${exp.title}" shares sum (${shareSum}) do not equal total (${exp.amountCents}).`);
        }
      }
    });
  }

  if (!Array.isArray(bundle.settlements)) {
    warnings.push('Backup had no recorded settlements array; defaulting to empty list.');
  }

  if (errors.length === 0 && env.checksum) {
    const computed = computeDeterministicChecksum(canonicalStringify(bundle));
    if (computed !== env.checksum) {
      errors.push(
        `Integrity checksum mismatch (expected ${env.checksum}, computed ${computed}). The backup file may have been corrupted or edited externally.`
      );
    }
  } else if (!env.checksum) {
    warnings.push('No checksum signature found in backup header.');
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings };
  }

  return {
    valid: true,
    errors: [],
    warnings,
    bundle: {
      trip: bundle.trip!,
      members: bundle.members!,
      stops: bundle.stops!,
      expenses: bundle.expenses!,
      settlements: Array.isArray(bundle.settlements) ? bundle.settlements : [],
    },
  };
}

/**
 * Classifies runtime errors from Firestore / network / localStorage into deterministic recovery codes.
 */
export function classifySyncError(error: unknown): { code: SyncErrorCode; message: string; retryable: boolean } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (lower.includes('offline') || lower.includes('network') || lower.includes('unavailable') || lower.includes('failed to fetch')) {
    return {
      code: 'OFFLINE',
      message: 'Connection unavailable. Change saved locally and queued for automatic sync.',
      retryable: true,
    };
  }
  if (lower.includes('permission') || lower.includes('insufficient permissions') || lower.includes('permission_denied')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Permission denied by server rules. Check your role (Admin vs Member) or trip status.',
      retryable: false,
    };
  }
  if (lower.includes('conflict') || lower.includes('version')) {
    return {
      code: 'VERSION_CONFLICT',
      message: 'Another member updated this item while you were offline. Review and resolve the conflict.',
      retryable: false,
    };
  }
  if (lower.includes('quota') || lower.includes('resource-exhausted') || lower.includes('quotaexceedederror')) {
    return {
      code: 'QUOTA_EXCEEDED',
      message: 'Storage or database quota reached. Old snapshots will be pruned or wait for quota reset.',
      retryable: true,
    };
  }
  if (lower.includes('invalid') || lower.includes('validation')) {
    return {
      code: 'VALIDATION_FAILED',
      message: raw,
      retryable: false,
    };
  }
  return {
    code: 'UNKNOWN',
    message: raw || 'Unexpected synchronization error occurred.',
    retryable: true,
  };
}

/**
 * Computes capped exponential backoff delay in milliseconds for failed sync retries.
 */
export function computeBackoffDelayMs(retryCount: number, baseMs = 1500, maxMs = 30_000): number {
  const safeRetry = Math.max(0, Math.min(retryCount, 10));
  return Math.min(maxMs, baseMs * Math.pow(2, safeRetry));
}

/**
 * Detects optimistic concurrency conflicts when two users edit the same record simultaneously.
 */
export function detectVersionConflict(
  localBaseVersion: number,
  localRecord: Record<string, unknown>,
  remoteRecord: Record<string, unknown> | null
): ConflictDetectionResult {
  if (!remoteRecord) {
    return { hasConflict: false, changedFields: [], localVersion: localBaseVersion, remoteVersion: 0 };
  }
  const remoteVersion = typeof remoteRecord.version === 'number' ? remoteRecord.version : 1;
  if (remoteVersion <= localBaseVersion) {
    return { hasConflict: false, changedFields: [], localVersion: localBaseVersion, remoteVersion };
  }

  const ignoreKeys = new Set(['version', 'updatedAt', 'updatedBy']);
  const allKeys = new Set([...Object.keys(localRecord), ...Object.keys(remoteRecord)]);
  const changedFields: string[] = [];

  for (const key of allKeys) {
    if (ignoreKeys.has(key)) continue;
    if (canonicalStringify(localRecord[key]) !== canonicalStringify(remoteRecord[key])) {
      changedFields.push(key);
    }
  }

  return {
    hasConflict: changedFields.length > 0,
    changedFields,
    localVersion: localBaseVersion,
    remoteVersion,
  };
}

/**
 * Resolves a concurrency conflict between local and remote versions cleanly with zero silent corruption.
 */
export function resolveRecordConflict<T extends Record<string, unknown>>(
  localRecord: T,
  remoteRecord: T,
  strategy: ConflictResolutionStrategy,
  nowIso: string
): T {
  const remoteVer = typeof remoteRecord.version === 'number' ? remoteRecord.version : 1;
  const nextVersion = remoteVer + 1;

  if (strategy === 'accept-remote') {
    return { ...remoteRecord };
  }

  if (strategy === 'keep-local') {
    return {
      ...localRecord,
      version: nextVersion,
      updatedAt: nowIso,
    };
  }

  // Merge strategy: preserve remote baseline, overlay non-empty local edits, concatenate differing notes
  const merged: Record<string, unknown> = { ...remoteRecord };
  for (const [key, localVal] of Object.entries(localRecord)) {
    if (key === 'version' || key === 'updatedAt' || key === 'createdAt') continue;
    const remoteVal = remoteRecord[key];
    if (key === 'notes' && typeof localVal === 'string' && typeof remoteVal === 'string') {
      if (localVal.trim() && remoteVal.trim() && localVal.trim() !== remoteVal.trim()) {
        merged[key] = `${remoteVal.trim()} | Merged edit: ${localVal.trim()}`.slice(0, 500);
      } else {
        merged[key] = localVal.trim() || remoteVal.trim();
      }
    } else if (localVal !== undefined && localVal !== '' && canonicalStringify(localVal) !== canonicalStringify(remoteVal)) {
      merged[key] = localVal;
    }
  }

  merged.version = nextVersion;
  merged.updatedAt = nowIso;
  return merged as T;
}

/**
 * Enqueues a mutation into the offline outbox, coalescing redundant updates to the same entity cleanly.
 */
export function enqueueSyncMutation(queue: SyncQueueItem[], item: SyncQueueItem): SyncQueueItem[] {
  const existingIdx = queue.findIndex(
    (q) => q.tripId === item.tripId && q.entityType === item.entityType && q.entityId === item.entityId && q.status === 'pending'
  );

  if (existingIdx === -1) {
    return [...queue, item];
  }

  const prev = queue[existingIdx];
  const next = [...queue];

  // If created offline and then deleted offline before syncing, remove from queue completely!
  if (prev.action === 'create' && item.action === 'delete') {
    next.splice(existingIdx, 1);
    return next;
  }

  // Coalesce create + update -> single create with latest payload
  if (prev.action === 'create' && item.action === 'update') {
    next[existingIdx] = {
      ...prev,
      payload: item.payload,
      queuedAt: item.queuedAt,
    };
    return next;
  }

  // Coalesce update + update -> keep earliest baseVersion so conflict detection stays accurate
  next[existingIdx] = {
    ...item,
    baseVersion: prev.baseVersion,
  };
  return next;
}

/**
 * Creates a snapshot object with checksum and exact byte size.
 */
export function createLocalSnapshot(bundle: TripBundle, reason: string, nowIso = new Date().toISOString()): LocalBackupSnapshot {
  const serialized = canonicalStringify(bundle);
  return {
    id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tripId: bundle.trip.id,
    tripName: bundle.trip.name,
    reason,
    createdAt: nowIso,
    checksum: computeDeterministicChecksum(serialized),
    sizeBytes: serialized.length,
    bundle,
  };
}

/**
 * Safely persists JSON to localStorage with automatic pruning on QuotaExceededError.
 */
export function safeStorageWrite(key: string, value: unknown, fallbackPruneKeys: string[] = []): { ok: boolean; error?: string } {
  try {
    const serialized = JSON.stringify(value);
    window.localStorage.setItem(key, serialized);
    return { ok: true };
  } catch (err) {
    const classified = classifySyncError(err);
    if (classified.code === 'QUOTA_EXCEEDED' && fallbackPruneKeys.length > 0) {
      for (const pruneKey of fallbackPruneKeys) {
        try {
          const raw = window.localStorage.getItem(pruneKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 2) {
              window.localStorage.setItem(pruneKey, JSON.stringify(parsed.slice(0, 2)));
            }
          }
        } catch {
          window.localStorage.removeItem(pruneKey);
        }
      }
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
        return { ok: true };
      } catch (retryErr) {
        return {
          ok: false,
          error: `Browser storage full even after trimming older snapshots: ${retryErr instanceof Error ? retryErr.message : 'Quota exceeded'}`,
        };
      }
    }
    return { ok: false, error: classified.message };
  }
}

function escapeCsvCell(val: string | number | boolean): string {
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports expenses and simplified settlement plan as a spreadsheet-ready CSV string.
 */
export function generateTripCsvReport(bundle: TripBundle): string {
  const memberName = new Map(bundle.members.map((m) => [m.id, m.name]));
  const analytics = computeTripAnalytics(bundle.members, bundle.expenses, bundle.settlements, bundle.trip.startDate);
  const currency = bundle.trip.baseCurrency;

  const rows: string[] = [];
  rows.push(['Section', 'Date', 'Title / Transfer', 'Category', 'Paid By / From', 'Split Among / To', 'Type', 'Amount', 'Formatted'].map(escapeCsvCell).join(','));

  for (const exp of bundle.expenses) {
    const participants = exp.participantMemberIds.map((id) => memberName.get(id) || id).join('; ');
    rows.push(
      [
        'Expense',
        exp.date.slice(0, 10),
        exp.title,
        CATEGORY_META[exp.category]?.label || exp.category,
        memberName.get(exp.paidByMemberId) || exp.paidByMemberId,
        participants,
        exp.isFixedCost ? `Fixed (${exp.splitType})` : exp.splitType,
        (exp.amountCents / 100).toFixed(2),
        formatCents(exp.amountCents, currency),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const tr of analytics.settlements) {
    rows.push(
      [
        'Settlement',
        bundle.trip.endDate,
        `${tr.fromName} pays ${tr.toName}`,
        'Settlement',
        tr.fromName,
        tr.toName,
        'Minimised Transfer',
        (tr.amountCents / 100).toFixed(2),
        formatCents(tr.amountCents, currency),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return rows.join('\n');
}
