import { t, formatLocaleDateTime } from '../../i18n';
import { PageJump } from '../../components/PageJump';
import { errorText } from '../../services/http/serverMessages';
import { useState } from 'react';
import { keepPreviousData, useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import * as AnimatedTabs from '@animate-ui/react/primitives/radix-ui/tabs';
import { FilterPanel } from '../../components/FilterPanel';
import { Badge, State } from '../../components/UI';
import {
  activityApi,
  activityDateRange,
  mapLink,
  timelineTypeLabels,
  timelineTypes,
} from '../../services/api/activity';
import type { HistoryRange } from '../../services/api/locations';
import {
  decisionLabels,
  engineLabels,
  timelineDetail,
  timelineResult,
  qrContentText,
} from '../../constants/serverValues';
import type { Person } from '../../models/domain';

function Place({ latitude, longitude }: { latitude: number | null; longitude: number | null }) {
  const href = mapLink(latitude, longitude);
  return href ? (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {t('Xem bản đồ')}
    </a>
  ) : (
    <>{t('Không có vị trí')}</>
  );
}

/**
 * How much a timeline row needs the caregiver's eye: an emergency nobody has handled yet
 * ("urgent"), any other emergency or a safe-zone event ("important"), the rest ("").
 */
function rowWeight(type: string, result: string | null) {
  if (type === 'Emergency') return result === 'Sent' ? 'urgent' : 'important';
  if (type === 'BoundaryEvent') return 'important';
  return '';
}
/** Empty values read in a softer grey so the real information stands out. */
const quiet = (text: string) => <span className="timeline-quiet">{text}</span>;

function Pages({
  page,
  pages,
  total,
  busy,
  previous,
  next,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  busy: boolean;
  previous: boolean;
  next: boolean;
  onPage: (page: number) => void;
}) {
  return (
    <div className="row pagination">
      <span>
        {t('{totalCount} kết quả · Trang {page}/{p4}', {
          totalCount: total,
          page,
          p4: Math.max(1, pages),
        })}
      </span>
      {(previous || next) && (
        <button className="btn" disabled={busy || !previous} onClick={() => onPage(page - 1)}>
          {t('Trang trước')}
        </button>
      )}
      {(previous || next) && (
        <button className="btn" disabled={busy || !next} onClick={() => onPage(page + 1)}>
          {t('Trang sau')}
        </button>
      )}
      <PageJump page={page} pages={pages} busy={busy} onGo={onPage} />
    </div>
  );
}

/**
 * Traceability for one care recipient: every activity on one timeline (with what the app said and
 * where), and every guidance sentence, whether the server or the phone decided it.
 */
export function ActivityTimeline({
  actor,
  viuId,
  name,
}: {
  actor: Person;
  viuId: string;
  name: string;
}) {
  const [range, setRange] = useState<HistoryRange>({ dateFrom: '', dateTo: '' });
  const [types, setTypes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const cache = useQueryClient();
  const keys = [
    ['api-activity-timeline', actor.id, actor.orgId, viuId],
    ['api-activity-guidance', actor.id, actor.orgId, viuId],
  ];
  const fetching = useIsFetching({
    predicate: (q) => keys.some((key) => key.every((part, i) => q.queryKey[i] === part)),
  });
  return (
    <section className="glass card stack" aria-labelledby="timeline-title">
      <h2 id="timeline-title">{t('Truy vết hoạt động của {name}', { name })}</h2>
      <FilterPanel
        active={[range.dateFrom, range.dateTo, types.length ? 'x' : ''].filter(Boolean).length}
        onApply={(form) => {
          const fields = new FormData(form);
          try {
            setRange(
              activityDateRange(String(fields.get('from') || ''), String(fields.get('to') || '')),
            );
            const type = String(fields.get('type') || '');
            setTypes(type ? [type] : []);
            setError('');
          } catch (err) {
            setError(errorText(err));
          }
        }}
        onReset={() => {
          setRange({ dateFrom: '', dateTo: '' });
          setTypes([]);
          setError('');
        }}
        tools={
          // Reload sits beside the filter, like every other list; it refreshes both views.
          <button
            type="button"
            className="btn"
            disabled={fetching > 0}
            onClick={() =>
              void Promise.all(keys.map((queryKey) => cache.invalidateQueries({ queryKey })))
            }
          >
            <RefreshCw size={16} aria-hidden="true" />
            {t('Tải lại')}
          </button>
        }
      >
        <label className="field">
          {t('Loại hoạt động')}
          <select name="type" defaultValue={types[0] ?? ''}>
            <option value="">{t('Tất cả hoạt động')}</option>
            {timelineTypes.map((type) => (
              <option key={type} value={type}>
                {timelineTypeLabels[type]}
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
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <AnimatedTabs.Root defaultValue="timeline" className="stack trace-tabs">
        <AnimatedTabs.List className="tabs-list" aria-label={t('Cách xem')}>
          <AnimatedTabs.Trigger value="timeline" className="tabs-trigger">
            {t('Dòng thời gian')}
          </AnimatedTabs.Trigger>
          <AnimatedTabs.Trigger value="guidance" className="tabs-trigger">
            {t('Chỉ dẫn di chuyển')}
          </AnimatedTabs.Trigger>
        </AnimatedTabs.List>
        <AnimatedTabs.Content value="timeline">
          <Timeline
            key={JSON.stringify([range, types])}
            actor={actor}
            viuId={viuId}
            range={range}
            types={types}
          />
        </AnimatedTabs.Content>
        <AnimatedTabs.Content value="guidance">
          <Guidance key={JSON.stringify(range)} actor={actor} viuId={viuId} range={range} />
        </AnimatedTabs.Content>
      </AnimatedTabs.Root>
    </section>
  );
}

function Timeline({
  actor,
  viuId,
  range,
  types,
}: {
  actor: Person;
  viuId: string;
  range: HistoryRange;
  types: string[];
}) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['api-activity-timeline', actor.id, actor.orgId, viuId, range, types, page],
    queryFn: ({ signal }) => activityApi.timeline(actor, viuId, page, range, types, signal),
    placeholderData: keepPreviousData,
    retry: false,
    refetchInterval: 30000,
  });
  const data = query.data;
  return (
    <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
      {data && (
        <div className="table-scroll" role="region" aria-label={t('Dòng thời gian')} tabIndex={0}>
          <table className="activity-table" style={{ minWidth: 820 }}>
            <thead>
              <tr>
                <th scope="col">{t('Thời gian')}</th>
                <th scope="col">{t('Hoạt động')}</th>
                <th scope="col">{t('Chi tiết')}</th>
                <th scope="col">{t('Kết quả')}</th>
                <th scope="col">{t('Câu đã đọc')}</th>
                <th scope="col">{t('Vị trí')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const weight = rowWeight(item.activityType, item.result);
                const detail = timelineDetail(item.activityType, item.detail);
                const spoken = qrContentText(item.spokenText);
                return (
                  <tr
                    key={item.activityType + item.sourceId}
                    className={weight ? 'timeline-' + weight : undefined}
                  >
                    <td>{formatLocaleDateTime(item.occurredAt)}</td>
                    <td className="timeline-activity">
                      {timelineTypeLabels[item.activityType] ?? item.activityLabel}
                      {weight === 'urgent' && (
                        <>
                          {' '}
                          <Badge tone="red">{t('Cần xử lý')}</Badge>
                        </>
                      )}
                    </td>
                    {/* The same long text is printed once: under "Câu đã đọc" when it was read out. */}
                    <td>
                      {detail && detail !== spoken
                        ? detail
                        : detail
                          ? quiet(t('Như câu đã đọc'))
                          : quiet(t('Không có'))}
                    </td>
                    <td>
                      {timelineResult(item.activityType, item.result) || quiet(t('Không có'))}
                      {item.actorName && (
                        <>
                          <br />
                          <small className="muted">
                            {t('Người xử lý: {name}', { name: item.actorName })}
                          </small>
                        </>
                      )}
                    </td>
                    <td>{spoken || quiet(t('Không đọc thành tiếng'))}</td>
                    <td>
                      <Place latitude={item.latitude} longitude={item.longitude} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!data.items.length && (
            <p className="empty">{t('Không có hoạt động nào để hiển thị.')}</p>
          )}
        </div>
      )}
      {data && (
        <Pages
          page={data.page}
          pages={data.totalPages}
          total={data.totalCount}
          busy={query.isFetching}
          previous={data.hasPreviousPage}
          next={data.hasNextPage}
          onPage={setPage}
        />
      )}
    </State>
  );
}

function Guidance({ actor, viuId, range }: { actor: Person; viuId: string; range: HistoryRange }) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['api-activity-guidance', actor.id, actor.orgId, viuId, range, page],
    queryFn: ({ signal }) => activityApi.guidance(actor, viuId, page, range, signal),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const data = query.data;
  return (
    <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
      <p>
        {t(
          'Mỗi dòng là một quyết định dẫn đường. "Điện thoại tự quyết định" là khi máy chủ chậm, mất mạng hoặc chưa có phiên; câu đã đọc trống nghĩa là ứng dụng không nói gì.',
        )}
      </p>
      {data && (
        <div
          className="table-scroll"
          role="region"
          aria-label={t('Chỉ dẫn di chuyển')}
          tabIndex={0}
        >
          <table className="activity-table" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th scope="col">{t('Thời gian')}</th>
                <th scope="col">{t('Quyết định')}</th>
                <th scope="col">{t('Nơi quyết định')}</th>
                <th scope="col">{t('Câu đã đọc')}</th>
                <th scope="col">{t('Vị trí')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td>{formatLocaleDateTime(item.spokenAt ?? item.createdAt)}</td>
                  <td>{decisionLabels[item.decision] ?? item.decision}</td>
                  <td>
                    <Badge tone={item.engineUsed === 'OnDeviceRules' ? 'amber' : 'blue'}>
                      {engineLabels[item.engineUsed] ?? item.engineUsed}
                    </Badge>
                  </td>
                  <td>{item.spokenText || quiet(t('Không nói gì'))}</td>
                  <td>
                    <Place latitude={item.latitude} longitude={item.longitude} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && (
            <p className="empty">{t('Chưa có chỉ dẫn di chuyển nào được ghi nhận.')}</p>
          )}
        </div>
      )}
      {data && (
        <Pages
          page={data.page}
          pages={data.totalPages}
          total={data.totalCount}
          busy={query.isFetching}
          previous={data.hasPreviousPage}
          next={data.hasNextPage}
          onPage={setPage}
        />
      )}
    </State>
  );
}
