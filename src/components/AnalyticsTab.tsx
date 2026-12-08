import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  MessageSquare,
  Printer,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import { useTripStore } from '../context/TripStoreContext';
import { useTheme } from '../context/ThemeContext';
import { computeBudgetMetrics, computeTripAnalytics, formatCents } from '../utils/ledger';

export function AnalyticsTab() {
  const {
    activeBundle,
    actingMember,
    user,
    isCurrentAdmin,
    toggleTripClosed,
    markSettlementPaid,
    undoSettlement,
    exportActiveTripCsv,
    notify,
  } = useTripStore();
  const { isDark } = useTheme();
  const { trip, members, expenses, settlements } = activeBundle;
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedTransferId, setCopiedTransferId] = useState<string | null>(null);

  const analytics = useMemo(
    () => computeTripAnalytics(members, expenses, settlements, trip.startDate),
    [members, expenses, settlements, trip.startDate]
  );

  const budgetMetrics = useMemo(
    () => computeBudgetMetrics(analytics.totalSpendCents, trip.budgetCents, trip.startDate, trip.endDate),
    [analytics.totalSpendCents, trip.budgetCents, trip.startDate, trip.endDate]
  );

  const memberById = useMemo(() => {
    const map = new Map<string, (typeof members)[number]>();
    members.forEach((m) => map.set(m.id, m));
    return map;
  }, [members]);

  const paidVsConsumedData = useMemo(
    () =>
      analytics.balances.map((b) => ({
        name: b.name.split(' ')[0],
        Paid: Number((b.totalPaidCents / 100).toFixed(2)),
        Consumed: Number((b.totalConsumedCents / 100).toFixed(2)),
      })),
    [analytics.balances]
  );

  const dailyChartData = useMemo(
    () =>
      analytics.dailyTrend.map((d) => ({
        day: d.dayLabel,
        Spend: Number((d.amountCents / 100).toFixed(2)),
      })),
    [analytics.dailyTrend]
  );

  const categoryChartData = useMemo(
    () =>
      analytics.categoryBreakdown.map((c) => ({
        name: c.label,
        value: Number((c.amountCents / 100).toFixed(2)),
        color: c.color,
        percentage: c.percentage,
        amountCents: c.amountCents,
      })),
    [analytics.categoryBreakdown]
  );

  const chartColors = useMemo(
    () => ({
      grid: isDark ? '#1e293b' : '#e2e8f0',
      axisTick: isDark ? '#94a3b8' : '#475569',
      axisLine: isDark ? '#334155' : '#cbd5e1',
      paidBar: isDark ? '#3b82f6' : '#1d4ed8',
      consumedBar: isDark ? '#14b8a6' : '#0f766e',
      tooltipBg: isDark ? '#0f172a' : '#ffffff',
      tooltipBorder: isDark ? '#334155' : '#e2e8f0',
      tooltipText: isDark ? '#f1f5f9' : '#0f172a',
    }),
    [isDark]
  );

  const handleCopySummary = async () => {
    const lines = [
      `TripSplit Settlement — ${trip.name} (${trip.startDate} to ${trip.endDate})`,
      `Total Spend: ${formatCents(analytics.totalSpendCents, trip.baseCurrency)}`,
      `Avg. Per-Person Spend: ${formatCents(analytics.averagePerActiveMemberCents, trip.baseCurrency)}`,
      '',
      'Minimised Settlement Plan:',
      ...(analytics.settlements.length === 0
        ? ['Everyone is settled up!']
        : analytics.settlements.map(
            (s) => `- ${s.fromName} pays ${s.toName}: ${formatCents(s.amountCents, trip.baseCurrency)}`
          )),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
      notify('success', 'Copied settlement summary to clipboard.');
    } catch {
      notify('info', lines.join(' | '));
    }
  };

  const handleCopyReminder = async (transfer: (typeof analytics.settlements)[number]) => {
    const amountStr = formatCents(transfer.amountCents, trip.baseCurrency);
    const msg = `Hi ${transfer.fromName.split(' ')[0]}, quick TripSplit reminder for "${trip.name}" (${trip.startDate}–${trip.endDate}): your simplified settlement is ${amountStr} to ${transfer.toName}. Let me know once transferred so we can mark it settled!`;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedTransferId(transfer.id);
      window.setTimeout(() => setCopiedTransferId(null), 2000);
      notify('success', `Copied payment reminder for ${transfer.fromName}.`);
    } catch {
      notify('info', msg);
    }
  };

  const handlePrintReport = () => {
    window.print();
  };

  const handleDownloadCsv = () => {
    const csv = exportActiveTripCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${trip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-settlement.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', 'Downloaded CSV expense & settlement report.');
  };

  return (
    <div className="space-y-6">
      {/* End-of-Trip Status & Close / Reopen Control Bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-5 shadow-xs dark:shadow-none flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {trip.status === 'closed' ? 'Final End-of-Trip Settlement Report' : 'Live Cost Analysis & Settlement Preview'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {trip.status === 'closed'
              ? `Trip closed${trip.closedAt ? ` on ${trip.closedAt.slice(0, 10)}` : ''}. Normal edits are locked while final payments are completed.`
              : 'Close the trip as Trip Admin once travel ends to lock expenses and finalize settlements.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={handlePrintReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {isCurrentAdmin && (
            <button
              type="button"
              onClick={() => toggleTripClosed(trip.status !== 'closed')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                trip.status === 'closed'
                  ? 'text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700'
                  : 'text-white bg-blue-700 dark:bg-blue-600 shadow-xs hover:bg-blue-800 dark:hover:bg-blue-500'
              }`}
            >
              {trip.status === 'closed' ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {trip.status === 'closed' ? 'Reopen Trip' : 'Close Trip & Finalize'}
            </button>
          )}
        </div>
      </section>

      {/* Budget Guardrail Compact Summary on Analytics */}
      {budgetMetrics && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl px-5 py-4 shadow-xs dark:shadow-none flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            {budgetMetrics.status === 'on-track' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  budgetMetrics.status === 'over'
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              />
            )}
            <span className="text-slate-700 dark:text-slate-300">
              <strong className="text-slate-900 dark:text-slate-100">Budget Guardrail:</strong>{' '}
              <span className="font-mono tabular-nums">
                {formatCents(budgetMetrics.spentCents, trip.baseCurrency)}
              </span>{' '}
              of{' '}
              <span className="font-mono tabular-nums">
                {formatCents(budgetMetrics.budgetCents, trip.baseCurrency)}
              </span>{' '}
              used ({budgetMetrics.percentUsed}%) ·{' '}
              {budgetMetrics.remainingCents >= 0
                ? `${formatCents(budgetMetrics.remainingCents, trip.baseCurrency)} under budget`
                : `Over budget by ${formatCents(Math.abs(budgetMetrics.remainingCents), trip.baseCurrency)}`}
            </span>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            Burn rate: {formatCents(budgetMetrics.dailyBurnRateCents, trip.baseCurrency)}/day
          </span>
        </section>
      )}

      {/* End-of-Trip Summary Strip */}
      <section aria-label="End-of-trip summary totals" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs dark:shadow-none">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Total Trip Cost</div>
          <div className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5 whitespace-nowrap">
            {formatCents(analytics.totalSpendCents, trip.baseCurrency)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
            Across {analytics.expenseCount} {analytics.expenseCount === 1 ? 'expense' : 'expenses'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs dark:shadow-none">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Per-Person Average</div>
          <div className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5 whitespace-nowrap">
            {formatCents(analytics.averagePerActiveMemberCents, trip.baseCurrency)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
            Weighted across {members.length} {members.length === 1 ? 'member' : 'members'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs dark:shadow-none">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Fixed vs. On-Trip</div>
          <div className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5 whitespace-nowrap">
            {formatCents(analytics.fixedCostCents, trip.baseCurrency)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
            Upfront · On-trip {formatCents(analytics.variableCostCents, trip.baseCurrency)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs dark:shadow-none">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">Minimised Transfers</div>
          <div className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1.5 whitespace-nowrap">
            {analytics.simplifiedTransferCount} {analytics.simplifiedTransferCount === 1 ? 'payment' : 'payments'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
            Down from {analytics.rawPairwiseDebtCount} raw IOUs
          </div>
        </div>
      </section>

      {/* Minimised Settlement Plan */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-xs dark:shadow-none overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Minimised Settlement Plan</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Debt simplification reduced {analytics.rawPairwiseDebtCount} pairwise IOUs into{' '}
              <strong className="text-slate-800 dark:text-slate-200">{analytics.simplifiedTransferCount}</strong>{' '}
              {analytics.simplifiedTransferCount === 1 ? 'transfer' : 'transfers'} (circular debts eliminated)
              {settlements.length > 0 ? ` · ${settlements.length} recorded` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/80 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0 no-print"
          >
            {copiedSummary ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSummary ? 'Copied summary' : 'Copy summary'}
          </button>
        </div>

        {analytics.settlements.length === 0 ? (
          <div className="p-8 text-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">All members are completely settled up</div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Net balance for every participant is {formatCents(0, trip.baseCurrency)}.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
            {analytics.settlements.map((transfer) => {
              const copied = copiedTransferId === transfer.id;
              const fromMember = memberById.get(transfer.fromMemberId);
              const toMember = memberById.get(transfer.toMemberId);

              return (
                <div
                  key={transfer.id}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 transition-colors"
                >
                  <div className="flex flex-wrap items-center gap-2.5 text-sm">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold text-white shrink-0"
                        style={{ backgroundColor: fromMember?.avatarColor || '#475569' }}
                        aria-hidden="true"
                      >
                        {transfer.fromName.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{transfer.fromName}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500 px-1">
                      <span>pays</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold text-white shrink-0"
                        style={{ backgroundColor: toMember?.avatarColor || '#0f766e' }}
                        aria-hidden="true"
                      >
                        {transfer.toName.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{transfer.toName}</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5">
                    <span className="text-base font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400 mr-1">
                      {formatCents(transfer.amountCents, trip.baseCurrency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyReminder(transfer)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap no-print"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <MessageSquare className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy reminder'}
                    </button>
                    <button
                      type="button"
                      onClick={() => markSettlementPaid(transfer.fromMemberId, transfer.toMemberId, transfer.amountCents)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/80 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors whitespace-nowrap no-print"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Mark paid
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Recorded Settlements History with 1-click Undo */}
        {settlements.length > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
            <div className="px-6 py-3 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Recorded Settlement Payments ({settlements.length})
              </h4>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Already reflected in live net balances
              </span>
            </div>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {settlements.map((st) => {
                const fromName = memberById.get(st.fromMemberId)?.name || st.fromMemberId;
                const toName = memberById.get(st.toMemberId)?.name || st.toMemberId;
                const canUndo =
                  isCurrentAdmin || st.markedBy === actingMember?.id || st.markedBy === user?.uid;
                return (
                  <div
                    key={st.id}
                    className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="font-medium text-slate-900 dark:text-slate-100">{fromName}</span>
                      <ArrowRight className="w-3 h-3 text-slate-400" />
                      <span className="font-medium text-slate-900 dark:text-slate-100">{toName}</span>
                      <span className="text-slate-400 dark:text-slate-500">·</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {st.settledAt.replace('T', ' ')}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatCents(st.amountCents, trip.baseCurrency)}
                      </span>
                      {canUndo && (
                        <button
                          type="button"
                          onClick={() => undoSettlement(st.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap no-print"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Undo
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Charts Grid: Category-wise Breakdown + Day-wise Spending Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 shadow-xs dark:shadow-none">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Category-wise Breakdown</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Share of total trip spend across categories</p>

          {categoryChartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              No expense data yet
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-center">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryChartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={84}
                      paddingAngle={2}
                      stroke={isDark ? '#0f172a' : '#ffffff'}
                    >
                      {categoryChartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: chartColors.tooltipBg,
                        borderColor: chartColors.tooltipBorder,
                        color: chartColors.tooltipText,
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.12)',
                      }}
                      itemStyle={{ color: chartColors.tooltipText }}
                      formatter={(val: unknown) => formatCents(Math.round(Number(val) * 100), trip.baseCurrency)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-3 text-xs">
                {categoryChartData.map((c) => (
                  <div key={c.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: c.color }} />
                        <span className="text-slate-700 dark:text-slate-300 font-medium truncate">{c.name}</span>
                      </div>
                      <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                        {formatCents(c.amountCents, trip.baseCurrency)}{' '}
                        <span className="text-slate-400 dark:text-slate-500">({c.percentage}%)</span>
                      </div>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.max(4, c.percentage)}%`, backgroundColor: c.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 shadow-xs dark:shadow-none">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Day-wise Spending Trend</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">Daily total expenditure across the trip</p>

          {dailyChartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              No daily expenses yet
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 11, fill: chartColors.axisTick }}
                    axisLine={{ stroke: chartColors.axisLine }}
                    tickLine={false}
                  />
                  <YAxis tick={{ fontSize: 11, fill: chartColors.axisTick }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: chartColors.tooltipBg,
                      borderColor: chartColors.tooltipBorder,
                      color: chartColors.tooltipText,
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.12)',
                    }}
                    labelStyle={{ color: chartColors.tooltipText, fontWeight: 600 }}
                    formatter={(val: unknown) => formatCents(Math.round(Number(val) * 100), trip.baseCurrency)}
                  />
                  <Bar dataKey="Spend" fill={chartColors.paidBar} radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Paid vs Consumed Comparison Chart + Exact Per-Person Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 shadow-xs dark:shadow-none space-y-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Who Paid vs. Actual Consumption</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Direct comparison per member showing fair participation weighting for late joiners & early leavers
          </p>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={paidVsConsumedData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 12, fill: chartColors.axisTick }}
                axisLine={{ stroke: chartColors.axisLine }}
                tickLine={false}
              />
              <YAxis tick={{ fontSize: 11, fill: chartColors.axisTick }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: chartColors.tooltipBg,
                  borderColor: chartColors.tooltipBorder,
                  color: chartColors.tooltipText,
                  borderRadius: '0.5rem',
                  fontSize: '12px',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.12)',
                }}
                labelStyle={{ color: chartColors.tooltipText, fontWeight: 600 }}
                formatter={(val: unknown) => formatCents(Math.round(Number(val) * 100), trip.baseCurrency)}
              />
              <Legend wrapperStyle={{ fontSize: '12px', color: chartColors.axisTick }} />
              <Bar dataKey="Paid" fill={chartColors.paidBar} radius={[4, 4, 0, 0]} maxBarSize={36} />
              <Bar dataKey="Consumed" fill={chartColors.consumedBar} radius={[4, 4, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Exact Numeric Breakdown Table */}
        <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800 pt-4">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4">Member</th>
                <th className="py-2.5 px-4 text-right">Paid</th>
                <th className="py-2.5 px-4 text-right">Consumed</th>
                <th className="py-2.5 pl-4 text-right">Net Position</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {analytics.balances.map((b) => {
                const isOwed = b.netBalanceCents > 0;
                const owes = b.netBalanceCents < 0;
                return (
                  <tr key={b.memberId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35 transition-colors">
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                      <span className="inline-flex items-center gap-2.5">
                        <span
                          className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-semibold text-white shrink-0"
                          style={{ backgroundColor: b.avatarColor }}
                          aria-hidden="true"
                        >
                          {b.name.slice(0, 2).toUpperCase()}
                        </span>
                        {b.name}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCents(b.totalPaidCents, trip.baseCurrency)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCents(b.totalConsumedCents, trip.baseCurrency)}
                    </td>
                    <td
                      className={`py-2.5 pl-4 text-right font-mono tabular-nums font-semibold ${
                        isOwed
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : owes
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {isOwed ? '+' : ''}
                      {formatCents(b.netBalanceCents, trip.baseCurrency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
