import { expect, it } from 'vitest';
import { qrContentText } from './serverValues';

it('reads a VietQR bank transfer code as bank and account', () => {
  const vietQr =
    '00020101021138540010A00000072701240006970422011005829551870208QRIBFTTA53037045802VN6304cda0';
  expect(qrContentText(vietQr)).toBe('Mã QR chuyển khoản · MB Bank · STK 0582955187');
});

it('keeps any other QR content as scanned', () => {
  expect(qrContentText('https://visionaid.net')).toBe('https://visionaid.net');
  expect(qrContentText(null)).toBe('');
});
