import { packageName, packageTitle, serverValue } from '../../constants/serverValues';
import { RefreshCw } from 'lucide-react';
import { PageJump } from '../../components/PageJump';
import { t, msg, labelMap, formatMoney } from '../../i18n';
import { Toast, CardActions } from '../../components/UI';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../hooks/useService';
import { useLimit } from '../../hooks/useLimit';
import { PackageCheckout } from './ApiPayments';
import { isPersonalCaregiver } from '../../services/api/licenses';
import { canCheckout, canPay } from '../../services/api/payments';
import { Form, type FieldSpec } from '../../components/Form';
import { Confirm, Dialog, PageHead, State } from '../../components/UI';
import {
  packagesApi,
  canBrowsePackages,
  canDeletePackage,
  packageForActor,
  packagePrice,
  packageFeatures,
  type LicensePackage,
} from '../../services/api/packages';
import type { Person } from '../../models/domain';

const packageTypeLabels: Record<string, string> = labelMap({
  Personal: msg('Dành cho gia đình'),
  Business: msg('Dành cho trung tâm'),
});

const editorFields: FieldSpec[] = [
  { key: 'name', label: msg('Tên gói'), required: true, max: 200 },
  {
    key: 'priceMonthly',
    label: msg('Giá mỗi kỳ (VND)'),
    type: 'number',
    min: 0,
    required: true,
    // 4500000 is easy to mistype; read it back as 4.500.000 ₫.
    echo: (value) => (Number.isFinite(Number(value)) ? formatMoney(Number(value), 'VND', 0) : ''),
  },
  {
    key: 'priceYearly',
    label: msg('Giá năm (VND)'),
    echo: (value) =>
      String(value ?? '').trim() !== '' && Number.isFinite(Number(value))
        ? formatMoney(Number(value), 'VND', 0)
        : '',
    hint: msg(
      'Để trống để bỏ giá năm; gói khi đó chỉ bán theo tháng. Giá năm chưa dùng để thanh toán trên Web.',
    ),
  },
  // PayOS charges in đồng only, so the currency is a fixed choice instead of free text.
  {
    key: 'currency',
    label: msg('Đơn vị tiền tệ'),
    type: 'select',
    required: true,
    options: [{ value: 'VND', label: msg('VND (đồng Việt Nam)') }],
  },
  {
    key: 'maxViuPerLicense',
    label: msg('Số người khiếm thị trên mỗi suất'),
    type: 'number',
    min: 1,
    step: 1,
    required: true,
    hint: msg(
      'Số người khiếm thị của gói gia đình vẫn theo cấu hình hệ thống; ô này không thay đổi giới hạn đó.',
    ),
  },
  {
    key: 'includedLicenses',
    label: msg('Số suất sử dụng đi kèm'),
    type: 'number',
    min: 1,
    step: 1,
    required: true,
  },
  {
    key: 'trialDays',
    label: msg('Số ngày dùng thử'),
    type: 'number',
    min: 0,
    step: 1,
    required: true,
  },
  {
    key: 'durationDays',
    label: msg('Thời hạn gói (ngày)'),
    type: 'number',
    min: 1,
    step: 1,
    required: true,
  },
  // Package features as plain checkboxes; BE stores them as true/false flags.
  ...packageFeatures.map(({ flag, label, hint }): FieldSpec => ({
    key: 'flag_' + flag,
    label,
    hint,
    type: 'checkbox',
  })),
];
/** Turns the feature checkboxes back into the flags object, keeping flags this form does not show. */
function withFlags(values: Record<string, unknown>, current?: LicensePackage) {
  const featureFlags: Record<string, boolean> = { ...(current?.featureFlags ?? {}) };
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (key.startsWith('flag_')) featureFlags[key.slice(5)] = value === true;
    else rest[key] = value;
  }
  return { ...rest, featureFlags: JSON.stringify(featureFlags) };
}
const featureInitial = (flags: Record<string, boolean>) =>
  Object.fromEntries(packageFeatures.map(({ flag }) => ['flag_' + flag, flags[flag] === true]));
