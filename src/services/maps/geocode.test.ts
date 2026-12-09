import { expect, it, vi } from 'vitest';

vi.mock('../../configs/runtime', () => ({ runtime: { mapboxToken: 'pk.test' } }));
const { reverseGeocode } = await import('./geocode');

it('reads the street address of the alert point in Vietnamese, lng before lat', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ features: [{ place_name: 'Hẻm 306, Long Trường, Thành phố Hồ Chí Minh' }] }),
  );
  expect(await reverseGeocode(10.79, 106.81, undefined, fetcher)).toBe(
    'Hẻm 306, Long Trường, Thành phố Hồ Chí Minh',
  );
  const url = String(fetcher.mock.calls[0][0]);
  expect(url).toContain('/mapbox.places/106.81,10.79.json');
  expect(url).toContain('language=vi');
});

it('drops the postcode and the stray "Jalan" so the address reads well aloud', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({
      features: [
        {
          place_name:
            'Jalan Le Thanh Ton, Bến Nghé, 71000, Sài Gòn, Thành phố Hồ Chí Minh, Việt Nam',
        },
      ],
    }),
  );
  expect(await reverseGeocode(10.77, 106.7, undefined, fetcher)).toBe(
    'Đường Le Thanh Ton, Bến Nghé, Sài Gòn, Thành phố Hồ Chí Minh, Việt Nam',
  );
});

it('falls back to an empty address when Mapbox fails or finds nothing', async () => {
  const empty = vi.fn(async () => Response.json({ features: [] }));
  expect(await reverseGeocode(10, 106, undefined, empty as typeof fetch)).toBe('');
  const down = vi.fn(async () => {
    throw new Error('offline');
  });
  expect(await reverseGeocode(10, 106, undefined, down as typeof fetch)).toBe('');
});
