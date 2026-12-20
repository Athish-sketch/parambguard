/**
 * Spatial math, compass bearing, centroid weighting, and photo compression
 * utilities for ParambGuard field inventory and timber audits.
 */

const EARTH_RADIUS_M = 6371000;

export const CARDINAL_DIRECTIONS_16 = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
];

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function toDegrees(rad) {
  return (rad * 180) / Math.PI;
}

/**
 * Normalize a raw sample from either `GeolocationPosition` or a plain object.
 * @param {GeolocationPosition | { latitude: number, longitude: number, accuracy: number, timestamp?: number }} sample
 */
function normalizeSample(sample) {
  if (!sample) return null;
  const source = sample.coords ? sample.coords : sample;
  const latitude = Number(source.latitude);
  const longitude = Number(source.longitude);
  const accuracy = Number(source.accuracy);
  const timestamp = sample.timestamp != null ? Number(sample.timestamp) : null;

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(accuracy)
  ) {
    return null;
  }

  return { latitude, longitude, accuracy, timestamp };
}

/**
 * Compute inverse-variance weighted GPS centroid (`1 / accuracy^2`).
 * Discards samples where `accuracy > maxAccuracyM` (default 12m).
 *
 * @param {Array} samples - Array of GPS fixes collected during a 5-second watch window.
 * @param {{ maxAccuracyM?: number, windowMs?: number }} [options]
 * @returns {{
 *   latitude: number,
 *   longitude: number,
 *   accuracy: number,
 *   bestAccuracyM: number,
 *   meanAccuracyM: number,
 *   sampleCount: number,
 *   discardedCount: number,
 *   totalCount: number,
 * } | null}
 */
export function computeWeightedCentroid(samples, options = {}) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return null;
  }

  const maxAccuracyM =
    typeof options.maxAccuracyM === 'number' ? options.maxAccuracyM : 12;
  const windowMs =
    typeof options.windowMs === 'number' && options.windowMs > 0
      ? options.windowMs
      : null;

  const normalized = samples.map(normalizeSample).filter(Boolean);
  if (normalized.length === 0) {
    return null;
  }

  let scoped = normalized;
  if (windowMs !== null) {
    const timestamps = normalized
      .map((s) => s.timestamp)
      .filter((ts) => ts !== null && Number.isFinite(ts));
    if (timestamps.length > 0) {
      const maxTs = Math.max(...timestamps);
      scoped = normalized.filter(
        (s) => s.timestamp === null || maxTs - s.timestamp <= windowMs
      );
    }
  }

  const kept = [];
  let discardedCount = 0;

  for (const sample of scoped) {
    if (sample.accuracy < 0 || sample.accuracy > maxAccuracyM) {
      discardedCount += 1;
      continue;
    }
    kept.push(sample);
  }

  if (kept.length === 0) {
    return null;
  }

  let weightedLatSum = 0;
  let weightedLonSum = 0;
  let totalWeight = 0;
  let accuracySum = 0;
  let bestAccuracyM = Infinity;

  for (const sample of kept) {
    // Clamp sub-half-meter values to prevent division by zero on synthetic fixes
    const effectiveAccuracy = Math.max(sample.accuracy, 0.5);
    const weight = 1 / (effectiveAccuracy * effectiveAccuracy);

    weightedLatSum += sample.latitude * weight;
    weightedLonSum += sample.longitude * weight;
    totalWeight += weight;
    accuracySum += sample.accuracy;
    if (sample.accuracy < bestAccuracyM) {
      bestAccuracyM = sample.accuracy;
    }
  }

  return {
    latitude: Number((weightedLatSum / totalWeight).toFixed(7)),
    longitude: Number((weightedLonSum / totalWeight).toFixed(7)),
    accuracy: Number((1 / Math.sqrt(totalWeight)).toFixed(2)),
    bestAccuracyM: Number(bestAccuracyM.toFixed(2)),
    meanAccuracyM: Number((accuracySum / kept.length).toFixed(2)),
    sampleCount: kept.length,
    discardedCount,
    totalCount: scoped.length,
  };
}

