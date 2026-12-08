import {
  CATEGORY_META,
  CURRENCY_META,
  type CurrencyCode,
  type ExpenseCategory,
  type TripExpense,
  type TripMember,
  type TripSettlement,
} from '../types/trip';

export interface MemberEligibility {
  member: TripMember;
  eligibleByDefault: boolean;
  reason: string | null;
  canAdminOverride: boolean;
}

export interface MemberBalance {
  memberId: string;
  name: string;
  role: TripMember['role'];
  status: TripMember['status'];
  avatarColor: string;
  totalPaidCents: number;
  totalConsumedCents: number;
  settledOutCents: number;
  settledInCents: number;
  rawNetCents: number; // totalPaid - totalConsumed (before recorded settlements)
  netBalanceCents: number; // rawNet + settledOut - settledIn (positive = is owed, negative = owes)
}

export interface SettlementTransfer {
  id: string;
  fromMemberId: string;
  fromName: string;
  toMemberId: string;
  toName: string;
  amountCents: number;
}

export interface CategoryBreakdownItem {
  category: ExpenseCategory;
  label: string;
  color: string;
  amountCents: number;
  percentage: number;
  count: number;
}

export interface DailySpendItem {
  dateKey: string; // YYYY-MM-DD
  dayLabel: string; // e.g. Day 1
  amountCents: number;
  count: number;
}

export interface TripAnalyticsSummary {
  totalSpendCents: number;
  fixedCostCents: number;
  variableCostCents: number;
  averagePerActiveMemberCents: number;
  expenseCount: number;
  rawPairwiseDebtCount: number;
  simplifiedTransferCount: number;
  categoryBreakdown: CategoryBreakdownItem[];
  dailyTrend: DailySpendItem[];
  balances: MemberBalance[];
  settlements: SettlementTransfer[];
}

/**
 * Formats integer cents into a clean currency string (e.g., 240050 INR -> "₹2,400.50").
 */
