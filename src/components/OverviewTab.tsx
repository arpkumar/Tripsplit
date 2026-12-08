import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  MapPin,
  Shield,
  TrendingUp,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useTripStore } from '../context/TripStoreContext';
import { computeBudgetMetrics, computeTripAnalytics, formatCents } from '../utils/ledger';

interface OverviewTabProps {
  onOpenAddMember: () => void;
  onOpenJoinTrip: () => void;
  onGoToTab: (tab: 'overview' | 'route' | 'expenses' | 'analytics' | 'sync') => void;
}

export function OverviewTab({ onOpenAddMember, onOpenJoinTrip, onGoToTab }: OverviewTabProps) {
  const { activeBundle, actingMember, isCurrentAdmin, updateMember, notify } = useTripStore();
  const { trip, members, stops, expenses, settlements } = activeBundle;

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [leaveEditorId, setLeaveEditorId] = useState<string | null>(null);
  const [leaveDateInput, setLeaveDateInput] = useState(`${trip.endDate}T12:00`);

  const analytics = useMemo(
    () => computeTripAnalytics(members, expenses, settlements, trip.startDate),
    [members, expenses, settlements, trip.startDate]
  );

  const budgetMetrics = useMemo(
    () => computeBudgetMetrics(analytics.totalSpendCents, trip.budgetCents, trip.startDate, trip.endDate),
    [analytics.totalSpendCents, trip.budgetCents, trip.startDate, trip.endDate]
  );

  const maxAbsBalanceCents = useMemo(
    () => Math.max(1, ...analytics.balances.map((b) => Math.abs(b.netBalanceCents))),
    [analytics.balances]
  );

  const shareableUrl = `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(trip.joinCode)}`;

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2000);
      }
      notify('success', type === 'code' ? `Copied join code ${trip.joinCode}.` : 'Copied shareable invite link.');
    } catch {
      notify('info', `Shareable ${type}: ${text}`);
    }
  };

  const handleConfirmLeft = async (memberId: string) => {
    const member = members.find((m) => m.id === memberId);
    if (member && leaveDateInput.slice(0, 10) < member.joinedAt.slice(0, 10)) {
      notify('error', `Exit date cannot be earlier than ${member.name}'s join date (${member.joinedAt.slice(0, 10)}).`);
      return;
    }
    await updateMember(memberId, { status: 'left', leftAt: leaveDateInput });
    setLeaveEditorId(null);
  };

  return (
    <div className="space-y-6">
      {/* 4-column Interactive KPI Strip */}
      <section aria-label="Trip summary metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={() => onGoToTab('expenses')}
          className="group text-left bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs dark:shadow-none hover:border-blue-300 dark:hover:border-blue-700 transition-all duration-150"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Total Trip Spend</span>
            <Wallet className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-2 whitespace-nowrap">
            {formatCents(analytics.totalSpendCents, trip.baseCurrency)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 truncate">
            {analytics.expenseCount} {analytics.expenseCount === 1 ? 'expense' : 'expenses'} · Fixed {formatCents(analytics.fixedCostCents, trip.baseCurrency)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onGoToTab('analytics')}
          className="group text-left bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs dark:shadow-none hover:border-blue-300 dark:hover:border-blue-700 transition-all duration-150"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Avg. Spend / Member</span>
            <Users className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-2 whitespace-nowrap">
            {formatCents(analytics.averagePerActiveMemberCents, trip.baseCurrency)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 truncate">
            {members.filter((m) => m.status === 'active').length} active · {members.length} total travelers
          </div>
        </button>

        <button
          type="button"
          onClick={() => onGoToTab('route')}
          className="group text-left bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs dark:shadow-none hover:border-blue-300 dark:hover:border-blue-700 transition-all duration-150"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Multi-Stop Route</span>
            <MapPin className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-2 whitespace-nowrap">
            {stops.length} stops
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 truncate">
            {stops.map((s) => s.name).join(' → ')}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onGoToTab('analytics')}
          className="group text-left bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs dark:shadow-none hover:border-blue-300 dark:hover:border-blue-700 transition-all duration-150"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Settlement Plan</span>
            <ArrowLeftRight className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-2 whitespace-nowrap">
            {analytics.simplifiedTransferCount} {analytics.simplifiedTransferCount === 1 ? 'transfer' : 'transfers'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 truncate">
            Simplified from {analytics.rawPairwiseDebtCount} raw splits
          </div>
        </button>
      </section>

      {/* Trip Budget Guardrail & Daily Burn-Rate Tracker */}
      {budgetMetrics && (
        <section
          aria-label="Trip budget guardrail"
          className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-5 shadow-xs dark:shadow-none space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Trip Budget Guardrail
              </h2>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-medium ${
                  budgetMetrics.status === 'over'
                    ? 'text-red-700 dark:text-red-400'
                    : budgetMetrics.status === 'approaching'
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {budgetMetrics.status === 'on-track' ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                {budgetMetrics.status === 'over'
                  ? 'Over budget'
                  : budgetMetrics.status === 'approaching'
                    ? 'Approaching limit'
                    : 'On track'}
              </span>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <strong className="text-slate-900 dark:text-slate-100">
                {formatCents(budgetMetrics.spentCents, trip.baseCurrency)}
              </strong>{' '}
              / {formatCents(budgetMetrics.budgetCents, trip.baseCurrency)} ({budgetMetrics.percentUsed}%)
            </div>
          </div>

          <div
            className="relative w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(budgetMetrics.percentUsed)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Trip budget utilization"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                budgetMetrics.status === 'over'
                  ? 'bg-red-600 dark:bg-red-500'
                  : budgetMetrics.status === 'approaching'
                    ? 'bg-amber-600 dark:bg-amber-500'
                    : 'bg-blue-700 dark:bg-blue-500'
              }`}
              style={{ width: `${budgetMetrics.clampedPercent}%` }}
            />
            <span
              aria-hidden="true"
              title="80% warning threshold"
              className="absolute top-0 bottom-0 left-[80%] w-px bg-slate-400/60 dark:bg-slate-500/60"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              {budgetMetrics.remainingCents >= 0
                ? `${formatCents(budgetMetrics.remainingCents, trip.baseCurrency)} remaining`
                : `Exceeded by ${formatCents(Math.abs(budgetMetrics.remainingCents), trip.baseCurrency)}`}
            </span>
            <span className="font-mono tabular-nums">
              Daily burn: {formatCents(budgetMetrics.dailyBurnRateCents, trip.baseCurrency)}/day · Target:{' '}
              {formatCents(budgetMetrics.dailyBudgetAllowanceCents, trip.baseCurrency)}/day ({budgetMetrics.tripDays}{' '}
              {budgetMetrics.tripDays === 1 ? 'day' : 'days'})
            </span>
          </div>
        </section>
      )}

      {/* Main 2-column split: Live Running Balances + Invite & Group Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Live Balances Table */}
        <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-xs dark:shadow-none overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Live Running Balances</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Real-time net position accounting for late joiners, early leavers, and recorded settlements
              </p>
            </div>
            <button
              type="button"
              onClick={() => onGoToTab('analytics')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 transition-colors whitespace-nowrap shrink-0"
            >
              View settlement plan
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-6">Member</th>
                  <th className="py-3 px-4 text-right">Paid</th>
                  <th className="py-3 px-4 text-right">Consumed</th>
                  <th className="py-3 px-6 text-right">Net Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 text-sm">
                {analytics.balances.map((b) => {
                  const memberRecord = members.find((m) => m.id === b.memberId);
                  const isOwed = b.netBalanceCents > 0;
                  const owes = b.netBalanceCents < 0;
                  const barPct = Math.min(100, Math.round((Math.abs(b.netBalanceCents) / maxAbsBalanceCents) * 100));

                  return (
                    <tr key={b.memberId} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3.5 px-6">
                        <div className="flex items-center gap-3">
                          <span
                            className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0 shadow-2xs"
                            style={{ backgroundColor: b.avatarColor }}
                            aria-hidden="true"
                          >
                            {b.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{b.name}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {b.role === 'admin' ? 'Trip Admin' : 'Member'}
                              {' · '}
                              Joined {memberRecord?.joinedAt.slice(0, 10)}
                              {b.status === 'left' && memberRecord?.leftAt ? ` · Left ${memberRecord.leftAt.slice(0, 10)}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatCents(b.totalPaidCents, trip.baseCurrency)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatCents(b.totalConsumedCents, trip.baseCurrency)}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <div className="inline-flex flex-col items-end min-w-[110px]">
                          <div
                            className={`font-mono tabular-nums font-semibold ${
                              isOwed
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : owes
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {isOwed ? '+' : ''}
                            {formatCents(b.netBalanceCents, trip.baseCurrency)}
                          </div>
                          <div className="flex items-center justify-end gap-2 mt-1 w-full">
                            <span
                              className={`text-[11px] ${
                                isOwed
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : owes
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {isOwed ? 'Gets back' : owes ? 'Owes' : 'Settled up'}
                            </span>
                            {(isOwed || owes) && (
                              <span
                                aria-hidden="true"
                                className="w-12 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden inline-flex justify-end shrink-0"
                              >
                                <span
                                  className={`h-full rounded-full ${
                                    isOwed ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-red-600 dark:bg-red-400'
                                  }`}
                                  style={{ width: `${Math.max(12, barPct)}%` }}
                                />
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Shareable Invite & Trip Settings Card */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 shadow-xs dark:shadow-none space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Invite Collaborators</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              Anyone joining mid-trip via link or code automatically has their join time recorded.
            </p>
          </div>

          <div className="space-y-3.5">
            <div>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Trip join code</div>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 text-sm font-mono font-semibold tracking-widest bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 select-all">
                  {trip.joinCode}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(trip.joinCode, 'code')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCode ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Shareable invite link</div>
              <button
                type="button"
                onClick={() => copyText(shareableUrl, 'link')}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/80 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                {copiedLink ? 'Invite link copied' : 'Copy shareable invite link'}
              </button>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-2">
              <button
                type="button"
                onClick={onOpenJoinTrip}
                className="w-full px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Join another trip with a code
              </button>
              {isCurrentAdmin && (
                <button
                  type="button"
                  onClick={onOpenAddMember}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-white dark:text-slate-950 bg-slate-900 dark:bg-slate-100 rounded-lg hover:bg-slate-800 dark:hover:bg-white transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add member manually (Admin)
                </button>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Group Member Roster & Early-Leaver / Role Controls */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-xs dark:shadow-none overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Group Roster & Participation Timeline</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mark members as left/inactive from a specific date so they are never charged for later expenses
            </p>
          </div>
          {isCurrentAdmin && (
            <button
              type="button"
              onClick={onOpenAddMember}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add member
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
          {members.map((member) => {
            const isSelf = actingMember?.id === member.id;
            const canToggleLeave = isCurrentAdmin || isSelf;
            const editingLeave = leaveEditorId === member.id;
            const joinedLate = member.joinedAt.slice(0, 10) > trip.startDate;

            return (
              <div
                key={member.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span
                    className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
                    style={{ backgroundColor: member.avatarColor }}
                    aria-hidden="true"
                  >
                    {member.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                      <span className="truncate">{member.name}</span>
                      {isSelf && <span className="text-xs font-normal text-blue-700 dark:text-blue-400 shrink-0">· Current view</span>}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{member.role === 'admin' ? 'Trip Admin' : 'Member'}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          member.status === 'active'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : 'text-amber-700 dark:text-amber-400 font-medium'
                        }
                      >
                        {member.status === 'active' ? 'Active' : `Left on ${member.leftAt?.slice(0, 10) || 'recorded date'}`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Joined {member.joinedAt.replace('T', ' ')}
                        {joinedLate ? ' (Late joiner)' : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {editingLeave ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor={`leave-date-${member.id}`} className="sr-only">
                        Leave date for {member.name}
                      </label>
                      <input
                        id={`leave-date-${member.id}`}
                        type="datetime-local"
                        value={leaveDateInput}
                        onChange={(e) => setLeaveDateInput(e.target.value)}
                        className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => handleConfirmLeft(member.id)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-amber-700 rounded-lg hover:bg-amber-800 transition-colors whitespace-nowrap"
                      >
                        Confirm exit
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeaveEditorId(null)}
                        className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      {isCurrentAdmin && !isSelf && (
                        <button
                          type="button"
                          onClick={() =>
                            updateMember(member.id, { role: member.role === 'admin' ? 'member' : 'admin' })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          <Shield className="w-3.5 h-3.5" />
                          {member.role === 'admin' ? 'Demote to Member' : 'Make Admin'}
                        </button>
                      )}
                      {canToggleLeave && member.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => {
                            setLeaveDateInput(`${trip.endDate}T12:00`);
                            setLeaveEditorId(member.id);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors whitespace-nowrap"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                          Mark left early
                        </button>
                      )}
                      {isCurrentAdmin && member.status === 'left' && (
                        <button
                          type="button"
                          onClick={() => updateMember(member.id, { status: 'active', leftAt: undefined })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/80 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors whitespace-nowrap"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Re-activate
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
