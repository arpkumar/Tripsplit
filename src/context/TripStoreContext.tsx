import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, testConnection } from '../firebase/config';
import {
  createCloudTrip,
  deleteCloudExpense,
  deleteCloudSettlement,
  joinCloudTripByCode,
  recordCloudSettlement,
  saveCloudExpense,
  saveCloudMember,
  saveCloudTripUpdate,
  subscribeTripBundle,
  subscribeUserTrips,
  syncCloudStopsBatch,
  syncUserProfile,
  VersionConflictError,
} from '../firebase/tripRepository';
import { createRajasthanDemoBundle } from '../data/demoTrip';
import type {
  CurrencyCode,
  LocalBackupSnapshot,
  SyncQueueItem,
  TravelMode,
  Trip,
  TripBundle,
  TripExpense,
  TripMember,
  TripRole,
  TripSettlement,
  TripStop,
} from '../types/trip';
import { insertStopAt, normalizeStopSequence, removeStopById, reorderStops, updateLegTravelMode } from '../utils/routeUtils';
import {
  classifySyncError,
  computeBackoffDelayMs,
  createBackupEnvelope,
  createLocalSnapshot,
  detectVersionConflict,
  enqueueSyncMutation,
  generateTripCsvReport,
  parseAndValidateBackupJson,
  resolveRecordConflict,
  safeStorageWrite,
  type BackupValidationResult,
  type ConflictResolutionStrategy,
} from '../utils/syncAndBackup';

const STORAGE_KEYS = {
  LOCAL_BUNDLES: 'tripsplit_local_bundles_v1',
  SYNC_QUEUE: 'tripsplit_sync_queue_v1',
  BACKUPS: 'tripsplit_backups_v1',
  ACTIVE_TRIP_ID: 'tripsplit_active_trip_v1',
} as const;

const AVATAR_PALETTE = ['#1d4ed8', '#0f766e', '#b45309', '#7c3aed', '#be185d', '#0369a1', '#15803d', '#475569'];

export interface AppNotification {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

interface TripStoreContextValue {
  // Auth & connectivity
  user: User | null;
  authReady: boolean;
  authLoading: boolean;
  browserOnline: boolean;
  simulateOffline: boolean;
  isEffectivelyOffline: boolean;
  firestoreReachable: boolean;
  setSimulateOffline: (val: boolean) => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;

  // Trips & active bundle
  trips: Trip[];
  activeTripId: string;
  activeBundle: TripBundle;
  loadingTrip: boolean;
  selectTrip: (tripId: string) => void;

  // Acting member & permissions
  actingMember: TripMember | null;
  isCurrentAdmin: boolean;
  canEditActiveTrip: boolean;
  setDemoActingMemberId: (memberId: string) => void;

  // Trip actions
  createTrip: (input: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
    budgetCents?: number;
    mode: 'cloud' | 'local';
  }) => Promise<string>;
  joinTripByCode: (code: string, memberName: string, joinedAt?: string) => Promise<void>;
  updateTripSettings: (patch: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
    budgetCents?: number;
  }) => Promise<void>;
  toggleTripClosed: (close: boolean) => Promise<void>;
  resetRajasthanDemo: () => void;

  // Member actions
  addMember: (input: { name: string; role: TripRole; joinedAt: string }) => Promise<void>;
  updateMember: (memberId: string, patch: Partial<Pick<TripMember, 'name' | 'role' | 'status' | 'joinedAt' | 'leftAt'>>) => Promise<void>;

  // Route stop actions
  insertStop: (
    insertIndex: number,
    input: {
      name: string;
      travelModeFromPrev: TravelMode;
      plannedArrival: string;
      plannedDeparture: string;
      durationLabel: string;
      notes: string;
    }
  ) => Promise<void>;
  updateStop: (
    stopId: string,
    patch: Partial<Pick<TripStop, 'name' | 'travelModeFromPrev' | 'plannedArrival' | 'plannedDeparture' | 'durationLabel' | 'notes'>>
  ) => Promise<void>;
  changeLegMode: (stopId: string, mode: TravelMode) => Promise<void>;
  moveStop: (fromIndex: number, toIndex: number) => Promise<void>;
  deleteStop: (stopId: string) => Promise<void>;

  // Expense & settlement actions
  saveExpense: (expense: Omit<TripExpense, 'id' | 'tripId' | 'createdBy' | 'version' | 'createdAt' | 'updatedAt'>, editingId?: string) => Promise<void>;
  deleteExpense: (expenseId: string) => Promise<void>;
  markSettlementPaid: (fromMemberId: string, toMemberId: string, amountCents: number) => Promise<void>;
  undoSettlement: (settlementId: string) => Promise<void>;

  // Offline sync queue, conflict handling & backups
  syncQueue: SyncQueueItem[];
  isSyncing: boolean;
  lastSyncedAt: string | null;
  flushSyncQueue: () => Promise<void>;
  retrySyncItem: (itemId: string) => Promise<void>;
  discardSyncItem: (itemId: string) => void;
  resolveConflictItem: (itemId: string, strategy: ConflictResolutionStrategy) => Promise<void>;
  simulateConcurrentConflict: () => void;

  backups: LocalBackupSnapshot[];
  createManualBackup: (reason?: string) => void;
  restoreBackupSnapshot: (snapshotId: string) => Promise<void>;
  deleteBackupSnapshot: (snapshotId: string) => void;
  exportActiveTripJson: () => string;
  exportActiveTripCsv: () => string;
  validateImportJson: (raw: string) => BackupValidationResult;
  importBackupBundle: (bundle: TripBundle, mode: 'new' | 'overwrite') => Promise<void>;

  // Notifications
  notifications: AppNotification[];
  notify: (tone: AppNotification['tone'], message: string) => void;
  dismissNotification: (id: string) => void;
}

const TripStoreContext = createContext<TripStoreContextValue | null>(null);

function loadInitialLocalBundles(): Record<string, TripBundle> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.LOCAL_BUNDLES);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, TripBundle>;
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fall back to fresh demo bundle
  }
  const demo = createRajasthanDemoBundle();
  return { [demo.trip.id]: demo };
}

function loadInitialQueue(): SyncQueueItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.SYNC_QUEUE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore corrupt cache
  }
  return [];
}

function loadInitialBackups(): LocalBackupSnapshot[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.BACKUPS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore corrupt cache
  }
  const demo = createRajasthanDemoBundle();
  return [createLocalSnapshot(demo, 'Initial Rajasthan Demo Baseline', demo.trip.updatedAt)];
}

function generateJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function TripStoreProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [simulateOffline, setSimulateOfflineState] = useState(false);
  const [firestoreReachable, setFirestoreReachable] = useState(true);

  const [localBundles, setLocalBundles] = useState<Record<string, TripBundle>>(loadInitialLocalBundles);
  const [cloudTrips, setCloudTrips] = useState<Trip[]>([]);
  const [cloudBundles, setCloudBundles] = useState<Record<string, TripBundle>>({});
  const [activeTripId, setActiveTripId] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEYS.ACTIVE_TRIP_ID);
      if (saved) return saved;
    } catch {
      // ignore
    }
    return 'demo-rajasthan-2026';
  });
  const [loadingTrip, setLoadingTrip] = useState(false);
  const [demoActingMemberId, setDemoActingMemberId] = useState<string>('mem-aman');

  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>(loadInitialQueue);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => new Date().toISOString());
  const [backups, setBackups] = useState<LocalBackupSnapshot[]>(loadInitialBackups);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const isEffectivelyOffline = !browserOnline || simulateOffline;
  const syncQueueRef = useRef(syncQueue);
  syncQueueRef.current = syncQueue;

  const notify = useCallback((tone: AppNotification['tone'], message: string) => {
    const id = makeId('ntf');
    setNotifications([{ id, tone, message }]);
    window.setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, 3800);
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  // Persist local bundles, sync queue, backups, and active trip ID with quota protection
  useEffect(() => {
    const res = safeStorageWrite(STORAGE_KEYS.LOCAL_BUNDLES, localBundles, [STORAGE_KEYS.BACKUPS]);
    if (!res.ok && res.error) notify('error', res.error);
  }, [localBundles, notify]);

  useEffect(() => {
    const res = safeStorageWrite(STORAGE_KEYS.SYNC_QUEUE, syncQueue, [STORAGE_KEYS.BACKUPS]);
    if (!res.ok && res.error) notify('error', res.error);
  }, [syncQueue, notify]);

  useEffect(() => {
    safeStorageWrite(STORAGE_KEYS.BACKUPS, backups.slice(0, 15));
  }, [backups]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_TRIP_ID, activeTripId);
    } catch {
      // ignore
    }
  }, [activeTripId]);

  // Network listeners + Firestore startup connectivity test
  useEffect(() => {
    testConnection().then((res) => {
      setFirestoreReachable(res.reachable);
    });

    const onOnline = () => {
      setBrowserOnline(true);
      notify('info', 'Network connection restored.');
    };
    const onOffline = () => {
      setBrowserOnline(false);
      notify('warning', 'You are offline. Edits are saved locally and queued for sync.');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [notify]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await syncUserProfile();
        } catch (err) {
          const classified = classifySyncError(err);
          notify('warning', `Signed in, profile sync deferred: ${classified.message}`);
        }
      } else {
        setCloudTrips([]);
      }
    });
    return unsub;
  }, [notify]);

  // Subscribe to user's cloud trips when authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = subscribeUserTrips(
      user.uid,
      (tripsList) => {
        setCloudTrips(tripsList);
      },
      (err) => {
        const classified = classifySyncError(err);
        notify('error', classified.message);
      }
    );
    return unsub;
  }, [authReady, user, notify]);

  // Subscribe to active cloud trip bundle if activeTripId is a cloud trip
  const isCloudTripActive = useMemo(() => cloudTrips.some((t) => t.id === activeTripId), [cloudTrips, activeTripId]);

  useEffect(() => {
    if (!authReady || !user || !isCloudTripActive) return;
    setLoadingTrip(true);
    const unsub = subscribeTripBundle(
      activeTripId,
      (partial) => {
        setLoadingTrip(false);
        setLastSyncedAt(new Date().toISOString());
        setCloudBundles((prev) => {
          const base = prev[activeTripId] || localBundles[activeTripId] || createRajasthanDemoBundle();
          const merged: TripBundle = {
            trip: partial.trip || base.trip,
            members: partial.members || base.members,
            stops: partial.stops ? normalizeStopSequence(partial.stops) : base.stops,
            expenses: partial.expenses || base.expenses,
            settlements: partial.settlements || base.settlements,
          };
          // Cache cloud bundle locally for instant offline resilience
          setLocalBundles((lb) => ({ ...lb, [activeTripId]: merged }));
          return { ...prev, [activeTripId]: merged };
        });
      },
      (err) => {
        setLoadingTrip(false);
        const classified = classifySyncError(err);
        notify('error', classified.message);
      }
    );
    return unsub;
  }, [authReady, user, isCloudTripActive, activeTripId, notify]);

  // Combined trip list (cloud + local/demo)
  const trips = useMemo(() => {
    const map = new Map<string, Trip>();
    Object.values(localBundles).forEach((b) => map.set(b.trip.id, b.trip));
    cloudTrips.forEach((t) => map.set(t.id, t));
    return Array.from(map.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [localBundles, cloudTrips]);

  const activeBundle = useMemo<TripBundle>(() => {
    if (isCloudTripActive && cloudBundles[activeTripId]) {
      return cloudBundles[activeTripId];
    }
    if (localBundles[activeTripId]) {
      return localBundles[activeTripId];
    }
    const first = Object.values(localBundles)[0];
    return first || createRajasthanDemoBundle();
  }, [isCloudTripActive, cloudBundles, localBundles, activeTripId]);

  // Ensure activeTripId stays valid
  useEffect(() => {
    if (!localBundles[activeTripId] && !cloudTrips.some((t) => t.id === activeTripId)) {
      const firstId = Object.keys(localBundles)[0] || cloudTrips[0]?.id;
      if (firstId) setActiveTripId(firstId);
    }
  }, [activeTripId, localBundles, cloudTrips]);

  // Determine acting member & role
  const actingMember = useMemo<TripMember | null>(() => {
    if (activeBundle.trip.storageMode === 'cloud' && user) {
      return activeBundle.members.find((m) => m.userId === user.uid) || activeBundle.members[0] || null;
    }
    return (
      activeBundle.members.find((m) => m.id === demoActingMemberId) ||
      activeBundle.members.find((m) => m.role === 'admin') ||
      activeBundle.members[0] ||
      null
    );
  }, [activeBundle, user, demoActingMemberId]);

  const isCurrentAdmin = useMemo(() => {
    if (!actingMember) return false;
    if (activeBundle.trip.storageMode === 'cloud' && user) {
      return activeBundle.trip.adminIds.includes(user.uid) || actingMember.role === 'admin';
    }
    return actingMember.role === 'admin';
  }, [actingMember, activeBundle.trip, user]);

  const canEditActiveTrip = activeBundle.trip.status === 'active' || isCurrentAdmin;

  const autoSnapshot = useCallback((bundle: TripBundle, reason: string) => {
    const snap = createLocalSnapshot(bundle, reason);
    setBackups((prev) => [snap, ...prev].slice(0, 15));
  }, []);

  const updateActiveBundleLocal = useCallback(
    (updater: (prev: TripBundle) => TripBundle) => {
      const targetId = activeBundle.trip.id;
      setLocalBundles((prev) => {
        const current = prev[targetId] || activeBundle;
        const next = updater(current);
        return { ...prev, [targetId]: next };
      });
      if (isCloudTripActive) {
        setCloudBundles((prev) => {
          const current = prev[targetId] || activeBundle;
          const next = updater(current);
          return { ...prev, [targetId]: next };
        });
      }
    },
    [activeBundle, isCloudTripActive]
  );

  const enqueueMutation = useCallback(
    (
      item: Omit<SyncQueueItem, 'id' | 'queuedAt' | 'retryCount' | 'nextRetryAt' | 'status'> & {
        status?: SyncQueueItem['status'];
      }
    ) => {
      const nextItem: SyncQueueItem = {
        ...item,
        id: makeId('sync'),
        queuedAt: new Date().toISOString(),
        retryCount: 0,
        nextRetryAt: null,
        status: item.status || 'pending',
      };
      setSyncQueue((prev) => enqueueSyncMutation(prev, nextItem));
    },
    []
  );

  const executeSingleQueueItem = useCallback(
    async (
      item: SyncQueueItem
    ): Promise<{
      status: 'synced' | 'conflict' | 'failed';
      error?: string;
      errorCode?: SyncQueueItem['errorCode'];
      remoteSnapshot?: Record<string, unknown>;
    }> => {
      const isCloud = cloudTrips.some((t) => t.id === item.tripId) && Boolean(user);

      // In local/demo mode, flush simulates server persistence cleanly after checking for synthetic conflicts
      if (!isCloud) {
        if (item.status === 'conflict') {
          return { status: 'conflict', error: item.lastError, errorCode: 'VERSION_CONFLICT', remoteSnapshot: item.remoteSnapshot };
        }
        return { status: 'synced' };
      }

      try {
        if (item.entityType === 'trip' && item.action === 'update') {
          await saveCloudTripUpdate(item.payload as unknown as Trip, item.baseVersion);
        } else if (item.entityType === 'member') {
          await saveCloudMember(item.payload as unknown as TripMember, item.action === 'create', item.baseVersion);
        } else if (item.entityType === 'stop' || item.action === 'reorder_stops') {
          const payload = item.payload as { stops: TripStop[]; deletedStopIds?: string[] };
          await syncCloudStopsBatch(item.tripId, payload.stops, payload.deletedStopIds || []);
        } else if (item.entityType === 'expense') {
          if (item.action === 'delete') {
            await deleteCloudExpense(item.tripId, item.entityId);
          } else {
            await saveCloudExpense(item.payload as unknown as TripExpense, item.action === 'create', item.baseVersion);
          }
        } else if (item.entityType === 'settlement') {
          if (item.action === 'delete') {
            await deleteCloudSettlement(item.tripId, item.entityId);
          } else if (item.action === 'create') {
            await recordCloudSettlement(item.payload as unknown as TripSettlement);
          }
        }
        return { status: 'synced' };
      } catch (err) {
        if (err instanceof VersionConflictError) {
          return {
            status: 'conflict',
            error: err.message,
            errorCode: 'VERSION_CONFLICT',
            remoteSnapshot: err.remoteSnapshot,
          };
        }
        const classified = classifySyncError(err);
        if (classified.code === 'VERSION_CONFLICT') {
          return { status: 'conflict', error: classified.message, errorCode: 'VERSION_CONFLICT' };
        }
        return { status: 'failed', error: classified.message, errorCode: classified.code };
      }
    },
    [cloudTrips, user]
  );

  const flushSyncQueue = useCallback(async () => {
    if (isEffectivelyOffline) {
      notify('warning', 'Still offline — queued mutations will sync automatically once connected.');
      return;
    }
    const items = syncQueueRef.current.filter((q) => q.status === 'pending' || q.status === 'failed');
    if (items.length === 0) return;

    setIsSyncing(true);
    let syncedCount = 0;
    let failedCount = 0;
    let conflictCount = 0;

    for (const item of items) {
      const res = await executeSingleQueueItem(item);
      if (res.status === 'synced') {
        syncedCount += 1;
        setSyncQueue((prev) => prev.filter((q) => q.id !== item.id));
      } else if (res.status === 'conflict') {
        conflictCount += 1;
        setSyncQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'conflict',
                  lastError: res.error,
                  errorCode: 'VERSION_CONFLICT',
                  remoteSnapshot: res.remoteSnapshot || q.remoteSnapshot,
                }
              : q
          )
        );
      } else {
        failedCount += 1;
        const nextRetry = item.retryCount + 1;
        const delay = computeBackoffDelayMs(nextRetry);
        setSyncQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'failed',
                  retryCount: nextRetry,
                  nextRetryAt: new Date(Date.now() + delay).toISOString(),
                  lastError: res.error,
                  errorCode: res.errorCode,
                }
              : q
          )
        );
      }
    }

    setIsSyncing(false);
    if (syncedCount > 0) {
      setLastSyncedAt(new Date().toISOString());
      notify('success', `Synced ${syncedCount} queued ${syncedCount === 1 ? 'change' : 'changes'} cleanly.`);
    }
    if (conflictCount > 0) {
      notify('warning', `${conflictCount} concurrent edit conflict requires your review in Sync & Backups.`);
    }
    if (failedCount > 0) {
      notify('error', `${failedCount} change failed to sync. Check Sync & Backups for recovery actions.`);
    }
  }, [executeSingleQueueItem, isEffectivelyOffline, notify]);

  const setSimulateOffline = useCallback(
    (val: boolean) => {
      setSimulateOfflineState(val);
      if (val) {
        notify('warning', 'Offline simulation active. Changes will queue locally without data loss.');
      } else {
        notify('info', 'Back online. Ready to flush queued changes.');
      }
    },
    [notify]
  );

  // Auto-flush queue when transitioning from offline -> online
  const prevOfflineRef = useRef(isEffectivelyOffline);
  useEffect(() => {
    if (prevOfflineRef.current && !isEffectivelyOffline && syncQueueRef.current.some((q) => q.status === 'pending')) {
      void flushSyncQueue();
    }
    prevOfflineRef.current = isEffectivelyOffline;
  }, [isEffectivelyOffline, flushSyncQueue]);

  // --- Auth actions ---
  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      notify('success', 'Signed in with Google. Cloud multi-user sync is enabled.');
    } catch (err) {
      const classified = classifySyncError(err);
      notify('error', `Google sign-in failed: ${classified.message}`);
    } finally {
      setAuthLoading(false);
    }
  }, [notify]);

  const signOutUser = useCallback(async () => {
    try {
      await signOut(auth);
      notify('info', 'Signed out. Demo and local trips remain available offline.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Sign-out failed.');
    }
  }, [notify]);

  // --- Trip Actions ---
  const createTrip = useCallback(
    async (input: {
      name: string;
      origin: string;
      destination: string;
      startDate: string;
      endDate: string;
      baseCurrency: CurrencyCode;
      budgetCents?: number;
      mode: 'cloud' | 'local';
    }): Promise<string> => {
      const nowIso = new Date().toISOString();
      const tripId = makeId('trip');
      const joinCode = generateJoinCode();
      const useCloud = input.mode === 'cloud' && Boolean(user);
      const creatorUid = useCloud && user ? user.uid : 'local-admin';
      const creatorName = useCloud && user ? user.displayName || 'Trip Admin' : 'You (Admin)';
      const creatorMemberId = makeId('mem');

      const trip: Trip = {
        id: tripId,
        name: input.name.trim(),
        origin: input.origin.trim(),
        destination: input.destination.trim(),
        startDate: input.startDate,
        endDate: input.endDate,
        baseCurrency: input.baseCurrency,
        budgetCents: input.budgetCents && input.budgetCents > 0 ? input.budgetCents : undefined,
        joinCode,
        status: 'active',
        createdBy: creatorUid,
        adminIds: [creatorUid],
        memberUids: [creatorUid],
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        storageMode: useCloud ? 'cloud' : 'demo',
      };

      const members: TripMember[] = [
        {
          id: creatorMemberId,
          tripId,
          userId: creatorUid,
          name: creatorName,
          role: 'admin',
          status: 'active',
          joinedAt: `${input.startDate}T08:00`,
          avatarColor: AVATAR_PALETTE[0],
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ];

      const stops: TripStop[] = [
        {
          id: makeId('stop'),
          tripId,
          name: input.origin.trim(),
          orderIndex: 0,
          travelModeFromPrev: 'none',
          plannedArrival: `${input.startDate}T08:00`,
          plannedDeparture: `${input.startDate}T09:00`,
          durationLabel: 'Origin',
          notes: 'Trip starting point.',
          estimatedTravelMinutes: 0,
          version: 1,
          updatedBy: creatorUid,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: makeId('stop'),
          tripId,
          name: input.destination.trim(),
          orderIndex: 1,
          travelModeFromPrev: 'train',
          plannedArrival: `${input.endDate}T12:00`,
          plannedDeparture: `${input.endDate}T18:00`,
          durationLabel: 'Destination',
          notes: 'Final destination.',
          estimatedTravelMinutes: 240,
          version: 1,
          updatedBy: creatorUid,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ];

      const bundle: TripBundle = { trip, members, stops, expenses: [], settlements: [] };

      setLocalBundles((prev) => ({ ...prev, [tripId]: bundle }));
      setActiveTripId(tripId);
      setDemoActingMemberId(creatorMemberId);
      autoSnapshot(bundle, `Created trip "${trip.name}"`);

      if (useCloud) {
        if (isEffectivelyOffline) {
          enqueueMutation({
            tripId,
            entityType: 'trip',
            entityId: tripId,
            action: 'create',
            payload: bundle as unknown as Record<string, unknown>,
            baseVersion: 0,
          });
          notify('warning', `Trip "${trip.name}" created locally and queued for cloud sync.`);
        } else {
          try {
            await createCloudTrip(bundle);
            notify('success', `Cloud trip "${trip.name}" created! Share join code ${joinCode}.`);
          } catch (err) {
            const classified = classifySyncError(err);
            notify('error', `Cloud save failed (${classified.code}): kept locally. ${classified.message}`);
          }
        }
      } else {
        notify('success', `Trip "${trip.name}" created with join code ${joinCode}.`);
      }

      return tripId;
    },
    [user, isEffectivelyOffline, autoSnapshot, enqueueMutation, notify]
  );

  const joinTripByCode = useCallback(
    async (codeRaw: string, memberName: string, joinedAtInput?: string) => {
      const code = codeRaw.trim().toUpperCase();
      if (!code) throw new Error('Enter a valid join code.');

      // First check local / demo trips
      const localMatch = Object.values(localBundles).find((b) => b.trip.joinCode.toUpperCase() === code);
      if (localMatch && localMatch.trip.storageMode !== 'cloud') {
        if (localMatch.trip.status === 'closed') {
          throw new Error('This trip is closed and no longer accepts new members.');
        }
        const nowIso = new Date().toISOString();
        const joinedAt = joinedAtInput || nowIso.slice(0, 16);
        const newMember: TripMember = {
          id: makeId('mem'),
          tripId: localMatch.trip.id,
          userId: makeId('usr'),
          name: memberName.trim() || 'New Traveler',
          role: 'member',
          status: 'active',
          joinedAt,
          avatarColor: AVATAR_PALETTE[localMatch.members.length % AVATAR_PALETTE.length],
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setLocalBundles((prev) => ({
          ...prev,
          [localMatch.trip.id]: {
            ...localMatch,
            trip: {
              ...localMatch.trip,
              memberUids: [...localMatch.trip.memberUids, newMember.id],
              version: localMatch.trip.version + 1,
              updatedAt: nowIso,
            },
            members: [...localMatch.members, newMember],
          },
        }));
        setActiveTripId(localMatch.trip.id);
        setDemoActingMemberId(newMember.id);
        notify('success', `${newMember.name} joined "${localMatch.trip.name}" on ${joinedAt.slice(0, 10)}. Earlier expenses remain excluded by default.`);
        return;
      }

      if (!user) {
        throw new Error(`Join code "${code}" was not found locally. Sign in with Google to join a cloud-synced trip, or use demo code RAJ2026X.`);
      }
      if (isEffectivelyOffline) {
        throw new Error('Joining a cloud trip requires an active internet connection.');
      }

      const joined = await joinCloudTripByCode(code, memberName);
      setActiveTripId(joined.tripId);
      notify('success', `Joined "${joined.tripName}"! Your join timestamp has been recorded.`);
    },
    [localBundles, user, isEffectivelyOffline, notify]
  );

  const updateTripSettings = useCallback(
    async (patch: {
      name: string;
      origin: string;
      destination: string;
      startDate: string;
      endDate: string;
      baseCurrency: CurrencyCode;
      budgetCents?: number;
    }) => {
      if (!isCurrentAdmin) {
        notify('error', 'Only a Trip Admin can edit trip settings.');
        return;
      }
      if (activeBundle.trip.status === 'closed') {
        notify('error', 'Trip is closed. Reopen the trip to modify trip settings.');
        return;
      }
      const nowIso = new Date().toISOString();
      const baseVersion = activeBundle.trip.version;
      const updatedTrip: Trip = {
        ...activeBundle.trip,
        name: patch.name.trim(),
        origin: patch.origin.trim(),
        destination: patch.destination.trim(),
        startDate: patch.startDate,
        endDate: patch.endDate,
        baseCurrency: patch.baseCurrency,
        budgetCents: patch.budgetCents && patch.budgetCents > 0 ? patch.budgetCents : undefined,
        version: baseVersion + 1,
        updatedAt: nowIso,
      };

      updateActiveBundleLocal((prev) => {
        const nextStops = prev.stops.map((stop, idx) => {
          if (idx === 0 && stop.name !== updatedTrip.origin) {
            return { ...stop, name: updatedTrip.origin, version: stop.version + 1, updatedAt: nowIso };
          }
          if (idx === prev.stops.length - 1 && prev.stops.length >= 2 && stop.name !== updatedTrip.destination) {
            return { ...stop, name: updatedTrip.destination, version: stop.version + 1, updatedAt: nowIso };
          }
          return stop;
        });
        return { ...prev, trip: updatedTrip, stops: nextStops };
      });

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: updatedTrip.id,
          entityType: 'trip',
          entityId: updatedTrip.id,
          action: 'update',
          payload: updatedTrip as unknown as Record<string, unknown>,
          baseVersion,
        });
        notify('warning', 'Trip settings saved offline (queued for sync).');
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await saveCloudTripUpdate(updatedTrip, baseVersion);
          setLastSyncedAt(nowIso);
        } catch (err) {
          const isConflict = err instanceof VersionConflictError;
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: updatedTrip.id,
            entityType: 'trip',
            entityId: updatedTrip.id,
            action: 'update',
            payload: updatedTrip as unknown as Record<string, unknown>,
            baseVersion,
            status: isConflict ? 'conflict' : 'failed',
            lastError: classified.message,
            errorCode: classified.code,
            remoteSnapshot: isConflict ? err.remoteSnapshot : undefined,
          });
          notify(isConflict ? 'warning' : 'error', classified.message);
          return;
        }
      }
      notify('success', `Updated trip settings for "${updatedTrip.name}".`);
    },
    [isCurrentAdmin, activeBundle, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, user, notify]
  );

  const toggleTripClosed = useCallback(
    async (close: boolean) => {
      if (!isCurrentAdmin) {
        notify('error', 'Only a Trip Admin can close or reopen a trip.');
        return;
      }
      const nowIso = new Date().toISOString();
      autoSnapshot(activeBundle, close ? 'Pre-close Trip Snapshot' : 'Pre-reopen Trip Snapshot');

      const baseVersion = activeBundle.trip.version;
      const updatedTrip: Trip = {
        ...activeBundle.trip,
        status: close ? 'closed' : 'active',
        closedAt: close ? nowIso : undefined,
        version: baseVersion + 1,
        updatedAt: nowIso,
      };

      updateActiveBundleLocal((prev) => ({ ...prev, trip: updatedTrip }));

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: updatedTrip.id,
          entityType: 'trip',
          entityId: updatedTrip.id,
          action: 'update',
          payload: updatedTrip as unknown as Record<string, unknown>,
          baseVersion,
        });
        notify('warning', close ? 'Trip closed locally (queued for sync).' : 'Trip reopened locally (queued for sync).');
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await saveCloudTripUpdate(updatedTrip, baseVersion);
          setLastSyncedAt(nowIso);
        } catch (err) {
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: updatedTrip.id,
            entityType: 'trip',
            entityId: updatedTrip.id,
            action: 'update',
            payload: updatedTrip as unknown as Record<string, unknown>,
            baseVersion,
          });
          notify('error', classified.message);
          return;
        }
      }
      notify('success', close ? 'Trip closed. Final settlement report is ready.' : 'Trip reopened for edits.');
    },
    [isCurrentAdmin, activeBundle, autoSnapshot, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, user, notify]
  );

  const resetRajasthanDemo = useCallback(() => {
    const fresh = createRajasthanDemoBundle();
    autoSnapshot(activeBundle, 'Backup before resetting Rajasthan Demo');
    setLocalBundles((prev) => ({ ...prev, [fresh.trip.id]: fresh }));
    setActiveTripId(fresh.trip.id);
    setDemoActingMemberId('mem-aman');
    notify('info', 'Rajasthan Winter Circuit demo reset to original Day 1–6 scenario.');
  }, [activeBundle, autoSnapshot, notify]);

  // --- Member Actions ---
  const addMember = useCallback(
    async (input: { name: string; role: TripRole; joinedAt: string }) => {
      if (!isCurrentAdmin) {
        notify('error', 'Only a Trip Admin can add members directly. Regular members can share the join code.');
        return;
      }
      const nowIso = new Date().toISOString();
      const newMember: TripMember = {
        id: makeId('mem'),
        tripId: activeBundle.trip.id,
        userId: '',
        name: input.name.trim(),
        role: input.role,
        status: 'active',
        joinedAt: input.joinedAt,
        avatarColor: AVATAR_PALETTE[activeBundle.members.length % AVATAR_PALETTE.length],
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      updateActiveBundleLocal((prev) => ({
        ...prev,
        members: [...prev.members, newMember],
      }));

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: activeBundle.trip.id,
          entityType: 'member',
          entityId: newMember.id,
          action: 'create',
          payload: newMember as unknown as Record<string, unknown>,
          baseVersion: 0,
        });
        notify('warning', `${newMember.name} added offline (queued for sync).`);
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await saveCloudMember(newMember, true, 0);
          setLastSyncedAt(nowIso);
        } catch (err) {
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: activeBundle.trip.id,
            entityType: 'member',
            entityId: newMember.id,
            action: 'create',
            payload: newMember as unknown as Record<string, unknown>,
            baseVersion: 0,
          });
          notify('error', classified.message);
          return;
        }
      }
      notify('success', `${newMember.name} added (joined ${input.joinedAt.slice(0, 10)}).`);
    },
    [isCurrentAdmin, activeBundle, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, user, notify]
  );

  const updateMember = useCallback(
    async (memberId: string, patch: Partial<Pick<TripMember, 'name' | 'role' | 'status' | 'joinedAt' | 'leftAt'>>) => {
      const target = activeBundle.members.find((m) => m.id === memberId);
      if (!target) return;
      const isSelf = actingMember?.id === memberId;
      if (!isCurrentAdmin && !isSelf) {
        notify('error', 'Only a Trip Admin can modify other members.');
        return;
      }
      if (!isCurrentAdmin && (patch.role !== undefined || patch.joinedAt !== undefined)) {
        notify('error', 'Only a Trip Admin can change roles or join dates.');
        return;
      }

      const effectiveJoinedAt = patch.joinedAt ?? target.joinedAt;
      const effectiveLeftAt =
        patch.status === 'active' ? undefined : patch.leftAt !== undefined ? patch.leftAt : target.leftAt;

      if (patch.status === 'left' && effectiveLeftAt) {
        const joinDay = effectiveJoinedAt.slice(0, 10);
        const leaveDay = effectiveLeftAt.slice(0, 10);
        if (leaveDay < joinDay) {
          notify('error', `Exit date (${leaveDay}) cannot be earlier than ${target.name}'s join date (${joinDay}).`);
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const baseVersion = target.version;
      const updated: TripMember = {
        ...target,
        ...patch,
        leftAt: effectiveLeftAt,
        version: baseVersion + 1,
        updatedAt: nowIso,
      };

      updateActiveBundleLocal((prev) => ({
        ...prev,
        members: prev.members.map((m) => (m.id === memberId ? updated : m)),
      }));

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: activeBundle.trip.id,
          entityType: 'member',
          entityId: updated.id,
          action: 'update',
          payload: updated as unknown as Record<string, unknown>,
          baseVersion,
        });
        notify('warning', `Updated ${updated.name} offline (queued for sync).`);
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await saveCloudMember(updated, false, baseVersion);
          setLastSyncedAt(nowIso);
        } catch (err) {
          const isConflict = err instanceof VersionConflictError;
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: activeBundle.trip.id,
            entityType: 'member',
            entityId: updated.id,
            action: 'update',
            payload: updated as unknown as Record<string, unknown>,
            baseVersion,
            status: isConflict ? 'conflict' : 'failed',
            lastError: classified.message,
            errorCode: classified.code,
            remoteSnapshot: isConflict ? err.remoteSnapshot : undefined,
          });
          notify(isConflict ? 'warning' : 'error', classified.message);
          return;
        }
      }

      if (patch.status === 'left') {
        const leaveDay = updated.leftAt?.slice(0, 10) || '';
        const postExitExpenses = leaveDay
          ? activeBundle.expenses.filter(
              (exp) => exp.date.slice(0, 10) > leaveDay && exp.participantMemberIds.includes(memberId)
            )
          : [];
        if (postExitExpenses.length > 0) {
          notify(
            'warning',
            `${updated.name} marked left from ${leaveDay}. Note: ${postExitExpenses.length} existing ${postExitExpenses.length === 1 ? 'expense' : 'expenses'} after that date still include them—edit in Expenses if needed.`
          );
        } else {
          notify('info', `${updated.name} marked left from ${leaveDay || 'today'}. Later expenses will exclude them automatically.`);
        }
      } else {
        notify('success', `Updated ${updated.name}.`);
      }
    },
    [activeBundle, actingMember, isCurrentAdmin, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, user, notify]
  );

  // --- Route Stop Actions ---
  const persistStopsChange = useCallback(
    async (nextStops: TripStop[], deletedStopIds: string[], successMsg: string) => {
      const nowIso = new Date().toISOString();
      const firstStopName = nextStops[0]?.name;
      const lastStopName = nextStops[nextStops.length - 1]?.name;
      updateActiveBundleLocal((prev) => ({
        ...prev,
        trip:
          firstStopName && lastStopName
            ? {
                ...prev.trip,
                origin: firstStopName,
                destination: lastStopName,
                updatedAt: nowIso,
              }
            : prev.trip,
        stops: nextStops,
      }));

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: activeBundle.trip.id,
          entityType: 'stop',
          entityId: 'route-sequence',
          action: 'reorder_stops',
          payload: { stops: nextStops, deletedStopIds },
          baseVersion: activeBundle.trip.version,
        });
        notify('warning', `${successMsg} (saved offline & queued for sync).`);
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await syncCloudStopsBatch(activeBundle.trip.id, nextStops, deletedStopIds);
          setLastSyncedAt(nowIso);
        } catch (err) {
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: activeBundle.trip.id,
            entityType: 'stop',
            entityId: 'route-sequence',
            action: 'reorder_stops',
            payload: { stops: nextStops, deletedStopIds },
            baseVersion: activeBundle.trip.version,
          });
          notify('error', classified.message);
          return;
        }
      }
      notify('success', successMsg);
    },
    [activeBundle, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, user, notify]
  );

  const insertStop = useCallback(
    async (
      insertIndex: number,
      input: {
        name: string;
        travelModeFromPrev: TravelMode;
        plannedArrival: string;
        plannedDeparture: string;
        durationLabel: string;
        notes: string;
      }
    ) => {
      if (!canEditActiveTrip) {
        notify('error', 'Trip is closed. Reopen as Admin to edit the route.');
        return;
      }
      const nowIso = new Date().toISOString();
      const updatedBy = actingMember?.id || user?.uid || 'member';
      const nextStops = insertStopAt(
        activeBundle.stops,
        insertIndex,
        {
          id: makeId('stop'),
          tripId: activeBundle.trip.id,
          name: input.name.trim(),
          travelModeFromPrev: input.travelModeFromPrev,
          plannedArrival: input.plannedArrival,
          plannedDeparture: input.plannedDeparture,
          durationLabel: input.durationLabel.trim(),
          notes: input.notes.trim(),
          estimatedTravelMinutes: 0,
          updatedBy,
        },
        nowIso
      );
      await persistStopsChange(nextStops, [], `Added stop "${input.name.trim()}" to route`);
    },
    [canEditActiveTrip, actingMember, user, activeBundle, persistStopsChange, notify]
  );

  const updateStop = useCallback(
    async (
      stopId: string,
      patch: Partial<Pick<TripStop, 'name' | 'travelModeFromPrev' | 'plannedArrival' | 'plannedDeparture' | 'durationLabel' | 'notes'>>
    ) => {
      if (!canEditActiveTrip) {
        notify('error', 'Trip is closed. Reopen as Admin to edit stops.');
        return;
      }
      const nowIso = new Date().toISOString();
      const updatedBy = actingMember?.id || user?.uid || 'member';
      const nextStops = normalizeStopSequence(
        activeBundle.stops.map((s) =>
          s.id === stopId
            ? {
                ...s,
                ...patch,
                version: s.version + 1,
                updatedBy,
                updatedAt: nowIso,
              }
            : s
        )
      );
      await persistStopsChange(nextStops, [], 'Updated stop details');
    },
    [canEditActiveTrip, actingMember, user, activeBundle.stops, persistStopsChange, notify]
  );

  const changeLegMode = useCallback(
    async (stopId: string, mode: TravelMode) => {
      if (!canEditActiveTrip) {
        notify('error', 'Trip is closed. Reopen as Admin to change travel modes.');
        return;
      }
      const nowIso = new Date().toISOString();
      const updatedBy = actingMember?.id || user?.uid || 'member';
      const nextStops = updateLegTravelMode(activeBundle.stops, stopId, mode, updatedBy, nowIso);
      await persistStopsChange(nextStops, [], 'Updated travel mode');
    },
    [canEditActiveTrip, actingMember, user, activeBundle.stops, persistStopsChange, notify]
  );

  const moveStop = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (!canEditActiveTrip) {
        notify('error', 'Trip is closed. Reopen as Admin to reorder stops.');
        return;
      }
      const nowIso = new Date().toISOString();
      const updatedBy = actingMember?.id || user?.uid || 'member';
      const nextStops = reorderStops(activeBundle.stops, fromIndex, toIndex, updatedBy, nowIso);
      await persistStopsChange(nextStops, [], 'Reordered route stops');
    },
    [canEditActiveTrip, actingMember, user, activeBundle.stops, persistStopsChange, notify]
  );

  const deleteStop = useCallback(
    async (stopId: string) => {
      if (!canEditActiveTrip) {
        notify('error', 'Trip is closed. Reopen as Admin to remove stops.');
        return;
      }
      if (activeBundle.stops.length <= 2) {
        notify('warning', 'A trip route requires at least an origin and a destination stop.');
        return;
      }
      autoSnapshot(activeBundle, 'Auto-backup before deleting route stop');
      const nowIso = new Date().toISOString();
      const updatedBy = actingMember?.id || user?.uid || 'member';
      const nextStops = removeStopById(activeBundle.stops, stopId, updatedBy, nowIso);
      // Clean up any dangling stopId references on existing expenses linked to the removed stop
      updateActiveBundleLocal((prev) => ({
        ...prev,
        expenses: prev.expenses.map((exp) => (exp.stopId === stopId ? { ...exp, stopId: '' } : exp)),
      }));
      await persistStopsChange(nextStops, [stopId], 'Removed stop from route');
    },
    [canEditActiveTrip, activeBundle, autoSnapshot, actingMember, user, updateActiveBundleLocal, persistStopsChange, notify]
  );

  // --- Expense & Settlement Actions ---
  const saveExpense = useCallback(
    async (
      input: Omit<TripExpense, 'id' | 'tripId' | 'createdBy' | 'version' | 'createdAt' | 'updatedAt'>,
      editingId?: string
    ) => {
      if (!canEditActiveTrip) {
        notify('error', 'Trip is closed. Reopen as Admin to add or edit expenses.');
        return;
      }
      if (!isCurrentAdmin && input.adminOverrideMemberIds.length > 0) {
        notify('error', 'Only a Trip Admin can override late-joiner or early-leaver exclusions.');
        return;
      }

      const nowIso = new Date().toISOString();
      const existing = editingId ? activeBundle.expenses.find((e) => e.id === editingId) : undefined;
      const isNew = !existing;
      const baseVersion = existing ? existing.version : 0;

      const record: TripExpense = {
        ...input,
        id: existing ? existing.id : makeId('exp'),
        tripId: activeBundle.trip.id,
        createdBy: existing ? existing.createdBy : actingMember?.id || user?.uid || 'member',
        version: isNew ? 1 : baseVersion + 1,
        createdAt: existing ? existing.createdAt : nowIso,
        updatedAt: nowIso,
      };

      updateActiveBundleLocal((prev) => ({
        ...prev,
        expenses: isNew
          ? [record, ...prev.expenses].sort((a, b) => b.date.localeCompare(a.date))
          : prev.expenses.map((e) => (e.id === record.id ? record : e)).sort((a, b) => b.date.localeCompare(a.date)),
      }));

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: activeBundle.trip.id,
          entityType: 'expense',
          entityId: record.id,
          action: isNew ? 'create' : 'update',
          payload: record as unknown as Record<string, unknown>,
          baseVersion,
        });
        notify('warning', `Expense "${record.title}" saved offline and queued for sync.`);
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await saveCloudExpense(record, isNew, baseVersion);
          setLastSyncedAt(nowIso);
        } catch (err) {
          const isConflict = err instanceof VersionConflictError;
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: activeBundle.trip.id,
            entityType: 'expense',
            entityId: record.id,
            action: isNew ? 'create' : 'update',
            payload: record as unknown as Record<string, unknown>,
            baseVersion,
            status: isConflict ? 'conflict' : 'failed',
            lastError: classified.message,
            errorCode: classified.code,
            remoteSnapshot: isConflict ? err.remoteSnapshot : undefined,
          });
          notify(isConflict ? 'warning' : 'error', classified.message);
          return;
        }
      }
      notify('success', isNew ? `Added "${record.title}".` : `Updated "${record.title}".`);
    },
    [canEditActiveTrip, isCurrentAdmin, activeBundle, actingMember, user, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, notify]
  );

  const deleteExpense = useCallback(
    async (expenseId: string) => {
      if (!canEditActiveTrip) {
        notify('error', 'Trip is closed. Reopen as Admin to delete expenses.');
        return;
      }
      const target = activeBundle.expenses.find((e) => e.id === expenseId);
      if (!target) return;
      if (!isCurrentAdmin && target.createdBy !== actingMember?.id && target.createdBy !== user?.uid) {
        notify('error', 'Only the Trip Admin or the person who logged this expense can delete it.');
        return;
      }

      autoSnapshot(activeBundle, `Auto-backup before deleting "${target.title}"`);
      updateActiveBundleLocal((prev) => ({
        ...prev,
        expenses: prev.expenses.filter((e) => e.id !== expenseId),
      }));

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: activeBundle.trip.id,
          entityType: 'expense',
          entityId: expenseId,
          action: 'delete',
          payload: { id: expenseId, title: target.title },
          baseVersion: target.version,
        });
        notify('warning', `Deleted "${target.title}" locally (queued for sync).`);
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await deleteCloudExpense(activeBundle.trip.id, expenseId);
          setLastSyncedAt(new Date().toISOString());
        } catch (err) {
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: activeBundle.trip.id,
            entityType: 'expense',
            entityId: expenseId,
            action: 'delete',
            payload: { id: expenseId, title: target.title },
            baseVersion: target.version,
          });
          notify('error', classified.message);
          return;
        }
      }
      notify('info', `Deleted "${target.title}". Snapshot saved in Backups.`);
    },
    [canEditActiveTrip, activeBundle, isCurrentAdmin, actingMember, user, autoSnapshot, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, notify]
  );

  const markSettlementPaid = useCallback(
    async (fromMemberId: string, toMemberId: string, amountCents: number) => {
      const nowIso = new Date().toISOString();
      const settlement: TripSettlement = {
        id: makeId('stl'),
        tripId: activeBundle.trip.id,
        fromMemberId,
        toMemberId,
        amountCents,
        settledAt: nowIso.slice(0, 16),
        markedBy: actingMember?.id || user?.uid || 'member',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      updateActiveBundleLocal((prev) => ({
        ...prev,
        settlements: [settlement, ...prev.settlements],
      }));

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: activeBundle.trip.id,
          entityType: 'settlement',
          entityId: settlement.id,
          action: 'create',
          payload: settlement as unknown as Record<string, unknown>,
          baseVersion: 0,
        });
        notify('warning', 'Settlement payment recorded offline (queued for sync).');
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await recordCloudSettlement(settlement);
          setLastSyncedAt(nowIso);
        } catch (err) {
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: activeBundle.trip.id,
            entityType: 'settlement',
            entityId: settlement.id,
            action: 'create',
            payload: settlement as unknown as Record<string, unknown>,
            baseVersion: 0,
          });
          notify('error', classified.message);
          return;
        }
      }
      notify('success', 'Settlement payment marked as completed. Live balances updated.');
    },
    [activeBundle, actingMember, user, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, notify]
  );

  const undoSettlement = useCallback(
    async (settlementId: string) => {
      const target = activeBundle.settlements.find((s) => s.id === settlementId);
      if (!target) return;
      if (!isCurrentAdmin && target.markedBy !== actingMember?.id && target.markedBy !== user?.uid) {
        notify('error', 'Only the Trip Admin or the member who recorded this settlement can undo it.');
        return;
      }

      autoSnapshot(activeBundle, 'Auto-backup before undoing recorded settlement');
      updateActiveBundleLocal((prev) => ({
        ...prev,
        settlements: prev.settlements.filter((s) => s.id !== settlementId),
      }));

      if (isEffectivelyOffline) {
        enqueueMutation({
          tripId: activeBundle.trip.id,
          entityType: 'settlement',
          entityId: settlementId,
          action: 'delete',
          payload: { id: settlementId },
          baseVersion: 0,
        });
        notify('warning', 'Settlement undone locally (queued for sync).');
        return;
      }

      if (isCloudTripActive && user) {
        try {
          await deleteCloudSettlement(activeBundle.trip.id, settlementId);
          setLastSyncedAt(new Date().toISOString());
        } catch (err) {
          const classified = classifySyncError(err);
          enqueueMutation({
            tripId: activeBundle.trip.id,
            entityType: 'settlement',
            entityId: settlementId,
            action: 'delete',
            payload: { id: settlementId },
            baseVersion: 0,
          });
          notify('error', classified.message);
          return;
        }
      }
      notify('info', 'Recorded settlement undone. Balances and settlement plan recalculated.');
    },
    [activeBundle, isCurrentAdmin, actingMember, user, autoSnapshot, updateActiveBundleLocal, isEffectivelyOffline, enqueueMutation, isCloudTripActive, notify]
  );

  // --- Sync Queue Recovery & Conflict Resolution ---
  const retrySyncItem = useCallback(
    async (itemId: string) => {
      if (isEffectivelyOffline) {
        notify('warning', 'Go back online before retrying failed sync items.');
        return;
      }
      const item = syncQueueRef.current.find((q) => q.id === itemId);
      if (!item) return;
      const res = await executeSingleQueueItem(item);
      if (res.status === 'synced') {
        setSyncQueue((prev) => prev.filter((q) => q.id !== itemId));
        setLastSyncedAt(new Date().toISOString());
        notify('success', 'Queued item synced successfully.');
      } else {
        setSyncQueue((prev) =>
          prev.map((q) =>
            q.id === itemId
              ? {
                  ...q,
                  status: res.status === 'conflict' ? 'conflict' : 'failed',
                  retryCount: q.retryCount + 1,
                  lastError: res.error,
                  errorCode: res.errorCode,
                }
              : q
          )
        );
        notify('error', res.error || 'Retry failed.');
      }
    },
    [executeSingleQueueItem, isEffectivelyOffline, notify]
  );

  const discardSyncItem = useCallback(
    (itemId: string) => {
      setSyncQueue((prev) => prev.filter((q) => q.id !== itemId));
      notify('info', 'Removed item from sync queue.');
    },
    [notify]
  );

  const simulateConcurrentConflict = useCallback(() => {
    const targetExpense = activeBundle.expenses[0];
    if (!targetExpense) {
      notify('warning', 'Add at least one expense first to test concurrent edit conflict resolution.');
      return;
    }

    const remoteVersion: TripExpense = {
      ...targetExpense,
      notes: `${targetExpense.notes ? targetExpense.notes + ' ' : ''}[Remote update by Riya: verified receipt]`,
      version: targetExpense.version + 1,
      updatedAt: new Date().toISOString(),
    };
    const localEdit: TripExpense = {
      ...targetExpense,
      title: `${targetExpense.title} (Edited Offline)`,
      notes: `${targetExpense.notes ? targetExpense.notes + ' ' : ''}[Offline edit: added tip note]`,
      version: targetExpense.version + 1,
      updatedAt: new Date().toISOString(),
    };

    const conflictCheck = detectVersionConflict(
      targetExpense.version,
      localEdit as unknown as Record<string, unknown>,
      remoteVersion as unknown as Record<string, unknown>
    );

    if (conflictCheck.hasConflict) {
      const conflictItem: SyncQueueItem = {
        id: makeId('conflict'),
        tripId: activeBundle.trip.id,
        entityType: 'expense',
        entityId: targetExpense.id,
        action: 'update',
        payload: localEdit as unknown as Record<string, unknown>,
        remoteSnapshot: remoteVersion as unknown as Record<string, unknown>,
        baseVersion: targetExpense.version,
        queuedAt: new Date().toISOString(),
        retryCount: 1,
        nextRetryAt: null,
        status: 'conflict',
        errorCode: 'VERSION_CONFLICT',
        lastError: `Concurrent edit on fields: ${conflictCheck.changedFields.join(', ')} (base v${conflictCheck.localVersion} vs remote v${conflictCheck.remoteVersion}).`,
      };
      setSyncQueue((prev) => [conflictItem, ...prev]);
      notify('warning', 'Concurrent edit conflict detected! Choose Keep Local, Accept Remote, or Smart Merge below.');
    }
  }, [activeBundle, notify]);

  const resolveConflictItem = useCallback(
    async (itemId: string, strategy: ConflictResolutionStrategy) => {
      const item = syncQueueRef.current.find((q) => q.id === itemId);
      if (!item) return;

      const nowIso = new Date().toISOString();
      const remoteRecord = (item.remoteSnapshot || item.payload) as Record<string, unknown>;
      const resolved = resolveRecordConflict(item.payload, remoteRecord, strategy, nowIso);

      if (item.entityType === 'expense') {
        const exp = resolved as unknown as TripExpense;
        updateActiveBundleLocal((prev) => ({
          ...prev,
          expenses: prev.expenses.map((e) => (e.id === exp.id ? exp : e)),
        }));
      } else if (item.entityType === 'trip') {
        const resolvedTrip = resolved as unknown as Trip;
        updateActiveBundleLocal((prev) => ({
          ...prev,
          trip: resolvedTrip,
        }));
      } else if (item.entityType === 'member') {
        const resolvedMember = resolved as unknown as TripMember;
        updateActiveBundleLocal((prev) => ({
          ...prev,
          members: prev.members.map((m) => (m.id === resolvedMember.id ? resolvedMember : m)),
        }));
      }

      setSyncQueue((prev) => prev.filter((q) => q.id !== itemId));
      setLastSyncedAt(nowIso);
      notify(
        'success',
        strategy === 'merge'
          ? 'Conflict resolved via Smart Merge (notes and latest values preserved without data loss).'
          : strategy === 'keep-local'
            ? 'Conflict resolved by keeping your local edit.'
            : 'Conflict resolved by accepting the remote version.'
      );
    },
    [updateActiveBundleLocal, notify]
  );

  // --- Backups & Import/Export ---
  const createManualBackup = useCallback(
    (reason = 'Manual Restore Point') => {
      autoSnapshot(activeBundle, reason);
      notify('success', `Backup snapshot created with verified integrity checksum.`);
    },
    [activeBundle, autoSnapshot, notify]
  );

  const restoreBackupSnapshot = useCallback(
    async (snapshotId: string) => {
      const snap = backups.find((b) => b.id === snapshotId);
      if (!snap) {
        notify('error', 'Selected backup snapshot was not found.');
        return;
      }
      autoSnapshot(activeBundle, `Pre-restore safety backup (${new Date().toLocaleTimeString()})`);
      setLocalBundles((prev) => ({ ...prev, [snap.bundle.trip.id]: snap.bundle }));
      setActiveTripId(snap.bundle.trip.id);
      notify('success', `Restored "${snap.tripName}" from snapshot (${snap.reason}).`);
    },
    [backups, activeBundle, autoSnapshot, notify]
  );

  const deleteBackupSnapshot = useCallback(
    (snapshotId: string) => {
      setBackups((prev) => prev.filter((b) => b.id !== snapshotId));
      notify('info', 'Removed local backup snapshot.');
    },
    [notify]
  );

  const exportActiveTripJson = useCallback(() => {
    const env = createBackupEnvelope(activeBundle);
    return JSON.stringify(env, null, 2);
  }, [activeBundle]);

  const exportActiveTripCsv = useCallback(() => {
    return generateTripCsvReport(activeBundle);
  }, [activeBundle]);

  const validateImportJson = useCallback((raw: string) => {
    return parseAndValidateBackupJson(raw);
  }, []);

  const importBackupBundle = useCallback(
    async (bundle: TripBundle, mode: 'new' | 'overwrite') => {
      autoSnapshot(activeBundle, 'Auto-backup before JSON import');
      const nowIso = new Date().toISOString();

      if (mode === 'overwrite') {
        setLocalBundles((prev) => ({ ...prev, [bundle.trip.id]: bundle }));
        setActiveTripId(bundle.trip.id);
        notify('success', `Restored trip "${bundle.trip.name}" from verified JSON backup.`);
        return;
      }

      const newTripId = makeId('trip');
      const cloned: TripBundle = {
        trip: {
          ...bundle.trip,
          id: newTripId,
          name: `${bundle.trip.name} (Restored)`,
          joinCode: generateJoinCode(),
          storageMode: 'demo',
          updatedAt: nowIso,
        },
        members: bundle.members.map((m) => ({ ...m, tripId: newTripId })),
        stops: bundle.stops.map((s) => ({ ...s, tripId: newTripId })),
        expenses: bundle.expenses.map((e) => ({ ...e, tripId: newTripId })),
        settlements: bundle.settlements.map((st) => ({ ...st, tripId: newTripId })),
      };

      setLocalBundles((prev) => ({ ...prev, [newTripId]: cloned }));
      setActiveTripId(newTripId);
      notify('success', `Imported "${cloned.trip.name}" as a new trip.`);
    },
    [activeBundle, autoSnapshot, notify]
  );

  const value: TripStoreContextValue = {
    user,
    authReady,
    authLoading,
    browserOnline,
    simulateOffline,
    isEffectivelyOffline,
    firestoreReachable,
    setSimulateOffline,
    signInWithGoogle,
    signOutUser,
    trips,
    activeTripId: activeBundle.trip.id,
    activeBundle,
    loadingTrip,
    selectTrip: setActiveTripId,
    actingMember,
    isCurrentAdmin,
    canEditActiveTrip,
    setDemoActingMemberId,
    createTrip,
    joinTripByCode,
    updateTripSettings,
    toggleTripClosed,
    resetRajasthanDemo,
    addMember,
    updateMember,
    insertStop,
    updateStop,
    changeLegMode,
    moveStop,
    deleteStop,
    saveExpense,
    deleteExpense,
    markSettlementPaid,
    undoSettlement,
    syncQueue,
    isSyncing,
    lastSyncedAt,
    flushSyncQueue,
    retrySyncItem,
    discardSyncItem,
    resolveConflictItem,
    simulateConcurrentConflict,
    backups,
    createManualBackup,
    restoreBackupSnapshot,
    deleteBackupSnapshot,
    exportActiveTripJson,
    exportActiveTripCsv,
    validateImportJson,
    importBackupBundle,
    notifications,
    notify,
    dismissNotification,
  };

  return <TripStoreContext.Provider value={value}>{children}</TripStoreContext.Provider>;
}

export function useTripStore(): TripStoreContextValue {
  const ctx = useContext(TripStoreContext);
  if (!ctx) throw new Error('useTripStore must be used inside TripStoreProvider');
  return ctx;
}
