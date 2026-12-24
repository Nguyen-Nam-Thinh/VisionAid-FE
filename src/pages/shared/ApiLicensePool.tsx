import { packageName, packageTitle } from '../../constants/serverValues';
import { KeyRound, Package, RefreshCw, UserCheck } from 'lucide-react';
import { PageTabs } from '../../components/PageTabs';
import { t, formatLocaleDateTime } from '../../i18n';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useSession } from '../../hooks/useService';
import { Confirm, PageHead, State } from '../../components/UI';
import { useState } from 'react';
import {
  cancelPoolChange,
  getOrganizationPool,
  isOrganizationBuyer,
  subscriptionLabels,
} from '../../services/api/licenses';
import { ServiceError } from '../../services/contracts';
import type { Person } from '../../models/domain';
import { LicenseAssignments } from './LicenseAssignments';
import { LicenseKeys } from './LicenseKeys';
import { PoolAutoRenew } from './PoolAutoRenew';

export function OrganizationPool({
  actor,
  embedded = false,
}: {
  actor: Person;
  /** Shown inside the payment result page, which already links to the payment history. */
  embedded?: boolean;
}) {
  const [cancelling, setCancelling] = useState(false);
  const query = useQuery({
    queryKey: ['license-pool', actor.id, actor.orgId],
    queryFn: ({ signal }) => getOrganizationPool(actor, signal),
    enabled: isOrganizationBuyer(actor),
    retry: false,
  });
  if (!isOrganizationBuyer(actor))
    return (
      <p className="notice">{t('Chỉ quản trị trung tâm có tổ chức được xem kho suất sử dụng.')}</p>
    );
  const item = query.data;
  return (
    <section
      className="glass card stack license-card"
      aria-label={t('Kho suất sử dụng của tổ chức')}
    >
      <div className="row page-head-actions">
        <button
          aria-label={t('Tải lại kho suất sử dụng')}
          className="btn small"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} aria-hidden="true" />
          {t('Tải lại')}
        </button>
        <Link className="btn small primary" to="/packages">
          {t('Chọn gói Trung tâm')}
        </Link>
        {!embedded && (
          <Link className="btn small" to="/center-admin/payments">
            {t('Lịch sử thanh toán')}
          </Link>
        )}
      </div>
      {query.error instanceof ServiceError && query.error.status === 404 ? (
        <p className="notice">
          {t('Tổ chức chưa có kho suất sử dụng. Chọn gói Trung tâm để bắt đầu.')}
        </p>
      ) : (
        <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
          {item && (
            <>
              <h2>{packageTitle(item.package.name)}</h2>
              <dl className="license-details">
                <div>
                  <dt>{t('Trạng thái')}</dt>
                  <dd>{subscriptionLabels[item.status]}</dd>
                </div>
                <div>
                  <dt>{t('Tổng số suất')}</dt>
                  <dd>{item.totalLicenses}</dd>
                </div>
                <div>
                  <dt>{t('Đã sử dụng')}</dt>
                  <dd>{item.usedLicenses}</dd>
                </div>
                <div>
                  <dt>{t('Còn lại')}</dt>
                  <dd>{item.availableLicenses}</dd>
                </div>
                <div>
                  <dt>{t('Ngày mua')}</dt>
                  <dd>{formatLocaleDateTime(item.purchasedAt)}</dd>
                </div>
                <div>
                  <dt>{t('Hết hạn')}</dt>
                  <dd>
                    {item.expiresAt
                      ? formatLocaleDateTime(item.expiresAt)
                      : t('Không có thời hạn từ máy chủ')}
                  </dd>
                </div>
              </dl>
              {item.pendingChange && (
                <div className="notice stack" role="status">
                  <p>
                    {t(
                      'Đã hẹn đổi sang gói {name} ({seats} suất) vào {time}. Trước thời điểm đó, cấp suất sử dụng mới bị giới hạn ở số suất của gói mới.',
                      {
                        name: packageName(item.pendingChange.package.name),
                        seats: item.pendingChange.newTotalLicenses,
                        time: formatLocaleDateTime(item.pendingChange.effectiveAt),
                      },
                    )}
                  </p>
                  <button className="btn small" onClick={() => setCancelling(true)}>
                    {t('Giữ gói hiện tại')}
                  </button>
                </div>
              )}
              {cancelling && (
                <Confirm
                  title={t('Hủy hẹn đổi gói')}
                  description={t('Kho tiếp tục dùng gói {name} sau khi hết kỳ.', {
                    name: packageName(item.package.name),
                  })}
                  onClose={() => setCancelling(false)}
                  onConfirm={async () => {
                    await cancelPoolChange(actor, item.id);
                    await query.refetch();
                  }}
                />
              )}
              <PoolAutoRenew actor={actor} pool={item} reload={() => query.refetch()} />
              <p>
                {t(
                  'Nhân viên chăm sóc không sử dụng suất trong kho. Việc cấp suất sử dụng cho người được chăm sóc do máy chủ kiểm tra.',
                )}
              </p>
            </>
          )}
        </State>
      )}
    </section>
  );
}
export function ApiLicensePool() {
  const { data: actor } = useSession();
  if (!actor) return null;
  return (
    <>
      <PageHead
        title={t('Kho suất sử dụng')}
        description={t('Số suất sử dụng đã mua, đã cấp và thời hạn sử dụng của trung tâm.')}
      />
      <PageTabs
        label={t('Phần của kho suất sử dụng')}
        tabs={[
          {
            value: 'pool',
            label: t('Kho suất sử dụng'),
            icon: Package,
            content: <OrganizationPool key={'pool-' + actor.id + actor.orgId} actor={actor} />,
          },
          isOrganizationBuyer(actor) && {
            value: 'assignments',
            label: t('Suất đã cấp'),
            icon: UserCheck,
            content: (
              <LicenseAssignments key={'assignments-' + actor.id + actor.orgId} actor={actor} />
            ),
          },
          isOrganizationBuyer(actor) && {
            value: 'keys',
            label: t('Mã kích hoạt cho gia đình'),
            icon: KeyRound,
            content: (
              <LicenseKeys key={'keys-' + actor.id + actor.orgId} actor={actor} mode="distribute" />
            ),
          },
        ]}
      />
    </>
  );
}
