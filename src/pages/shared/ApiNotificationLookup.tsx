import { serverValue } from '../../constants/serverValues';
import { t, formatLocaleDateTime } from '../../i18n';
import { PageJump } from '../../components/PageJump';
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useSession } from '../../hooks/useService';
import { Badge, Dialog, PageHead, State } from '../../components/UI';
import { FilterPanel } from '../../components/FilterPanel';
import { SearchPicker } from '../../components/SearchPicker';
import { searchAccounts } from '../../services/api/pickers';
import { roles, viuWord } from '../../constants/labels';
import {
  deliveryChannelLabels,
  deliveryStatusLabels,
  inboxApi,
  inboxTypeLabels,
  inboxTypes,
  type LookupFilters,
  type NotificationDelivery,
  notificationCopy,
  failureReasonText,
} from '../../services/api/inbox';
import type { Person } from '../../models/domain';
import { collectPages, containsText, pageOf } from '../../services/api/textSearch';

type Filters = LookupFilters & { recipientText?: string; viuText?: string };

/** Super Admin / Center Admin: who was told what about which person, on which channel. */
export function ApiNotificationLookup() {
  const { data: actor } = useSession();
  return actor && (actor.role === 'Admin' || (actor.role === 'CenterAdmin' && actor.orgId)) ? (
    <Lookup key={actor.id + actor.orgId} actor={actor} />
  ) : null;
}

