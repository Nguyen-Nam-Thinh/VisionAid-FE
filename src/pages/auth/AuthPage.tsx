import { t } from '../../i18n';
import { inviteResumeTarget } from '../../services/api/invitations';
import { LanguageSwitch } from '../../components/LanguageSwitch';
import { ThemeSwitch } from '../../components/ThemeSwitch';
import { useState } from 'react';
import {
  Link,
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
  useLocation,
} from 'react-router-dom';
import { paymentResumeTarget } from '../../services/api/payments';
import { ShieldCheck, ArrowUpRight } from 'lucide-react';
import { Form, type FieldSpec } from '../../components/Form';
import { useAuth, useDemoAccounts, useSession } from '../../hooks/useService';
import { roles } from '../../constants/labels';
import { useUI } from '../../stores/ui';
import { ResendEmailButton } from '../../components/EmailVerification';
import { ServiceError } from '../../services/contracts';

/** Screens opened from a link in an email; they work with or without a session. */
const emailLinkActions = ['reset', 'verify', 'set-password'];
export function AuthPage({ action: fixedAction }: { action?: string } = {}) {
  const location = useLocation();
  const returnTo =
    paymentResumeTarget((location.state as { returnTo?: unknown } | null)?.returnTo) ??
    inviteResumeTarget((location.state as { returnTo?: unknown } | null)?.returnTo) ??
    '/dashboard';
  const { action: routeAction = 'login' } = useParams();
  const action = fixedAction ?? routeAction;
  const [search] = useSearchParams();
  const resetEmail = action === 'reset' ? (search.get('email') ?? '') : '';
  const resetToken = action === 'reset' ? (search.get('token') ?? '') : '';
  // BR-70: /verify-email and /set-password carry the address and a single-use token.
  const linkEmail = ['verify', 'set-password'].includes(action) ? (search.get('email') ?? '') : '';
  const linkToken = ['verify', 'set-password'].includes(action) ? (search.get('token') ?? '') : '';
  const validEmailLink = !!linkToken && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(linkEmail);
  const sentTo = String((location.state as { email?: unknown } | null)?.email ?? '');
  const auth = useAuth();
  const session = useSession();
  const user = session.data;
  const { notice } = useUI();
  const { data: accounts = [] } = useDemoAccounts();
  const nav = useNavigate();
  const [email, setEmail] = useState(auth.mode === 'mock' ? 'caregiver@demo.vn' : '');
  const [message, setMessage] = useState('');
  // Sign-in refused because the address is not verified yet: offer a new verification email.
  const [unverified, setUnverified] = useState('');
  // The emailed link is wrong, used or expired: offer a new one.
  const [linkExpired, setLinkExpired] = useState(false);
  const emailReset = auth.mode === 'api' && action === 'reset';
  const validResetLink = !!resetToken && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetEmail);
  if (user && !emailLinkActions.includes(action)) return <Navigate to={returnTo} replace />;
  const titles: Record<string, string> = {
    login: t('Chào mừng trở lại.'),
    register: t('Tạo tài khoản'),
    recover: t('Khôi phục mật khẩu'),
    reset: t('Đặt mật khẩu mới'),
    'check-email': t('Kiểm tra email'),
    verify: t('Xác thực email'),
    'set-password': t('Kích hoạt tài khoản'),
  };
  const linkPage = auth.mode === 'api' && ['verify', 'set-password'].includes(action);
  if (!titles[action]) return <Navigate to="/not-found" replace />;
  const fields: FieldSpec[] =
    action === 'verify'
      ? [
          {
            key: 'password',
            label: t('Mật khẩu đã đặt khi đăng ký'),
            type: 'password',
            required: true,
            autoComplete: 'current-password',
          },
        ]
      : action === 'set-password'
        ? [
            {
              key: 'password',
              label: t('Mật khẩu'),
              type: 'password',
              required: true,
              autoComplete: 'new-password',
            },
            {
              key: 'confirm',
              label: t('Nhập lại mật khẩu'),
              type: 'password',
              required: true,
              autoComplete: 'new-password',
            },
          ]
        : action === 'check-email'
          ? [{ key: 'email', label: t('Địa chỉ email'), type: 'email', required: true }]
          : action === 'reset'
            ? [
                { key: 'email', label: t('Địa chỉ email'), type: 'email', required: true },
                {
                  key: 'code',
                  label:
                    auth.mode === 'api' ? t('Mã hoặc liên kết khôi phục') : t('Mã khôi phục demo'),
                  type: auth.mode === 'api' ? 'password' : 'text',
                  required: true,
                },
                { key: 'password', label: t('Mật khẩu mới'), type: 'password', required: true },
                ...(auth.mode === 'api'
                  ? [
                      {
                        key: 'confirm',
                        label: t('Nhập lại mật khẩu mới'),
                        type: 'password' as const,
                        required: true,
                      },
                    ]
                  : []),
              ]
            : [
                { key: 'email', label: t('Địa chỉ email'), type: 'email', required: true },
                ...(action === 'register'
                  ? [{ key: 'name', label: t('Họ và tên'), required: true, min: 2, max: 200 }]
                  : []),
                ...(action !== 'recover'
                  ? [
                      {
                        key: 'password',
                        label: t('Mật khẩu'),
                        type: 'password' as const,
                        required: true,
                      },
                    ]
                  : []),
                ...(action === 'register' && auth.mode === 'api'
                  ? [
                      {
                        key: 'confirm',
                        label: t('Nhập lại mật khẩu'),
                        type: 'password' as const,
                        required: true,
                      },
                    ]
                  : []),
              ];
  return (
    <div className="auth">
      {/* Keyed by the screen so the story animates in again when switching sign-in and sign-up. */}
      <aside className="auth-story" key={action}>
        <div className="row">
          <img
            className="brand-icon"
            src="/branding/visionaid-icon.png"
            alt=""
            width={40}
            height={40}
          />
          <strong style={{ fontSize: 24 }}>VisionAid.</strong>
        </div>
        <div className="stack">
          <h1>{t('Chăm sóc người thân khiếm thị từ xa.')}</h1>
          <p>
            {t(
              'Xem vị trí được chia sẻ, nhận cảnh báo khẩn cấp và quản lý thông tin hỗ trợ ở một nơi.',
            )}
          </p>
          <div className="auth-mark">
            <img src="/branding/visionaid-icon.png" alt="" width={110} height={110} />
          </div>
        </div>
        <div className="row">
          <ShieldCheck size={20} />
          <span>{t('Dữ liệu chỉ hiển thị theo quyền được cấp')}</span>
        </div>
      </aside>
      <main className="auth-form">
        <div className="stack">
          <div className="row between">
            <Link to="/">{t('← Về trang chủ')}</Link>
            <div className="row">
              <ThemeSwitch />
              <LanguageSwitch />
            </div>
          </div>
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          {auth.mode === 'api' && session.isPending && (
            <p role="status">{t('Đang kiểm tra phiên đã lưu…')}</p>
          )}
          {auth.mode === 'api' && session.isError && (
            <p className="notice error" role="alert">
              {t('Không khôi phục được phiên. Bạn có thể đăng nhập lại. {message}', {
                message: session.error.message,
              })}
            </p>
          )}
          <h1>{titles[action]}</h1>
          <p className="muted">
            {action === 'register'
              ? t('Tạo tài khoản người chăm sóc gia đình.')
              : action === 'check-email'
                ? sentTo
                  ? t(
                      'Đã gửi liên kết xác thực tới {email}. Mở email và bấm liên kết trong 24 giờ, rồi nhập mật khẩu bạn vừa đặt để hoàn tất. Thời gian dùng thử 7 ngày bắt đầu khi email được xác thực.',
                      { email: sentTo },
                    )
                  : t(
                      'Nhập email bạn đã đăng ký để nhận lại liên kết xác thực hoặc lời mời kích hoạt.',
                    )
                : action === 'verify'
                  ? t(
                      'Xác thực địa chỉ {email}. Nhập mật khẩu bạn đã đặt khi đăng ký để chắc chắn đúng là bạn.',
                      { email: linkEmail },
                    )
                  : action === 'set-password'
                    ? t(
                        'Tài khoản {email} đã được tạo cho bạn. Đặt mật khẩu để kích hoạt và đăng nhập.',
                        { email: linkEmail },
                      )
                    : t('Dùng email bạn đã đăng ký.')}
          </p>
          {action === 'check-email' && sentTo && (
            <>
              <p className="muted">
                {t('Không thấy email? Kiểm tra thư rác, hoặc gửi lại sau một phút.')}
              </p>
              <ResendEmailButton email={sentTo} />
            </>
          )}
          {linkPage && !validEmailLink && (
            <p className="notice error" role="alert">
              {t(
                'Liên kết trong email không đầy đủ. Hãy mở lại liên kết hoặc yêu cầu gửi lại email.',
              )}{' '}
              <Link to="/auth/check-email">{t('Gửi lại email')}</Link>
            </p>
          )}
          {auth.mode === 'mock' && (
            <div className="notice">
              {t('Bản demo · Dữ liệu giả lưu trên trình duyệt. Mật khẩu mẫu:')}{' '}
              <strong>Demo@123</strong>
              {t('. Không nhập dữ liệu hoặc mật khẩu thật.')}
            </div>
          )}
          {action === 'login' && auth.mode === 'mock' && (
            <label className="field">
              {t('Chọn tài khoản demo')}
              <select value={email} onChange={(e) => setEmail(e.target.value)}>
                {accounts.map((p) => (
                  <option key={p.id} value={p.email}>
                    {p.name} · {roles[p.role]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {emailReset && !validResetLink && (
            <p className="notice error" role="alert">
              {t(
                'Liên kết khôi phục thiếu hoặc không hợp lệ. Hãy yêu cầu email mới qua Quên mật khẩu.',
              )}
            </p>
          )}
          {!(auth.mode === 'api' && session.isPending) &&
            (!emailReset || validResetLink) &&
            (!linkPage || validEmailLink) &&
            !(action === 'check-email' && sentTo) && (
              <Form
                key={action + email + resetEmail + resetToken + linkToken}
                fields={
                  emailReset ? fields.filter((f) => !['email', 'code'].includes(f.key)) : fields
                }
                initial={{
                  email: resetEmail || email,
                  code: resetToken,
                  password: auth.mode === 'mock' ? 'Demo@123' : '',
                }}
                submit={
                  action === 'login'
                    ? t('Đăng nhập')
                    : action === 'register'
                      ? t('Tạo tài khoản')
                      : action === 'recover'
                        ? t('Tạo yêu cầu khôi phục')
                        : action === 'check-email'
                          ? t('Gửi lại email')
                          : action === 'verify'
                            ? t('Xác thực email')
                            : t('Đặt mật khẩu')
                }
                onSubmit={async (v) => {
                  setMessage('');
                  setUnverified('');
                  setLinkExpired(false);
                  const expired = (error: unknown) => {
                    if (error instanceof ServiceError && error.code === 'EMAIL_TOKEN_INVALID')
                      setLinkExpired(true);
                    return error;
                  };
                  if (action === 'login') {
                    try {
                      await auth.login(String(v.email), String(v.password));
                    } catch (error) {
                      if (error instanceof ServiceError && error.code === 'EMAIL_NOT_VERIFIED')
                        setUnverified(String(v.email).trim());
                      throw error;
                    }
                    nav(returnTo, { replace: true });
                  }
                  if (action === 'register') {
                    if (auth.mode === 'api' && v.password !== v.confirm)
                      throw Error(t('Mật khẩu xác nhận không khớp.'));
                    const signedIn = await auth.register(
                      String(v.name),
                      String(v.email),
                      String(v.password),
                    );
                    if (signedIn) nav(returnTo, { replace: true });
                    else
                      nav('/auth/check-email', {
                        replace: true,
                        state: { email: String(v.email).trim() },
                      });
                  }
                  if (action === 'check-email')
                    setMessage(await auth.resendVerification(String(v.email)));
                  if (action === 'verify') {
                    try {
                      await auth.verifyEmail(linkEmail, linkToken, String(v.password));
                    } catch (error) {
                      throw expired(error);
                    }
                    nav('/auth/login', { replace: true });
                  }
                  if (action === 'set-password') {
                    if (v.password !== v.confirm) throw Error(t('Mật khẩu xác nhận không khớp.'));
                    try {
                      await auth.setPassword(linkEmail, linkToken, String(v.password));
                    } catch (error) {
                      throw expired(error);
                    }
                    nav('/auth/login', { replace: true });
                  }
                  if (action === 'recover') {
                    const code = await auth.recover(String(v.email));
                    setMessage(
                      auth.mode === 'api'
                        ? code
                        : t(
                            'Mô phỏng yêu cầu khôi phục. Chưa gửi email thật. Mã demo chỉ dùng với email tồn tại: ',
                          ) + code,
                    );
                  }
                  if (action === 'reset') {
                    if (auth.mode === 'api' && v.password !== v.confirm)
                      throw Error(t('Mật khẩu xác nhận không khớp.'));
                    await auth.resetPassword(
                      emailReset ? resetEmail : String(v.email),
                      emailReset ? resetToken : String(v.code),
                      String(v.password),
                    );
                    if (auth.mode === 'api') nav('/auth/login', { replace: true });
                    else setMessage(t('Đã đổi mật khẩu demo. Bạn có thể đăng nhập lại.'));
                  }
                }}
              />
            )}
          {message && (
            <p role="status" className="notice">
              {message}
            </p>
          )}
          {unverified && (
            <div className="stack">
              <p className="muted">
                {t('Chưa nhận được email xác thực, hoặc liên kết đã hết hạn?')}
              </p>
              <ResendEmailButton email={unverified} label={t('Gửi lại email xác thực')} />
            </div>
          )}
          {linkExpired && validEmailLink && <ResendEmailButton email={linkEmail} />}
          {auth.mode === 'api' && (
            <>
              {action !== 'recover' && <Link to="/auth/recover">{t('Quên mật khẩu?')}</Link>}
              {['register', 'reset', 'set-password'].includes(action) && (
                <p className="muted">
                  {t('Mật khẩu cần 8–100 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt.')}
                </p>
              )}
              <div className="row between">
                <Link to="/auth/login">{t('Đăng nhập')}</Link>
                <Link to="/auth/register">
                  {t('Đăng ký')} <ArrowUpRight size={14} />
                </Link>
              </div>
            </>
          )}
          {auth.mode === 'mock' && (
            <>
              <div className="row between">
                <Link to="/auth/login">{t('Đăng nhập')}</Link>
                <Link to="/auth/register">
                  {t('Đăng ký')} <ArrowUpRight size={14} />
                </Link>
              </div>
              <div className="row between">
                <Link to="/auth/recover">{t('Quên mật khẩu?')}</Link>
                <Link to="/auth/reset">{t('Nhập mã khôi phục')}</Link>
              </div>
            </>
          )}
          <small>{t('Hệ thống hỗ trợ người khiếm thị · FA26SE013')}</small>
        </div>
      </main>
    </div>
  );
}
