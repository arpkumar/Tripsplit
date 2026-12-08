import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBudgetMetrics,
  computeEqualShares,
  computeMemberBalances,
  computeTripAnalytics,
  convertForeignAmountToBaseCents,
  evaluateMemberEligibility,
  getDefaultExchangeRate,
  parseAmountToCents,
  simplifyDebts,
  validateExactShares,
} from './ledger';
import { createRajasthanDemoBundle } from '../data/demoTrip';
import type { TripExpense, TripMember } from '../types/trip';

function makeMember(overrides: Partial<TripMember> & { id: string; name: string }): TripMember {
  return {
    tripId: 't1',
    userId: overrides.id,
    role: 'member',
    status: 'active',
    joinedAt: '2026-12-01T08:00',
    avatarColor: '#1d4ed8',
    version: 1,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
    ...overrides,
  };
}

test('Edge Case 1 & 2: Late joiners and early leavers are automatically excluded with admin override flag', () => {
  const members = [
    makeMember({ id: 'aman', name: 'Aman', role: 'admin', joinedAt: '2026-12-10T06:00' }),
    makeMember({ id: 'riya', name: 'Riya', joinedAt: '2026-12-10T06:00', status: 'left', leftAt: '2026-12-12T18:00' }),
    makeMember({ id: 'neha', name: 'Neha', joinedAt: '2026-12-13T09:00' }),
  ];

  // Day 2 expense: Aman & Riya eligible, Neha excluded (joined Day 4)
  const day2 = evaluateMemberEligibility(members, '2026-12-11T20:00', false);
  assert.equal(day2.find((e) => e.member.id === 'aman')?.eligibleByDefault, true);
  assert.equal(day2.find((e) => e.member.id === 'riya')?.eligibleByDefault, true);
  assert.equal(day2.find((e) => e.member.id === 'neha')?.eligibleByDefault, false);
  assert.equal(day2.find((e) => e.member.id === 'neha')?.canAdminOverride, true);

  // Day 4 expense: Aman & Neha eligible, Riya excluded (left Day 3)
  const day4 = evaluateMemberEligibility(members, '2026-12-13T12:00', false);
  assert.equal(day4.find((e) => e.member.id === 'aman')?.eligibleByDefault, true);
  assert.equal(day4.find((e) => e.member.id === 'neha')?.eligibleByDefault, true);
  assert.equal(day4.find((e) => e.member.id === 'riya')?.eligibleByDefault, false);
  assert.match(day4.find((e) => e.member.id === 'riya')?.reason || '', /Left trip/);
});

