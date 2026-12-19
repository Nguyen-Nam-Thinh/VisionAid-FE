import { RefreshCw } from 'lucide-react';
import { PageJump } from '../../components/PageJump';
import { errorText } from '../../services/http/serverMessages';
import { formatPhone } from '../../services/api/phone';
import { t, msg, formatLocaleDateTime } from '../../i18n';
import { Toast } from '../../components/UI';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useSession } from '../../hooks/useService';
import {
  accountsApi,
  RESTORE_WINDOW_DAYS,
  type Account,
  type AccountFilters,
  type AccountInput,
  awaitingActivation,
} from '../../services/api/accounts';
import { ViuEmailCode } from '../../components/EmailVerification';
import { getOrganizationPool } from '../../services/api/licenses';
import { ServiceError } from '../../services/contracts';
import { Form, type FieldSpec } from '../../components/Form';
import { useNow } from '../../hooks/useNow';
import { Badge, Confirm, Dialog, PageHead, State } from '../../components/UI';
import { roles } from '../../constants/labels';
import type { Person } from '../../models/domain';
import { Link } from 'react-router-dom';
import { viuLicenseLabel } from '../../services/api/licenses';
import { useOwnOrgName } from '../../hooks/useOrgPeople';
import { FilterPanel } from '../../components/FilterPanel';
import { searchOrganizations } from '../../services/api/pickers';
import { organizationsApi } from '../../services/api/organizations';
import { collectPages } from '../../services/api/textSearch';

const profileFields: FieldSpec[] = [
  { key: 'fullName', label: msg('Họ và tên'), required: true, min: 2, max: 200 },
  {
    key: 'phoneNumber',
    label: msg('Điện thoại'),
    hint: msg('Để trống hoặc nhập số di động 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.'),
  },
];
const passwordFields: FieldSpec[] = [
  {
    key: 'password',
    label: msg('Mật khẩu mới'),
    type: 'password',
    required: true,
    hint: msg('Ít nhất 8 ký tự, có chữ hoa/thường, số và ký tự đặc biệt.'),
  },
  { key: 'confirmation', label: msg('Nhập lại mật khẩu'), type: 'password', required: true },
];
/**
 * A centre's new visually impaired user takes one license from the pool. Without a free one the
 * account cannot be created, so say so before a code is emailed to that person.
 */
