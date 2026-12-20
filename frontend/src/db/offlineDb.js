/**
 * Offline-first IndexedDB storage & synchronization engine backed by Dexie.js.
 *
 * All creates and updates write immediately to IndexedDB with `sync_status: 'pending'`
 * and enqueue an entry in `syncQueue`. Records automatically sync to `POST /api/sync`
 * when online or manually when the user taps "Sync Backup".
 */

import Dexie from 'dexie';
import {
  getAuthSession,
  postLockPlot,
  postSyncBatch,
} from '../api/client';

const LEGACY_SAMPLE_PLOT_UUID = 'demo-plot-vengola-north-001';

export const db = new Dexie('ParambGuardDB');

db.version(1).stores({
  plots: 'client_uuid, id, name, sync_status, created_at, updated_at, is_locked',
  trees:
    'client_uuid, id, plot_id, plot_client_uuid, tag_code, audit_status, sync_status, updated_at',
  syncQueue: '++queue_id, entity_type, entity_uuid, created_at',
});

let syncState = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isSyncing: false,
  pendingCount: 0,
  lastSyncedAt: null,
  lastSyncError: null,
  lastResult: null,
};

const listeners = new Set();
let activeSyncPromise = null;
let listenersBound = false;

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pg-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function isNewerTimestamp(candidateIso, baselineIso) {
  const candidateMs = Date.parse(candidateIso || '');
  const baselineMs = Date.parse(baselineIso || '');
  if (!Number.isFinite(candidateMs)) return false;
  if (!Number.isFinite(baselineMs)) return true;
  return candidateMs > baselineMs;
}

function normalizeBearingDeg(deg) {
  const numeric = Number(deg);
  if (!Number.isFinite(numeric)) return 0;
  return ((numeric % 360) + 360) % 360;
}

async function emitStateUpdate(patch = {}) {
  let pendingCount = syncState.pendingCount;
  try {
    const [pendingPlots, pendingTrees] = await Promise.all([
      db.plots.where('sync_status').equals('pending').count(),
      db.trees.where('sync_status').equals('pending').count(),
    ]);
    pendingCount = pendingPlots + pendingTrees;
  } catch {
    // Keep existing count if DB is closed during teardown
  }

  syncState = {
    ...syncState,
    ...patch,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : syncState.isOnline,
    pendingCount,
  };

  for (const listener of listeners) {
    try {
      listener(syncState);
    } catch {
      // Ignore subscriber render errors
    }
  }
}

export function getSyncSnapshot() {
  return syncState;
}

export function subscribeSyncState(listener) {
  listeners.add(listener);
  void emitStateUpdate();
  ensureBrowserNetworkListeners();
  return () => {
    listeners.delete(listener);
  };
}

function ensureBrowserNetworkListeners() {
  if (listenersBound || typeof window === 'undefined') {
    return;
  }
  listenersBound = true;

  window.addEventListener('online', () => {
    void emitStateUpdate({ isOnline: true, lastSyncError: null });
    void syncNow({ silent: true });
  });

  window.addEventListener('offline', () => {
    void emitStateUpdate({ isOnline: false });
  });
}

async function enqueueSyncEntry(entityType, entityUuid) {
  const existing = await db.syncQueue
    .where('entity_uuid')
    .equals(entityUuid)
    .filter((entry) => entry.entity_type === entityType)
    .first();

  if (existing) {
    await db.syncQueue.update(existing.queue_id, {
      created_at: new Date().toISOString(),
      last_error: null,
    });
    return;
  }

  await db.syncQueue.add({
    entity_type: entityType,
    entity_uuid: entityUuid,
    action: 'upsert',
    created_at: new Date().toISOString(),
    attempts: 0,
    last_error: null,
  });
}

