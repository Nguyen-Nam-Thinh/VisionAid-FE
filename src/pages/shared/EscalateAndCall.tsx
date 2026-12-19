import { t } from '../../i18n';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Phone, Copy } from 'lucide-react';
import { runtime } from '../../configs/runtime';
import { Dialog } from '../../components/UI';
import { errorText } from '../../services/http/serverMessages';
import {
  alertLabels,
  emergenciesApi,
  type Emergency,
  type Escalation,
} from '../../services/api/emergencies';
import { contactTypes } from '../../services/api/contacts';
import { formatPhone, normalizePhone } from '../../services/api/phone';
import type { Person } from '../../models/domain';
import { MapLink } from '../../components/MapLink';
import { locationsApi } from '../../services/api/locations';
import { reverseGeocode } from '../../services/maps/geocode';
import { caregivingApi } from '../../services/api/caregiving';
import { detectionMethodLabels, elapsedText } from '../../constants/serverValues';
import { formatLocaleDateTime } from '../../i18n';
import { useNow } from '../../hooks/useNow';
import { ServiceError } from '../../services/contracts';

/** The emergency number the Web offers to dial (115 unless the deployment sets another). */
export const emergencyNumber = runtime.emergencyDialHref.replace(/^tel:/, '');

/**
 * Only a phone or tablet can place the call itself. On a computer a tel: link just makes the
 * browser ask "Open Pick an app?", while the caregiver dials on their own phone, so a computer
 * shows the number large with a copy button instead of a Call button.
 */
const canDial = () =>
  typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent);

/** Contact type with the shared labels (BE 206c34a sends Phone/Zalo/Both like the contacts API). */
const contactTypeText = (type: string) => {
  const key = Object.keys(contactTypes).find((k) => k.toLowerCase() === type.toLowerCase());
  return key ? contactTypes[key as keyof typeof contactTypes] : '';
};

/** "Gọi 0972 214 859" on a phone; on a computer the number itself with a copy button. */
function NumberAction({ number, primary }: { number: string; primary?: boolean }) {
  const [copied, setCopied] = useState(false);
  const digits = normalizePhone(number);
  if (canDial())
    return (
      <a className={primary ? 'btn danger' : 'btn small'} href={'tel:' + digits}>
        <Phone size={primary ? 16 : 14} aria-hidden="true" />
        {t('Gọi {phone}', { phone: formatPhone(digits) || digits })}
      </a>
    );
  return (
    <button
      type="button"
      className={primary ? 'btn' : 'btn small'}
      onClick={() => void navigator.clipboard?.writeText(digits).then(() => setCopied(true))}
    >
      <Copy size={primary ? 16 : 14} aria-hidden="true" />
      {copied ? t('Đã sao chép') : t('Sao chép số')}
    </button>
  );
}

/**
 * Emergency contacts in priority order with their number shown, to call from the caregiver's
 * phone (or a Call button when the Web itself runs on a phone). Nothing is marked as called.
 */
export function ContactCallList({ contacts }: { contacts: Escalation['emergencyContacts'] }) {
  if (!contacts.length) return <p>{t('Người này chưa có liên hệ khẩn cấp.')}</p>;
  return (
    <ul className="call-list">
      {[...contacts]
        .sort((a, b) => a.priorityOrder - b.priorityOrder)
        .map((c) => (
          <li key={c.id}>
            <span>
              <strong>{c.contactName}</strong>
              <small className="muted">{contactTypeText(c.contactType)}</small>
            </span>
            <span className="row">
              {c.phoneNumber && (
                <>
                  <span className="call-list-number">{formatPhone(c.phoneNumber)}</span>
                  <NumberAction number={c.phoneNumber} />
                </>
              )}
              {c.zaloDeepLink && /^https:\/\/zalo\.me\//i.test(c.zaloDeepLink) && (
                <a className="btn small" href={c.zaloDeepLink} target="_blank" rel="noreferrer">
                  {t('Mở Zalo')}
                </a>
              )}
            </span>
          </li>
        ))}
    </ul>
  );
}

/** The emergency number shown large: dial it on your phone, or press Call when on a phone. */
export function EmergencyNumberCall() {
  return (
    <div className="emergency-number">
      <span className="emergency-number-digits">
        {formatPhone(emergencyNumber) || emergencyNumber}
      </span>
      <span className="row">
        <NumberAction number={emergencyNumber} primary />
      </span>
      <small className="muted">
        {canDial()
          ? t('Bấm Gọi để mở trình quay số của điện thoại.')
          : t('Hãy bấm số này bằng điện thoại của bạn.')}
      </small>
    </div>
  );
}

/**
 * What the caregiver reads out to the emergency operator while calling: who, what happened,
 * when and where. Address comes from the phone's latest location; the map link is the point
 * sent with the alert.
 */
