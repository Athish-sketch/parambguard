import React, { useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  Camera,
  CheckCircle2,
  Compass,
  Navigation,
  Ruler,
  X,
} from 'lucide-react';
import {
  bearingToCardinal,
  calculateBearing,
  compressImageToBase64,
  formatDistanceMeters,
  haversineDistance,
  shortestAngleDelta,
} from '../utils/spatialMath';

export function AuditVerifyModal({
  tree,
  userPosition,
  compassHeading,
  onClose,
  onSubmitAudit,
}) {
  const [auditNotes, setAuditNotes] = useState(tree?.audit_notes || '');
  const [auditPhotoB64, setAuditPhotoB64] = useState(
    tree?.audit_photo_b64 || ''
  );
  const [error, setError] = useState('');
  const [savingStatus, setSavingStatus] = useState('');

  if (!tree) return null;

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
    : tree.cardinal_dir;

  const arrowDeg = Number.isFinite(targetBearing)
    ? shortestAngleDelta(compassHeading, targetBearing)
    : 0;

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageToBase64(file);
      setAuditPhotoB64(compressed);
    } catch (err) {
      setError(err.message || 'Unable to process recent photo.');
    }
  };

  const handleDecision = async (nextStatus) => {
    setError('');
    setSavingStatus(nextStatus);
    try {
      await onSubmitAudit(tree.client_uuid, {
        audit_status: nextStatus,
        audit_notes: auditNotes,
        audit_photo_b64: auditPhotoB64 || null,
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save tree status.');
    } finally {
      setSavingStatus('');
    }
  };

  const statusPill =
    tree.audit_status === 'VERIFIED_STANDING'
      ? {
          text: 'Safe & Standing',
          cls: 'bg-emerald-100 text-emerald-900',
        }
      : tree.audit_status === 'FLAGGED_MISSING'
        ? { text: 'Missing / Cut', cls: 'bg-rose-100 text-rose-900' }
        : { text: 'Needs Check', cls: 'bg-amber-100 text-amber-900' };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-emerald-950/50 p-3 backdrop-blur-sm">
      <div className="max-h-[94vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-emerald-900/15 bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-emerald-900/10 pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-[#1b4332] px-2.5 py-1 font-mono text-sm font-extrabold text-white">
                {tree.tag_code}
              </span>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${statusPill.cls}`}
              >
                {statusPill.text}
              </span>
            </div>
            <h3 className="mt-1.5 text-xl font-extrabold text-[#14281d]">
              {tree.species}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Tree Check-In modal"
            className="flex min-h-12 min-w-12 items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Saved Reference Photos */}
          <div className="grid grid-cols-2 gap-3">
            <div className="overflow-hidden rounded-2xl border border-stone-200 bg-[#f9fbf8]">
              {tree.trunk_photo_b64 ? (
                <img
                  src={tree.trunk_photo_b64}
                  alt={`${tree.tag_code} trunk`}
                  className="h-36 w-full object-cover"
                />
              ) : (
                <div className="flex h-36 items-center justify-center text-xs text-stone-400">
                  No Trunk Photo
                </div>
              )}
              <div className="border-t border-stone-200 px-3 py-1.5 text-[11px] font-bold text-stone-700">
                Trunk Photo
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-stone-200 bg-[#f9fbf8]">
              {tree.context_photo_b64 ? (
                <img
                  src={tree.context_photo_b64}
                  alt={`${tree.tag_code} view`}
                  className="h-36 w-full object-cover"
                />
              ) : (
                <div className="flex h-36 items-center justify-center text-xs text-stone-400">
                  No View Photo
                </div>
              )}
              <div className="border-t border-stone-200 px-3 py-1.5 text-[11px] font-bold text-stone-700">
                Surroundings Photo
              </div>
            </div>
          </div>

          {/* Spatial Info & Walking Direction */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-900/10 bg-[#f4f7f2] p-3.5">
            <div className="space-y-1.5 text-xs">
              <div className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 font-mono font-bold text-[#1b4332] ring-1 ring-emerald-900/10">
                <Compass className="h-3.5 w-3.5 text-amber-600" />
                Saved Direction: {Math.round(tree.compass_bearing)}&deg;{' '}
                {tree.cardinal_dir}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-stone-700">
                <span className="inline-flex items-center gap-1">
                  <Ruler className="h-3.5 w-3.5 text-[#2d6a4f]" />
                  Trunk Girth:{' '}
                  <strong>{Number(tree.girth_cm).toFixed(1)} cm</strong>
                </span>
                {tree.relative_steps != null && (
                  <span className="inline-flex items-center gap-1 text-sky-800">
                    <Anchor className="h-3.5 w-3.5" />
                    {tree.relative_steps} steps @{' '}
                    {Math.round(tree.relative_bearing || 0)}&deg;
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-900/15 bg-white px-3.5 py-2 shadow-sm">
              <Navigation
                className="h-6 w-6 text-amber-600 transition-transform duration-150"
                style={{ transform: `rotate(${arrowDeg}deg)` }}
              />
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase text-stone-500">
                  From You
                </div>
                <div className="font-mono text-sm font-extrabold text-[#1b4332]">
                  {Number.isFinite(distanceM)
                    ? `${formatDistanceMeters(distanceM)} ${targetCardinal}`
                    : 'No GPS Fix'}
                </div>
              </div>
            </div>
          </div>

          {/* Notes & Recent Photo */}
          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-bold uppercase tracking-wide text-[#1b4332]">
                Your Notes (Optional)
              </span>
              <textarea
                rows={2}
                value={auditNotes}
                onChange={(e) => setAuditNotes(e.target.value)}
                placeholder="Add any observation about this tree..."
                className="mt-1 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] px-3 py-2.5 text-sm text-[#14281d] focus:border-[#2d6a4f] focus:outline-none"
              />
            </label>

            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-900/20 bg-[#f9fbf8] px-4 py-3 text-xs font-bold text-[#14281d] hover:border-[#2d6a4f]">
              <Camera className="h-4 w-4 text-amber-600" />
              <span>
                {auditPhotoB64
                  ? 'Recent Photo Added — Tap to Replace'
                  : 'Take a Recent Photo (Optional)'}
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
              />
            </label>

            {auditPhotoB64 && (
              <img
                src={auditPhotoB64}
                alt="Recent tree check"
                className="h-32 w-full rounded-2xl border border-stone-200 object-cover"
              />
            )}
          </div>

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              {error}
            </p>
          )}

          {/* Landowner Check-In Actions */}
          <div className="pt-1">
            <p className="mb-2 text-xs font-bold text-stone-600">
              Is this tree still standing safely?
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleDecision('VERIFIED_STANDING')}
                disabled={Boolean(savingStatus)}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#15803d] px-4 py-3 text-sm font-extrabold text-white shadow transition hover:bg-[#166534] disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" />
                {savingStatus === 'VERIFIED_STANDING'
                  ? 'Saving…'
                  : 'Yes, Safe & Standing'}
              </button>

              <button
                type="button"
                onClick={() => handleDecision('FLAGGED_MISSING')}
                disabled={Boolean(savingStatus)}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#b91c1c] px-4 py-3 text-sm font-extrabold text-white shadow transition hover:bg-[#991b1b] disabled:opacity-50"
              >
                <AlertTriangle className="h-5 w-5" />
                {savingStatus === 'FLAGGED_MISSING'
                  ? 'Saving…'
                  : 'Missing or Cut Down'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
