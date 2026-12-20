import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Camera,
  ListTree,
  Map as MapIcon,
  MapPin,
  Plus,
  ShieldCheck,
  TreePine,
} from 'lucide-react';
import { clearAuthSession, getAuthSession } from './api/client';
import {
  createPlotOffline,
  createTreeOffline,
  deletePlotOffline,
  getPlotsWithStats,
  getSyncSnapshot,
  lockPlotOnServer,
  purgeLegacySamplePlot,
  subscribeSyncState,
  syncNow,
  updatePlotBoundaryOffline,
  updateTreeAuditOffline,
} from './db/offlineDb';
import { useCompassHeading, useGpsTracker } from './hooks/useFieldSensors';
import { LoginPage } from './components/LoginPage';
import { StatusHeader } from './components/StatusHeader';
import { FieldSensorPanel } from './components/FieldSensorPanel';
import { PlotMapView } from './components/PlotMapView';
import { TreeInventoryList } from './components/TreeInventoryList';
import { AuditReportDashboard } from './components/AuditReportDashboard';
import { NewParambModal } from './components/NewParambModal';
import { TagTreeModal } from './components/TagTreeModal';
import { AuditVerifyModal } from './components/AuditVerifyModal';

const TABS = [
  { id: 'map', label: 'My Map', Icon: MapIcon },
  { id: 'inventory', label: 'My Trees', Icon: ListTree },
  { id: 'audit', label: 'Summary & PDF', Icon: BarChart3 },
];

