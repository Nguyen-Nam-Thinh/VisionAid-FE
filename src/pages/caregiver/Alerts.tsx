import { runtime } from '../../configs/runtime';
import { errorText } from '../../services/http/serverMessages';
import { t } from '../../i18n';
import { useNow } from '../../hooks/useNow';
import { useState } from 'react';
import { BellRing, Phone, TriangleAlert } from 'lucide-react';
import { useWorkspace } from '../../hooks/useWorkspace';
import { useCommand } from '../../hooks/useService';
import { useRealtime } from '../../hooks/useRealtime';
import { nextStates } from '../../services/policy';
import type { AlertStatus } from '../../models/domain';
import { PageHead, State, Badge, DataTable, Dialog, Confirm } from '../../components/UI';
import { formatTime, statuses } from '../../constants/labels';
export function Alerts() {
  const now = useNow();
  const { query, db } = useWorkspace();
  const cmd = useCommand();
  useRealtime();
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState('');
  const [action, setAction] = useState<AlertStatus | null>(null);
  const alert = db?.alerts.find((a) => a.id === selected);
  const label: Partial<Record<AlertStatus, string>> = {
    ACKNOWLEDGED: t('Xác nhận hỗ trợ'),
    ESCALATED: t('Chuyển cấp hỗ trợ'),
    RESOLVED: t('Đánh dấu đã giải quyết'),
  };
  return (
    <>
      <PageHead
        title={t('Trung tâm cảnh báo')}
        description={t('Ưu tiên phản hồi kịp thời. Mỗi thao tác đều được ghi nhận trong lịch sử.')}
        actions={
          <button
            className="btn"
            disabled={cmd.isPending}
            onClick={() => cmd.mutate({ type: 'simulate', event: 'alert' })}
          >
            <BellRing size={16} />
            {t('Tạo SOS mô phỏng')}
          </button>
        }
      />
      <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
        <div className="grid" style={{ marginBottom: 24 }}>
          {(['SENT', 'ACKNOWLEDGED', 'ESCALATED'] as AlertStatus[]).map((s) => (
            <section className="glass card" key={s}>
              <div className="row between">
                <span className="muted">{statuses[s]}</span>
                <TriangleAlert
                  size={18}
                  color={s === 'SENT' ? 'var(--signal)' : 'var(--ink-muted)'}
                />
              </div>
              <strong className="stat">
                {db?.alerts.filter((a) => a.status === s).length ?? 0}
              </strong>
            </section>
          ))}
        </div>
        {cmd.error && (
          <p className="notice error" role="alert">
            {errorText(cmd.error)}
          </p>
        )}
        <DataTable
          title={t('Hộp thư cảnh báo')}
          rows={db?.alerts.filter((a) => filter === 'all' || a.status === filter) ?? []}
          searchText={(a) => `${db?.people.find((p) => p.id === a.viuId)?.name} ${a.type} ${a.id}`}
          filter={
            <label className="field">
              <span className="sr-only">{t('Trạng thái cảnh báo')}</span>
              <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">{t('Tất cả trạng thái')}</option>
                {Object.entries(statuses).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          }
          columns={[
            {
              label: t('Người cần hỗ trợ'),
              render: (a) => db?.people.find((p) => p.id === a.viuId)?.name,
            },
            {
              label: t('Loại'),
              render: (a) =>
                a.type === 'FALL'
                  ? t('Té ngã')
                  : a.type === 'SOS'
                    ? t('SOS khẩn cấp')
                    : t('Vùng an toàn'),
            },
            {
              label: t('Trạng thái'),
              render: (a) => (
                <Badge
                  tone={
                    ['SENT', 'ESCALATED'].includes(a.status)
                      ? 'red'
                      : a.status === 'RESOLVED'
                        ? 'green'
                        : 'blue'
                  }
                >
                  {statuses[a.status]}
                </Badge>
              ),
            },
            { label: t('Thời gian'), render: (a) => formatTime(a.at) },
            {
              label: t('Thao tác'),
              render: (a) => (
                <button className="btn small" onClick={() => setSelected(a.id)}>
                  {t('Xem chi tiết')}
                </button>
              ),
            },
          ]}
        />
      </State>
      {alert && (
        <Dialog
          title={t('Cảnh báo · {name}', {
            name: db?.people.find((p) => p.id === alert.viuId)?.name,
          })}
          onClose={() => setSelected('')}
        >
          <div className="stack">
            <Badge tone="red">{statuses[alert.status]}</Badge>
            <p className="mono">
              {alert.lat.toFixed(5)}, {alert.lng.toFixed(5)} · {formatTime(alert.at)}
            </p>
            <div className="empty" style={{ background: 'var(--panel-sunk)', borderRadius: 14 }}>
              {t('Không có ảnh chụp sự kiện trong dữ liệu demo.')}
            </div>
            {alert.status === 'SENT' && now - new Date(alert.at).getTime() > 300000 && (
              <p className="notice error">
                {t(
                  'Chưa được xác nhận sau 5 phút. Cân nhắc liên hệ người thân hoặc hỗ trợ khẩn cấp.',
                )}
              </p>
            )}
            <div className="row">
              {nextStates[alert.status].map((s) => (
                <button
                  key={s}
                  className={'btn ' + (s === 'ESCALATED' ? 'danger' : 'primary')}
                  disabled={cmd.isPending}
                  onClick={() => setAction(s)}
                >
                  {label[s]}
                </button>
              ))}
              <a className="btn" href={runtime.emergencyDialHref}>
                <Phone size={16} />
                {t('Mở trình gọi 115')}
              </a>
            </div>
            <small>
              {t(
                'Mở trình gọi không xác nhận cuộc gọi đã diễn ra. Web không tự gọi hoặc tự chuyển trạng thái “Đã gọi”.',
              )}
            </small>
            <h3>{t('Lịch sử xử lý')}</h3>
            <div className="timeline">
              {alert.history.map((h, i) => (
                <div key={i}>
                  <strong>
                    {h.from ? statuses[h.from] + ' → ' : ''}
                    {statuses[h.to]}
                  </strong>
                  <p className="muted">
                    {formatTime(h.at)} ·{' '}
                    {db?.people.find((p) => p.id === h.actor)?.name ?? t('Hệ thống')}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Dialog>
      )}
      {action && alert && (
        <Confirm
          title={label[action] ?? t('Xử lý cảnh báo')}
          description={t('Xác nhận cập nhật cảnh báo của {name} thành “{p1}”?', {
            name: db?.people.find((p) => p.id === alert.viuId)?.name,
            p1: statuses[action],
          })}
          onClose={() => setAction(null)}
          onConfirm={() =>
            cmd.mutateAsync({
              type: 'transition',
              id: alert.id,
              status: action,
              version: alert.version,
            })
          }
        />
      )}
    </>
  );
}