test('Edge Case 5: Amounts that do not divide evenly sum strictly to exact total in integer cents', () => {
  for (const [amountCents, participants] of [
    [10_000, ['a', 'b', 'c']], // ₹100.00 / 3 -> 33.34 + 33.33 + 33.33
    [100_000, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7']], // ₹1,000 / 7
    [1, ['x', 'y', 'z']], // ₹0.01 / 3 -> 0.01 + 0 + 0
    [99_999, ['p1', 'p2', 'p3', 'p4']],
  ] as const) {
    const shares = computeEqualShares(amountCents, [...participants], participants[0]);
    const total = Object.values(shares).reduce((acc, v) => acc + v, 0);
    assert.equal(total, amountCents);
    const vals = Object.values(shares);
    assert.ok(Math.max(...vals) - Math.min(...vals) <= 1, 'Shares must differ by at most 1 cent');
  }

  // Exact split validation catches even 1-cent mismatch
  assert.equal(validateExactShares(10_000, { a: 5000, b: 4999 }).valid, false);
  assert.equal(validateExactShares(10_000, { a: 5000, b: 5000 }).valid, true);
  assert.equal(parseAmountToCents('1234.56'), 123456);
  assert.ok(Number.isNaN(parseAmountToCents('-10')));
});

test('Edge Case 3 & 4: Partial participation and payer-in-split never owe themselves', () => {
  const members = [
    makeMember({ id: 'a', name: 'Aman' }),
    makeMember({ id: 'b', name: 'Riya' }),
    makeMember({ id: 'c', name: 'Karan' }),
  ];

  const expenses: TripExpense[] = [
    {
      id: 'e1',
      tripId: 't1',
      title: 'Coffee for Aman and Riya only',
      amountCents: 60_000, // ₹600
      category: 'food',
      date: '2026-12-01T10:00',
      paidByMemberId: 'a',
      splitType: 'equal',
      isFixedCost: false,
      participantMemberIds: ['a', 'b'],
      shares: { a: 30_000, b: 30_000 },
      adminOverrideMemberIds: [],
      stopId: '',
      notes: '',
      createdBy: 'a',
      version: 1,
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    },
  ];

  const balances = computeMemberBalances(members, expenses);
  // Aman paid 600, consumed 300 -> net +300 (does NOT owe themselves 300)
  assert.equal(balances.find((m) => m.memberId === 'a')?.netBalanceCents, 30_000);
  // Riya paid 0, consumed 300 -> net -300
  assert.equal(balances.find((m) => m.memberId === 'b')?.netBalanceCents, -30_000);
  // Karan not part of split -> 0 paid, 0 consumed, 0 net
  assert.equal(balances.find((m) => m.memberId === 'c')?.totalConsumedCents, 0);
  assert.equal(balances.find((m) => m.memberId === 'c')?.netBalanceCents, 0);

  const transfers = simplifyDebts(balances);
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].fromMemberId, 'b');
  assert.equal(transfers[0].toMemberId, 'a');
  assert.equal(transfers[0].amountCents, 30_000);
});

test('Edge Case 6: Circular debts (A -> B -> C -> A) simplify completely to zero transfers', () => {
  const members = [
    makeMember({ id: 'a', name: 'A' }),
    makeMember({ id: 'b', name: 'B' }),
    makeMember({ id: 'c', name: 'C' }),
  ];

  const expenses: TripExpense[] = [
    {
      id: 'e1',
      tripId: 't1',
      title: 'A pays for B',
      amountCents: 50_000,
      category: 'food',
      date: '2026-12-01T10:00',
      paidByMemberId: 'a',
      splitType: 'exact',
      isFixedCost: false,
      participantMemberIds: ['b'],
      shares: { b: 50_000 },
      adminOverrideMemberIds: [],
      stopId: '',
      notes: '',
      createdBy: 'a',
      version: 1,
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'e2',
      tripId: 't1',
      title: 'B pays for C',
      amountCents: 50_000,
      category: 'food',
      date: '2026-12-01T11:00',
      paidByMemberId: 'b',
      splitType: 'exact',
      isFixedCost: false,
      participantMemberIds: ['c'],
      shares: { c: 50_000 },
      adminOverrideMemberIds: [],
      stopId: '',
      notes: '',
      createdBy: 'b',
      version: 1,
      createdAt: '2026-12-01T11:00:00Z',
      updatedAt: '2026-12-01T11:00:00Z',
    },
    {
      id: 'e3',
      tripId: 't1',
      title: 'C pays for A',
      amountCents: 50_000,
      category: 'food',
      date: '2026-12-01T12:00',
      paidByMemberId: 'c',
      splitType: 'exact',
      isFixedCost: false,
      participantMemberIds: ['a'],
      shares: { a: 50_000 },
      adminOverrideMemberIds: [],
      stopId: '',
      notes: '',
      createdBy: 'c',
      version: 1,
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    },
  ];

  const balances = computeMemberBalances(members, expenses);
  assert.deepEqual(
    balances.map((b) => b.netBalanceCents),
    [0, 0, 0]
  );
  const transfers = simplifyDebts(balances);
  assert.equal(transfers.length, 0);
});

