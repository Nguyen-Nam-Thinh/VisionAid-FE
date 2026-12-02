import { expect, it } from 'vitest';
import { errorText } from './serverMessages';
import { ServiceError } from '../contracts';

it('shows our own messages but never ids or library internals', () => {
  const fallback = 'Không thực hiện được.';
  expect(errorText(new ServiceError('Kho đã hết suất sử dụng.', 422), fallback)).toBe(
    'Kho đã hết suất sử dụng.',
  );
  // Messages the Web writes itself, in either language.
  expect(errorText(new Error('Mật khẩu nhập lại không khớp.'), fallback)).toBe(
    'Mật khẩu nhập lại không khớp.',
  );
  expect(errorText(new Error('The passwords do not match.'), fallback)).toBe(
    'The passwords do not match.',
  );
  // SignalR hub errors carry English and the session id.
  expect(
    errorText(
      new Error(
        "An unexpected error occurred invoking 'Answer' on the server. HubException: WebRTC session '01900000-0000-7000-8000-000000000001' not found.",
      ),
      fallback,
    ),
  ).toBe(fallback);
  expect(
    errorText(new TypeError("Cannot read properties of undefined (reading 'id')"), fallback),
  ).toBe(fallback);
  expect(errorText('oops', fallback)).toBe(fallback);
  expect(errorText(new Error(''), fallback)).toBe(fallback);
});
