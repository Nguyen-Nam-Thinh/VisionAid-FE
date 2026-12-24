import { engineLabels } from '../../constants/serverValues';
import { PageJump } from '../../components/PageJump';
import { errorText } from '../../services/http/serverMessages';
import { BarChart3, CircleCheck, CircleX, Clock, ListChecks, RefreshCw } from 'lucide-react';
import { PageTabs } from '../../components/PageTabs';
import { t, msg, labelMap, tText, formatNumber, formatPercent } from '../../i18n';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../../hooks/useService';
import { PageHead, State, Dialog } from '../../components/UI';
import { formatTime } from '../../constants/labels';
import {
  monitoringApi,
  retryBlockedLabels,
  auditActions,
  auditActionLabels,
  auditTargets,
  guidanceEngines,
  type MonitoringKind,
  type MonitoringFilters,
  type MonitoringRecord,
} from '../../services/api/monitoring';
import type { Person } from '../../models/domain';
import { SearchPicker } from '../../components/SearchPicker';
import { deliveryStatusLabels, failureReasonText, inboxTypeLabels } from '../../services/api/inbox';
import { searchAccounts } from '../../services/api/pickers';
import { accountsApi } from '../../services/api/accounts';
import { FilterPanel } from '../../components/FilterPanel';
import { collectPages, containsText, pageOf } from '../../services/api/textSearch';
import { useAuditTargetNames } from './auditTargets';

const titles = labelMap({
  metrics: msg('Hiệu năng AI'),
  audit: msg('Nhật ký thao tác'),
  delivery: msg('Theo dõi thông báo'),
  guidance: msg('Nhật ký chỉ dẫn'),
});
const labels: Record<string, string> = labelMap({
  sessionId: msg('Mã phiên điều hướng'),
  userId: msg('Người dùng'),
  frameId: msg('Mã khung hình'),
  decision: msg('Quyết định'),
  engineUsed: msg('Bộ xử lý'),
  latencyMs: msg('Thời gian xử lý'),
  overrideReason: msg('Kiểm tra an toàn'),
  id: msg('Mã bản ghi'),
  modelName: msg('Mô hình'),
  modelVersion: msg('Phiên bản'),
  metricDate: msg('Ngày'),
  sourceTable: msg('Nguồn dữ liệu'),
  totalRequests: msg('Tổng lượt'),
  successfulRequests: msg('Thành công'),
  failedRequests: msg('Thất bại'),
  avgConfidence: msg('Độ tin cậy trung bình'),
  avgLatencyMs: msg('Thời gian trung bình'),
  p95LatencyMs: msg('Thời gian P95'),
  p99LatencyMs: msg('Thời gian P99'),
  errorCount: msg('Số lỗi'),
  aggregatedBy: msg('Nguồn tổng hợp'),
  recordedAt: msg('Tổng hợp lúc'),
  actorName: msg('Người thực hiện'),
  actorEmail: msg('Email người thực hiện'),
  actorId: msg('Mã người thực hiện'),
  actionType: msg('Hành động'),
  targetTable: msg('Đối tượng'),
  targetRecordId: msg('Mã đối tượng'),
  performedAt: msg('Thời gian'),
  sourceType: msg('Nguồn thông báo'),
  emergencyEventId: msg('Mã cảnh báo khẩn cấp'),
  locationBoundaryEventId: msg('Mã sự kiện vùng an toàn'),
  recipientId: msg('Người nhận'),
  notificationType: msg('Loại thông báo'),
  channel: msg('Kênh gửi'),
  status: msg('Trạng thái'),
  failureReason: msg('Lý do thất bại'),
  retryCount: msg('Số lần đã gửi lại'),
  lastRetriedAt: msg('Lần gửi lại gần nhất'),
  sentAt: msg('Gửi thành công lúc'),
  canRetry: msg('Có thể gửi lại'),
  retryBlockedReason: msg('Vì sao không gửi lại được'),
  createdAt: msg('Thời gian tạo'),
});
const columns = {
  guidance: ['createdAt', 'userId', 'engineUsed', 'decision', 'latencyMs'],
  metrics: [
    'metricDate',
    'modelName',
    'modelVersion',
    'totalRequests',
    'successfulRequests',
    'failedRequests',
    'avgLatencyMs',
  ],
  audit: ['performedAt', 'actorName', 'actionType', 'targetTable'],
  delivery: ['createdAt', 'recipientId', 'channel', 'notificationType', 'status'],
};
// UC-117: BE logs delivery for FCM and Email only; SignalR has no delivery rows to filter or count.
const channelLabels: Record<string, string> = labelMap({
  Fcm: msg('Thông báo trên thiết bị'),
  Email: msg('Email'),
});
const decisions = new Map([
  ['STOP', msg('Dừng lại')],
  ['TURN_LEFT', msg('Rẽ trái')],
  ['TURN_RIGHT', msg('Rẽ phải')],
  ['PROCEED', msg('Đi tiếp')],
]);
// Record ids and aggregation internals stay out of the details dialog; ids are only used to
// filter (e.g. "same navigation session"), never shown.
// Fields without a Vietnamese label (codes, internals the server may add later) are not shown.
const hiddenDetail = (key: string) =>
  key === 'id' || key.endsWith('Id') || key === 'aggregatedBy' || !labels[key];
