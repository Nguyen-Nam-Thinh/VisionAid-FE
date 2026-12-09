import { t } from '../../i18n';
import { errorText } from '../http/serverMessages';
import { fieldError } from './validation';
import { normalizePhone } from './phone';
import { z } from 'zod';
import { ServiceError } from '../contracts';
import { request, REQUEST_TIMEOUT, NETWORK_ERROR } from '../http/client';
import type { Person } from '../../models/domain';

const tokensSchema = z.object({ accessToken: z.string().min(1), refreshToken: z.string().min(1) });
const profileSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  fullName: z.string(),
  phoneNumber: z.string().nullable().optional(),
  role: z.enum(['Caregiver', 'CenterAdmin', 'Admin', 'VisuallyImpaired']),
  organizationId: z.string().uuid().nullable(),
  isActive: z.boolean(),
  avatarUrl: z.string().nullable().optional(),
  licenseStatus: z.string().nullable().optional(),
  licenseExpiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
});
type Tokens = z.infer<typeof tokensSchema>;
export interface AuthStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export const authSessionKey = 'visionaid.api.session.v1';
const deviceKey = 'visionaid.api.device.v1';

// This is a per-tab test-session policy, not a persistent login or HttpOnly cookie.
/** Waits before trying a read again; one and then three seconds. */
const RETRY_DELAYS_MS = [1000, 3000];
const sleep = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });
/** A gateway hiccup or a dropped connection, worth one more try; never a timeout or a 4xx. */
function transient(error: unknown) {
  if (error instanceof ServiceError) return [502, 503, 504].includes(error.status);
  if (error instanceof DOMException) return false;
  return true;
}
function mapTransportError(error: unknown) {
  if (error instanceof ServiceError) return error;
  if (error instanceof DOMException && error.name === 'TimeoutError')
    return new ServiceError(
      t('Máy chủ phản hồi quá thời gian chờ. Kiểm tra mạng rồi thử lại.'),
      504,
      {},
      REQUEST_TIMEOUT,
    );
  return new ServiceError(
    t('Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ Web.'),
    503,
    {},
    NETWORK_ERROR,
  );
}
export function createApiAuth(
  baseUrl: string,
  storage?: AuthStorage,
  transport: typeof fetch = fetch,
  onSessionEnd: (expired: boolean) => void = () => {},
) {
  let tokens: Tokens | null = null;
  let deviceId = '';
  let generation = 0;
  let refreshFlight: Promise<void> | null = null;
  let sessionFlight: Promise<Person | null> | null = null;
  try {
    deviceId = storage?.getItem(deviceKey) || crypto.randomUUID();
    const raw = storage?.getItem(authSessionKey);
    if (raw) tokens = tokensSchema.parse(JSON.parse(raw));
  } catch {
    tokens = null;
  }
  if (!deviceId) deviceId = crypto.randomUUID();

  // Storage is the source of truth: a second client instance (dev hot reload) may have logged in
  // or rotated the refresh token. Adopt the stored pair so this instance never sends a stale one.
  function sync() {
    try {
      const raw = storage?.getItem(authSessionKey);
      if (!raw) return;
      const stored = tokensSchema.parse(JSON.parse(raw));
      if (
        stored.accessToken !== tokens?.accessToken ||
        stored.refreshToken !== tokens?.refreshToken
      )
        tokens = stored;
    } catch {
      /* Unreadable storage: keep the memory session. */
    }
  }
  // expired: the server rejected the tokens (deactivated account, revoked refresh), not a user logout.
  function clear(expired = false) {
    onSessionEnd(expired);
    generation++;
    tokens = null;
    try {
      storage?.removeItem(authSessionKey);
    } catch {
      /* Memory session is still cleared. */
    }
  }
  function save(value: unknown) {
    const parsed = tokensSchema.safeParse(value);
    if (!parsed.success) throw new ServiceError(t('Phản hồi phiên đăng nhập không hợp lệ.'), 502);
    try {
      storage?.setItem(deviceKey, deviceId);
      storage?.setItem(authSessionKey, JSON.stringify(parsed.data));
    } catch {
      clear();
      throw new ServiceError(
        t('Không thể lưu phiên. Cho phép bộ nhớ trình duyệt rồi đăng nhập lại.'),
        507,
      );
    }
    tokens = parsed.data;
  }
  async function call(
    path: string,
    init: RequestInit = {},
    responseType: 'json' | 'blob' = 'json',
  ) {
    if (!baseUrl)
      throw new ServiceError(
        t('Web chưa được cấu hình địa chỉ máy chủ. Hãy liên hệ quản trị hệ thống.'),
        501,
      );
    let response: unknown;
    // Reads survive a short server hiccup (BE restarting, gateway 502/503/504, a dropped
    // connection): try again twice before showing the red error. Writes are never repeated, so
    // a save or an emergency action can't run twice.
    const read = !init.method || init.method.toUpperCase() === 'GET';
    const attempt = () =>
      request<unknown>(
        baseUrl.replace(/\/$/, '') + path,
        {
          ...init,
          signal: init.signal ?? AbortSignal.timeout(15000),
        },
        transport,
        responseType,
      );
    try {
      response = await attempt();
    } catch (first) {
      let error = first;
      if (read)
        for (const delay of RETRY_DELAYS_MS) {
          if (!transient(error) || init.signal?.aborted) break;
          await sleep(delay, init.signal);
          try {
            response = await attempt();
            error = undefined;
            break;
          } catch (next) {
            error = next;
          }
        }
      if (error !== undefined) throw mapTransportError(error);
    }
    if (response === undefined) return undefined;
    if (responseType === 'blob') return response;
    const envelope = z
      .object({
        success: z.boolean(),
        data: z.unknown().optional(),
        message: z.string().optional(),
        errors: z.array(z.string()).optional(),
      })
      .safeParse(response);
    if (!envelope.success) throw new ServiceError(t('Phản hồi máy chủ không đúng định dạng.'), 502);
    if (!envelope.data.success)
      throw new ServiceError(
        envelope.data.errors?.join(' ') || envelope.data.message || t('Yêu cầu không thành công.'),
        422,
      );
    return envelope.data.data;
  }
  const json = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  function expiresSoon() {
    try {
      const payload = JSON.parse(
        atob(tokens!.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
      ) as { exp?: number };
      // BE expiresAt describes the refresh token, so inspect JWT exp instead.
      return typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now() + 30000;
    } catch {
      return true;
    }
  }
  async function refresh() {
    if (refreshFlight) return refreshFlight;
    sync();
    if (!tokens) throw new ServiceError(t('Phiên đã kết thúc. Vui lòng đăng nhập lại.'), 401);
    const epoch = generation;
    const token = tokens.refreshToken;
    refreshFlight = (async () => {
      try {
        const result = await call(
          '/api/auth/refresh',
          json({ refreshToken: token, clientDeviceId: deviceId }),
        );
        if (generation !== epoch) throw new ServiceError(t('Phiên đã kết thúc.'), 401);
        save(result);
      } catch (error) {
        // A lost refresh response may already have rotated the token. Never replay it.
        if (generation === epoch) clear(true);
        // BE answers a revoked/expired refresh token with 403; this is an ended session, not missing permission.
        if (error instanceof ServiceError && (error.status === 401 || error.status === 403))
          throw new ServiceError(
            t('Phiên đăng nhập đã hết hạn hoặc đã bị đăng xuất. Vui lòng đăng nhập lại.'),
            401,
          );
        throw error;
      } finally {
        refreshFlight = null;
      }
    })();
    return refreshFlight;
  }
  async function authorized(
    path: string,
    init: RequestInit = {},
    retry401 = true,
    responseType: 'json' | 'blob' = 'json',
  ) {
    sync();
    if (!tokens) throw new ServiceError(t('Vui lòng đăng nhập.'), 401);
    const epoch = generation;
    if (expiresSoon()) await refresh();
    const usedToken = tokens?.accessToken;
    const send = async () => {
      if (generation !== epoch) throw new ServiceError(t('Phiên đã kết thúc.'), 401);
      const result = await call(
        path,
        {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init.headers).entries()),
            Authorization: `Bearer ${tokens?.accessToken}`,
          },
        },
        responseType,
      );
      if (generation !== epoch) throw new ServiceError(t('Phiên đã kết thúc.'), 401);
      return result;
    };
    try {
      return await send();
    } catch (error) {
      if (
        !retry401 ||
        !(error instanceof ServiceError) ||
        error.status !== 401 ||
        generation !== epoch
      )
        throw error;
      if (tokens?.accessToken === usedToken) await refresh();
      try {
        return await send();
      } catch (retryError) {
        if (retryError instanceof ServiceError && [401, 403].includes(retryError.status))
          clear(true);
        throw retryError;
      }
    }
  }
  function mapProfile(value: unknown): Person {
    const parsed = profileSchema.safeParse(value);
    if (!parsed.success)
      throw new ServiceError(
        t('Hồ sơ từ máy chủ không hợp lệ hoặc vai trò chưa được hỗ trợ.'),
        502,
      );
    const p = parsed.data;
    if (!p.isActive || p.role === 'VisuallyImpaired')
      throw new ServiceError(t('Tài khoản này không được truy cập trang quản lý trên web.'), 403);
    return {
      id: p.id,
      name: p.fullName,
      email: p.email,
      phone: p.phoneNumber ?? '',
      role: p.role,
      orgId: p.organizationId ?? '',
      active: p.isActive,
      avatar: p.avatarUrl ?? undefined,
      licenseStatus: p.licenseStatus,
      licenseExpiresAt: p.licenseExpiresAt,
    };
  }
  async function profile(): Promise<Person> {
    return mapProfile(await authorized('/api/users/me'));
  }
  async function authenticate(path: string, credentials: Record<string, string>) {
    clear();
    const epoch = generation;
    const result = await call(
      path,
      json({
        ...credentials,
        device: {
          clientDeviceId: deviceId,
          deviceType: 'Web',
          deviceModel: 'VisionAid Web',
          appVersion: '0.1.0',
        },
      }),
    );
    if (generation !== epoch) throw new ServiceError(t('Yêu cầu đăng nhập đã bị hủy.'), 401);
    try {
      save(result);
      return await profile();
    } catch (error) {
      if (generation === epoch) clear();
      throw error;
    }
  }
  const strongPassword = (value: string) =>
    value.length >= 8 &&
    value.length <= 100 &&
    /[A-Z]/.test(value) &&
    /[a-z]/.test(value) &&
    /[0-9]/.test(value) &&
    /[^a-zA-Z0-9]/.test(value);
  /** Email and token from a verification or invitation link (`?token=…&email=…`). */
  const linkInput = (email: string, token: string) => {
    email = email.trim();
    token = token.trim();
    if (!z.string().email().max(255).safeParse(email).success || !token || token.length > 200)
      throw new ServiceError(
        t('Liên kết trong email không đầy đủ. Hãy mở lại liên kết hoặc yêu cầu gửi lại email.'),
        400,
        {},
        'EMAIL_TOKEN_INVALID',
      );
    return { email, token };
  };
  return {
    deviceId: () => deviceId,
    get: (path: string, signal?: AbortSignal) => authorized(path, { signal }),
    blob: (path: string, signal?: AbortSignal) =>
      authorized(path, { signal, cache: 'no-store' }, true, 'blob'),
    write: (path: string, init: RequestInit) => authorized(path, init, false),
    async accessToken() {
      sync();
      if (!tokens) throw new ServiceError(t('Vui lòng đăng nhập.'), 401);
      const epoch = generation;
      if (expiresSoon()) await refresh();
      if (!tokens || generation !== epoch) throw new ServiceError(t('Phiên đã kết thúc.'), 401);
      return tokens.accessToken;
    },
    async recover(email: string) {
      email = email.trim();
      if (!z.string().email().max(255).safeParse(email).success)
        throw fieldError('email', t('Email chưa đúng, ví dụ ten@gmail.com.'));
      await call('/api/auth/forgot-password', json({ email }));
      return t(
        'Nếu email này đã đăng ký, bạn sẽ nhận được liên kết đặt lại mật khẩu. Kiểm tra hộp thư và thư rác; liên kết có hiệu lực 15 phút.',
      );
    },
    async resetPassword(email: string, code: string, newPassword: string) {
      email = email.trim();
      let token = code.trim();
      if (!z.string().email().safeParse(email).success)
        throw new ServiceError(t('Email không hợp lệ.'), 400);
      if (token.includes('://')) {
        let link: URL;
        try {
          link = new URL(token);
        } catch {
          throw new ServiceError(t('Liên kết khôi phục không hợp lệ.'), 400);
        }
        const resetLink =
          (link.protocol === 'visionaid:' && link.hostname === 'reset-password') ||
          (link.protocol === 'https:' &&
            ['visionaid.net', 'www.visionaid.net'].includes(link.hostname) &&
            ['/reset-password', '/auth/reset'].includes(link.pathname));
        if (
          !resetLink ||
          link.searchParams.get('email') !== email ||
          !link.searchParams.get('token')
        )
          throw new ServiceError(
            t('Liên kết không hợp lệ hoặc email không khớp với liên kết.'),
            400,
          );
        token = link.searchParams.get('token')!;
      }
      if (!token) throw fieldError('code', t('Vui lòng nhập mã hoặc liên kết trong email.'));
      if (
        newPassword.length < 8 ||
        newPassword.length > 100 ||
        !/[A-Z]/.test(newPassword) ||
        !/[a-z]/.test(newPassword) ||
        !/[0-9]/.test(newPassword) ||
        !/[^a-zA-Z0-9]/.test(newPassword)
      )
        throw fieldError(
          'password',
          t('Mật khẩu cần 8–100 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.'),
        );
      try {
        await call('/api/auth/reset-password', json({ email, token, newPassword }));
      } catch (error) {
        if (error instanceof ServiceError && error.status === 403)
          throw new ServiceError(
            t('Mã không hợp lệ, đã dùng hoặc hết hạn. Hãy yêu cầu email khôi phục mới.'),
            403,
          );
        throw error;
      }
      clear();
    },
    async profile(values: Pick<Person, 'name' | 'phone' | 'avatar'>) {
      const fullName = values.name.trim();
      const phoneNumber = normalizePhone(values.phone);
      if (fullName.length < 2 || fullName.length > 200)
        throw fieldError('name', t('Họ và tên cần từ 2 đến 200 ký tự.'));
      if (phoneNumber && !/^0[35789][0-9]{8}$/.test(phoneNumber))
        throw fieldError(
          'phone',
          t('Nhập số di động Việt Nam 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.'),
        );
      return mapProfile(
        await authorized('/api/users/me', {
          ...json({ fullName, phoneNumber }),
          method: 'PUT',
        }),
      );
    },
    async changePassword(currentPassword: string, newPassword: string) {
      if (
        newPassword.length < 8 ||
        newPassword.length > 100 ||
        !/[A-Z]/.test(newPassword) ||
        !/[a-z]/.test(newPassword) ||
        !/[0-9]/.test(newPassword) ||
        !/[^a-zA-Z0-9]/.test(newPassword) ||
        currentPassword === newPassword
      )
        throw new ServiceError(
          t(
            'Mật khẩu mới cần 8–100 ký tự, có chữ hoa, chữ thường, số, ký tự đặc biệt và khác mật khẩu cũ.',
          ),
          400,
        );
      try {
        await authorized('/api/auth/change-password', json({ currentPassword, newPassword }));
      } catch (error) {
        // BE now answers 422 "Current password is incorrect." (older deploys: 403, which the shared
        // transport turns into "no permission"). Either way show the Vietnamese field message.
        if (
          error instanceof ServiceError &&
          (error.code === 'WRONG_CURRENT_PASSWORD' ||
            error.status === 403 ||
            (error.status === 422 && /current password|mật khẩu hiện tại/i.test(error.message)))
        )
          throw new ServiceError(t('Mật khẩu hiện tại không đúng.'), error.status, {
            current: t('Mật khẩu hiện tại không đúng.'),
          });
        throw error;
      }
      clear();
    },
    login(email: string, password: string) {
      return authenticate('/api/auth/login', { email: email.trim(), password });
    },
    async register(name: string, email: string, password: string) {
      if (name.trim().length < 2 || name.trim().length > 200)
        throw fieldError('name', t('Họ và tên cần từ 2 đến 200 ký tự.'));
      if (!z.string().email().max(255).safeParse(email.trim()).success)
        throw fieldError('email', t('Email chưa đúng, ví dụ ten@gmail.com.'));
      if (
        password.length < 8 ||
        password.length > 100 ||
        !/[A-Z]/.test(password) ||
        !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[^a-zA-Z0-9]/.test(password)
      )
        throw fieldError(
          'password',
          t('Mật khẩu cần 8–100 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.'),
        );
      // BR-70: registration no longer signs in; the address is verified from the emailed link first.
      // An older BE that still answers with tokens signs in as before.
      let result: unknown;
      try {
        clear();
        result = await call(
          '/api/auth/register',
          json({ fullName: name.trim(), email: email.trim(), password }),
        );
      } catch (error) {
        if (error instanceof ServiceError && [400, 409].includes(error.status)) throw error;
        throw new ServiceError(
          errorText(error, t('Không thể hoàn tất đăng ký.')) +
            t(
              ' Nếu tài khoản đã được tạo, hãy kiểm tra email xác thực; không gửi lại đăng ký liên tục.',
            ),
          error instanceof ServiceError ? error.status : 503,
          error instanceof ServiceError ? error.fields : {},
          error instanceof ServiceError ? error.code : undefined,
        );
      }
      if (!tokensSchema.safeParse(result).success) return null;
      try {
        save(result);
        return await profile();
      } catch (error) {
        clear();
        throw new ServiceError(
          errorText(error, t('Không thể hoàn tất đăng ký.')) +
            t(' Tài khoản đã được tạo, hãy thử đăng nhập; không gửi lại đăng ký.'),
          error instanceof ServiceError ? error.status : 503,
        );
      }
    },
    /** A new verification (self-registered) or invitation link; the answer never says if the address exists. */
    async resendVerification(email: string) {
      email = email.trim();
      if (!z.string().email().max(255).safeParse(email).success)
        throw fieldError('email', t('Email chưa đúng, ví dụ ten@gmail.com.'));
      await call('/api/auth/resend-verification', json({ email }));
      return t(
        'Nếu tài khoản này chưa được xác thực, email mới đã được gửi tới {email}. Kiểm tra cả thư rác; liên kết cũ không còn dùng được và mỗi phút chỉ gửi được một email.',
        { email },
      );
    },
    /** Opens the verification link; nothing is typed and no session is opened (BE 2263aae). */
    async verifyEmail(email: string, token: string) {
      await call('/api/auth/verify-email', json(linkInput(email, token)));
    },
    /** Invitation link: the invited person sets their first password, which activates the account. */
    async setPassword(email: string, token: string, newPassword: string) {
      const link = linkInput(email, token);
      if (!strongPassword(newPassword))
        throw fieldError(
          'password',
          t('Mật khẩu cần 8–100 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.'),
        );
      await call('/api/auth/set-password', json({ ...link, newPassword }));
    },
    async logoutAll() {
      try {
        await authorized('/api/auth/logout-all', { method: 'POST' });
      } finally {
        clear();
      }
    },
    async session(): Promise<Person | null> {
      if (!tokens) return null;
      if (sessionFlight) return sessionFlight;
      const epoch = generation;
      sessionFlight = (async () => {
        try {
          const person = await profile();
          if (epoch !== generation) return null;
          return person;
        } catch (error) {
          if (
            epoch === generation &&
            error instanceof ServiceError &&
            [401, 403].includes(error.status)
          )
            clear(true);
          throw error;
        } finally {
          sessionFlight = null;
        }
      })();
      return sessionFlight;
    },
    async logout() {
      try {
        if (tokens) await authorized('/api/auth/logout', json({ clientDeviceId: deviceId }));
      } finally {
        clear();
      }
    },
  };
}
