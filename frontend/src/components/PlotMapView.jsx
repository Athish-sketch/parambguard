import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import {
  Compass,
  Crosshair,
  Layers,
  LocateFixed,
  MapPin,
  Navigation,
  TreePine,
} from 'lucide-react';
import {
  bearingToCardinal,
  calculateBearing,
  formatDistanceMeters,
  haversineDistance,
  parseGeoJsonPolygonLatLngs,
  shortestAngleDelta,
} from '../utils/spatialMath';
import { HardwareStatusStrip } from './HardwareStatusStrip';
import { HybridTileLayers, PlaceSearchBar } from './MapSharedControls';

const DEFAULT_MAP_CENTER = [10.07352, 76.47289];

function markerPalette(status) {
  if (status === 'VERIFIED_STANDING') {
    return {
      bg: '#15803d',
      text: '#ffffff',
      border: '#dcfce7',
    };
  }
  if (status === 'FLAGGED_MISSING') {
    return {
      bg: '#b91c1c',
      text: '#ffffff',
      border: '#fee2e2',
    };
  }
  return {
    bg: '#d97706',
    text: '#ffffff',
    border: '#fef3c7',
  };
}

function createTreeMarkerIcon(tagCode, auditStatus, isNearest) {
  const palette = markerPalette(auditStatus);
  const ring = isNearest
    ? 'box-shadow:0 0 0 4px rgba(217,119,6,0.45), 0 4px 10px rgba(0,0,0,0.45);'
    : 'box-shadow:0 3px 8px rgba(0,0,0,0.38);';
  return L.divIcon({
    className: 'paramb-tree-divicon',
    html: `<div style="background:${palette.bg};color:${palette.text};border:2px solid ${palette.border};border-radius:9999px;padding:3px 10px;font-family:ui-monospace,monospace;font-weight:800;font-size:12px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;${ring}">${tagCode}</div>`,
    iconSize: [54, 26],
    iconAnchor: [27, 13],
  });
}

