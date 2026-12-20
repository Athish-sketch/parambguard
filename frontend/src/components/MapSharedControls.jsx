import React, { useState } from 'react';
import { TileLayer } from 'react-leaflet';
import { Loader2, Search } from 'lucide-react';
import { searchPlaceByName } from '../utils/geocoding';

/**
 * Renders Esri Satellite + transparent road & place labels (Hybrid), or OpenStreetMap street tiles.
 */
export function HybridTileLayers({ mode = 'satellite' }) {
  if (mode === 'street') {
    return (
      <TileLayer
        attribution="&copy; OpenStreetMap contributors"
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
    );
  }

  return (
    <>
      <TileLayer
        attribution="Tiles &copy; Esri"
        url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        maxZoom={19}
      />
      <TileLayer
        url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"
        maxZoom={19}
        opacity={0.85}
      />
      <TileLayer
        url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
        maxZoom={19}
      />
    </>
  );
}

/**
 * Search village, town, or landmark via OpenStreetMap Nominatim and jump the map there.
 */
export function PlaceSearchBar({ onSelectLocation, placeholder }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    setSearchError('');
    try {
      const found = await searchPlaceByName(query);
      setResults(found);
      if (found.length === 0) {
        setSearchError('No matching place found. Try a nearby town name.');
      }
    } catch {
      setSearchError('Search unavailable offline.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="relative">
      <div className="flex gap-1.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2d6a4f]" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (searchError) setSearchError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearch();
              }
            }}
            placeholder={
              placeholder || 'Search village, town, or road (e.g. Vengola, Kerala)'
            }
            className="min-h-11 w-full rounded-xl border border-stone-300 bg-white pl-9 pr-3 text-xs font-semibold text-[#14281d] focus:border-[#2d6a4f] focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleSearch}
          disabled={searching || query.trim().length < 2}
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#1b4332] px-3.5 text-xs font-bold text-white hover:bg-[#23533d] disabled:opacity-45"
        >
          {searching ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            'Find'
          )}
        </button>
      </div>

      {searchError && (
        <p className="mt-1 text-[11px] font-semibold text-amber-800">
          {searchError}
        </p>
      )}

      {results.length > 0 && (
        <ul className="absolute left-0 right-0 top-12 z-[1100] max-h-48 overflow-y-auto rounded-2xl border border-emerald-900/15 bg-white p-1.5 shadow-xl">
          {results.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  onSelectLocation({
                    latitude: item.latitude,
                    longitude: item.longitude,
                    label: item.displayName,
                  });
                  setResults([]);
                }}
                className="w-full rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#14281d] hover:bg-[#f4f7f2]"
              >
                {item.displayName}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
