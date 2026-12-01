import { t } from '../../i18n';
import { ServiceError, type VisionService } from '../contracts';
import { runtime } from '../../configs/runtime';
import { createApiAuth } from './auth';
import { disablePush } from '../notifications/push';
import { sessionEnded } from '../sessionLifecycle';
const auth = createApiAuth(
  runtime.apiBaseUrl,
  typeof sessionStorage === 'undefined' ? undefined : sessionStorage,
  fetch,
  (expired) => {
    sessionEnded(expired);
    void disablePush().catch(() => {});
  },
);
// The token client is a per-tab singleton. Hot-swapping this module in dev would leave two
// clients rotating the same refresh token, and the server revokes the session on reuse.
// Reload the page instead.
import.meta.hot?.accept(() => window.location.reload());
export const apiGet = auth.get;
export const apiBlob = auth.blob;
export const apiWrite = auth.write;
export const apiAccessToken = auth.accessToken;
export const apiDeviceId = auth.deviceId;
const unavailable = async (): Promise<never> => {
  throw new ServiceError(
    t(
      'Chức năng này chưa sẵn sàng. Hiện hỗ trợ đăng ký, đăng nhập, hồ sơ, đổi mật khẩu và đăng xuất.',
    ),
    501,
  );
};
/** Stages 1–3b implement auth, registration and profile. All later-stage operations fail closed. */
export const apiService: VisionService = {
  mode: 'api',
  session: auth.session,
  login: auth.login,
  register: auth.register,
  resendVerification: auth.resendVerification,
  verifyEmail: auth.verifyEmail,
  setPassword: auth.setPassword,
  logout: auth.logout,
  logoutAll: auth.logoutAll,
  recover: auth.recover,
  resetPassword: auth.resetPassword,
  changePassword: auth.changePassword,
  profile: auth.profile,
  snapshot: unavailable,
  execute: unavailable,
  resetDemo: unavailable,
  demoAccounts: async () => [],
  addSecondary: unavailable,
  generateLink: unavailable,
  acceptLink: unavailable,
  resetAccountPassword: unavailable,
};
