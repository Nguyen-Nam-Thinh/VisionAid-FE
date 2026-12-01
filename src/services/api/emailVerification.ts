import { t } from '../../i18n';
import { z } from 'zod';
import { apiWrite } from './adapter';
import { fieldError } from './validation';

/** The 6-digit code the BE emails to a new VIU's address (BR-70). */
export const viuCodePattern = /^[0-9]{6}$/;
/** BE: one email per minute per address or account. */
export const EMAIL_RESEND_SECONDS = 60;

export function createEmailVerificationApi(write = apiWrite) {
  return {
    /**
     * Step 1 of creating a visually impaired user: the code goes to that person's mailbox and the
     * creator types it back (valid 10 minutes, 5 attempts). Returns the trimmed address.
     */
    async sendViuCode(email: string) {
      const value = z.string().trim().email().max(255).safeParse(email);
      if (!value.success) throw fieldError('email', t('Email chưa đúng, ví dụ ten@gmail.com.'));
      await write('/api/users/viu-email-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: value.data }),
      });
      return value.data;
    },
  };
}
export const emailVerificationApi = createEmailVerificationApi();
