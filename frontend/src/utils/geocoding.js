/**
 * Free OpenStreetMap Nominatim place/village search helper for locating land plots.
 */

export async function searchPlaceByName(query) {
  const cleaned = String(query || '').trim();
  if (cleaned.length < 2) {
    return [];
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(
      cleaned
    )}`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error('Place search is unavailable right now.');
    }
    const results = await response.json();
    return (Array.isArray(results) ? results : []).map((item) => ({
      id: String(item.place_id),
      displayName: item.display_name,
      latitude: Number(item.lat),
      longitude: Number(item.lon),
    }));
  } finally {
    clearTimeout(timer);
  }
}
