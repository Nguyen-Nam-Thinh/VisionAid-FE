import { runtime } from '../../configs/runtime';
import { t } from '../../i18n';

/**
 * An address to read out on the phone: no 5-digit postcode ("71000"), and Mapbox's stray
 * Malay "Jalan" (street) shown as "Đường".
 */
function readable(name: string) {
  return name
    .trim()
    .replace(/^Jalan\s+/i, t('Đường') + ' ')
    .replace(/,\s*\d{5,6}(?=,|$)/g, '');
}

/**
 * Street address of a point, in Vietnamese, from Mapbox (the map provider the Web already uses).
 * Returns '' when there is no token, no match or the lookup fails: callers fall back to other
 * text and never block on it.
 */
export async function reverseGeocode(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  if (!runtime.mapboxToken || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return '';
  const url =
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${longitude},${latitude}.json?` +
    new URLSearchParams({
      access_token: runtime.mapboxToken,
      language: 'vi',
      types: 'address,poi,neighborhood,locality,place',
      limit: '1',
    });
  try {
    const response = await fetcher(url, { signal });
    if (!response.ok) return '';
    const data = (await response.json()) as { features?: { place_name?: string }[] };
    return readable(data.features?.[0]?.place_name ?? '');
  } catch {
    return '';
  }
}
