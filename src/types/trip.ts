export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'JPY' | 'AED' | 'SGD' | 'AUD' | 'CAD';

export type TripRole = 'admin' | 'member';
export type TripStatus = 'active' | 'closed';
export type MemberStatus = 'active' | 'left';
export type TravelMode = 'none' | 'car' | 'bus' | 'train' | 'flight' | 'bike' | 'walking' | 'ferry';
export type ExpenseCategory = 'stay' | 'food' | 'transport' | 'activities' | 'shopping' | 'other';
export type SplitType = 'equal' | 'exact';

export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  JOIN_CODE_PATTERN: /^[A-Z0-9]{6,12}$/,
  TRIP_NAME_MAX: 120,
  LOCATION_MAX: 120,
  MEMBER_NAME_MAX: 80,
  STOP_NOTES_MAX: 600,
  EXPENSE_TITLE_MAX: 140,
  EXPENSE_NOTES_MAX: 500,
  MAX_AMOUNT_CENTS: 1_000_000_000,
  MAX_MEMBERS: 50,
  MAX_ADMINS: 20,
} as const;

export const CURRENCY_META: Record<CurrencyCode, { symbol: string; label: string; locale: string }> = {
  INR: { symbol: '₹', label: 'Indian Rupee (INR)', locale: 'en-IN' },
  USD: { symbol: '$', label: 'US Dollar (USD)', locale: 'en-US' },
  EUR: { symbol: '€', label: 'Euro (EUR)', locale: 'de-DE' },
  GBP: { symbol: '£', label: 'British Pound (GBP)', locale: 'en-GB' },
  JPY: { symbol: '¥', label: 'Japanese Yen (JPY)', locale: 'ja-JP' },
  AED: { symbol: 'AED ', label: 'UAE Dirham (AED)', locale: 'en-AE' },
  SGD: { symbol: 'S$', label: 'Singapore Dollar (SGD)', locale: 'en-SG' },
  AUD: { symbol: 'A$', label: 'Australian Dollar (AUD)', locale: 'en-AU' },
  CAD: { symbol: 'C$', label: 'Canadian Dollar (CAD)', locale: 'en-CA' },
};

export const TRAVEL_MODE_META: Record<TravelMode, { label: string; shortLabel: string }> = {
  none: { label: 'Start Point', shortLabel: 'Start' },
  car: { label: 'Car / Cab', shortLabel: 'Cab' },
  bus: { label: 'Bus', shortLabel: 'Bus' },
  train: { label: 'Train', shortLabel: 'Train' },
  flight: { label: 'Flight', shortLabel: 'Flight' },
  bike: { label: 'Bike / Two-wheeler', shortLabel: 'Bike' },
  walking: { label: 'Walking', shortLabel: 'Walk' },
  ferry: { label: 'Ferry / Boat', shortLabel: 'Ferry' },
};

export const CATEGORY_META: Record<ExpenseCategory, { label: string; color: string }> = {
  stay: { label: 'Stay', color: '#1d4ed8' },
  food: { label: 'Food & Dining', color: '#0f766e' },
  transport: { label: 'Transport', color: '#b45309' },
  activities: { label: 'Activities', color: '#7c3aed' },
  shopping: { label: 'Shopping', color: '#be185d' },
  other: { label: 'Other', color: '#475569' },
};

export interface Trip {
  id: string;
  name: string;
  origin: string;
  destination: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  baseCurrency: CurrencyCode;
  budgetCents?: number; // Optional trip budget guardrail in minor units (0 or undefined = unset)
  joinCode: string;
  status: TripStatus;
  createdBy: string;
  adminIds: string[];
  memberUids: string[];
  version: number;
  closedAt?: string;
  createdAt: string;
  updatedAt: string;
  storageMode?: 'demo' | 'cloud';
}

export interface TripMember {
  id: string;
  tripId: string;
  userId: string; // Empty string for guest companions not yet linked to a Google UID
  name: string;
  role: TripRole;
  status: MemberStatus;
  joinedAt: string; // ISO datetime or YYYY-MM-DDTHH:mm
  leftAt?: string; // ISO datetime when marked left/inactive
  avatarColor: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TripStop {
  id: string;
  tripId: string;
  name: string;
  orderIndex: number;
  travelModeFromPrev: TravelMode;
  plannedArrival: string;
  plannedDeparture: string;
  durationLabel: string;
  notes: string;
  estimatedTravelMinutes: number;
  version: number;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TripExpense {
  id: string;
  tripId: string;
  title: string;
  amountCents: number;
  category: ExpenseCategory;
  date: string; // ISO datetime YYYY-MM-DDTHH:mm
  paidByMemberId: string;
  splitType: SplitType;
  isFixedCost: boolean;
  participantMemberIds: string[];
  shares: Record<string, number>; // memberId -> integer cents summing strictly to amountCents
  adminOverrideMemberIds: string[];
  stopId: string;
  notes: string;
  createdBy: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TripSettlement {
  id: string;
  tripId: string;
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
  settledAt: string;
  markedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TripBundle {
  trip: Trip;
  members: TripMember[];
  stops: TripStop[];
  expenses: TripExpense[];
  settlements: TripSettlement[];
}

export type SyncEntityType = 'trip' | 'member' | 'stop' | 'expense' | 'settlement';
export type SyncActionType = 'create' | 'update' | 'delete' | 'reorder_stops';
export type SyncErrorCode =
  | 'OFFLINE'
  | 'PERMISSION_DENIED'
  | 'VERSION_CONFLICT'
  | 'QUOTA_EXCEEDED'
  | 'VALIDATION_FAILED'
  | 'UNKNOWN';

export interface SyncQueueItem {
  id: string;
  tripId: string;
  entityType: SyncEntityType;
  entityId: string;
  action: SyncActionType;
  payload: Record<string, unknown>;
  baseVersion: number;
  queuedAt: string;
  retryCount: number;
  nextRetryAt: string | null;
  status: 'pending' | 'syncing' | 'conflict' | 'failed';
  lastError?: string;
  errorCode?: SyncErrorCode;
  remoteSnapshot?: Record<string, unknown>;
}

export interface LocalBackupSnapshot {
  id: string;
  tripId: string;
  tripName: string;
  reason: string;
  createdAt: string;
  checksum: string;
  sizeBytes: number;
  bundle: TripBundle;
}

export interface ExportedBackupEnvelope {
  schemaVersion: 'tripsplit-backup-v1';
  exportedAt: string;
  checksum: string;
  bundle: TripBundle;
}
