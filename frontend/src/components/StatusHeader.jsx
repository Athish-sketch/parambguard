import React from 'react';
import { Cloud, CloudOff, LogOut, Plus, RefreshCw, Trees } from 'lucide-react';

export function StatusHeader({
  user,
  syncState,
  plots,
  activePlot,
  onSelectPlot,
  onSyncNow,
  onOpenNewPlot,
  onSignOut,
}) {
  const { isOnline, isSyncing, pendingCount } = syncState;

  return (
    <header className="border-b border-emerald-900/15 bg-gradient-to-r from-[#143928] via-[#1b4332] to-[#23533d] text-white shadow-sm">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5">
        {/* Top Brand + User + Sync Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-amber-300 ring-1 ring-white/20">
              <Trees className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold tracking-tight text-white">
                  ParambGuard
                </h1>
                <span
                  data-testid="sync-status-pill"
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    isOnline
                      ? 'bg-emerald-950/60 text-emerald-100 ring-1 ring-emerald-300/30'
                      : 'bg-amber-900/70 text-amber-100 ring-1 ring-amber-300/40'
                  }`}
                >
                  {isOnline ? (
                    <Cloud className="h-3.5 w-3.5 text-emerald-300" />
                  ) : (
                    <CloudOff className="h-3.5 w-3.5 text-amber-300" />
                  )}
                  <span>
                    {pendingCount > 0
                      ? `${pendingCount} saved offline`
                      : isOnline
                        ? 'Synced'
                        : 'Offline Ready'}
                  </span>
                </span>
              </div>
              <p className="text-xs text-emerald-100/80">
                {user?.email
                  ? `Signed in as ${user.full_name || user.email} (${user.email})`
                  : 'Know where every valuable tree on your land stands'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSyncNow}
              disabled={isSyncing}
              className={`inline-flex min-h-12 items-center gap-2 rounded-xl px-4 text-xs font-bold transition disabled:opacity-60 ${
                pendingCount > 0
                  ? 'bg-amber-400 text-emerald-950 shadow hover:bg-amber-300'
                  : 'bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20'
              }`}
            >
              <RefreshCw
                className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`}
              />
              <span>{isSyncing ? 'Syncing…' : 'Sync Backup'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenNewPlot}
              className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-extrabold text-[#1b4332] shadow transition hover:bg-emerald-50"
            >
              <Plus className="h-4 w-4" />
              <span>Add Land</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              title="Sign Out"
              className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-bold text-emerald-100 ring-1 ring-white/15 hover:bg-white/20"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Land Selector Row */}
        {plots.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2.5">
            <label
              htmlFor="top-plot-selector"
              className="text-xs font-bold uppercase tracking-wider text-emerald-100/80"
            >
              Your Land:
            </label>
            <select
              id="top-plot-selector"
              value={activePlot?.client_uuid || ''}
              onChange={(e) => onSelectPlot(e.target.value)}
              className="min-h-12 flex-1 rounded-xl border border-white/20 bg-white/10 px-3 text-sm font-bold text-white focus:border-amber-300 focus:outline-none sm:max-w-md"
            >
              {plots.map((plot) => (
                <option
                  key={plot.client_uuid}
                  value={plot.client_uuid}
                  className="bg-white text-[#14281d]"
                >
                  {plot.name} — {plot.tree_count}{' '}
                  {plot.tree_count === 1 ? 'tree' : 'trees'}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </header>
  );
}
