/**
 * Real-world hardware field sensor hooks for ParambGuard (zero simulation):
 * - `useGpsTracker()`: Continuous `navigator.geolocation.watchPosition` (`enableHighAccuracy: true`)
 *   with HTTPS secure-context verification, permission prompts, and lock quality classification.
 * - `useCompassHeading()`: Live `DeviceOrientationEvent` magnetometer (`webkitCompassHeading` /
 *   `deviceorientationabsolute` / `360 - alpha`) with iOS permission flow and hardware availability status.
 * - `useWeightedCentroidSampler()`: 5-second `navigator.geolocation.watchPosition` capture
 *   weighted by `1 / accuracy^2`, discarding fixes with `accuracy > 12m`.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bearingToCardinal,
  computeWeightedCentroid,
} from '../utils/spatialMath';

function normalizeDegrees(deg) {
  return ((Math.round(deg) % 360) + 360) % 360;
}

/**
 * Determine whether the current browser origin supports hardware geolocation & magnetometer APIs.
 */
export function getSecureContextInfo() {
  if (typeof window === 'undefined') {
    return { isSecureContext: true, origin: 'unknown', protocol: 'https:' };
  }
  return {
    isSecureContext: Boolean(window.isSecureContext),
    origin: window.location?.origin || '',
    protocol: window.location?.protocol || '',
  };
}

/**
 * Classify horizontal GPS accuracy (`coords.accuracy` in meters) into field-ready tiers.
 */
export function classifyGpsLockQuality({
  position,
  permissionState,
  isSecureContext,
  gpsError,
}) {
  if (!isSecureContext) {
    return {
      level: 'insecure',
      label: 'HTTPS needed for live GPS — Tap map to place trees',
      isPinReady: false,
    };
  }
  if (permissionState === 'unsupported') {
    return {
      level: 'unsupported',
      label: 'GPS unavailable — Tap map to place trees',
      isPinReady: false,
    };
  }
  if (permissionState === 'denied') {
    return {
      level: 'denied',
      label: 'Location permission off — Tap map or allow GPS',
      isPinReady: false,
    };
  }
  if (!position) {
    return {
      level: 'waiting',
      label: gpsError ? 'Finding your location...' : 'Finding your location...',
      isPinReady: false,
    };
  }

  const acc = Number(position.accuracy);
  const formatted = Number.isFinite(acc) ? `±${Math.round(acc)}m` : '';

  if (acc <= 6) {
    return {
      level: 'excellent',
      label: `GPS Ready (±${acc.toFixed(1)}m)`,
      isPinReady: true,
    };
  }
  if (acc <= 12) {
    return {
      level: 'good',
      label: `GPS Ready (±${acc.toFixed(1)}m)`,
      isPinReady: true,
    };
  }
  if (acc <= 35) {
    return {
      level: 'fair',
      label: `Approximate GPS (${formatted})`,
      isPinReady: false,
    };
  }
  return {
    level: 'approx',
    label: 'Desktop / Approximate Location — Tap map to place trees',
    isPinReady: false,
  };
}

/**
 * Live magnetometer compass hook powered by `DeviceOrientationEvent`.
 * Falls back to an explicit manual bearing value only when no hardware magnetometer reports.
 */