async function ensureFreeLicense(actor: Person) {
  let pool;
  try {
    pool = await getOrganizationPool(actor);
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404)
      throw new ServiceError(
        t('Trung tâm chưa có gói dịch vụ Business nên chưa tạo được người khiếm thị.'),
        422,
      );
    throw error;
  }
  if (pool.status !== 'Active')
    throw new ServiceError(
      t('Kho suất sử dụng đang không hoạt động. Hãy gia hạn hoặc liên hệ quản trị hệ thống.'),
      422,
    );
  if (pool.availableLicenses <= 0)
    throw new ServiceError(
      t('Kho đã hết suất sử dụng. Hãy thu hồi một suất hoặc mua thêm gói trước khi tạo người mới.'),
      422,
    );
}
const viuCodeField: FieldSpec = {
  key: 'emailVerificationCode',
  label: msg('Mã xác thực email'),
  required: true,
  max: 6,
  autoComplete: 'one-time-code',
  hint: msg('6 chữ số trong email vừa gửi tới người khiếm thị.'),
};
export function ApiAccounts({ fixedRole }: { fixedRole?: 'Caregiver' | 'VisuallyImpaired' }) {
  const { data: user } = useSession();
  return user && ['Admin', 'CenterAdmin'].includes(user.role) ? (
    <Accounts key={user.id + user.orgId + fixedRole} actor={user} fixedRole={fixedRole} />
  ) : null;
}
function Accounts({
  actor,
  fixedRole,
}: {
  actor: Person;
  fixedRole?: 'Caregiver' | 'VisuallyImpaired';
}) {
  const cache = useQueryClient();
  const [filters, setFilters] = useState<AccountFilters>({
    page: 1,
    search: '',
    role: fixedRole || '',
    active: '',
    deleted: 'false',
    organizationId: '',
  });
  const [orgFilter, setOrgFilter] = useState('');
  // Organizations are few: the filter lists them all instead of asking for a typed name.
  const orgOptions = useQuery({
    queryKey: ['account-org-options', actor.id],
    queryFn: ({ signal }) =>
      collectPages((page) => organizationsApi.list(actor, page, '', '', 'false', signal)),
    enabled: actor.role === 'Admin',
    staleTime: 60000,
  });
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState('');
  const list = useQuery({
    queryKey: ['api-accounts', actor.id, actor.orgId, filters],
    queryFn: ({ signal }) => accountsApi.list(actor, filters, signal),
    refetchInterval: 30000,
  });
  const detail = useQuery({
    queryKey: ['api-account', actor.id, actor.orgId, selected],
    queryFn: ({ signal }) => accountsApi.detail(actor, selected, signal),
    enabled: !!selected,
    refetchInterval: 30000,
  });
  const filter = (values: Partial<AccountFilters>) => {
    setFilters((f) => ({ ...f, ...values, page: values.page || 1 }));
    setSelected('');
  };
  const refresh = async () => {
    await cache.invalidateQueries({
      predicate: (q) =>
        [
          'api-accounts',
          'api-account',
          'api-organization-members',
          'api-organization',
          'api-organizations',
          'api-users',
          'license-pool',
          'license-assignments',
        ].includes(String(q.queryKey[0])) && q.queryKey[1] === actor.id,
    });
  };
  return (
    <>
      <PageHead
        title={
          fixedRole === 'Caregiver'
            ? t('Nhân viên chăm sóc')
            : fixedRole
              ? t('Người khiếm thị')
              : t('Quản lý tài khoản')
        }
        description={
          fixedRole === 'Caregiver'
            ? t('Tài khoản nhân viên chăm sóc của trung tâm: tạo, sửa hồ sơ và khóa hoặc mở lại.')
            : fixedRole
              ? t('Người khiếm thị của trung tâm, cùng trạng thái tài khoản và suất sử dụng.')
              : t('Hồ sơ và trạng thái tài khoản trong phạm vi của bạn.')
        }
      />
      {notice && <Toast message={notice} onDismiss={() => setNotice('')} />}
      {creating && (
        <AccountEditor
          actor={actor}
          fixedRole={fixedRole}
          close={() => setCreating(false)}
          saved={async (account) => {
            setCreating(false);
            setSelected(account.id);
            setNotice(
              awaitingActivation(account)
                ? t(
                    'Đã tạo tài khoản cho {name}. Lời mời đặt mật khẩu đã được gửi tới {email}; tài khoản ở trạng thái Chờ kích hoạt cho tới khi người dùng đặt mật khẩu.',
                    { name: account.fullName, email: account.email },
                  )
                : t('Đã tạo tài khoản cho {name}.', { name: account.fullName }),
            );
            await refresh();
          }}
        />
      )}
      <section className="glass card stack">
        <FilterPanel
          active={
            [
              filters.search,
              !fixedRole && filters.role,
              filters.organizationId,
              filters.active,
              filters.deleted !== 'false',
            ].filter(Boolean).length
          }
          onApply={(form) => {
            const data = new FormData(form);
            filter({
              search: String(data.get('search') || '').trim(),
              ...(!fixedRole && { role: String(data.get('role') || '') }),
              organizationId: orgFilter,
              active: String(data.get('active') || ''),
              deleted: String(data.get('deleted') ?? 'false'),
            });
          }}
          onReset={() => {
            setOrgFilter('');
            filter({
              search: '',
              ...(!fixedRole && { role: '' }),
              organizationId: '',
              active: '',
              deleted: 'false',
            });
          }}
          tools={
            <button
              type="button"
              className="btn"
              disabled={list.isFetching}
              onClick={() => void refresh()}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {t('Tải lại')}
            </button>
          }
          extra={
            <button className="btn primary" onClick={() => setCreating(true)}>
              {t('Tạo tài khoản')}
            </button>
          }
        >
          <label className="field wide">
            {t('Tìm tài khoản')}
            <input
              name="search"
              defaultValue={filters.search}
              placeholder={t('Tên, email, điện thoại')}
            />
          </label>
          {!fixedRole && (
            <label className="field">
              {t('Vai trò')}
              <select name="role" defaultValue={filters.role}>
                <option value="">{t('Tất cả vai trò')}</option>
                {Object.entries(roles).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {actor.role === 'Admin' && (
            <label className="field">
              {t('Tổ chức')}
              <select value={orgFilter} onChange={(e) => setOrgFilter(e.target.value)}>
                <option value="">{t('Tất cả tổ chức')}</option>
                {[...(orgOptions.data ?? [])]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label className="field">
            {t('Trạng thái')}
            <select name="active" defaultValue={filters.active}>
              <option value="">{t('Tất cả trạng thái')}</option>
              <option value="true">{t('Đang hoạt động')}</option>
              <option value="false">{t('Vô hiệu hóa')}</option>
            </select>
          </label>
          {/* Only a system administrator can restore deleted accounts, so only they look for them. */}
          {actor.role === 'Admin' && (
            <label className="field">
              {t('Tài khoản đã xóa')}
              <select name="deleted" defaultValue={filters.deleted}>
                <option value="false">{t('Không hiện')}</option>
                <option value="true">{t('Chỉ hiện tài khoản đã xóa (để khôi phục)')}</option>
                <option value="">{t('Hiện cả tài khoản đã xóa')}</option>
              </select>
            </label>
          )}
        </FilterPanel>
        <State loading={list.isPending} error={list.error} retry={() => list.refetch()}>
          {list.data && (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Họ tên')}</th>
                      <th>Email</th>
                      {/* A page for one role (staff, care recipients) needs no role column. */}
                      {!fixedRole && <th>{t('Vai trò')}</th>}
                      <th>{t('Trạng thái')}</th>
                      <th>{t('Thao tác')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.data.items.map((account) => (
                      <tr key={account.id}>
                        <td>{account.fullName}</td>
                        <td>{account.email}</td>
                        {!fixedRole && <td>{roles[account.role]}</td>}
                        <td>
                          <AccountStatus account={account} />
                        </td>
                        <td>
                          <button
                            className="btn"
                            aria-label={t('Xem tài khoản ') + account.email}
                            onClick={() => setSelected(account.id)}
                          >
                            {t('Chi tiết')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!list.data.items.length && (
                  <p className="empty">{t('Không có tài khoản nào để hiển thị.')}</p>
                )}
              </div>
              <div className="row pagination">
                <span>
                  {t('{totalCount} kết quả · Trang {page}/{p4}', {
                    totalCount: list.data.totalCount,
                    page: list.data.page,
                    p4: Math.max(1, list.data.totalPages),
                  })}
                </span>
                {(list.data.hasPreviousPage || list.data.hasNextPage) && (
                  <button
                    className="btn"
                    disabled={list.isFetching || !list.data.hasPreviousPage}
                    onClick={() => filter({ page: filters.page - 1 })}
                  >
                    {t('Trang trước')}
                  </button>
                )}
                {(list.data.hasPreviousPage || list.data.hasNextPage) && (
                  <button
                    className="btn"
                    disabled={list.isFetching || !list.data.hasNextPage}
                    onClick={() => filter({ page: filters.page + 1 })}
                  >
                    {t('Trang sau')}
                  </button>
                )}
                <PageJump
                  page={list.data.page}
                  pages={list.data.totalPages}
                  busy={list.isFetching}
                  onGo={(n) => {
                    filter({ page: n });
                  }}
                />
              </div>
            </>
          )}
        </State>
      </section>
      {selected && (
        <Dialog title={t('Chi tiết tài khoản')} onClose={() => setSelected('')}>
          <State loading={detail.isPending} error={detail.error} retry={() => detail.refetch()}>
            {detail.data && (
              <AccountDetails
                key={detail.data.id}
                actor={actor}
                account={detail.data}
                refresh={refresh}
                removed={() => {
                  setSelected('');
                  // Deleted accounts leave the default list, so say where to find them again.
                  setNotice(
                    actor.role === 'Admin'
                      ? t(
                          'Đã xóa tài khoản. Muốn khôi phục trong {days} ngày: mở Bộ lọc, ở ô Tài khoản đã xóa chọn "Chỉ hiện tài khoản đã xóa", rồi bấm Chi tiết → Khôi phục tài khoản.',
                          { days: RESTORE_WINDOW_DAYS },
                        )
                      : t(
                          'Đã xóa tài khoản. Quản trị viên hệ thống có thể khôi phục trong {days} ngày.',
                          { days: RESTORE_WINDOW_DAYS },
                        ),
                  );
                }}
              />
            )}
          </State>
        </Dialog>
      )}
    </>
  );
}
function AccountStatus({ account }: { account: Account }) {
  return (
    <>
      <Badge tone={account.isActive ? 'green' : 'amber'}>
        {account.deletedAt
          ? t('Đã xóa')
          : account.isActive
            ? t('Đang hoạt động')
            : t('Vô hiệu hóa')}
      </Badge>
      {/* BR-70: the owner has not opened the invitation or verification email yet. */}
      {awaitingActivation(account) && (
        <>
          {' '}
          <Badge tone="amber">{t('Chờ kích hoạt')}</Badge>
        </>
      )}
    </>
  );
}
function AccountEditor({
  actor,
  account,
  fixedRole,
  close,
  saved,
}: {
  actor: Person;
  account?: Account;
  fixedRole?: 'Caregiver' | 'VisuallyImpaired';
  close: () => void;
  saved: (account: Account) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const orgName = useOwnOrgName(actor);
  // The role decides the form (BR-70): a visually impaired user gets a password from the creator
  // and an emailed code; everyone else sets their own password from an invitation email.
  const [role, setRole] = useState<string>(fixedRole ?? '');
  const viu = role === 'VisuallyImpaired';
  const [viuEmail, setViuEmail] = useState('');
  const fields: FieldSpec[] = account
    ? profileFields
    : [
        ...(viu
          ? [viuCodeField]
          : [{ key: 'email', label: 'Email', type: 'email' as const, required: true, max: 255 }]),
        ...profileFields,
        // A new account gets its first password, not a "new" one.
        ...(viu ? [{ ...passwordFields[0], label: msg('Mật khẩu') }, passwordFields[1]] : []),
        // A system administrator belongs to no organization; every other role needs one.
        ...(actor.role === 'Admin' && role !== 'Admin'
          ? [
              {
                key: 'organizationId',
                label: t('Tổ chức'),
                type: 'search' as const,
                required: true,
                search: searchOrganizations(actor),
                searchKey: ['account-org', actor.id],
                hint: t('Chọn tổ chức đang hoạt động.'),
              },
            ]
          : []),
      ];
  return (
    <Dialog
      title={account ? t('Sửa hồ sơ tài khoản') : t('Tạo tài khoản')}
      onClose={() => {
        if (!busy) close();
      }}
    >
      {account && (
        <p>
          {t('Email, vai trò và tổ chức giữ nguyên: {email} · {p3}', {
            email: account.email,
            p3: roles[account.role],
          })}
        </p>
      )}
      {!account && actor.role === 'CenterAdmin' && (
        <div className="stack">
          <p>
            {t('Tổ chức: {p1} · Vai trò: {p3}', {
              p1: orgName ?? t('Tổ chức của bạn'),
              p3: roles[fixedRole || 'Caregiver'],
            })}
          </p>
          {fixedRole === 'VisuallyImpaired' ? (
            <p>
              {t(
                'Mỗi người khiếm thị dùng một suất. Tổ chức cần gói dịch vụ đang hoạt động và còn suất; nếu không cấp được suất, tài khoản sẽ không được tạo.',
              )}{' '}
              <Link to="/center-admin/licenses">{t('Xem kho suất sử dụng')}</Link>.
            </p>
          ) : (
            <p>{t('Nhân viên chăm sóc không tính vào số suất sử dụng của tổ chức.')}</p>
          )}
        </div>
      )}
      {!account && !fixedRole && (
        <label className="field">
          {t('Vai trò tài khoản')} *
          <select
            required
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setViuEmail('');
            }}
          >
            <option value="">{t('Chọn vai trò')}</option>
            {Object.entries(roles)
              .filter(
                ([value]) =>
                  actor.role === 'Admin' || ['Caregiver', 'VisuallyImpaired'].includes(value),
              )
              .map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      )}
      {!account && role && !viu && (
        <p className="notice">
          {t(
            'Không cần đặt mật khẩu. Người dùng sẽ nhận email mời và tự đặt mật khẩu (liên kết có hiệu lực 72 giờ). Trước đó tài khoản ở trạng thái Chờ kích hoạt.',
          )}
        </p>
      )}
      {!account && viu && (
        <ViuEmailCode
          email={viuEmail}
          onSent={setViuEmail}
          beforeSend={actor.role === 'CenterAdmin' ? () => ensureFreeLicense(actor) : undefined}
        />
      )}
      {(account || (role && (!viu || viuEmail))) && (
        <Form
          key={role + viuEmail}
          fields={fields}
          initial={
            account
              ? {
                  fullName: account.fullName,
                  phoneNumber: account.phoneNumber || '',
                }
              : {}
          }
          submit={account ? t('Lưu hồ sơ') : t('Tạo tài khoản')}
          onSubmit={async (values) => {
            if (!account && viu && values.password !== values.confirmation)
              throw new Error(t('Mật khẩu nhập lại không khớp.'));
            setBusy(true);
            try {
              const profile = {
                fullName: String(values.fullName),
                phoneNumber: String(values.phoneNumber),
                // The picture is uploaded by its owner on the profile page; keep what is there.
                avatarUrl: account?.avatarUrl ?? '',
              };
              const result = account
                ? await accountsApi.update(actor, account.id, profile)
                : await accountsApi.create(actor, {
                    ...profile,
                    email: viu ? viuEmail : String(values.email),
                    ...(viu && {
                      password: String(values.password),
                      emailVerificationCode: String(values.emailVerificationCode),
                    }),
                    role: role as AccountInput['role'],
                    organizationId: String(values.organizationId || ''),
                  });
              await saved(result);
            } catch (error) {
              if (
                !account &&
                actor.role === 'CenterAdmin' &&
                viu &&
                [402, 422].includes((error as { status?: number }).status || 0) &&
                // A message that already names the license pool problem needs no extra hint.
                !(error as { code?: string }).code?.startsWith('LICENSE_POOL')
              )
                throw new Error(
                  t(
                    '{p0} Kiểm tra dữ liệu và kho suất sử dụng; nếu hết suất, mua thêm gói Business rồi thử lại.',
                    { p0: errorText(error, t('Không thể tạo tài khoản.')) },
                  ),
                  { cause: error },
                );
              if ((error as { status?: number }).status! >= 500)
                throw new Error(
                  t(
                    'Chưa xác nhận được kết quả lưu. Đóng hộp thoại và tải lại hoặc tìm theo email trước khi gửi lại để tránh tạo trùng tài khoản.',
                  ),
                  { cause: error },
                );
              throw error;
            } finally {
              if (!account && actor.role === 'CenterAdmin')
                await cache.invalidateQueries({
                  predicate: (q) =>
                    ['license-pool', 'license-assignments'].includes(String(q.queryKey[0])) &&
                    q.queryKey[1] === actor.id,
                });
              setBusy(false);
            }
          }}
        />
      )}
    </Dialog>
  );
}
function AccountDetails({
  actor,
  account,
  refresh,
  removed,
}: {
  actor: Person;
  account: Account;
  refresh: () => Promise<void>;
  removed: () => void;
}) {
  const auth = useAuth();
  const cache = useQueryClient();
  const [edit, setEdit] = useState(false);
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<'activate' | 'deactivate' | 'delete' | null>(null);
  const [restoring, setRestoring] = useState(false);
  const now = useNow();
  const [notice, setNotice] = useState('');
  const orgName = useOwnOrgName(actor);
  // Admin may open accounts of any organization: name it from the org record, never the raw id.
  const otherOrg = !!account.organizationId && account.organizationId !== actor.orgId;
  const org = useQuery({
    queryKey: ['api-account-org', actor.id, account.organizationId],
    queryFn: ({ signal }) => organizationsApi.detail(actor, account.organizationId!, signal),
    enabled: actor.role === 'Admin' && otherOrg,
    staleTime: 5 * 60000,
    retry: false,
  });
  const orgLabel = !account.organizationId
    ? t('Không thuộc tổ chức')
    : (otherOrg ? org.data?.name : orgName) ||
      (org.isPending && otherOrg ? t('Đang tải…') : t('Một tổ chức'));
  const resendInvitation = async () => {
    setBusy(true);
    try {
      await accountsApi.resendInvitation(actor, account.id);
      setNotice(
        t('Đã gửi lời mời mới tới {email}. Liên kết trong email cũ không còn dùng được.', {
          email: account.email,
        }),
      );
    } catch (error) {
      setNotice(errorText(error, t('Không gửi được lời mời.')));
    } finally {
      setBusy(false);
    }
  };
  const initials = account.fullName
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
  return (
    <section className="stack account-detail">
      <header className="account-detail-head">
        <span className="avatar account-detail-avatar" aria-hidden="true">
          {initials}
        </span>
        <div className="account-detail-title">
          <h2>{account.fullName}</h2>
          <span className="muted">{roles[account.role]}</span>
        </div>
        <AccountStatus account={account} />
      </header>
      <dl className="record-details">
        <div>
          <dt>Email</dt>
          <dd>{account.email}</dd>
        </div>
        <div>
          <dt>{t('Số điện thoại')}</dt>
          <dd>{formatPhone(account.phoneNumber) || t('Chưa có điện thoại')}</dd>
        </div>
        <div>
          <dt>{t('Tổ chức')}</dt>
          <dd>{orgLabel}</dd>
        </div>
        <div>
          <dt>{t('Ảnh đại diện')}</dt>
          <dd>{account.avatarUrl ? t('Đã có') : t('Chưa có')}</dd>
        </div>
        {account.role === 'VisuallyImpaired' && (
          <div>
            <dt>{t('Gói dịch vụ')}</dt>
            <dd className="stack account-detail-license">
              <span>
                <Badge tone={account.licenseStatus === 'Active' ? 'green' : 'amber'}>
                  {viuLicenseLabel(account.licenseStatus)}
                </Badge>
                {account.licenseExpiresAt && (
                  <span className="muted">
                    {' '}
                    {t('· hết hạn ngày {p0}', {
                      p0: formatLocaleDateTime(account.licenseExpiresAt, {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      }),
                    })}
                  </span>
                )}
              </span>
              {actor.role === 'CenterAdmin' && (
                <Link className="btn small" to="/center-admin/licenses">
                  {t('Quản lý cấp và thu hồi')}
                </Link>
              )}
            </dd>
          </div>
        )}
      </dl>
      {notice && <Toast message={notice} onDismiss={() => setNotice('')} />}
      {awaitingActivation(account) && (
        <p className="notice">
          {account.role === 'Caregiver' && !account.organizationId
            ? t(
                'Tài khoản chưa xác thực email. Người dùng cần mở liên kết trong email xác thực, hoặc dùng "Quên mật khẩu" ở trang đăng nhập.',
              )
            : t(
                'Tài khoản chưa kích hoạt: người dùng cần mở email mời và tự đặt mật khẩu. Nếu email đã hết hạn hoặc bị thất lạc, hãy gửi lại lời mời.',
              )}
        </p>
      )}
      {account.deletedAt ? (
        <div className="stack">
          <p>
            {t('Tài khoản đã xóa lúc {time}.', { time: formatLocaleDateTime(account.deletedAt) })}{' '}
            {now - Date.parse(account.deletedAt) > RESTORE_WINDOW_DAYS * 86_400_000
              ? t('Đã quá {days} ngày nên máy chủ có thể không cho khôi phục.', {
                  days: RESTORE_WINDOW_DAYS,
                })
              : t('Có thể khôi phục trong {days} ngày kể từ lúc xóa.', {
                  days: RESTORE_WINDOW_DAYS,
                })}
          </p>
          {actor.role === 'Admin' && (
            <div className="row account-detail-actions">
              <button className="btn" onClick={() => setRestoring(true)}>
                {t('Khôi phục tài khoản')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="row account-detail-actions">
          <button className="btn" onClick={() => setEdit(true)}>
            {t('Sửa hồ sơ tài khoản')}
          </button>
          {awaitingActivation(account) ? (
            <button className="btn" disabled={busy} onClick={() => void resendInvitation()}>
              {t('Gửi lại lời mời')}
            </button>
          ) : (
            <button className="btn" onClick={() => setReset(true)}>
              {t('Đặt lại mật khẩu')}
            </button>
          )}
          {account.id !== actor.id && (
            <button
              className="btn"
              onClick={() => setAction(account.isActive ? 'deactivate' : 'activate')}
            >
              {account.isActive ? t('Vô hiệu hóa tài khoản') : t('Kích hoạt tài khoản')}
            </button>
          )}
          {actor.role === 'Admin' && account.id !== actor.id && (
            <button className="btn danger" onClick={() => setAction('delete')}>
              {t('Xóa tài khoản')}
            </button>
          )}
        </div>
      )}
      {edit && !account.deletedAt && (
        <AccountEditor
          actor={actor}
          account={account}
          close={() => setEdit(false)}
          saved={async () => {
            setEdit(false);
            setNotice(t('Đã cập nhật hồ sơ.'));
            await refresh();
            if (account.id === actor.id) await cache.invalidateQueries({ queryKey: ['session'] });
          }}
        />
      )}
      {action && !account.deletedAt && (
        <Confirm
          title={
            action === 'delete'
              ? t('Xóa tài khoản')
              : action === 'activate'
                ? t('Kích hoạt tài khoản')
                : t('Vô hiệu hóa tài khoản')
          }
          description={
            action === 'activate'
              ? t(
                  '{name} ({email}) sẽ đăng nhập lại được. Tổ chức của tài khoản cũng phải đang hoạt động.',
                  { name: account.fullName, email: account.email },
                )
              : action === 'delete'
                ? t(
                    '{name} ({email}) sẽ bị đăng xuất khỏi mọi thiết bị và không nhận thông báo nữa. Quản trị viên hệ thống có thể khôi phục tài khoản trong {days} ngày.',
                    { name: account.fullName, email: account.email, days: RESTORE_WINDOW_DAYS },
                  )
                : t(
                    '{name} ({email}) sẽ bị đăng xuất khỏi mọi thiết bị, không đăng nhập được và không nhận thông báo nữa.',
                    { name: account.fullName, email: account.email },
                  )
          }
          onClose={() => setAction(null)}
          onConfirm={async () => {
            if (action === 'delete') {
              await accountsApi.remove(actor, account.id);
              removed();
            } else {
              await accountsApi.status(actor, account.id, action === 'activate');
              setNotice(t('Đã cập nhật trạng thái.'));
            }
            await refresh();
          }}
        />
      )}
      {restoring && account.deletedAt && (
        <Confirm
          title={t('Khôi phục tài khoản')}
          description={t(
            '{email}: mở lại tài khoản, đăng nhập bằng mật khẩu cũ, giữ nguyên liên kết và dữ liệu còn lưu. Dữ liệu đã bị xóa theo thời hạn lưu trữ sẽ không lấy lại được.',
            { email: account.email },
          )}
          onClose={() => setRestoring(false)}
          onConfirm={async () => {
            const result = await accountsApi.restore(actor, account.id);
            setNotice(
              result.needsLicense
                ? t(
                    'Đã khôi phục tài khoản. Kho của tổ chức hết suất nên người dùng chưa có gói dịch vụ; trung tâm cần cấp một suất, trước đó chỉ dùng được SOS.',
                  )
                : t('Đã khôi phục tài khoản.'),
            );
            await refresh();
          }}
        />
      )}
      {reset && !account.deletedAt && (
        <Dialog
          title={t('Đặt lại mật khẩu')}
          onClose={() => {
            if (!busy) setReset(false);
          }}
        >
          <p>
            {t(
              'Tài khoản: {email}. Đặt lại mật khẩu sẽ đăng xuất người dùng khỏi mọi thiết bị; họ cần đăng nhập lại.',
              { email: account.email },
            )}
          </p>
          <Form
            fields={passwordFields}
            submit={t('Xác nhận đặt lại mật khẩu')}
            onSubmit={async (values) => {
              if (values.password !== values.confirmation)
                throw new Error(t('Mật khẩu nhập lại không khớp.'));
              setBusy(true);
              try {
                await accountsApi.resetPassword(actor, account.id, String(values.password));
                setReset(false);
                setNotice(t('Đã đặt lại mật khẩu; người dùng cần đăng nhập lại.'));
                if (account.id === actor.id) await auth.logout();
                else await refresh();
              } finally {
                setBusy(false);
              }
            }}
          />
        </Dialog>
      )}
    </section>
  );
}