export function formatCents(cents: number, currency: CurrencyCode = 'INR'): string {
  const meta = CURRENCY_META[currency] || CURRENCY_META.INR;
  const sign = cents < 0 ? '-' : '';
  const absAmount = Math.abs(cents) / 100;
  const hasFraction = Math.abs(cents) % 100 !== 0;
  const formatted = new Intl.NumberFormat(meta.locale, {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(absAmount);
  return `${sign}${meta.symbol}${formatted}`;
}

/**
 * Parses a decimal string or number into exact integer cents safely (avoiding float drift).
 */
export function parseAmountToCents(raw: string | number): number {
  const cleaned = typeof raw === 'number' ? raw.toString() : raw.trim().replace(/,/g, '');
  if (!cleaned || !/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return NaN;
  }
  const [wholePart, fracPart = ''] = cleaned.split('.');
  const paddedFrac = (fracPart + '00').slice(0, 2);
  return parseInt(wholePart, 10) * 100 + parseInt(paddedFrac, 10);
}

/**
 * Normalizes date strings to comparable millisecond timestamps.
 * Date-only strings (YYYY-MM-DD) compare cleanly at start-of-day UTC for inclusive boundary checks.
 */
function toTimestamp(isoOrDate: string): number {
  if (!isoOrDate) return 0;
  const normalized = isoOrDate.length === 10 ? `${isoOrDate}T12:00:00Z` : isoOrDate.includes('Z') || /[+-]\d{2}:\d{2}$/.test(isoOrDate) ? isoOrDate : `${isoOrDate}:00Z`;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Extracts YYYY-MM-DD calendar date key from an ISO date or datetime string.
 */
export function extractDateKey(isoOrDate: string): string {
  if (!isoOrDate) return '';
  return isoOrDate.slice(0, 10);
}

/**
 * Evaluates member eligibility for an expense on `expenseDate`:
 * - Upfront fixed costs (`isFixedCost: true`) booked before or on `tripStartDate`: Day-1 travelers
 *   (joined on or before `tripStartDate`) remain eligible by default; mid-trip late joiners
 *   (joined strictly after `tripStartDate`) are excluded by default unless Admin overrides.
 * - Late joiner rule: if member.joinedAt > expenseDate (calendar day or exact timestamp), NOT eligible by default.
 * - Early leaver rule: if member.leftAt exists and expenseDate > member.leftAt, NOT eligible by default.
 * - Admin may explicitly include them via override.
 */
export function evaluateMemberEligibility(
  members: TripMember[],
  expenseDate: string,
  isFixedCost: boolean,
  tripStartDate?: string
): MemberEligibility[] {
  const expDay = extractDateKey(expenseDate);
  const expTs = toTimestamp(expenseDate);
  const startDay = tripStartDate ? extractDateKey(tripStartDate) : '';
  const isPreTripFixedBooking = Boolean(isFixedCost && startDay && expDay && expDay <= startDay);

  return members.map((member) => {
    const joinDay = extractDateKey(member.joinedAt);
    const joinTs = toTimestamp(member.joinedAt);
    const leftDay = member.leftAt ? extractDateKey(member.leftAt) : '';
    const leftTs = member.leftAt ? toTimestamp(member.leftAt) : 0;

    // Late joiner check:
    // For pre-trip fixed bookings (e.g. hotel booked before trip start), compare against tripStartDate
    // so Day-1 travelers are not falsely excluded while Day-4 late joiners remain excluded.
    if (isPreTripFixedBooking) {
      if (joinDay > startDay) {
        return {
          member,
          eligibleByDefault: false,
          reason: `Joined on ${joinDay} (after trip start for upfront booking)`,
          canAdminOverride: true,
        };
      }
    } else {
      const joinedLaterDay = joinDay > expDay;
      const joinedLaterSameDay =
        joinDay === expDay && member.joinedAt.length > 10 && expenseDate.length > 10 && joinTs > expTs;
      if (joinedLaterDay || joinedLaterSameDay) {
        return {
          member,
          eligibleByDefault: false,
          reason: isFixedCost
            ? `Joined on ${joinDay} (after upfront booking date)`
            : `Joined on ${joinDay} (after expense date)`,
          canAdminOverride: true,
        };
      }
    }

    // Early leaver check: left strictly before the expense date/time
    if (member.status === 'left' && member.leftAt) {
      const leftEarlierDay = expDay > leftDay;
      const leftEarlierSameDay =
        expDay === leftDay && member.leftAt.length > 10 && expenseDate.length > 10 && expTs > leftTs;
      if (leftEarlierDay || leftEarlierSameDay) {
        return {
          member,
          eligibleByDefault: false,
          reason: `Left trip on ${leftDay}`,
          canAdminOverride: true,
        };
      }
    }

    return {
      member,
      eligibleByDefault: true,
      reason: null,
      canAdminOverride: false,
    };
  });
}

/**
 * Deterministic equal split in integer cents so sum(shares) === amountCents ALWAYS.
 * Remainder pennies (amountCents % n) are allocated 1 cent each in deterministic sorted participant order
 * (with payer placed last so others never get surprised by floating-point drift, or strictly sorted IDs).
 */
export function computeEqualShares(
  amountCents: number,
  participantMemberIds: string[],
  paidByMemberId?: string
): Record<string, number> {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error('Expense amount must be a positive integer in minor units.');
  }
  const uniqueParticipants = Array.from(new Set(participantMemberIds));
  if (uniqueParticipants.length === 0) {
    throw new Error('At least one participant is required to split an expense.');
  }

  const n = uniqueParticipants.length;
  const baseShare = Math.floor(amountCents / n);
  const remainder = amountCents - baseShare * n;

  // Deterministic ordering: non-payers sorted alphabetically first, payer last (so deterministic across devices)
  const ordered = [...uniqueParticipants].sort((a, b) => {
    if (paidByMemberId) {
      if (a === paidByMemberId && b !== paidByMemberId) return 1;
      if (b === paidByMemberId && a !== paidByMemberId) return -1;
    }
    return a.localeCompare(b);
  });

  const shares: Record<string, number> = {};
  ordered.forEach((memberId, index) => {
    shares[memberId] = baseShare + (index < remainder ? 1 : 0);
  });

  return shares;
}

/**
 * Validates exact split shares to ensure non-negative integers and exact sum === amountCents.
 */
export function validateExactShares(
  amountCents: number,
  shares: Record<string, number>
): { valid: boolean; sumCents: number; diffCents: number; error?: string } {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    return { valid: false, sumCents: 0, diffCents: -amountCents, error: 'Total amount must be greater than zero.' };
  }

  let sumCents = 0;
  let activeCount = 0;

  for (const [, val] of Object.entries(shares)) {
    if (!Number.isInteger(val) || val < 0) {
      return { valid: false, sumCents, diffCents: sumCents - amountCents, error: 'Each share must be a non-negative amount.' };
    }
    if (val > 0) activeCount += 1;
    sumCents += val;
  }

  if (activeCount === 0) {
    return { valid: false, sumCents, diffCents: sumCents - amountCents, error: 'Assign at least one non-zero share.' };
  }

  const diffCents = sumCents - amountCents;
  if (diffCents !== 0) {
    return {
      valid: false,
      sumCents,
      diffCents,
      error:
        diffCents > 0
          ? `Exact shares exceed total by ${(diffCents / 100).toFixed(2)}.`
          : `Exact shares are short by ${(Math.abs(diffCents) / 100).toFixed(2)}.`,
    };
  }

  return { valid: true, sumCents, diffCents: 0 };
}

/**
 * Computes each member's running paid, consumed, and net balance.
 * Edge case guaranteed:
 * - Same person pays and is part of the split -> paid += amount, consumed += ownShare -> net += (amount - ownShare). They never owe themselves.
 * - Partial participation -> only members in `shares` have consumed incremented.
 * - Recorded settlements reduce outstanding balances cleanly.
 */
export function computeMemberBalances(
  members: TripMember[],
  expenses: TripExpense[],
  recordedSettlements: TripSettlement[] = []
): MemberBalance[] {
  const map = new Map<string, MemberBalance>();

  for (const m of members) {
    map.set(m.id, {
      memberId: m.id,
      name: m.name,
      role: m.role,
      status: m.status,
      avatarColor: m.avatarColor,
      totalPaidCents: 0,
      totalConsumedCents: 0,
      settledOutCents: 0,
      settledInCents: 0,
      rawNetCents: 0,
      netBalanceCents: 0,
    });
  }

  for (const exp of expenses) {
    const payer = map.get(exp.paidByMemberId);
    if (payer) {
      payer.totalPaidCents += exp.amountCents;
    }

    for (const [memberId, shareCents] of Object.entries(exp.shares)) {
      const target = map.get(memberId);
      if (target && shareCents > 0) {
        target.totalConsumedCents += shareCents;
      }
    }
  }

  for (const st of recordedSettlements) {
    const from = map.get(st.fromMemberId);
    const to = map.get(st.toMemberId);
    if (from && to && st.amountCents > 0) {
      from.settledOutCents += st.amountCents;
      to.settledInCents += st.amountCents;
    }
  }

  return Array.from(map.values()).map((entry) => {
    const rawNetCents = entry.totalPaidCents - entry.totalConsumedCents;
    const netBalanceCents = rawNetCents + entry.settledOutCents - entry.settledInCents;
    return {
      ...entry,
      rawNetCents,
      netBalanceCents,
    };
  });
}

/**
 * Computes a minimised settlement plan (debt simplification) from member net balances.
 * - Eliminates circular debts (A->B->C->A yields net 0 for all -> 0 transactions).
 * - Step 1: Exact offsetting pair elimination (if debtor owes X and creditor is owed exactly X, settle in 1 transfer).
 * - Step 2: Deterministic largest-debtor to largest-creditor greedy matching (guarantees <= N-1 transfers, exact cent conservation).
 */
export function simplifyDebts(balances: MemberBalance[]): SettlementTransfer[] {
  interface Node {
    memberId: string;
    name: string;
    amount: number; // positive magnitude
  }

  const creditors: Node[] = [];
  const debtors: Node[] = [];

  for (const b of balances) {
    if (b.netBalanceCents > 0) {
      creditors.push({ memberId: b.memberId, name: b.name, amount: b.netBalanceCents });
    } else if (b.netBalanceCents < 0) {
      debtors.push({ memberId: b.memberId, name: b.name, amount: -b.netBalanceCents });
    }
  }

  // Deterministic tie-breaking by memberId
  const sortDesc = (a: Node, b: Node) => b.amount - a.amount || a.memberId.localeCompare(b.memberId);
  creditors.sort(sortDesc);
  debtors.sort(sortDesc);

  const transfers: SettlementTransfer[] = [];

  // Phase 1: Exact-amount pair matching (reduces transfer count when independent sub-groups cancel out)
  for (let dIdx = debtors.length - 1; dIdx >= 0; dIdx--) {
    const d = debtors[dIdx];
    const cIdx = creditors.findIndex((c) => c.amount === d.amount);
    if (cIdx !== -1) {
      const c = creditors[cIdx];
      transfers.push({
        id: `settle_${d.memberId}_to_${c.memberId}_${d.amount}`,
        fromMemberId: d.memberId,
        fromName: d.name,
        toMemberId: c.memberId,
        toName: c.name,
        amountCents: d.amount,
      });
      debtors.splice(dIdx, 1);
      creditors.splice(cIdx, 1);
    }
  }

  // Phase 2: Largest debtor pays largest creditor until all balances hit 0
  let guard = 0;
  while (debtors.length > 0 && creditors.length > 0 && guard < 1000) {
    guard += 1;
    debtors.sort(sortDesc);
    creditors.sort(sortDesc);

    const d = debtors[0];
    const c = creditors[0];
    const settleAmount = Math.min(d.amount, c.amount);

    if (settleAmount > 0) {
      transfers.push({
        id: `settle_${d.memberId}_to_${c.memberId}_${settleAmount}`,
        fromMemberId: d.memberId,
        fromName: d.name,
        toMemberId: c.memberId,
        toName: c.name,
        amountCents: settleAmount,
      });
    }

    d.amount -= settleAmount;
    c.amount -= settleAmount;

    if (d.amount === 0) debtors.shift();
    if (c.amount === 0) creditors.shift();
  }

  return transfers;
}

/**
 * Counts how many raw pairwise IOU entries exist before simplification (for showing simplification savings).
 */
export function countRawPairwiseDebts(expenses: TripExpense[]): number {
  const pairs = new Set<string>();
  for (const exp of expenses) {
    for (const [memberId, shareCents] of Object.entries(exp.shares)) {
      if (shareCents > 0 && memberId !== exp.paidByMemberId) {
        pairs.add(`${memberId}->${exp.paidByMemberId}`);
      }
    }
  }
  return pairs.size;
}

/**
 * Builds complete end-of-trip / live analytics & settlement summary.
 */
export function computeTripAnalytics(
  members: TripMember[],
  expenses: TripExpense[],
  recordedSettlements: TripSettlement[],
  tripStartDate: string
): TripAnalyticsSummary {
  const balances = computeMemberBalances(members, expenses, recordedSettlements);
  const settlements = simplifyDebts(balances);

  let totalSpendCents = 0;
  let fixedCostCents = 0;
  let variableCostCents = 0;

  const categoryTotals = new Map<ExpenseCategory, { amountCents: number; count: number }>();
  const dayTotals = new Map<string, { amountCents: number; count: number }>();

  for (const exp of expenses) {
    totalSpendCents += exp.amountCents;
    if (exp.isFixedCost) {
      fixedCostCents += exp.amountCents;
    } else {
      variableCostCents += exp.amountCents;
    }

    const cat = categoryTotals.get(exp.category) || { amountCents: 0, count: 0 };
    cat.amountCents += exp.amountCents;
    cat.count += 1;
    categoryTotals.set(exp.category, cat);

    const dateKey = extractDateKey(exp.date);
    const day = dayTotals.get(dateKey) || { amountCents: 0, count: 0 };
    day.amountCents += exp.amountCents;
    day.count += 1;
    dayTotals.set(dateKey, day);
  }

  const categoryBreakdown: CategoryBreakdownItem[] = (Object.keys(CATEGORY_META) as ExpenseCategory[])
    .map((category) => {
      const entry = categoryTotals.get(category) || { amountCents: 0, count: 0 };
      const percentage = totalSpendCents > 0 ? Math.round((entry.amountCents / totalSpendCents) * 1000) / 10 : 0;
      return {
        category,
        label: CATEGORY_META[category].label,
        color: CATEGORY_META[category].color,
        amountCents: entry.amountCents,
        percentage,
        count: entry.count,
      };
    })
    .filter((item) => item.amountCents > 0)
    .sort((a, b) => b.amountCents - a.amountCents);

  const startMs = Date.parse(`${extractDateKey(tripStartDate)}T00:00:00Z`);
  const dailyTrend: DailySpendItem[] = Array.from(dayTotals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, entry]) => {
      const dayMs = Date.parse(`${dateKey}T00:00:00Z`);
      const dayOffset =
        !Number.isNaN(startMs) && !Number.isNaN(dayMs)
          ? Math.floor((dayMs - startMs) / 86_400_000) + 1
          : 0;
      const dayLabel = dayOffset >= 1 ? `Day ${dayOffset} (${dateKey.slice(5)})` : dateKey;
      return {
        dateKey,
        dayLabel,
        amountCents: entry.amountCents,
        count: entry.count,
      };
    });

  const participantCount = Math.max(1, members.length);
  const averagePerActiveMemberCents = Math.round(totalSpendCents / participantCount);

  return {
    totalSpendCents,
    fixedCostCents,
    variableCostCents,
    averagePerActiveMemberCents,
    expenseCount: expenses.length,
    rawPairwiseDebtCount: countRawPairwiseDebts(expenses),
    simplifiedTransferCount: settlements.length,
    categoryBreakdown,
    dailyTrend,
    balances,
    settlements,
  };
}

