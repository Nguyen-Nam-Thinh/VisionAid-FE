import { RefreshCw } from 'lucide-react';
import { PageJump } from '../../components/PageJump';
import { t, msg, tText } from '../../i18n';
import { Toast } from '../../components/UI';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../hooks/useService';
import { caregivingApi } from '../../services/api/caregiving';
import { ttsApi, ttsDefaults } from '../../services/api/tts';
import { FilterPanel } from '../../components/FilterPanel';
import { PageHead, State, Dialog } from '../../components/UI';
import { Form, type FieldSpec } from '../../components/Form';
import type { Person, Fields } from '../../models/domain';
import { uiStore, useUI } from '../../stores/ui';
// The phone reads with its own voices; these are the languages the app ships prompts for.
const languageOptions = [
  { value: 'vi-VN', label: msg('Tiếng Việt') },
  { value: 'en-US', label: msg('Tiếng Anh') },
];

const fields: FieldSpec[] = [
  {
    key: 'voiceGender',
    label: msg('Giọng đọc'),
    type: 'select',
    required: true,
    options: [
      { value: 'Female', label: msg('Nữ') },
      { value: 'Male', label: msg('Nam') },
    ],
  },
  {
    key: 'speedRate',
    label: msg('Tốc độ đọc'),
    type: 'number',
    required: true,
    min: 0.5,
    max: 2,
    step: 0.1,
    slider: true,
    hint: msg('Từ 0,5× (chậm) đến 2× (nhanh); 1× là tốc độ bình thường.'),
  },
  {
    key: 'volumePercent',
    label: msg('Âm lượng'),
    type: 'number',
    required: true,
    min: 0,
    max: 100,
    step: 1,
    slider: true,
    hint: msg('Từ 0 đến 100%. Mức 0 sẽ tắt âm thanh giọng đọc.'),
  },
  {
    key: 'detectionMode',
    label: msg('Chế độ phát hiện'),
    type: 'select',
    required: true,
    options: [
      { value: 'Minimal', label: msg('Tối giản') },
      { value: 'Full', label: msg('Đầy đủ') },
    ],
  },
  {
    key: 'primaryLanguage',
    label: msg('Ngôn ngữ chính'),
    type: 'select',
    required: true,
    options: languageOptions,
    hint: msg('Giọng đọc khả dụng phụ thuộc điện thoại.'),
  },
  {
    key: 'secondaryLanguage',
    label: msg('Ngôn ngữ phụ'),
    type: 'select',
    options: [{ value: '', label: msg('Không dùng') }, ...languageOptions],
  },
];

