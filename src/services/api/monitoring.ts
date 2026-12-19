import { t, msg, labelMap } from '../../i18n';
import { z } from 'zod';
import { apiGet, apiWrite } from './adapter';
import { ServiceError } from '../contracts';
import type { Person } from '../../models/domain';

const uuid = z.string().uuid();
const time = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const metric = z.object({
  id: uuid,
  modelName: z.string(),
  modelVersion: z.string(),
  metricDate: z.iso.date(),
  sourceTable: z.string(),
  totalRequests: count,
  successfulRequests: count,
  failedRequests: count,
  avgConfidence: z.number().min(0).max(1).nullable(),
  avgLatencyMs: count.nullable(),
  p95LatencyMs: count.nullable(),
  p99LatencyMs: count.nullable(),
  errorCount: count,
  aggregatedBy: z.string(),
  recordedAt: time,
});
// Raw audit payloads may contain credentials or personal data; do not retain them in query cache.
const audit = z
  .object({
    id: uuid,
    actorId: uuid.nullable(),
    // Added by BE f6df5b3; optional so older deploys still parse.
    actorName: z.string().nullable().optional(),
    actorEmail: z.string().nullable().optional(),
    actionType: z.string(),
    targetTable: z.string(),
    targetRecordId: uuid.nullable(),
    // Readable target (contact, face, pool's organization, deleted package); optional for older BE.
    targetName: z.string().nullable().optional(),
    performedAt: time,
    notes: z.string().nullable().optional(),
    oldData: z.string().nullable().optional(),
    newData: z.string().nullable().optional(),
  })
  // Keep only the record's name from the payloads, never the payloads themselves.
  .transform(({ notes, oldData, newData, ...row }) => ({
    ...row,
    targetName: row.targetName || auditRecordName(notes, oldData, newData),
  }));
/**
 * The name BE already writes into an audit row: a quoted name in the notes ("Emergency contact
 * 'Lan' deleted…", "Person 'Minh' and 2 photo(s)…") or a name field of the JSON payload (a
 * created contact, a deleted package). Null when the row carries none.
 */