// Deterministic reference rates relative to 1 USD (editable by the traveler in UI)
const UNITS_PER_USD: Record<CurrencyCode, number> = {
  USD: 1,
  INR: 84.5,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 152,
  AED: 3.67,
  SGD: 1.34,
  AUD: 1.53,
  CAD: 1.39,
};

/**
 * Returns a clean, deterministic reference exchange rate: 1 `from` = X `to`.
 */
export function getDefaultExchangeRate(from: CurrencyCode, to: CurrencyCode): number {
  if (from === to) return 1;
  const fromPerUsd = UNITS_PER_USD[from] || 1;
  const toPerUsd = UNITS_PER_USD[to] || 1;
  const raw = toPerUsd / fromPerUsd;
  return Number(raw.toFixed(raw >= 10 ? 2 : 4));
}

/**
 * Converts a foreign-currency minor-unit integer amount into exact base-currency integer cents.
 */
export function convertForeignAmountToBaseCents(foreignCents: number, exchangeRate: number): number {
  if (!Number.isInteger(foreignCents) || foreignCents <= 0 || !Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    return NaN;
  }
  return Math.round(foreignCents * exchangeRate);
}

export interface BudgetMetrics {
  budgetCents: number;
  spentCents: number;
  remainingCents: number; // negative when over budget
  percentUsed: number; // e.g., 83.0
  clampedPercent: number; // 0..100 for bar width
  tripDays: number;
  dailyBurnRateCents: number;
  dailyBudgetAllowanceCents: number;
  status: 'on-track' | 'approaching' | 'over';
}

