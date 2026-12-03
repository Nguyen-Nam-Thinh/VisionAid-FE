import { t, msg, formatMoney } from '../../i18n';
import { z } from 'zod';
import { apiGet, apiWrite } from './adapter';
import { ServiceError } from '../contracts';
import type { Fields, Person } from '../../models/domain';

const integer = z.number().int().min(1).max(2147483647);
// BE stores numeric(12,2); reject silent rounding and database overflow before writing.
const money = z
  .number()
  .finite()
  .min(0)
  .max(9999999999.99)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 0.0002, {
    error: () => t('Giá có tối đa 2 chữ số thập phân.'),
  });
const fields = z.object({
  name: z.string().trim().min(1).max(200),
  priceMonthly: money,
  priceYearly: money
    .refine((value) => value > 0, { error: () => t('Giá năm phải lớn hơn 0.') })
    .nullable(),
  currency: z.string().trim().min(1).max(10),
  maxViuPerLicense: integer,
  includedLicenses: integer,
  trialDays: z.number().int().min(0).max(2147483647),
  durationDays: integer,
  featureFlags: z.record(z.string(), z.boolean()),
});
const identity = {
  code: z.string().regex(/^[A-Z0-9_]{1,50}$/),
  packageType: z.enum(['Personal', 'Business']),
};
const packageSchema = fields.extend({
  ...identity,
  id: z.string().uuid(),
  isActive: z.boolean(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
const pageSchema = z.object({
  items: z.array(packageSchema),
  page: integer,
  pageSize: integer,
  totalCount: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
  hasNextPage: z.boolean(),
  hasPreviousPage: z.boolean(),
});
export type LicensePackage = z.infer<typeof packageSchema>;
type Actor = Pick<Person, 'role' | 'orgId'>;
export const canBrowsePackages = (actor: Actor) =>
  actor.role === 'Admin' ||
  actor.role === 'CenterAdmin' ||
  (actor.role === 'Caregiver' && !actor.orgId);
export const packageForActor = (actor: Actor, item: LicensePackage) =>
  actor.role === 'Admin' ||
  (item.isActive && item.packageType === (actor.role === 'CenterAdmin' ? 'Business' : 'Personal'));
function check(actor: Actor, admin = false, id?: string) {
  if (!canBrowsePackages(actor) || (admin && actor.role !== 'Admin'))
    throw new ServiceError(t('Bạn không có quyền quản lý gói này.'), 403);
  if (id && !z.string().uuid().safeParse(id).success)
    throw new ServiceError(t('Mã gói không hợp lệ.'), 400);
}
function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new ServiceError(t('Dữ liệu gói không hợp lệ. Hãy tải lại.'), 502);
  return result.data;
}
/** Package features shown as checkboxes; the key is the flag name BE stores. */
export const packageFeatures = [
  {
    flag: 'webrtc',
    label: msg('Gọi thoại và video với người khiếm thị'),
    hint: msg('Người chăm sóc gọi thoại hoặc video tới điện thoại của người khiếm thị.'),
  },
  {
    flag: 'ai_navigation',
    label: msg('Dẫn đường bằng AI'),
    hint: msg('Điện thoại nhận hướng dẫn tránh vật cản từ máy chủ.'),
  },
  {
    flag: 'fleet_map',
    label: msg('Bản đồ theo dõi cả trung tâm'),
    hint: msg('Hiện chỉ để ghi nhận trong gói; quản trị trung tâm vẫn luôn xem được bản đồ.'),
  },
] as const;
export function packageInput(values: Fields, current?: LicensePackage) {
  let featureFlags: unknown;
  try {
    featureFlags = JSON.parse(String(values.featureFlags || '{}'));
  } catch {
    throw new ServiceError(
      t('Danh sách tính năng không đúng định dạng. Mỗi tính năng chỉ được Bật hoặc Tắt.'),
      400,
      {
        featureFlags: t('Dữ liệu không đúng định dạng.'),
      },
    );
  }
  const annual = String(values.priceYearly ?? '').trim();
  // Empty yearly price is sent as null: BE clears it, and the package is sold monthly only.
  const schema = current ? fields.extend({ isActive: z.boolean() }) : fields.extend(identity);
  const result = schema.safeParse({
    ...values,
    featureFlags,
    priceYearly: annual ? Number(annual) : null,
  });
  if (!result.success)
    throw new ServiceError(
      t(
        'Kiểm tra thông tin gói: giá hợp lệ, số lượng/ngày là số nguyên và danh sách tính năng chỉ chứa true/false.',
      ),
      400,
      Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message])),
    );
  return result.data;
}
// BE keeps the trial / default packages; DbSeeder would re-create them anyway (422 PACKAGE_PROTECTED).
const SYSTEM_PACKAGE_CODES = ['PERSONAL', 'BUSINESS'];
export const canDeletePackage = (item: Pick<LicensePackage, 'code'>) =>
  !SYSTEM_PACKAGE_CODES.includes(item.code.toUpperCase());
export function createPackagesApi(get = apiGet, write = apiWrite) {
  return {
    async list(actor: Actor, page: number, active: string, signal?: AbortSignal) {
      check(actor);
      const query = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (actor.role === 'Admin' && ['true', 'false'].includes(active))
        query.set('isActive', active);
      return parse(pageSchema, await get('/api/licenses/packages?' + query, signal));
    },
    async detail(actor: Actor, id: string, signal?: AbortSignal) {
      check(actor, true, id);
      const item = parse(packageSchema, await get('/api/licenses/packages/' + id, signal));
      if (item.id !== id) throw new ServiceError(t('Máy chủ trả về sai gói.'), 502);
      return item;
    },
    async save(actor: Actor, values: Fields, current?: LicensePackage) {
      check(actor, true, current?.id);
      const body = packageInput(values, current);
      const item = parse(
        packageSchema,
        await write('/api/licenses/packages' + (current ? '/' + current.id : ''), {
          method: current ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
      if (current && item.id !== current.id)
        throw new ServiceError(t('Máy chủ trả về sai gói. Tải lại trước khi thao tác tiếp.'), 502);
      return item;
    },
    /** BE 6a56712: hard-delete a package nobody ever bought; used ones must be stopped instead. */
    async remove(actor: Actor, item: LicensePackage) {
      check(actor, true, item.id);
      if (!canDeletePackage(item))
        throw new ServiceError(
          t('Gói hệ thống không thể xóa. Hãy ngừng bán nếu không dùng nữa.'),
          422,
        );
      try {
        await write('/api/licenses/packages/' + item.id, { method: 'DELETE' });
      } catch (error) {
        if (error instanceof ServiceError && error.code === 'PACKAGE_IN_USE')
          throw new ServiceError(
            t(
              'Gói đã có người mua hoặc đang được dùng. Hãy bỏ chọn “Đang mở bán” để ngừng bán thay vì xóa.',
            ),
            409,
            undefined,
            error.code,
          );
        if (error instanceof ServiceError && error.code === 'PACKAGE_PROTECTED')
          throw new ServiceError(
            t('Gói hệ thống không thể xóa. Hãy ngừng bán nếu không dùng nữa.'),
            422,
            undefined,
            error.code,
          );
        throw error;
      }
    },
  };
}
export const packagesApi = createPackagesApi();
export const packagePrice = (amount: number, currency: string) => formatMoney(amount, currency);
