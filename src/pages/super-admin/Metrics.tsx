import { t } from '../../i18n';
import { useState } from 'react';
import { useWorkspace } from '../../hooks/useWorkspace';
import { PageHead, State, DataTable } from '../../components/UI';
export function Metrics() {
  const { query, db } = useWorkspace();
  const [model, setModel] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const rows =
    db?.metrics.filter(
      (m) =>
        (model === 'all' || m.model === model) && (!from || m.day >= from) && (!to || m.day <= to),
    ) ?? [];
  const count = rows.reduce((a, m) => a + m.total, 0);
  const successes = rows.reduce((a, m) => a + m.successes, 0);
  const latency = count ? rows.reduce((a, m) => a + m.latency * m.total, 0) / count : 0;
  const confidence = count ? rows.reduce((a, m) => a + m.confidence * m.total, 0) / count : 0;
  return (
    <>
      <PageHead
        title={t('Hiệu năng AI')}
        description={t(
          'Số liệu mô phỏng theo từng mô hình AI và từng ngày. Mức độ chắc chắn và tỷ lệ xử lý thành công không có nghĩa là AI nhận diện đúng.',
        )}
      />
      <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
        <div className="stack">
          <div className="glass card row">
            <label className="field">
              {t('Mô hình')}
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                <option value="all">{t('Tất cả mô hình')}</option>
                {['YOLOv8n', 'VietOCR', 'FaceNet'].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="field">
              {t('Từ ngày')}
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="field">
              {t('Đến ngày')}
              <input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <div className="grid">
            {[
              [t('Lượt xử lý'), count],
              [t('Thời gian phản hồi trung bình'), count ? latency.toFixed(0) + ' ms' : '—'],
              [t('Xử lý thành công'), count ? ((successes / count) * 100).toFixed(1) + '%' : '—'],
              [t('Độ tin cậy trung bình'), count ? (confidence * 100).toFixed(1) + '%' : '—'],
            ].map(([label, value]) => (
              <section className="glass card" key={label}>
                <p className="muted">{label}</p>
                <strong className="stat">{value}</strong>
              </section>
            ))}
          </div>
          <section className="glass card stack">
            <h2>{t('Thời gian phản hồi theo mô hình')}</h2>
            <div className="bars">
              {['YOLOv8n', 'VietOCR', 'FaceNet'].map((m) => {
                const group = rows.filter((r) => r.model === m);
                const avg = group.length
                  ? group.reduce((a, b) => a + b.latency, 0) / group.length
                  : 0;
                return (
                  <div key={m}>
                    <div className="row between">
                      <span>{m}</span>
                      <strong>
                        {group.length ? avg.toFixed(0) + ' ms' : t('Chưa có dữ liệu')}
                      </strong>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: Math.min(100, avg / 10) + '%' }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <small>{t('Thang hiển thị 0–1.000 ms · dữ liệu demo')}</small>
          </section>
          <DataTable
            title={t('Chi tiết theo ngày')}
            rows={rows.map((m) => ({ ...m, id: m.day + m.model }))}
            searchText={(m) => m.model + ' ' + m.day}
            columns={[
              { label: t('Ngày'), render: (m) => m.day },
              { label: t('Mô hình'), render: (m) => m.model },
              { label: t('Thời gian xử lý'), render: (m) => m.latency + ' ms' },
              { label: t('Thành công / tổng'), render: (m) => `${m.successes} / ${m.total}` },
              { label: t('Độ tin cậy'), render: (m) => (m.confidence * 100).toFixed(1) + '%' },
            ]}
          />
        </div>
      </State>
    </>
  );
}
