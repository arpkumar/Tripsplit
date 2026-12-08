import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './config';
import type {
  Trip,
  TripBundle,
  TripExpense,
  TripMember,
  TripSettlement,
  TripStop,
} from '../types/trip';

export class VersionConflictError extends Error {
  public readonly remoteSnapshot: Record<string, unknown>;
  public readonly remoteVersion: number;

  constructor(message: string, remoteSnapshot: Record<string, unknown>, remoteVersion: number) {
    super(`VERSION_CONFLICT: ${message}`);
    this.name = 'VersionConflictError';
    this.remoteSnapshot = remoteSnapshot;
    this.remoteVersion = remoteVersion;
  }
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function hydrateTrip(raw: Record<string, unknown>): Trip {
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    origin: String(raw.origin || ''),
    destination: String(raw.destination || ''),
    startDate: String(raw.startDate || ''),
    endDate: String(raw.endDate || ''),
    baseCurrency: (raw.baseCurrency as Trip['baseCurrency']) || 'INR',
    budgetCents: typeof raw.budgetCents === 'number' && raw.budgetCents > 0 ? raw.budgetCents : undefined,
    joinCode: String(raw.joinCode || ''),
    status: (raw.status as Trip['status']) || 'active',
    createdBy: String(raw.createdBy || ''),
    adminIds: Array.isArray(raw.adminIds) ? (raw.adminIds as string[]) : [],
    memberUids: Array.isArray(raw.memberUids) ? (raw.memberUids as string[]) : [],
    version: typeof raw.version === 'number' ? raw.version : 1,
    closedAt: typeof raw.closedAt === 'string' ? raw.closedAt : undefined,
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
    storageMode: 'cloud',
  };
}