function formatPlotForSync(plot) {
  return {
    client_uuid: plot.client_uuid,
    id: plot.id ?? null,
    name: plot.name,
    location_text: plot.location_text,
    contractor_name: plot.contractor_name || '',
    contract_start: plot.contract_start || null,
    contract_end: plot.contract_end || null,
    boundary_geojson:
      typeof plot.boundary_geojson === 'string'
        ? plot.boundary_geojson
        : JSON.stringify(plot.boundary_geojson),
    baseline_hash: plot.baseline_hash || null,
    is_locked: Boolean(plot.is_locked),
    created_at: plot.created_at || plot.updated_at,
    updated_at: plot.updated_at,
  };
}

function formatTreeForSync(tree) {
  return {
    client_uuid: tree.client_uuid,
    plot_id: tree.plot_id ?? null,
    plot_client_uuid: tree.plot_client_uuid || null,
    tag_code: tree.tag_code,
    species: tree.species,
    latitude: Number(tree.latitude),
    longitude: Number(tree.longitude),
    gps_accuracy_m: Number(tree.gps_accuracy_m),
    compass_bearing: normalizeBearingDeg(tree.compass_bearing),
    cardinal_dir: tree.cardinal_dir,
    girth_cm: Number(tree.girth_cm),
    anchor_tree_id: tree.anchor_tree_id ?? null,
    anchor_tree_client_uuid: tree.anchor_tree_client_uuid || null,
    relative_steps:
      tree.relative_steps != null ? Number(tree.relative_steps) : null,
    relative_bearing:
      tree.relative_bearing != null
        ? normalizeBearingDeg(tree.relative_bearing)
        : null,
    trunk_photo_b64: tree.trunk_photo_b64 || '',
    context_photo_b64: tree.context_photo_b64 || '',
    audit_status: tree.audit_status || 'PENDING',
    audit_notes: tree.audit_notes ?? null,
    audit_photo_b64: tree.audit_photo_b64 ?? null,
    updated_at: tree.updated_at,
  };
}

/**
 * Create a new land plot offline in IndexedDB and queue for sync.
 */
export async function createPlotOffline(plotInput) {
  const nowIso = new Date().toISOString();
  const clientUuid = plotInput.client_uuid || generateUuid();
  const currentUserEmail = getAuthSession()?.user?.email || null;

  const boundaryText =
    typeof plotInput.boundary_geojson === 'string'
      ? plotInput.boundary_geojson
      : JSON.stringify(plotInput.boundary_geojson);

  const record = {
    client_uuid: clientUuid,
    id: null,
    owner_email: plotInput.owner_email ?? currentUserEmail,
    name: plotInput.name.trim(),
    location_text: plotInput.location_text.trim(),
    contractor_name: (plotInput.contractor_name || '').trim(),
    contract_start: plotInput.contract_start || null,
    contract_end: plotInput.contract_end || null,
    boundary_geojson: boundaryText,
    baseline_hash: null,
    is_locked: false,
    created_at: nowIso,
    updated_at: nowIso,
    sync_status: 'pending',
  };

  await db.transaction('rw', db.plots, db.syncQueue, async () => {
    await db.plots.put(record);
    await enqueueSyncEntry('plot', clientUuid);
  });

  await emitStateUpdate();

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    void syncNow({ silent: true });
  }

  return record;
}

/**
 * Update an existing unlocked land plot's boundary polygon offline and queue sync.
 */
export async function updatePlotBoundaryOffline(
  plotClientUuid,
  boundaryGeoJson
) {
  const existing = await db.plots.get(plotClientUuid);
  if (!existing) {
    throw new Error('Land plot not found in local storage.');
  }
  if (existing.is_locked) {
    throw new Error('This tree list is locked; boundary cannot be edited.');
  }

  const boundaryText =
    typeof boundaryGeoJson === 'string'
      ? boundaryGeoJson
      : JSON.stringify(boundaryGeoJson);

  const updated = {
    ...existing,
    boundary_geojson: boundaryText,
    updated_at: new Date().toISOString(),
    sync_status: 'pending',
  };

  await db.transaction('rw', db.plots, db.syncQueue, async () => {
    await db.plots.put(updated);
    await enqueueSyncEntry('plot', plotClientUuid);
  });

  await emitStateUpdate();

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    void syncNow({ silent: true });
  }

  return updated;
}

