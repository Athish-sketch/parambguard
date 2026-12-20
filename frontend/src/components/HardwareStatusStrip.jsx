import React from 'react';
import { Compass, LocateFixed, MapPin, ShieldAlert } from 'lucide-react';

function lockBadgeClasses(level) {
  if (level === 'excellent' || level === 'good') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-900';
  }
  if (level === 'fair' || level === 'waiting' || level === 'approx') {
    return 'border-amber-200 bg-amber-50 text-amber-900';
  }
  return 'border-rose-200 bg-rose-50 text-rose-900';
}

export function HardwareStatusStrip({ gps, compass, compact = false }) {
  const {
    isSecureContext,
    permissionState: gpsPermission,
    lockQuality,
    requestLocationPermission,
  } = gps;

  const {
    heading,
    cardinalDir,
    hasLiveMagnetometer,
    permissionState: compassPermission,
    requestCompassPermission,
  } = compass;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-900/10 bg-white ${
        compact ? 'p-2.5' : 'p-3'
      } text-xs shadow-sm`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {!isSecureContext && (
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 font-bold text-rose-900">
            <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
            <span>Open via HTTPS on mobile for live GPS</span>
          </span>
        )}

        <span
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold ${lockBadgeClasses(
            lockQuality.level
          )}`}
        >
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span>{lockQuality.label}</span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold ${
            hasLiveMagnetometer
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-stone-200 bg-stone-50 text-stone-700'
          }`}
        >
          <Compass className="h-3.5 w-3.5 text-amber-600" />
          <span>
            {hasLiveMagnetometer
              ? `Compass: ${heading}° ${cardinalDir}`
              : 'Compass: Phone Sensor Ready on Mobile'}
          </span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isSecureContext &&
          (gpsPermission === 'prompt' ||
            gpsPermission === 'denied' ||
            lockQuality.level === 'waiting') && (
            <button
              type="button"
              onClick={requestLocationPermission}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#1b4332] px-3.5 text-xs font-bold text-white hover:bg-[#23533d]"
            >
              <LocateFixed className="h-3.5 w-3.5 text-amber-300" />
              {gpsPermission === 'denied'
                ? 'Allow Location'
                : 'Find My Location'}
            </button>
          )}

        {isSecureContext && compassPermission === 'prompt' && (
          <button
            type="button"
            onClick={requestCompassPermission}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-700/20 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
          >
            <Compass className="h-3.5 w-3.5 text-amber-600" />
            Enable Compass
          </button>
        )}
      </div>
    </div>
  );
}