function Lookup({ actor }: { actor: Person }) {
  const [filters, setFilters] = useState<Filters>({ page: 1 });
  const [recipient, setRecipient] = useState('');
  const [viu, setViu] = useState('');
  const [recipientText, setRecipientText] = useState('');
  const [viuText, setViuText] = useState('');
  // The notice opened in the detail popup; the table keeps one short line per notice.
  const [opened, setOpened] = useState<NotificationDelivery | null>(null);
  const query = useQuery({
    queryKey: ['api-notification-lookup', actor.id, actor.orgId, filters],
    queryFn: async ({ signal }) => {
      const { recipientText: who = '', viuText: about = '', ...server } = filters;
      if (!who && !about) return inboxApi.lookup(actor, server, signal);
      // The API filters by one person id; typed words are matched against every notification.
      const rows = await collectPages((page) =>
        inboxApi.lookup(actor, { ...server, page, pageSize: 100 }, signal),
      );
      return pageOf(
        rows.filter(
          (row) =>
            containsText(who, row.recipientName) &&
            containsText(about, row.visuallyImpairedUserName),
        ),
        filters.page ?? 1,
      );
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
  const data = query.data;
  return (
    <>
      <PageHead
        title={t('Tra cứu thông báo')}
        description={
          actor.role === 'Admin'
            ? t(
                'Xem từng thông báo đã gửi: ai nhận, về người nào, gửi qua đâu, đã gửi được chưa và đã xem lúc nào.',
              )
            : t('Thông báo gửi cho người nhận hoặc về người được chăm sóc trong trung tâm của bạn.')
        }
      />
      <section className="glass card stack">
        <FilterPanel
          active={Object.entries(filters).filter(([key, value]) => key !== 'page' && value).length}
          onReset={() => {
            setRecipient('');
            setViu('');
            setRecipientText('');
            setViuText('');
            setFilters({ page: 1 });
          }}
          tools={
            <button
              className="btn"
              type="button"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {t('Tải lại')}
            </button>
          }
          onApply={(form) => {
            const values = new FormData(form);
            const text = (key: string) => String(values.get(key) || '');
            setFilters({
              page: 1,
              recipientId: recipient,
              viuId: viu,
              recipientText: recipient ? '' : recipientText.trim(),
              viuText: viu ? '' : viuText.trim(),
              type: text('type'),
              channel: text('channel'),
              status: text('status'),
              from: text('from'),
              to: text('to'),
            });
          }}
        >
          <SearchPicker
            label={t('Người nhận')}
            value={recipient}
            onChange={setRecipient}
            freeText
            text={recipientText}
            onText={setRecipientText}
            search={searchAccounts(actor)}
            queryKey={['lookup-recipient', actor.id, actor.orgId]}
          />
          <SearchPicker
            label={viuWord(actor.role)}
            value={viu}
            onChange={setViu}
            freeText
            text={viuText}
            onText={setViuText}
            search={searchAccounts(actor, 'VisuallyImpaired')}
            queryKey={['lookup-viu', actor.id, actor.orgId]}
          />
          <label className="field">
            {t('Loại thông báo')}
            <select name="type">
              <option value="">{t('Tất cả loại')}</option>
              {inboxTypes.map((type) => (
                <option key={type} value={type}>
                  {inboxTypeLabels[type]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Kênh gửi')}
            <select name="channel">
              <option value="">{t('Tất cả kênh')}</option>
              {Object.entries(deliveryChannelLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Trạng thái')}
            <select name="status">
              <option value="">{t('Tất cả trạng thái')}</option>
              {Object.entries(deliveryStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="filter-range wide">
            <label className="field">
              {t('Từ ngày')}
              <input type="date" name="from" />
            </label>
            <label className="field">
              {t('Đến ngày')}
              <input type="date" name="to" />
            </label>
          </div>
        </FilterPanel>
        <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
          {data && (
            <div
              className="table-scroll"
              role="region"
              aria-label={t('Tra cứu thông báo')}
              tabIndex={0}
            >
              <table style={{ minWidth: 760 }}>
                <thead>
                  <tr>
                    <th scope="col">{t('Thời gian')}</th>
                    <th scope="col">{t('Loại thông báo')}</th>
                    <th scope="col">{t('Người nhận')}</th>
                    <th scope="col">{viuWord(actor.role)}</th>
                    <th scope="col">{t('Kênh và trạng thái')}</th>
                    <th scope="col">{t('Thao tác')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td>{formatLocaleDateTime(item.createdAt)}</td>
                      <td>{serverValue(item.notificationType, inboxTypeLabels)}</td>
                      <td>{item.recipientName || t('Không rõ tên')}</td>
                      <td>
                        {item.visuallyImpairedUserName || t('Không liên quan người khiếm thị')}
                      </td>
                      <td>
                        {deliveryChannelLabels[item.channel] ?? item.channel}{' '}
                        <Badge
                          tone={
                            item.status === 'Sent'
                              ? 'green'
                              : item.status === 'Failed'
                                ? 'red'
                                : 'amber'
                          }
                        >
                          {serverValue(item.status, deliveryStatusLabels)}
                        </Badge>
                      </td>
                      <td>
                        <button className="btn small" onClick={() => setOpened(item)}>
                          {t('Chi tiết')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.items.length && (
                <p className="empty">{t('Không có thông báo nào để hiển thị.')}</p>
              )}
            </div>
          )}
          {data && (
            <footer className="pagination">
              <span>
                {t('{length} kết quả · Trang {current}/{pages}', {
                  length: data.totalCount,
                  current: data.page,
                  pages: Math.max(1, data.totalPages),
                })}
              </span>
              <div className="row">
                {(data.hasPreviousPage || data.hasNextPage) && (
                  <button
                    className="btn small"
                    disabled={!data.hasPreviousPage || query.isFetching}
                    onClick={() => setFilters({ ...filters, page: (filters.page ?? 1) - 1 })}
                  >
                    {t('Trang trước')}
                  </button>
                )}
                {(data.hasPreviousPage || data.hasNextPage) && (
                  <button
                    className="btn small"
                    disabled={!data.hasNextPage || query.isFetching}
                    onClick={() => setFilters({ ...filters, page: (filters.page ?? 1) + 1 })}
                  >
                    {t('Trang sau')}
                  </button>
                )}
                <PageJump
                  page={data.page}
                  pages={data.totalPages}
                  busy={query.isFetching}
                  onGo={(n) => {
                    setFilters({ ...filters, page: n });
                  }}
                />
              </div>
            </footer>
          )}
        </State>
      </section>
      {opened && (
        <Dialog title={t('Chi tiết thông báo')} onClose={() => setOpened(null)}>
          <dl className="record-details">
            <div>
              <dt>{t('Thời gian')}</dt>
              <dd>{formatLocaleDateTime(opened.createdAt)}</dd>
            </div>
            <div>
              <dt>{t('Loại thông báo')}</dt>
              <dd>{serverValue(opened.notificationType, inboxTypeLabels)}</dd>
            </div>
            {notificationCopy(opened).title && (
              <div>
                <dt>{t('Tiêu đề')}</dt>
                <dd>{notificationCopy(opened).title}</dd>
              </div>
            )}
            {notificationCopy(opened).body && (
              <div>
                <dt>{t('Nội dung')}</dt>
                <dd style={{ whiteSpace: 'pre-wrap' }}>{notificationCopy(opened).body}</dd>
              </div>
            )}
            <div>
              <dt>{t('Người nhận')}</dt>
              <dd>
                {opened.recipientName || t('Không rõ tên')}
                {opened.recipientRole &&
                  ' · ' +
                    (roles[opened.recipientRole as keyof typeof roles] ?? t('Khác')) +
                    (opened.caregiverLinkId ? ' · ' + t('qua liên kết chăm sóc') : '')}
              </dd>
            </div>
            <div>
              <dt>{viuWord(actor.role)}</dt>
              <dd>{opened.visuallyImpairedUserName || t('Không liên quan người khiếm thị')}</dd>
            </div>
            <div>
              <dt>{t('Kênh gửi')}</dt>
              <dd>{deliveryChannelLabels[opened.channel] ?? t('Khác')}</dd>
            </div>
            <div>
              <dt>{t('Trạng thái')}</dt>
              <dd>
                {serverValue(opened.status, deliveryStatusLabels)}
                {opened.status === 'Failed' &&
                  opened.failureReason &&
                  ' · ' + failureReasonText(opened.failureReason)}
              </dd>
            </div>
            <div>
              <dt>{t('Đã xem')}</dt>
              <dd>
                {opened.readAt
                  ? t('Đã xem lúc {time}', { time: formatLocaleDateTime(opened.readAt) })
                  : t('Chưa xem')}
              </dd>
            </div>
          </dl>
        </Dialog>
      )}
    </>
  );
}
