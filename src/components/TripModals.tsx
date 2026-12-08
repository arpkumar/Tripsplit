import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import {
  CURRENCY_META,
  TRAVEL_MODE_META,
  type CurrencyCode,
  type TravelMode,
  type TripRole,
  type TripStop,
} from '../types/trip';
import { useTripStore } from '../context/TripStoreContext';
import { parseAmountToCents } from '../utils/ledger';

const modalBackdrop =
  'fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4 overflow-y-auto animate-backdrop-in';
const modalCard =
  'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full shadow-xl animate-modal-in';
const modalHeader =
  'flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800';
const modalInput =
  'w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 transition-colors';
const modalLabel = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5';
const closeBtn =
  'p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors';
const cancelBtn =
  'px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors';
const primaryBtn =
  'inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg shadow-xs hover:bg-blue-800 dark:hover:bg-blue-500 disabled:opacity-60 transition-colors';
const errorBox =
  'flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/80 text-sm text-red-800 dark:text-red-300';

function useEscapeClose(open: boolean, onClose: () => void) {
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
}

export function CreateTripModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { createTrip, user } = useTripStore();
  const [name, setName] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 4);
    return d.toISOString().slice(0, 10);
  });
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>('INR');
  const [budgetInput, setBudgetInput] = useState('');
  const [mode, setMode] = useState<'cloud' | 'local'>(user ? 'cloud' : 'local');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEscapeClose(open, onClose);

  useEffect(() => {
    if (open) {
      setError(null);
      setBudgetInput('');
      setMode(user ? 'cloud' : 'local');
    }
  }, [open, user]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !origin.trim() || !destination.trim()) {
      setError('Trip name, origin, and destination are required.');
      return;
    }
    if (endDate < startDate) {
      setError('End date cannot be earlier than start date.');
      return;
    }
    let budgetCents: number | undefined;
    if (budgetInput.trim()) {
      const parsed = parseAmountToCents(budgetInput);
      if (Number.isNaN(parsed) || parsed <= 0) {
        setError('Enter a valid positive trip budget or leave it blank.');
        return;
      }
      budgetCents = parsed;
    }
    setBusy(true);
    try {
      await createTrip({ name, origin, destination, startDate, endDate, baseCurrency, budgetCents, mode });
      setName('');
      setOrigin('');
      setDestination('');
      setBudgetInput('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create trip.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-trip-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`${modalCard} max-w-lg`}>
        <div className={modalHeader}>
          <h2 id="create-trip-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">Create New Group Trip</h2>
          <button type="button" onClick={onClose} aria-label="Close create trip dialog" className={closeBtn}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className={errorBox} role="alert">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="new-trip-name" className={modalLabel}>Trip name</label>
            <input
              id="new-trip-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Himachal Road Trip"
              className={modalInput}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="new-trip-origin" className={modalLabel}>Origin</label>
              <input
                id="new-trip-origin"
                type="text"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="e.g., Delhi"
                className={modalInput}
                required
              />
            </div>
            <div>
              <label htmlFor="new-trip-dest" className={modalLabel}>Destination</label>
              <input
                id="new-trip-dest"
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="e.g., Manali"
                className={modalInput}
                required
              />
            </div>
            <div>
              <label htmlFor="new-trip-start" className={modalLabel}>Start date</label>
              <input
                id="new-trip-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`${modalInput} font-mono`}
                required
              />
            </div>
            <div>
              <label htmlFor="new-trip-end" className={modalLabel}>End date</label>
              <input
                id="new-trip-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={`${modalInput} font-mono`}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="new-trip-currency" className={modalLabel}>Base currency</label>
              <select
                id="new-trip-currency"
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value as CurrencyCode)}
                className={modalInput}
              >
                {(Object.keys(CURRENCY_META) as CurrencyCode[]).map((code) => (
                  <option key={code} value={code}>
                    {CURRENCY_META[code].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className={modalLabel}>Sync mode</span>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  disabled={!user}
                  onClick={() => setMode('cloud')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    mode === 'cloud'
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 disabled:opacity-40'
                  }`}
                >
                  Cloud Sync
                </button>
                <button
                  type="button"
                  onClick={() => setMode('local')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    mode === 'local'
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Local / Offline
                </button>
              </div>
              {!user && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Sign in with Google for live multi-device cloud sync.</p>}
            </div>
          </div>

          <div>
            <label htmlFor="new-trip-budget" className={modalLabel}>
              Trip budget guardrail ({CURRENCY_META[baseCurrency].symbol.trim()}, optional)
            </label>
            <input
              id="new-trip-budget"
              type="text"
              inputMode="decimal"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              placeholder="e.g., 25000 (leave blank for no budget limit)"
              className={`${modalInput} font-mono tabular-nums`}
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className={cancelBtn}>Cancel</button>
            <button type="submit" disabled={busy} className={primaryBtn}>
              <Check className="w-4 h-4" />
              {busy ? 'Creating...' : 'Create Trip'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function EditTripModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { activeBundle, updateTripSettings } = useTripStore();
  const { trip } = activeBundle;
  const [name, setName] = useState(trip.name);
  const [origin, setOrigin] = useState(trip.origin);
  const [destination, setDestination] = useState(trip.destination);
  const [startDate, setStartDate] = useState(trip.startDate);
  const [endDate, setEndDate] = useState(trip.endDate);
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>(trip.baseCurrency);
  const [budgetInput, setBudgetInput] = useState(trip.budgetCents ? (trip.budgetCents / 100).toString() : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEscapeClose(open, onClose);

  useEffect(() => {
    if (open) {
      setName(trip.name);
      setOrigin(trip.origin);
      setDestination(trip.destination);
      setStartDate(trip.startDate);
      setEndDate(trip.endDate);
      setBaseCurrency(trip.baseCurrency);
      setBudgetInput(trip.budgetCents ? (trip.budgetCents / 100).toString() : '');
      setError(null);
    }
  }, [open, trip]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !origin.trim() || !destination.trim()) {
      setError('Trip name, origin, and destination are required.');
      return;
    }
    if (endDate < startDate) {
      setError('End date cannot be earlier than start date.');
      return;
    }
    let budgetCents: number | undefined;
    if (budgetInput.trim()) {
      const parsed = parseAmountToCents(budgetInput);
      if (Number.isNaN(parsed) || parsed <= 0) {
        setError('Enter a valid positive trip budget or leave it blank.');
        return;
      }
      budgetCents = parsed;
    }
    setBusy(true);
    try {
      await updateTripSettings({ name, origin, destination, startDate, endDate, baseCurrency, budgetCents });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update trip settings.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-trip-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`${modalCard} max-w-lg`}>
        <div className={modalHeader}>
          <h2 id="edit-trip-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">Edit Trip Settings (Admin)</h2>
          <button type="button" onClick={onClose} aria-label="Close trip settings dialog" className={closeBtn}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className={errorBox} role="alert">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="edit-trip-name" className={modalLabel}>Trip name</label>
            <input
              id="edit-trip-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={modalInput}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-trip-origin" className={modalLabel}>Origin</label>
              <input
                id="edit-trip-origin"
                type="text"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                className={modalInput}
                required
              />
            </div>
            <div>
              <label htmlFor="edit-trip-dest" className={modalLabel}>Destination</label>
              <input
                id="edit-trip-dest"
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className={modalInput}
                required
              />
            </div>
            <div>
              <label htmlFor="edit-trip-start" className={modalLabel}>Start date</label>
              <input
                id="edit-trip-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`${modalInput} font-mono`}
                required
              />
            </div>
            <div>
              <label htmlFor="edit-trip-end" className={modalLabel}>End date</label>
              <input
                id="edit-trip-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={`${modalInput} font-mono`}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-trip-currency" className={modalLabel}>Base currency</label>
              <select
                id="edit-trip-currency"
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value as CurrencyCode)}
                className={modalInput}
              >
                {(Object.keys(CURRENCY_META) as CurrencyCode[]).map((code) => (
                  <option key={code} value={code}>
                    {CURRENCY_META[code].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="edit-trip-budget" className={modalLabel}>
                Budget guardrail ({CURRENCY_META[baseCurrency].symbol.trim()}, optional)
              </label>
              <input
                id="edit-trip-budget"
                type="text"
                inputMode="decimal"
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                placeholder="No limit"
                className={`${modalInput} font-mono tabular-nums`}
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className={cancelBtn}>Cancel</button>
            <button type="submit" disabled={busy} className={primaryBtn}>
              <Check className="w-4 h-4" />
              {busy ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function JoinTripModal({ open, initialCode, onClose }: { open: boolean; initialCode?: string; onClose: () => void }) {
  const { joinTripByCode, user } = useTripStore();
  const [code, setCode] = useState(initialCode || '');
  const [name, setName] = useState(user?.displayName || '');
  const [joinedAt, setJoinedAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEscapeClose(open, onClose);

  useEffect(() => {
    if (open) {
      setCode(initialCode || '');
      setName(user?.displayName || '');
      setError(null);
    }
  }, [open, initialCode, user]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim()) {
      setError('Enter the 8-character trip join code.');
      return;
    }
    if (!name.trim()) {
      setError('Enter your display name.');
      return;
    }
    setBusy(true);
    try {
      await joinTripByCode(code, name, joinedAt);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join trip.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-trip-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`${modalCard} max-w-md`}>
        <div className={modalHeader}>
          <h2 id="join-trip-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">Join Trip via Invite Code</h2>
          <button type="button" onClick={onClose} aria-label="Close join trip dialog" className={closeBtn}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className={errorBox} role="alert">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="join-code-input" className={modalLabel}>Join code</label>
            <input
              id="join-code-input"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="e.g., RAJ2026X"
              className={`${modalInput} font-mono uppercase tracking-wider`}
              required
            />
          </div>

          <div>
            <label htmlFor="join-name-input" className={modalLabel}>Your name</label>
            <input
              id="join-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Vikram Singh"
              className={modalInput}
              required
            />
          </div>

          <div>
            <label htmlFor="join-date-input" className={modalLabel}>
              Join date & time (expenses prior to this are automatically excluded)
            </label>
            <input
              id="join-date-input"
              type="datetime-local"
              value={joinedAt}
              onChange={(e) => setJoinedAt(e.target.value)}
              className={`${modalInput} font-mono`}
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className={cancelBtn}>Cancel</button>
            <button type="submit" disabled={busy} className={primaryBtn}>
              {busy ? 'Joining...' : 'Join Trip'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function StopModal({
  open,
  insertIndex,
  editingStop,
  onClose,
}: {
  open: boolean;
  insertIndex: number | null;
  editingStop: TripStop | null;
  onClose: () => void;
}) {
  const { activeBundle, insertStop, updateStop } = useTripStore();
  const [name, setName] = useState('');
  const [travelMode, setTravelMode] = useState<TravelMode>('car');
  const [plannedArrival, setPlannedArrival] = useState('');
  const [plannedDeparture, setPlannedDeparture] = useState('');
  const [durationLabel, setDurationLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEscapeClose(open, onClose);

  const isFirstStop = editingStop ? editingStop.orderIndex === 0 : insertIndex === 0;

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingStop) {
      setName(editingStop.name);
      setTravelMode(editingStop.travelModeFromPrev);
      setPlannedArrival(editingStop.plannedArrival);
      setPlannedDeparture(editingStop.plannedDeparture);
      setDurationLabel(editingStop.durationLabel);
      setNotes(editingStop.notes);
    } else {
      setName('');
      setTravelMode(insertIndex === 0 ? 'none' : 'car');
      setPlannedArrival(`${activeBundle.trip.startDate}T10:00`);
      setPlannedDeparture(`${activeBundle.trip.startDate}T16:00`);
      setDurationLabel('6 hours');
      setNotes('');
    }
  }, [open, editingStop, insertIndex, activeBundle.trip.startDate]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Stop name is required.');
      return;
    }
    setBusy(true);
    try {
      if (editingStop) {
        await updateStop(editingStop.id, {
          name: name.trim(),
          travelModeFromPrev: isFirstStop ? 'none' : travelMode,
          plannedArrival,
          plannedDeparture,
          durationLabel: durationLabel.trim(),
          notes: notes.trim(),
        });
      } else {
        await insertStop(insertIndex ?? activeBundle.stops.length, {
          name: name.trim(),
          travelModeFromPrev: isFirstStop ? 'none' : travelMode,
          plannedArrival,
          plannedDeparture,
          durationLabel: durationLabel.trim(),
          notes: notes.trim(),
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save stop.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="stop-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`${modalCard} max-w-lg`}>
        <div className={modalHeader}>
          <h2 id="stop-modal-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {editingStop ? `Edit Stop: ${editingStop.name}` : `Insert Stop at Position ${(insertIndex ?? activeBundle.stops.length) + 1}`}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close stop dialog" className={closeBtn}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className={errorBox} role="alert">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="stop-name-input" className={modalLabel}>Stop / City name</label>
              <input
                id="stop-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Kishangarh, Chittorgarh, Mount Abu"
                className={modalInput}
                required
              />
            </div>

            {!isFirstStop && (
              <div>
                <label htmlFor="stop-mode-select" className={modalLabel}>
                  Travel mode from previous stop
                </label>
                <select
                  id="stop-mode-select"
                  value={travelMode}
                  onChange={(e) => setTravelMode(e.target.value as TravelMode)}
                  className={modalInput}
                >
                  {(['car', 'bus', 'train', 'flight', 'bike', 'walking', 'ferry'] as TravelMode[]).map((m) => (
                    <option key={m} value={m}>
                      {TRAVEL_MODE_META[m].label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={isFirstStop ? 'sm:col-span-2' : ''}>
              <label htmlFor="stop-duration-input" className={modalLabel}>Duration of stay</label>
              <input
                id="stop-duration-input"
                type="text"
                value={durationLabel}
                onChange={(e) => setDurationLabel(e.target.value)}
                placeholder="e.g., 1 night, 4 hours"
                className={modalInput}
              />
            </div>

            <div>
              <label htmlFor="stop-arrival-input" className={modalLabel}>Planned arrival</label>
              <input
                id="stop-arrival-input"
                type="datetime-local"
                value={plannedArrival}
                onChange={(e) => setPlannedArrival(e.target.value)}
                className={`${modalInput} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="stop-departure-input" className={modalLabel}>Planned departure</label>
              <input
                id="stop-departure-input"
                type="datetime-local"
                value={plannedDeparture}
                onChange={(e) => setPlannedDeparture(e.target.value)}
                className={`${modalInput} font-mono`}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="stop-notes-input" className={modalLabel}>Stop notes</label>
              <textarea
                id="stop-notes-input"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Hotel address, meeting point, sightseeing plan"
                className={modalInput}
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className={cancelBtn}>Cancel</button>
            <button type="submit" disabled={busy} className={primaryBtn}>
              <Check className="w-4 h-4" />
              {busy ? 'Saving...' : editingStop ? 'Save Stop' : 'Add Stop'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddMemberModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { activeBundle, addMember } = useTripStore();
  const [name, setName] = useState('');
  const [role, setRole] = useState<TripRole>('member');
  const [joinedAt, setJoinedAt] = useState(`${activeBundle.trip.startDate}T10:00`);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEscapeClose(open, onClose);

  useEffect(() => {
    if (open) {
      setName('');
      setRole('member');
      setJoinedAt(`${activeBundle.trip.startDate}T10:00`);
      setError(null);
    }
  }, [open, activeBundle.trip.startDate]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Enter member name.');
      return;
    }
    setBusy(true);
    try {
      await addMember({ name, role, joinedAt });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add member.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-member-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`${modalCard} max-w-md`}>
        <div className={modalHeader}>
          <h2 id="add-member-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">Add Trip Member</h2>
          <button type="button" onClick={onClose} aria-label="Close add member dialog" className={closeBtn}>
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className={errorBox} role="alert">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="member-name-input" className={modalLabel}>Full name</label>
            <input
              id="member-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Priya Nair"
              className={modalInput}
              required
            />
          </div>

          <div>
            <label htmlFor="member-role-select" className={modalLabel}>Role</label>
            <select
              id="member-role-select"
              value={role}
              onChange={(e) => setRole(e.target.value as TripRole)}
              className={modalInput}
            >
              <option value="member">Member</option>
              <option value="admin">Trip Admin</option>
            </select>
          </div>

          <div>
            <label htmlFor="member-joined-input" className={modalLabel}>
              Join date & time (controls late-joiner expense eligibility)
            </label>
            <input
              id="member-joined-input"
              type="datetime-local"
              value={joinedAt}
              onChange={(e) => setJoinedAt(e.target.value)}
              className={`${modalInput} font-mono`}
              required
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className={cancelBtn}>Cancel</button>
            <button type="submit" disabled={busy} className={primaryBtn}>
              {busy ? 'Adding...' : 'Add Member'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