// Server-side table/entity names in plain words; unknown ones fall back to the raw name.
const entities: Record<string, string> = labelMap({
  user: msg('Tài khoản'),
  organization: msg('Tổ chức'),
  caregiverlink: msg('Liên kết chăm sóc'),
  emergencyevent: msg('Cảnh báo khẩn cấp'),
  emergencycontact: msg('Liên hệ khẩn cấp'),
  faceregistryperson: msg('Người quen trong danh bạ gương mặt'),
  faceregistryimage: msg('Ảnh gương mặt'),
  facerecognitionlog: msg('Nhận diện gương mặt'),
  savedlocation: msg('Địa điểm đã lưu'),
  geofence: msg('Vùng an toàn'),
  systemconfiguration: msg('Cấu hình hệ thống'),
  systemconfigurationhistory: msg('Lịch sử cấu hình'),
  globalnotificationrule: msg('Quy tắc thông báo'),
  organizationlicensepool: msg('Kho suất sử dụng của tổ chức'),
  alertnotification: msg('Thông báo cảnh báo'),
  licensepackage: msg('Gói dịch vụ'),
  licensesubscription: msg('Đăng ký gói'),
  paymenttransaction: msg('Giao dịch thanh toán'),
  webrtcsession: msg('Cuộc gọi'),
  webrtciceserver: msg('Máy chủ hỗ trợ cuộc gọi'),
  obstacledetectionsession: msg('Phiên phát hiện vật cản'),
  ocrrequest: msg('Đọc chữ'),
  qrscanresult: msg('Quét mã QR'),
  voicecommandlog: msg('Lệnh giọng nói'),
  navigationguidancelog: msg('Hướng dẫn di chuyển'),
});
const entityText = (raw: string) => {
  const key = raw.toLowerCase().replace(/_/g, '').replace(/logs$/, 'log').replace(/s$/, '');
  return entities[key] ?? entities[key + 's'] ?? t('Dữ liệu khác');
};
// AI models BE aggregates metrics for, named by what they do; the model name stays in brackets.
const models: Record<string, string> = labelMap({
  FaceNet: msg('Nhận diện gương mặt (FaceNet)'),
  SpeechRecognition: msg('Nhận lệnh giọng nói'),
  VietOCR: msg('Đọc chữ (VietOCR)'),
  YOLOv8n: msg('Phát hiện vật cản (YOLOv8n)'),
  JEV: msg('Dẫn đường bằng AI (JEV)'),
  Groq: msg('Dẫn đường bằng AI dự phòng (Groq)'),
  RuleBased: msg('Dẫn đường theo quy tắc'),
});
const sourceTypes: Record<string, string> = labelMap({
  EmergencyEvent: msg('Cảnh báo khẩn cấp'),
  LocationBoundary: msg('Vùng an toàn'),
  System: msg('Hệ thống'),
});
// BE safety check on an AI answer (RuleBasedDecisionEngine): the rules replaced the answer because…
const overrideReasons: Record<string, string> = labelMap({
  MODEL_NOT_STOP: msg('AI chỉ đi tiếp dù vật cản đã quá gần nên được đổi thành Dừng lại'),
  MODEL_PROCEED_WHILE_BLOCKED: msg(
    'AI chỉ đi thẳng dù phía trước bị chắn nên được đổi theo quy tắc',
  ),
  MODEL_TURN_INTO_BLOCKED: msg('AI chỉ rẽ về phía đang bị chắn nên được đổi theo quy tắc'),
  MODEL_STOP_WITHOUT_BLOCKER: msg('AI chỉ dừng dù không có vật cản gần nên được đổi theo quy tắc'),
});
/** A record field as a person reads it; some fields depend on who made the decision. */
function recordValue(row: MonitoringRecord, key: string) {
  // The phone decided on its own: nothing went through the server, so there is no server time.
  if (key === 'latencyMs' && row.engineUsed === 'OnDeviceRules') return t('Không qua máy chủ');
  // Older BE deploys have no actorName; never show the raw actor ID.
  return valueText(key, key === 'actorName' ? (row.actorName ?? null) : row[key]);
}
/** The AI safety check only exists when a server AI (JEV or Groq) answered. */
const aiEngines = new Set(['Jev', 'Groq']);
const shownDetail = (row: MonitoringRecord, key: string) =>
  !hiddenDetail(key) && (key !== 'overrideReason' || aiEngines.has(String(row.engineUsed)));