export function useCompassHeading(initialManualHeading = 0) {
  const { isSecureContext } = getSecureContextInfo();
  const [liveHeading, setLiveHeading] = useState(null);
  const [manualHeading, setManualHeadingState] = useState(() =>
    normalizeDegrees(initialManualHeading)
  );
  const [permissionState, setPermissionState] = useState(() => {
    if (!isSecureContext) return 'insecure';
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      return 'unsupported';
    }
    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      return 'prompt';
    }
    return 'granted';
  });

  const hasAbsoluteRef = useRef(false);

  const setManualHeading = useCallback((value) => {
    setManualHeadingState(normalizeDegrees(Number(value) || 0));
  }, []);

  useEffect(() => {
    if (permissionState !== 'granted' || typeof window === 'undefined') {
      return undefined;
    }

    const handleAbsolute = (event) => {
      if (typeof event.alpha === 'number' && !Number.isNaN(event.alpha)) {
        hasAbsoluteRef.current = true;
        setLiveHeading(normalizeDegrees(360 - event.alpha));
      }
    };

    const handleOrientation = (event) => {
      if (
        typeof event.webkitCompassHeading === 'number' &&
        !Number.isNaN(event.webkitCompassHeading)
      ) {
        hasAbsoluteRef.current = true;
        setLiveHeading(normalizeDegrees(event.webkitCompassHeading));
        return;
      }

      if (hasAbsoluteRef.current && event.absolute !== true) {
        return;
      }

      if (typeof event.alpha === 'number' && !Number.isNaN(event.alpha)) {
        setLiveHeading(normalizeDegrees(360 - event.alpha));
      }
    };

    window.addEventListener('deviceorientationabsolute', handleAbsolute, true);
    window.addEventListener('deviceorientation', handleOrientation, true);

    return () => {
      window.removeEventListener(
        'deviceorientationabsolute',
        handleAbsolute,
        true
      );
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, [permissionState]);

  const requestCompassPermission = useCallback(async () => {
    if (!isSecureContext) {
      setPermissionState('insecure');
      return 'insecure';
    }
    if (
      typeof window === 'undefined' ||
      !('DeviceOrientationEvent' in window)
    ) {
      setPermissionState('unsupported');
      return 'unsupported';
    }

    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const result = await window.DeviceOrientationEvent.requestPermission();
        const mapped = result === 'granted' ? 'granted' : 'denied';
        setPermissionState(mapped);
        return mapped;
      } catch {
        setPermissionState('denied');
        return 'denied';
      }
    }

    setPermissionState('granted');
    return 'granted';
  }, [isSecureContext]);

  const hasLiveMagnetometer = liveHeading !== null;
  const heading = hasLiveMagnetometer ? liveHeading : manualHeading;

  return {
    heading,
    cardinalDir: bearingToCardinal(heading),
    source: hasLiveMagnetometer ? 'magnetometer' : 'fallback',
    liveHeading,
    manualHeading,
    setManualHeading,
    hasLiveMagnetometer,
    permissionState,
    isSecureContext,
    requestCompassPermission,
  };
}

/**
 * Continuous real-world GPS tracker via `navigator.geolocation.watchPosition`
 * (`enableHighAccuracy: true`) with permission checks, HTTPS status, and lock quality.
 */
export function useGpsTracker() {
  const { isSecureContext, origin, protocol } = getSecureContextInfo();
  const [position, setPosition] = useState(null);
  const [gpsError, setGpsError] = useState(null);
  const [isWatching, setIsWatching] = useState(false);
  const [watchGeneration, setWatchGeneration] = useState(0);
  const [permissionState, setPermissionState] = useState(() => {
    if (!isSecureContext) return 'insecure';
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return 'unsupported';
    }
    return 'prompt';
  });

  useEffect(() => {
    if (
      !isSecureContext ||
      typeof navigator === 'undefined' ||
      !navigator.permissions?.query
    ) {
      return undefined;
    }

    let cancelled = false;
    let statusObj = null;

    navigator.permissions
      .query({ name: 'geolocation' })
      .then((res) => {
        if (cancelled) return;
        statusObj = res;
        setPermissionState(res.state);
        res.onchange = () => {
          if (!cancelled) {
            setPermissionState(res.state);
          }
        };
      })
      .catch(() => {
        // Safari/older browsers throw on permissions.query('geolocation')
      });

    return () => {
      cancelled = true;
      if (statusObj) {
        statusObj.onchange = null;
      }
    };
  }, [isSecureContext]);

  useEffect(() => {
    if (
      !isSecureContext ||
      typeof navigator === 'undefined' ||
      !('geolocation' in navigator)
    ) {
      if (!isSecureContext) {
        setGpsError('Browser requires HTTPS origin for GPS hardware access.');
      } else {
        setGpsError('Geolocation API unavailable in this browser.');
      }
      return undefined;
    }

    setIsWatching(true);
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setPermissionState('granted');
        setPosition({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
          speed: pos.coords.speed,
          timestamp: pos.timestamp,
        });
        setGpsError(null);
      },
      (err) => {
        if (err.code === 1) {
          setPermissionState('denied');
          setGpsError('Location access denied. Allow GPS in browser settings.');
        } else if (err.code === 2) {
          setGpsError('GPS satellites unavailable under current canopy.');
        } else if (err.code === 3) {
          setGpsError('GPS lock timed out; retrying...');
        } else {
          setGpsError(err.message || 'Unable to acquire GPS fix.');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 1000,
        timeout: 15000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
      setIsWatching(false);
    };
  }, [isSecureContext, watchGeneration]);

  const requestLocationPermission = useCallback(() => {
    if (!isSecureContext) {
      setPermissionState('insecure');
      setGpsError('Serve ParambGuard over HTTPS to enable hardware GPS.');
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setPermissionState('unsupported');
      return;
    }

    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPermissionState('granted');
        setPosition({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
          speed: pos.coords.speed,
          timestamp: pos.timestamp,
        });
        setWatchGeneration((g) => g + 1);
      },
      (err) => {
        if (err.code === 1) {
          setPermissionState('denied');
          setGpsError('Location permission denied by user or browser policy.');
        } else {
          setGpsError(err.message || 'Waiting for satellite lock...');
          setWatchGeneration((g) => g + 1);
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 12000,
      }
    );
  }, [isSecureContext]);

  const lockQuality = classifyGpsLockQuality({
    position,
    permissionState,
    isSecureContext,
    gpsError,
  });

  return {
    position,
    gpsError,
    isWatching,
    permissionState,
    isSecureContext,
    origin,
    protocol,
    lockQuality,
    requestLocationPermission,
  };
}

