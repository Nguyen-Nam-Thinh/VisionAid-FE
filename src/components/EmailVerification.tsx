import { t } from '../i18n';
import { useEffect, useState } from 'react';
import { Form } from './Form';
import { useAuth } from '../hooks/useService';
import { EMAIL_RESEND_SECONDS, emailVerificationApi } from '../services/api/emailVerification';

/** Seconds left before the BE accepts another email (one per minute). */
function useCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [until, now]);
  return {
    left: Math.max(0, Math.ceil((until - now) / 1000)),
    start: () => {
      const at = Date.now();
      setNow(at);
      setUntil(at + EMAIL_RESEND_SECONDS * 1000);
    },
  };
}

/** "Gửi lại email": a new verification or invitation link to `email` (BR-70). */
export function ResendEmailButton({
  email,
  label = t('Gửi lại email'),
}: {
  email: string;
  label?: string;
}) {
  const auth = useAuth();
  const cooldown = useCooldown();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  return (
    <div className="stack">
      <button
        type="button"
        className="btn"
        disabled={busy || !email || cooldown.left > 0}
        onClick={async () => {
          setBusy(true);
          setMessage(null);
          try {
            setMessage({ text: await auth.resendVerification(email), error: false });
            cooldown.start();
          } catch (error) {
            setMessage({
              text: error instanceof Error ? error.message : t('Không gửi được email.'),
              error: true,
            });
          } finally {
            setBusy(false);
          }
        }}
      >
        {cooldown.left > 0
          ? t('{label} sau {seconds} giây', { label, seconds: cooldown.left })
          : label}
      </button>
      {message && (
        <p
          className={message.error ? 'notice error' : 'notice'}
          role={message.error ? 'alert' : 'status'}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

/**
 * Step one of creating a visually impaired user (BR-70): send a 6-digit code to their address.
 * With `email` set the code is on its way: offer to send it again or use another address.
 */
export function ViuEmailCode({
  email,
  onSent,
}: {
  email: string;
  /** The address the code went to, or '' to type another one. */
  onSent: (email: string) => void;
}) {
  const cooldown = useCooldown();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!email)
    return (
      <Form
        key="viu-email"
        fields={[
          {
            key: 'email',
            label: t('Email của người khiếm thị'),
            type: 'email',
            required: true,
            max: 255,
            autoComplete: 'off',
            hint: t(
              'Mã xác thực 6 chữ số sẽ được gửi tới địa chỉ này. Hãy dùng hộp thư mà người khiếm thị hoặc gia đình mở được.',
            ),
          },
        ]}
        submit={t('Gửi mã xác thực')}
        onSubmit={async (values) => {
          const sent = await emailVerificationApi.sendViuCode(String(values.email));
          cooldown.start();
          onSent(sent);
        }}
      />
    );
  return (
    <div className="stack viu-email-code">
      <p className="notice" role="status">
        {t(
          'Đã gửi mã 6 chữ số tới {email}. Mã có hiệu lực 10 phút và chỉ được nhập sai tối đa 5 lần.',
          { email },
        )}
      </p>
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={busy || cooldown.left > 0}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await emailVerificationApi.sendViuCode(email);
              cooldown.start();
            } catch (e) {
              setError(e instanceof Error ? e.message : t('Không gửi được mã.'));
            } finally {
              setBusy(false);
            }
          }}
        >
          {cooldown.left > 0
            ? t('Gửi lại mã sau {seconds} giây', { seconds: cooldown.left })
            : t('Gửi lại mã')}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => onSent('')}>
          {t('Đổi email')}
        </button>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