export default function App() {
  const [authSession, setAuthSession] = useState(() => getAuthSession());
  const [plots, setPlots] = useState([]);
  const [activePlotUuid, setActivePlotUuid] = useState('');
  const [activeTab, setActiveTab] = useState('map');
  const [syncState, setSyncState] = useState(() => getSyncSnapshot());
  const [bannerMessage, setBannerMessage] = useState('');
  const [isLocking, setIsLocking] = useState(false);

  const [showNewPlotModal, setShowNewPlotModal] = useState(false);
  const [editingBoundaryPlot, setEditingBoundaryPlot] = useState(null);
  const [showTagTreeModal, setShowTagTreeModal] = useState(false);
  const [mapTapCoords, setMapTapCoords] = useState(null);
  const [auditingTree, setAuditingTree] = useState(null);

  const compass = useCompassHeading(0);
  const gps = useGpsTracker();

  const ownerEmail = authSession?.user?.email || null;

  const refreshLocalPlots = useCallback(async () => {
    if (!ownerEmail) {
      setPlots([]);
      setActivePlotUuid('');
      return;
    }
    const loaded = await getPlotsWithStats(ownerEmail);
    setPlots(loaded);
    setActivePlotUuid((prev) => {
      if (prev && loaded.some((p) => p.client_uuid === prev)) return prev;
      return loaded[0]?.client_uuid || '';
    });
  }, [ownerEmail]);

  useEffect(() => {
    if (!ownerEmail) return undefined;

    const unsubscribe = subscribeSyncState((next) => {
      setSyncState(next);
      void refreshLocalPlots();
    });

    const bootstrap = async () => {
      await purgeLegacySamplePlot();
      await refreshLocalPlots();
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await syncNow({ silent: true });
        await refreshLocalPlots();
      }
    };

    void bootstrap();
    return unsubscribe;
  }, [ownerEmail, refreshLocalPlots]);

  if (!authSession) {
    return (
      <LoginPage
        onAuthenticated={(session) => {
          setAuthSession(session);
        }}
      />
    );
  }

  const activePlot =
    plots.find((p) => p.client_uuid === activePlotUuid) || plots[0] || null;

  const handleSignOut = () => {
    clearAuthSession();
    setAuthSession(null);
    setPlots([]);
    setActivePlotUuid('');
    setBannerMessage('');
  };

  const handleSyncNow = async () => {
    setBannerMessage('');
    const result = await syncNow();
    await refreshLocalPlots();
    if (result.synced) {
      setBannerMessage('All your land & tree records are safely backed up.');
    } else if (result.error) {
      setBannerMessage(result.error);
    }
  };

  const handleLockPlot = async () => {
    if (!activePlot) return;
    setIsLocking(true);
    setBannerMessage('');
    try {
      const res = await lockPlotOnServer(activePlot.client_uuid);
      await refreshLocalPlots();
      setBannerMessage(
        `Tree list protected with digital lock: ${res.baseline_hash.slice(0, 14)}…`
      );
    } catch (err) {
      setBannerMessage(err.message || 'Could not lock tree list right now.');
    } finally {
      setIsLocking(false);
    }
  };

  const handleCreatePlot = async (input) => {
    const created = await createPlotOffline(input);
    await refreshLocalPlots();
    setActivePlotUuid(created.client_uuid);
    setActiveTab('map');
  };

  const handleUpdateBoundary = async (plotUuid, boundaryGeoJson) => {
    await updatePlotBoundaryOffline(plotUuid, boundaryGeoJson);
    await refreshLocalPlots();
    setBannerMessage('Land boundary saved.');
  };

  const handleDeletePlot = async (plot) => {
    await deletePlotOffline(plot.client_uuid);
    await refreshLocalPlots();
    setBannerMessage(`Removed "${plot.name}" from this device.`);
  };

  const handlePinTree = async (input) => {
    await createTreeOffline(input);
    await refreshLocalPlots();
  };

  const handleSaveAudit = async (treeUuid, auditPatch) => {
    await updateTreeAuditOffline(treeUuid, auditPatch);
    await refreshLocalPlots();
  };

  const handleOpenTagModal = (tapCoords = null) => {
    setMapTapCoords(tapCoords);
    setShowTagTreeModal(true);
  };

  return (
    <div className="min-h-screen bg-[#f4f7f2] text-[#14281d]">
      <StatusHeader
        user={authSession.user}
        syncState={syncState}
        plots={plots}
        activePlot={activePlot}
        onSelectPlot={setActivePlotUuid}
        onSyncNow={handleSyncNow}
        onOpenNewPlot={() => setShowNewPlotModal(true)}
        onSignOut={handleSignOut}
      />

      <main className="mx-auto max-w-6xl space-y-4 px-3 py-5 md:px-4">
        {bannerMessage && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-xs font-bold text-[#1b4332] shadow-sm">
            <span>{bannerMessage}</span>
            <button
              type="button"
              onClick={() => setBannerMessage('')}
              className="min-h-10 rounded-lg px-2 text-emerald-700 underline"
            >
              Close
            </button>
          </div>
        )}

        {!activePlot ? (
          <section className="mx-auto mt-4 max-w-3xl rounded-3xl border border-emerald-900/10 bg-white p-6 text-center shadow-sm md:p-10">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-100 text-[#1b4332]">
              <TreePine className="h-9 w-9" />
            </div>
            <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-[#14281d] md:text-3xl">
              Map Your Land &amp; Protect Your Trees
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-stone-600">
              Keep a clear, offline-ready map of every valuable tree on your
              property—know their exact locations, photos, and safety status
              even without mobile internet.
            </p>

            <div className="mt-7 grid gap-4 text-left md:grid-cols-3">
              <div className="rounded-2xl bg-[#f4f7f2] p-4">
                <MapPin className="h-6 w-6 text-amber-600" />
                <h3 className="mt-2 text-sm font-extrabold text-[#14281d]">
                  1. Outline Your Land
                </h3>
                <p className="mt-1 text-xs text-stone-600">
                  Tap the corners of your plot on the satellite map to mark your
                  boundary and measure acreage.
                </p>
              </div>
              <div className="rounded-2xl bg-[#f4f7f2] p-4">
                <Camera className="h-6 w-6 text-[#2d6a4f]" />
                <h3 className="mt-2 text-sm font-extrabold text-[#14281d]">
                  2. Mark Your Trees
                </h3>
                <p className="mt-1 text-xs text-stone-600">
                  Pin Teak, Jackfruit, Rosewood, or other trees with trunk
                  photos, girth, and GPS spot.
                </p>
              </div>
              <div className="rounded-2xl bg-[#f4f7f2] p-4">
                <ShieldCheck className="h-6 w-6 text-[#1b4332]" />
                <h3 className="mt-2 text-sm font-extrabold text-[#14281d]">
                  3. Walk &amp; Export PDF
                </h3>
                <p className="mt-1 text-xs text-stone-600">
                  Use live walking directions to locate trees on your land and
                  download a printable PDF record.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowNewPlotModal(true)}
              className="mt-7 inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#1b4332] px-7 py-3.5 text-sm font-extrabold text-white shadow-md transition hover:bg-[#23533d]"
            >
              <Plus className="h-5 w-5 text-amber-300" />
              Add Your First Land
            </button>
          </section>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-900/10 bg-white p-2 shadow-sm">
              <div className="grid flex-1 grid-cols-3 gap-1.5 sm:flex sm:flex-initial">
                {TABS.map((tab) => {
                  const Icon = tab.Icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 text-xs font-extrabold transition sm:px-5 ${
                        isActive
                          ? 'bg-[#1b4332] text-white shadow-sm'
                          : 'text-stone-600 hover:bg-[#f4f7f2] hover:text-[#14281d]'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 ${
                          isActive ? 'text-amber-300' : 'text-[#2d6a4f]'
                        }`}
                      />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => handleOpenTagModal(null)}
                disabled={activePlot.is_locked}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-extrabold text-white shadow-sm transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500 sm:w-auto"
              >
                <TreePine className="h-5 w-5" />
                {activePlot.is_locked ? 'Tree List Locked' : '+ Mark a Tree'}
              </button>
            </div>

            {activeTab === 'map' && (
              <PlotMapView
                activePlot={activePlot}
                gps={gps}
                compass={compass}
                onSelectTreeForAudit={setAuditingTree}
                onMapTapToTag={(coords) => handleOpenTagModal(coords)}
                onEditBoundary={(plot) => setEditingBoundaryPlot(plot)}
              />
            )}

            {activeTab === 'inventory' && (
              <div className="space-y-4">
                <FieldSensorPanel compass={compass} gps={gps} />
                <TreeInventoryList
                  trees={activePlot.trees || []}
                  userPosition={gps.position}
                  compassHeading={compass.heading}
                  onAuditTree={setAuditingTree}
                />
              </div>
            )}

            {activeTab === 'audit' && (
              <AuditReportDashboard
                activePlot={activePlot}
                onLockPlot={handleLockPlot}
                onDeletePlot={handleDeletePlot}
                isLocking={isLocking}
                onSelectTreeForAudit={setAuditingTree}
              />
            )}
          </>
        )}
      </main>

      <NewParambModal
        key={editingBoundaryPlot?.client_uuid || (showNewPlotModal ? 'new' : 'closed')}
        isOpen={showNewPlotModal || Boolean(editingBoundaryPlot)}
        onClose={() => {
          setShowNewPlotModal(false);
          setEditingBoundaryPlot(null);
        }}
        onSave={handleCreatePlot}
        onUpdateBoundary={handleUpdateBoundary}
        editingPlot={editingBoundaryPlot}
        gps={gps}
      />

      <TagTreeModal
        key={
          showTagTreeModal
            ? `${activePlot?.client_uuid}-${mapTapCoords?.latitude ?? 'gps'}`
            : 'closed'
        }
        isOpen={showTagTreeModal}
        onClose={() => {
          setShowTagTreeModal(false);
          setMapTapCoords(null);
        }}
        onSave={handlePinTree}
        activePlot={activePlot}
        compass={compass}
        gps={gps}
        initialTapCoords={mapTapCoords}
      />

      <AuditVerifyModal
        key={auditingTree?.client_uuid || 'none'}
        tree={auditingTree}
        userPosition={gps.position}
        compassHeading={compass.heading}
        onClose={() => setAuditingTree(null)}
        onSubmitAudit={handleSaveAudit}
      />
    </div>
  );
}