function IncidentSummary({
  actor,
  event,
  viuName,
}: {
  actor: Person;
  event: Emergency;
  viuName: string;
}) {
  const now = useNow();
  const live = useQuery({
    queryKey: ['api-location-live', actor.id, actor.orgId, event.visuallyImpairedUserId, 'call'],
    queryFn: ({ signal }) => locationsApi.live(actor, event.visuallyImpairedUserId, signal),
    retry: false,
  });
  const person = useQuery({
    queryKey: ['call-viu-phone', actor.id, actor.orgId, event.visuallyImpairedUserId],
    queryFn: async ({ signal }) => {
      for (let page = 1; page <= 5; page++) {
        const result = await caregivingApi.users(page, '', signal);
        const found = result.items.find((u) => u.id === event.visuallyImpairedUserId);
        if (found || !result.hasNextPage) return found ?? null;
      }
      return null;
    },
    retry: false,
  });
  // Where it happened: the point sent with the alert, turned into a street address.
  const hasPoint = event.latitude !== null && event.longitude !== null;
  const place = useQuery({
    queryKey: ['alert-address', event.id, event.latitude, event.longitude],
    queryFn: ({ signal }) => reverseGeocode(event.latitude!, event.longitude!, signal),
    enabled: hasPoint,
    staleTime: Infinity,
    retry: false,
  });
  const what = detectionMethodLabels[event.detectionMethod] ?? t('Cảnh báo khẩn cấp');
  const at = event.sentAt ?? event.detectedAt;
  const latest = live.data?.formattedAddress || '';
  // Read out the address where it happened; the latest location only when the alert has none.
  const address = place.data || (hasPoint ? '' : latest);
  const phone = person.data?.phoneNumber ? formatPhone(person.data.phoneNumber) : '';
  return (
    <section className="incident-summary" aria-labelledby="incident-summary-title">
      <h3 id="incident-summary-title">{t('Thông tin để báo cho người nghe máy')}</h3>
      <p className="incident-script">
        {address
          ? t('Người khiếm thị {name} cần hỗ trợ: {what} lúc {time}, ở {address}.', {
              name: viuName,
              what: what.toLowerCase(),
              time: formatLocaleDateTime(at),
              address,
            })
          : t('Người khiếm thị {name} cần hỗ trợ: {what} lúc {time}.', {
              name: viuName,
              what: what.toLowerCase(),
              time: formatLocaleDateTime(at),
            })}
      </p>
      <dl className="record-details">
        <div>
          <dt>{t('Người cần hỗ trợ')}</dt>
          <dd>
            {viuName}
            {phone && ' · ' + phone}
          </dd>
        </div>
        <div>
          <dt>{t('Sự việc')}</dt>
          <dd>{what}</dd>
        </div>
        <div>
          <dt>{t('Lúc')}</dt>
          <dd>
            {formatLocaleDateTime(at)} ·{' '}
            {t('{elapsed} trước', { elapsed: elapsedText((now - Date.parse(at)) / 60000) })}
          </dd>
        </div>
        <div>
          <dt>{t('Nơi xảy ra')}</dt>
          <dd>
            {!hasPoint ? (
              t('Điện thoại không gửi kèm vị trí')
            ) : (
              <>
                {place.isPending
                  ? t('Đang tìm địa chỉ…')
                  : place.data || t('Chưa tìm được địa chỉ, xem trên bản đồ')}{' '}
                <MapLink latitude={event.latitude} longitude={event.longitude} />
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>{t('Vị trí mới nhất')}</dt>
          <dd>
            {live.isPending
              ? t('Đang tìm vị trí…')
              : latest
                ? t('{address} · ghi nhận lúc {time}', {
                    address: latest,
                    time: live.data?.cachedAt ? formatLocaleDateTime(live.data.cachedAt) : '',
                  })
                : live.error && !(live.error instanceof ServiceError && live.error.status === 404)
                  ? t('Không tải được vị trí')
                  : t('Điện thoại chưa gửi vị trí nào')}
          </dd>
        </div>
        {event.notes && (
          <div>
            <dt>{t('Ghi chú từ điện thoại')}</dt>
            <dd>{event.notes}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/**
 * Banner action for an alert nobody took within 5 minutes: escalate it first (the status changes
 * on the server), then show who to call. "Đã gọi xong" records Called only when the caregiver
 * says so; opening the dialer never proves a call happened.
 */
export function EscalateAndCallDialog({
  actor,
  event,
  viuName,
  onClose,
  onOpenDetail,
}: {
  actor: Person;
  event: Emergency;
  viuName: string;
  onClose: () => void;
  /** Opens the full alert (photo, handling history) in place of this dialog. */
  onOpenDetail?: () => void;
}) {
  const cache = useQueryClient();
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [escalation, setEscalation] = useState<Escalation | null>(null);
  const [done, setDone] = useState(false);
  // The alert as the server has it now. Other caregivers' Escalate/Called/Resolve reach this
  // query through SignalR (BE 206c34a), so the dialog notices when someone else got there first.
  const live = useQuery({
    queryKey: ['api-alert-detail', actor.id, actor.orgId, event.id],
    queryFn: ({ signal }) => emergenciesApi.detail(actor, event.id, signal),
    refetchInterval: busy ? false : 30000,
    retry: false,
  });
  const status = live.data?.currentStatus ?? event.currentStatus;
  const lastOther = [...(live.data?.statusHistory ?? [])]
    .reverse()
    .find((h) => h.changedBy !== actor.id);
  const byOther = !!lastOther && lastOther.toStatus === status;
  const otherText =
    byOther && lastOther
      ? t('{who} đã chuyển cảnh báo sang {status} lúc {time}.', {
          who: lastOther.changedByName || (lastOther.changedBy ? t('Người khác') : t('Hệ thống')),
          status: alertLabels[lastOther.toStatus],
          time: formatLocaleDateTime(lastOther.changedAt),
        })
      : '';
  // Escalate works from Sent/Acknowledged; "Tôi đã gọi xong" only while still Escalated.
  const canEscalate = status === 'Sent' || status === 'Acknowledged';
  const canCall = status === 'Escalated';
  const refresh = () =>
    Promise.all([
      cache.invalidateQueries({ queryKey: ['api-alerts', actor.id, actor.orgId] }),
      cache.invalidateQueries({ queryKey: ['api-alert-detail', actor.id, actor.orgId, event.id] }),
    ]);
  const run = async (step: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await step();
    } catch (err) {
      setError(errorText(err, t('Không thể xử lý.')));
    } finally {
      setBusy(false);
      await refresh();
    }
  };
  return (
    <Dialog
      title={escalation ? t('Gọi hỗ trợ cho {viu}', { viu: viuName }) : t('Chuyển cấp cảnh báo')}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="stack">
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {done ? (
          <>
            <p role="status" className="notice">
              {t('Đã ghi nhận bạn đã gọi hỗ trợ. Cảnh báo chuyển sang trạng thái Đã gọi.')}
            </p>
            <button type="button" className="btn primary" onClick={onClose}>
              {t('Đóng')}
            </button>
          </>
        ) : !escalation ? (
          <>
            {otherText && (
              <p role="status" className="notice">
                {otherText}{' '}
                {canEscalate
                  ? t('Bạn vẫn có thể chuyển cấp nếu cần gọi hỗ trợ.')
                  : t('Bạn không cần chuyển cấp nữa; xem lịch sử xử lý để biết chi tiết.')}
              </p>
            )}
            {!otherText && (
              <p>
                {t(
                  'Cảnh báo của {viu} chưa có ai tiếp nhận. Bấm Chuyển cấp để ghi nhận bạn đang xử lý; sau đó gọi 115 hoặc người thân ngay trong hộp thoại này.',
                  { viu: viuName },
                )}
              </p>
            )}
            <IncidentSummary actor={actor} event={event} viuName={viuName} />
            <div className="row">
              <button
                type="button"
                className="btn danger"
                hidden={!canEscalate}
                disabled={busy || !canEscalate}
                onClick={() =>
                  void run(async () => {
                    const result = await emergenciesApi.act(
                      actor,
                      event.id,
                      event.currentStatus,
                      'escalate',
                      '',
                    );
                    setEscalation(result);
                  })
                }
              >
                {busy ? t('Đang chuyển cấp…') : t('Chuyển cấp')}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={onClose}>
                {canEscalate ? t('Hủy') : t('Đóng')}
              </button>
              {onOpenDetail && (
                <button type="button" className="btn" disabled={busy} onClick={onOpenDetail}>
                  {t('Xem ảnh và lịch sử xử lý')}
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p role="status" className="notice">
              {otherText && !canCall
                ? otherText + ' ' + t('Không cần bấm "Tôi đã gọi xong" nữa.')
                : t('Đã chuyển cấp. Hãy gọi ngay một trong các số dưới đây.')}
            </p>
            <IncidentSummary actor={actor} event={event} viuName={viuName} />
            <h3>{t('Cấp cứu')}</h3>
            <EmergencyNumberCall />
            <h3>{t('Liên hệ khẩn cấp của {viu}', { viu: viuName })}</h3>
            <ContactCallList contacts={escalation.emergencyContacts} />
            <label className="field" hidden={!canCall}>
              {t('Kết quả cuộc gọi (không bắt buộc)')}
              <textarea
                value={notes}
                maxLength={500}
                placeholder={t('Ví dụ: Đã gọi 115, xe cấp cứu đang tới.')}
                aria-describedby="called-notes-hint"
                onChange={(e) => setNotes(e.target.value)}
              />
              <small id="called-notes-hint" className="muted">
                {t(
                  'Gọi xong, ghi lại kết quả rồi bấm "Tôi đã gọi xong". Ghi chú hiện trong Lịch sử xử lý để người cùng chăm sóc và trung tâm biết. Chưa gọi được thì bấm Để sau; cảnh báo vẫn ở trạng thái Đã chuyển cấp.',
                )}
              </small>
            </label>
            <div className="row">
              <button
                type="button"
                className="btn primary"
                hidden={!canCall}
                disabled={busy || !canCall}
                onClick={() =>
                  void run(async () => {
                    await emergenciesApi.act(actor, event.id, 'Escalated', 'called', notes);
                    setDone(true);
                  })
                }
              >
                {busy ? t('Đang lưu…') : t('Tôi đã gọi xong')}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={onClose}>
                {canCall ? t('Để sau') : t('Đóng')}
              </button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
