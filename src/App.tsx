import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Info,
  KeyRound,
  LogIn,
  LogOut,
  Moon,
  Plus,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { TripStoreProvider, useTripStore } from './context/TripStoreContext';
import { OverviewTab } from './components/OverviewTab';
import { RouteTab } from './components/RouteTab';
import { ExpensesTab } from './components/ExpensesTab';
import { AnalyticsTab } from './components/AnalyticsTab';
import { SyncBackupTab } from './components/SyncBackupTab';
import { ExpenseModal } from './components/ExpenseModal';
import { AddMemberModal, CreateTripModal, EditTripModal, JoinTripModal, StopModal } from './components/TripModals';
import type { TripExpense, TripStop } from './types/trip';

type TabKey = 'overview' | 'route' | 'expenses' | 'analytics' | 'sync';

const NAV_TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'route', label: 'Route' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'sync', label: 'Sync & Backups' },
];

function TripLoadingSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-label="Loading trip data">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5"
          >
            <div className="h-3 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-7 w-32 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-3 w-36 bg-slate-100 dark:bg-slate-800/70 rounded" />
          </div>
        ))}
      </div>
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="h-4 w-44 bg-slate-200 dark:bg-slate-800 rounded" />
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="h-11 w-full bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

function TripSplitShell() {
  const {
    user,
    authLoading,
    signInWithGoogle,
    signOutUser,
    trips,
    activeTripId,
    activeBundle,
    loadingTrip,
    selectTrip,
    actingMember,
    isCurrentAdmin,
    canEditActiveTrip,
    setDemoActingMemberId,
    isEffectivelyOffline,
    syncQueue,
    notifications,
    dismissNotification,
  } = useTripStore();
  const { isDark, toggleTheme } = useTheme();

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<TripExpense | null>(null);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [editTripOpen, setEditTripOpen] = useState(false);
  const [joinTripOpen, setJoinTripOpen] = useState(false);
  const [initialJoinCode, setInitialJoinCode] = useState('');
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [stopModalState, setStopModalState] = useState<{
    open: boolean;
    insertIndex: number | null;
    editingStop: TripStop | null;
  }>({ open: false, insertIndex: null, editingStop: null });

  // Detect shareable invite link (?join=CODE) on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    if (joinParam && joinParam.trim().length >= 6) {
      setInitialJoinCode(joinParam.trim().toUpperCase());
      setJoinTripOpen(true);
    }
  }, []);

  const { trip, members } = activeBundle;
  const pendingOrIssueCount = syncQueue.length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-150">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200/90 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-none">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-lg font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0 rounded"
          >
            TripSplit
          </button>

          {/* Zone 2: 5 clean single-line navigation links */}
          <nav aria-label="Workspace sections" className="hidden md:flex items-center gap-6">
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.key;
              const suffix = tab.key === 'sync' && pendingOrIssueCount > 0 ? ` (${pendingOrIssueCount})` : '';
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-blue-700 dark:border-blue-500 text-blue-700 dark:text-blue-400 font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {tab.label}
                  {suffix}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={!canEditActiveTrip}
              onClick={() => {
                setEditingExpense(null);
                setExpenseModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg shadow-xs hover:bg-blue-800 dark:hover:bg-blue-500 active:scale-[0.99] disabled:opacity-50 transition-all duration-150 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Expense
            </button>
          </div>
        </div>

        {/* Compact Mobile Tab Strip (keeps total sticky height <= 12% of 844px viewport) */}
        <nav aria-label="Mobile workspace sections" className="md:hidden border-t border-slate-200/80 dark:border-slate-800 px-3 overflow-x-auto">
          <div className="flex items-center gap-4 min-w-max">
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.key;
              const suffix = tab.key === 'sync' && pendingOrIssueCount > 0 ? ` (${pendingOrIssueCount})` : '';
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-blue-700 dark:border-blue-500 text-blue-700 dark:text-blue-400 font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                  {suffix}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Main Workspace Frame (264px Sidebar + Fluid Main Content on Desktop; Main First on Mobile) */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)] gap-6 items-start">
        {/* Left Sidebar (below main on mobile so active trip content is immediately above the fold) */}
        <aside className="order-2 lg:order-1 space-y-4 lg:sticky lg:top-20">
          {/* Trips List */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-none space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">Your Trips</h2>
              <button
                type="button"
                onClick={() => setCreateTripOpen(true)}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 transition-colors whitespace-nowrap"
              >
                + New trip
              </button>
            </div>

            <div className="space-y-1.5">
              {trips.map((t) => {
                const selected = t.id === activeTripId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => selectTrip(t.id)}
                    aria-current={selected ? 'true' : undefined}
                    className={`w-full text-left px-3 py-2.5 rounded-lg transition-all duration-150 ${
                      selected
                        ? 'bg-blue-50/90 dark:bg-blue-950/55 text-blue-950 dark:text-blue-100 ring-1 ring-blue-200/90 dark:ring-blue-800/70'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold truncate">{t.name}</span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {t.baseCurrency}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {t.origin} → {t.destination} · {t.status === 'closed' ? 'Closed' : 'Active'}
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setInitialJoinCode('');
                setJoinTripOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/90 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Join trip via code
            </button>
          </div>

          {/* Acting Member Switcher (for Demo / Local trips to test Admin vs Member & Late Joiner roles) */}
          {trip.storageMode !== 'cloud' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-none space-y-2.5">
              <label htmlFor="acting-member-select" className="block text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
                Acting as (Demo Role View)
              </label>
              <select
                id="acting-member-select"
                value={actingMember?.id || ''}
                onChange={(e) => setDemoActingMemberId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role === 'admin' ? 'Admin' : 'Member'})
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Switch between Trip Admin and regular Member to test role-gated overrides and trip locking.
              </p>
            </div>
          )}

          {/* Cloud Sync & Google Account Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-none space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold tracking-wide text-slate-500 dark:text-slate-400">Cloud Collaboration</span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  isEffectivelyOffline
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {isEffectivelyOffline ? <CloudOff className="w-3.5 h-3.5" /> : <Cloud className="w-3.5 h-3.5" />}
                {isEffectivelyOffline ? 'Offline' : 'Ready'}
              </span>
            </div>

            {user ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-8 h-8 rounded-full bg-blue-700 dark:bg-blue-600 text-white text-xs font-semibold flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    {(user.displayName || user.email || 'U').slice(0, 2).toUpperCase()}
                  </span>
                  <div className="text-xs min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {user.displayName || 'Google User'}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate">{user.email}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={signOutUser}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Sign in with Google to sync trips live across devices via Firestore. Local & demo trips work offline immediately.
                </p>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={signInWithGoogle}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {authLoading ? 'Signing in...' : 'Sign in with Google'}
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="order-1 lg:order-2 min-w-0 space-y-6">
          {/* Compact Mobile Quick Trip Bar */}
          <div className="flex lg:hidden items-center gap-2 no-print">
            <label htmlFor="mobile-trip-select" className="sr-only">Switch trip</label>
            <select
              id="mobile-trip-select"
              value={activeTripId}
              onChange={(e) => selectTrip(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.origin} → {t.destination})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setCreateTripOpen(true)}
              className="px-3 py-2 text-xs font-medium text-blue-700 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg whitespace-nowrap shrink-0"
            >
              + New
            </button>
          </div>

          {/* Trip Context Header & Workspace Utility Controls (Theme Switch + Admin Settings) */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-[26px] font-display font-bold text-slate-900 dark:text-slate-100 tracking-tight truncate">
                {trip.name}
              </h1>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {trip.origin} → {trip.destination}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{trip.startDate} to {trip.endDate}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{trip.baseCurrency}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    trip.status === 'closed'
                      ? 'text-amber-800 dark:text-amber-300 font-medium'
                      : 'text-emerald-700 dark:text-emerald-400 font-medium'
                  }
                >
                  {trip.status === 'closed' ? 'Trip Closed' : 'Active Trip'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{isCurrentAdmin ? 'Trip Admin' : 'Member'}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
              {isEffectivelyOffline && (
                <button
                  type="button"
                  onClick={() => setActiveTab('sync')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors whitespace-nowrap shrink-0"
                >
                  <CloudOff className="w-3.5 h-3.5" />
                  Offline · {pendingOrIssueCount} queued
                </button>
              )}

              {isCurrentAdmin && trip.status === 'active' && (
                <button
                  type="button"
                  onClick={() => setEditTripOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Settings className="w-3.5 h-3.5" />
                  Trip settings
                </button>
              )}

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
                {isDark ? 'Light mode' : 'Dark mode'}
              </button>
            </div>
          </div>

          {loadingTrip ? (
            <TripLoadingSkeleton />
          ) : (
            <div key={activeTab} className="animate-panel-in">
              {activeTab === 'overview' && (
                <OverviewTab
                  onOpenAddMember={() => setAddMemberOpen(true)}
                  onOpenJoinTrip={() => {
                    setInitialJoinCode('');
                    setJoinTripOpen(true);
                  }}
                  onGoToTab={setActiveTab}
                />
              )}
              {activeTab === 'route' && (
                <RouteTab
                  onInsertStop={(idx) => setStopModalState({ open: true, insertIndex: idx, editingStop: null })}
                  onEditStop={(stop) => setStopModalState({ open: true, insertIndex: null, editingStop: stop })}
                />
              )}
              {activeTab === 'expenses' && (
                <ExpensesTab
                  onAddExpense={() => {
                    setEditingExpense(null);
                    setExpenseModalOpen(true);
                  }}
                  onEditExpense={(exp) => {
                    setEditingExpense(exp);
                    setExpenseModalOpen(true);
                  }}
                />
              )}
              {activeTab === 'analytics' && <AnalyticsTab />}
              {activeTab === 'sync' && <SyncBackupTab />}
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      <ExpenseModal
        open={expenseModalOpen}
        editingExpense={editingExpense}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpense(null);
        }}
      />
      <CreateTripModal open={createTripOpen} onClose={() => setCreateTripOpen(false)} />
      <EditTripModal open={editTripOpen} onClose={() => setEditTripOpen(false)} />
      <JoinTripModal open={joinTripOpen} initialCode={initialJoinCode} onClose={() => setJoinTripOpen(false)} />
      <AddMemberModal open={addMemberOpen} onClose={() => setAddMemberOpen(false)} />
      <StopModal
        open={stopModalState.open}
        insertIndex={stopModalState.insertIndex}
        editingStop={stopModalState.editingStop}
        onClose={() => setStopModalState({ open: false, insertIndex: null, editingStop: null })}
      />

      {/* Toast Notifications */}
      {notifications.length > 0 && (
        <div
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] no-print"
          aria-live="polite"
        >
          {notifications.map((n) => (
            <div
              key={n.id}
              role={n.tone === 'error' ? 'alert' : 'status'}
              className={`animate-modal-in flex items-start gap-2.5 p-3.5 rounded-xl border shadow-lg text-xs bg-white dark:bg-slate-900 ${
                n.tone === 'error'
                  ? 'border-red-300 dark:border-red-800 text-red-900 dark:text-red-300'
                  : n.tone === 'warning'
                    ? 'border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-300'
                    : n.tone === 'success'
                      ? 'border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
              }`}
            >
              {n.tone === 'error' ? (
                <AlertCircle className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
              ) : n.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              )}
              <span className="flex-1 leading-relaxed">{n.message}</span>
              <button
                type="button"
                onClick={() => dismissNotification(n.id)}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <TripStoreProvider>
          <TripSplitShell />
        </TripStoreProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
