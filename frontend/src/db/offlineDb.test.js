import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPlotOffline,
  createTreeOffline,
  db,
  deletePlotOffline,
  getPlotsWithStats,
  syncNow,
  updatePlotBoundaryOffline,
  updateTreeAuditOffline,
} from './offlineDb';

describe('offlineDb Dexie store', () => {
  beforeEach(async () => {
    await db.plots.clear();
    await db.trees.clear();
    await db.syncQueue.clear();
    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates, updates, and deletes landowner plots and trees offline', async () => {
    const plot = await createPlotOffline({
      name: 'East Hill Homestead',
      location_text: 'Kunnathunad, Ernakulam',
      boundary_geojson: JSON.stringify({
        type: 'Polygon',
        coordinates: [[[76.47, 10.07], [76.48, 10.07], [76.48, 10.08], [76.47, 10.07]]],
      }),
    });

    expect(plot.sync_status).toBe('pending');
    expect(await db.syncQueue.count()).toBe(1);

    const newTree = await createTreeOffline({
      plot_client_uuid: plot.client_uuid,
      tag_code: 'T-01',
      species: 'Jackfruit (Plavu)',
      latitude: 10.07355,
      longitude: 76.47301,
      gps_accuracy_m: 4.1,
      compass_bearing: 88,
      cardinal_dir: 'E',
      girth_cm: 149.0,
    });

    expect(newTree.sync_status).toBe('pending');
    expect(await db.trees.count()).toBe(1);

    const audited = await updateTreeAuditOffline(newTree.client_uuid, {
      audit_status: 'VERIFIED_STANDING',
      audit_notes: 'Standing healthy next to boundary stone.',
    });

    expect(audited.audit_status).toBe('VERIFIED_STANDING');
    expect(audited.sync_status).toBe('pending');
    expect(await db.syncQueue.count()).toBe(2);

    const stats = await getPlotsWithStats();
    expect(stats).toHaveLength(1);
    expect(stats[0].verified_count).toBe(1);

    const updatedPlot = await updatePlotBoundaryOffline(
      plot.client_uuid,
      JSON.stringify({
        type: 'Polygon',
        coordinates: [[[76.47, 10.07], [76.49, 10.07], [76.49, 10.09], [76.47, 10.07]]],
      })
    );
    expect(updatedPlot.sync_status).toBe('pending');
    expect(updatedPlot.boundary_geojson).toContain('76.49');

    await deletePlotOffline(plot.client_uuid);
    expect(await db.plots.count()).toBe(0);
    expect(await db.trees.count()).toBe(0);
  });

  it('syncs pending IndexedDB queue to POST /api/sync and marks records synced', async () => {
    const plot = await createPlotOffline({
      name: 'South Rubber Plot',
      location_text: 'Perumbavoor, Ernakulam',
      boundary_geojson: JSON.stringify({
        type: 'Polygon',
        coordinates: [[[76.47, 10.07], [76.48, 10.07], [76.48, 10.08], [76.47, 10.07]]],
      }),
    });

    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: true,
    });

    const mockResponsePayload = {
      synced_at: '2026-12-20T12:00:00Z',
      plots_upserted: 1,
      trees_upserted: 0,
      conflicts_ignored: 0,
      plots: [
        {
          ...plot,
          id: 1,
          trees: [],
        },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => mockResponsePayload,
    });

    const result = await syncNow();
    expect(result.synced).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/api\/sync$/);

    expect(await db.syncQueue.count()).toBe(0);
    const syncedPlot = await db.plots.get(plot.client_uuid);
    expect(syncedPlot.id).toBe(1);
    expect(syncedPlot.sync_status).toBe('synced');
  });
});
