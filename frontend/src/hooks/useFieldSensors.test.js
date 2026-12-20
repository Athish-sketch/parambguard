import { describe, expect, it } from 'vitest';
import { classifyGpsLockQuality } from './useFieldSensors';

describe('classifyGpsLockQuality', () => {
  it('flags non-HTTPS insecure contexts clearly', () => {
    const res = classifyGpsLockQuality({
      position: null,
      permissionState: 'insecure',
      isSecureContext: false,
      gpsError: null,
    });
    expect(res.level).toBe('insecure');
    expect(res.isPinReady).toBe(false);
    expect(res.label).toContain('HTTPS');
  });

  it('reports finding location when permission granted but fix not yet received', () => {
    const res = classifyGpsLockQuality({
      position: null,
      permissionState: 'granted',
      isSecureContext: true,
      gpsError: null,
    });
    expect(res.level).toBe('waiting');
    expect(res.isPinReady).toBe(false);
    expect(res.label).toContain('Finding your location');
  });

  it('marks fixes <= 12m as pin-ready and desktop wide IP fixes as approximate', () => {
    const good = classifyGpsLockQuality({
      position: { latitude: 10.0735, longitude: 76.4728, accuracy: 8.4 },
      permissionState: 'granted',
      isSecureContext: true,
      gpsError: null,
    });
    expect(good.level).toBe('good');
    expect(good.isPinReady).toBe(true);
    expect(good.label).toBe('GPS Ready (±8.4m)');

    const approx = classifyGpsLockQuality({
      position: { latitude: 10.0735, longitude: 76.4728, accuracy: 50000 },
      permissionState: 'granted',
      isSecureContext: true,
      gpsError: null,
    });
    expect(approx.level).toBe('approx');
    expect(approx.isPinReady).toBe(false);
  });
});