/**
 * Calculate great-circle Haversine distance in meters between two WGS-84 points.
 */
export function haversineDistance(lat1, lon1, lat2, lon2) {
  const coords = [lat1, lon1, lat2, lon2].map(Number);
  if (coords.some((val) => !Number.isFinite(val))) {
    return NaN;
  }
  const [p1Lat, p1Lon, p2Lat, p2Lon] = coords;
  const dLat = toRadians(p2Lat - p1Lat);
  const dLon = toRadians(p2Lon - p1Lon);
  const radLat1 = toRadians(p1Lat);
  const radLat2 = toRadians(p2Lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const a =
    sinDLat * sinDLat +
    Math.cos(radLat1) * Math.cos(radLat2) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));

  return EARTH_RADIUS_M * c;
}

/**
 * Calculate initial forward compass bearing in degrees [0, 360) from point 1 to point 2.
 */
export function calculateBearing(lat1, lon1, lat2, lon2) {
  const coords = [lat1, lon1, lat2, lon2].map(Number);
  if (coords.some((val) => !Number.isFinite(val))) {
    return NaN;
  }
  const [p1Lat, p1Lon, p2Lat, p2Lon] = coords;
  const phi1 = toRadians(p1Lat);
  const phi2 = toRadians(p2Lat);
  const dLambda = toRadians(p2Lon - p1Lon);

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

  const rawDeg = toDegrees(Math.atan2(y, x));
  return ((rawDeg % 360) + 360) % 360;
}

/**
 * Convert a compass bearing [0, 360) into a 16-wind cardinal string (e.g. "NE", "ESE").
 */
export function bearingToCardinal(bearingDeg) {
  if (!Number.isFinite(Number(bearingDeg))) {
    return 'N';
  }
  const normalized = ((Number(bearingDeg) % 360) + 360) % 360;
  const index = Math.round(normalized / 22.5) % 16;
  return CARDINAL_DIRECTIONS_16[index];
}

/**
 * Compute shortest signed angular delta (-180, +180] from currentHeading to targetBearing.
 * Useful for guiding a landowner's phone arrow left/right toward a pinned tree.
 */
export function shortestAngleDelta(currentHeadingDeg, targetBearingDeg) {
  const diff = ((targetBearingDeg - currentHeadingDeg + 540) % 360) - 180;
  return diff;
}

/**
 * Project coordinates from an anchor tree using dead-reckoning paces & compass bearing.
 */
export function relativeOffsetToLatLon(
  anchorLat,
  anchorLon,
  steps,
  bearingDeg,
  stepLengthM = 0.75
) {
  const distanceM = Math.max(0, Number(steps)) * stepLengthM;
  const angularDist = distanceM / EARTH_RADIUS_M;
  const brng = toRadians(Number(bearingDeg));
  const lat1 = toRadians(Number(anchorLat));
  const lon1 = toRadians(Number(anchorLon));

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angularDist) +
      Math.cos(lat1) * Math.sin(angularDist) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angularDist) * Math.cos(lat1),
      Math.cos(angularDist) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    latitude: Number(toDegrees(lat2).toFixed(7)),
    longitude: Number((((toDegrees(lon2) + 540) % 360) - 180).toFixed(7)),
  };
}

/**
 * Resize an image File/Blob on an HTML5 Canvas to maxWidth=900px and JPEG quality=0.72,
 * returning a compact base64 Data URL ready for IndexedDB and JSON sync.
 *
 * @param {File | Blob} file
 * @param {{ maxWidth?: number, quality?: number }} [options]
 * @returns {Promise<string>}
 */
