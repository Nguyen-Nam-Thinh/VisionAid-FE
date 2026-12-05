import { t } from '../i18n';
import { useState, type InputHTMLAttributes } from 'react';

/**
 * File picker with Vietnamese copy. The native control shows the browser's own language
 * ("Choose File / No file chosen"), so it is visually hidden and a styled button stands in.
 * Place it inside a <label className="field"> so clicking the label opens the picker.
 */
/** "1792142055973_2589…6c6.jpg": camera and app file names are long and say nothing. */
function shortName(name: string, max = 28) {
  if (name.length <= max) return name;
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : '';
  const stem = name.slice(0, name.length - ext.length);
  const keep = max - ext.length - 1;
  return stem.slice(0, Math.ceil(keep * 0.6)) + '…' + stem.slice(-Math.floor(keep * 0.4)) + ext;
}
export function FileInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const { onChange, onInvalid, ...rest } = props;
  const [chosen, setChosen] = useState<string[]>([]);
  // The browser's "Please select a file." bubble is English and points at the hidden input, so a
  // required file is reported here in Vietnamese instead.
  const [missing, setMissing] = useState(false);
  return (
    <span className="file-input">
      <input
        {...rest}
        type="file"
        className="file-input-native"
        onInvalid={(event) => {
          event.preventDefault();
          setMissing(true);
          onInvalid?.(event);
        }}
        onChange={(event) => {
          setMissing(false);
          setChosen(Array.from(event.currentTarget.files ?? []).map((file) => file.name));
          onChange?.(event);
        }}
      />
      <span className="btn small" aria-hidden="true">
        {t('Chọn tệp')}
      </span>
      {/* Several files: how many; one file: its name, shortened in the middle. */}
      <span className="file-input-name" title={chosen.join('\n') || undefined}>
        {chosen.length > 1
          ? t('Đã chọn {count} tệp', { count: chosen.length })
          : chosen.length
            ? shortName(chosen[0])
            : t('Chưa chọn tệp nào')}
      </span>
      {missing && (
        <span className="field-error" role="alert">
          {t('Hãy chọn ít nhất một tệp.')}
        </span>
      )}
    </span>
  );
}