/**
 * Create a new protected tree offline in IndexedDB and queue for sync.
 */
export async function createTreeOffline(treeInput) {
  const nowIso = new Date().toISOString();
  const clientUuid = treeInput.client_uuid || generateUuid();

  const plot = await db.plots.get(treeInput.plot_client_uuid);
  if (!plot) {
    throw new Error('Selected land plot not found in offline storage.');
  }
  if (plot.is_locked) {
    throw new Error(
      'This tree list is digitally locked. New trees cannot be added.'
    );
  }

  const record = {
    client_uuid: clientUuid,
    id: null,
    plot_id: plot.id ?? null,
    plot_client_uuid: plot.client_uuid,
    tag_code: treeInput.tag_code.trim(),
    species: treeInput.species.trim(),
    latitude: Number(treeInput.latitude),
    longitude: Number(treeInput.longitude),
    gps_accuracy_m: Number(treeInput.gps_accuracy_m),
    compass_bearing: Number(treeInput.compass_bearing),
    cardinal_dir: treeInput.cardinal_dir,
    girth_cm: Number(treeInput.girth_cm),
    anchor_tree_id: treeInput.anchor_tree_id ?? null,
    anchor_tree_client_uuid: treeInput.anchor_tree_client_uuid ?? null,
    relative_steps:
      treeInput.relative_steps != null && treeInput.relative_steps !== ''
        ? Number(treeInput.relative_steps)
        : null,
    relative_bearing:
      treeInput.relative_bearing != null && treeInput.relative_bearing !== ''
        ? Number(treeInput.relative_bearing)
        : null,
    trunk_photo_b64: treeInput.trunk_photo_b64 || '',
    context_photo_b64: treeInput.context_photo_b64 || '',
    audit_status: treeInput.audit_status || 'PENDING',
    audit_notes: treeInput.audit_notes ?? null,
    audit_photo_b64: treeInput.audit_photo_b64 ?? null,
    updated_at: nowIso,
    sync_status: 'pending',
  };

  await db.transaction('rw', db.trees, db.syncQueue, async () => {
    await db.trees.put(record);
    await enqueueSyncEntry('tree', clientUuid);
  });

  await emitStateUpdate();

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    void syncNow({ silent: true });
  }

  return record;
}

/**
 * Update a tree's safety check status, notes, and photo offline.
 */
export async function updateTreeAuditOffline(
  treeClientUuid,
  { audit_status, audit_notes = null, audit_photo_b64 = null }
) {
  const existing = await db.trees.get(treeClientUuid);
  if (!existing) {
    throw new Error(`Tree '${treeClientUuid}' not found in IndexedDB.`);
  }

  const nowIso = new Date().toISOString();
  const updated = {
    ...existing,
    audit_status,
    audit_notes: audit_notes?.trim() ? audit_notes.trim() : null,
    audit_photo_b64:
      audit_photo_b64 !== undefined ? audit_photo_b64 : existing.audit_photo_b64,
    updated_at: nowIso,
    sync_status: 'pending',
  };

  await db.transaction('rw', db.trees, db.syncQueue, async () => {
    await db.trees.put(updated);
    await enqueueSyncEntry('tree', treeClientUuid);
  });

  await emitStateUpdate();

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    void syncNow({ silent: true });
  }

  return updated;
}

/**
 * Sync all pending IndexedDB changes to `POST /api/sync` and pull latest state.
 */
