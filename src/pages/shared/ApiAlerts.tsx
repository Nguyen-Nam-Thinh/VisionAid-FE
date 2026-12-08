import { runtime } from '../../configs/runtime';
import { PageJump } from '../../components/PageJump';
import { MapLink } from '../../components/MapLink';
import { errorText } from '../../services/http/serverMessages';
import { ArrowRight, MapPinned, RefreshCw, Siren } from 'lucide-react';
import { formatPhone } from '../../services/api/phone';
import * as AnimatedTabs from '@animate-ui/react/primitives/radix-ui/tabs';
import { t, formatLocaleDateTime } from '../../i18n';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../hooks/useService';
import {
  emergenciesApi,
  alertLabels,
  actionLabels,
  alertActions,
  overdueAlerts,
  type AlertAction,
  type AlertFilters,
  type Emergency,
  type Escalation,
} from '../../services/api/emergencies';
import { collectPages, pageOf } from '../../services/api/textSearch';
import {
  historyRange,
  locationsApi,
  boundaryEventTypes,
  type BoundaryFilters,
} from '../../services/api/locations';
import { caregivingApi } from '../../services/api/caregiving';
import { PageHead, State, Dialog, Confirm, Badge } from '../../components/UI';
import { FilterPanel } from '../../components/FilterPanel';
import { SearchPicker } from '../../components/SearchPicker';
import { searchCareRecipients } from '../../services/api/pickers';
import { useNow } from '../../hooks/useNow';
import { onSessionEnded } from '../../services/sessionLifecycle';
import type { Person } from '../../models/domain';
import {
  boundaryLabels,
  detectionMethodLabels,
  elapsedText,
  historyReason,
} from '../../constants/serverValues';
import { contactTypes } from '../../services/api/contacts';
import { roles, viuWord } from '../../constants/labels';
import {
  deliveryChannelLabels,
  deliveryStatusLabels,
  failureReasonText,
} from '../../services/api/inbox';
import { useSearchParams } from 'react-router-dom';
const time = (value: string) => formatLocaleDateTime(value);
const methods = detectionMethodLabels;
export function ApiAlerts() {
  const { data: actor } = useSession();
  return actor?.role === 'Caregiver' || (actor?.role === 'CenterAdmin' && actor.orgId) ? (
    <Alerts key={actor.id} actor={actor} />
  ) : null;
}
function Alerts({ actor }: { actor: Person }) {
  const [filters, setFilters] = useState<AlertFilters>({
    viuId: '',
    status: '',
    dateFrom: '',
    dateTo: '',
    page: 1,
  });
  const cache = useQueryClient();
  // The inbox links here with ?event=<id> (open that alert) or ?tab=boundary.
  const [search] = useSearchParams();
  const [selected, setSelected] = useState(() => {
    const id = search.get('event') ?? '';
    return /^[0-9a-f-]{36}$/i.test(id) ? id : '';
  });
  const [error, setError] = useState('');
  const [viu, setViu] = useState('');
  const [draftText, setDraftText] = useState('');
  const [viuText, setViuText] = useState('');
  // Alerts only carry the VIU id; show the care recipient's name when it is in the first page.
  const recipients = useQuery({
    queryKey: ['alert-recipients', actor.id, actor.orgId],
    queryFn: ({ signal }) => caregivingApi.users(1, '', signal),
    retry: false,
  });
  const nameOf = (id: string) =>
    recipients.data?.items.find((person) => person.id === id)?.fullName ??
    t('Một người được chăm sóc');
  const query = useQuery({
    queryKey: ['api-alerts', actor.id, actor.orgId, filters, viuText],
    queryFn: async ({ signal }) => {
      if (!viuText) return emergenciesApi.list(actor, filters, signal);
      // Alerts only carry the person's id: find everyone whose name/email contains the words.
      const ids = (await searchCareRecipients()(viuText, signal)).map((option) => option.value);
      if (!ids.length) return pageOf<Emergency>([], 1);
      if (ids.length === 1)
        return emergenciesApi.list(actor, { ...filters, viuId: ids[0] }, signal);
      const wanted = new Set(ids);
      const rows = await collectPages((page) =>
        emergenciesApi.list(actor, { ...filters, page, pageSize: 100 }, signal),
      );
      return pageOf(
        rows.filter((event) => wanted.has(event.visuallyImpairedUserId)),
        filters.page,
      );
    },
    refetchInterval: 30000,
    retry: false,
  });
  return (
    <>
      <PageHead
        title={t('Trung tâm cảnh báo')}
        description={t(
          'Cảnh báo của người bạn được phép theo dõi, tự cập nhật theo thời gian thực.',
        )}
      />
      <EscalationBanner actor={actor} open={setSelected} />
      {/* Emergency and safe-zone alerts are separate lists in one card (the tabs sit inside it, so the
          card starts where other pages' cards do). Both stay
          mounted so filters and pages survive switching. */}
      <AnimatedTabs.Root
        defaultValue={search.get('tab') === 'boundary' ? 'boundary' : 'emergency'}
        className="glass card stack alert-tabs"
      >
        <AnimatedTabs.List className="tabs-list" aria-label={t('Loại cảnh báo')}>
          <AnimatedTabs.Trigger value="emergency" className="tabs-trigger">
            <Siren size={16} aria-hidden="true" />
            {t('Cảnh báo khẩn cấp')}
            {query.data && query.data.totalCount > 0 && (
              <span className="tabs-count">{query.data.totalCount}</span>
            )}
          </AnimatedTabs.Trigger>
          <AnimatedTabs.Trigger value="boundary" className="tabs-trigger">
            <MapPinned size={16} aria-hidden="true" />
            {t('Cảnh báo vùng an toàn')}
          </AnimatedTabs.Trigger>
        </AnimatedTabs.List>
        <AnimatedTabs.Content value="emergency" forceMount>
          <section className="stack">
            <FilterPanel
              active={
                [filters.viuId || viuText, filters.status, filters.dateFrom, filters.dateTo].filter(
                  Boolean,
                ).length
              }
              submitLabel={t('Lọc cảnh báo')}
              onApply={(form) => {
                const data = new FormData(form);
                try {
                  const range = historyRange(String(data.get('from')), String(data.get('to')));
                  setViuText(viu ? '' : draftText.trim());
                  setFilters({ ...range, viuId: viu, status: String(data.get('status')), page: 1 });
                  setSelected('');
                  setError('');
                } catch (err) {
                  setError(errorText(err));
                }
              }}
              onReset={() => {
                setViu('');
                setDraftText('');
                setViuText('');
                setFilters({ viuId: '', status: '', dateFrom: '', dateTo: '', page: 1 });
                setSelected('');
                setError('');
              }}
              tools={
                <button
                  type="button"
                  className="btn"
                  disabled={query.isFetching}
                  onClick={() =>
                    void cache.invalidateQueries({
                      queryKey: ['api-alerts', actor.id, actor.orgId],
                    })
                  }
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  {t('Tải lại cảnh báo')}
                </button>
              }
            >
              <SearchPicker
                label={viuWord(actor.role)}
                placeholder={t('Gõ tên hoặc email')}
                value={viu}
                onChange={setViu}
                freeText
                text={draftText}
                onText={setDraftText}
                search={searchCareRecipients()}
                queryKey={['alert-viu', actor.id, actor.orgId]}
              />
              <label className="field">
                {t('Trạng thái cảnh báo')}
                <select name="status">
                  <option value="">{t('Tất cả')}</option>
                  {Object.entries(alertLabels).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <div className="filter-range wide">
                <label className="field">
                  {t('Từ thời gian')}
                  <input name="from" type="datetime-local" />
                </label>
                <label className="field">
                  {t('Đến thời gian')}
                  <input name="to" type="datetime-local" />
                </label>
              </div>
            </FilterPanel>
            {error && (
              <p role="alert" className="notice error">
                {error}
              </p>
            )}
            <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
              {query.data && (
                <>
                  <div
                    className="table-scroll"
                    tabIndex={0}
                    role="region"
                    aria-label={t('Danh sách cảnh báo')}
                  >
                    <table className="alerts-table">
                      <thead>
                        <tr>
                          <th>{viuWord(actor.role)}</th>
                          <th>{t('Phát hiện')}</th>
                          <th>{t('Trạng thái')}</th>
                          <th>{t('Thời gian')}</th>
                          <th>{t('Thao tác')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {query.data.items.map((event) => (
                          <tr key={event.id}>
                            <td>{nameOf(event.visuallyImpairedUserId)}</td>
                            <td>{methods[event.detectionMethod] || event.detectionMethod}</td>
                            <td>
                              <Badge tone={statusTones[event.currentStatus]}>
                                {alertLabels[event.currentStatus]}
                              </Badge>
                            </td>
                            <td>{time(event.detectedAt)}</td>
                            <td>
                              <button className="btn" onClick={() => setSelected(event.id)}>
                                {t('Xem chi tiết')}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!query.data.items.length && (
                      <p className="empty">{t('Không có cảnh báo phù hợp.')}</p>
                    )}
                  </div>
                  <div className="row pagination">
                    <span>
                      {t('{totalCount} cảnh báo · Trang {page}/{p4}', {
                        totalCount: query.data.totalCount,
                        page: query.data.page,
                        p4: Math.max(1, query.data.totalPages),
                      })}
                    </span>
                    {(query.data.hasPreviousPage || query.data.hasNextPage) && (
                      <button
                        className="btn"
                        disabled={query.isFetching || !query.data.hasPreviousPage}
                        onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                      >
                        {t('Trang trước')}
                      </button>
                    )}
                    {(query.data.hasPreviousPage || query.data.hasNextPage) && (
                      <button
                        className="btn"
                        disabled={query.isFetching || !query.data.hasNextPage}
                        onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                      >
                        {t('Trang sau')}
                      </button>
                    )}
                    <PageJump
                      page={query.data.page}
                      pages={query.data.totalPages}
                      busy={query.isFetching}
                      onGo={(n) => {
                        setFilters({ ...filters, page: n });
                      }}
                    />
                  </div>
                </>
              )}
            </State>
          </section>
        </AnimatedTabs.Content>
        <AnimatedTabs.Content value="boundary" forceMount>
          <BoundaryAlerts actor={actor} />
        </AnimatedTabs.Content>
      </AnimatedTabs.Root>
      {selected && !query.isError && (
        <AlertDetail key={selected} actor={actor} id={selected} onClose={() => setSelected('')} />
      )}
    </>
  );
}
// FE-18 / WF-05: geofence entries/exits and saved-place arrivals are read-only history of one
// VIU (the API needs viuId). SignalR GeofenceBreach refreshes the 'api-boundary-events' query.
function BoundaryAlerts({ actor }: { actor: Person }) {
  const [viu, setViu] = useState('');
  const [viuId, setViuId] = useState('');
  const [filters, setFilters] = useState<BoundaryFilters>({
    eventType: '',
    dateFrom: '',
    dateTo: '',
    page: 1,
  });
  const [error, setError] = useState('');
  const query = useQuery({
    queryKey: ['api-boundary-events', actor.id, actor.orgId, viuId, filters],
    queryFn: ({ signal }) => locationsApi.boundaryEvents(actor, viuId, filters, signal),
    enabled: Boolean(viuId),
    refetchInterval: 30000,
    retry: false,
  });
  return (
    <section className="stack" aria-labelledby="boundary-alerts-title">
      {/* The tab already shows this title; keep it for screen readers so both panels start alike. */}
      <h2 id="boundary-alerts-title" className="sr-only">
        {t('Cảnh báo vùng an toàn')}
      </h2>
      <FilterPanel
        active={[viuId, filters.eventType, filters.dateFrom, filters.dateTo].filter(Boolean).length}
        submitLabel={t('Xem sự kiện vùng')}
        onApply={(form) => {
          const data = new FormData(form);
          if (!viu) {
            setError(t('Chọn người được chăm sóc trước.'));
            return;
          }
          try {
            const range = historyRange(String(data.get('from')), String(data.get('to')));
            const type = String(data.get('eventType'));
            setFilters({
              ...range,
              eventType: boundaryEventTypes.find((v) => v === type) ?? '',
              page: 1,
            });
            setViuId(viu);
            setError('');
          } catch (err) {
            setError(errorText(err));
          }
        }}
        onReset={() => {
          setViu('');
          setViuId('');
          setFilters({ eventType: '', dateFrom: '', dateTo: '', page: 1 });
          setError('');
        }}
      >
        <SearchPicker
          label={viuWord(actor.role)}
          placeholder={t('Gõ tên hoặc email')}
          value={viu}
          onChange={setViu}
          search={searchCareRecipients()}
          queryKey={['boundary-viu', actor.id, actor.orgId]}
        />
        <label className="field">
          {t('Loại sự kiện')}
          <select name="eventType">
            <option value="">{t('Tất cả')}</option>
            {boundaryEventTypes.map((v) => (
              <option key={v} value={v}>
                {boundaryLabels[v]}
              </option>
            ))}
          </select>
        </label>
        <div className="filter-range wide">
          <label className="field">
            {t('Từ thời gian')}
            <input name="from" type="datetime-local" />
          </label>
          <label className="field">
            {t('Đến thời gian')}
            <input name="to" type="datetime-local" />
          </label>
        </div>
      </FilterPanel>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {!viuId ? (
        <p>{t('Chưa chọn người được chăm sóc.')}</p>
      ) : (
        <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
          {query.data && (
            <>
              {
                <div
                  className="table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label={t('Danh sách sự kiện vùng an toàn')}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>{t('Sự kiện')}</th>
                        <th>{t('Vùng / địa điểm')}</th>
                        <th>{t('Đã gửi cảnh báo')}</th>
                        <th>{t('Vị trí')}</th>
                        <th>{t('Thời gian')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.items.map((event) => (
                        <tr key={event.id}>
                          <td>
                            <strong>{boundaryLabels[event.eventType]}</strong>
                          </td>
                          <td>
                            {event.geofenceName ??
                              event.savedLocationName ??
                              t('Vùng hoặc địa điểm đã bị xóa')}
                          </td>
                          <td>{event.alertSent ? t('Đã gửi') : t('Không gửi')}</td>
                          <td>
                            {event.latitude.toFixed(5)}, {event.longitude.toFixed(5)}
                          </td>
                          <td>{time(event.occurredAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!query.data.items.length && (
                    <p className="empty">{t('Không có sự kiện vùng an toàn phù hợp.')}</p>
                  )}
                </div>
              }
              <div className="row pagination">
                <span>
                  {t('{totalCount} sự kiện · Trang {page}/{p4}', {
                    totalCount: query.data.totalCount,
                    page: query.data.page,
                    p4: Math.max(1, query.data.totalPages),
                  })}
                </span>
                {(query.data.hasPreviousPage || query.data.hasNextPage) && (
                  <button
                    className="btn"
                    disabled={query.isFetching || !query.data.hasPreviousPage}
                    onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                  >
                    {t('Trang trước')}
                  </button>
                )}
                {(query.data.hasPreviousPage || query.data.hasNextPage) && (
                  <button
                    className="btn"
                    disabled={query.isFetching || !query.data.hasNextPage}
                    onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                  >
                    {t('Trang sau')}
                  </button>
                )}
                <PageJump
                  page={query.data.page}
                  pages={query.data.totalPages}
                  busy={query.isFetching}
                  onGo={(n) => {
                    setFilters({ ...filters, page: n });
                  }}
                />
              </div>
            </>
          )}
        </State>
      )}
    </section>
  );
}
// BR-29 / UC-132: alerts still Sent after 5 minutes. SignalR EscalationSuggestion (every minute)
// refreshes this 'api-alerts' query; the Web only suggests and never calls or escalates by itself.
// Events carry only the VIU id; resolve names from the caregiver's linked VIUs (BE-scoped list).
function useViuNames(actor: Person, enabled = true) {
  return useQuery({
    queryKey: ['api-alert-viu-names', actor.id, actor.orgId],
    queryFn: async ({ signal }) => {
      const map: Record<string, string> = {};
      for (let page = 1; page <= 5; page++) {
        const result = await caregivingApi.users(page, '', signal);
        for (const user of result.items) map[user.id] = user.fullName;
        if (!result.hasNextPage) break;
      }
      return map;
    },
    enabled,
    staleTime: 5 * 60000,
    retry: false,
  });
}
function EscalationBanner({ actor, open }: { actor: Person; open: (id: string) => void }) {
  const now = useNow();
  const sent = useQuery({
    queryKey: ['api-alerts', actor.id, actor.orgId, 'escalation-suggestion'],
    queryFn: ({ signal }) =>
      emergenciesApi.list(
        actor,
        { viuId: '', status: 'Sent', dateFrom: '', dateTo: '', page: 1 },
        signal,
      ),
    refetchInterval: 30000,
    retry: false,
  });
  const overdue = sent.data ? overdueAlerts(sent.data.items, now) : [];
  const names = useViuNames(actor, overdue.length > 0);
  if (!overdue.length) return null;
  return (
    <section
      className="glass card stack escalation-banner"
      aria-labelledby="escalation-banner-title"
    >
      <h2 id="escalation-banner-title">{t('Gợi ý chuyển cấp lên 115')}</h2>
      {/* Only the count is announced, so the minute counter does not re-read every tick. */}
      <p role="status">
        {t('{count} cảnh báo chưa có ai tiếp nhận sau hơn 5 phút.', { count: overdue.length })}
      </p>
      <ul className="stack">
        {overdue.slice(0, 3).map(({ event, minutes }) => (
          <li key={event.id} className="row between">
            <span>
              <strong>
                {t('Chưa có ai tiếp nhận sau {elapsed}. Cân nhắc gọi 115.', {
                  elapsed: elapsedText(minutes),
                })}
              </strong>{' '}
              {t('{viu} · gửi lúc {time}', {
                viu: names.data?.[event.visuallyImpairedUserId] ?? t('Một người được chăm sóc'),
                time: time(event.sentAt!),
              })}
            </span>
            <button className="btn danger" onClick={() => open(event.id)}>
              {t('Xem và chuyển cấp')}
            </button>
          </li>
        ))}
      </ul>
      {overdue.length > 3 && (
        <small>
          {t('Còn {count} cảnh báo khác chưa có ai tiếp nhận, xem trong danh sách bên dưới.', {
            count: overdue.length - 3,
          })}
        </small>
      )}
      {sent.data?.hasNextPage && (
        <small>{t('Còn cảnh báo Đã gửi khác; lọc theo trạng thái Đã gửi để xem đủ.')}</small>
      )}
      <div className="row">
        <a className="btn" href={runtime.emergencyDialHref}>
          {t('Mở trình gọi 115')}
        </a>
        <small>
          {t(
            'Mở trình gọi không xác nhận cuộc gọi đã diễn ra. Web không tự gọi hoặc tự chuyển trạng thái “Đã gọi”.',
          )}
        </small>
      </div>
    </section>
  );
}
// Timeline tone per status the alert moved into.
const statusTones = {
  Detected: 'amber',
  Dismissed: 'gray',
  Sent: 'red',
  Acknowledged: 'blue',
  Escalated: 'red',
  Resolved: 'green',
  Called: 'green',
} as const;
function AlertDetail({ actor, id, onClose }: { actor: Person; id: string; onClose: () => void }) {
  const cache = useQueryClient();
  const [action, setAction] = useState<AlertAction | null>(null);
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const [contacts, setContacts] = useState<Escalation | null>(null);
  const [pending, setPending] = useState(false);
  const names = useViuNames(actor);
  const key = ['api-alert-detail', actor.id, actor.orgId, id];
  const detail = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => emergenciesApi.detail(actor, id, signal),
    refetchInterval: pending ? false : 30000,
    retry: false,
  });
  const event = detail.data;
  const permission = useQuery({
    queryKey: ['api-alert-permission', actor.id, actor.orgId, event?.visuallyImpairedUserId],
    queryFn: ({ signal }) => emergenciesApi.canAct(actor, event!.visuallyImpairedUserId, signal),
    enabled: !!event && !detail.isError,
    refetchInterval: pending ? false : 30000,
    retry: false,
  });
  return (
    <>
      <Dialog
        title={t('Chi tiết cảnh báo')}
        onClose={() => {
          if (!pending) onClose();
        }}
      >
        <div className="stack">
          {message && (
            <p role="status" className="notice">
              {message}
            </p>
          )}
          <State loading={detail.isPending} error={detail.error} retry={() => detail.refetch()}>
            {event && (
              <>
                <strong>{alertLabels[event.currentStatus]}</strong>
                <dl className="record-details">
                  <div>
                    <dt>{viuWord(actor.role)}</dt>
                    <dd>
                      {names.data?.[event.visuallyImpairedUserId] ?? t('Một người được chăm sóc')}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('Phát hiện')}</dt>
                    <dd>{methods[event.detectionMethod] || event.detectionMethod}</dd>
                  </div>
                  <div>
                    <dt>{t('Thời gian')}</dt>
                    <dd>{time(event.detectedAt)}</dd>
                  </div>
                  <div>
                    <dt>{t('Vị trí ghi nhận')}</dt>
                    <dd>
                      <MapLink
                        latitude={event.latitude}
                        longitude={event.longitude}
                        fallback={t('Điện thoại không gửi kèm vị trí')}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt>{t('Ghi chú')}</dt>
                    <dd>{event.notes || t('Không có')}</dd>
                  </div>
                </dl>
                <AlertSnapshot
                  actor={actor}
                  id={event.id}
                  hasSnapshot={!!event.snapshotPath}
                  canView={permission.data}
                />
                <State
                  loading={permission.isPending}
                  error={permission.error}
                  retry={() => permission.refetch()}
                >
                  {permission.data ? (
                    <>
                      <label className="field">
                        {t('Ghi chú xử lý')}
                        <textarea
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          disabled={pending}
                        />
                      </label>
                      <div className="row">
                        {alertActions(event.currentStatus).map((a) => (
                          <button
                            className="btn"
                            key={a}
                            disabled={pending || detail.isFetching || permission.isFetching}
                            onClick={() => setAction(a)}
                          >
                            {actionLabels[a]}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p>{t('Bạn có quyền xem nhưng không có quyền xử lý cảnh báo.')}</p>
                  )}
                </State>
                {contacts && !permission.isError && permission.data && (
                  <section className="stack">
                    <h3>{t('Liên hệ khẩn cấp')}</h3>
                    <p>
                      {t(
                        'Chuyển cấp không có nghĩa cuộc gọi đã diễn ra. Web không tự gọi hoặc mở Zalo.',
                      )}
                    </p>
                    {contacts.emergencyContacts.length ? (
                      [...contacts.emergencyContacts]
                        .sort((a, b) => a.priorityOrder - b.priorityOrder)
                        .map((c) => (
                          <p key={c.id}>
                            {c.priorityOrder}. {c.contactName} ·{' '}
                            {contactTypes[c.contactType as keyof typeof contactTypes] ??
                              c.contactType}{' '}
                            · {formatPhone(c.phoneNumber) || t('Không có số điện thoại')}
                            {c.zaloDeepLink && <span> · Zalo: {c.zaloDeepLink}</span>}
                          </p>
                        ))
                    ) : (
                      <p>{t('Chưa có liên hệ khẩn cấp.')}</p>
                    )}
                  </section>
                )}
                <h3>{t('Lịch sử xử lý')}</h3>
                {!event.statusHistory.length && <p>{t('Chưa có lịch sử xử lý.')}</p>}
                {event.statusHistory.length > 0 && (
                  <ol className="alert-timeline">
                    {event.statusHistory.map((h) => (
                      <li key={h.id} className={'alert-timeline-step ' + statusTones[h.toStatus]}>
                        <div className="alert-timeline-head">
                          <span className="alert-timeline-status">
                            <Badge tone="gray">{alertLabels[h.fromStatus]}</Badge>
                            <ArrowRight size={14} aria-label={t('chuyển sang')} />
                            <Badge tone={statusTones[h.toStatus]}>{alertLabels[h.toStatus]}</Badge>
                          </span>
                          <time dateTime={h.changedAt}>{time(h.changedAt)}</time>
                        </div>
                        <p className="alert-timeline-actor">
                          {/* The history carries only an account id; name it instead of printing it. */}
                          {!h.changedBy
                            ? t('Hệ thống')
                            : h.changedBy === actor.id
                              ? t('Bạn')
                              : (h.changedByName ??
                                names.data?.[h.changedBy] ??
                                t('Người dùng khác'))}
                        </p>
                        {h.reason && (
                          <p className="alert-timeline-note">{historyReason(h.reason)}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
                {(event.acknowledgedByName || event.resolvedByName) && (
                  <p>
                    {event.acknowledgedByName &&
                      t('{name} đã tiếp nhận.', { name: event.acknowledgedByName })}{' '}
                    {event.resolvedByName &&
                      t('{name} đã giải quyết.', { name: event.resolvedByName })}
                  </p>
                )}
                {event.notifications && (
                  <>
                    <h3 aria-hidden="true">{t('Đã thông báo cho')}</h3>
                    <div className="table-scroll">
                      <table>
                        <caption className="sr-only">{t('Đã thông báo cho')}</caption>
                        <thead>
                          <tr>
                            <th scope="col">{t('Người nhận')}</th>
                            <th scope="col">{t('Kênh')}</th>
                            <th scope="col">{t('Trạng thái')}</th>
                            <th scope="col">{t('Đã xem')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {event.notifications.map((n) => (
                            <tr key={n.id}>
                              <td>
                                {n.recipientId === actor.id
                                  ? t('Bạn')
                                  : n.recipientName || t('Người dùng khác')}
                                {n.recipientRole && (
                                  <>
                                    <br />
                                    <small>
                                      {roles[n.recipientRole as keyof typeof roles] ??
                                        n.recipientRole}
                                    </small>
                                  </>
                                )}
                              </td>
                              <td>{deliveryChannelLabels[n.channel] ?? n.channel}</td>
                              <td>
                                <Badge
                                  tone={
                                    n.status === 'Sent'
                                      ? 'green'
                                      : n.status === 'Failed'
                                        ? 'red'
                                        : 'amber'
                                  }
                                >
                                  {deliveryStatusLabels[n.status] ?? n.status}
                                </Badge>
                                {n.sentAt && (
                                  <>
                                    <br />
                                    <small>{time(n.sentAt)}</small>
                                  </>
                                )}
                                {n.status === 'Failed' && n.failureReason && (
                                  <>
                                    <br />
                                    <small>{failureReasonText(n.failureReason)}</small>
                                  </>
                                )}
                              </td>
                              <td>{n.readAt ? time(n.readAt) : t('Chưa xem')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!event.notifications.length && (
                        <p className="empty">
                          {t('Chưa có thông báo nào được ghi nhận cho cảnh báo này.')}
                        </p>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </State>
        </div>
      </Dialog>
      {action && event && !detail.isError && (
        <Confirm
          title={actionLabels[action]}
          description={
            action === 'called'
              ? t(
                  'Chỉ xác nhận khi bạn đã thực sự gọi cho người được chăm sóc, người thân hoặc 115; Web không tự gọi. Sau khi xác nhận, cảnh báo kết thúc ở trạng thái Đã gọi và không chuyển sang Đã giải quyết được nữa. {p1}',
                  { p1: notes || t('Không có ghi chú.') },
                )
              : t('Xác nhận xử lý cảnh báo này? {p1}', {
                  p1: notes || t('Không có ghi chú.'),
                })
          }
          onClose={() => setAction(null)}
          onConfirm={async () => {
            setPending(true);
            setMessage('');
            setContacts(null);
            try {
              const result = await emergenciesApi.act(
                actor,
                id,
                event.currentStatus,
                action,
                notes,
              );
              setContacts(result);
              setNotes('');
              setMessage(t('Máy chủ đã xác nhận cập nhật.'));
            } catch (err) {
              setMessage(
                errorText(err, t('Không thể xử lý.')) +
                  t(' Chưa xác nhận thành công; kiểm tra trạng thái mới trước khi thử lại.'),
              );
            } finally {
              await Promise.all([
                cache.invalidateQueries({ queryKey: ['api-alerts', actor.id, actor.orgId] }),
                cache.invalidateQueries({ queryKey: key }),
                cache.invalidateQueries({
                  queryKey: ['api-alert-permission', actor.id, actor.orgId],
                }),
              ]);
              setAction(null);
              setPending(false);
            }
          }}
        />
      )}
    </>
  );
}

/** WF-01: scene photo taken by Mobile when the alert fired. Loaded with auth as a blob, never a raw URL. */
function AlertSnapshot({
  actor,
  id,
  hasSnapshot,
  canView,
}: {
  actor: Person;
  id: string;
  hasSnapshot: boolean;
  /** BE serves the photo only to caregivers allowed to handle the alert; undefined while checking. */
  canView: boolean | undefined;
}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [large, setLarge] = useState(false);
  const enabled = hasSnapshot && emergenciesApi.snapshotReady && canView === true;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let objectUrl = '';
    const clean = () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    const off = onSessionEnded(() => {
      clean();
      setUrl('');
    });
    void emergenciesApi
      .snapshot(actor, id, controller.signal)
      .then((blob) => {
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(errorText(err, t('Không tải được ảnh.')));
      });
    return () => {
      off();
      clean();
    };
  }, [actor, id, enabled, attempt]);
  let body;
  if (!hasSnapshot) body = <p>{t('Không có ảnh chụp sự kiện.')}</p>;
  else if (!emergenciesApi.snapshotReady)
    body = (
      <p>
        {t(
          'Sự kiện này có ảnh hiện trường. Ảnh sẽ xem được tại đây khi máy chủ mở chức năng tải ảnh.',
        )}
      </p>
    );
  else if (canView === undefined) body = <p role="status">{t('Đang kiểm tra quyền xem ảnh…')}</p>;
  else if (!canView)
    body = <p>{t('Chỉ người có quyền nhận và xử lý cảnh báo mới xem được ảnh hiện trường.')}</p>;
  else if (error)
    body = (
      <div role="alert">
        <p>{error}</p>
        <button
          className="btn small"
          onClick={() => {
            setUrl('');
            setError('');
            setAttempt(attempt + 1);
          }}
        >
          {t('Thử tải ảnh lại')}
        </button>
      </div>
    );
  else if (url)
    body = (
      <>
        {/* Shown in place: a blob link opened in a new tab is saved as a file by some browsers. */}
        <button type="button" className="alert-snapshot" onClick={() => setLarge(true)}>
          <img
            src={url}
            alt={t('Ảnh hiện trường lúc phát hiện cảnh báo')}
            onError={() => setError(t('Ảnh không thể hiển thị.'))}
          />
          <span>{t('Mở ảnh cỡ lớn')}</span>
        </button>
        {large && (
          <Dialog title={t('Ảnh hiện trường')} onClose={() => setLarge(false)}>
            <img
              className="alert-snapshot-large"
              src={url}
              alt={t('Ảnh hiện trường lúc phát hiện cảnh báo')}
            />
          </Dialog>
        )}
      </>
    );
  else body = <p role="status">{t('Đang tải ảnh…')}</p>;
  return (
    <section className="stack" aria-label={t('Ảnh hiện trường')}>
      <h3>{t('Ảnh hiện trường')}</h3>
      {body}
    </section>
  );
}
