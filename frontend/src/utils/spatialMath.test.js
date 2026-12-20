import { describe, expect, it } from 'vitest';
import {
  bearingToCardinal,
  calculateBearing,
  computeWeightedCentroid,
  haversineDistance,
  relativeOffsetToLatLon,
} from './spatialMath';

describe('spatialMath utilities', () => {
  it('discards accuracy > 12m and computes 1/accuracy^2 weighted centroid', () => {
    const samples = [
      // Strong 2m fix -> weight = 0.25
      { latitude: 10.073, longitude: 76.472, accuracy: 2 },
      // Weak 4m fix -> weight = 0.0625 (1/4 of 2m fix)
      { latitude: 10.074, longitude: 76.473, accuracy: 4 },
      // Poor 18m fix -> must be discarded (>12m)
      { latitude: 11.5, longitude: 78.0, accuracy: 18 },
    ];

    const result = computeWeightedCentroid(samples);
    expect(result).not.toBeNull();
    expect(result.sampleCount).toBe(2);
    expect(result.discardedCount).toBe(1);

    const expectedLat = (10.073 * 0.25 + 10.074 * 0.0625) / 0.3125;
    const expectedLon = (76.472 * 0.25 + 76.473 * 0.0625) / 0.3125;
    expect(result.latitude).toBeCloseTo(expectedLat, 6);
    expect(result.longitude).toBeCloseTo(expectedLon, 6);
    expect(result.accuracy).toBeCloseTo(1 / Math.sqrt(0.3125), 2);
  });

  it('returns null when all GPS fixes exceed 12m accuracy', () => {
    const result = computeWeightedCentroid([
      { latitude: 10.073, longitude: 76.472, accuracy: 12.1 },
      { latitude: 10.074, longitude: 76.473, accuracy: 25.0 },
    ]);
    expect(result).toBeNull();
  });

  it('computes accurate haversine distance and compass bearing', () => {
    // Moving ~111.19m due north (0.001 deg latitude)
    const distNorth = haversineDistance(10.073, 76.472, 10.074, 76.472);
    expect(distNorth).toBeGreaterThan(110);
    expect(distNorth).toBeLessThan(112.5);

    const bearingNorth = calculateBearing(10.073, 76.472, 10.074, 76.472);
    expect(bearingNorth).toBeCloseTo(0, 1);
    expect(bearingToCardinal(bearingNorth)).toBe('N');

    const bearingEast = calculateBearing(10.073, 76.472, 10.073, 76.473);
    expect(bearingEast).toBeCloseTo(90, 0);
    expect(bearingToCardinal(bearingEast)).toBe('E');
  });

  it('projects relative anchor-tree steps and bearing accurately', () => {
    const projected = relativeOffsetToLatLon(10.07368, 76.47274, 20, 90, 0.75);
    const dist = haversineDistance(
      10.07368,
      76.47274,
      projected.latitude,
      projected.longitude
    );
    expect(dist).toBeCloseTo(15, 0);
  });
});
