import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeftRight, Check, Lock, ShieldAlert, X } from 'lucide-react';
import {
  BLUEPRINT_LIMITS,
  CATEGORY_META,
  CURRENCY_META,
  type CurrencyCode,
  type ExpenseCategory,
  type SplitType,
  type TripExpense,
} from '../types/trip';
import {
  computeEqualShares,
  convertForeignAmountToBaseCents,
  evaluateMemberEligibility,
  formatCents,
  getDefaultExchangeRate,
  parseAmountToCents,
  validateExactShares,
} from '../utils/ledger';
import { useTripStore } from '../context/TripStoreContext';

interface ExpenseModalProps {
  open: boolean;
  editingExpense?: TripExpense | null;
  onClose: () => void;
}

export function ExpenseModal({ open, editingExpense, onClose }: ExpenseModalProps) {
  const { activeBundle, actingMember, isCurrentAdmin, saveExpense } = useTripStore();
  const { trip, members, stops } = activeBundle;
  const currencySymbol = CURRENCY_META[trip.baseCurrency].symbol;

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [date, setDate] = useState(`${trip.startDate}T12:00`);
  const [paidByMemberId, setPaidByMemberId] = useState('');
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [isFixedCost, setIsFixedCost] = useState(false);
  const [stopId, setStopId] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [adminOverrides, setAdminOverrides] = useState<string[]>([]);
  const [exactInputs, setExactInputs] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Multi-currency converter state
  const otherCurrencies = useMemo(
    () => (Object.keys(CURRENCY_META) as CurrencyCode[]).filter((c) => c !== trip.baseCurrency),
    [trip.baseCurrency]
  );
  const [showFxConverter, setShowFxConverter] = useState(false);
  const [fxCurrency, setFxCurrency] = useState<CurrencyCode>(() => (trip.baseCurrency === 'USD' ? 'EUR' : 'USD'));
  const [fxAmountInput, setFxAmountInput] = useState('');
  const [fxRateInput, setFxRateInput] = useState(() =>
    String(getDefaultExchangeRate(trip.baseCurrency === 'USD' ? 'EUR' : 'USD', trip.baseCurrency))
  );

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Initialize form whenever opened or editingExpense changes
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setShowFxConverter(false);
    const defaultFx: CurrencyCode = trip.baseCurrency === 'USD' ? 'EUR' : 'USD';
    setFxCurrency(defaultFx);
    setFxAmountInput('');
    setFxRateInput(String(getDefaultExchangeRate(defaultFx, trip.baseCurrency)));

    if (editingExpense) {
      setTitle(editingExpense.title);
      setAmountInput((editingExpense.amountCents / 100).toString());
      setCategory(editingExpense.category);
      setDate(editingExpense.date.slice(0, 16));
      setPaidByMemberId(editingExpense.paidByMemberId);
      setSplitType(editingExpense.splitType);
      setIsFixedCost(editingExpense.isFixedCost);
      setStopId(editingExpense.stopId || '');
      setNotes(editingExpense.notes || '');
      setSelectedIds(editingExpense.participantMemberIds);
      setAdminOverrides(editingExpense.adminOverrideMemberIds || []);
      const nextExact: Record<string, string> = {};
      Object.entries(editingExpense.shares).forEach(([id, cents]) => {
        nextExact[id] = (cents / 100).toString();
      });
      setExactInputs(nextExact);
    } else {
      const defaultDate = `${trip.endDate < new Date().toISOString().slice(0, 10) ? trip.endDate : trip.startDate}T13:00`;
      const defaultDateForDemo = trip.id === 'demo-rajasthan-2026' ? '2026-12-11T17:00' : defaultDate;
      setTitle('');
      setAmountInput('');
      setCategory('food');
      setDate(defaultDateForDemo);
      setPaidByMemberId(actingMember?.id || members[0]?.id || '');
      setSplitType('equal');
      setIsFixedCost(false);
      setStopId(stops[1]?.id || stops[0]?.id || '');
      setNotes('');
      const initialEligibility = evaluateMemberEligibility(members, defaultDateForDemo, false, trip.startDate);
      setSelectedIds(initialEligibility.filter((e) => e.eligibleByDefault).map((e) => e.member.id));
      setAdminOverrides([]);
      setExactInputs({});
    }
  }, [open, editingExpense, trip.id, trip.startDate, trip.endDate, trip.baseCurrency, actingMember, members, stops]);

  // Re-evaluate late-joiner & early-leaver eligibility live whenever date or fixed-cost flag changes
  const eligibilityList = useMemo(
    () => evaluateMemberEligibility(members, date, isFixedCost, trip.startDate),
    [members, date, isFixedCost, trip.startDate]
  );

  // Sync selected participants cleanly whenever date or fixed-cost status changes
  const syncSelectionForEligibility = (nextDate: string, nextFixed: boolean) => {
    const nextElig = evaluateMemberEligibility(members, nextDate, nextFixed, trip.startDate);
    if (!editingExpense) {
      setSelectedIds(nextElig.filter((e) => e.eligibleByDefault).map((e) => e.member.id));
      setAdminOverrides([]);
      return;
    }
    const eligibleSet = new Set(nextElig.filter((e) => e.eligibleByDefault).map((e) => e.member.id));
    setSelectedIds((prev) =>
      prev.filter((id) => eligibleSet.has(id) || (isCurrentAdmin && adminOverrides.includes(id)))
    );
    setAdminOverrides((prev) => prev.filter((id) => !eligibleSet.has(id) && isCurrentAdmin));
  };

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    syncSelectionForEligibility(nextDate, isFixedCost);
  };

  const handleFixedCostToggle = (nextFixed: boolean) => {
    setIsFixedCost(nextFixed);
    syncSelectionForEligibility(date, nextFixed);
  };

  const handleFxCurrencyChange = (nextCurrency: CurrencyCode) => {
    setFxCurrency(nextCurrency);
    setFxRateInput(String(getDefaultExchangeRate(nextCurrency, trip.baseCurrency)));
  };

  const fxPreviewCents = useMemo(() => {
    const foreignCents = parseAmountToCents(fxAmountInput);
    const rate = Number(fxRateInput);
    return convertForeignAmountToBaseCents(foreignCents, rate);
  }, [fxAmountInput, fxRateInput]);

  const applyConvertedAmount = () => {
    if (Number.isNaN(fxPreviewCents) || fxPreviewCents <= 0) return;
    setAmountInput((fxPreviewCents / 100).toFixed(2));
    const fxTag = `Paid ${fxCurrency} ${Number(fxAmountInput).toFixed(2)} @ ${fxRateInput} ${trip.baseCurrency}`;
    setNotes((prev) => {
      const cleaned = prev.replace(/\[FX:[^\]]*\]\s*/g, '').trim();
      return cleaned ? `[FX: ${fxTag}] ${cleaned}` : `[FX: ${fxTag}]`;
    });
    setShowFxConverter(false);
  };

  const amountCents = useMemo(() => parseAmountToCents(amountInput), [amountInput]);

  const equalPreviewShares = useMemo(() => {
    if (!Number.isInteger(amountCents) || amountCents <= 0 || selectedIds.length === 0) return {};
    try {
      return computeEqualShares(amountCents, selectedIds, paidByMemberId);
    } catch {
      return {};
    }
  }, [amountCents, selectedIds, paidByMemberId]);

  const exactSharesMap = useMemo(() => {
    const out: Record<string, number> = {};
    for (const id of selectedIds) {
      const parsed = parseAmountToCents(exactInputs[id] || '0');
      out[id] = Number.isNaN(parsed) ? 0 : parsed;
    }
    return out;
  }, [selectedIds, exactInputs]);

  const exactValidation = useMemo(() => {
    if (splitType !== 'exact' || Number.isNaN(amountCents)) return null;
    return validateExactShares(amountCents, exactSharesMap);
  }, [splitType, amountCents, exactSharesMap]);

  if (!open) return null;

  const toggleMember = (memberId: string, eligibleByDefault: boolean) => {
    if (!eligibleByDefault && !isCurrentAdmin) return;

    setSelectedIds((prev) => {
      const exists = prev.includes(memberId);
      const next = exists ? prev.filter((id) => id !== memberId) : [...prev, memberId];
      if (!eligibleByDefault) {
        setAdminOverrides((ov) => (exists ? ov.filter((id) => id !== memberId) : Array.from(new Set([...ov, memberId]))));
      }
      return next;
    });
  };

  const distributeRemainingEqually = () => {
    if (!Number.isInteger(amountCents) || amountCents <= 0 || selectedIds.length === 0) return;
    const computed = computeEqualShares(amountCents, selectedIds, paidByMemberId);
    const nextInputs: Record<string, string> = {};
    Object.entries(computed).forEach(([id, cents]) => {
      nextInputs[id] = (cents / 100).toFixed(2);
    });
    setExactInputs(nextInputs);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg('Enter a title for this expense.');
      return;
    }
    if (trimmedTitle.length > BLUEPRINT_LIMITS.EXPENSE_TITLE_MAX) {
      setErrorMsg(`Title must be ${BLUEPRINT_LIMITS.EXPENSE_TITLE_MAX} characters or fewer.`);
      return;
    }
    if (Number.isNaN(amountCents) || amountCents <= 0) {
      setErrorMsg('Enter a valid positive amount (up to 2 decimal places).');
      return;
    }
    if (amountCents > BLUEPRINT_LIMITS.MAX_AMOUNT_CENTS) {
      setErrorMsg('Amount exceeds maximum allowed limit.');
      return;
    }
    if (!paidByMemberId) {
      setErrorMsg('Select who paid for this expense.');
      return;
    }
    if (selectedIds.length === 0) {
      setErrorMsg('Select at least one person to split this expense among.');
      return;
    }

    let finalShares: Record<string, number>;
    if (splitType === 'equal') {
      finalShares = computeEqualShares(amountCents, selectedIds, paidByMemberId);
    } else {
      const check = validateExactShares(amountCents, exactSharesMap);
      if (!check.valid) {
        setErrorMsg(check.error || 'Exact split shares must add up strictly to the total amount.');
        return;
      }
      finalShares = {};
      Object.entries(exactSharesMap).forEach(([id, cents]) => {
        if (cents > 0) finalShares[id] = cents;
      });
    }

    const activeParticipants = Object.keys(finalShares);
    const activeOverrides = adminOverrides.filter((id) => activeParticipants.includes(id));

    setSubmitting(true);
    try {
      await saveExpense(
        {
          title: trimmedTitle,
          amountCents,
          category,
          date,
          paidByMemberId,
          splitType,
          isFixedCost,
          participantMemberIds: activeParticipants,
          shares: finalShares,
          adminOverrideMemberIds: activeOverrides,
          stopId,
          notes: notes.trim().slice(0, BLUEPRINT_LIMITS.EXPENSE_NOTES_MAX),
        },
        editingExpense?.id
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-colors';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4 overflow-y-auto animate-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-xl animate-modal-in">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 sticky top-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs z-10">
          <div>
            <h2 id="expense-modal-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {editingExpense ? 'Edit Expense' : 'Add Shared Expense'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Late joiners & early leavers are automatically excluded by expense date · Exact penny rounding enforced
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close expense dialog"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {errorMsg && (
            <div
              className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/80 text-sm text-red-800 dark:text-red-300"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="exp-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Expense title
              </label>
              <input
                id="exp-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Evening chai & snacks, Hotel booking, Cab fare"
                maxLength={BLUEPRINT_LIMITS.EXPENSE_TITLE_MAX}
                className={inputClass}
                required
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="exp-amount" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Amount ({trip.baseCurrency} {currencySymbol})
                </label>
                <button
                  type="button"
                  onClick={() => setShowFxConverter((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  {showFxConverter ? 'Hide converter' : 'Foreign currency?'}
                </button>
              </div>
              <input
                id="exp-amount"
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0.00"
                className={`${inputClass} font-mono tabular-nums`}
                required
              />
            </div>

            <div>
              <label htmlFor="exp-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Expense date & time
              </label>
              <input
                id="exp-date"
                type="datetime-local"
                value={date}
                onChange={(e) => handleDateChange(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
                required
              />
            </div>

            {showFxConverter && (
              <div className="sm:col-span-2 p-4 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/70 space-y-3 animate-panel-in">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Multi-Currency Converter → {trip.baseCurrency}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">Rate editable for card/cash receipt</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="fx-currency" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      Paid in
                    </label>
                    <select
                      id="fx-currency"
                      value={fxCurrency}
                      onChange={(e) => handleFxCurrencyChange(e.target.value as CurrencyCode)}
                      className={inputClass}
                    >
                      {otherCurrencies.map((c) => (
                        <option key={c} value={c}>
                          {c} ({CURRENCY_META[c].symbol.trim()})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="fx-amount" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      Foreign amount ({fxCurrency})
                    </label>
                    <input
                      id="fx-amount"
                      type="text"
                      inputMode="decimal"
                      value={fxAmountInput}
                      onChange={(e) => setFxAmountInput(e.target.value)}
                      placeholder="e.g., 45.00"
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label htmlFor="fx-rate" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      1 {fxCurrency} = {trip.baseCurrency}
                    </label>
                    <input
                      id="fx-rate"
                      type="number"
                      step="any"
                      min="0.0001"
                      value={fxRateInput}
                      onChange={(e) => setFxRateInput(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                    {!Number.isNaN(fxPreviewCents) && fxPreviewCents > 0
                      ? `Converted total: ${formatCents(fxPreviewCents, trip.baseCurrency)}`
                      : 'Enter foreign amount and rate to preview conversion.'}
                  </span>
                  <button
                    type="button"
                    disabled={Number.isNaN(fxPreviewCents) || fxPreviewCents <= 0}
                    onClick={applyConvertedAmount}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg hover:bg-blue-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    Apply to amount
                  </button>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="exp-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <select
                id="exp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className={inputClass}
              >
                {(Object.keys(CATEGORY_META) as ExpenseCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-payer" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Paid by
              </label>
              <select
                id="exp-payer"
                value={paidByMemberId}
                onChange={(e) => setPaidByMemberId(e.target.value)}
                className={inputClass}
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.status === 'left' ? '(Left)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-stop" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Route stop (optional)
              </label>
              <select
                id="exp-stop"
                value={stopId}
                onChange={(e) => setStopId(e.target.value)}
                className={inputClass}
              >
                <option value="">General / Trip-wide</option>
                {stops.map((s, idx) => (
                  <option key={s.id} value={s.id}>
                    {idx + 1}. {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <label className="flex items-center gap-2.5 px-3.5 py-2.5 w-full border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100/70 dark:hover:bg-slate-900 cursor-pointer text-sm text-slate-700 dark:text-slate-200 transition-colors">
                <input
                  type="checkbox"
                  checked={isFixedCost}
                  onChange={(e) => handleFixedCostToggle(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-700 focus:ring-blue-600"
                />
                <span>Upfront / Fixed cost (hotel, cab, tickets)</span>
              </label>
            </div>
          </div>

          {/* Split Type Segmented Control */}
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">Split method & participants</span>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {selectedIds.length} of {members.length} selected
                </span>
              </div>
              <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSplitType('equal')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    splitType === 'equal'
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Equal split
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSplitType('exact');
                    const hasAnyExact = selectedIds.some((id) => (exactInputs[id] || '').trim() !== '');
                    if (!hasAnyExact && Number.isInteger(amountCents) && amountCents > 0 && selectedIds.length > 0) {
                      distributeRemainingEqually();
                    }
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    splitType === 'exact'
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Exact amounts
                </button>
              </div>
            </div>

            {splitType === 'exact' && (
              <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {exactValidation
                    ? exactValidation.valid
                      ? `Exact sum matches ${formatCents(amountCents, trip.baseCurrency)} precisely.`
                      : exactValidation.error
                    : 'Enter exact share for each selected participant.'}
                </span>
                <button
                  type="button"
                  onClick={distributeRemainingEqually}
                  className="text-blue-700 dark:text-blue-400 font-medium hover:underline whitespace-nowrap shrink-0 ml-3"
                >
                  Auto-fill equally
                </button>
              </div>
            )}

            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {eligibilityList.map(({ member, eligibleByDefault, reason }) => {
                const isSelected = selectedIds.includes(member.id);
                const lockedOut = !eligibleByDefault && !isCurrentAdmin;
                const equalShare = equalPreviewShares[member.id];

                return (
                  <div
                    key={member.id}
                    className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
                      !eligibleByDefault
                        ? 'bg-amber-50/50 dark:bg-amber-950/25'
                        : 'bg-white dark:bg-slate-900 hover:bg-slate-50/60 dark:hover:bg-slate-800/35'
                    }`}
                  >
                    <label
                      className={`flex items-center gap-3 flex-1 min-w-0 ${lockedOut ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={lockedOut}
                        onChange={() => toggleMember(member.id, eligibleByDefault)}
                        aria-label={`Include ${member.name} in split`}
                        className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-700 focus:ring-blue-600 shrink-0"
                      />
                      <span
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold text-white shrink-0"
                        style={{ backgroundColor: member.avatarColor }}
                        aria-hidden="true"
                      >
                        {member.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                          <span className="truncate">{member.name}</span>
                          {member.id === paidByMemberId && (
                            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">· Payer</span>
                          )}
                        </div>
                        {reason ? (
                          <div className="flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                            {lockedOut ? <Lock className="w-3.5 h-3.5 shrink-0" /> : <ShieldAlert className="w-3.5 h-3.5 shrink-0" />}
                            <span>
                              {reason}
                              {!lockedOut && ' · Admin override available'}
                            </span>
                          </div>
                        ) : (
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Eligible · Joined {member.joinedAt.slice(0, 10)}
                          </div>
                        )}
                      </div>
                    </label>

                    <div className="shrink-0 text-right">
                      {splitType === 'equal' ? (
                        <span className="text-sm font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                          {isSelected && equalShare !== undefined ? formatCents(equalShare, trip.baseCurrency) : '—'}
                        </span>
                      ) : (
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={!isSelected}
                          aria-label={`Exact share for ${member.name}`}
                          value={isSelected ? exactInputs[member.id] ?? '' : ''}
                          onChange={(e) =>
                            setExactInputs((prev) => ({
                              ...prev,
                              [member.id]: e.target.value,
                            }))
                          }
                          placeholder="0.00"
                          className="w-24 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-md disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="exp-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Notes (optional)
            </label>
            <textarea
              id="exp-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.EXPENSE_NOTES_MAX}
              placeholder="Receipt details, booking reference, or split context"
              className={inputClass}
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg shadow-xs hover:bg-blue-800 dark:hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              {submitting ? 'Saving...' : editingExpense ? 'Save Changes' : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
