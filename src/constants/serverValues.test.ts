import { expect, it } from 'vitest';
import { activityErrorText, packageName, packageTitle, qrContentText } from './serverValues';

it('reads a VietQR bank transfer code as bank and account', () => {
  const vietQr =
    '00020101021138540010A00000072701240006970422011005829551870208QRIBFTTA53037045802VN6304cda0';
  expect(qrContentText(vietQr)).toBe('Mã QR chuyển khoản · MB Bank · STK 0582955187');
});

it('keeps any other QR content as scanned', () => {
  expect(qrContentText('https://visionaid.net')).toBe('https://visionaid.net');
  expect(qrContentText(null)).toBe('');
});

it('says activity log reasons in plain words, never as a code', () => {
  expect(activityErrorText('Vision assist: NumbersUnchecked')).toBe(
    'Các con số trong câu trả lời chưa được kiểm tra lại.',
  );
  expect(activityErrorText('Vision assist: SomethingNew')).toBe(
    'AI chưa trả lời được yêu cầu này.',
  );
});

it('shows the built-in plans in Vietnamese and keeps names an admin typed', () => {
  expect(packageTitle('Personal')).toBe('Gói Gia đình');
  expect(packageName('Business')).toBe('Trung tâm');
  expect(packageTitle('Cá nhân năm')).toBe('Cá nhân năm');
});
