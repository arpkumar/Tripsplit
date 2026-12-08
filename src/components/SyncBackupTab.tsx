import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CloudOff,
  Download,
  GitMerge,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useTripStore } from '../context/TripStoreContext';
import type { BackupValidationResult } from '../utils/syncAndBackup';

export function SyncBackupTab() {
  const {
    activeBundle,
    browserOnline,
    simulateOffline,
    isEffectivelyOffline,
    setSimulateOffline,
    syncQueue,
    isSyncing,
    lastSyncedAt,
    flushSyncQueue,
    retrySyncItem,
    discardSyncItem,
    resolveConflictItem,
    simulateConcurrentConflict,
    backups,
    createManualBackup,
    restoreBackupSnapshot,
    deleteBackupSnapshot,
    exportActiveTripJson,
    exportActiveTripCsv,
    validateImportJson,
    importBackupBundle,
    resetRajasthanDemo,
    notify,
  } = useTripStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<BackupValidationResult | null>(null);
  const [importFileName, setImportFileName] = useState<string>('');

  const handleDownloadJson = () => {
    const json = exportActiveTripJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeBundle.trip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-backup.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', 'Downloaded checksum-verified JSON trip backup.');
  };

  const handleDownloadCsv = () => {
    const csv = exportActiveTripCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeBundle.trip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', 'Downloaded CSV ledger export.');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    try {
      const text = await file.text();
      const validation = validateImportJson(text);
      setImportPreview(validation);
    } catch (err) {
      setImportPreview({
        valid: false,
        errors: [`Unable to read file: ${err instanceof Error ? err.message : 'File read error'}`],
        warnings: [],
      });
    }
    e.target.value = '';
  };

  const pendingCount = syncQueue.filter((q) => q.status === 'pending').length;
  const conflictCount = syncQueue.filter((q) => q.status === 'conflict').length;
  const failedCount = syncQueue.filter((q) => q.status === 'failed').length;

  return (
    <div className="space-y-6">
      {/* Offline Sync & Connectivity Control Panel */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 shadow-xs dark:shadow-none space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`p-2.5 rounded-lg shrink-0 ${
                isEffectivelyOffline
                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {isEffectivelyOffline ? <WifiOff className="w-5 h-5" /> : <Wifi className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isEffectivelyOffline ? 'Offline Mode Active — Durable Local Queueing' : 'Online & Synchronized'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                Network: {browserOnline ? 'Connected' : 'Browser offline'} · Pending: {pendingCount} · Conflicts: {conflictCount} · Failed: {failedCount}
                {lastSyncedAt ? ` · Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSimulateOffline(!simulateOffline)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                simulateOffline
                  ? 'bg-amber-700 text-white border-amber-700 hover:bg-amber-800'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <CloudOff className="w-3.5 h-3.5" />
              {simulateOffline ? 'Go back online' : 'Simulate offline mode'}
            </button>

            <button
              type="button"
              onClick={flushSyncQueue}
              disabled={isSyncing || isEffectivelyOffline || syncQueue.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg shadow-xs hover:bg-blue-800 dark:hover:bg-blue-500 disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Syncing...' : 'Sync queue now'}
            </button>

            <button
              type="button"
              onClick={simulateConcurrentConflict}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <GitMerge className="w-3.5 h-3.5" />
              Test concurrent conflict
            </button>
          </div>
        </div>

        {/* Sync Outbox & Conflict Resolution Queue */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Outbox Sync Queue & Error Recovery ({syncQueue.length})
          </h3>

          {syncQueue.length === 0 ? (
            <div className="p-4 bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-lg text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>All changes are synchronized. Toggle "Simulate offline mode" and add an expense or edit a stop to verify offline queueing and recovery.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {syncQueue.map((item) => {
                const isConflict = item.status === 'conflict';
                const isFailed = item.status === 'failed';

                return (
                  <div key={item.id} className="p-4 bg-white dark:bg-slate-900 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                          <span className="capitalize">{item.action.replace('_', ' ')}</span>
                          <span>{item.entityType}</span>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">({item.entityId})</span>
                          <span
                            className={`text-xs font-semibold ${
                              isConflict || isFailed
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            · {isConflict ? 'Version conflict' : isFailed ? `Failed (${item.errorCode || 'ERROR'})` : 'Pending sync'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          Queued {new Date(item.queuedAt).toLocaleTimeString()} · Base v{item.baseVersion} · Retries: {item.retryCount}
                        </div>
                        {item.lastError && (
                          <div className="flex items-start gap-1.5 text-xs text-red-700 dark:text-red-400 pt-0.5">
                            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>{item.lastError}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isConflict ? (
                          <>
                            <button
                              type="button"
                              onClick={() => resolveConflictItem(item.id, 'merge')}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
                            >
                              Smart merge
                            </button>
                            <button
                              type="button"
                              onClick={() => resolveConflictItem(item.id, 'keep-local')}
                              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                            >
                              Keep local
                            </button>
                            <button
                              type="button"
                              onClick={() => resolveConflictItem(item.id, 'accept-remote')}
                              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                            >
                              Accept remote
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isEffectivelyOffline}
                              onClick={() => retrySyncItem(item.id)}
                              className="px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/80 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/60 disabled:opacity-45 transition-colors whitespace-nowrap"
                            >
                              Retry now
                            </button>
                            <button
                              type="button"
                              onClick={() => discardSyncItem(item.id)}
                              className="px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors whitespace-nowrap"
                            >
                              Discard
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Side-by-side Local vs Remote diff for concurrent conflicts */}
                    {isConflict && item.remoteSnapshot && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="p-3 rounded-lg bg-blue-50/50 dark:bg-blue-950/25 border border-blue-200/70 dark:border-blue-800/60">
                          <div className="font-semibold text-blue-900 dark:text-blue-200 mb-1">Your offline edit</div>
                          <div className="text-slate-800 dark:text-slate-200">Title: {String(item.payload.title || '—')}</div>
                          <div className="text-slate-600 dark:text-slate-400 mt-0.5">Notes: {String(item.payload.notes || '—')}</div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">Remote member version</div>
                          <div className="text-slate-800 dark:text-slate-200">Title: {String(item.remoteSnapshot.title || '—')}</div>
                          <div className="text-slate-600 dark:text-slate-400 mt-0.5">Notes: {String(item.remoteSnapshot.notes || '—')}</div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Data Backups, Checksum Export & Validated Restore */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 shadow-xs dark:shadow-none space-y-5">
        <div className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Data Backups & Checksum-Verified Restore</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Automatic local restore points are saved before destructive edits, plus full JSON and CSV export/import
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => createManualBackup('Manual Backup Snapshot')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white dark:text-slate-950 bg-slate-900 dark:bg-slate-100 rounded-lg hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap"
            >
              <Archive className="w-3.5 h-3.5" />
              Create snapshot
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON backup
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/80 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Select JSON backup file"
            />
          </div>
        </div>

        {/* JSON Import Dry-Run Validation Preview */}
        {importPreview && (
          <div
            className={`p-4 rounded-lg border text-xs space-y-2.5 animate-panel-in ${
              importPreview.valid
                ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/80'
                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/80'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {importPreview.valid
                  ? `Backup verified: ${importFileName}`
                  : `Backup validation failed: ${importFileName}`}
              </div>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Dismiss
              </button>
            </div>

            {!importPreview.valid ? (
              <ul className="list-disc pl-5 text-red-800 dark:text-red-300 space-y-1">
                {importPreview.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            ) : (
              importPreview.bundle && (
                <div className="space-y-2.5">
                  <div className="text-slate-700 dark:text-slate-300">
                    Trip: <strong className="text-slate-900 dark:text-slate-100">{importPreview.bundle.trip.name}</strong> ·{' '}
                    {importPreview.bundle.stops.length} stops · {importPreview.bundle.members.length} members ·{' '}
                    {importPreview.bundle.expenses.length} expenses · Integrity checksum verified.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await importBackupBundle(importPreview.bundle!, 'new');
                        setImportPreview(null);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors"
                    >
                      Import as new trip
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await importBackupBundle(importPreview.bundle!, 'overwrite');
                        setImportPreview(null);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      Restore & overwrite matching trip
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        )}

        {/* Local Auto-Backup Snapshots List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Local Restore Points ({backups.length})</h3>
            <button
              type="button"
              onClick={resetRajasthanDemo}
              className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:underline transition-colors"
            >
              Reset Rajasthan sample trip
            </button>
          </div>

          <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            {backups.map((snap) => (
              <div
                key={snap.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {snap.tripName} — <span className="font-normal text-slate-600 dark:text-slate-400">{snap.reason}</span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2">
                    <span>{new Date(snap.createdAt).toLocaleString()}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      #{snap.checksum}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{(snap.sizeBytes / 1024).toFixed(1)} KB</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => restoreBackupSnapshot(snap.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteBackupSnapshot(snap.id)}
                    aria-label={`Delete snapshot ${snap.reason}`}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
