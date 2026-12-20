import React, { useState } from 'react';
import {
  Anchor,
  Camera,
  Check,
  Compass,
  Crosshair,
  LocateFixed,
  MapPin,
  X,
} from 'lucide-react';
import {
  bearingToCardinal,
  compressImageToBase64,
  relativeOffsetToLatLon,
} from '../utils/spatialMath';
import { useWeightedCentroidSampler } from '../hooks/useFieldSensors';
import { HardwareStatusStrip } from './HardwareStatusStrip';

const TIMBER_SPECIES = [
  'Teak (Thekk)',
  'Jackfruit (Plavu)',
  'Wild Jack (Anjili)',
  'Rosewood (Eetti)',
  'Mahogany',
  'Mango (Mavu)',
  'Coconut (Thengu)',
  'Venga (Indian Kino)',
];

export function TagTreeModal({
  isOpen,
  onClose,
  onSave,
  activePlot,
  compass,
  gps,
  initialTapCoords,
}) {
  const existingTrees = activePlot?.trees || [];
  const defaultTag = `T-${String(existingTrees.length + 1).padStart(2, '0')}`;

  const sampler = useWeightedCentroidSampler({
    durationMs: 5000,
    maxAccuracyM: 12,
  });

  const [tagCode, setTagCode] = useState(defaultTag);
  const [species, setSpecies] = useState(TIMBER_SPECIES[0]);
  const [girthCm, setGirthCm] = useState('155');
  const [coordMode, setCoordMode] = useState(
    initialTapCoords || !gps.lockQuality.isPinReady ? 'manual' : 'gps'
  );
  const [manualLat, setManualLat] = useState(
    initialTapCoords?.latitude != null ? String(initialTapCoords.latitude) : ''
  );
  const [manualLon, setManualLon] = useState(
    initialTapCoords?.longitude != null
      ? String(initialTapCoords.longitude)
      : ''
  );

  const [trunkPhotoB64, setTrunkPhotoB64] = useState('');
  const [contextPhotoB64, setContextPhotoB64] = useState('');
  const [capturedHeading, setCapturedHeading] = useState(null);

  const [linkAnchorTree, setLinkAnchorTree] = useState(false);
  const [anchorUuid, setAnchorUuid] = useState(
    existingTrees[0]?.client_uuid || ''
  );
  const [relativeSteps, setRelativeSteps] = useState('4');
  const [relativeBearing, setRelativeBearing] = useState(
    String(compass.heading)
  );

  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!isOpen || !activePlot) return null;

  const activeHeading =
    capturedHeading != null ? capturedHeading : compass.heading;
  const activeCardinal = bearingToCardinal(activeHeading);

  const handleTrunkPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const b64 = await compressImageToBase64(file);
      setTrunkPhotoB64(b64);
    } catch (err) {
      setError(err.message || 'Could not process trunk photo.');
    }
  };

  const handleContextPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const b64 = await compressImageToBase64(file);
      setContextPhotoB64(b64);
      setCapturedHeading(compass.heading);
    } catch (err) {
      setError(err.message || 'Could not process view photo.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);

    try {
      if (linkAnchorTree && anchorUuid) {
        const anchorTree = existingTrees.find(
          (t) => t.client_uuid === anchorUuid
        );
        if (!anchorTree) {
          throw new Error('Selected nearby tree was not found.');
        }
        const stepsNum = Math.max(1, Number(relativeSteps) || 1);
        const parsedBearing =
          relativeBearing !== '' && Number.isFinite(Number(relativeBearing))
            ? Number(relativeBearing)
            : compass.heading;
        const relBrg = ((parsedBearing % 360) + 360) % 360;
        const projected = relativeOffsetToLatLon(
          anchorTree.latitude,
          anchorTree.longitude,
          stepsNum,
          relBrg
        );

        await onSave({
          plot_client_uuid: activePlot.client_uuid,
          tag_code: tagCode || defaultTag,
          species,
          latitude: projected.latitude,
          longitude: projected.longitude,
          gps_accuracy_m: Math.max(Number(anchorTree.gps_accuracy_m), 5.5),
          compass_bearing: activeHeading,
          cardinal_dir: activeCardinal,
          girth_cm: Number(girthCm),
          anchor_tree_id: anchorTree.id ?? null,
          anchor_tree_client_uuid: anchorTree.client_uuid,
          relative_steps: stepsNum,
          relative_bearing: relBrg,
          trunk_photo_b64: trunkPhotoB64,
          context_photo_b64: contextPhotoB64,
        });
      } else {
        let latitude;
        let longitude;
        let accuracy;

        if (coordMode === 'gps' && sampler.centroid) {
          latitude = sampler.centroid.latitude;
          longitude = sampler.centroid.longitude;
          accuracy = sampler.centroid.accuracy;
        } else if (coordMode === 'manual') {
          if (manualLat.trim() === '' || manualLon.trim() === '') {
            throw new Error(
              'Please tap a spot on the satellite map first, or enter coordinates.'
            );
          }
          latitude = Number(manualLat);
          longitude = Number(manualLon);
          accuracy = initialTapCoords?.accuracy ?? 5.0;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            throw new Error('Coordinates must be valid numbers.');
          }
        } else if (gps.position && gps.position.accuracy <= 12) {
          latitude = gps.position.latitude;
          longitude = gps.position.longitude;
          accuracy = gps.position.accuracy;
        } else {
          throw new Error(
            'Use "Capture 5s GPS" outdoors on mobile, or tap the tree spot directly on the satellite map.'
          );
        }

        await onSave({
          plot_client_uuid: activePlot.client_uuid,
          tag_code: tagCode || defaultTag,
          species,
          latitude,
          longitude,
          gps_accuracy_m: accuracy,
          compass_bearing: activeHeading,
          cardinal_dir: activeCardinal,
          girth_cm: Number(girthCm),
          trunk_photo_b64: trunkPhotoB64,
          context_photo_b64: contextPhotoB64,
        });
      }

      onClose();
    } catch (err) {
      setError(err.message || 'Could not save tree.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-emerald-950/50 p-3 backdrop-blur-sm">
      <div className="max-h-[94vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-emerald-900/15 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-emerald-900/10 pb-3">
          <div>
            <h3 className="text-xl font-extrabold text-[#14281d]">
              Mark a Tree on Your Land
            </h3>
            <p className="text-xs text-stone-600">
              {activePlot.name} &bull; Saved directly on your device
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Mark Tree dialog"
            className="flex min-h-12 min-w-12 items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-sm">
          <HardwareStatusStrip gps={gps} compass={compass} compact />

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-bold uppercase tracking-wide text-[#1b4332]">
                Tree Tag Number
              </span>
              <input
                type="text"
                required
                value={tagCode}
                onChange={(e) => setTagCode(e.target.value)}
                className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] px-3 font-mono text-base font-extrabold text-[#1b4332]"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold uppercase tracking-wide text-[#1b4332]">
                Trunk Girth (cm)
              </span>
              <input
                type="number"
                step="0.5"
                min="10"
                required
                value={girthCm}
                onChange={(e) => setGirthCm(e.target.value)}
                className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] px-3 text-base font-bold text-[#14281d]"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-bold uppercase tracking-wide text-[#1b4332]">
              Tree Species
            </span>
            <select
              value={species}
              onChange={(e) => setSpecies(e.target.value)}
              className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] px-3 text-sm font-semibold text-[#14281d]"
            >
              {TIMBER_SPECIES.map((sp) => (
                <option key={sp} value={sp}>
                  {sp}
                </option>
              ))}
            </select>
          </label>

          {/* Tree Location Method */}
          <div className="rounded-2xl border border-emerald-900/15 bg-[#f4f7f2] p-3.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCoordMode('gps')}
                className={`min-h-12 rounded-xl px-3 text-xs font-extrabold transition ${
                  coordMode === 'gps'
                    ? 'bg-[#1b4332] text-white shadow'
                    : 'border border-stone-300 bg-white text-stone-600'
                }`}
              >
                Use Phone GPS (5s)
              </button>
              <button
                type="button"
                onClick={() => setCoordMode('manual')}
                className={`min-h-12 rounded-xl px-3 text-xs font-extrabold transition ${
                  coordMode === 'manual'
                    ? 'bg-amber-500 text-white shadow'
                    : 'border border-stone-300 bg-white text-stone-600'
                }`}
              >
                Map Pin / Coordinates
              </button>
            </div>

            {coordMode === 'gps' ? (
              <div className="mt-3 space-y-2.5">
                <button
                  type="button"
                  onClick={
                    sampler.isCapturing
                      ? sampler.stopCapture
                      : sampler.startCapture
                  }
                  disabled={!gps.isSecureContext}
                  className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-50 ${
                    sampler.isCapturing
                      ? 'bg-amber-500 text-white'
                      : 'bg-[#2d6a4f] text-white hover:bg-[#1b4332]'
                  }`}
                >
                  <LocateFixed className="h-4 w-4" />
                  {sampler.isCapturing
                    ? `Measuring GPS Spot (${sampler.progressPct}%) — Stop`
                    : 'Stand Next to Tree & Capture 5s GPS'}
                </button>

                {(sampler.isCapturing || sampler.samples.length > 0) && (
                  <div className="space-y-1.5">
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-emerald-950/10">
                      <div
                        className="h-full bg-[#2d6a4f] transition-all duration-100"
                        style={{ width: `${sampler.progressPct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between text-xs">
                      <span className="text-stone-600">
                        {sampler.keptCount} accurate readings of{' '}
                        {sampler.samples.length}
                      </span>
                      {sampler.centroid && (
                        <span className="font-mono font-bold text-[#1b4332]">
                          {sampler.centroid.latitude.toFixed(6)},{' '}
                          {sampler.centroid.longitude.toFixed(6)} (&plusmn;
                          {sampler.centroid.accuracy}m)
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {sampler.error && (
                  <p className="text-xs font-semibold text-amber-800">
                    {sampler.error}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[11px] font-bold text-stone-600">
                    Latitude
                  </span>
                  <input
                    type="number"
                    step="0.000001"
                    placeholder="Tap map or type"
                    value={manualLat}
                    onChange={(e) => setManualLat(e.target.value)}
                    className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 font-mono text-xs text-[#14281d]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-bold text-stone-600">
                    Longitude
                  </span>
                  <input
                    type="number"
                    step="0.000001"
                    placeholder="Tap map or type"
                    value={manualLon}
                    onChange={(e) => setManualLon(e.target.value)}
                    className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 font-mono text-xs text-[#14281d]"
                  />
                </label>
                {initialTapCoords && (
                  <p className="col-span-2 flex items-center gap-1 text-[11px] font-bold text-[#1b4332]">
                    <MapPin className="h-3.5 w-3.5 text-amber-600" /> Location
                    picked from satellite map
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Measure from a nearby tree */}
          {existingTrees.length > 0 && (
            <div className="rounded-2xl border border-emerald-900/15 bg-[#f4f7f2] p-3.5">
              <button
                type="button"
                onClick={() => setLinkAnchorTree((prev) => !prev)}
                className={`flex min-h-12 w-full items-center justify-between rounded-xl px-3.5 text-xs font-extrabold transition ${
                  linkAnchorTree
                    ? 'bg-[#1b4332] text-white'
                    : 'border border-stone-300 bg-white text-[#14281d] hover:bg-stone-50'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Anchor className="h-4 w-4 text-amber-500" />
                  Measure From a Nearby Tree (Under Dense Shade)
                </span>
                <span>{linkAnchorTree ? 'ON' : 'OFF'}</span>
              </button>

              {linkAnchorTree && (
                <div className="mt-3 grid gap-2.5 md:grid-cols-3">
                  <label className="block md:col-span-1">
                    <span className="text-[11px] font-bold text-stone-600">
                      Nearby Tree
                    </span>
                    <select
                      value={anchorUuid}
                      onChange={(e) => setAnchorUuid(e.target.value)}
                      className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-2.5 text-xs font-semibold text-[#14281d]"
                    >
                      {existingTrees.map((t) => (
                        <option key={t.client_uuid} value={t.client_uuid}>
                          {t.tag_code} &mdash; {t.species}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-stone-600">
                      Steps Away
                    </span>
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={relativeSteps}
                      onChange={(e) => setRelativeSteps(e.target.value)}
                      className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold text-[#14281d]"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-stone-600">
                      Direction (&deg;)
                    </span>
                    <div className="mt-1 flex gap-1.5">
                      <input
                        type="number"
                        min="0"
                        max="359"
                        value={relativeBearing}
                        onChange={(e) => setRelativeBearing(e.target.value)}
                        className="min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 font-mono text-sm font-bold text-[#1b4332]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRelativeBearing(String(compass.heading))
                        }
                        title="Use current compass angle"
                        className="min-h-12 rounded-xl border border-stone-300 bg-white px-2.5 text-[#1b4332] hover:bg-emerald-50"
                      >
                        <Crosshair className="h-4 w-4" />
                      </button>
                    </div>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Optional Photos */}
          <div className="space-y-2.5 rounded-2xl border border-emerald-900/15 bg-[#f4f7f2] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#1b4332]">
                <Compass className="h-4 w-4 text-amber-600" />
                Facing Direction: {activeHeading}&deg; {activeCardinal}
              </span>
              {!compass.hasLiveMagnetometer && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-stone-600">
                    Direction:
                  </span>
                  <input
                    type="range"
                    min="0"
                    max="359"
                    value={compass.manualHeading}
                    onChange={(e) => {
                      setCapturedHeading(null);
                      compass.setManualHeading(Number(e.target.value));
                    }}
                    className="compass-slider w-28"
                  />
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex min-h-12 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-emerald-900/20 bg-white p-3 text-center transition hover:border-[#2d6a4f]">
                {trunkPhotoB64 ? (
                  <>
                    <img
                      src={trunkPhotoB64}
                      alt="Trunk preview"
                      className="mb-2 h-24 w-full rounded-xl object-cover"
                    />
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#1b4332]">
                      <Check className="h-4 w-4 text-emerald-600" /> Trunk Photo
                      Saved
                    </span>
                  </>
                ) : (
                  <>
                    <Camera className="mb-1.5 h-6 w-6 text-amber-600" />
                    <span className="text-xs font-extrabold text-[#14281d]">
                      Photo 1: Tree Trunk
                    </span>
                    <span className="text-[11px] text-stone-500">
                      Close-up of bark &amp; tag
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleTrunkPhoto}
                  className="hidden"
                />
              </label>

              <label className="flex min-h-12 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-emerald-900/20 bg-white p-3 text-center transition hover:border-[#2d6a4f]">
                {contextPhotoB64 ? (
                  <>
                    <img
                      src={contextPhotoB64}
                      alt="Full view preview"
                      className="mb-2 h-24 w-full rounded-xl object-cover"
                    />
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#1b4332]">
                      <Check className="h-4 w-4 text-emerald-600" /> Full View
                      ({activeHeading}&deg; {activeCardinal})
                    </span>
                  </>
                ) : (
                  <>
                    <Camera className="mb-1.5 h-6 w-6 text-[#2d6a4f]" />
                    <span className="text-xs font-extrabold text-[#14281d]">
                      Photo 2: Full Tree View
                    </span>
                    <span className="text-[11px] text-stone-500">
                      Shows surroundings ({compass.heading}&deg;{' '}
                      {compass.cardinalDir})
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleContextPhoto}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-12 rounded-xl border border-stone-300 bg-white px-5 text-sm font-bold text-stone-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-12 rounded-xl bg-[#1b4332] px-6 text-sm font-extrabold text-white shadow hover:bg-[#23533d] disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Tree'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