export function ApiPackages({ admin = false }: { admin?: boolean }) {
  const { data: actor } = useSession();
  return actor ? (
    <Packages key={actor.id + actor.role + actor.orgId + admin} actor={actor} admin={admin} />
  ) : null;
}
function Packages({ actor, admin }: { actor: Person; admin: boolean }) {
  const maxVius = useLimit('caregiving.max_vius_per_caregiver');
  const personal = isPersonalCaregiver(actor);
  const buyer = canPay(actor);
  const [checkout, setCheckout] = useState<LicensePackage | null>(null);
  const allowed = canBrowsePackages(actor) && (!admin || actor.role === 'Admin');
  const [page, setPage] = useState(1);
  const [active, setActive] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<LicensePackage | null>(null);
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ['license-packages', actor.id, actor.role, actor.orgId, page, active],
    queryFn: ({ signal }) => packagesApi.list(actor, page, active, signal),
    enabled: allowed,
    refetchInterval: selected ? false : 60000,
  });
  if (!allowed)
    return (
      <p className="notice">
        {t('Tài khoản này không cần chọn gói cá nhân. Gói dịch vụ do tổ chức quản lý.')}
      </p>
    );
  const items = query.data?.items.filter((p) => admin || packageForActor(actor, p)) ?? [];
  return (
    <>
      <PageHead
        title={t('Gói dịch vụ')}
        description={
          admin
            ? t('Tạo gói, đặt giá và mở bán hoặc ngừng bán.')
            : personal
              ? t('Chọn gói dành cho gia đình và thanh toán qua PayOS.')
              : t('Chọn gói dành cho trung tâm và thanh toán qua PayOS.')
        }
      />
      {notice && <Toast message={notice} onDismiss={() => setNotice('')} />}
      <section className="glass card stack">
        <CardActions>
          {admin && (
            <button
              className="btn primary"
              onClick={() => {
                setNotice('');
                setSelected('new');
              }}
            >
              {t('Thêm gói')}
            </button>
          )}
        </CardActions>
        <div className="row">
          {admin && (
            <label className="field">
              {t('Trạng thái gói')}
              <select
                value={active}
                onChange={(e) => {
                  setActive(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t('Tất cả')}</option>
                <option value="true">{t('Đang bán')}</option>
                <option value="false">{t('Ngừng bán')}</option>
              </select>
            </label>
          )}
          <button
            aria-label={t('Tải lại danh mục')}
            className="btn"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={16} aria-hidden="true" />
            {t('Tải lại')}
          </button>
        </div>
        <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
          {/* Buyers see one card per plan; the Admin keeps the comparison table. */}
          {!admin && !items.length && <p className="empty">{t('Không có gói nào để hiển thị.')}</p>}
          {!admin && (
            <div className="package-cards">
              {items.map((p) => (
                <article key={p.id} className="package-card stack">
                  <header>
                    <h2>{packageTitle(p.name)}</h2>
                    <p className="package-meta">{serverValue(p.packageType, packageTypeLabels)}</p>
                  </header>
                  <p>
                    <strong className="package-price">
                      {packagePrice(p.priceMonthly, p.currency)}
                    </strong>{' '}
                    <span className="muted">
                      {t('cho {durationDays} ngày', { durationDays: p.durationDays })}
                    </span>
                  </p>
                  <ul className="package-facts">
                    <li>
                      {p.packageType === 'Personal'
                        ? t('Tối đa {max} người khiếm thị theo chính sách gói gia đình', {
                            max: maxVius,
                          })
                        : t('{includedLicenses} suất sử dụng đi kèm', {
                            includedLicenses: p.includedLicenses,
                          })}
                    </li>
                    <li>
                      {p.trialDays
                        ? t('Dùng thử: {trialDays} ngày', { trialDays: p.trialDays })
                        : t('Không có dùng thử')}
                    </li>
                    {p.priceYearly !== null && (
                      <li>
                        {t('Giá năm tham khảo: {p1}', {
                          p1: packagePrice(p.priceYearly, p.currency),
                        })}
                      </li>
                    )}
                  </ul>
                  {buyer &&
                    (canCheckout(p, actor) ? (
                      <div className="row">
                        <button className="btn primary" onClick={() => setCheckout(p)}>
                          {t('Chọn gói {name}', { name: packageName(p.name) })}
                        </button>
                      </div>
                    ) : (
                      <p className="muted">{t('Gói chưa hỗ trợ thanh toán trực tuyến.')}</p>
                    ))}
                </article>
              ))}
            </div>
          )}
          {admin && (
            <div className="table-scroll">
              <table className="package-table">
                <caption className="sr-only">{t('Danh sách gói dịch vụ')}</caption>
                <thead>
                  <tr>
                    <th>{t('Gói')}</th>
                    <th>{t('Giá mỗi kỳ')}</th>
                    <th>{t('Thời hạn mỗi kỳ')}</th>
                    <th>{t('Quy mô')}</th>
                    {(admin || buyer) && <th>{t('Thao tác')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{packageTitle(p.name)}</strong>
                        {/* Codes and sale state are for the Admin; buyers only need the plan. */}
                        {admin ? (
                          <>
                            <p className="package-meta">
                              {t('Mã gói: {code}', { code: p.code })} ·{' '}
                              {serverValue(p.packageType, packageTypeLabels)}
                            </p>
                            <p className="package-meta">
                              {p.isActive ? t('Đang bán') : t('Ngừng bán')}
                            </p>
                          </>
                        ) : (
                          <p className="package-meta">
                            {serverValue(p.packageType, packageTypeLabels)}
                          </p>
                        )}
                      </td>
                      <td>
                        <strong className="package-price">
                          {packagePrice(p.priceMonthly, p.currency)}
                        </strong>
                        {p.priceYearly !== null && (
                          <p className="package-meta">
                            {t('Giá năm tham khảo: {p1}', {
                              p1: packagePrice(p.priceYearly, p.currency),
                            })}
                          </p>
                        )}
                      </td>
                      <td>
                        {t('{durationDays} ngày', { durationDays: p.durationDays })}
                        <p className="package-meta">
                          {p.trialDays
                            ? t('Dùng thử: {trialDays} ngày', { trialDays: p.trialDays })
                            : t('Không có dùng thử')}
                        </p>
                      </td>
                      <td>
                        {p.packageType === 'Personal'
                          ? t('Tối đa {max} người khiếm thị theo chính sách gói gia đình', {
                              max: maxVius,
                            })
                          : t('{includedLicenses} suất sử dụng đi kèm', {
                              includedLicenses: p.includedLicenses,
                            })}
                      </td>
                      {buyer && (
                        <td>
                          {canCheckout(p, actor) ? (
                            <button className="btn primary" onClick={() => setCheckout(p)}>
                              {t('Chọn gói {name}', { name: packageName(p.name) })}
                            </button>
                          ) : (
                            <span>{t('Gói chưa hỗ trợ thanh toán trực tuyến.')}</span>
                          )}
                        </td>
                      )}
                      {admin && (
                        <td>
                          <div className="row">
                            <button
                              className="btn"
                              onClick={() => {
                                setNotice('');
                                setSelected(p.id);
                              }}
                              aria-label={t('Chi tiết ') + packageTitle(p.name)}
                            >
                              {t('Chi tiết / Sửa')}
                            </button>
                            {canDeletePackage(p) && (
                              <button
                                className="btn danger"
                                onClick={() => {
                                  setNotice('');
                                  setRemoving(p);
                                }}
                                aria-label={t('Xóa “{name}”', { name: p.name })}
                              >
                                {t('Xóa')}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!items.length && (
                <p className="empty">
                  {t('Không có gói nào để hiển thị.')}
                  {query.data?.hasNextPage ? t(' Hãy xem trang tiếp theo.') : ''}
                </p>
              )}
            </div>
          )}
          {query.data && (
            <footer className="pagination">
              <span>
                {admin
                  ? t('{count} gói', { count: query.data.totalCount })
                  : t('Chỉ hiển thị các gói phù hợp với tài khoản của bạn.')}
              </span>
              {(query.data.hasPreviousPage || query.data.hasNextPage) && (
                <button
                  className="btn"
                  disabled={query.isFetching || !query.data.hasPreviousPage}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {t('Trang trước')}
                </button>
              )}
              {(query.data.hasPreviousPage || query.data.hasNextPage) && (
                <button
                  className="btn"
                  disabled={query.isFetching || !query.data.hasNextPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('Trang sau')}
                </button>
              )}
              <PageJump
                page={query.data.page}
                pages={query.data.totalPages}
                busy={query.isFetching}
                onGo={(n) => {
                  setPage(n);
                }}
              />
            </footer>
          )}
        </State>
      </section>
      {checkout && buyer && (
        <PackageCheckout actor={actor} item={checkout} onClose={() => setCheckout(null)} />
      )}
      {selected && admin && (
        <PackageEditor
          key={selected}
          actor={actor}
          id={selected}
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            setNotice(t('Đã lưu gói dịch vụ.'));
          }}
        />
      )}
      {removing && (
        <Confirm
          title={t('Xóa “{name}”?', { name: removing.name })}
          description={t(
            '“{name}” ({code}) sẽ bị xóa vĩnh viễn và không khôi phục được. Chỉ xóa được gói chưa ai mua; gói đã bán hãy ngừng bán thay vì xóa.',
            { name: removing.name, code: removing.code },
          )}
          onConfirm={async () => {
            await packagesApi.remove(actor, removing);
            await cache.invalidateQueries({ queryKey: ['license-packages'] });
            setNotice(t('Đã xóa “{name}”.', { name: removing.name }));
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
function PackageEditor({
  actor,
  id,
  onClose,
  onSaved,
}: {
  actor: Person;
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const cache = useQueryClient();
  const creating = id === 'new';
  const [pending, setPending] = useState(false);
  const detail = useQuery({
    queryKey: ['license-package', actor.id, id],
    queryFn: ({ signal }) => packagesApi.detail(actor, id, signal),
    enabled: !creating,
  });
  const current: LicensePackage | undefined = detail.data;
  const fields: FieldSpec[] = [
    ...(!creating
      ? []
      : [
          {
            key: 'code',
            label: t('Mã gói'),
            required: true,
            max: 50,
            hint: t('Chữ in hoa, số, dấu gạch dưới. Không thể đổi sau khi tạo.'),
          },
          {
            key: 'packageType',
            label: t('Loại gói'),
            type: 'select' as const,
            required: true,
            options: [
              { value: 'Personal', label: packageTypeLabels.Personal },
              { value: 'Business', label: packageTypeLabels.Business },
            ],
          },
        ]),
    ...editorFields,
    ...(!creating ? [{ key: 'isActive', label: t('Đang mở bán'), type: 'checkbox' as const }] : []),
  ];
  return (
    <Dialog
      title={creating ? t('Thêm gói dịch vụ') : t('Chi tiết / Sửa gói')}
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <State
        loading={!creating && detail.isPending}
        error={detail.error}
        retry={() => detail.refetch()}
      >
        {(creating || current) && (
          <>
            {current && (
              <p>
                {t('Mã: {code} · Loại: {packageType} · không thể thay đổi', {
                  code: current.code,
                  packageType: packageTypeLabels[current.packageType] ?? t('Khác'),
                })}
              </p>
            )}
            <Form
              fields={fields}
              initial={
                current
                  ? {
                      ...Object.fromEntries(
                        Object.entries(current).filter(([key]) => key !== 'featureFlags'),
                      ),
                      priceYearly: current.priceYearly ?? '',
                      ...featureInitial(current.featureFlags),
                    }
                  : { currency: 'VND', ...featureInitial({ webrtc: true, ai_navigation: true }) }
              }
              submit={creating ? t('Tạo gói') : t('Lưu gói')}
              onSubmit={async (values) => {
                setPending(true);
                try {
                  await packagesApi.save(
                    actor,
                    withFlags(values, current) as typeof values,
                    current,
                  );
                  await cache.invalidateQueries({ queryKey: ['license-packages'] });
                  await cache.invalidateQueries({ queryKey: ['license-subscription'] });
                  cache.removeQueries({ queryKey: ['license-package', actor.id, id] });
                  onSaved();
                } finally {
                  setPending(false);
                }
              }}
            />
          </>
        )}
      </State>
    </Dialog>
  );
}