/**
 * Computes Trip Budget Guardrail and daily burn-rate metrics cleanly in integer cents.
 */
export function computeBudgetMetrics(
  totalSpendCents: number,
  budgetCents: number | undefined,
  startDate: string,
  endDate: string
): BudgetMetrics | null {
  if (!budgetCents || !Number.isInteger(budgetCents) || budgetCents <= 0) {
    return null;
  }
  const startMs = Date.parse(`${extractDateKey(startDate)}T00:00:00Z`);
  const endMs = Date.parse(`${extractDateKey(endDate)}T00:00:00Z`);
  const tripDays =
    !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs
      ? Math.floor((endMs - startMs) / 86_400_000) + 1
      : 1;

  const remainingCents = budgetCents - totalSpendCents;
  const percentUsed = Math.round((totalSpendCents / budgetCents) * 1000) / 10;
  const clampedPercent = Math.min(100, Math.max(0, percentUsed));
  const dailyBurnRateCents = Math.round(totalSpendCents / tripDays);
  const dailyBudgetAllowanceCents = Math.round(budgetCents / tripDays);
  const status: BudgetMetrics['status'] =
    percentUsed > 100 ? 'over' : percentUsed >= 85 ? 'approaching' : 'on-track';

  return {
    budgetCents,
    spentCents: totalSpendCents,
    remainingCents,
    percentUsed,
    clampedPercent,
    tripDays,
    dailyBurnRateCents,
    dailyBudgetAllowanceCents,
    status,
  };
}