test('Rajasthan Demo Scenario produces exact balances, excludes Neha from Day 1-3, and conserves money', () => {
  const demo = createRajasthanDemoBundle();
  const summary = computeTripAnalytics(demo.members, demo.expenses, demo.settlements, demo.trip.startDate);

  // Total = 9000 + 2850 + 2400 + 3300 + 1200 + 2000 = ₹20,750
  assert.equal(summary.totalSpendCents, 2_075_000);

  // Neha joined Day 4 -> only charged for ₹1,200/4 (₹300) + ₹2,000/4 (₹500) = ₹800 (80,000 cents)
  const neha = summary.balances.find((b) => b.memberId === 'mem-neha');
  assert.equal(neha?.totalConsumedCents, 80_000);
  assert.equal(neha?.netBalanceCents, -80_000);

  // Sum of all net balances must ALWAYS be strictly 0
  const sumNets = summary.balances.reduce((acc, b) => acc + b.netBalanceCents, 0);
  assert.equal(sumNets, 0);

  // Applying all simplified settlement transfers brings every single member's net balance to 0
  const postBalances = new Map(summary.balances.map((b) => [b.memberId, b.netBalanceCents]));
  for (const t of summary.settlements) {
    postBalances.set(t.fromMemberId, (postBalances.get(t.fromMemberId) || 0) + t.amountCents);
    postBalances.set(t.toMemberId, (postBalances.get(t.toMemberId) || 0) - t.amountCents);
  }
  for (const net of postBalances.values()) {
    assert.equal(net, 0);
  }
  assert.ok(summary.settlements.length <= demo.members.length - 1);
});

test('Pre-trip upfront fixed booking keeps Day-1 members eligible while excluding Day-4 late joiners', () => {
  const members = [
    makeMember({ id: 'aman', name: 'Aman', role: 'admin', joinedAt: '2026-12-10T06:00' }),
    makeMember({ id: 'riya', name: 'Riya', joinedAt: '2026-12-10T06:00' }),
    makeMember({ id: 'neha', name: 'Neha', joinedAt: '2026-12-13T09:00' }),
  ];

  // Hotel booked 5 days BEFORE trip start (2026-12-05 for trip starting 2026-12-10)
  const elig = evaluateMemberEligibility(members, '2026-12-05T15:00', true, '2026-12-10');
  assert.equal(elig.find((e) => e.member.id === 'aman')?.eligibleByDefault, true);
  assert.equal(elig.find((e) => e.member.id === 'riya')?.eligibleByDefault, true);
  assert.equal(elig.find((e) => e.member.id === 'neha')?.eligibleByDefault, false);
  assert.equal(elig.find((e) => e.member.id === 'neha')?.canAdminOverride, true);
});

test('Payer paying solely for themselves yields net 0 and zero transfers', () => {
  const members = [
    makeMember({ id: 'a', name: 'Aman' }),
    makeMember({ id: 'b', name: 'Riya' }),
  ];
  const expenses: TripExpense[] = [
    {
      id: 'e-self',
      tripId: 't1',
      title: 'Personal souvenir',
      amountCents: 45_000,
      category: 'shopping',
      date: '2026-12-02T14:00',
      paidByMemberId: 'a',
      splitType: 'exact',
      isFixedCost: false,
      participantMemberIds: ['a'],
      shares: { a: 45_000 },
      adminOverrideMemberIds: [],
      stopId: '',
      notes: '',
      createdBy: 'a',
      version: 1,
      createdAt: '2026-12-02T14:00:00Z',
      updatedAt: '2026-12-02T14:00:00Z',
    },
  ];
  const balances = computeMemberBalances(members, expenses);
  assert.equal(balances.find((m) => m.memberId === 'a')?.netBalanceCents, 0);
  assert.equal(balances.find((m) => m.memberId === 'b')?.netBalanceCents, 0);
  assert.equal(simplifyDebts(balances).length, 0);
});

