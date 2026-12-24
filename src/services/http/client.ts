import { t, msg, labelMap } from '../../i18n';
import { formKey } from '../api/validation';
import { ServiceError } from '../contracts';
import { extraCodeMessages, localizeFieldMessage, localizeServerMessage } from './serverMessages';
import { noteLicenseHeader, setLicenseWarning } from '../licenseWarning';
/** Client-side codes for failures that never reached a BE ProblemDetails body. */
export const PAYLOAD_TOO_LARGE = 'PAYLOAD_TOO_LARGE';
export const REQUEST_TIMEOUT = 'REQUEST_TIMEOUT';
export const NETWORK_ERROR = 'NETWORK_ERROR';
/** Transport only; callers must supply confirmed endpoints and payload mapping. No retries or mock fallback. */
// Localized text for BE `errorCode` values (ProblemDetails extension), resolved at throw time.
/** Wording for a server error code, from either table. */
const codeMessage = (code: string): string | undefined =>
  errorCodeMessages[code] ?? extraCodeMessages[code];
export const errorCodeMessages: Record<string, string> = labelMap({
  // Tài khoản và đăng nhập
  WRONG_CURRENT_PASSWORD: msg('Mật khẩu hiện tại không đúng.'),
  EMAIL_ALREADY_REGISTERED: msg(
    'Email này đã được dùng cho một tài khoản khác. Hãy dùng email khác.',
  ),
  EMAIL_CODE_COOLDOWN: msg('Vui lòng đợi 60 giây rồi gửi lại.'),
  EMAIL_SEND_FAILED: msg(
    'Không gửi được email tới địa chỉ này. Kiểm tra lại địa chỉ hoặc thử lại sau.',
  ),
  ORG_ID_REQUIRED: msg('Cần chọn tổ chức cho tài khoản không phải quản trị hệ thống.'),
  USER_INACTIVE: msg('Tài khoản đang bị vô hiệu hóa.'),
  USER_DELETED: msg('Tài khoản đã bị xóa.'),
  USER_STATUS_UNCHANGED: msg('Tài khoản đã ở trạng thái này.'),
  WRONG_USER_ROLE: msg('Vai trò tài khoản không phù hợp với thao tác này.'),
  CANNOT_DELETE_SELF: msg('Không thể tự xóa tài khoản của mình.'),
  CANNOT_DEACTIVATE_SELF: msg('Không thể tự vô hiệu hóa tài khoản của mình.'),
  // Tổ chức
  ORG_STATUS_UNCHANGED: msg('Tổ chức đã ở trạng thái này.'),
  ORG_MISMATCH: msg('Các tài khoản không cùng tổ chức.'),
  ORG_REQUIRED_FOR_LINK: msg('Liên kết tổ chức cần hai tài khoản thuộc cùng một tổ chức.'),
  TAX_CODE_ALREADY_EXISTS: msg('Mã số thuế đã được dùng cho tổ chức khác.'),
  // Liên kết chăm sóc
  LINK_ALREADY_EXISTS: msg('Hai tài khoản này đã có liên kết đang hoạt động.'),
  SELF_LINK_NOT_ALLOWED: msg('Không thể liên kết một tài khoản với chính nó.'),
  ALREADY_PRIMARY_LINK: msg('Liên kết này đã là người chăm sóc chính.'),
  MAX_CAREGIVERS_REACHED: msg('Người được chăm sóc đã đủ 3 người chăm sóc.'),
  MAX_VIUS_PER_CAREGIVER_REACHED: msg('Bạn đã có tối đa 3 người được chăm sóc.'),
  NO_PRIMARY_CAREGIVER: msg('Người được chăm sóc chưa có người chăm sóc chính.'),
  CAREGIVER_ID_REQUIRED: msg('Cần chọn người chăm sóc.'),
  CAREGIVER_NOT_FOUND: msg('Không tìm thấy tài khoản người chăm sóc với email này.'),
  CAREGIVER_IN_ORGANIZATION: msg(
    'Tài khoản này thuộc một trung tâm nên không thể thêm làm người chăm sóc cá nhân.',
  ),
  NOT_PRIMARY_CAREGIVER: msg('Chỉ người chăm sóc chính mới thêm được người chăm sóc khác.'),
  SELF_LINK_NOT_ALLOWED_FOR_VIU: msg(
    'Bạn chỉ tự liên kết được với tài khoản do bạn tạo và chưa có người chăm sóc. Hãy nhờ người chăm sóc chính thêm bạn.',
  ),
  ORG_VIU_LINK_MANAGED_BY_CENTER: msg(
    'Người được chăm sóc thuộc trung tâm; liên kết do quản trị trung tâm quản lý.',
  ),
  VIU_ID_REQUIRED: msg('Cần chọn người được chăm sóc.'),
  // Liên hệ, địa điểm
  CONTACT_PRIORITY_TAKEN: msg('Thứ tự ưu tiên đã được dùng cho liên hệ khác. Chọn số khác.'),
  CONTACT_STATUS_UNCHANGED: msg('Liên hệ đã ở trạng thái này.'),
  MAX_EMERGENCY_CONTACTS_REACHED: msg('Đã đủ 5 liên hệ khẩn cấp. Xóa bớt trước khi thêm.'),
  PHONE_REQUIRED: msg('Cần nhập số điện thoại cho loại liên hệ này.'),
  ZALO_LINK_REQUIRED: msg('Cần nhập liên kết Zalo cho loại liên hệ này.'),
  MAX_SAVED_LOCATIONS_REACHED: msg('Đã đủ 20 địa điểm. Xóa bớt trước khi thêm.'),
  // Gương mặt
  NO_FACE_DETECTED: msg(
    'Không tìm thấy gương mặt trong ảnh. Chọn ảnh rõ mặt, đủ sáng và chỉ có một người.',
  ),
  FACE_REGISTRY_FULL: msg('Danh bạ gương mặt đã đủ 20 người.'),
  // BE 193a04f: also sent when every FaceNet slot stays busy past the upload wait (15 s).
  FACE_SERVICE_UNAVAILABLE: msg(
    'Dịch vụ nhận diện gương mặt đang bận hoặc tạm thời không hoạt động. Thử lại sau ít phút.',
  ),
  UNSUPPORTED_IMAGE_TYPE: msg('Chỉ nhận ảnh JPEG, PNG hoặc WebP.'),
  IMAGE_CONTENT_TYPE_MISMATCH: msg('Nội dung tệp không khớp định dạng ảnh đã chọn.'),
  IMAGE_TOO_SMALL: msg('Ảnh quá nhỏ để nhận diện. Chọn ảnh có độ phân giải cao hơn.'),
  // License, gói, thanh toán
  // 402 license gate (middleware for the caller, InitiateCall for the VIU being called)
  LICENSE_REQUIRED: msg(
    'Tài khoản của bạn chưa có gói dịch vụ nên không bắt đầu được cuộc gọi mới. Cảnh báo và cuộc gọi SOS vẫn hoạt động. Mở mục Gói dịch vụ để chọn gói hoặc kích hoạt mã.',
  ),
  LICENSE_EXPIRED: msg(
    'Gói dịch vụ của bạn đã hết hạn và quá thời gian gia hạn nên không bắt đầu được cuộc gọi mới. Cảnh báo và cuộc gọi SOS vẫn hoạt động. Mở mục Gói dịch vụ để gia hạn.',
  ),
  VIU_LICENSE_REQUIRED: msg(
    'Người được chăm sóc chưa có gói dịch vụ nên không gọi video được. Cuộc gọi SOS từ họ vẫn hoạt động. Kích hoạt gói để gọi.',
  ),
  VIU_LICENSE_EXPIRED: msg(
    'Gói dịch vụ của người được chăm sóc đã hết hạn và quá thời gian gia hạn nên không gọi video được. Cuộc gọi SOS từ họ vẫn hoạt động. Gia hạn để gọi.',
  ),
  LICENSE_KEY_INVALID: msg('Mã kích hoạt không hợp lệ, đã được kích hoạt hoặc đã hết hạn.'),
  LICENSE_KEY_EXPIRED: msg('Mã kích hoạt đã hết hạn.'),
  LICENSE_POOL_FULL: msg('Kho suất sử dụng đã hết suất. Mua thêm gói Trung tâm.'),
  LICENSE_POOL_NOT_ACTIVE: msg('Kho suất sử dụng không còn hiệu lực. Kiểm tra gói Trung tâm.'),
  ORG_STAFF_CANNOT_BUY_PERSONAL: msg(
    'Tài khoản thuộc trung tâm không mua gói cá nhân; gói dịch vụ do trung tâm cấp.',
  ),
  CANNOT_CANCEL_ORG_SUBSCRIPTION: msg(
    'Gói này được kích hoạt bằng mã kích hoạt của trung tâm nên không tự hủy được. Hãy liên hệ quản trị trung tâm.',
  ),
  CANNOT_AUTO_RENEW_ORG_SUBSCRIPTION: msg(
    'Gói do trung tâm cấp được gia hạn theo kho suất sử dụng của tổ chức. Hãy liên hệ quản trị trung tâm.',
  ),
  SUBSCRIPTION_NOT_ACTIVE: msg('Gói không còn hiệu lực. Tải lại hoặc mua gói mới.'),
  AUTO_RENEW_REQUIRES_ACTIVE: msg('Chỉ bật tự gia hạn được khi gói trả phí đang hoạt động.'),
  LICENSE_POOL_NOT_FOUND: msg('Tổ chức chưa có kho suất sử dụng. Mua gói Trung tâm trước.'),
  LICENSE_POOL_ALREADY_SUSPENDED: msg(
    'Kho suất sử dụng đã ở trạng thái tạm ngưng. Tải lại để xem trạng thái mới.',
  ),
  LICENSE_POOL_SUSPENDED: msg(
    'Kho suất sử dụng đang tạm ngưng. Liên hệ quản trị hệ thống, hoặc kích hoạt lại kho trước khi gia hạn.',
  ),
  NEW_EXPIRY_NOT_AFTER_CURRENT: msg(
    'Ngày hết hạn mới phải sau ngày hết hạn hiện tại. Tải lại kho để xem hạn mới nhất.',
  ),
  LICENSE_POOL_NOT_SUSPENDED: msg(
    'Kho suất sử dụng không còn tạm ngưng. Tải lại để xem trạng thái mới.',
  ),
  VIU_LICENSE_ALREADY_ASSIGNED: msg('Người này đã được cấp suất sử dụng.'),
  GRACE_PERIOD_EXPIRED: msg('Đã quá thời gian gia hạn. Vui lòng mua hoặc gia hạn gói.'),
  WRONG_PACKAGE_TYPE: msg('Loại gói không phù hợp với tài khoản.'),
  PACKAGE_INVALID_PRICE: msg('Giá gói không hợp lệ.'),
  LICENSE_PACKAGE_CODE_EXISTS: msg('Mã gói đã tồn tại.'),
  PAYMENT_NOT_CANCELLABLE: msg('Giao dịch này không thể hủy nữa.'),
  PAYMENT_DISABLED: msg(
    'Thanh toán trực tuyến đang tạm ngưng. Chưa có giao dịch nào được tạo. Vui lòng thử lại sau hoặc liên hệ quản trị hệ thống.',
  ),
  // BE f9006b9: PayOS could not be reached (REJECTED keeps the BE text, which carries PayOS's reason).
  PAYMENT_PROVIDER_UNAVAILABLE: msg(
    'Không kết nối được cổng thanh toán PayOS. Chưa có giao dịch nào được tạo. Vui lòng thử lại sau.',
  ),
  PASSWORD_RESET_UNAVAILABLE: msg(
    'Không thể đặt lại mật khẩu lúc này. Vui lòng thử lại sau ít phút.',
  ),
  // Cảnh báo, cuộc gọi, cấu hình, thông báo
  INVALID_EVENT_STATUS_TRANSITION: msg(
    'Cảnh báo đã đổi trạng thái. Tải lại để xem trạng thái mới.',
  ),
  EVENT_NOT_ACTIVE: msg('Cảnh báo này không còn đang xử lý.'),
  INVALID_CALL_STATUS_TRANSITION: msg('Cuộc gọi đã kết thúc hoặc đổi trạng thái.'),
  SESSION_ALREADY_ENDED: msg('Cuộc gọi đã kết thúc.'),
  WEBRTC_DISABLED: msg('Tính năng gọi đang tắt trên hệ thống.'),
  NOTIFICATION_RULE_DUPLICATE: msg('Đã có quy tắc cho loại thông báo, kênh và vai trò này.'),
  CONFIG_VALUE_INVALID: msg('Giá trị cấu hình không hợp lệ.'),
  CONFIG_ROLLBACK_NO_PREVIOUS_VALUE: msg('Dòng lịch sử này không có giá trị trước để khôi phục.'),
  INVALID_ICE_SERVER_TYPE: msg('Loại máy chủ kết nối không hợp lệ.'),
});
export async function request<T>(
  url: string,
  init: RequestInit = {},
  transport: typeof fetch = fetch,
  responseType: 'json' | 'blob' = 'json',
): Promise<T | undefined> {
  const response = await transport(url, init);
  noteLicenseHeader(response.headers?.get?.('X-License-Warning') ?? null);
  if (response.status === 204) return undefined;
  if (response.ok && responseType === 'blob') return (await response.blob()) as T;
  // 413 may come from the BE (JSON) or the reverse proxy (HTML); the body adds nothing useful.
  if (response.status === 413)
    throw new ServiceError(
      t('Tệp vượt quá giới hạn tải lên của máy chủ.'),
      413,
      {},
      PAYLOAD_TOO_LARGE,
    );
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    if (response.ok) throw new ServiceError(t('Máy chủ trả về dữ liệu không đúng định dạng.'), 502);
    body = null;
  }
  if (!response.ok) {
    const problem = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const errors =
      problem.errors && typeof problem.errors === 'object'
        ? (problem.errors as Record<string, unknown>)
        : {};
    const code = typeof problem.errorCode === 'string' ? problem.errorCode : undefined;
    // 402 keeps the session; a known license code says whose license blocks the action.
    if (response.status === 402) {
      // Only the caller's own license; VIU_LICENSE_* codes are about the person being called.
      if (code === 'LICENSE_EXPIRED') setLicenseWarning({ kind: 'expired' });
      throw new ServiceError(
        code && codeMessage(code)
          ? codeMessage(code)!
          : t(
              'Máy chủ yêu cầu kiểm tra gói dịch vụ cho thao tác này. Phiên đăng nhập vẫn được giữ. Mở mục Gói dịch vụ để xem trạng thái hoặc tải lại sau khi gói dịch vụ được cập nhật.',
            ),
        402,
        {},
        code,
      );
    }
    // Known error codes get their own wording; any other server sentence is put into plain
    // Vietnamese (English sentences never reach the screen).
    let message = localizeServerMessage(
      typeof problem.detail === 'string'
        ? problem.detail
        : typeof problem.title === 'string'
          ? problem.title
          : '',
      response.status,
    );
    if (code && codeMessage(code)) message = codeMessage(code)!;
    // A 403 with a known errorCode explains what to do; others stay generic.
    if (response.status === 403 && !(code && codeMessage(code)))
      message = t('Bạn không có quyền thực hiện thao tác này.');
    if (response.status >= 500)
      message = t(
        'Máy chủ đang gặp sự cố. Vui lòng tải lại dữ liệu để kiểm tra kết quả trước khi thử lại.',
      );
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After');
      const seconds =
        retryAfter === null
          ? NaN
          : /^\d+$/.test(retryAfter)
            ? Number(retryAfter)
            : Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
      message =
        Number.isFinite(seconds) && seconds > 0
          ? t('Bạn thao tác quá nhanh. Vui lòng thử lại sau {seconds} giây.', { seconds })
          : t('Bạn thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.');
    }
    throw new ServiceError(
      message,
      response.status,
      Object.fromEntries(
        Object.entries(errors).map(([key, v]) => [
          formKey(key),
          localizeFieldMessage(Array.isArray(v) ? v.join(' ') : String(v)),
        ]),
      ),
      code,
    );
  }
  return maskDeletedEmails(body) as T;
}
// The BE rewrites a deleted account's email to `deleted-<id>@deleted.invalid`; the id is internal
// and the address is not real, so screens show a plain label instead.
const deletedEmail = /^deleted-[0-9a-f-]{36}@deleted\.invalid$/i;
export function maskDeletedEmails(value: unknown): unknown {
  if (typeof value === 'string') return deletedEmail.test(value) ? t('(tài khoản đã xóa)') : value;
  if (Array.isArray(value)) return value.map(maskDeletedEmails);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = maskDeletedEmails(item);
    return out;
  }
  return value;
}
