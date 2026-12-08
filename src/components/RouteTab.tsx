import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Bus,
  Car,
  Compass,
  Footprints,
  MapPin,
  Pencil,
  Plane,
  Plus,
  Ship,
  Train,
  Trash2,
  Utensils,
} from 'lucide-react';
import { TRAVEL_MODE_META, type TravelMode, type TripStop } from '../types/trip';
import { useTripStore } from '../context/TripStoreContext';
import { formatTravelDuration, getStopTravelGuide } from '../utils/routeUtils';
import { formatCents } from '../utils/ledger';

interface RouteTabProps {
  onInsertStop: (index: number) => void;
  onEditStop: (stop: TripStop) => void;
}

function ModeIcon({ mode, className = 'w-4 h-4' }: { mode: TravelMode; className?: string }) {
  switch (mode) {
    case 'train':
      return <Train className={className} />;
    case 'car':
      return <Car className={className} />;
    case 'bus':
      return <Bus className={className} />;
    case 'flight':
      return <Plane className={className} />;
    case 'bike':
      return <Bike className={className} />;
    case 'walking':
      return <Footprints className={className} />;
    case 'ferry':
      return <Ship className={className} />;
    default:
      return <MapPin className={className} />;
  }
}

export function RouteTab({ onInsertStop, onEditStop }: RouteTabProps) {
  const { activeBundle, canEditActiveTrip, changeLegMode, moveStop, deleteStop } = useTripStore();
  const { trip, stops, expenses } = activeBundle;
  const [expandedGuideId, setExpandedGuideId] = useState<string | null>(stops[1]?.id || null);
  const [focusedStopId, setFocusedStopId] = useState<string | null>(null);

  const spendByStop = useMemo(() => {
    const map = new Map<string, number>();
    for (const exp of expenses) {
      if (exp.stopId) {
        map.set(exp.stopId, (map.get(exp.stopId) || 0) + exp.amountCents);
      }
    }
    return map;
  }, [expenses]);

  const totalTravelMinutes = useMemo(
    () => stops.reduce((acc, s, idx) => acc + (idx === 0 ? 0 : s.estimatedTravelMinutes || 0), 0),
    [stops]
  );

  const jumpToStop = (stopId: string) => {
    setFocusedStopId(stopId);
    const el = document.getElementById(`route-stop-${stopId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.setTimeout(() => {
      setFocusedStopId((prev) => (prev === stopId ? null : prev));
    }, 1500);
  };

  return (
    <div className="space-y-6">
      {/* Interactive Multi-Stop Route Schematic */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-6 shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Shared Multi-Stop Route Schematic</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {stops.length} stops · {Math.max(0, stops.length - 1)} legs · Est. transit {formatTravelDuration(totalTravelMinutes)} · Click any stop to jump below
            </p>
          </div>
          {canEditActiveTrip && (
            <button
              type="button"
              onClick={() => onInsertStop(stops.length)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg shadow-xs hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Append stop
            </button>
          )}
        </div>

        <div className="overflow-x-auto pb-2">
          <div className="flex items-start justify-between min-w-max gap-0 py-2 pr-2">
            {stops.map((stop, idx) => {
              const isOrigin = idx === 0;
              const isDest = idx === stops.length - 1;
              const stopSpend = spendByStop.get(stop.id) || 0;

              return (
                <React.Fragment key={stop.id}>
                  {idx > 0 && (
                    <div className="flex flex-col items-center px-2 min-w-[88px] flex-1 pt-1">
                      <div className="flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap">
                        <ModeIcon mode={stop.travelModeFromPrev} className="w-3.5 h-3.5" />
                        <span>{TRAVEL_MODE_META[stop.travelModeFromPrev].shortLabel}</span>
                      </div>
                      <div className="w-full h-0.5 bg-slate-300 dark:bg-slate-700 my-2 relative">
                        <div className="absolute right-0 -top-[3px] w-2 h-2 border-t-2 border-r-2 border-slate-400 dark:border-slate-500 rotate-45" />
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatTravelDuration(stop.estimatedTravelMinutes)}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => jumpToStop(stop.id)}
                    className="group flex flex-col items-center text-center min-w-[100px] px-2 rounded-lg focus:outline-none shrink-0"
                  >
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-mono font-semibold border transition-transform duration-150 group-hover:scale-105 ${
                        isOrigin || isDest
                          ? 'bg-blue-700 dark:bg-blue-600 text-white border-blue-700 dark:border-blue-600 shadow-xs'
                          : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-slate-300 dark:border-slate-700 group-hover:border-blue-500 dark:group-hover:border-blue-400'
                      }`}
                    >
                      {idx + 1}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 transition-colors mt-2">
                      {stop.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {isOrigin ? 'Origin' : isDest ? 'Destination' : stop.durationLabel || 'Stopover'}
                    </div>
                    {stopSpend > 0 && (
                      <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-0.5">
                        {formatCents(stopSpend, trip.baseCurrency)}
                      </div>
                    )}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </section>

      {/* Connected Multi-Stop Itinerary Timeline */}
      <section className="space-y-0" aria-label="Editable route stops">
        {stops.map((stop, idx) => {
          const isOrigin = idx === 0;
          const isDest = idx === stops.length - 1;
          const guide = getStopTravelGuide(stop.name);
          const showGuide = expandedGuideId === stop.id;
          const isFocused = focusedStopId === stop.id;
          const stopSpend = spendByStop.get(stop.id) || 0;

          return (
            <div key={stop.id}>
              {/* Connected Vertical Journey Leg Rail BEFORE stop (for idx > 0) */}
              {idx > 0 && (
                <div className="ml-6 sm:ml-8 pl-5 sm:pl-6 py-3 border-l-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                      <ModeIcon mode={stop.travelModeFromPrev} className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                      {stops[idx - 1].name} → {stop.name}
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <label htmlFor={`leg-mode-${stop.id}`} className="sr-only">
                      Travel mode from {stops[idx - 1].name} to {stop.name}
                    </label>
                    <select
                      id={`leg-mode-${stop.id}`}
                      value={stop.travelModeFromPrev}
                      disabled={!canEditActiveTrip}
                      onChange={(e) => changeLegMode(stop.id, e.target.value as TravelMode)}
                      className="px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
                    >
                      {(['car', 'bus', 'train', 'flight', 'bike', 'walking', 'ferry'] as TravelMode[]).map((mode) => (
                        <option key={mode} value={mode}>
                          {TRAVEL_MODE_META[mode].label}
                        </option>
                      ))}
                    </select>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Est. {formatTravelDuration(stop.estimatedTravelMinutes)}
                    </span>
                  </div>

                  {canEditActiveTrip && (
                    <button
                      type="button"
                      onClick={() => onInsertStop(idx)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Insert stop between {stops[idx - 1].name} & {stop.name}
                    </button>
                  )}
                </div>
              )}

              {/* Stop Card */}
              <article
                id={`route-stop-${stop.id}`}
                className={`bg-white dark:bg-slate-900 border rounded-xl p-5 shadow-xs dark:shadow-none transition-all duration-200 ${
                  isFocused
                    ? 'border-blue-500 dark:border-blue-400 ring-2 ring-blue-500/20'
                    : 'border-slate-200/90 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-mono font-semibold shrink-0 ${
                        isOrigin || isDest
                          ? 'bg-blue-700 dark:bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {idx + 1}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{stop.name}</h3>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {isOrigin ? 'Origin' : isDest ? 'Destination' : `Stop ${idx + 1}`}
                          {stop.durationLabel ? ` · ${stop.durationLabel}` : ''}
                          {stopSpend > 0 ? ` · ${formatCents(stopSpend, trip.baseCurrency)} spent` : ''}
                        </span>
                      </div>

                      <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                        {stop.plannedArrival && <span>Arrive: {stop.plannedArrival.replace('T', ' ')}</span>}
                        {stop.plannedDeparture && <span>Depart: {stop.plannedDeparture.replace('T', ' ')}</span>}
                      </div>

                      {stop.notes && <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">{stop.notes}</p>}
                    </div>
                  </div>

                  {/* Stop Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExpandedGuideId(showGuide ? null : stop.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        showGuide
                          ? 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800/80'
                          : 'text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Compass className="w-3.5 h-3.5" />
                      {showGuide ? 'Hide guide' : 'Places & food'}
                    </button>

                    {canEditActiveTrip && (
                      <>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveStop(idx, idx - 1)}
                          aria-label={`Move ${stop.name} earlier`}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === stops.length - 1}
                          onClick={() => moveStop(idx, idx + 1)}
                          aria-label={`Move ${stop.name} later`}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditStop(stop)}
                          aria-label={`Edit ${stop.name}`}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {stops.length > 2 && (
                          <button
                            type="button"
                            onClick={() => deleteStop(stop.id)}
                            aria-label={`Remove ${stop.name}`}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Expandable Curated Local Travel Guide */}
                {showGuide && (
                  <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs animate-panel-in">
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                        <Compass className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                        Suggested places in {guide.city}
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{guide.places.join(' · ')}</p>
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                        <Utensils className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        Local food to try (typical stay: {guide.typicalStay})
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{guide.localFood.join(' · ')}</p>
                    </div>
                  </div>
                )}
              </article>
            </div>
          );
        })}
      </section>
    </div>
  );
}