export function auditRecordName(
  notes?: string | null,
  ...payloads: (string | null | undefined)[]
): string | null {
  const quoted = notes && /^(?:Emergency contact|Person) '(.+?)'/.exec(notes)?.[1];
  if (quoted) return quoted;
  for (const payload of payloads) {
    if (!payload) continue;
    try {
      const data: unknown = JSON.parse(payload);
      if (data && typeof data === 'object')
        for (const key of ['name', 'Name', 'contactName', 'displayName', 'fullName']) {
          const value = (data as Record<string, unknown>)[key];
          if (typeof value === 'string' && value.trim()) return value.trim();
        }
    } catch {
      // Not JSON: nothing to read.
    }
  }
  return null;
}
const failed = z.object({
  id: uuid,
  sourceType: z.string(),
  emergencyEventId: uuid.nullable(),
  locationBoundaryEventId: uuid.nullable(),
  recipientId: uuid,
  notificationType: z.string(),
  channel: z.string(),
  status: z.string(),
  failureReason: z.string().nullable(),
  createdAt: time,
  // Manual resend (BE 4ed129c); optional so older deploys still parse.
  retryCount: count.optional(),
  lastRetriedAt: time.nullable().optional(),
  sentAt: time.nullable().optional(),
  canRetry: z.boolean().optional(),
  retryBlockedCode: z.string().nullable().optional(),
  retryBlockedReason: z.string().nullable().optional(),
});
/** Why a failed notification cannot be resent, keyed by the BE's retryBlockedCode. */
export const retryBlockedLabels: Record<string, string> = labelMap({
  NOT_FAILED: msg('Chỉ gửi lại được thông báo đang thất bại.'),
  RETRY_LIMIT_REACHED: msg('Thông báo này đã được gửi lại đủ 3 lần.'),
  RECIPIENT_INACTIVE: msg('Tài khoản người nhận đã bị khóa hoặc xóa.'),
  UNSUPPORTED_CHANNEL: msg('Kênh này không hỗ trợ gửi lại.'),
  TIME_SENSITIVE: msg(
    'Thông báo đã đến nơi chỉ có ích ngay lúc đến; gửi lại muộn sẽ gây hiểu nhầm.',
  ),
  NO_ACTIVE_DEVICE: msg(
    'Người nhận chưa đăng nhập thiết bị nào. Gửi lại sau khi họ đăng nhập ứng dụng.',
  ),
  EMERGENCY_CLOSED: msg('Sự cố khẩn cấp đã được giải quyết, đã bỏ qua hoặc đã gọi hỗ trợ.'),
  EVENT_TOO_OLD: msg('Thông báo đã quá cũ để gửi lại.'),
  NO_LONGER_APPLIES: msg('Gói dịch vụ đã được gia hạn nên lời nhắc không còn cần thiết.'),
  RECIPIENT_NO_LONGER_LINKED: msg('Người nhận không còn nhận cảnh báo của người này.'),
  NOTIFICATION_RETRY_IN_PROGRESS: msg('Thông báo này đang được gửi lại.'),
});
export type FailedNotification = z.infer<typeof failed>;
// Keep operational metadata only; scene JSON and spoken content stay out of cache/UI.
const guidance = z.object({
  id: uuid,
  sessionId: uuid,
  userId: uuid,
  frameId: z.number().int(),
  decision: z.string(),
  engineUsed: z.string(),
  isOfflineFallback: z.boolean(),
  latencyMs: count.nullable(),
  // BE 8a7e0c7: why the AI answer was replaced by the safety rules (MODEL_*); null = kept.
  overrideReason: z.string().nullable().optional(),
  createdAt: time,
});
export const guidanceEngines = ['Jev', 'Groq', 'RuleBased', 'OnDeviceRules'] as const;
const period = z.object({
  totalSent: count,
  totalFailed: count,
  totalPending: count,
  byChannel: z.array(z.object({ channel: z.string(), sent: count, failed: count })),
});
const status = z.object({ last24Hours: period, last7Days: period });
const pageSchema = z.object({
  items: z.array(z.unknown()),
  page: count.positive(),
  pageSize: count.positive(),
  totalCount: count,
  totalPages: count,
  hasNextPage: z.boolean(),
  hasPreviousPage: z.boolean(),
});
export const auditActions = [
  'UserCreated',
  'UserDeactivated',
  'UserReactivated',
  'RoleChanged',
  'CaregiverLinked',
  'CaregiverUnlinked',
  'FaceRegistryDeleted',
  'GpsDataAccessed',
  'ConfigChanged',
  'AccountForceLogout',
  'EmergencyContactModified',
  'SystemGpsCleanup',
  'SystemOcrCleanup',
  'SystemAlertCleanup',
  'SystemFaceImageCleanup',
  'SystemTokenCleanup',
  'OrganizationCreated',
  'OrganizationUpdated',
  'UserAssignedToOrg',
  'UserRemovedFromOrg',
  'LicensePoolSuspended',
  'LicensePoolReactivated',
  'LicensePoolAutoRenewChanged',
  'LicenseKeyRevoked',
  'LicensePoolPackageChangeScheduled',
  'LicensePoolPackageChangeCancelled',
  'UserRestored',
  'NotificationRetried',
  'LicensePackageDeleted',
] as const;
export type AuditAction = (typeof auditActions)[number];
export const auditActionLabels: Record<AuditAction, string> = labelMap({
  UserCreated: msg('Tạo tài khoản'),
  UserDeactivated: msg('Vô hiệu hóa tài khoản'),
  UserReactivated: msg('Kích hoạt lại tài khoản'),
  RoleChanged: msg('Đổi vai trò'),
  CaregiverLinked: msg('Tạo liên kết chăm sóc'),
  CaregiverUnlinked: msg('Gỡ liên kết chăm sóc'),
  FaceRegistryDeleted: msg('Xóa dữ liệu gương mặt'),
  GpsDataAccessed: msg('Truy cập dữ liệu GPS'),
  ConfigChanged: msg('Đổi cấu hình hệ thống'),
  AccountForceLogout: msg('Buộc đăng xuất tài khoản'),
  EmergencyContactModified: msg('Sửa liên hệ khẩn cấp'),
  SystemGpsCleanup: msg('Hệ thống dọn dữ liệu GPS'),
  SystemOcrCleanup: msg('Hệ thống dọn dữ liệu đọc chữ'),
  SystemAlertCleanup: msg('Hệ thống dọn ảnh cảnh báo'),
  SystemFaceImageCleanup: msg('Hệ thống dọn ảnh gương mặt'),
  SystemTokenCleanup: msg('Hệ thống dọn phiên đăng nhập'),
  OrganizationCreated: msg('Tạo tổ chức'),
  OrganizationUpdated: msg('Cập nhật tổ chức'),
  UserAssignedToOrg: msg('Thêm người dùng vào tổ chức'),
  UserRemovedFromOrg: msg('Gỡ người dùng khỏi tổ chức'),
  LicensePoolSuspended: msg('Đình chỉ kho suất sử dụng'),
  LicensePoolReactivated: msg('Kích hoạt lại kho suất sử dụng'),
  LicensePoolAutoRenewChanged: msg('Đổi tự động gia hạn kho suất sử dụng'),
  LicenseKeyRevoked: msg('Thu hồi mã kích hoạt'),
  LicensePoolPackageChangeScheduled: msg('Hẹn đổi gói của kho suất sử dụng'),
  LicensePoolPackageChangeCancelled: msg('Hủy hẹn đổi gói của kho suất sử dụng'),
  UserRestored: msg('Khôi phục tài khoản đã xóa'),
  NotificationRetried: msg('Gửi lại thông báo'),
  LicensePackageDeleted: msg('Xóa gói dịch vụ'),
});
/** Server table names an audit record can point to, as BE writes them (exact match filter). */
export const auditTargets = [
  'users',
  'organizations',
  'organization_license_pool',
  'caregiver_links',
  'emergency_contacts',
  'face_registry_persons',
  'face_registry_images',
  'system_configurations',
  'license_packages',
  'license_subscriptions',
  'alert_notifications',
] as const;
const kinds = {
  metrics: { path: '/api/ai-metrics', schema: metric },
  audit: { path: '/api/audit-logs', schema: audit },
  delivery: { path: '/api/notifications/failed', schema: failed },
  guidance: { path: '/api/navigation/guidance/logs', schema: guidance },
};
export type MonitoringKind = keyof typeof kinds;
export type MonitoringRecord = Record<string, string | number | boolean | null> & { id: string };
export type MonitoringFilters = {
  from?: string;
  to?: string;
  modelName?: string;
  actorId?: string;
  actionType?: string;
  targetTable?: string;
  targetRecordId?: string;
  channel?: string;
  userId?: string;
  sessionId?: string;
  engineUsed?: string;
  isOfflineFallback?: string;
};
function authorize(actor: Pick<Person, 'role'>) {
  if (actor.role !== 'Admin')
    throw new ServiceError(t('Chỉ quản trị viên hệ thống được xem dữ liệu này.'), 403);
}
function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw new ServiceError(t('Dữ liệu giám sát từ máy chủ không hợp lệ.'), 502);
  return result.data;
}
export function createMonitoringApi(get = apiGet, write = apiWrite) {
  return {
    async list(
      actor: Pick<Person, 'role'>,
      kind: MonitoringKind,
      page: number,
      filters: MonitoringFilters,
      signal?: AbortSignal,
      pageSize = 10,
    ) {
      authorize(actor);
      if (!Number.isInteger(page) || page < 1)
        throw new ServiceError(t('Trang không hợp lệ.'), 400);
      const { from = '', to = '' } = filters;
      if (
        [from, to].some((d) => d && !z.iso.date().safeParse(d).success) ||
        (from && to && from > to)
      )
        throw new ServiceError(
          t('Khoảng ngày không hợp lệ. Kiểm tra ngày bắt đầu và kết thúc.'),
          400,
        );
      const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      // Vietnam day bounds sent as UTC: the deployed BE returns 500 for a non-zero offset.
      const utc = (date: string, time: string) => new Date(`${date}T${time}+07:00`).toISOString();
      if (from) query.set('dateFrom', kind === 'metrics' ? from : utc(from, '00:00:00'));
      if (to)
        query.set(
          'dateTo',
          kind === 'metrics' ? to : utc(to, '23:59:59').replace('.000Z', '.9999999Z'),
        );
      const allowed =
        kind === 'metrics'
          ? (['modelName'] as const)
          : kind === 'audit'
            ? (['actorId', 'actionType', 'targetTable', 'targetRecordId'] as const)
            : kind === 'guidance'
              ? (['userId', 'sessionId', 'engineUsed', 'isOfflineFallback'] as const)
              : (['channel'] as const);
      for (const key of allowed) {
        const value = filters[key]?.trim();
        if (!value) continue;
        if (
          ['actorId', 'targetRecordId', 'userId', 'sessionId'].includes(key) &&
          !uuid.safeParse(value).success
        )
          throw new ServiceError(t('Mã định danh không hợp lệ.'), 400);
        if (
          (key === 'targetTable' && value.length > 100) ||
          (key === 'actionType' && !auditActions.some((action) => action === value)) ||
          (key === 'channel' && !['Fcm', 'Email'].includes(value)) ||
          (key === 'engineUsed' && !guidanceEngines.some((engine) => engine === value)) ||
          (key === 'isOfflineFallback' && !['true', 'false'].includes(value))
        )
          throw new ServiceError(t('Bộ lọc không hợp lệ.'), 400);
        query.set(key, value);
      }
      const data = parse(pageSchema, await get(kinds[kind].path + '?' + query, signal));
      return {
        ...data,
        items: data.items.map((item) =>
          parse(kinds[kind].schema as z.ZodType<MonitoringRecord>, item),
        ),
      };
    },
    /** Resend one failed notification now; the reply carries its new status. */
    async retry(actor: Pick<Person, 'role'>, id: string) {
      authorize(actor);
      if (!uuid.safeParse(id).success) throw new ServiceError(t('Thông báo không hợp lệ.'), 400);
      return parse(
        failed,
        await write('/api/notifications/failed/' + id + '/retry', { method: 'POST' }),
      );
    },
    async status(actor: Pick<Person, 'role'>, signal?: AbortSignal) {
      authorize(actor);
      return parse(status, await get('/api/notifications/status', signal));
    },
  };
}
export const monitoringApi = createMonitoringApi();
