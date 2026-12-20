import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  MapContainer,
  Marker,
  Polygon,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import {
  CheckCircle2,
  Crosshair,
  Footprints,
  LocateFixed,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import {
  EMPTY_BOUNDARY_GEOJSON,
  buildGeoJsonPolygonFromLatLngs,
  computePolygonAreaAcres,
  haversineDistance,
  parseGeoJsonPolygonLatLngs,
} from '../utils/spatialMath';
import { HybridTileLayers, PlaceSearchBar } from './MapSharedControls';

const DEFAULT_MAP_VIEW = [10.07352, 76.47289];

function createVertexIcon(index) {
  return L.divIcon({
    className: 'paramb-tree-divicon',
    html: `<div style="background:#f59e0b;color:#14281d;border:2px solid #ffffff;border-radius:9999px;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11px;box-shadow:0 2px 6px rgba(0,0,0,0.4);">${index + 1}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function BoundaryClickCapture({ enabled, onAddVertex }) {
  useMapEvents({
    click(e) {
      if (enabled) {
        onAddVertex([e.latlng.lat, e.latlng.lng]);
      }
    },
  });
  return null;
}

function MapFlyController({ target, nonce }) {
  const map = useMap();
  const lastRef = useRef(0);

  useEffect(() => {
    if (!nonce || nonce === lastRef.current || !target) return;
    lastRef.current = nonce;
    map.setView([target.latitude, target.longitude], target.zoom || 17);
  }, [map, nonce, target]);

  return null;
}

export function NewParambModal({
  isOpen,
  onClose,
  onSave,
  onUpdateBoundary,
  editingPlot = null,
  gps,
}) {
  const isEditingBoundary = Boolean(editingPlot);

  const [name, setName] = useState(editingPlot?.name || '');
  const [locationText, setLocationText] = useState(
    editingPlot?.location_text || ''
  );
  const [boundaryMode, setBoundaryMode] = useState('draw'); // 'draw' | 'walk' | 'skip'
  const [vertices, setVertices] = useState(() =>
    editingPlot ? parseGeoJsonPolygonLatLngs(editingPlot.boundary_geojson) : []
  );
  const [tileMode, setTileMode] = useState('satellite');
  const [flyTarget, setFlyTarget] = useState(null);
  const [flyNonce, setFlyNonce] = useState(0);
  const [isAutoWalking, setIsAutoWalking] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const mapCenter = useMemo(() => {
    if (vertices.length > 0) return vertices[0];
    if (gps?.position && gps.position.accuracy <= 1000) {
      return [gps.position.latitude, gps.position.longitude];
    }
    return DEFAULT_MAP_VIEW;
  }, [gps?.position, vertices]);

  // Auto-Walk GPS perimeter recording (drops corners every >= 6m when accuracy <= 15m)
  useEffect(() => {
    if (!isAutoWalking || boundaryMode !== 'walk' || !gps?.position) {
      return;
    }
    const { latitude, longitude, accuracy } = gps.position;
    if (!Number.isFinite(accuracy) || accuracy > 15) {
      return;
    }

    setVertices((prev) => {
      if (prev.length === 0) {
        return [[Number(latitude.toFixed(6)), Number(longitude.toFixed(6))]];
      }
      const [lastLat, lastLon] = prev[prev.length - 1];
      const movedM = haversineDistance(lastLat, lastLon, latitude, longitude);
      if (movedM >= 6) {
        return [
          ...prev,
          [Number(latitude.toFixed(6)), Number(longitude.toFixed(6))],
        ];
      }
      return prev;
    });
  }, [boundaryMode, gps?.position, isAutoWalking]);

  if (!isOpen) return null;

  const areaAcres = computePolygonAreaAcres(vertices);
  const areaCents = Math.round(areaAcres * 100);

  const handleMarkCornerNow = () => {
    if (!gps?.position) {
      gps?.requestLocationPermission?.();
      setError('Waiting for phone GPS fix. Ensure location access is enabled.');
      return;
    }
    const pt = [
      Number(gps.position.latitude.toFixed(6)),
      Number(gps.position.longitude.toFixed(6)),
    ];
    setVertices((prev) => [...prev, pt]);
    setFlyTarget({ latitude: pt[0], longitude: pt[1], zoom: 18 });
    setFlyNonce((n) => n + 1);
    setError('');
  };

  const handleToggleAutoWalk = () => {
    if (!isAutoWalking && !gps?.position) {
      gps?.requestLocationPermission?.();
    }
    setIsAutoWalking((prev) => !prev);
    setError('');
  };

  const handleSelectPlace = ({ latitude, longitude, label }) => {
    if (!locationText.trim() && label) {
      const shortPlace = label.split(',').slice(0, 2).join(',').trim();
      setLocationText(shortPlace);
    }
    setFlyTarget({ latitude, longitude, zoom: 17 });
    setFlyNonce((n) => n + 1);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!isEditingBoundary && (!name.trim() || !locationText.trim())) {
      setError('Please enter your land name and village or place.');
      return;
    }

    if (boundaryMode !== 'skip' && vertices.length < 3) {
      setError(
        'Mark at least 3 corners to form a boundary, or choose "Skip for Now".'
      );
      return;
    }

    setSaving(true);
    setIsAutoWalking(false);
    try {
      const boundaryGeoJson =
        boundaryMode === 'skip'
          ? EMPTY_BOUNDARY_GEOJSON
          : buildGeoJsonPolygonFromLatLngs(vertices, {
              name: name.trim(),
              area_acres: areaAcres,
            });

      if (isEditingBoundary) {
        await onUpdateBoundary(editingPlot.client_uuid, boundaryGeoJson);
      } else {
        await onSave({
          name,
          location_text: locationText,
          contractor_name: '',
          boundary_geojson: boundaryGeoJson,
        });
      }

      onClose();
    } catch (err) {
      setError(err.message || 'Could not save land details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-emerald-950/50 p-3 backdrop-blur-sm">
      <div className="max-h-[95vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-emerald-900/15 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-emerald-900/10 pb-3">
          <div>
            <h3 className="text-xl font-extrabold text-[#14281d]">
              {isEditingBoundary
                ? `Outline Boundary — ${editingPlot.name}`
                : 'Add Your Land'}
            </h3>
            <p className="text-xs text-stone-600">
              Draw on the hybrid satellite map, walk the corners with your
              phone, or skip for now.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsAutoWalking(false);
              onClose();
            }}
            aria-label="Close Add Land dialog"
            className="flex min-h-12 min-w-12 items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-sm">
          {!isEditingBoundary && (
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block">
                <span className="text-xs font-bold uppercase tracking-wide text-[#1b4332]">
                  Land / Plot Name
                </span>
                <input
                  type="text"
                  required
                  placeholder="e.g., Home Homestead or North Plot"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] px-3.5 py-2 text-sm font-semibold text-[#14281d] focus:border-[#2d6a4f] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-bold uppercase tracking-wide text-[#1b4332]">
                  Village / Place
                </span>
                <input
                  type="text"
                  required
                  placeholder="e.g., Kunnathunad, Ernakulam"
                  value={locationText}
                  onChange={(e) => setLocationText(e.target.value)}
                  className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] px-3.5 py-2 text-sm font-semibold text-[#14281d] focus:border-[#2d6a4f] focus:outline-none"
                />
              </label>
            </div>
          )}

          {/* OR Selector: 3 Ways to Set Boundary */}
          <div>
            <span className="text-xs font-bold uppercase tracking-wide text-[#1b4332]">
              Choose How to Mark Your Land Boundary
            </span>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setIsAutoWalking(false);
                  setBoundaryMode('draw');
                }}
                className={`flex min-h-12 items-center gap-2.5 rounded-2xl border p-3 text-left transition ${
                  boundaryMode === 'draw'
                    ? 'border-[#1b4332] bg-[#1b4332] text-white shadow-sm'
                    : 'border-stone-200 bg-[#f9fbf8] text-[#14281d] hover:bg-emerald-50'
                }`}
              >
                <MapIcon className="h-5 w-5 shrink-0 text-amber-400" />
                <div>
                  <div className="text-xs font-extrabold">Draw on Map</div>
                  <div
                    className={`text-[10px] ${
                      boundaryMode === 'draw'
                        ? 'text-emerald-100'
                        : 'text-stone-500'
                    }`}
                  >
                    Best for large plots
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setBoundaryMode('walk')}
                className={`flex min-h-12 items-center gap-2.5 rounded-2xl border p-3 text-left transition ${
                  boundaryMode === 'walk'
                    ? 'border-[#1b4332] bg-[#1b4332] text-white shadow-sm'
                    : 'border-stone-200 bg-[#f9fbf8] text-[#14281d] hover:bg-emerald-50'
                }`}
              >
                <Footprints className="h-5 w-5 shrink-0 text-amber-400" />
                <div>
                  <div className="text-xs font-extrabold">Walk Corners</div>
                  <div
                    className={`text-[10px] ${
                      boundaryMode === 'walk'
                        ? 'text-emerald-100'
                        : 'text-stone-500'
                    }`}
                  >
                    Use phone GPS outdoors
                  </div>
                </div>
              </button>

              {!isEditingBoundary && (
                <button
                  type="button"
                  onClick={() => {
                    setIsAutoWalking(false);
                    setBoundaryMode('skip');
                  }}
                  className={`flex min-h-12 items-center gap-2.5 rounded-2xl border p-3 text-left transition ${
                    boundaryMode === 'skip'
                      ? 'border-amber-500 bg-amber-500 text-white shadow-sm'
                      : 'border-stone-200 bg-[#f9fbf8] text-[#14281d] hover:bg-amber-50'
                  }`}
                >
                  <SkipForward className="h-5 w-5 shrink-0" />
                  <div>
                    <div className="text-xs font-extrabold">Skip for Now</div>
                    <div
                      className={`text-[10px] ${
                        boundaryMode === 'skip'
                          ? 'text-amber-50'
                          : 'text-stone-500'
                      }`}
                    >
                      Mark boundary later
                    </div>
                  </div>
                </button>
              )}
            </div>
          </div>

          {/* Mode Content */}
          {boundaryMode === 'skip' ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
              <div className="flex items-center gap-2 font-extrabold">
                <CheckCircle2 className="h-4 w-4 text-amber-600" />
                <span>Ready to save without a boundary outline</span>
              </div>
              <p className="mt-1 text-amber-900/90">
                You can immediately start marking trees on your land, and draw
                or walk the boundary outline anytime later from the{' '}
                <strong>My Map</strong> screen.
              </p>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-emerald-900/15 bg-[#f4f7f2] p-3.5">
              {boundaryMode === 'draw' ? (
                <PlaceSearchBar
                  onSelectLocation={handleSelectPlace}
                  placeholder="Search village, town, or nearby road to locate your land..."
                />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white p-3">
                  <div className="text-xs">
                    <div className="font-extrabold text-[#14281d]">
                      {gps?.lockQuality?.label || 'Checking GPS...'}
                    </div>
                    <div className="text-[11px] text-stone-500">
                      Auto-Walk records a point every 6m (requires &le;15m GPS
                      accuracy).
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleToggleAutoWalk}
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold ${
                        isAutoWalking
                          ? 'bg-amber-500 text-white'
                          : 'bg-[#1b4332] text-white hover:bg-[#23533d]'
                      }`}
                    >
                      {isAutoWalking ? (
                        <>
                          <Pause className="h-4 w-4" /> Pause Walk
                        </>
                      ) : (
                        <>
                          <Play className="h-4 w-4" /> Start Auto-Walk
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleMarkCornerNow}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-emerald-800/20 bg-emerald-50 px-3.5 text-xs font-bold text-[#1b4332] hover:bg-emerald-100"
                    >
                      <Crosshair className="h-4 w-4 text-amber-600" /> Mark
                      Corner Here
                    </button>
                  </div>
                </div>
              )}

              {/* Map Header Info & Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1b4332]">
                  {vertices.length} corners
                  {areaAcres > 0
                    ? ` • ${areaAcres} acres (${areaCents} cents)`
                    : ' — tap corners on map'}
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setTileMode((m) =>
                        m === 'satellite' ? 'street' : 'satellite'
                      )
                    }
                    className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-[#14281d] hover:bg-stone-50"
                  >
                    {tileMode === 'satellite'
                      ? 'Street Map'
                      : 'Hybrid Satellite'}
                  </button>

                  {gps?.position && (
                    <button
                      type="button"
                      onClick={() => {
                        setFlyTarget({
                          latitude: gps.position.latitude,
                          longitude: gps.position.longitude,
                          zoom: gps.position.accuracy <= 100 ? 18 : 14,
                        });
                        setFlyNonce((n) => n + 1);
                      }}
                      className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-emerald-100 px-3 text-xs font-bold text-[#1b4332] hover:bg-emerald-200"
                    >
                      <LocateFixed className="h-3.5 w-3.5" /> My Location
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setVertices((prev) => prev.slice(0, -1))}
                    disabled={vertices.length === 0}
                    className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-stone-300 bg-white px-2.5 text-xs font-bold text-stone-700 disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Undo
                  </button>

                  <button
                    type="button"
                    onClick={() => setVertices([])}
                    disabled={vertices.length === 0}
                    className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-bold text-rose-700 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </button>
                </div>
              </div>

              {/* Spacious Interactive Map */}
              <div className="h-80 w-full overflow-hidden rounded-2xl border border-emerald-900/15 shadow-inner md:h-96">
                <MapContainer
                  center={mapCenter}
                  zoom={15}
                  className="h-full w-full"
                  scrollWheelZoom
                >
                  <HybridTileLayers mode={tileMode} />
                  <MapFlyController target={flyTarget} nonce={flyNonce} />
                  <BoundaryClickCapture
                    enabled={boundaryMode === 'draw'}
                    onAddVertex={(pt) => {
                      setVertices((prev) => [...prev, pt]);
                      setError('');
                    }}
                  />
                  {vertices.map((pt, idx) => (
                    <Marker
                      key={`${pt[0]}-${pt[1]}-${idx}`}
                      position={pt}
                      icon={createVertexIcon(idx)}
                    />
                  ))}
                  {vertices.length >= 3 && (
                    <Polygon
                      positions={vertices}
                      pathOptions={{
                        color: '#22c55e',
                        fillColor: '#1b4332',
                        fillOpacity: 0.25,
                        weight: 3,
                      }}
                    />
                  )}
                  {gps?.position && gps.position.accuracy <= 200 && (
                    <Circle
                      center={[gps.position.latitude, gps.position.longitude]}
                      radius={Math.max(2, gps.position.accuracy)}
                      pathOptions={{
                        color: '#0284c7',
                        fillColor: '#38bdf8',
                        fillOpacity: 0.2,
                        weight: 1.5,
                      }}
                    />
                  )}
                </MapContainer>
              </div>
            </div>
          )}

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsAutoWalking(false);
                onClose();
              }}
              className="min-h-12 rounded-xl border border-stone-300 bg-white px-5 text-sm font-bold text-stone-700 hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-12 rounded-xl bg-[#1b4332] px-6 text-sm font-extrabold text-white shadow hover:bg-[#23533d] disabled:opacity-50"
            >
              {saving
                ? 'Saving…'
                : isEditingBoundary
                  ? 'Save Boundary'
                  : boundaryMode === 'skip'
                    ? 'Save Land Without Boundary'
                    : 'Save Land & Boundary'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