function valueText(key: string, value: string | number | boolean | null) {
  if (key === 'overrideReason')
    return value
      ? (overrideReasons[String(value)] ?? t('Câu trả lời của AI đã được thay theo quy tắc'))
      : t('Giữ nguyên câu trả lời của AI');
  if (value === null || value === undefined)
    return key === 'actorId' || key === 'actorName' ? t('Hệ thống') : t('Chưa có dữ liệu');
  if (typeof value === 'boolean') return value ? t('Có') : t('Không');
  if (key === 'failureReason') return failureReasonText(String(value));
  if (key === 'sourceTable' || key === 'targetTable') return entityText(String(value));
  if (key === 'decision') return tText(decisions.get(String(value)) ?? msg('Khác'));
  if (key === 'engineUsed') return engineLabels[String(value)] ?? t('Khác');
  if (key === 'modelName') return models[String(value)] ?? String(value);
  if (key === 'sourceType') return sourceTypes[String(value)] ?? t('Khác');
  // yyyy-MM-dd → dd/MM/yyyy, like every other date on the web.
  if (key === 'metricDate') return String(value).split('-').reverse().join('/');
  if (key.endsWith('At')) return formatTime(String(value));
  if (key.endsWith('Ms')) return value + ' ms';
  if (key === 'avgConfidence') return formatPercent(Number(value));
  if (key === 'channel') return channelLabels[String(value)] ?? t('Khác');
  if (key === 'notificationType')
    // Every type the BE records (payment, renewal, escalation…), not only the routable ones.
    return inboxTypeLabels[String(value)] ?? t('Khác');
  if (key === 'actionType')
    return auditActionLabels[String(value) as keyof typeof auditActionLabels] ?? t('Khác');
  // Pending / Sent / Delivered / Failed in words; the raw code was shown for all but Failed.
  if (key === 'status') return deliveryStatusLabels[String(value)] ?? t('Khác');
  return String(value);
}
// Audit actions are a fixed list: match the typed text against the translated labels and codes.
/** The recipient of a delivery row by name; the row itself only carries the account id. */
function RecipientName({ actor, id, compact }: { actor: Person; id: string; compact?: boolean }) {
  const account = useQuery({
    queryKey: ['delivery-recipient', actor.id, id],
    queryFn: ({ signal }) => accountsApi.detail(actor, id, signal),
    staleTime: 5 * 60000,
    retry: false,
  });
  if (account.isPending) return <>{t('Đang tải…')}</>;
  if (!account.data) return <>{t('Người dùng không còn trong hệ thống')}</>;
  if (compact) return <>{account.data.fullName}</>;
  return (
    <>
      {account.data.fullName} · {account.data.email}
    </>
  );
}
export function ApiMonitoring({ kind }: { kind: MonitoringKind }) {
  const { data: actor } = useSession();
  if (actor?.role !== 'Admin')
    return (
      <p className="notice error" role="alert">
        {t('Chỉ quản trị viên hệ thống được xem dữ liệu này.')}
      </p>
    );
  return <Monitoring key={actor.id + kind} actor={actor} kind={kind} />;
}
/** Resend one failed notification; disabled with the reason when the BE says it would mislead. */
function RetryButton({
  actor,
  row,
  done,
}: {
  actor: Person;
  row: MonitoringRecord;
  done: (message: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const blocked =
    row.canRetry === false
      ? retryBlockedLabels[String(row.retryBlockedCode)] ||
        t('Máy chủ không cho gửi lại thông báo này.')
      : '';
  return (
    <>
      <button
        className="btn small"
        disabled={pending || !!blocked}
        title={blocked || undefined}
        aria-describedby={blocked ? 'retry-' + row.id : undefined}
        onClick={async () => {
          setPending(true);
          try {
            const result = await monitoringApi.retry(actor, row.id);
            done(
              result.status === 'Sent'
                ? t('Đã gửi lại thành công.')
                : result.status === 'Pending'
                  ? t('Đang gửi lại; trạng thái sẽ được cập nhật sau.')
                  : t('Gửi lại vẫn thất bại: {reason}', {
                      reason: failureReasonText(result.failureReason) || t('không rõ lý do'),
                    }),
            );
          } catch (error) {
            done(errorText(error, t('Không thể thực hiện.')));
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? t('Đang gửi lại…') : t('Gửi lại')}
      </button>
      {blocked && (
        <small id={'retry-' + row.id} className="muted retry-reason">
          {blocked}
        </small>
      )}
    </>
  );
}
function Monitoring({ actor, kind }: { actor: Person; kind: MonitoringKind }) {
  const [filters, setFilters] = useState<MonitoringFilters>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<MonitoringRecord | null>(null);
  const [retryNotice, setRetryNotice] = useState('');
  // Person filters take typed words (name/email contains) or one picked person; session and
  // record ids only come from a record's details.
  const [person, setPerson] = useState('');
  const [personText, setPersonText] = useState('');
  const [applied, setApplied] = useState('');
  const scope = (next: MonitoringFilters) => {
    setFilters(next);
    setPage(1);
    setSelected(null);
  };
  // Guidance records carry only the user id: show the person's name instead.
  const people = useQuery({
    queryKey: ['monitoring-people', actor.id],
    queryFn: async ({ signal }) => {
      const accounts = await collectPages((p) =>
        accountsApi.list(
          actor,
          {
            page: p,
            search: '',
            role: 'VisuallyImpaired',
            active: '',
            deleted: '',
            organizationId: '',
          },
          signal,
        ),
      );
      return new Map(accounts.map((account) => [account.id, account.fullName]));
    },
    enabled: kind === 'guidance',
    staleTime: 5 * 60000,
    retry: false,
  });
  const personName = (id: unknown) =>
    people.data?.get(String(id)) ??
    (people.isPending ? t('Đang tải…') : t('Người dùng không còn trong hệ thống'));
  const query = useQuery({
    queryKey: ['api-monitoring', actor.id, kind, filters, page, applied],
    queryFn: async ({ signal }) => {
      const text = applied.trim();
      if (!text) return monitoringApi.list(actor, kind, page, filters, signal);
      if (kind === 'audit') {
        // The API filters by one actor id; typed words are matched against every record.
        const rows = await collectPages((p) =>
          monitoringApi.list(actor, kind, p, filters, signal, 100),
        );
        return pageOf(
          rows.filter((row) =>
            containsText(
              text,
              row.actorName ? String(row.actorName) : t('Hệ thống'),
              row.actorEmail ? String(row.actorEmail) : '',
            ),
          ),
          page,
          10,
        );
      }
      // Guidance records carry only the user id: find the matching people, then their records.
      const people = new Set(
        (await searchAccounts(actor, 'VisuallyImpaired')(text, signal)).map((o) => o.value),
      );
      if (!people.size) return pageOf<MonitoringRecord>([], 1, 10);
      const rows = await collectPages((p) =>
        monitoringApi.list(actor, kind, p, filters, signal, 100),
      );
      return pageOf(
        rows.filter((row) => people.has(String(row.userId))),
        page,
        10,
      );
    },
    retry: false,
    gcTime: 0,
  });
  const targetName = useAuditTargetNames(
    actor,
    [...(query.data?.items ?? []), ...(selected ? [selected] : [])],
    kind === 'audit',
  );
  /** "Tài khoản · Nguyễn Văn A" when the record's name can be read, else just its type. */
  const cell = (row: MonitoringRecord, key: string) => {
    const text = recordValue(row, key);
    const name = key === 'targetTable' ? targetName(row) : '';
    return name ? `${text} · ${name}` : text;
  };
  return (
    <>
      <PageHead
        title={titles[kind]}
        description={
          kind === 'metrics'
            ? t('Mỗi ngày AI đã nhận diện bao nhiêu lần, mất bao lâu và chắc chắn đến mức nào.')
            : kind === 'guidance'
              ? t('Các chỉ dẫn tránh vật cản đã đọc cho người khiếm thị và thời gian phản hồi.')
              : kind === 'audit'
                ? t('Ai đã làm gì và vào lúc nào trên hệ thống. Chỉ xem, không sửa được.')
                : t(
                    'Số cảnh báo đã gửi được hoặc bị lỗi, và danh sách thông báo gửi không thành công.',
                  )
        }
      />
      <PageTabs
        label={t('Phần của trang')}
        tabs={[
          kind === 'delivery' && {
            value: 'overview',
            label: t('Tổng quan'),
            icon: BarChart3,
            content: <DeliveryStatus actor={actor} />,
          },
          {
            value: 'records',
            label: kind === 'delivery' ? t('Thông báo thất bại') : t('Tra cứu bản ghi'),
            icon: ListChecks,
            content: (
              <section className="glass card stack">
                <h2>{kind === 'delivery' ? t('Thông báo thất bại') : t('Tra cứu bản ghi')}</h2>
                {retryNotice && (
                  <p className="notice" role="status">
                    {retryNotice}
                  </p>
                )}
                <FilterPanel
                  active={
                    Object.entries(filters).filter(
                      ([key, value]) => value && key !== 'sessionId' && key !== 'targetRecordId',
                    ).length + (applied ? 1 : 0)
                  }
                  onReset={() => {
                    setPerson('');
                    setPersonText('');
                    setApplied('');
                    scope({});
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
                    const data = new FormData(form);
                    setApplied(person ? '' : personText.trim());
                    scope({
                      ...Object.fromEntries(
                        Array.from(data.entries()).map(([key, value]) => [
                          key,
                          String(value).trim(),
                        ]),
                      ),
                      ...(kind === 'audit' && {
                        actorId: person,
                        targetRecordId: filters.targetRecordId,
                      }),
                      ...(kind === 'guidance' && { userId: person, sessionId: filters.sessionId }),
                    });
                  }}
                >
                  {kind === 'guidance' && (
                    <>
                      <SearchPicker
                        wide
                        label={t('Người dùng')}
                        value={person}
                        onChange={setPerson}
                        freeText
                        text={personText}
                        onText={setPersonText}
                        search={searchAccounts(actor, 'VisuallyImpaired')}
                        queryKey={['guidance-user', actor.id]}
                      />
                      <label className="field wide">
                        {t('Bộ xử lý')}
                        <select name="engineUsed">
                          <option value="">{t('Mọi bộ xử lý')}</option>
                          {guidanceEngines.map((engine) => (
                            <option key={engine} value={engine}>
                              {engineLabels[engine] ?? engine}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                  {kind === 'metrics' && (
                    <label className="field wide">
                      {t('Tên mô hình')}
                      <select name="modelName" defaultValue={filters.modelName ?? ''}>
                        <option value="">{t('Mọi mô hình')}</option>
                        {Object.entries(models).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {kind === 'audit' && (
                    <>
                      <SearchPicker
                        label={t('Người thực hiện')}
                        placeholder={t('Gõ tên, email hoặc "Hệ thống"')}
                        value={person}
                        onChange={setPerson}
                        freeText
                        text={personText}
                        onText={setPersonText}
                        search={searchAccounts(actor)}
                        queryKey={['audit-actor', actor.id]}
                      />
                      <label className="field">
                        {t('Hành động')}
                        <select name="actionType" defaultValue={filters.actionType ?? ''}>
                          <option value="">{t('Mọi hành động')}</option>
                          {[...auditActions]
                            .sort((a, b) =>
                              auditActionLabels[a].localeCompare(auditActionLabels[b]),
                            )
                            .map((value) => (
                              <option key={value} value={value}>
                                {auditActionLabels[value]}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="field wide">
                        {t('Loại đối tượng')}
                        <select name="targetTable" defaultValue={filters.targetTable ?? ''}>
                          <option value="">{t('Mọi loại đối tượng')}</option>
                          {auditTargets.map((value) => (
                            <option key={value} value={value}>
                              {entityText(value)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                  {kind === 'delivery' && (
                    <label className="field wide">
                      {t('Kênh gửi')}
                      <select name="channel">
                        <option value="">{t('Tất cả kênh')}</option>
                        {Object.entries(channelLabels).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {/* The date range always sits on one row of its own. */}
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
                {(filters.sessionId || filters.targetRecordId) && (
                  <div className="row notice">
                    <span>
                      {filters.sessionId
                        ? t('Đang xem các bản ghi của một phiên điều hướng.')
                        : t('Đang xem các thao tác trên một {table} cụ thể.', {
                            table: filters.targetTable
                              ? entityText(filters.targetTable).toLocaleLowerCase('vi')
                              : t('đối tượng'),
                          })}
                    </span>
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => scope({ ...filters, sessionId: '', targetRecordId: '' })}
                    >
                      {t('Bỏ lọc này')}
                    </button>
                  </div>
                )}
                {kind === 'metrics' && (
                  <p>
                    {t(
                      'Số liệu của ngày hôm trước được tổng hợp lúc 07:00 sáng. Số thành công phụ thuộc quy tắc tổng hợp của từng nguồn.',
                    )}
                  </p>
                )}
                {kind === 'audit' && (
                  <p>
                    {t(
                      'Chi tiết hiển thị thông tin thao tác. Nội dung trước/sau, ghi chú và thông tin thiết bị chưa hiển thị vì có thể chứa dữ liệu nhạy cảm.',
                    )}
                  </p>
                )}
                {kind === 'guidance' && (
                  <div className="stack">
                    <p>{t('Không hiển thị hình ảnh hay lời nói của người khiếm thị.')}</p>
                    <div className="row">
                      <Link className="btn" to="/admin/metrics">
                        {t('Xem số liệu AI')}
                      </Link>
                      <Link className="btn" to="/admin/configurations">
                        {t('Cấu hình bộ xử lý')}
                      </Link>
                    </div>
                    <p>
                      {t(
                        '“Máy chủ (theo quy tắc)” và “Điện thoại tự quyết định” là khi AI đang tắt, trả lời chậm hoặc điện thoại mất mạng.',
                      )}
                    </p>
                  </div>
                )}
                {kind === 'metrics' && (
                  <p>
                    {t(
                      'Với số liệu dẫn đường, bản ghi thiếu thời gian phản hồi được tính là thất bại, kể cả khi bộ xử lý theo quy tắc đã đưa ra quyết định. Các số này không đánh giá độ đúng hoặc an toàn của hướng dẫn.',
                    )}
                  </p>
                )}
                <State
                  loading={query.isPending}
                  error={query.error}
                  retry={() => void query.refetch()}
                >
                  {query.data && (
                    <>
                      <div
                        className="table-scroll"
                        role="region"
                        aria-label={titles[kind]}
                        tabIndex={0}
                      >
                        <table style={{ minWidth: 720 }}>
                          <thead>
                            <tr>
                              {columns[kind].map((key) => (
                                <th key={key}>{labels[key]}</th>
                              ))}
                              <th>{t('Thao tác')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {query.data.items.map((row) => (
                              <tr key={row.id}>
                                {columns[kind].map((key) => (
                                  <td key={key}>
                                    {key === 'userId' ? (
                                      personName(row.userId)
                                    ) : key === 'recipientId' ? (
                                      row.recipientId ? (
                                        <RecipientName
                                          actor={actor}
                                          id={String(row.recipientId)}
                                          compact
                                        />
                                      ) : (
                                        t('Chưa có')
                                      )
                                    ) : (
                                      cell(row, key)
                                    )}
                                  </td>
                                ))}
                                <td>
                                  <div className="row">
                                    <button className="btn small" onClick={() => setSelected(row)}>
                                      {t('Chi tiết')}
                                    </button>
                                    {kind === 'delivery' && (
                                      <RetryButton
                                        actor={actor}
                                        row={row}
                                        done={(message) => {
                                          setRetryNotice(message);
                                          void query.refetch();
                                        }}
                                      />
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {!query.data.items.length && (
                          <p className="empty">{t('Không có bản ghi nào để hiển thị.')}</p>
                        )}
                      </div>
                      <div className="row pagination">
                        <span role="status">
                          {t('{totalCount} kết quả · Trang {page}/{p4}', {
                            totalCount: query.data.totalCount,
                            page: query.data.page,
                            p4: Math.max(1, query.data.totalPages),
                          })}
                        </span>
                        <div className="row">
                          {(query.data.hasPreviousPage || query.data.hasNextPage) && (
                            <button
                              className="btn"
                              disabled={!query.data.hasPreviousPage || query.isFetching}
                              onClick={() => {
                                setPage(page - 1);
                                setSelected(null);
                              }}
                            >
                              {t('Trang trước')}
                            </button>
                          )}
                          {(query.data.hasPreviousPage || query.data.hasNextPage) && (
                            <button
                              className="btn"
                              disabled={!query.data.hasNextPage || query.isFetching}
                              onClick={() => {
                                setPage(page + 1);
                                setSelected(null);
                              }}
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
                              setSelected(null);
                            }}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </State>
              </section>
            ),
          },
        ]}
      />
      {selected && (
        <Dialog title={t('Chi tiết bản ghi')} onClose={() => setSelected(null)}>
          <dl className="record-details">
            {kind === 'delivery' && selected.recipientId && (
              <div>
                <dt>{t('Người nhận')}</dt>
                <dd>
                  <RecipientName actor={actor} id={String(selected.recipientId)} />
                </dd>
              </div>
            )}
            {kind === 'guidance' && (
              <div>
                <dt>{labels.userId}</dt>
                <dd>{personName(selected.userId)}</dd>
              </div>
            )}
            {Object.entries(selected)
              .filter(([key]) => shownDetail(selected, key))
              .map(([key]) => (
                <div key={key}>
                  <dt>{labels[key] ?? key}</dt>
                  <dd style={{ whiteSpace: 'pre-wrap' }}>
                    {key === 'retryBlockedReason'
                      ? retryBlockedLabels[String(selected.retryBlockedCode)] ||
                        t('Máy chủ không cho gửi lại thông báo này.')
                      : cell(selected, key)}
                  </dd>
                </div>
              ))}
          </dl>
          {kind === 'guidance' && selected.sessionId && (
            <button
              className="btn"
              onClick={() => scope({ ...filters, sessionId: String(selected.sessionId) })}
            >
              {t('Xem cùng phiên điều hướng')}
            </button>
          )}
          {kind === 'audit' && selected.targetRecordId && (
            <button
              className="btn"
              onClick={() =>
                scope({
                  ...filters,
                  targetTable: String(selected.targetTable ?? ''),
                  targetRecordId: String(selected.targetRecordId),
                })
              }
            >
              {t('Xem các thao tác trên đối tượng này')}
            </button>
          )}
        </Dialog>
      )}
    </>
  );
}
function DeliveryStatus({ actor }: { actor: Person }) {
  const [period, setPeriod] = useState<'last24Hours' | 'last7Days'>('last24Hours');
  const query = useQuery({
    queryKey: ['api-delivery-status', actor.id],
    queryFn: ({ signal }) => monitoringApi.status(actor, signal),
    retry: false,
    gcTime: 0,
  });
  const stats = query.data?.[period];
  return (
    <section className="glass card stack" aria-labelledby="delivery-overview-title">
      <div className="row between">
        <h2 id="delivery-overview-title">{t('Tổng quan gửi cảnh báo')}</h2>
        <button
          aria-label={t('Tải lại thống kê')}
          className="btn"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} aria-hidden="true" />
          {t('Tải lại')}
        </button>
      </div>
      <div className="segmented" role="group" aria-label={t('Khoảng thời gian')}>
        {(['last24Hours', 'last7Days'] as const).map((key) => (
          <button
            key={key}
            type="button"
            className={'btn small' + (period === key ? ' is-active' : '')}
            aria-pressed={period === key}
            onClick={() => setPeriod(key)}
          >
            {key === 'last24Hours' ? t('24 giờ qua') : t('7 ngày qua')}
          </button>
        ))}
      </div>
      <State loading={query.isPending} error={query.error} retry={() => void query.refetch()}>
        {stats && (
          <>
            <div className="report-tiles delivery-tiles">
              {(
                [
                  [t('Đã gửi đi'), stats.totalSent, CircleCheck, 'success'],
                  [t('Gửi thất bại'), stats.totalFailed, CircleX, 'danger'],
                  [t('Đang chờ gửi'), stats.totalPending, Clock, 'warning'],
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
            <h3>{t('Theo cách gửi')}</h3>
            {stats.byChannel.length ? (
              <ul className="delivery-channels">
                {stats.byChannel.map((row) => {
                  const total = row.sent + row.failed;
                  const ok = total ? (row.sent / total) * 100 : 0;
                  return (
                    <li key={row.channel}>
                      <span className="delivery-channel-name">
                        {channelLabels[row.channel] ?? row.channel}
                      </span>
                      <span className="delivery-channel-track" aria-hidden="true">
                        <span style={{ width: ok + '%' }} />
                      </span>
                      <span className="delivery-channel-count">
                        {t('{sent} đã gửi · {failed} thất bại', {
                          sent: formatNumber(row.sent),
                          failed: formatNumber(row.failed),
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">{t('Chưa có cảnh báo nào được gửi trong khoảng này.')}</p>
            )}
            <p className="report-note">
              {t(
                '"Đã gửi đi" nghĩa là máy chủ đã chuyển cảnh báo đi, chưa chắc người nhận đã mở xem. Bộ lọc bên dưới chỉ áp dụng cho danh sách thông báo thất bại.',
              )}
            </p>
          </>
        )}
      </State>
    </section>
  );
}
