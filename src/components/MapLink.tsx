import { t } from '../i18n';
import { MapPin } from 'lucide-react';

/**
 * A recorded point as people use it: a link that opens the place on a map, instead of raw
 * latitude/longitude numbers. Renders `fallback` when there is no point.
 */
export function MapLink({
  latitude,
  longitude,
  fallback = t('Chưa có vị trí'),
}: {
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  fallback?: string;
}) {
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined)
    return <>{fallback}</>;
  return (
    <a
      className="map-link"
      href={`https://www.google.com/maps?q=${latitude},${longitude}`}
      target="_blank"
      rel="noreferrer noopener"
    >
      <MapPin size={14} aria-hidden="true" />
      {t('Xem trên bản đồ')}
    </a>
  );
}