test('Asymmetric circular debts simplify minimally and recording/undoing settlements updates net balances cleanly', () => {
  const members = [
    makeMember({ id: 'a', name: 'A' }),
    makeMember({ id: 'b', name: 'B' }),
    makeMember({ id: 'c', name: 'C' }),
  ];
  // A pays 100 for B, B pays 60 for C, C pays 40 for A
  // Net: A = +100 - 40 = +60, B = +60 - 100 = -40, C = +40 - 60 = -20
  const expenses: TripExpense[] = [
    {
      id: 'e1', tripId: 't1', title: 'A->B', amountCents: 10_000, category: 'food', date: '2026-12-01T10:00',
      paidByMemberId: 'a', splitType: 'exact', isFixedCost: false, participantMemberIds: ['b'], shares: { b: 10_000 },
      adminOverrideMemberIds: [], stopId: '', notes: '', createdBy: 'a', version: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'e2', tripId: 't1', title: 'B->C', amountCents: 6_000, category: 'food', date: '2026-12-01T11:00',
      paidByMemberId: 'b', splitType: 'exact', isFixedCost: false, participantMemberIds: ['c'], shares: { c: 6_000 },
      adminOverrideMemberIds: [], stopId: '', notes: '', createdBy: 'b', version: 1, createdAt: '2026-12-01T11:00:00Z', updatedAt: '2026-12-01T11:00:00Z',
    },
    {
      id: 'e3', tripId: 't1', title: 'C->A', amountCents: 4_000, category: 'food', date: '2026-12-01T12:00',
      paidByMemberId: 'c', splitType: 'exact', isFixedCost: false, participantMemberIds: ['a'], shares: { a: 4_000 },
      adminOverrideMemberIds: [], stopId: '', notes: '', createdBy: 'c', version: 1, createdAt: '2026-12-01T12:00:00Z', updatedAt: '2026-12-01T12:00:00Z',
    },
  ];

  const beforeSettlement = computeMemberBalances(members, expenses, []);
  const plan = simplifyDebts(beforeSettlement);
  assert.equal(plan.length, 2);
  assert.equal(plan.reduce((s, t) => s + t.amountCents, 0), 6_000);

  // Record B -> A (4,000 cents)
  const afterPartial = computeMemberBalances(members, expenses, [
    {
      id: 'stl-1', tripId: 't1', fromMemberId: 'b', toMemberId: 'a', amountCents: 4_000,
      settledAt: '2026-12-02T10:00', markedBy: 'a', createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z',
    },
  ]);
  const remainingPlan = simplifyDebts(afterPartial);
  assert.equal(remainingPlan.length, 1);
  assert.equal(remainingPlan[0].fromMemberId, 'c');
  assert.equal(remainingPlan[0].toMemberId, 'a');
  assert.equal(remainingPlan[0].amountCents, 2_000);
});

test('Multi-currency converter and Trip Budget Guardrail helpers compute exact integer cents', () => {
  assert.equal(getDefaultExchangeRate('USD', 'USD'), 1);
  const usdToInr = getDefaultExchangeRate('USD', 'INR');
  assert.ok(usdToInr > 50);
  // $45.00 @ 84.50 = ₹3,802.50 -> 380250 cents
  assert.equal(convertForeignAmountToBaseCents(4500, 84.5), 380_250);
  assert.ok(Number.isNaN(convertForeignAmountToBaseCents(0, 84.5)));
  assert.ok(Number.isNaN(convertForeignAmountToBaseCents(4500, -1)));

  // Budget Guardrail states: on-track, approaching (>=85%), over (>100%), and unset
  assert.equal(computeBudgetMetrics(100_000, undefined, '2026-12-10', '2026-12-15'), null);
  const onTrack = computeBudgetMetrics(2_075_000, 2_500_000, '2026-12-10', '2026-12-15');
  assert.equal(onTrack?.status, 'on-track');
  assert.equal(onTrack?.tripDays, 6);
  assert.equal(onTrack?.remainingCents, 425_000);

  const approaching = computeBudgetMetrics(2_200_000, 2_500_000, '2026-12-10', '2026-12-15');
  assert.equal(approaching?.status, 'approaching');

  const over = computeBudgetMetrics(2_750_000, 2_500_000, '2026-12-10', '2026-12-15');
  assert.equal(over?.status, 'over');
  assert.equal(over?.remainingCents, -250_000);
  assert.equal(over?.clampedPercent, 100);
});