function hydrateMember(raw: Record<string, unknown>): TripMember {
  return {
    id: String(raw.id || ''),
    tripId: String(raw.tripId || ''),
    userId: String(raw.userId || ''),
    name: String(raw.name || ''),
    role: (raw.role as TripMember['role']) || 'member',
    status: (raw.status as TripMember['status']) || 'active',
    joinedAt: String(raw.joinedAt || ''),
    leftAt: typeof raw.leftAt === 'string' && raw.leftAt ? raw.leftAt : undefined,
    avatarColor: String(raw.avatarColor || '#1d4ed8'),
    version: typeof raw.version === 'number' ? raw.version : 1,
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function hydrateStop(raw: Record<string, unknown>): TripStop {
  return {
    id: String(raw.id || ''),
    tripId: String(raw.tripId || ''),
    name: String(raw.name || ''),
    orderIndex: typeof raw.orderIndex === 'number' ? raw.orderIndex : 0,
    travelModeFromPrev: (raw.travelModeFromPrev as TripStop['travelModeFromPrev']) || 'none',
    plannedArrival: String(raw.plannedArrival || ''),
    plannedDeparture: String(raw.plannedDeparture || ''),
    durationLabel: String(raw.durationLabel || ''),
    notes: String(raw.notes || ''),
    estimatedTravelMinutes: typeof raw.estimatedTravelMinutes === 'number' ? raw.estimatedTravelMinutes : 0,
    version: typeof raw.version === 'number' ? raw.version : 1,
    updatedBy: String(raw.updatedBy || ''),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function hydrateExpense(raw: Record<string, unknown>): TripExpense {
  return {
    id: String(raw.id || ''),
    tripId: String(raw.tripId || ''),
    title: String(raw.title || ''),
    amountCents: typeof raw.amountCents === 'number' ? raw.amountCents : 0,
    category: (raw.category as TripExpense['category']) || 'other',
    date: String(raw.date || ''),
    paidByMemberId: String(raw.paidByMemberId || ''),
    splitType: (raw.splitType as TripExpense['splitType']) || 'equal',
    isFixedCost: Boolean(raw.isFixedCost),
    participantMemberIds: Array.isArray(raw.participantMemberIds) ? (raw.participantMemberIds as string[]) : [],
    shares: (raw.shares as Record<string, number>) || {},
    adminOverrideMemberIds: Array.isArray(raw.adminOverrideMemberIds) ? (raw.adminOverrideMemberIds as string[]) : [],
    stopId: String(raw.stopId || ''),
    notes: String(raw.notes || ''),
    createdBy: String(raw.createdBy || ''),
    version: typeof raw.version === 'number' ? raw.version : 1,
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function hydrateSettlement(raw: Record<string, unknown>): TripSettlement {
  return {
    id: String(raw.id || ''),
    tripId: String(raw.tripId || ''),
    fromMemberId: String(raw.fromMemberId || ''),
    toMemberId: String(raw.toMemberId || ''),
    amountCents: typeof raw.amountCents === 'number' ? raw.amountCents : 0,
    settledAt: String(raw.settledAt || ''),
    markedBy: String(raw.markedBy || ''),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

/**
 * Syncs authenticated user's public display profile and isolated private email doc.
 */
export async function syncUserProfile(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const publicPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/profile`;

  try {
    const pubRef = doc(db, 'users', user.uid);
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      await setDoc(pubRef, {
        uid: user.uid,
        displayName: (user.displayName || 'Traveler').slice(0, 80),
        photoURL: (user.photoURL || '').slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(pubRef, {
        displayName: (user.displayName || 'Traveler').slice(0, 80),
        photoURL: (user.photoURL || '').slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  if (user.email) {
    try {
      const privRef = doc(db, 'users', user.uid, 'private', 'profile');
      const privSnap = await getDoc(privRef);
      if (!privSnap.exists()) {
        await setDoc(privRef, {
          uid: user.uid,
          email: user.email.slice(0, 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privatePath);
    }
  }
}

/**
 * Subscribes to all cloud trips where the current authenticated user is a member.
 */
export function subscribeUserTrips(
  uid: string,
  onData: (trips: Trip[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'trips';
  const q = query(collection(db, path), where('memberUids', 'array-contains', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const trips = snap.docs
        .map((d) => hydrateTrip(d.data()))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onData(trips);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/**
 * Real-time subscription to a full cloud trip (trip metadata + members + stops + expenses + settlements).
 */
export function subscribeTripBundle(
  tripId: string,
  onUpdate: (partial: Partial<TripBundle>) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const unsubs: Unsubscribe[] = [];

  const handleErr = (op: OperationType, path: string) => (error: unknown) => {
    try {
      handleFirestoreError(error, op, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  unsubs.push(
    onSnapshot(
      doc(db, 'trips', tripId),
      (snap) => {
        if (snap.exists()) {
          onUpdate({ trip: hydrateTrip(snap.data()) });
        }
      },
      handleErr(OperationType.GET, `trips/${tripId}`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'trips', tripId, 'members'), limit(50)),
      (snap) => {
        const members = snap.docs
          .map((d) => hydrateMember(d.data()))
          .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
        onUpdate({ members });
      },
      handleErr(OperationType.LIST, `trips/${tripId}/members`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'trips', tripId, 'stops'), orderBy('orderIndex', 'asc'), limit(100)),
      (snap) => {
        const stops = snap.docs.map((d) => hydrateStop(d.data()));
        onUpdate({ stops });
      },
      handleErr(OperationType.LIST, `trips/${tripId}/stops`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'trips', tripId, 'expenses'), limit(200)),
      (snap) => {
        const expenses = snap.docs
          .map((d) => hydrateExpense(d.data()))
          .sort((a, b) => b.date.localeCompare(a.date));
        onUpdate({ expenses });
      },
      handleErr(OperationType.LIST, `trips/${tripId}/expenses`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'trips', tripId, 'settlements'), limit(100)),
      (snap) => {
        const settlements = snap.docs.map((d) => hydrateSettlement(d.data()));
        onUpdate({ settlements });
      },
      handleErr(OperationType.LIST, `trips/${tripId}/settlements`)
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

/**
 * Atomically creates a cloud trip, its invite code lookup doc, initial creator member, and origin/destination stops.
 */
export async function createCloudTrip(bundle: TripBundle): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google to create a cloud-synced trip.');

  const batch = writeBatch(db);
  const { trip, members, stops, expenses } = bundle;

  batch.set(doc(db, 'trips', trip.id), {
    id: trip.id,
    name: trip.name.slice(0, 120),
    origin: trip.origin.slice(0, 120),
    destination: trip.destination.slice(0, 120),
    startDate: trip.startDate.slice(0, 32),
    endDate: trip.endDate.slice(0, 32),
    baseCurrency: trip.baseCurrency,
    budgetCents: typeof trip.budgetCents === 'number' && trip.budgetCents > 0 ? Math.round(trip.budgetCents) : 0,
    joinCode: trip.joinCode,
    status: 'active',
    createdBy: uid,
    adminIds: [uid],
    memberUids: [uid],
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tripInvites', trip.joinCode), {
    joinCode: trip.joinCode,
    tripId: trip.id,
    tripName: trip.name.slice(0, 120),
    active: true,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const m of members) {
    batch.set(doc(db, 'trips', trip.id, 'members', m.id), {
      id: m.id,
      tripId: trip.id,
      userId: m.userId,
      name: m.name.slice(0, 80),
      role: m.role,
      status: m.status,
      joinedAt: m.joinedAt,
      avatarColor: m.avatarColor,
      version: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const s of stops) {
    batch.set(doc(db, 'trips', trip.id, 'stops', s.id), {
      id: s.id,
      tripId: trip.id,
      name: s.name.slice(0, 120),
      orderIndex: s.orderIndex,
      travelModeFromPrev: s.travelModeFromPrev,
      plannedArrival: s.plannedArrival.slice(0, 40),
      plannedDeparture: s.plannedDeparture.slice(0, 40),
      durationLabel: s.durationLabel.slice(0, 60),
      notes: s.notes.slice(0, 600),
      estimatedTravelMinutes: Math.max(0, Math.round(s.estimatedTravelMinutes)),
      version: 1,
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const e of expenses) {
    batch.set(doc(db, 'trips', trip.id, 'expenses', e.id), {
      id: e.id,
      tripId: trip.id,
      title: e.title.slice(0, 140),
      amountCents: e.amountCents,
      category: e.category,
      date: e.date,
      paidByMemberId: e.paidByMemberId,
      splitType: e.splitType,
      isFixedCost: e.isFixedCost,
      participantMemberIds: e.participantMemberIds,
      shares: e.shares,
      adminOverrideMemberIds: e.adminOverrideMemberIds,
      stopId: e.stopId,
      notes: e.notes.slice(0, 500),
      createdBy: uid,
      version: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `trips/${trip.id}`);
  }
}

/**
 * Joins an existing cloud trip using its uppercase join code, atomically updating memberUids and creating the TripMember record.
 */
export async function joinCloudTripByCode(joinCodeRaw: string, displayName: string): Promise<{ tripId: string; tripName: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google to join a cloud trip.');

  const joinCode = joinCodeRaw.trim().toUpperCase();
  const invitePath = `tripInvites/${joinCode}`;
  let inviteData: Record<string, unknown> | undefined;

  try {
    const inviteSnap = await getDoc(doc(db, 'tripInvites', joinCode));
    if (!inviteSnap.exists()) {
      throw new Error(`No trip found for join code "${joinCode}". Check the code and try again.`);
    }
    inviteData = inviteSnap.data();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('No trip found')) throw error;
    handleFirestoreError(error, OperationType.GET, invitePath);
  }

  if (!inviteData || !inviteData.active) {
    throw new Error('This invite link is no longer active.');
  }

  const tripId = String(inviteData.tripId);
  const tripName = String(inviteData.tripName || 'Trip');

  try {
    const tripRef = doc(db, 'trips', tripId);
    const tripSnap = await getDoc(tripRef);
    if (!tripSnap.exists()) {
      throw new Error('The referenced trip could not be loaded.');
    }
    const existingTrip = hydrateTrip(tripSnap.data());
    if (existingTrip.memberUids.includes(uid)) {
      return { tripId, tripName };
    }
    if (existingTrip.status === 'closed') {
      throw new Error('This trip is already closed and no longer accepts new members.');
    }

    const memberId = `mem-${uid.slice(0, 12)}`;
    const batch = writeBatch(db);
    batch.update(tripRef, {
      memberUids: [...existingTrip.memberUids, uid],
      version: existingTrip.version + 1,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'trips', tripId, 'members', memberId), {
      id: memberId,
      tripId,
      userId: uid,
      name: (displayName || auth.currentUser?.displayName || 'Traveler').slice(0, 80),
      role: 'member',
      status: 'active',
      joinedAt: new Date().toISOString().slice(0, 16),
      avatarColor: '#0f766e',
      version: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { tripId, tripName };
  } catch (error) {
    if (error instanceof Error && (error.message.includes('closed') || error.message.includes('referenced trip'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `trips/${tripId}`);
  }
}

export async function saveCloudTripUpdate(trip: Trip, baseVersion: number): Promise<void> {
  const path = `trips/${trip.id}`;
  try {
    const ref = doc(db, 'trips', trip.id);
    const remote = await getDoc(ref);
    if (remote.exists()) {
      const remoteData = remote.data();
      const remoteVer = Number(remoteData.version || 1);
      if (remoteVer > baseVersion) {
        throw new VersionConflictError(
          `Remote trip is at version ${remoteVer}, local base was ${baseVersion}.`,
          hydrateTrip(remoteData) as unknown as Record<string, unknown>,
          remoteVer
        );
      }
    }
    await updateDoc(ref, {
      name: trip.name.slice(0, 120),
      origin: trip.origin.slice(0, 120),
      destination: trip.destination.slice(0, 120),
      startDate: trip.startDate.slice(0, 32),
      endDate: trip.endDate.slice(0, 32),
      baseCurrency: trip.baseCurrency,
      budgetCents: typeof trip.budgetCents === 'number' && trip.budgetCents > 0 ? Math.round(trip.budgetCents) : 0,
      status: trip.status,
      adminIds: trip.adminIds,
      memberUids: trip.memberUids,
      closedAt: trip.closedAt || '',
      version: baseVersion + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof VersionConflictError || (error instanceof Error && error.message.startsWith('VERSION_CONFLICT'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveCloudMember(member: TripMember, isNew: boolean, baseVersion: number): Promise<void> {
  const path = `trips/${member.tripId}/members/${member.id}`;
  try {
    const ref = doc(db, 'trips', member.tripId, 'members', member.id);
    if (isNew) {
      await setDoc(ref, {
        id: member.id,
        tripId: member.tripId,
        userId: member.userId,
        name: member.name.slice(0, 80),
        role: member.role,
        status: member.status,
        joinedAt: member.joinedAt,
        leftAt: member.leftAt || '',
        avatarColor: member.avatarColor,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const remote = await getDoc(ref);
      if (remote.exists() && Number(remote.data().version || 1) > baseVersion) {
        const remoteVer = Number(remote.data().version || 1);
        throw new VersionConflictError(
          `Member updated remotely (remote v${remoteVer} vs local base v${baseVersion}).`,
          hydrateMember(remote.data()) as unknown as Record<string, unknown>,
          remoteVer
        );
      }
      await updateDoc(ref, {
        name: member.name.slice(0, 80),
        role: member.role,
        status: member.status,
        joinedAt: member.joinedAt,
        leftAt: member.leftAt || '',
        avatarColor: member.avatarColor,
        userId: member.userId,
        version: baseVersion + 1,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (error instanceof VersionConflictError || (error instanceof Error && error.message.startsWith('VERSION_CONFLICT'))) {
      throw error;
    }
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function syncCloudStopsBatch(tripId: string, nextStops: TripStop[], deletedStopIds: string[] = []): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const path = `trips/${tripId}/stops`;
  try {
    const existingSnap = await getDocs(query(collection(db, 'trips', tripId, 'stops'), limit(100)));
    const existingMap = new Map(existingSnap.docs.map((d) => [d.id, d.data()]));

    const batch = writeBatch(db);
    for (const delId of deletedStopIds) {
      if (existingMap.has(delId)) {
        batch.delete(doc(db, 'trips', tripId, 'stops', delId));
      }
    }

    for (const stop of nextStops) {
      const ref = doc(db, 'trips', tripId, 'stops', stop.id);
      const prev = existingMap.get(stop.id);
      if (!prev) {
        batch.set(ref, {
          id: stop.id,
          tripId,
          name: stop.name.slice(0, 120),
          orderIndex: stop.orderIndex,
          travelModeFromPrev: stop.travelModeFromPrev,
          plannedArrival: stop.plannedArrival.slice(0, 40),
          plannedDeparture: stop.plannedDeparture.slice(0, 40),
          durationLabel: stop.durationLabel.slice(0, 60),
          notes: stop.notes.slice(0, 600),
          estimatedTravelMinutes: Math.max(0, Math.round(stop.estimatedTravelMinutes)),
          version: 1,
          updatedBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(ref, {
          name: stop.name.slice(0, 120),
          orderIndex: stop.orderIndex,
          travelModeFromPrev: stop.travelModeFromPrev,
          plannedArrival: stop.plannedArrival.slice(0, 40),
          plannedDeparture: stop.plannedDeparture.slice(0, 40),
          durationLabel: stop.durationLabel.slice(0, 60),
          notes: stop.notes.slice(0, 600),
          estimatedTravelMinutes: Math.max(0, Math.round(stop.estimatedTravelMinutes)),
          version: Number(prev.version || 1) + 1,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudExpense(expense: TripExpense, isNew: boolean, baseVersion: number): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const path = `trips/${expense.tripId}/expenses/${expense.id}`;
  try {
    const ref = doc(db, 'trips', expense.tripId, 'expenses', expense.id);
    if (isNew) {
      await setDoc(ref, {
        id: expense.id,
        tripId: expense.tripId,
        title: expense.title.slice(0, 140),
        amountCents: expense.amountCents,
        category: expense.category,
        date: expense.date,
        paidByMemberId: expense.paidByMemberId,
        splitType: expense.splitType,
        isFixedCost: expense.isFixedCost,
        participantMemberIds: expense.participantMemberIds,
        shares: expense.shares,
        adminOverrideMemberIds: expense.adminOverrideMemberIds,
        stopId: expense.stopId,
        notes: expense.notes.slice(0, 500),
        createdBy: uid,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const remote = await getDoc(ref);
      if (remote.exists() && Number(remote.data().version || 1) > baseVersion) {
        const remoteVer = Number(remote.data().version || 1);
        throw new VersionConflictError(
          `Expense updated remotely by another member (remote v${remoteVer} vs local base v${baseVersion}).`,
          hydrateExpense(remote.data()) as unknown as Record<string, unknown>,
          remoteVer
        );
      }
      await updateDoc(ref, {
        title: expense.title.slice(0, 140),
        amountCents: expense.amountCents,
        category: expense.category,
        date: expense.date,
        paidByMemberId: expense.paidByMemberId,
        splitType: expense.splitType,
        isFixedCost: expense.isFixedCost,
        participantMemberIds: expense.participantMemberIds,
        shares: expense.shares,
        adminOverrideMemberIds: expense.adminOverrideMemberIds,
        stopId: expense.stopId,
        notes: expense.notes.slice(0, 500),
        version: baseVersion + 1,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (error instanceof VersionConflictError || (error instanceof Error && error.message.startsWith('VERSION_CONFLICT'))) {
      throw error;
    }
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudExpense(tripId: string, expenseId: string): Promise<void> {
  const path = `trips/${tripId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'expenses', expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordCloudSettlement(settlement: TripSettlement): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const path = `trips/${settlement.tripId}/settlements/${settlement.id}`;
  try {
    await setDoc(doc(db, 'trips', settlement.tripId, 'settlements', settlement.id), {
      id: settlement.id,
      tripId: settlement.tripId,
      fromMemberId: settlement.fromMemberId,
      toMemberId: settlement.toMemberId,
      amountCents: settlement.amountCents,
      settledAt: settlement.settledAt,
      markedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudSettlement(tripId: string, settlementId: string): Promise<void> {
  const path = `trips/${tripId}/settlements/${settlementId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'settlements', settlementId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