/**
 * 5-second real `navigator.geolocation.watchPosition` weighted centroid sampler.
 * Discards fixes with `accuracy > 12m` and computes `1 / accuracy^2` centroid.
 */
export function useWeightedCentroidSampler({
  durationMs = 5000,
  maxAccuracyM = 12,
} = {}) {
  const { isSecureContext } = getSecureContextInfo();
  const [isCapturing, setIsCapturing] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [samples, setSamples] = useState([]);
  const [centroid, setCentroid] = useState(null);
  const [error, setError] = useState(null);

  const watchIdRef = useRef(null);
  const timerRef = useRef(null);
  const intervalRef = useRef(null);
  const samplesRef = useRef([]);

  const cleanupTimers = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => cleanupTimers, [cleanupTimers]);

  const finalizeCapture = useCallback(() => {
    cleanupTimers();
    setIsCapturing(false);
    setElapsedMs(durationMs);

    const collected = samplesRef.current;
    const computed = computeWeightedCentroid(collected, { maxAccuracyM });
    setCentroid(computed);

    if (!computed) {
      setError(
        collected.length === 0
          ? 'No GPS satellite fixes received during 5s window. Step to a clear sky gap or use Anchor Tree offset.'
          : `All ${collected.length} GPS fixes exceeded ${maxAccuracyM}m accuracy limit. Use Anchor Tree offset.`
      );
    } else {
      setError(null);
    }
    return computed;
  }, [cleanupTimers, durationMs, maxAccuracyM]);

  const startCapture = useCallback(() => {
    cleanupTimers();
    samplesRef.current = [];
    setSamples([]);
    setCentroid(null);
    setError(null);

    if (!isSecureContext) {
      setError('HTTPS origin is required to capture hardware GPS fixes.');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !('geolocation' in navigator)
    ) {
      setError('Geolocation is not supported in this browser.');
      return;
    }

    const startedAt = Date.now();
    setIsCapturing(true);
    setElapsedMs(0);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const fix = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
        };
        samplesRef.current = [...samplesRef.current, fix];
        setSamples(samplesRef.current);
        const interim = computeWeightedCentroid(samplesRef.current, {
          maxAccuracyM,
        });
        if (interim) setCentroid(interim);
      },
      (err) => {
        setError(err.message || 'GPS sensor error during 5s capture.');
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: durationMs + 3000,
      }
    );

    intervalRef.current = setInterval(() => {
      setElapsedMs(Math.min(durationMs, Date.now() - startedAt));
    }, 100);

    timerRef.current = setTimeout(() => {
      finalizeCapture();
    }, durationMs);
  }, [cleanupTimers, durationMs, finalizeCapture, isSecureContext, maxAccuracyM]);

  const resetCapture = useCallback(() => {
    cleanupTimers();
    samplesRef.current = [];
    setSamples([]);
    setCentroid(null);
    setElapsedMs(0);
    setError(null);
    setIsCapturing(false);
  }, [cleanupTimers]);

  const keptCount = samples.filter(
    (s) => s.accuracy >= 0 && s.accuracy <= maxAccuracyM
  ).length;
  const discardedCount = samples.length - keptCount;

  return {
    isCapturing,
    elapsedMs,
    durationMs,
    progressPct: Math.min(100, Math.round((elapsedMs / durationMs) * 100)),
    samples,
    keptCount,
    discardedCount,
    centroid,
    error,
    startCapture,
    stopCapture: finalizeCapture,
    resetCapture,
  };
}
