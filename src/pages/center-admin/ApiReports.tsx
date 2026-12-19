import {
  BarChart3,
  CalendarRange,
  MapPinned,
  RefreshCw,
  ScanFace,
  ScanText,
  Siren,
  UserCheck,
  Users,
} from 'lucide-react';
import { PageTabs } from '../../components/PageTabs';
import { PageJump } from '../../components/PageJump';
import { t, msg, tText, formatNumber } from '../../i18n';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../../hooks/useService';
import { organizationsApi } from '../../services/api/organizations';
import { PageHead, State, Badge } from '../../components/UI';
import { FilterPanel } from '../../components/FilterPanel';
import { CaregiverActivityLog } from '../shared/CaregiverActivityLog';
import { roles } from '../../constants/labels';
import type { Person } from '../../models/domain';

// yyyy-MM-dd from the API → dd/MM/yyyy.
const day = (value: string) => value.split('-').reverse().join('/');
/** yyyy-MM-dd of a local date. */
const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
type Period = 'week' | 'month30' | 'thisMonth' | 'lastMonth' | 'all' | 'custom';
/** Report periods offered as one-click buttons; "custom" opens the two date fields. */
function periodDates(period: Exclude<Period, 'custom'>) {
  const today = new Date();
  const back = (days: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
  switch (period) {
    case 'week':
      return { from: iso(back(6)), to: iso(today) };
    case 'month30':
      return { from: iso(back(29)), to: iso(today) };
    case 'thisMonth':
      return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(today) };
    case 'lastMonth':
      return {
        from: iso(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        to: iso(new Date(today.getFullYear(), today.getMonth(), 0)),
      };
    default:
      return { from: '', to: '' };
  }
}
const periodLabels: [Period, string][] = [
  ['week', msg('7 ngày qua')],
  ['month30', msg('30 ngày qua')],
  ['thisMonth', msg('Tháng này')],
  ['lastMonth', msg('Tháng trước')],
  ['all', msg('Toàn bộ')],
  ['custom', msg('Tùy chọn khoảng ngày')],
];
export function ApiReports() {
  const { data: actor } = useSession();
  if (actor?.role !== 'CenterAdmin' || !actor.orgId)
    return (
      <p role="alert" className="notice error">
        {t('Tài khoản cần thuộc một trung tâm để xem báo cáo.')}
      </p>
    );
  return <Reports key={actor.id + actor.orgId} actor={actor} />;
}
function Reports({ actor }: { actor: Person }) {
  const [dates, setDates] = useState({ from: '', to: '' });
  const [period, setPeriod] = useState<Period>('all');
  // The period picked in the open filter; "custom" shows the two date fields.
  const [draft, setDraft] = useState<Period>('all');
  const [filters, setFilters] = useState({ search: '', role: '', active: '' });
  const [page, setPage] = useState(1);
  const summary = useQuery({
    queryKey: ['api-org-report', actor.id, actor.orgId, dates],
    queryFn: ({ signal }) =>
      organizationsApi.summary(actor, actor.orgId, dates.from, dates.to, signal),
    retry: false,
    gcTime: 0,
  });
  const members = useQuery({
    queryKey: ['api-report-members', actor.id, actor.orgId, filters, page],
    queryFn: ({ signal }) =>
      organizationsApi.members(
        actor,
        actor.orgId,
        page,
        filters.search,
        filters.role,
        filters.active,
        signal,
      ),
    retry: false,
    gcTime: 0,
  });
  return (
    <>
      <PageHead
        title={t('Báo cáo hoạt động')}
        description={t(
          'Tổng hợp hoạt động của người khiếm thị thuộc trung tâm và tra cứu thành viên.',
        )}
      />
      <PageTabs
        label={t('Phần của báo cáo')}
        tabs={[
          {
            value: 'activity',
            label: t('Hoạt động của trung tâm'),
            icon: BarChart3,
            content: (
              <section className="glass card stack">
                <h2>{t('Hoạt động của trung tâm')}</h2>
                <FilterPanel
                  compact
                  active={period === 'all' ? 0 : 1}
                  submitLabel={t('Xem báo cáo')}
                  onApply={(form) => {
                    const data = new FormData(form);
                    const next = String(data.get('period') || 'all') as Period;
                    setPeriod(next);
                    setDates(
                      next === 'custom'
                        ? { from: String(data.get('from') || ''), to: String(data.get('to') || '') }
                        : periodDates(next),
                    );
                  }}
                  onReset={() => {
                    setDraft('all');
                    setPeriod('all');
                    setDates({ from: '', to: '' });
                  }}
                  tools={
                    <button
                      aria-label={t('Tải lại báo cáo')}
                      type="button"
                      className="btn"
                      disabled={summary.isFetching}
                      onClick={() => void summary.refetch()}
                    >
                      <RefreshCw size={16} aria-hidden="true" />
                      {t('Tải lại')}
                    </button>
                  }
                >
                  <label className="field wide">
                    {t('Kỳ báo cáo')}
                    <select
                      name="period"
                      value={draft}
                      onChange={(e) => {
                        const next = e.target.value as Period;
                        setDraft(next);
                        // A ready-made period applies at once; a custom range waits for the dates.
                        if (next !== 'custom') e.target.form?.requestSubmit();
                      }}
                    >
                      {periodLabels.map(([value, label]) => (
                        <option key={value} value={value}>
                          {tText(label)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {draft === 'custom' && (
                    <div className="filter-range wide">
                      <label className="field">
                        {t('Từ ngày')}
                        <input type="date" name="from" defaultValue={dates.from} />
                      </label>
                      <label className="field">
                        {t('Đến ngày')}
                        <input type="date" name="to" defaultValue={dates.to} />
                      </label>
                    </div>
                  )}
                </FilterPanel>
                <State
                  loading={summary.isPending}
                  error={summary.error}
                  retry={() => summary.refetch()}
                >
                  {summary.data && (
                    <>
                      <p role="status" className="revenue-period">
                        <CalendarRange size={16} aria-hidden="true" />
                        {t('Kỳ báo cáo:')}{' '}
                        {!summary.data.dateFrom && !summary.data.dateTo
                          ? t('Toàn bộ thời gian')
                          : !summary.data.dateTo
                            ? t('Từ {from}', { from: day(summary.data.dateFrom!) })
                            : !summary.data.dateFrom
                              ? t('Đến {to}', { to: day(summary.data.dateTo) })
                              : t('{from} đến {to}', {
                                  from: day(summary.data.dateFrom),
                                  to: day(summary.data.dateTo),
                                })}
                      </p>
                      <div className="report-tiles">
                        {(
                          [
                            [
                              t('Sự kiện khẩn cấp'),
                              summary.data.emergencyEventCount,
                              Siren,
                              'danger',
                            ],
                            [
                              t('Sự kiện ranh giới vùng an toàn'),
                              summary.data.geofenceBreachCount,
                              MapPinned,
                              'warning',
                            ],
                            [
                              t('Yêu cầu đọc chữ và quét QR'),
                              summary.data.ocrRequestCount,
                              ScanText,
                              'primary',
                            ],
                            [
                              t('Lượt nhận diện gương mặt'),
                              summary.data.faceRecognitionCount,
                              ScanFace,
                              'primary',
                            ],
                          ] as const
                        ).map(([label, count, Icon, tone]) => (
                          <div key={label} className="report-tile" role="group" aria-label={label}>
                            <span className={'report-tile-icon ' + tone} aria-hidden="true">
                              <Icon size={20} />
                            </span>
                            <strong className="report-tile-value">{formatNumber(count)}</strong>
                            <span className="report-tile-label">{label}</span>
                          </div>
                        ))}
                      </div>
                      <p className="report-note">
                        {t('Một sự kiện có thể nằm ở nhiều ô, nên không cộng các ô lại với nhau.')}
                      </p>
                    </>
                  )}
                </State>
              </section>
            ),
          },
          {
            value: 'members',
            label: t('Thành viên hiện tại'),
            icon: Users,
            content: (
              <section className="glass card stack">
                <h2>{t('Thành viên hiện tại')}</h2>
                <FilterPanel
                  active={Object.values(filters).filter(Boolean).length}
                  onApply={(form) => {
                    const data = new FormData(form);
                    setFilters({
                      search: String(data.get('search') || '').trim(),
                      role: String(data.get('role') || ''),
                      active: String(data.get('active') || ''),
                    });
                    setPage(1);
                  }}
                  onReset={() => {
                    setFilters({ search: '', role: '', active: '' });
                    setPage(1);
                  }}
                  tools={
                    <button
                      aria-label={t('Tải lại thành viên')}
                      type="button"
                      className="btn"
                      disabled={members.isFetching}
                      onClick={() => void members.refetch()}
                    >
                      <RefreshCw size={16} aria-hidden="true" />
                      {t('Tải lại')}
                    </button>
                  }
                >
                  <label className="field wide">
                    {t('Tìm thành viên')}
                    <input name="search" />
                  </label>
                  <label className="field">
                    {t('Vai trò')}
                    <select name="role">
                      <option value="">{t('Tất cả vai trò')}</option>
                      {(['CenterAdmin', 'Caregiver', 'VisuallyImpaired'] as const).map((role) => (
                        <option key={role} value={role}>
                          {roles[role]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    {t('Trạng thái')}
                    <select name="active">
                      <option value="">{t('Tất cả trạng thái')}</option>
                      <option value="true">{t('Đang hoạt động')}</option>
                      <option value="false">{t('Vô hiệu hóa')}</option>
                    </select>
                  </label>
                </FilterPanel>
                <State
                  loading={members.isPending}
                  error={members.error}
                  retry={() => members.refetch()}
                >
                  <div
                    className="table-scroll"
                    role="region"
                    aria-label={t('Bảng thành viên')}
                    tabIndex={0}
                  >
                    <table style={{ minWidth: 640 }}>
                      <thead>
                        <tr>
                          <th>{t('Họ tên')}</th>
                          <th>Email</th>
                          <th>{t('Vai trò')}</th>
                          <th>{t('Trạng thái')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {members.data?.items.map((member) => (
                          <tr key={member.id}>
                            <td>
                              <strong>{member.fullName}</strong>
                            </td>
                            <td style={{ overflowWrap: 'anywhere' }}>{member.email}</td>
                            <td>
                              <Badge tone="blue">{roles[member.role]}</Badge>
                            </td>
                            <td>
                              <Badge tone={member.isActive ? 'green' : 'gray'}>
                                {member.isActive ? t('Đang hoạt động') : t('Vô hiệu hóa')}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!members.data?.items.length && (
                      <p className="empty">{t('Không có thành viên nào để hiển thị.')}</p>
                    )}
                  </div>
                  {members.data && (
                    <div className="row pagination">
                      <span>
                        {t('{totalCount} thành viên · Trang {page}/{p4}', {
                          totalCount: members.data.totalCount,
                          page,
                          p4: Math.max(1, members.data.totalPages),
                        })}
                      </span>
                      {(members.data.hasPreviousPage || members.data.hasNextPage) && (
                        <button
                          className="btn"
                          disabled={members.isFetching || !members.data.hasPreviousPage}
                          onClick={() => setPage(page - 1)}
                        >
                          {t('Trang trước')}
                        </button>
                      )}
                      {(members.data.hasPreviousPage || members.data.hasNextPage) && (
                        <button
                          className="btn"
                          disabled={members.isFetching || !members.data.hasNextPage}
                          onClick={() => setPage(page + 1)}
                        >
                          {t('Trang sau')}
                        </button>
                      )}
                      <PageJump
                        page={members.data.page}
                        pages={members.data.totalPages}
                        busy={members.isFetching}
                        onGo={(n) => {
                          setPage(n);
                        }}
                      />
                    </div>
                  )}
                </State>
              </section>
            ),
          },
          {
            value: 'staff',
            label: t('Xử lý cảnh báo của nhân viên'),
            icon: UserCheck,
            content: <CaregiverActivityLog actor={actor} organizationId={actor.orgId} />,
          },
        ]}
      />
    </>
  );
}
