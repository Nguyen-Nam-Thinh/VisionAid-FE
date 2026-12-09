import { RefreshCw } from 'lucide-react';
import { PageJump } from '../../components/PageJump';
import { t, formatLocaleDateTime } from '../../i18n';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../../hooks/useService';
import {
  callsApi,
  callEndReason,
  callStatuses,
  callTriggers,
  type CallFilters,
  type CallHistoryItem,
} from '../../services/api/calls';
import { PageHead, State, Dialog, Badge } from '../../components/UI';
import type { Person } from '../../models/domain';
import { SearchPicker } from '../../components/SearchPicker';
import { searchAccounts, searchCareRecipients } from '../../services/api/pickers';
import { FilterPanel } from '../../components/FilterPanel';
import { caregivingApi } from '../../services/api/caregiving';
import { accountsApi } from '../../services/api/accounts';
import { collectPages, pageOf } from '../../services/api/textSearch';
/** 125 → "2 phút 5 giây". */
const callLength = (seconds: number) =>
  seconds < 60
    ? t('{durationSeconds} giây', { durationSeconds: seconds })
    : t('{m} phút {s} giây', { m: Math.floor(seconds / 60), s: seconds % 60 });
const time = (value: string | null) => (value ? formatLocaleDateTime(value) : t('Chưa có'));
// The detail shows seconds, so start and pick-up a few seconds apart no longer look identical.
const exact = (value: string | null) =>
  value
    ? formatLocaleDateTime(value, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : t('Chưa có');
const statusTone = {
  Initiated: 'amber',
  Ringing: 'amber',
  Connected: 'blue',
  Ended: 'green',
  Missed: 'red',
  Rejected: 'gray',
} as const;
/** Talk time, or why there was none. */
const lengthText = (call: { durationSeconds: number | null; status: string }) =>
  call.durationSeconds !== null
    ? callLength(call.durationSeconds)
    : ['Missed', 'Rejected'].includes(call.status)
      ? t('Không có (chưa bắt máy)')
      : t('Đang diễn ra');
export function ApiCalls() {
  const { data: actor } = useSession();
  return actor?.role === 'Caregiver' || actor?.role === 'CenterAdmin' ? (
    <History key={actor.id + actor.orgId} actor={actor} />
  ) : null;
}
function History({ actor }: { actor: Person }) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<CallFilters>({ viuUserId: '', dateFrom: '', dateTo: '' });
  const [selected, setSelected] = useState<CallHistoryItem | null>(null);
  const [viu, setViu] = useState('');
  const [draftText, setDraftText] = useState('');
  const [viuText, setViuText] = useState('');
  const center = actor.role === 'CenterAdmin';
  const viuSearch = center ? searchAccounts(actor, 'VisuallyImpaired') : searchCareRecipients();
  const result = useQuery({
    queryKey: ['api-calls', actor.id, actor.orgId, page, filters, viuText],
    queryFn: async ({ signal }) => {
      if (!viuText) return callsApi.history(actor, page, filters, signal);
      // Calls only carry the person's id: find everyone whose name/email contains the words.
      const ids = (await viuSearch(viuText, signal)).map((option) => option.value);
      if (!ids.length) return pageOf<CallHistoryItem>([], 1);
      if (ids.length === 1)
        return callsApi.history(actor, page, { ...filters, viuUserId: ids[0] }, signal);
      const wanted = new Set(ids);
      const rows = await collectPages((p) => callsApi.history(actor, p, filters, signal, 100));
      return pageOf(
        rows.filter((call) => !!call.viuUserId && wanted.has(call.viuUserId)),
        page,
      );
    },
    retry: false,
  });
  // Calls only carry the VIU id; show a name when the person is in the first page of the scope.
  const people = useQuery({
    queryKey: ['call-people', actor.id, actor.orgId],
    queryFn: async ({ signal }) =>
      center
        ? (
            await accountsApi.list(
              actor,
              {
                page: 1,
                search: '',
                role: 'VisuallyImpaired',
                active: '',
                deleted: '',
                organizationId: '',
              },
              signal,
            )
          ).items
        : (await caregivingApi.users(1, '', signal)).items,
    retry: false,
  });
  const nameOf = (id: string | null) =>
    id
      ? (people.data?.find((person) => person.id === id)?.fullName ?? t('Một người được chăm sóc'))
      : t('Không còn thông tin');
  return (
    <>
      <PageHead
        title={t('Lịch sử cuộc gọi')}
        description={
          center
            ? t('Các cuộc gọi của người khiếm thị thuộc trung tâm. Chỉ xem, không gọi từ đây.')
            : t('Các cuộc gọi bạn đã thực hiện hoặc nhận.')
        }
      />
      <section className="glass card stack">
        <FilterPanel
          active={
            [filters.viuUserId || viuText, filters.dateFrom, filters.dateTo].filter(Boolean).length
          }
          onApply={(form) => {
            const data = new FormData(form);
            setViuText(viu ? '' : draftText.trim());
            setFilters({
              viuUserId: viu,
              dateFrom: String(data.get('dateFrom') || ''),
              dateTo: String(data.get('dateTo') || ''),
            });
            setPage(1);
            setSelected(null);
          }}
          onReset={() => {
            setViu('');
            setDraftText('');
            setViuText('');
            setFilters({ viuUserId: '', dateFrom: '', dateTo: '' });
            setPage(1);
            setSelected(null);
          }}
          tools={
            <button
              type="button"
              className="btn"
              disabled={result.isFetching}
              onClick={() => {
                setSelected(null);
                void result.refetch();
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {t('Tải lại')}
            </button>
          }
        >
          <SearchPicker
            wide
            label={center ? t('Người khiếm thị') : t('Người được chăm sóc')}
            placeholder={t('Gõ tên hoặc email')}
            value={viu}
            onChange={setViu}
            freeText
            text={draftText}
            onText={setDraftText}
            search={viuSearch}
            queryKey={['call-viu', actor.id, actor.orgId]}
          />
          <div className="filter-range wide">
            <label className="field">
              {t('Từ thời điểm')}
              <input name="dateFrom" type="datetime-local" />
            </label>
            <label className="field">
              {t('Đến thời điểm')}
              <input name="dateTo" type="datetime-local" />
            </label>
          </div>
        </FilterPanel>
        <State loading={result.isPending} error={result.error} retry={() => result.refetch()}>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('Bắt đầu')}</th>
                  <th>{center ? t('Người khiếm thị') : t('Người được chăm sóc')}</th>
                  <th>{t('Loại cuộc gọi')}</th>
                  <th>{t('Trạng thái')}</th>
                  <th>{t('Thời lượng')}</th>
                  <th>{t('Thao tác')}</th>
                </tr>
              </thead>
              <tbody>
                {result.data?.items.map((call) => (
                  <tr key={call.sessionId}>
                    <td>{time(call.startedAt)}</td>
                    <td>{nameOf(call.viuUserId)}</td>
                    <td>{callTriggers[call.triggerType]}</td>
                    <td>
                      <Badge tone={statusTone[call.status] ?? 'gray'}>
                        {callStatuses[call.status]}
                      </Badge>
                    </td>
                    <td>{lengthText(call)}</td>
                    <td>
                      <button className="btn small" onClick={() => setSelected(call)}>
                        {t('Chi tiết')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!result.data?.items.length && (
              <p className="empty">{t('Không có cuộc gọi nào để hiển thị.')}</p>
            )}
          </div>
          <div className="row pagination">
            <span>
              {t('{p0} cuộc gọi · Trang {page}/{p4}', {
                p0: result.data?.totalCount ?? 0,
                page,
                p4: Math.max(1, result.data?.totalPages ?? 1),
              })}
            </span>
            {(result.data?.hasPreviousPage || result.data?.hasNextPage) && (
              <button
                className="btn"
                disabled={!result.data?.hasPreviousPage || result.isFetching}
                onClick={() => {
                  setPage(page - 1);
                  setSelected(null);
                }}
              >
                {t('Trang trước')}
              </button>
            )}
            {(result.data?.hasPreviousPage || result.data?.hasNextPage) && (
              <button
                className="btn"
                disabled={!result.data?.hasNextPage || result.isFetching}
                onClick={() => {
                  setPage(page + 1);
                  setSelected(null);
                }}
              >
                {t('Trang sau')}
              </button>
            )}
            {result.data && (
              <PageJump
                page={result.data.page}
                pages={result.data.totalPages}
                busy={result.isFetching}
                onGo={(n) => {
                  setPage(n);
                  setSelected(null);
                }}
              />
            )}
          </div>
          {selected && (
            <Dialog title={t('Chi tiết cuộc gọi')} onClose={() => setSelected(null)}>
              <div className="stack" style={{ overflowWrap: 'anywhere' }}>
                <dl className="record-details">
                  <div>
                    <dt>{t('Người được chăm sóc')}</dt>
                    <dd>{nameOf(selected.viuUserId)}</dd>
                  </div>
                  <div>
                    <dt>{t('Loại cuộc gọi')}</dt>
                    <dd>{callTriggers[selected.triggerType]}</dd>
                  </div>
                  <div>
                    <dt>{t('Trạng thái')}</dt>
                    <dd>
                      <Badge tone={statusTone[selected.status] ?? 'gray'}>
                        {callStatuses[selected.status]}
                      </Badge>
                    </dd>
                  </div>
                  <div>
                    <dt>{t('Thời lượng')}</dt>
                    <dd>{lengthText(selected)}</dd>
                  </div>
                  <div>
                    <dt>{t('Bắt đầu')}</dt>
                    <dd>{exact(selected.startedAt)}</dd>
                  </div>
                  <div>
                    <dt>{t('Lúc bắt máy')}</dt>
                    <dd>
                      {selected.connectedAt ? exact(selected.connectedAt) : t('Chưa bắt máy')}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('Kết thúc')}</dt>
                    <dd>{exact(selected.endedAt)}</dd>
                  </div>
                  <div>
                    <dt>{t('Lý do')}</dt>
                    <dd>{callEndReason(selected.endReason)}</dd>
                  </div>
                </dl>
                <p className="muted">
                  {t(
                    'Giờ bắt máy là lúc máy chủ ghi nhận; chưa chắc hai bên đã nghe, thấy được nhau.',
                  )}
                </p>
              </div>
            </Dialog>
          )}
        </State>
      </section>
    </>
  );
}
