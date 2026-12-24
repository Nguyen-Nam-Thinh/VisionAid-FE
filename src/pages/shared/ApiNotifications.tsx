import { Link } from 'react-router-dom';
import { t, msg } from '../../i18n';
import { PageJump } from '../../components/PageJump';
import { errorText } from '../../services/http/serverMessages';
import { Toast, Badge } from '../../components/UI';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../hooks/useService';
import { searchOrganizations } from '../../services/api/pickers';
import { useOwnOrgName } from '../../hooks/useOrgPeople';
import { organizationsApi } from '../../services/api/organizations';
import { Form, type FieldSpec } from '../../components/Form';
import { CardActions, Confirm, Dialog, PageHead, State } from '../../components/UI';
import { FilterPanel } from '../../components/FilterPanel';
import { roles } from '../../constants/labels';
import type { Person, Fields } from '../../models/domain';
import {
  notificationsApi,
  notificationTypes,
  channels,
  canEditRule,
  type NotificationRule,
  type RuleFilters,
} from '../../services/api/notifications';
const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
const pairFields: FieldSpec[] = [
  {
    key: 'notificationType',
    label: msg('Loại thông báo'),
    type: 'select',
    required: true,
    options: options(notificationTypes),
  },
  {
    key: 'channel',
    label: msg('Kênh thông báo'),
    type: 'select',
    required: true,
    options: options(channels),
  },
];
const flagFields: FieldSpec[] = [
  { key: 'isMandatory', label: msg('Bắt buộc nhận'), type: 'checkbox' },
  { key: 'isActive', label: msg('Đang áp dụng'), type: 'checkbox' },
];
// Getters: `roles` is read on each render, so the labels follow the chosen language.
const targetRoles = {
  get Admin() {
    return roles.Admin;
  },
  get CenterAdmin() {
    return roles.CenterAdmin;
  },
  get Caregiver() {
    return roles.Caregiver;
  },
};
export function ApiNotifications() {
  const { data: actor } = useSession();
  return actor ? <Notifications key={actor.id + actor.role + actor.orgId} actor={actor} /> : null;
}
function Notifications({ actor }: { actor: Person }) {
  const personal = actor.role === 'Caregiver';
  const allowed =
    personal || actor.role === 'Admin' || (actor.role === 'CenterAdmin' && !!actor.orgId);
  const cache = useQueryClient();
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<RuleFilters>({
    notificationType: '',
    channel: '',
    targetRole: '',
    isActive: '',
  });
  const [editor, setEditor] = useState<Fields | null>(null);
  const [selected, setSelected] = useState<NotificationRule | null>(null);
  const [deleting, setDeleting] = useState<NotificationRule | null>(null);
  const [pending, setPending] = useState(false);
  // A rule is saved in two steps: fill the form, then confirm a plain summary of what changes.
  const [review, setReview] = useState<Fields | null>(null);
  const [reviewError, setReviewError] = useState('');
  const [notice, setNotice] = useState('');
  const prefix = ['api-notifications', actor.id, actor.orgId];
  const prefs = useQuery({
    queryKey: [...prefix, 'preferences'],
    queryFn: ({ signal }) => notificationsApi.preferences(actor, signal),
    enabled: personal,
    refetchInterval: 30000,
  });
  const rules = useQuery({
    queryKey: [...prefix, 'rules', page, filters],
    queryFn: ({ signal }) => notificationsApi.rules(actor, page, filters, signal),
    enabled: allowed && !personal,
    refetchInterval: 30000,
  });
  const query = personal ? prefs : rules;
  const orgName = useOwnOrgName(actor);
  // Admin rules can target any center: show its name, never the organization id.
  const orgNames = useQuery({
    queryKey: ['api-notification-org-names', actor.id],
    queryFn: async ({ signal }) => {
      const names: Record<string, string> = {};
      for (let p = 1; p <= 5; p++) {
        const result = await organizationsApi.list(actor, p, '', '', 'false', signal);
        for (const org of result.items) names[org.id] = org.name;
        if (!result.hasNextPage) break;
      }
      return names;
    },
    enabled: actor.role === 'Admin' && allowed && !personal,
    staleTime: 5 * 60000,
    retry: false,
  });
  const scope = (orgId: string | null) =>
    orgId
      ? (orgId === actor.orgId && orgName) || orgNames.data?.[orgId] || t('Một trung tâm')
      : t('Toàn hệ thống');
  async function changed(message = t('Đã lưu quy tắc thông báo.')) {
    setNotice(message);
    await cache.invalidateQueries({ queryKey: prefix });
  }
  const close = () => {
    if (!pending) {
      setEditor(null);
      setSelected(null);
      setReview(null);
      setReviewError('');
    }
  };
  const saveRule = async (values: Fields) => {
    if (selected) await notificationsApi.updateRule(actor, selected, values);
    else
      await notificationsApi.createRule(actor, {
        ...values,
        organizationId:
          actor.role === 'CenterAdmin'
            ? actor.orgId
            : String(values.organizationId ?? '').trim() || null,
      });
    setEditor(null);
    setSelected(null);
    setReview(null);
    await changed();
  };
  if (!allowed)
    return (
      <p className="notice error">{t('Tài khoản cần thuộc một trung tâm để quản lý quy tắc.')}</p>
    );
  return (
    <>
      <PageHead
        title={personal ? t('Tùy chọn thông báo') : t('Quy tắc thông báo')}
        description={
          personal
            ? t('Chọn loại thông báo bạn muốn nhận và cách nhận (ứng dụng, email, trên web).')
            : t(
                'Quy định ai nhận thông báo nào: quy định chung của hệ thống và quy định riêng của trung tâm.',
              )
        }
      />
      {notice && <Toast message={notice} onDismiss={() => setNotice('')} />}
      <section className="glass card stack">
        {personal && (
          <p className="muted">
            {t(
              'Các tùy chọn ở đây chỉ chọn loại thông báo muốn nhận; chúng không tự bật thông báo trên trình duyệt này. Muốn nhận thông báo ngay trên máy, vào',
            )}{' '}
            <Link to="/profile">{t('Hồ sơ của tôi')}</Link>{' '}
            {t('và chọn Bật thông báo trình duyệt.')}
          </p>
        )}

        {personal && (
          <CardActions>
            <button
              className="btn primary"
              disabled={query.isPending || query.isError}
              onClick={() => {
                setSelected(null);
                setEditor(personal ? { isEnabled: true } : { isMandatory: false, isActive: true });
              }}
            >
              {personal ? t('Thiết lập tùy chọn') : t('Thêm quy tắc')}
            </button>
          </CardActions>
        )}
        {!personal && (
          <FilterPanel
            extra={
              <button
                className="btn primary"
                disabled={query.isPending || query.isError}
                onClick={() => {
                  setSelected(null);
                  setEditor(
                    personal ? { isEnabled: true } : { isMandatory: false, isActive: true },
                  );
                }}
              >
                {personal ? t('Thiết lập tùy chọn') : t('Thêm quy tắc')}
              </button>
            }
            active={Object.values(filters).filter(Boolean).length}
            onApply={(form) => {
              const data = new FormData(form);
              setFilters({
                notificationType: String(data.get('notificationType') || ''),
                channel: String(data.get('channel') || ''),
                targetRole: String(data.get('targetRole') || ''),
                isActive: String(data.get('isActive') || ''),
              });
              setPage(1);
              setEditor(null);
              setSelected(null);
            }}
            onReset={() => {
              setFilters({ notificationType: '', channel: '', targetRole: '', isActive: '' });
              setPage(1);
              setEditor(null);
              setSelected(null);
            }}
          >
            {(
              [
                ['notificationType', t('Loại thông báo'), notificationTypes],
                ['channel', t('Kênh'), channels],
                ['targetRole', t('Vai trò'), targetRoles],
                [
                  'isActive',
                  t('Trạng thái'),
                  { true: t('Đang áp dụng'), false: t('Ngừng áp dụng') },
                ],
              ] as const
            ).map(([key, label, labels]) => (
              <label className="field" key={key}>
                {label}
                <select name={key} defaultValue={filters[key]}>
                  <option value="">{t('Tất cả')}</option>
                  {options(labels).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </FilterPanel>
        )}
        <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
          {personal ? (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Loại')}</th>
                      <th>{t('Kênh')}</th>
                      <th>{t('Tùy chọn đã lưu')}</th>
                      <th>{t('Thao tác')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prefs.data?.map((item) => (
                      <tr key={item.id}>
                        <td>{notificationTypes[item.notificationType]}</td>
                        <td>{channels[item.channel]}</td>
                        <td>{item.isEnabled ? t('Đang nhận') : t('Đã tắt (trừ loại bắt buộc)')}</td>
                        <td>
                          <button
                            className="btn small"
                            onClick={() =>
                              setEditor({
                                notificationType: item.notificationType,
                                channel: item.channel,
                                isEnabled: item.isEnabled,
                              })
                            }
                          >
                            {t('Chỉnh sửa')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!prefs.data?.length && (
                  <p className="empty">
                    {t('Chưa lưu tùy chọn nào. Máy chủ áp dụng quy tắc mặc định.')}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Loại thông báo')}</th>
                      <th>{t('Kênh')}</th>
                      <th>{t('Người nhận')}</th>
                      <th>{t('Phạm vi')}</th>
                      <th>{t('Trạng thái')}</th>
                      <th>{t('Thao tác')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rules.data?.items.map((item) => (
                      <tr key={item.id}>
                        <td>{notificationTypes[item.notificationType]}</td>
                        <td>{channels[item.channel]}</td>
                        <td>{targetRoles[item.targetRole]}</td>
                        <td>
                          {item.organizationId ? (
                            <>
                              {t('Riêng trung tâm')}
                              <br />
                              <small>{scope(item.organizationId)}</small>
                            </>
                          ) : (
                            t('Toàn hệ thống')
                          )}
                        </td>
                        <td>
                          {item.isActive ? t('Đang áp dụng') : t('Ngừng áp dụng')}
                          <br />
                          {item.isMandatory ? t('Bắt buộc') : t('Theo tùy chọn')}
                        </td>
                        <td>
                          {canEditRule(actor, item) ? (
                            <div className="row">
                              <button
                                className="btn small"
                                onClick={() => {
                                  setSelected(item);
                                  setEditor({
                                    isMandatory: item.isMandatory,
                                    isActive: item.isActive,
                                  });
                                }}
                              >
                                {t('Chỉnh sửa')}
                              </button>
                              <button
                                className="btn danger small"
                                onClick={() => setDeleting(item)}
                              >
                                {t('Xóa')}
                              </button>
                            </div>
                          ) : (
                            // Read-only here (the Phạm vi column says why); shown as a status, not a dead button.
                            <Badge tone="gray">{t('Chỉ xem')}</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rules.data?.items.length && (
                  <p className="empty">{t('Không có quy tắc nào để hiển thị.')}</p>
                )}
              </div>
              {rules.data && (
                <div className="row pagination">
                  <span>
                    {t('{totalCount} kết quả · Trang {page}/{p4}', {
                      totalCount: rules.data.totalCount,
                      page,
                      p4: Math.max(1, rules.data.totalPages),
                    })}
                  </span>
                  {(rules.data.hasPreviousPage || rules.data.hasNextPage) && (
                    <button
                      className="btn"
                      disabled={rules.isFetching || !rules.data.hasPreviousPage}
                      onClick={() => setPage(page - 1)}
                    >
                      {t('Trang trước')}
                    </button>
                  )}
                  {(rules.data.hasPreviousPage || rules.data.hasNextPage) && (
                    <button
                      className="btn"
                      disabled={rules.isFetching || !rules.data.hasNextPage}
                      onClick={() => setPage(page + 1)}
                    >
                      {t('Trang sau')}
                    </button>
                  )}
                  <PageJump
                    page={rules.data.page}
                    pages={rules.data.totalPages}
                    busy={rules.isFetching}
                    onGo={(n) => {
                      setPage(n);
                    }}
                  />
                </div>
              )}
            </>
          )}
        </State>
      </section>
      {editor && !query.isError && (
        <Dialog
          title={
            personal
              ? editor?.notificationType
                ? t('Sửa tùy chọn')
                : t('Thêm tùy chọn')
              : selected
                ? t('Sửa quy tắc')
                : t('Thêm quy tắc')
          }
          onClose={close}
        >
          {selected && (
            <p>
              {notificationTypes[selected.notificationType]} · {channels[selected.channel]} ·{' '}
              {targetRoles[selected.targetRole]}
            </p>
          )}
          {review && (
            <section className="stack" aria-label={t('Xác nhận thay đổi')}>
              <p>{t('Kiểm tra lại quy tắc rồi bấm Xác nhận lưu.')}</p>
              <dl className="record-details">
                <div>
                  <dt>{t('Loại thông báo')}</dt>
                  <dd>
                    {notificationTypes[
                      (selected?.notificationType ??
                        review.notificationType) as keyof typeof notificationTypes
                    ] ?? t('Khác')}
                  </dd>
                </div>
                <div>
                  <dt>{t('Kênh thông báo')}</dt>
                  <dd>
                    {channels[(selected?.channel ?? review.channel) as keyof typeof channels] ??
                      String(review.channel)}
                  </dd>
                </div>
                <div>
                  <dt>{t('Vai trò nhận')}</dt>
                  <dd>
                    {targetRoles[
                      (selected?.targetRole ?? review.targetRole) as keyof typeof targetRoles
                    ] ?? t('Khác')}
                  </dd>
                </div>
                <div>
                  <dt>{t('Phạm vi')}</dt>
                  <dd>
                    {scope(
                      selected
                        ? selected.organizationId
                        : actor.role === 'CenterAdmin'
                          ? actor.orgId
                          : String(review.organizationId ?? '').trim() || null,
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{t('Bắt buộc nhận')}</dt>
                  <dd>{review.isMandatory ? t('Có') : t('Không')}</dd>
                </div>
                <div>
                  <dt>{t('Đang áp dụng')}</dt>
                  <dd>{review.isActive ? t('Có') : t('Không')}</dd>
                </div>
              </dl>
              {reviewError && (
                <p className="notice error" role="alert">
                  {reviewError}
                </p>
              )}
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  disabled={pending}
                  onClick={() => {
                    setEditor(review);
                    setReview(null);
                    setReviewError('');
                  }}
                >
                  {t('Quay lại chỉnh sửa')}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={pending}
                  onClick={async () => {
                    setPending(true);
                    setReviewError('');
                    try {
                      await saveRule(review);
                    } catch (error) {
                      setReviewError(errorText(error, t('Không thể lưu thay đổi.')));
                    } finally {
                      setPending(false);
                    }
                  }}
                >
                  {pending ? t('Đang lưu…') : t('Xác nhận lưu')}
                </button>
              </div>
            </section>
          )}
          {!review && (
            <Form
              initial={editor}
              fields={
                personal
                  ? [
                      ...pairFields,
                      {
                        key: 'isEnabled',
                        label: t('Nhận thông báo này'),
                        type: 'checkbox',
                      },
                    ]
                  : [
                      ...(selected
                        ? []
                        : [
                            ...pairFields,
                            {
                              key: 'targetRole',
                              label: t('Vai trò nhận'),
                              type: 'select' as const,
                              required: true,
                              options: options(targetRoles),
                            },
                            ...(actor.role === 'Admin'
                              ? [
                                  {
                                    key: 'organizationId',
                                    label: t('Trung tâm'),
                                    type: 'search' as const,
                                    search: searchOrganizations(actor),
                                    searchKey: ['rule-org', actor.id],
                                    hint: t('Để trống để áp dụng toàn hệ thống.'),
                                  },
                                ]
                              : []),
                          ]),
                      ...flagFields,
                    ]
              }
              submit={
                personal
                  ? editor?.notificationType
                    ? t('Lưu thay đổi')
                    : t('Thêm tùy chọn')
                  : t('Xem lại trước khi lưu')
              }
              onSubmit={async (values) => {
                if (!personal) {
                  setReview(values);
                  return;
                }
                setPending(true);
                try {
                  await notificationsApi.savePreference(actor, values);
                  setEditor(null);
                  setSelected(null);
                  await changed();
                } finally {
                  setPending(false);
                }
              }}
            />
          )}
        </Dialog>
      )}
      {deleting && !query.isError && (
        <Confirm
          title={t('Xóa quy tắc thông báo?')}
          description={
            notificationTypes[deleting.notificationType] +
            ' · ' +
            channels[deleting.channel] +
            ' · ' +
            targetRoles[deleting.targetRole] +
            ' · ' +
            scope(deleting.organizationId) +
            t(
              '. Việc gửi thông báo có thể thay đổi sau khi xóa; quy tắc toàn hệ thống có thể được áp dụng lại.',
            )
          }
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await notificationsApi.removeRule(actor, deleting);
            await changed(t('Đã xóa quy tắc thông báo.'));
          }}
        />
      )}
    </>
  );
}
