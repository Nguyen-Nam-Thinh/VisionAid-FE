import { t } from '../i18n';

/** Mapbox's own control texts (gesture hints, zoom buttons…) in the reader's language. */
export const mapLocale = () => ({
  'ScrollZoomBlocker.CtrlMessage': t('Giữ Ctrl và cuộn chuột để phóng to, thu nhỏ bản đồ'),
  'ScrollZoomBlocker.CmdMessage': t('Giữ ⌘ và cuộn chuột để phóng to, thu nhỏ bản đồ'),
  'TouchPanBlocker.Message': t('Dùng hai ngón tay để di chuyển bản đồ'),
  'NavigationControl.ZoomIn': t('Phóng to'),
  'NavigationControl.ZoomOut': t('Thu nhỏ'),
  'NavigationControl.ResetBearing': t('Xoay bản đồ về hướng bắc'),
  'AttributionControl.ToggleAttribution': t('Nguồn bản đồ'),
  'Map.Title': t('Bản đồ'),
  'Marker.Title': t('Ghim vị trí'),
});
