import { t } from '../../i18n';
import { fieldError, issuesError } from './validation';
import { normalizePhone } from './phone';
import { searchWithoutAccents } from './textSearch';
import { z } from 'zod';
import { apiGet, apiWrite } from './adapter';
import { ServiceError } from '../contracts';
import type { Person } from '../../models/domain';
import { viuCodePattern } from './emailVerification';

const roleSchema = z.enum(['Admin', 'CenterAdmin', 'Caregiver', 'VisuallyImpaired']);
const accountSchema = z.object({
  id: z.string().uuid(),
  fullName: z.string(),
  email: z.string(),
  phoneNumber: z.string().nullable(),
  role: roleSchema,
  organizationId: z.string().uuid().nullable(),
  isActive: z.boolean(),
  licenseStatus: z.string().nullable().optional(),
  licenseExpiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
  avatarUrl: z.string().nullable(),
  deletedAt: z.string().nullable(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** BR-70: null until the owner verifies the address or sets the password from the invitation. */
  emailVerifiedAt: z.string().nullable().optional(),
});
/** Waiting for its owner to open the invitation or verification email (older BEs omit the field). */
export const awaitingActivation = (account: Account) =>
  account.emailVerifiedAt === null && !account.deletedAt;
const restoreSchema = z.object({
  user: accountSchema,
  needsLicense: z.boolean(),
  notes: z.array(z.string()),
});
/** BE keeps deleted accounts restorable for this many days. */
export const RESTORE_WINDOW_DAYS = 30;
const pageSchema = z.object({
  items: z.array(accountSchema),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  totalCount: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
  hasPreviousPage: z.boolean(),
  hasNextPage: z.boolean(),
});
const passwordSchema = z
  .string()
  .min(8)
  .regex(/[A-Z]/)
  .regex(/[a-z]/)
  .regex(/[0-9]/)
  .regex(/[^a-zA-Z0-9]/);
const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(200),
  phoneNumber: z
    .string()
    .transform(normalizePhone)
    .refine((v) => !v || /^0[35789][0-9]{8}$/.test(v)),
  avatarUrl: z.string().trim().max(500),
});
type Scope = Pick<Person, 'id' | 'role' | 'orgId'>;
export type Account = z.infer<typeof accountSchema>;
export type AccountInput = z.infer<typeof profileSchema> & {
  email: string;
  /** Only for a visually impaired user; others set it from the invitation email (BR-70). */
  password?: string;
  /** The 6-digit code sent to a visually impaired user's address. */
  emailVerificationCode?: string;
  role: Account['role'];
  organizationId: string;
};
export type AccountFilters = {
  page: number;
  search: string;
  role: string;
  active: string;
  deleted: string;
  organizationId: string;
};
function parse<T>(
  schema: z.ZodType<T>,
  value: unknown,
  message = t('Dữ liệu tài khoản từ máy chủ không hợp lệ.'),
  status = 502,
): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ServiceError(message, status);
  return result.data;
}
function authorize(actor: Scope, target?: Account) {
  if (
    actor.role !== 'Admin' &&
    (actor.role !== 'CenterAdmin' ||
      !actor.orgId ||
      (target && target.organizationId !== actor.orgId))
  )
    throw new ServiceError(t('Không có quyền quản lý tài khoản này.'), 403);
}
const validId = (id: string) => parse(z.string().uuid(), id, t('Mã không hợp lệ.'), 400);
const profile = (values: unknown) => {
  const result = profileSchema.safeParse(values);
  if (!result.success)
    throw issuesError(result.error.issues, {
      fullName: t('Họ và tên cần từ 2 đến 200 ký tự.'),
      phoneNumber: t('Nhập số di động Việt Nam 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.'),
      avatarUrl: t('Đường dẫn ảnh tối đa 500 ký tự.'),
    });
  return result.data;
};
export function createAccountsApi(get = apiGet, write = apiWrite) {
  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const checked = (actor: Scope, raw: unknown, id?: string) => {
    const target = parse(accountSchema, raw);
    authorize(actor, target);
    if (id && target.id !== id)
      throw new ServiceError(t('Tài khoản trả về không khớp lựa chọn.'), 403);
    return target;
  };
  const detail = async (actor: Scope, id: string, signal?: AbortSignal) => {
    authorize(actor);
    validId(id);
    return checked(actor, await get('/api/users/' + id, signal), id);
  };
  const writable = async (actor: Scope, id: string) => {
    const target = await detail(actor, id);
    if (target.deletedAt)
      throw new ServiceError(t('Tài khoản đã xóa; hệ thống hiện không hỗ trợ khôi phục.'), 422);
    return target;
  };
  return {
    detail,
    async list(actor: Scope, filters: AccountFilters, signal?: AbortSignal) {
      authorize(actor);
      const role = filters.role
        ? parse(roleSchema, filters.role, t('Vai trò không hợp lệ.'), 400)
        : '';
      const orgId = actor.role === 'CenterAdmin' ? actor.orgId : filters.organizationId;
      const result = await searchWithoutAccents(
        filters.search,
        filters.page,
        async (term, page, bulk) => {
          const query = new URLSearchParams({
            page: String(page),
            pageSize: bulk ? '100' : '10',
            search: term,
          });
          if (role) query.set('role', role);
          if (filters.active) query.set('isActive', filters.active);
          if (filters.deleted) query.set('isDeleted', filters.deleted);
          if (orgId) query.set('organizationId', validId(orgId));
          return parse(pageSchema, await get('/api/users?' + query, signal));
        },
        (account) => [account.fullName, account.email, account.phoneNumber],
      );
      result.items.forEach((target) => {
        authorize(actor, target);
        if (filters.role && target.role !== filters.role)
          throw new ServiceError(t('Danh sách trả về không khớp vai trò đã chọn.'), 502);
      });
      return result;
    },
    // Active accounts of one role in the CenterAdmin's organization, for pickers instead of typed UUIDs.
    // complete=false means the org has more than the pages read; callers fall back to manual entry.
    async options(actor: Scope, role: 'Caregiver' | 'VisuallyImpaired', signal?: AbortSignal) {
      if (actor.role !== 'CenterAdmin' || !actor.orgId)
        throw new ServiceError(t('Chỉ quản trị trung tâm chọn từ danh sách tổ chức.'), 403);
      const items: Account[] = [];
      for (let page = 1; page <= 5; page++) {
        const query = new URLSearchParams({
          page: String(page),
          pageSize: '100',
          role,
          isActive: 'true',
          isDeleted: 'false',
          organizationId: validId(actor.orgId),
        });
        const result = parse(pageSchema, await get('/api/users?' + query, signal));
        result.items.forEach((target) => {
          authorize(actor, target);
          if (target.role !== role)
            throw new ServiceError(t('Danh sách trả về không khớp vai trò đã chọn.'), 502);
        });
        items.push(...result.items.filter((target) => target.isActive && !target.deletedAt));
        if (!result.hasNextPage) return { items, complete: true };
      }
      return { items, complete: false };
    },
    async create(actor: Scope, values: AccountInput) {
      authorize(actor);
      const basic = profile(values);
      const roleResult = roleSchema.safeParse(values.role);
      if (!roleResult.success) throw fieldError('role', t('Hãy chọn vai trò tài khoản.'));
      const role = roleResult.data;
      if (actor.role === 'CenterAdmin' && !['Caregiver', 'VisuallyImpaired'].includes(role))
        throw new ServiceError(t('Trung tâm chỉ tạo người chăm sóc hoặc người khiếm thị.'), 403);
      const organizationId =
        actor.role === 'CenterAdmin' ? actor.orgId : values.organizationId.trim();
      if (role !== 'Admin' && !organizationId)
        throw fieldError(
          'organizationId',
          t('Hãy chọn tổ chức; chỉ quản trị viên hệ thống mới không thuộc tổ chức.'),
        );
      const emailResult = z.string().trim().email().max(255).safeParse(values.email);
      if (!emailResult.success)
        throw fieldError('email', t('Email chưa đúng, ví dụ ten@gmail.com.'));
      const email = emailResult.data;
      // BR-70: a visually impaired user gets a password from the creator and proves the address
      // with the emailed code; everyone else sets their own password from the invitation email.
      const viu = role === 'VisuallyImpaired';
      let secret: { password: string; emailVerificationCode: string } | null = null;
      if (viu) {
        const passwordResult = passwordSchema.safeParse(values.password ?? '');
        if (!passwordResult.success)
          throw fieldError(
            'password',
            t('Mật khẩu cần ít nhất 8 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt.'),
          );
        const code = (values.emailVerificationCode ?? '').trim();
        if (!viuCodePattern.test(code))
          throw fieldError(
            'emailVerificationCode',
            t('Nhập mã gồm 6 chữ số đã gửi tới email của người khiếm thị.'),
          );
        secret = { password: passwordResult.data, emailVerificationCode: code };
      }
      if (organizationId) {
        validId(organizationId);
        const org = parse(
          z.object({
            id: z.string().uuid(),
            isActive: z.boolean(),
            deletedAt: z.string().nullable(),
          }),
          await get('/api/organizations/' + (actor.role === 'CenterAdmin' ? 'me' : organizationId)),
        );
        if (org.id !== organizationId || !org.isActive || org.deletedAt)
          throw new ServiceError(t('Tổ chức không hợp lệ hoặc không hoạt động.'), 403);
      }
      return checked(
        actor,
        await write(
          '/api/users',
          json('POST', {
            ...basic,
            email,
            ...secret,
            role,
            organizationId: organizationId || null,
          }),
        ),
      );
    },
    async update(actor: Scope, id: string, values: z.infer<typeof profileSchema>) {
      const data = profile(values);
      await writable(actor, id);
      return checked(actor, await write('/api/users/' + id, json('PUT', data)), id);
    },
    async status(actor: Scope, id: string, isActive: boolean) {
      authorize(actor);
      if (id === actor.id && !isActive) throw new ServiceError(t('Không thể tự vô hiệu hóa.'), 422);
      await writable(actor, id);
      return checked(
        actor,
        await write('/api/users/' + id + '/status', json('PATCH', { isActive })),
        id,
      );
    },
    async resetPassword(actor: Scope, id: string, newPassword: string) {
      const password = parse(
        passwordSchema,
        newPassword,
        t('Mật khẩu cần ít nhất 8 ký tự, chữ hoa/thường, số và ký tự đặc biệt.'),
        400,
      );
      await writable(actor, id);
      try {
        await write(
          '/api/users/' + id + '/reset-password',
          json('PATCH', { newPassword: password }),
        );
      } catch (error) {
        // BR-70: a password set by someone else does not prove the address.
        if (error instanceof ServiceError && error.code === 'ACCOUNT_NOT_ACTIVATED')
          throw new ServiceError(
            t(
              'Tài khoản chưa được kích hoạt nên không đặt mật khẩu thay được. Hãy dùng "Gửi lại lời mời" để người dùng tự đặt mật khẩu từ email.',
            ),
            error.status,
            {},
            error.code,
          );
        if (error instanceof ServiceError && error.code === 'EMAIL_NOT_VERIFIED')
          throw new ServiceError(
            t(
              'Tài khoản tự đăng ký này chưa xác thực email nên không đặt mật khẩu thay được. Người dùng cần mở email xác thực, hoặc dùng "Quên mật khẩu" ở trang đăng nhập.',
            ),
            error.status,
            {},
            error.code,
          );
        throw error;
      }
    },
    /** A new invitation email for an account that has not set its password yet (BR-70). */
    async resendInvitation(actor: Scope, id: string) {
      authorize(actor);
      await writable(actor, id);
      await write('/api/users/' + id + '/resend-invitation', { method: 'POST' });
    },
    async remove(actor: Scope, id: string) {
      if (actor.role !== 'Admin')
        throw new ServiceError(t('Chỉ quản trị viên hệ thống được xóa tài khoản.'), 403);
      if (id === actor.id) throw new ServiceError(t('Không thể tự xóa tài khoản.'), 422);
      await writable(actor, id);
      await write('/api/users/' + id, { method: 'DELETE' });
    },
    /** Admin: undo a soft delete within the BE window (30 days). The old password still works. */
    async restore(actor: Scope, id: string) {
      if (actor.role !== 'Admin')
        throw new ServiceError(t('Chỉ quản trị viên hệ thống được khôi phục tài khoản.'), 403);
      if (!z.string().uuid().safeParse(id).success)
        throw new ServiceError(t('Tài khoản không hợp lệ.'), 400);
      const result = parse(
        restoreSchema,
        await write('/api/users/' + id + '/restore', { method: 'PATCH' }),
      );
      if (result.user.id !== id)
        throw new ServiceError(t('Máy chủ trả về tài khoản khác với tài khoản đã chọn.'), 502);
      return result;
    },
  };
}
export const accountsApi = createAccountsApi();