export async function compressImageToBase64(file, options = {}) {
  if (!file) {
    throw new Error('No image file provided for compression.');
  }

  if (typeof file === 'string' && file.startsWith('data:image/')) {
    return file;
  }

  const maxWidth = typeof options.maxWidth === 'number' ? options.maxWidth : 900;
  const quality = typeof options.quality === 'number' ? options.quality : 0.72;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error('Unable to decode image for canvas compression.'));
      element.src = objectUrl;
    });

    const sourceWidth = img.naturalWidth || img.width;
    const sourceHeight = img.naturalHeight || img.height;

    if (!sourceWidth || !sourceHeight) {
      throw new Error('Image has invalid zero dimensions.');
    }

    const scale = sourceWidth > maxWidth ? maxWidth / sourceWidth : 1;
    const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
    const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('HTML5 Canvas 2D context is unavailable.');
    }

    // Paint solid backdrop so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Format meters nicely for outdoor field readability.
 */
export function formatDistanceMeters(meters) {
  if (!Number.isFinite(meters)) return '—';
  if (meters < 10) return `${meters.toFixed(1)} m`;
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

/**
 * Parse a GeoJSON Feature / Polygon / FeatureCollection string or object into
 * an array of `[latitude, longitude]` rings suitable for Leaflet `<Polygon>`.
 */
export function parseGeoJsonPolygonLatLngs(boundaryGeoJson) {
  if (!boundaryGeoJson) return [];
  try {
    const parsed =
      typeof boundaryGeoJson === 'string'
        ? JSON.parse(boundaryGeoJson)
        : boundaryGeoJson;

    const geometry =
      parsed.type === 'Feature'
        ? parsed.geometry
        : parsed.type === 'FeatureCollection'
          ? parsed.features?.[0]?.geometry
          : parsed;

    if (!geometry) return [];

    if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates)) {
      const outerRing = geometry.coordinates[0] || [];
      return outerRing
        .filter((coord) => Array.isArray(coord) && coord.length >= 2)
        .map(([lon, lat]) => [Number(lat), Number(lon)]);
    }

    if (
      geometry.type === 'MultiPolygon' &&
      Array.isArray(geometry.coordinates)
    ) {
      const firstOuter = geometry.coordinates[0]?.[0] || [];
      return firstOuter
        .filter((coord) => Array.isArray(coord) && coord.length >= 2)
        .map(([lon, lat]) => [Number(lat), Number(lon)]);
    }

    return [];
  } catch {
    return [];
  }
}

export const EMPTY_BOUNDARY_GEOJSON = JSON.stringify({
  type: 'FeatureCollection',
  features: [],
});

/**
 * Build a GeoJSON Feature Polygon string from `[latitude, longitude]` points.
 */
export function buildGeoJsonPolygonFromLatLngs(points, properties = {}) {
  if (!Array.isArray(points) || points.length < 3) {
    throw new Error('At least 3 boundary points are required for a polygon.');
  }
  const ring = points.map(([lat, lon]) => [
    Number(Number(lon).toFixed(7)),
    Number(Number(lat).toFixed(7)),
  ]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return JSON.stringify({
    type: 'Feature',
    properties,
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  });
}

/**
 * Compute geodesic polygon area in acres using spherical excess / shoelace approximation.
 */
export function computePolygonAreaAcres(latLngPoints) {
  if (!Array.isArray(latLngPoints) || latLngPoints.length < 3) return 0;
  let areaRad = 0;
  const count = latLngPoints.length;
  for (let i = 0; i < count; i += 1) {
    const [lat1, lon1] = latLngPoints[i];
    const [lat2, lon2] = latLngPoints[(i + 1) % count];
    areaRad +=
      toRadians(lon2 - lon1) *
      (2 + Math.sin(toRadians(lat1)) + Math.sin(toRadians(lat2)));
  }
  const areaSqMeters = Math.abs((areaRad * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
  return Number((areaSqMeters / 4046.8564224).toFixed(2));
}
