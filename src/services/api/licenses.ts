import { t, msg, labelMap } from '../../i18n';
import { z } from 'zod';
import { apiGet, apiWrite } from './adapter';
import { ServiceError } from '../contracts';
import type { Person } from '../../models/domain';
import type { LicenseWarning } from '../licenseWarning';

const date = z.iso.datetime({ offset: true });
export const subscription = z.object({
  id: z.string().uuid(),
  status: z.enum(['Trial', 'Active', 'Expired', 'Cancelled', 'Suspended']),
  package: z.object({
    id: z.string().uuid(),
    name: z.string(),
    code: z.string(),
    packageType: z.enum(['Personal', 'Business']),
  }),
  startedAt: date,
  trialEndsAt: date.nullable(),
  currentPeriodStart: date.nullable(),
  currentPeriodEnd: date.nullable(),
  autoRenew: z.boolean(),
  daysRemaining: z.number().int().nonnegative().nullable(),
  // UC-80: cancel keeps the status and sets cancelledAt + autoRenew=false. Optional so older
  // deploys without these fields still parse.
  cancelledAt: date.nullable().optional(),
  isOrgIssued: z.boolean().optional(),
});
export type MySubscription = z.infer<typeof subscription>;
export const subscriptionLabels = labelMap({
  Trial: msg('Dùng thử'),
  Active: msg('Đang hoạt động'),
  Expired: msg('Đã hết hạn'),
  Cancelled: msg('Đã hủy'),
  Suspended: msg('Tạm ngưng'),
  PendingActivation: msg('Chờ kích hoạt'),
});
export function viuLicenseLabel(status?: string | null) {
  return status === 'None'
    ? t('Chưa có gói dịch vụ')
    : subscriptionLabels[status as keyof typeof subscriptionLabels] ||
        t('Chưa có thông tin gói dịch vụ');
}
export const isPersonalCaregiver = (user: Person) => user.role === 'Caregiver' && !user.orgId;
export const isOrganizationBuyer = (user: Person) => user.role === 'CenterAdmin' && !!user.orgId;
const pool = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  package: z.object({
    id: z.string().uuid(),
    name: z.string(),
    code: z.string(),
    packageType: z.literal('Business'),
  }),
  totalLicenses: z.number().int().nonnegative(),
  usedLicenses: z.number().int().nonnegative(),
  availableLicenses: z.number().int().nonnegative(),
  status: z.enum(['Active', 'Expired', 'Suspended']),
  purchasedAt: date,
  expiresAt: date.nullable(),
  // Added with UC-130 suspension; optional so older deploys still parse.
  suspendedReason: z.string().nullable().optional(),
  suspendedAt: date.nullable().optional(),
  // BR-57: optional so older deploys without the field still parse.
  autoRenew: z.boolean().optional(),
  // A cheaper package scheduled for the end of the paid period (BE 4ed129c).
  pendingChange: z
    .object({
      package: z.object({ id: z.string().uuid(), name: z.string(), code: z.string() }),
      newTotalLicenses: z.number().int().nonnegative(),
      effectiveAt: date,
    })
    .nullable()
    .optional(),
});
export type OrganizationPool = z.infer<typeof pool>;