function TtsSettings({ actor, viuId, name }: { actor: Person; viuId: string; name: string }) {
  const cache = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const key = ['api-tts', actor.id, actor.orgId, viuId];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => ttsApi.read(actor, viuId, signal),
    retry: false,
    gcTime: 0,
    refetchInterval: editing ? false : 30000,
  });
  const data = query.data;
  const initial: Fields = data
    ? {
        voiceGender: data.voiceGender,
        speedRate: data.speedRate,
        volumePercent: Number((data.volumeLevel * 100).toFixed(2)),
        detectionMode: data.detectionMode,
        primaryLanguage: data.primaryLanguage,
        secondaryLanguage: data.secondaryLanguage || '',
      }
    : ttsDefaults;
  return (
    <section className="glass card stack">
      <h2>{t('Giọng đọc của {name}', { name })}</h2>
      {notice && <Toast message={notice} onDismiss={() => setNotice('')} />}
      <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
        {/* Actions sit above the settings, like the toolbar of every other page. */}
        <div className="row">
          <button
            aria-label={t('Tải lại cấu hình')}
            className="btn"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={16} aria-hidden="true" />
            {t('Tải lại')}
          </button>
          <button
            className="btn primary"
            disabled={query.isFetching}
            onClick={() => setEditing(true)}
          >
            {data ? t('Chỉnh sửa giọng đọc') : t('Tạo cấu hình giọng đọc')}
          </button>
        </div>
        {data ? (
          <dl className="settings-details">
            {fields.map((field) => (
              <div key={field.key}>
                <dt>{tText(field.label)}</dt>
                <dd>
                  {(() => {
                    const label = field.options?.find((o) => o.value === initial[field.key])?.label;
                    return label
                      ? tText(label)
                      : String(initial[field.key] === '' ? t('Không dùng') : initial[field.key]);
                  })()}
                  {field.key === 'volumePercent' ? '%' : field.key === 'speedRate' ? '×' : ''}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>{t('Chưa có cấu hình giọng đọc. Bạn có thể tạo cấu hình cho người được chọn.')}</p>
        )}
        {editing && (
          <Dialog
            title={data ? t('Chỉnh sửa giọng đọc') : t('Tạo cấu hình giọng đọc')}
            onClose={() => setEditing(false)}
          >
            {!data && (
              <p>
                {t(
                  'Giá trị đề xuất: giọng nữ, tốc độ 1×, âm lượng 80%, chế độ đầy đủ và tiếng Việt. Chỉ được lưu khi bạn xác nhận.',
                )}
              </p>
            )}
            <Form
              fields={fields}
              initial={initial}
              submit={data ? t('Lưu thay đổi') : t('Tạo cấu hình')}
              onSubmit={async (values) => {
                try {
                  await ttsApi.save(actor, viuId, values);
                  setNotice(t('Đã lưu cấu hình. Hãy kiểm tra lại trên điện thoại.'));
                  setEditing(false);
                  await cache.invalidateQueries({ queryKey: key });
                } catch (error) {
                  if ((error as { status?: number }).status! >= 500)
                    throw new Error(
                      t(
                        'Chưa xác nhận được kết quả lưu. Đóng hộp thoại và tải lại cấu hình trước khi gửi lại.',
                      ),
                      { cause: error },
                    );
                  throw error;
                }
              }}
            />
          </Dialog>
        )}
      </State>
    </section>
  );
}

export function ApiTts() {
  const { data: actor } = useSession();
  return actor?.role === 'Caregiver' ? <Tts key={actor.id + actor.orgId} actor={actor} /> : null;
}
function Tts({ actor }: { actor: Person }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  // Shared with the other care-recipient pages; cleared on logout via uiStore.clear().
  const { selectedViu: selected } = useUI();
  const setSelected = (id: string) => uiStore.set({ selectedViu: id });
  const users = useQuery({
    queryKey: ['api-tts-users', actor.id, actor.orgId, page, search],
    queryFn: ({ signal }) => caregivingApi.users(page, search, signal),
    refetchInterval: 30000,
  });
  const person =
    users.data?.items.find((item) => item.id === selected) ??
    // Nothing chosen yet: open the first care recipient instead of an empty page.
    (!selected ? users.data?.items[0] : undefined);
  return (
    <>
      <PageHead
        title={t('Giọng đọc hỗ trợ')}
        description={t(
          'Chọn giọng, tốc độ và âm lượng đọc trên điện thoại của người được chăm sóc.',
        )}
      />
      <section className="glass card stack viu-picker">
        {/* The search box only helps when the people do not fit on one page. */}
        {(search || (users.data?.totalPages ?? 0) > 1) && (
          <FilterPanel
            active={search ? 1 : 0}
            onApply={(form) => {
              setSearch(String(new FormData(form).get('search') || '').trim());
              setPage(1);
              setSelected('');
            }}
            onReset={() => {
              setSearch('');
              setPage(1);
              setSelected('');
            }}
          >
            <label className="field wide">
              {t('Tìm người được chăm sóc')}
              <input name="search" placeholder={t('Tên, email hoặc số điện thoại')} />
            </label>
          </FilterPanel>
        )}
        <State loading={users.isPending} error={users.error} retry={() => users.refetch()}>
          <label className="field">
            {t('Người được chăm sóc')}
            <select value={person?.id || ''} onChange={(e) => setSelected(e.target.value)}>
              <option value="">{t('Chọn người được chăm sóc')}</option>
              {users.data?.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.fullName} · {item.email}
                </option>
              ))}
            </select>
          </label>
          {users.data && users.data.totalPages > 1 && (
            <div className="row pagination">
              <span>
                {t('{totalCount} kết quả · Trang {page}/{p4}', {
                  totalCount: users.data.totalCount,
                  page,
                  p4: Math.max(1, users.data.totalPages),
                })}
              </span>
              {(users.data.hasPreviousPage || users.data.hasNextPage) && (
                <button
                  className="btn"
                  disabled={!users.data.hasPreviousPage || users.isFetching}
                  onClick={() => {
                    setPage(page - 1);
                    setSelected('');
                  }}
                >
                  {t('Trang trước')}
                </button>
              )}
              {(users.data.hasPreviousPage || users.data.hasNextPage) && (
                <button
                  className="btn"
                  disabled={!users.data.hasNextPage || users.isFetching}
                  onClick={() => {
                    setPage(page + 1);
                    setSelected('');
                  }}
                >
                  {t('Trang sau')}
                </button>
              )}
              <PageJump
                page={users.data.page}
                pages={users.data.totalPages}
                busy={users.isFetching}
                onGo={(n) => {
                  setPage(n);
                  setSelected('');
                }}
              />
            </div>
          )}
          {!users.data?.items.length && <p>{t('Không có người được chăm sóc nào để hiển thị.')}</p>}
        </State>
      </section>
      {!users.isPending && !users.error && !person && !!users.data?.items.length && (
        <p className="notice">
          {t('Chọn người được chăm sóc ở trên để xem và chỉnh cấu hình giọng đọc.')}
        </p>
      )}
      {!users.error && person && (
        <TtsSettings
          key={actor.id + person.id}
          actor={actor}
          viuId={person.id}
          name={person.fullName}
        />
      )}
    </>
  );
}