export async function syncNow(options = {}) {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const errorMsg = 'Device is offline. Changes remain safely queued locally.';
    await emitStateUpdate({ isSyncing: false, lastSyncError: errorMsg });
    return { synced: false, offline: true, error: errorMsg };
  }

  activeSyncPromise = (async () => {
    await emitStateUpdate({ isSyncing: true, lastSyncError: null });

    try {
      const queueItems = await db.syncQueue.toArray();
      const pendingPlots = await db.plots
        .where('sync_status')
        .equals('pending')
        .toArray();
      const pendingTrees = await db.trees
        .where('sync_status')
        .equals('pending')
        .toArray();

      const plotMap = new Map(pendingPlots.map((p) => [p.client_uuid, p]));
      const treeMap = new Map(pendingTrees.map((t) => [t.client_uuid, t]));

      for (const item of queueItems) {
        if (item.entity_type === 'plot' && !plotMap.has(item.entity_uuid)) {
          const p = await db.plots.get(item.entity_uuid);
          if (p) plotMap.set(p.client_uuid, p);
        } else if (item.entity_type === 'tree' && !treeMap.has(item.entity_uuid)) {
          const t = await db.trees.get(item.entity_uuid);
          if (t) treeMap.set(t.client_uuid, t);
        }
      }

      const plotsToSend = Array.from(plotMap.values()).filter(
        (p) => p.client_uuid !== LEGACY_SAMPLE_PLOT_UUID
      );
      const treesToSend = Array.from(treeMap.values()).filter(
        (t) => t.plot_client_uuid !== LEGACY_SAMPLE_PLOT_UUID
      );

      const sentPlotTimestamps = new Map(
        plotsToSend.map((p) => [p.client_uuid, p.updated_at])
      );
      const sentTreeTimestamps = new Map(
        treesToSend.map((t) => [t.client_uuid, t.updated_at])
      );

      const response = await postSyncBatch({
        plots: plotsToSend.map(formatPlotForSync),
        trees: treesToSend.map(formatTreeForSync),
      });

      const processedQueueIds = queueItems.map((q) => q.queue_id);

      await db.transaction(
        'rw',
        db.plots,
        db.trees,
        db.syncQueue,
        async () => {
          if (processedQueueIds.length > 0) {
            await db.syncQueue.bulkDelete(processedQueueIds);
          }

          for (const serverPlot of response.plots || []) {
            if (serverPlot.client_uuid === LEGACY_SAMPLE_PLOT_UUID) {
              continue;
            }

            const localPlot = await db.plots.get(serverPlot.client_uuid);
            const sentTs = sentPlotTimestamps.get(serverPlot.client_uuid);
            const modifiedDuringFlight =
              localPlot &&
              localPlot.sync_status === 'pending' &&
              (!sentTs || isNewerTimestamp(localPlot.updated_at, sentTs));

            const { trees: serverTrees = [], ...plotFields } = serverPlot;

            if (modifiedDuringFlight) {
              await db.plots.update(serverPlot.client_uuid, {
                id: serverPlot.id,
                is_locked: serverPlot.is_locked,
                baseline_hash: serverPlot.baseline_hash,
              });
            } else {
              await db.plots.put({
                ...plotFields,
                sync_status: 'synced',
              });
            }

            for (const serverTree of serverTrees) {
              const localTree = await db.trees.get(serverTree.client_uuid);
              const sentTreeTs = sentTreeTimestamps.get(serverTree.client_uuid);
              const treeModifiedDuringFlight =
                localTree &&
                localTree.sync_status === 'pending' &&
                (!sentTreeTs ||
                  isNewerTimestamp(localTree.updated_at, sentTreeTs));

              if (treeModifiedDuringFlight) {
                await db.trees.update(serverTree.client_uuid, {
                  id: serverTree.id,
                  plot_id: serverTree.plot_id,
                });
              } else {
                await db.trees.put({
                  ...serverTree,
                  plot_client_uuid: serverPlot.client_uuid,
                  sync_status: 'synced',
                });
              }
            }
          }
        }
      );

      const syncedAt = response.synced_at || new Date().toISOString();
      await emitStateUpdate({
        isSyncing: false,
        lastSyncedAt: syncedAt,
        lastSyncError: null,
        lastResult: {
          plotsUpserted: response.plots_upserted,
          treesUpserted: response.trees_upserted,
          conflictsIgnored: response.conflicts_ignored,
        },
      });

      return {
        synced: true,
        response,
      };
    } catch (err) {
      const errorMessage =
        err?.message || 'Unable to reach ParambGuard backup server.';
      const queueItems = await db.syncQueue.toArray();
      await Promise.all(
        queueItems.map((item) =>
          db.syncQueue.update(item.queue_id, {
            attempts: (item.attempts || 0) + 1,
            last_error: errorMessage,
          })
        )
      );

      await emitStateUpdate({
        isSyncing: false,
        lastSyncError: options.silent ? null : errorMessage,
      });

      return {
        synced: false,
        error: errorMessage,
      };
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

/**
 * Sync pending edits, then request SHA-256 baseline lock on the backend.
 */
export async function lockPlotOnServer(plotClientUuid) {
  const plot = await db.plots.get(plotClientUuid);
  if (!plot) {
    throw new Error('Land plot not found in local storage.');
  }

  const syncRes = await syncNow();
  if (!syncRes.synced) {
    throw new Error(
      syncRes.error || 'Connect to internet to lock your digital proof.'
    );
  }

  const refreshedPlot = await db.plots.get(plotClientUuid);
  if (!refreshedPlot?.id) {
    throw new Error('Plot failed to obtain a server ID during sync.');
  }

  const lockResult = await postLockPlot(refreshedPlot.id);
  await db.plots.update(plotClientUuid, {
    is_locked: true,
    baseline_hash: lockResult.baseline_hash,
    sync_status: 'synced',
    updated_at: new Date().toISOString(),
  });

  await emitStateUpdate();
  return lockResult;
}

/**
 * Read all plots (scoped to active landowner email when signed in) with tree counts.
 */
export async function getPlotsWithStats(ownerEmail = null) {
  const [rawPlots, allTrees] = await Promise.all([
    db.plots.toArray(),
    db.trees.toArray(),
  ]);

  const activeEmail = ownerEmail ?? getAuthSession()?.user?.email ?? null;

  const plots = rawPlots
    .filter((p) => {
      if (p.client_uuid === LEGACY_SAMPLE_PLOT_UUID) return false;
      if (activeEmail && p.owner_email && p.owner_email !== activeEmail) {
        return false;
      }
      return true;
    })
    .sort((a, b) =>
      String(a.created_at || '').localeCompare(String(b.created_at || ''))
    );

  const treesByPlot = new Map();
  for (const tree of allTrees) {
    const key = tree.plot_client_uuid;
    if (!treesByPlot.has(key)) treesByPlot.set(key, []);
    treesByPlot.get(key).push(tree);
  }

  return plots.map((plot) => {
    const plotTrees = (treesByPlot.get(plot.client_uuid) || []).sort((a, b) =>
      a.tag_code.localeCompare(b.tag_code)
    );
    return {
      ...plot,
      tree_count: plotTrees.length,
      pending_count: plotTrees.filter((t) => t.audit_status === 'PENDING').length,
      verified_count: plotTrees.filter(
        (t) => t.audit_status === 'VERIFIED_STANDING'
      ).length,
      flagged_count: plotTrees.filter(
        (t) => t.audit_status === 'FLAGGED_MISSING'
      ).length,
      trees: plotTrees,
    };
  });
}

/**
 * Delete a plot and its local trees from IndexedDB.
 */
export async function deletePlotOffline(plotClientUuid) {
  await db.transaction('rw', db.plots, db.trees, db.syncQueue, async () => {
    const plotTrees = await db.trees
      .where('plot_client_uuid')
      .equals(plotClientUuid)
      .toArray();
    const treeUuids = plotTrees.map((t) => t.client_uuid);

    await db.trees.where('plot_client_uuid').equals(plotClientUuid).delete();
    await db.plots.delete(plotClientUuid);
    await db.syncQueue.where('entity_uuid').equals(plotClientUuid).delete();
    for (const uuid of treeUuids) {
      await db.syncQueue.where('entity_uuid').equals(uuid).delete();
    }
  });
  await emitStateUpdate();
}

/**
 * Remove any previously seeded sample plot from IndexedDB.
 */
export async function purgeLegacySamplePlot() {
  const sample = await db.plots.get(LEGACY_SAMPLE_PLOT_UUID);
  if (sample) {
    await deletePlotOffline(LEGACY_SAMPLE_PLOT_UUID);
  }
}