export const poolChangeTypes = [
  'FirstPurchase',
  'Renewal',
  'NewPeriod',
  'Upgrade',
  'ScheduledDowngrade',
] as const;
export const poolChangeLabels = labelMap({
  FirstPurchase: msg('Mua lần đầu'),
  Renewal: msg('Gia hạn cùng gói'),
  NewPeriod: msg('Kỳ mới sau khi kho hết hạn'),
  Upgrade: msg('Nâng gói'),
  ScheduledDowngrade: msg('Hạ gói vào cuối kỳ'),
});
const packageRef = z.object({ id: z.string().uuid(), name: z.string(), code: z.string() });
const changeQuote = z.object({
  changeType: z.enum(poolChangeTypes),
  poolId: z.string().uuid().nullable(),
  currentPackage: packageRef.nullable(),
  targetPackage: packageRef,
  amount: z.number().finite().nonnegative(),
  currency: z.string(),
  daysLeft: z.number().int(),
  currentDailyPrice: z.number().finite(),
  targetDailyPrice: z.number().finite(),
  effectiveAt: date,
  currentExpiresAt: date.nullable(),
  newExpiresAt: date,
  currentTotalLicenses: z.number().int().nonnegative(),
  newTotalLicenses: z.number().int().nonnegative(),
  usedLicenses: z.number().int().nonnegative(),
  seatsToRelease: z.number().int().nonnegative(),
  canProceed: z.boolean(),
  blockedCode: z.string().nullable(),
  explanation: z.string(),
});
export type PoolChangeQuote = z.infer<typeof changeQuote>;
/** What buying this Business package costs now and when it applies; checkout charges this amount. */
export async function getPoolChangeQuote(
  user: Person,
  packageId: string,
  signal?: AbortSignal,
  get = apiGet,
) {
  if (!isOrganizationBuyer(user))
    throw new ServiceError(t('Chỉ quản trị viên trung tâm được đổi gói Trung tâm.'), 403);
  if (!z.string().uuid().safeParse(packageId).success)
    throw new ServiceError(t('Mã gói không hợp lệ.'), 400);
  const parsed = changeQuote.safeParse(
    await get('/api/licenses/pool/change-quote?' + new URLSearchParams({ packageId }), signal),
  );
  if (!parsed.success || parsed.data.targetPackage.id !== packageId)
    throw new ServiceError(t('Chưa đọc được báo giá đổi gói. Hãy tải lại.'), 502);
  return parsed.data;
}
/** Cheaper package: no payment now, the switch happens at the current expiry (no refund). */
export async function schedulePoolChange(
  user: Person,
  poolId: string,
  packageId: string,
  write = apiWrite,
) {
  if (!isOrganizationBuyer(user))
    throw new ServiceError(t('Chỉ quản trị viên trung tâm được đổi gói Trung tâm.'), 403);
  if (![poolId, packageId].every((id) => z.string().uuid().safeParse(id).success))
    throw new ServiceError(t('Kho hoặc gói không hợp lệ. Hãy tải lại.'), 400);
  const parsed = pool.safeParse(
    await write(`/api/licenses/pool/${poolId}/scheduled-change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packageId }),
    }),
  );
  return parsed.success ? parsed.data : undefined;
}
export async function cancelPoolChange(user: Person, poolId: string, write = apiWrite) {
  if (!isOrganizationBuyer(user))
    throw new ServiceError(t('Chỉ quản trị viên trung tâm được đổi gói Trung tâm.'), 403);
  if (!z.string().uuid().safeParse(poolId).success)
    throw new ServiceError(t('Kho suất sử dụng không hợp lệ. Hãy tải lại.'), 400);
  const parsed = pool.safeParse(
    await write(`/api/licenses/pool/${poolId}/scheduled-change`, { method: 'DELETE' }),
  );
  return parsed.success ? parsed.data : undefined;
}
export async function getOrganizationPool(user: Person, signal?: AbortSignal, get = apiGet) {
  if (!isOrganizationBuyer(user))
    throw new ServiceError(t('Chỉ quản trị trung tâm có tổ chức được xem kho suất sử dụng.'), 403);
  const parsed = pool.safeParse(await get('/api/licenses/pool', signal));
  if (!parsed.success)
    throw new ServiceError(t('Dữ liệu kho suất sử dụng không hợp lệ. Hãy tải lại.'), 502);
  if (parsed.data.organizationId !== user.orgId)
    throw new ServiceError(t('Máy chủ trả về kho suất sử dụng không thuộc tổ chức của bạn.'), 403);
  return parsed.data;
}

/**
 * UC-130: Admin suspends or reactivates an organization's license pool. BE replies without data,
 * so callers reload the pool; reactivation may land on Expired when the pool is past its end date.
 */
export async function setPoolSuspended(
  user: Person,
  poolId: string,
  suspended: boolean,
  reason = '',
  write = apiWrite,
) {
  if (user.role !== 'Admin')
    throw new ServiceError(
      t('Chỉ quản trị hệ thống được tạm ngưng hoặc kích hoạt lại kho suất sử dụng.'),
      403,
    );
  if (!z.string().uuid().safeParse(poolId).success)
    throw new ServiceError(t('Kho suất sử dụng không hợp lệ. Hãy tải lại.'), 400);
  const note = reason.trim();
  if (note.length > 500) throw new ServiceError(t('Lý do tối đa 500 ký tự.'), 400);
  const query = suspended && note ? '?' + new URLSearchParams({ reason: note }) : '';
  await write(`/api/licenses/pool/${poolId}/${suspended ? 'suspend' : 'reactivate'}${query}`, {
    method: 'POST',
  });
}

/**
 * WF-04: Admin renews a pool by hand (CenterAdmin renews through PayOS). BE extends the pool and
 * every distributed code; it rejects Suspended pools (reactivate first) and dates not after the
 * current expiry. Mirrors the BE validator: future, at most 5 years, 0..10,000 extra seats.
 */
export async function renewPool(
  user: Person,
  current: OrganizationPool,
  newExpiresAt: string,
  additionalSeats: number,
  write = apiWrite,
  now = Date.now(),
) {
  if (user.role !== 'Admin')
    throw new ServiceError(t('Chỉ quản trị hệ thống được gia hạn kho suất sử dụng thủ công.'), 403);
  if (current.status === 'Suspended')
    throw new ServiceError(t('Kho đang tạm ngưng. Kích hoạt lại kho trước khi gia hạn.'), 422);
  const expiry = Date.parse(newExpiresAt);
  if (!Number.isFinite(expiry) || expiry <= now)
    throw new ServiceError(t('Ngày hết hạn mới phải ở tương lai.'), 400);
  if (expiry > new Date(now).setFullYear(new Date(now).getFullYear() + 5))
    throw new ServiceError(t('Ngày hết hạn mới không được quá 5 năm kể từ hôm nay.'), 400);
  if (current.expiresAt && expiry <= Date.parse(current.expiresAt))
    throw new ServiceError(t('Ngày hết hạn mới phải sau ngày hết hạn hiện tại.'), 400);
  if (!Number.isInteger(additionalSeats) || additionalSeats < 0 || additionalSeats > 10000)
    throw new ServiceError(t('Số suất thêm phải là số nguyên từ 0 đến 10.000.'), 400);
  const raw = await write(`/api/licenses/pool/${current.id}/renew`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newExpiresAt: new Date(expiry).toISOString(), additionalSeats }),
  });
  const parsed = pool.safeParse(raw);
  // A valid reply is authoritative; otherwise callers reload the pool.
  return parsed.success && parsed.data.id === current.id ? parsed.data : undefined;
}

/**
 * BR-57: CenterAdmin (own organization) or Admin toggles pool auto-renew. When on, BE emails the
 * CenterAdmin a PayOS top-up link before an Active pool expires; nothing is charged automatically.
 */
export async function setPoolAutoRenew(
  user: Person,
  current: OrganizationPool,
  autoRenew: boolean,
  write = apiWrite,
) {
  if (
    user.role !== 'Admin' &&
    !(isOrganizationBuyer(user) && current.organizationId === user.orgId)
  )
    throw new ServiceError(
      t('Chỉ quản trị hệ thống hoặc quản trị trung tâm của tổ chức được đổi tự gia hạn kho.'),
      403,
    );
  if (!z.string().uuid().safeParse(current.id).success)
    throw new ServiceError(t('Kho suất sử dụng không hợp lệ. Hãy tải lại.'), 400);
  const raw = await write(`/api/licenses/pool/${current.id}/auto-renew`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoRenew }),
  });
  const parsed = pool.safeParse(raw);
  // A valid reply for the same pool is authoritative; otherwise callers reload.
  return parsed.success && parsed.data.id === current.id ? parsed.data : undefined;
}

/** UC-130: Admin reads one organization's current pool (Active/Suspended first, else the latest). */
export async function getAdminOrganizationPool(
  user: Person,
  organizationId: string,
  signal?: AbortSignal,
  get = apiGet,
) {
  if (user.role !== 'Admin')
    throw new ServiceError(
      t('Chỉ quản trị hệ thống được xem kho suất sử dụng của tổ chức khác.'),
      403,
    );
  if (!z.string().uuid().safeParse(organizationId).success)
    throw new ServiceError(t('Tổ chức không hợp lệ.'), 400);
  const query = new URLSearchParams({ organizationId });
  const parsed = pool.safeParse(await get('/api/licenses/pool?' + query, signal));
  if (!parsed.success)
    throw new ServiceError(t('Dữ liệu kho suất sử dụng không hợp lệ. Hãy tải lại.'), 502);
  if (parsed.data.organizationId !== organizationId)
    throw new ServiceError(t('Kho suất sử dụng trả về không thuộc tổ chức đã chọn.'), 502);
  return parsed.data;
}

/**
 * UC-80: a personal caregiver cancels their own plan. BE keeps access until the current period
 * ends and rejects key-activated (organization) plans with CANNOT_CANCEL_ORG_SUBSCRIPTION.
 */
export async function cancelMySubscription(user: Person, write = apiWrite) {
  if (!isPersonalCaregiver(user))
    throw new ServiceError(t('Chỉ người chăm sóc cá nhân được hủy gói của mình.'), 403);
  await write('/api/licenses/subscription', { method: 'DELETE' });
}

/**
 * UC-80 button rule: only a paid Personal plan that is Active, not yet cancelled and not issued
 * from an organization key. Trial has no renewal to stop. UI hint only; BE still decides.
 */
export const canCancelRenewal = (sub: MySubscription) =>
  sub.status === 'Active' &&
  sub.package.packageType === 'Personal' &&
  !sub.isOrgIssued &&
  !sub.cancelledAt;

/**
 * Why the auto-renew switch cannot change, or null. Mirrors SetSubscriptionAutoRenew: org-issued
 * codes renew through the pool; only Active can turn it on (Trial may only turn it off).
 */
export function autoRenewBlock(sub: MySubscription) {
  if (sub.isOrgIssued)
    return t('Gói do trung tâm cấp được gia hạn theo kho suất sử dụng của tổ chức.');
  if (sub.status === 'Active' || (sub.status === 'Trial' && sub.autoRenew)) return null;
  return sub.status === 'Trial'
    ? t('Gói dùng thử không tự gia hạn. Mua gói Gia đình để bật tự gia hạn.')
    : t('Gói không còn hiệu lực nên không đổi được tự gia hạn. Hãy mua gói mới.');
}

/**
 * Turning it on also clears cancelledAt (resumes a UC-80 cancel). Auto-renew only makes BE send a
 * PayOS link by email/push before the period ends; nothing is charged automatically.
 */
export async function setMyAutoRenew(
  user: Person,
  sub: MySubscription,
  autoRenew: boolean,
  write = apiWrite,
) {
  if (!isPersonalCaregiver(user))
    throw new ServiceError(t('Chỉ người chăm sóc cá nhân được đổi tự gia hạn gói của mình.'), 403);
  if (!z.string().uuid().safeParse(sub.id).success)
    throw new ServiceError(t('Dữ liệu gói dịch vụ không hợp lệ. Hãy tải lại.'), 400);
  const blocked = autoRenewBlock(sub);
  if (blocked || (autoRenew && sub.status !== 'Active'))
    throw new ServiceError(blocked ?? t('Chỉ bật tự gia hạn được khi gói đang hoạt động.'), 422);
  const raw = await write(`/api/licenses/subscription/${sub.id}/auto-renew`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoRenew }),
  });
  const parsed = subscription.safeParse(raw);
  // A valid reply for the same plan is authoritative; otherwise callers reload.
  return parsed.success && parsed.data.id === sub.id ? parsed.data : undefined;
}

export async function getMySubscription(user: Person, signal?: AbortSignal, get = apiGet) {
  if (!isPersonalCaregiver(user))
    throw new ServiceError(t('Tài khoản không dùng gói dịch vụ cá nhân.'), 403);
  const parsed = subscription.safeParse(await get('/api/licenses/subscription', signal));
  if (!parsed.success)
    throw new ServiceError(t('Dữ liệu gói dịch vụ không hợp lệ. Hãy tải lại.'), 502);
  return parsed.data;
}

// Caregiver screens whose APIs the BE LicenseValidationMiddleware blocks (402) without a personal
// license. Alerts and calls stay open (SOS/WebRTC are exempt); license, packages and payments too.
export const licensedCaregiverPaths = [
  'users',
  'map',
  'registry',
  'locations',
  'contacts',
  'caregivers',
  'activity',
  'tts',
  'notifications',
] as const;
/**
 * Licensed screens are blocked for a personal Caregiver with no license, or with an Expired one
 * once the BE has answered 402 LICENSE_EXPIRED. The grace length is a server config
 * (license_grace_period_days), so the Web does not count days itself. UI hint only.
 */
export function personalLicenseBlock(
  user: Person,
  warning: LicenseWarning = null,
): 'none' | 'expired' | null {
  if (!isPersonalCaregiver(user)) return null;
  // Field absent (older BE / profile not loaded): do not guess; null or 'None' means no license.
  if (user.licenseStatus === undefined) return null;
  if (user.licenseStatus === 'Active' || user.licenseStatus === 'Trial') return null;
  if (user.licenseStatus === 'Expired') return warning?.kind === 'expired' ? 'expired' : null;
  return 'none';
}
/** Grace days the BE reported for this user, only while the profile still says Expired. */
export function licenseGraceDays(user: Person, warning: LicenseWarning) {
  return isPersonalCaregiver(user) && user.licenseStatus === 'Expired' && warning?.kind === 'grace'
    ? warning.daysLeft
    : null;
}
// Display only: the backend controls access, including grace and safety exceptions.
export function licenseSummary(user: Person, now = Date.now(), warning: LicenseWarning = null) {
  if (!isPersonalCaregiver(user))
    return user.role === 'Caregiver'
      ? t(
          'Nhân viên thuộc tổ chức nên không yêu cầu gói dịch vụ cá nhân. Quyền dữ liệu vẫn theo phân công.',
        )
      : t('Tài khoản quản trị không yêu cầu gói dịch vụ cá nhân.');
  const expiry = user.licenseExpiresAt ? Date.parse(user.licenseExpiresAt) : NaN;
  const days = Number.isFinite(expiry) ? Math.max(0, Math.ceil((expiry - now) / 86400000)) : null;
  switch (user.licenseStatus) {
    case 'Trial':
      return t('Đang dùng thử{p0}.', {
        p0: days === null ? '' : t(' · còn {days} ngày', { days }),
      });
    case 'Active':
      return days === null
        ? t('Gói dịch vụ đang hoạt động.')
        : t('Gói dịch vụ đang hoạt động · còn {days} ngày.', { days });
    case 'Expired':
      if (warning?.kind === 'grace')
        return t(
          'Gói dịch vụ đã hết hạn, máy chủ báo còn {days} ngày gia hạn. Gia hạn trước khi các chức năng bị khóa.',
          { days: warning.daysLeft },
        );
      if (warning?.kind === 'expired')
        return t(
          'Gói dịch vụ đã hết hạn và quá thời gian gia hạn. Gia hạn để dùng lại các chức năng.',
        );
      return t(
        'Gói dịch vụ đã hết hạn. Một số chức năng có thể bị giới hạn; kiểm tra thông tin gia hạn.',
      );
    case 'None':
      return t('Chưa có gói dịch vụ cá nhân. Kiểm tra gói dịch vụ hoặc thông tin kích hoạt.');
    default:
      return t('Chưa xác định được trạng thái gói dịch vụ từ máy chủ. Hãy tải lại thông tin.');
  }
}