function createUserLocationIcon(headingDeg) {
  return L.divIcon({
    className: 'paramb-user-pulse',
    html: `<div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
      <div class="animate-user-ping" style="position:absolute;inset:0;border-radius:9999px;background:rgba(14,165,233,0.4);"></div>
      <div style="width:16px;height:16px;border-radius:9999px;background:#0284c7;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.45);transform:rotate(${headingDeg}deg);display:flex;align-items:center;justify-content:center;">
        <div style="width:0;height:0;border-left:3.5px solid transparent;border-right:3.5px solid transparent;border-bottom:6px solid #fde047;margin-top:-7px;"></div>
      </div>
    </div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function FitBoundsController({ polygonCoords, trees, fitKey }) {
  const map = useMap();
  const lastKeyRef = useRef('');

  useEffect(() => {
    if (!fitKey || lastKeyRef.current === fitKey) return;
    lastKeyRef.current = fitKey;

    const points = [...polygonCoords];
    for (const t of trees) {
      if (Number.isFinite(t.latitude) && Number.isFinite(t.longitude)) {
        points.push([t.latitude, t.longitude]);
      }
    }

    if (points.length >= 2) {
      map.fitBounds(points, { padding: [36, 36], maxZoom: 19 });
    } else if (points.length === 1) {
      map.setView(points[0], 18);
    }
  }, [fitKey, map, polygonCoords, trees]);

  return null;
}

function RecenterUserController({ position, recenterNonce }) {
  const map = useMap();
  const lastNonceRef = useRef(0);

  useEffect(() => {
    if (!recenterNonce || recenterNonce === lastNonceRef.current || !position) {
      return;
    }
    lastNonceRef.current = recenterNonce;
    map.setView([position.latitude, position.longitude], 18);
  }, [map, position, recenterNonce]);

  return null;
}

function SearchJumpController({ target, nonce }) {
  const map = useMap();
  const lastRef = useRef(0);

  useEffect(() => {
    if (!nonce || nonce === lastRef.current || !target) return;
    lastRef.current = nonce;
    map.setView([target.latitude, target.longitude], 17);
  }, [map, nonce, target]);

  return null;
}

function MapTapHandler({ enabled, onMapTap }) {
  useMapEvents({
    click(e) {
      if (enabled && onMapTap) {
        onMapTap({
          latitude: Number(e.latlng.lat.toFixed(7)),
          longitude: Number(e.latlng.lng.toFixed(7)),
          accuracy: null,
        });
      }
    },
  });
  return null;
}

export function PlotMapView({
  activePlot,
  gps,
  compass,
  onSelectTreeForAudit,
  onMapTapToTag,
  onEditBoundary,
}) {
  const [tileLayerMode, setTileLayerMode] = useState('satellite');
  const [walkGuideMode, setWalkGuideMode] = useState(false);
  const [tapToPinMode, setTapToPinMode] = useState(false);
  const [fitNonce, setFitNonce] = useState(0);
  const [recenterUserNonce, setRecenterUserNonce] = useState(0);
  const [searchTarget, setSearchTarget] = useState(null);
  const [searchNonce, setSearchNonce] = useState(0);

  const promptedWithin8mRef = useRef(new Set());

  const trees = useMemo(() => activePlot?.trees || [], [activePlot]);

  const polygonCoords = useMemo(
    () => parseGeoJsonPolygonLatLngs(activePlot?.boundary_geojson),
    [activePlot?.boundary_geojson]
  );

  const defaultCenter = useMemo(() => {
    if (polygonCoords.length > 0) return polygonCoords[0];
    if (trees.length > 0) return [trees[0].latitude, trees[0].longitude];
    if (gps.position && gps.position.accuracy <= 1000) {
      return [gps.position.latitude, gps.position.longitude];
    }
    return DEFAULT_MAP_CENTER;
  }, [gps.position, polygonCoords, trees]);

  const treeByUuid = useMemo(() => {
    const map = new Map();
    for (const t of trees) {
      map.set(t.client_uuid, t);
    }
    return map;
  }, [trees]);

  const anchorLines = useMemo(() => {
    const lines = [];
    for (const t of trees) {
      let parent = null;
      if (t.anchor_tree_client_uuid) {
        parent = treeByUuid.get(t.anchor_tree_client_uuid);
      } else if (t.anchor_tree_id != null) {
        parent = trees.find((cand) => cand.id === t.anchor_tree_id);
      }
      if (parent) {
        lines.push({
          key: `${parent.client_uuid}-${t.client_uuid}`,
          positions: [
            [parent.latitude, parent.longitude],
            [t.latitude, t.longitude],
          ],
        });
      }
    }
    return lines;
  }, [treeByUuid, trees]);

  const proximityInfo = useMemo(() => {
    if (!gps.position || trees.length === 0) return null;

    const pendingTrees = trees.filter((t) => t.audit_status === 'PENDING');
    const candidates = pendingTrees.length > 0 ? pendingTrees : trees;

    let nearest = null;
    let minDistance = Infinity;

    for (const tree of candidates) {
      const dist = haversineDistance(
        gps.position.latitude,
        gps.position.longitude,
        tree.latitude,
        tree.longitude
      );
      if (Number.isFinite(dist) && dist < minDistance) {
        minDistance = dist;
        nearest = tree;
      }
    }

    if (!nearest) return null;

    const bearing = calculateBearing(
      gps.position.latitude,
      gps.position.longitude,
      nearest.latitude,
      nearest.longitude
    );
    const cardinal = bearingToCardinal(bearing);
    const shortSpecies = nearest.species.split('(')[0].trim();

    return {
      tree: nearest,
      distanceM: minDistance,
      bearing,
      cardinal,
      shortSpecies,
      isPending: nearest.audit_status === 'PENDING',
    };
  }, [gps.position, trees]);

  useEffect(() => {
    if (!walkGuideMode || !gps.position) {
      return;
    }

    for (const tree of trees) {
      if (tree.audit_status !== 'PENDING') continue;
      const dist = haversineDistance(
        gps.position.latitude,
        gps.position.longitude,
        tree.latitude,
        tree.longitude
      );
      if (dist > 10) {
        promptedWithin8mRef.current.delete(tree.client_uuid);
      }
    }

    if (
      proximityInfo &&
      proximityInfo.isPending &&
      proximityInfo.distanceM <= 8.0 &&
      !promptedWithin8mRef.current.has(proximityInfo.tree.client_uuid)
    ) {
      promptedWithin8mRef.current.add(proximityInfo.tree.client_uuid);
      onSelectTreeForAudit(proximityInfo.tree);
    }
  }, [walkGuideMode, gps.position, onSelectTreeForAudit, proximityInfo, trees]);

  const handleToggleWalkGuide = () => {
    const next = !walkGuideMode;
    setWalkGuideMode(next);
    if (!next) {
      promptedWithin8mRef.current.clear();
    } else if (!gps.position) {
      gps.requestLocationPermission();
    }
  };

  if (!activePlot) return null;

  const showUserMarker = gps.position && gps.position.accuracy <= 200;
  const accuracyRadiusM = showUserMarker
    ? Math.max(1, Number(gps.position.accuracy) || 5)
    : 0;
  const accuracyRingColor =
    gps.position && gps.position.accuracy <= 12 ? '#15803d' : '#d97706';

  return (
    <section className="space-y-3">
      <HardwareStatusStrip gps={gps} compass={compass} />

      {/* Prompt if landowner skipped boundary earlier */}
      {polygonCoords.length < 3 && !activePlot.is_locked && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-sm">
          <span className="inline-flex items-center gap-2 font-semibold">
            <MapPin className="h-4 w-4 text-amber-600" />
            <span>
              No boundary outline saved yet for <strong>{activePlot.name}</strong>.
            </span>
          </span>
          <button
            type="button"
            onClick={() => onEditBoundary?.(activePlot)}
            className="min-h-10 rounded-xl bg-[#1b4332] px-3.5 text-xs font-extrabold text-white hover:bg-[#23533d]"
          >
            Outline or Walk Boundary
          </button>
        </div>
      )}

      {/* Search & Map Action Bar */}
      <div className="space-y-2.5 rounded-2xl border border-emerald-900/10 bg-white p-3 shadow-sm">
        <PlaceSearchBar
          onSelectLocation={({ latitude, longitude }) => {
            setSearchTarget({ latitude, longitude });
            setSearchNonce((n) => n + 1);
          }}
          placeholder="Search village, road, or landmark to jump on map..."
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleWalkGuide}
              className={`inline-flex min-h-12 items-center gap-2 rounded-xl px-4 text-xs font-extrabold transition ${
                walkGuideMode
                  ? 'bg-amber-500 text-white shadow'
                  : 'bg-[#1b4332] text-white hover:bg-[#23533d]'
              }`}
            >
              <Navigation className="h-4 w-4" />
              {walkGuideMode ? 'Tree Guide: ON' : 'Guide Me to Tree'}
            </button>

            {!activePlot.is_locked && (
              <button
                type="button"
                onClick={() => setTapToPinMode((prev) => !prev)}
                className={`inline-flex min-h-12 items-center gap-2 rounded-xl px-4 text-xs font-extrabold transition ${
                  tapToPinMode
                    ? 'bg-emerald-600 text-white ring-2 ring-emerald-300'
                    : 'border border-emerald-900/20 bg-emerald-50 text-[#1b4332] hover:bg-emerald-100'
                }`}
              >
                <TreePine className="h-4 w-4" />
                {tapToPinMode ? 'Tap Anywhere on Map…' : 'Mark Tree on Map'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setTileLayerMode((m) =>
                  m === 'satellite' ? 'street' : 'satellite'
                )
              }
              className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-stone-200 bg-[#f9fbf8] px-3.5 text-xs font-bold text-[#14281d] hover:bg-stone-100"
            >
              <Layers className="h-4 w-4 text-amber-600" />
              {tileLayerMode === 'satellite' ? 'Hybrid Satellite' : 'Street Map'}
            </button>

            {showUserMarker && (
              <button
                type="button"
                onClick={() => setRecenterUserNonce((n) => n + 1)}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-stone-200 bg-[#f9fbf8] px-3.5 text-xs font-bold text-sky-800 hover:bg-sky-50"
              >
                <LocateFixed className="h-4 w-4" /> My Location
              </button>
            )}

            <button
              type="button"
              onClick={() => setFitNonce((n) => n + 1)}
              className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-stone-200 bg-[#f9fbf8] px-3.5 text-xs font-bold text-[#1b4332] hover:bg-emerald-50"
            >
              <Crosshair className="h-4 w-4" /> Fit Land
            </button>
          </div>
        </div>
      </div>

      {/* Walking Guidance Banner */}
      {walkGuideMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-white">
              {proximityInfo ? (
                <Navigation
                  className="h-6 w-6 transition-transform duration-150"
                  style={{
                    transform: `rotate(${shortestAngleDelta(
                      compass.heading,
                      proximityInfo.bearing
                    )}deg)`,
                  }}
                />
              ) : (
                <Compass className="h-6 w-6" />
              )}
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Walking Guidance (Auto-opens within 8m)
              </div>
              {proximityInfo ? (
                <div className="text-base font-extrabold text-[#14281d]">
                  Nearest: {proximityInfo.tree.tag_code}{' '}
                  {proximityInfo.shortSpecies} &mdash;{' '}
                  <span className="text-amber-700">
                    {formatDistanceMeters(proximityInfo.distanceM)}{' '}
                    {proximityInfo.cardinal}
                  </span>
                </div>
              ) : (
                <div className="text-sm font-semibold text-amber-900">
                  {gps.lockQuality.label}
                </div>
              )}
            </div>
          </div>

          {proximityInfo && (
            <button
              type="button"
              onClick={() => onSelectTreeForAudit(proximityInfo.tree)}
              className="min-h-12 rounded-xl bg-[#1b4332] px-4 text-xs font-extrabold text-white hover:bg-[#23533d]"
            >
              View {proximityInfo.tree.tag_code}
            </button>
          )}
        </div>
      )}

      {/* Map Container */}
      <div className="relative h-[440px] w-full overflow-hidden rounded-3xl border border-emerald-900/15 bg-white shadow-md md:h-[520px]">
        <MapContainer
          center={defaultCenter}
          zoom={18}
          className="h-full w-full"
          scrollWheelZoom
        >
          <HybridTileLayers mode={tileLayerMode} />

          <FitBoundsController
            polygonCoords={polygonCoords}
            trees={trees}
            fitKey={`${activePlot.client_uuid}-${fitNonce}`}
          />

          <RecenterUserController
            position={gps.position}
            recenterNonce={recenterUserNonce}
          />

          <SearchJumpController target={searchTarget} nonce={searchNonce} />

          <MapTapHandler
            enabled={tapToPinMode}
            onMapTap={(coords) => {
              setTapToPinMode(false);
              onMapTapToTag(coords);
            }}
          />

          {polygonCoords.length >= 3 && (
            <Polygon
              positions={polygonCoords}
              pathOptions={{
                color: '#22c55e',
                fillColor: '#1b4332',
                fillOpacity: 0.2,
                weight: 3,
                dashArray: activePlot.is_locked ? undefined : '6 4',
              }}
            />
          )}

          {anchorLines.map((line) => (
            <Polyline
              key={line.key}
              positions={line.positions}
              pathOptions={{
                color: '#38bdf8',
                weight: 2.5,
                dashArray: '5 5',
              }}
            />
          ))}

          {trees.map((tree) => {
            const isNearest =
              walkGuideMode &&
              proximityInfo?.tree.client_uuid === tree.client_uuid;

            return (
              <Marker
                key={`${tree.client_uuid}-${tree.audit_status}-${isNearest ? '1' : '0'}`}
                position={[tree.latitude, tree.longitude]}
                icon={createTreeMarkerIcon(
                  tree.tag_code,
                  tree.audit_status,
                  isNearest
                )}
                eventHandlers={{
                  click: () => onSelectTreeForAudit(tree),
                }}
              >
                <Tooltip direction="top" offset={[0, -12]}>
                  <div className="text-xs font-semibold">
                    {tree.tag_code}: {tree.species} ({tree.girth_cm} cm)
                  </div>
                </Tooltip>
              </Marker>
            );
          })}

          {showUserMarker && (
            <>
              <Circle
                center={[gps.position.latitude, gps.position.longitude]}
                radius={accuracyRadiusM}
                pathOptions={{
                  color: accuracyRingColor,
                  fillColor: accuracyRingColor,
                  fillOpacity: 0.16,
                  weight: 1.5,
                }}
              />
              <Marker
                position={[gps.position.latitude, gps.position.longitude]}
                icon={createUserLocationIcon(compass.heading)}
              >
                <Tooltip direction="top" offset={[0, -14]}>
                  <div className="text-xs font-semibold">
                    You (&plusmn;{Number(gps.position.accuracy).toFixed(1)}m)
                  </div>
                </Tooltip>
              </Marker>
            </>
          )}
        </MapContainer>

        {/* Clean High-Contrast Legend */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-[450] flex flex-wrap gap-3 rounded-2xl border border-emerald-900/15 bg-white/95 px-3.5 py-2 text-xs font-bold text-[#14281d] shadow backdrop-blur">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-[#15803d]" /> Safe
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-[#d97706]" /> Needs Check
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-[#b91c1c]" /> Missing
          </span>
        </div>
      </div>
    </section>
  );
}
