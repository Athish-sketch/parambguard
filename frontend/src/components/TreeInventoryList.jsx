import React from 'react';
import {
  AlertTriangle,
  Anchor,
  CheckCircle2,
  Clock,
  Navigation,
  Ruler,
  TreePine,
} from 'lucide-react';
import {
  bearingToCardinal,
  calculateBearing,
  formatDistanceMeters,
  haversineDistance,
  shortestAngleDelta,
} from '../utils/spatialMath';

const STATUS_BADGE = {
  PENDING: {
    label: 'Needs Check',
    className: 'bg-amber-100 text-amber-900',
    Icon: Clock,
  },
  VERIFIED_STANDING: {
    label: 'Safe & Standing',
    className: 'bg-emerald-100 text-emerald-900',
    Icon: CheckCircle2,
  },
  FLAGGED_MISSING: {
    label: 'Missing / Cut',
    className: 'bg-rose-100 text-rose-900',
    Icon: AlertTriangle,
  },
};

export function TreeInventoryList({
  trees,
  userPosition,
  compassHeading,
  onAuditTree,
}) {
  if (!trees || trees.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-emerald-900/20 bg-white p-8 text-center shadow-sm">
        <TreePine className="mx-auto h-10 w-10 text-[#2d6a4f]" />
        <p className="mt-2 text-base font-extrabold text-[#14281d]">
          No trees marked on this land yet
        </p>
        <p className="mt-1 text-xs text-stone-600">
          Tap <strong>+ Mark a Tree</strong> or click a spot on the satellite
          map to save your first tree.
        </p>
      </div>
    );
  }

  return (
    <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {trees.map((tree) => {
        const statusCfg =
          STATUS_BADGE[tree.audit_status] || STATUS_BADGE.PENDING;
        const StatusIcon = statusCfg.Icon;

        const distanceM = userPosition
          ? haversineDistance(
              userPosition.latitude,
              userPosition.longitude,
              tree.latitude,
              tree.longitude
            )
          : NaN;

        const targetBearing = userPosition
          ? calculateBearing(
              userPosition.latitude,
              userPosition.longitude,
              tree.latitude,
              tree.longitude
            )
          : NaN;

        const targetCardinal = Number.isFinite(targetBearing)
          ? bearingToCardinal(targetBearing)
          : '—';

        const relativeArrowDeg = Number.isFinite(targetBearing)
          ? shortestAngleDelta(compassHeading, targetBearing)
          : 0;

        return (
          <article
            key={tree.client_uuid}
            className="flex flex-col justify-between rounded-3xl border border-emerald-900/10 bg-white p-4 shadow-sm transition hover:shadow-md"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[#1b4332] px-2.5 py-0.5 font-mono text-xs font-extrabold text-white">
                      {tree.tag_code}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusCfg.className}`}
                    >
                      <StatusIcon className="h-3 w-3" />
                      {statusCfg.label}
                    </span>
                  </div>
                  <h3 className="mt-2 text-lg font-extrabold text-[#14281d]">
                    {tree.species}
                  </h3>
                </div>

                {tree.sync_status === 'pending' && (
                  <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                    Unsynced
                  </span>
                )}
              </div>

              {(tree.trunk_photo_b64 || tree.context_photo_b64) && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {tree.trunk_photo_b64 && (
                    <img
                      src={tree.trunk_photo_b64}
                      alt={`${tree.tag_code} trunk`}
                      className="h-24 w-full rounded-2xl border border-stone-200 object-cover"
                    />
                  )}
                  {tree.context_photo_b64 && (
                    <img
                      src={tree.context_photo_b64}
                      alt={`${tree.tag_code} surroundings`}
                      className="h-24 w-full rounded-2xl border border-stone-200 object-cover"
                    />
                  )}
                </div>
              )}

              <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-[#f4f7f2] p-3 text-xs">
                <div className="flex items-center gap-1.5 text-[#14281d]">
                  <Ruler className="h-3.5 w-3.5 text-amber-600" />
                  <span>
                    Girth:{' '}
                    <strong>{Number(tree.girth_cm).toFixed(1)} cm</strong>
                  </span>
                </div>
                <div className="text-right font-mono text-[11px] text-stone-600">
                  &plusmn;{Number(tree.gps_accuracy_m).toFixed(1)}m spot
                </div>

                <div className="col-span-2 flex items-center justify-between border-t border-emerald-900/10 pt-2">
                  <span className="text-stone-600">Direction from you:</span>
                  {Number.isFinite(distanceM) ? (
                    <span className="inline-flex items-center gap-1.5 font-mono font-extrabold text-[#1b4332]">
                      <Navigation
                        className="h-3.5 w-3.5 text-amber-600"
                        style={{
                          transform: `rotate(${relativeArrowDeg}deg)`,
                        }}
                      />
                      {formatDistanceMeters(distanceM)} &bull;{' '}
                      {Math.round(targetBearing)}&deg; {targetCardinal}
                    </span>
                  ) : (
                    <span className="text-stone-500">
                      Location pending
                    </span>
                  )}
                </div>
              </div>

              {tree.relative_steps != null && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-1 text-[11px] font-bold text-sky-900">
                  <Anchor className="h-3 w-3" />
                  {tree.relative_steps} steps @{' '}
                  {Math.round(tree.relative_bearing || 0)}&deg; from nearby
                  tree
                </div>
              )}

              {tree.audit_notes && (
                <p className="mt-2 rounded-xl bg-stone-100 px-3 py-2 text-xs text-stone-700">
                  {tree.audit_notes}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => onAuditTree(tree)}
              className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#f4f7f2] px-4 text-xs font-extrabold text-[#1b4332] ring-1 ring-emerald-900/15 transition hover:bg-emerald-100"
            >
              Check Tree Status
            </button>
          </article>
        );
      })}
    </section>
  );
}
