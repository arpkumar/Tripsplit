import React, { useMemo, useState } from 'react';
import { Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { CATEGORY_META, type ExpenseCategory, type TripExpense } from '../types/trip';
import { useTripStore } from '../context/TripStoreContext';
import { formatCents } from '../utils/ledger';

interface ExpensesTabProps {
  onAddExpense: () => void;
  onEditExpense: (expense: TripExpense) => void;
}

function getDayHeaderLabel(dateStr: string, tripStartDate: string): string {
  const startMs = Date.parse(`${tripStartDate.slice(0, 10)}T00:00:00Z`);
  const curMs = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isNaN(startMs) && !Number.isNaN(curMs)) {
    const diffDays = Math.round((curMs - startMs) / 86_400_000);
    if (diffDays < 0) return `Pre-trip · ${dateStr}`;
    return `Day ${diffDays + 1} · ${dateStr}`;
  }
  return dateStr;
}

export function ExpensesTab({ onAddExpense, onEditExpense }: ExpensesTabProps) {
  const { activeBundle, actingMember, isCurrentAdmin, canEditActiveTrip, deleteExpense } = useTripStore();
  const { trip, members, stops, expenses } = activeBundle;

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [costTypeFilter, setCostTypeFilter] = useState<'all' | 'fixed' | 'variable'>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const stopMap = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);

  const hasActiveFilters =
    query.trim() !== '' || categoryFilter !== 'all' || costTypeFilter !== 'all' || memberFilter !== 'all';

  const resetFilters = () => {
    setQuery('');
    setCategoryFilter('all');
    setCostTypeFilter('all');
    setMemberFilter('all');
  };

  const filteredExpenses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expenses.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (costTypeFilter === 'fixed' && !e.isFixedCost) return false;
      if (costTypeFilter === 'variable' && e.isFixedCost) return false;
      if (memberFilter !== 'all' && e.paidByMemberId !== memberFilter && !e.participantMemberIds.includes(memberFilter)) {
        return false;
      }
      if (q) {
        const payerName = memberMap.get(e.paidByMemberId)?.name.toLowerCase() || '';
        const stopName = stopMap.get(e.stopId)?.name.toLowerCase() || '';
        if (
          !e.title.toLowerCase().includes(q) &&
          !e.notes.toLowerCase().includes(q) &&
          !payerName.includes(q) &&
          !stopName.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [expenses, query, categoryFilter, costTypeFilter, memberFilter, memberMap, stopMap]);

  const filteredTotalCents = useMemo(
    () => filteredExpenses.reduce((acc, e) => acc + e.amountCents, 0),
    [filteredExpenses]
  );

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, { dateKey: string; label: string; totalCents: number; items: TripExpense[] }>();
    for (const exp of filteredExpenses) {
      const dateKey = exp.date.slice(0, 10) || 'Undated';
      const existing = groups.get(dateKey);
      if (existing) {
        existing.items.push(exp);
        existing.totalCents += exp.amountCents;
      } else {
        groups.set(dateKey, {
          dateKey,
          label: getDayHeaderLabel(dateKey, trip.startDate),
          totalCents: exp.amountCents,
          items: [exp],
        });
      }
    }
    return Array.from(groups.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [filteredExpenses, trip.startDate]);

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-none flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="expense-search" className="sr-only">Search expenses</label>
            <input
              id="expense-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, payer, stop, or notes..."
              className="w-full h-9 pl-9 pr-8 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search query"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <label htmlFor="expense-cat-filter" className="sr-only">Filter by category</label>
          <select
            id="expense-cat-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | ExpenseCategory)}
            className="h-9 px-3 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="all">All categories</option>
            {(Object.keys(CATEGORY_META) as ExpenseCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_META[cat].label}
              </option>
            ))}
          </select>

          <label htmlFor="expense-member-filter" className="sr-only">Filter by member</label>
          <select
            id="expense-member-filter"
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
            className="h-9 px-3 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="all">All members</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center h-9 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['all', 'fixed', 'variable'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setCostTypeFilter(type)}
                className={`px-2.5 h-7 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  costTypeFilter === type
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {type === 'all' ? 'All' : type === 'fixed' ? 'Fixed upfront' : 'On-trip'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
            <span>
              Showing <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">{filteredExpenses.length}</span> ·{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatCents(filteredTotalCents, trip.baseCurrency)}
              </span>
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
          {canEditActiveTrip && (
            <button
              type="button"
              onClick={onAddExpense}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg shadow-xs hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Log expense
            </button>
          )}
        </div>
      </section>

      {/* Grouped-by-Day Expense Ledger */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-xs dark:shadow-none overflow-hidden">
        {filteredExpenses.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {expenses.length === 0 ? 'No expenses logged yet' : 'No expenses match your filters'}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {expenses.length === 0
                ? 'Add upfront fixed costs like hotels or train tickets, or log shared meals and rides as the trip unfolds.'
                : 'Try clearing your search or switching category and member filters.'}
            </p>
            {expenses.length === 0 && canEditActiveTrip ? (
              <button
                type="button"
                onClick={onAddExpense}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 dark:bg-blue-600 rounded-lg hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Log first expense
              </button>
            ) : hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear all filters
              </button>
            ) : null}
          </div>
        ) : (
          <div>
            {groupedByDate.map((group) => (
              <div key={group.dateKey} className="border-b last:border-b-0 border-slate-200 dark:border-slate-800">
                <div className="px-5 py-2.5 bg-slate-50/90 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
                  <span className="font-semibold font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {group.label}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {group.items.length} {group.items.length === 1 ? 'item' : 'items'} ·{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {formatCents(group.totalCents, trip.baseCurrency)}
                    </strong>
                  </span>
                </div>

                <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {group.items.map((exp) => {
                    const payer = memberMap.get(exp.paidByMemberId);
                    const stop = stopMap.get(exp.stopId);
                    const catMeta = CATEGORY_META[exp.category];
                    const canModify =
                      canEditActiveTrip && (isCurrentAdmin || exp.createdBy === actingMember?.id);
                    const shareEntries = Object.entries(exp.shares).filter(([, c]) => c > 0);

                    return (
                      <article key={exp.id} className="px-5 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 transition-colors">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: catMeta?.color || '#64748b' }}
                                aria-hidden="true"
                              />
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{exp.title}</h3>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {catMeta?.label}
                                {exp.isFixedCost ? ' · Fixed upfront' : ''}
                                {stop ? ` · ${stop.name}` : ''}
                              </span>
                            </div>

                            <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span>
                                Paid by <strong className="font-medium text-slate-900 dark:text-slate-100">{payer?.name || 'Member'}</strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{exp.date.replace('T', ' ')}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {exp.splitType === 'equal' ? 'Equal split' : 'Exact split'} among {shareEntries.length}
                              </span>
                              {exp.adminOverrideMemberIds.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-800 dark:text-amber-300 font-medium">Admin override applied</span>
                                </>
                              )}
                            </div>

                            {/* Exact per-member share breakdown showing deterministic penny rounding */}
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-0.5">
                              Shares:{' '}
                              {shareEntries
                                .map(([mId, cents]) => `${memberMap.get(mId)?.name.split(' ')[0] || mId} ${formatCents(cents, trip.baseCurrency)}`)
                                .join(' · ')}
                            </div>

                            {exp.notes && <p className="text-xs text-slate-500 dark:text-slate-400 pt-0.5 leading-relaxed">{exp.notes}</p>}
                          </div>

                          <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                            <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                              {formatCents(exp.amountCents, trip.baseCurrency)}
                            </div>
                            {canModify && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onEditExpense(exp)}
                                  aria-label={`Edit expense ${exp.title}`}
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteExpense(exp.id)}
                                  aria-label={`Delete expense ${exp.title}`}
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
