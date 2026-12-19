import { Eye, EyeOff } from 'lucide-react';
import { DialogClose } from './UI';
import { t, tText } from '../i18n';
import { errorText } from '../services/http/serverMessages';
import { useId, useState, useContext } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { Fields } from '../models/domain';
import { SearchPicker, type PickerSearch } from './SearchPicker';
import { LocationPicker } from './LocationPicker';

/** `label`, `hint` and option labels may be message ids (`msg()`); they are translated at render. */
export interface FieldSpec {
  key: string;
  label: string;
  type?:
    | 'text'
    | 'email'
    | 'password'
    | 'number'
    | 'checkbox'
    | 'select'
    | 'textarea'
    | 'date'
    | 'search';
  required?: boolean;
  /** Number fields: minimum value. Text fields: minimum characters after trimming. */
  min?: number;
  max?: number;
  options?: { value: string; label: string }[];
  disabled?: boolean;
  hint?: string;
  /** Example text shown inside an empty box. */
  placeholder?: string;
  /** Number fields with min and max: a slider beside the box, both editing the same value. */
  slider?: boolean;
  /** Read-back of the typed value under the box, e.g. an amount with thousand separators. */
  echo?: (value: unknown) => string;
  step?: number;
  autoComplete?: string;
  /**
   * Shown only while this returns true for the current values (e.g. a TURN-only password).
   * Use for optional fields: a hidden field is not validated as required.
   */
  showWhen?: (values: Fields) => boolean;
  /** For type 'search': finds records by name/email; the field value is the chosen id. */
  search?: PickerSearch;
  /** Cache key identifying the actor/scope of `search`. */
  searchKey?: unknown[];
}

export function Form({
  fields,
  initial = {},
  submit = t('Lưu thay đổi'),
  onSubmit,
  location,
}: {
  fields: FieldSpec[];
  initial?: Fields;
  submit?: string;
  onSubmit: (values: Fields) => Promise<unknown>;
  /**
   * Keys of a point (and its radius): the form then offers address search and a map to pick
   * the point, with the raw coordinate inputs folded away for people who already know them.
   */
  location?: { lat: string; lng: string; radius?: string };
}) {
  const prefix = useId();
  const closeDialog = useContext(DialogClose);
  // Password boxes the person chose to show as plain text.
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const shape: Record<string, z.ZodType<string | number | boolean, string | number | boolean>> = {};
  for (const field of fields) {
    if (field.type === 'checkbox') shape[field.key] = z.boolean();
    else if (field.type === 'number') {
      let rule = z.number({ error: t('Cần nhập một số hợp lệ.') });
      if (field.min !== undefined)
        rule = rule.min(field.min, t('Giá trị tối thiểu {min}.', { min: field.min }));
      if (field.max !== undefined)
        rule = rule.max(field.max, t('Giá trị tối đa {max}.', { max: field.max }));
      shape[field.key] = rule;
    } else {
      let rule = z.string();
      if (field.required)
        rule = rule.min(
          field.type === 'password' ? 8 : 1,
          field.type === 'password'
            ? t('Mật khẩu cần ít nhất 8 ký tự.')
            : t('Vui lòng nhập thông tin.'),
        );
      if (field.max) rule = rule.max(field.max, t('Tối đa {max} ký tự.', { max: field.max }));
      const min = field.min;
      // Text minimums count characters after trimming, like the BE validators (e.g. BR-10 names).
      const text =
        min !== undefined && field.type !== 'password'
          ? rule.refine((v) => !v.trim() || v.trim().length >= min, {
              error: t('Cần ít nhất {min} ký tự.', { min }),
            })
          : rule;
      shape[field.key] = field.type === 'email' ? rule.email(t('Email không hợp lệ.')) : text;
    }
  }
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<Fields>({
    resolver: zodResolver(z.object(shape)),
    defaultValues: Object.fromEntries(
      fields.map((f) => [
        f.key,
        initial[f.key] ?? (f.type === 'checkbox' ? false : f.type === 'number' ? (f.min ?? 0) : ''),
      ]),
    ),
  });
  const values = useWatch({ control });
  const [failure, setFailure] = useState('');
  const hasCoordinates = fields.some((f) => f.key === 'lat') && fields.some((f) => f.key === 'lng');
  const renderField = (field: FieldSpec) => {
    const fieldId = prefix + '-' + field.key;
    const props = {
      id: fieldId,
      disabled: field.disabled || isSubmitting,
      placeholder: field.placeholder ? tText(field.placeholder) : undefined,
      'aria-invalid': !!errors[field.key],
      'aria-describedby':
        (errors[field.key] ? fieldId + '-error ' : '') + (field.hint ? fieldId + '-hint' : ''),
    };
    const feedback = (
      <>
        {errors[field.key] && (
          <span id={fieldId + '-error'} className="field-error" role="alert">
            {errors[field.key]?.message as string}
          </span>
        )}
        {field.hint && <small id={fieldId + '-hint'}>{tText(field.hint)}</small>}
        {field.echo && values[field.key] !== '' && values[field.key] !== undefined && (
          <small className="field-echo" aria-live="polite">
            {field.echo(values[field.key])}
          </small>
        )}
      </>
    );
    if (field.type === 'search' && field.search)
      return (
        <SearchPicker
          key={field.key}
          id={fieldId}
          label={tText(field.label)}
          required={field.required}
          disabled={props.disabled}
          invalid={props['aria-invalid']}
          describedBy={props['aria-describedby'] || undefined}
          value={String(values[field.key] ?? '')}
          onChange={(id) => setValue(field.key, id, { shouldValidate: true })}
          search={field.search}
          queryKey={field.searchKey ?? [field.key]}
        >
          {feedback}
        </SearchPicker>
      );
    return (
      <div className={field.type === 'checkbox' ? 'field field-checkbox' : 'field'} key={field.key}>
        <label htmlFor={fieldId}>
          {tText(field.label)}
          {field.required ? ' *' : ''}
        </label>
        {field.type === 'select' ? (
          <select {...register(field.key)} {...props}>
            {/* No extra "Chọn…" when the options already include an empty choice ("Không dùng")
                or when a required field has only one possible answer. */}
            {!field.options?.some((option) => option.value === '') &&
              !(field.required && field.options?.length === 1) && (
                <option value="">{t('Chọn…')}</option>
              )}
            {field.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {tText(option.label)}
              </option>
            ))}
          </select>
        ) : field.type === 'textarea' ? (
          <textarea {...register(field.key)} {...props} />
        ) : field.type === 'password' ? (
          <span className="password-box">
            <input
              {...register(field.key)}
              {...props}
              type={shown[field.key] ? 'text' : 'password'}
              autoComplete={field.autoComplete ?? 'current-password'}
            />
            <button
              type="button"
              className="btn small password-toggle"
              aria-pressed={!!shown[field.key]}
              aria-label={shown[field.key] ? t('Ẩn ký tự đã nhập') : t('Hiện ký tự đã nhập')}
              onClick={() => setShown((s) => ({ ...s, [field.key]: !s[field.key] }))}
            >
              {shown[field.key] ? (
                <EyeOff size={16} aria-hidden="true" />
              ) : (
                <Eye size={16} aria-hidden="true" />
              )}
            </button>
          </span>
        ) : field.type === 'number' && field.slider ? (
          <span className="slider-box">
            <input
              type="range"
              aria-hidden="true"
              tabIndex={-1}
              min={field.min}
              max={field.max}
              step={field.step ?? 'any'}
              disabled={props.disabled}
              value={Number(values[field.key] ?? field.min ?? 0)}
              onChange={(e) =>
                setValue(field.key, Number(e.target.value), {
                  shouldValidate: true,
                  shouldDirty: true,
                })
              }
            />
            <input
              {...register(field.key, { valueAsNumber: true })}
              {...props}
              type="number"
              step={field.step ?? 'any'}
              autoComplete="off"
            />
          </span>
        ) : (
          <input
            {...register(field.key, { valueAsNumber: field.type === 'number' })}
            {...props}
            type={field.type ?? 'text'}
            step={field.step ?? 'any'}
            autoComplete={field.autoComplete ?? (field.type === 'email' ? 'email' : 'off')}
          />
        )}
        {feedback}
      </div>
    );
  };
  return (
    <form
      className="stack"
      aria-busy={isSubmitting}
      noValidate
      onSubmit={handleSubmit(async (values) => {
        setFailure('');
        try {
          await onSubmit(values);
        } catch (error) {
          const err = error as { message?: string; fields?: Record<string, string> };
          const message = errorText(error, t('Không thể lưu thay đổi.'));
          // The same sentence already sits under its field: do not repeat it in the banner.
          const shownUnderField = Object.entries(err.fields ?? {}).some(
            ([key, text]) => text === message && fields.some((field) => field.key === key),
          );
          setFailure(shownUnderField ? '' : message);
          Object.entries(err.fields ?? {}).forEach(([key, message], index) =>
            setError(key, { message }, { shouldFocus: index === 0 }),
          );
        }
      })}
    >
      {fields.map((field) => {
        if (field.showWhen && !field.showWhen(values as Fields)) return null;
        if (location && field.key === location.lng) return null;
        if (location && field.key === location.lat) {
          const coordinate = (key: string) => {
            const value = values[key];
            return value === '' || value === undefined || value === null || Number.isNaN(value)
              ? null
              : Number(value);
          };
          return (
            <LocationPicker
              key="location-picker"
              lat={coordinate(location.lat)}
              lng={coordinate(location.lng)}
              radius={Number(values[location.radius ?? ''] ?? 50) || 50}
              onPick={(lat, lng) => {
                setValue(location.lat, Number(lat.toFixed(6)), { shouldValidate: true });
                setValue(location.lng, Number(lng.toFixed(6)), { shouldValidate: true });
              }}
              manual={fields
                .filter((f) => f.key === location.lat || f.key === location.lng)
                .map(renderField)}
            />
          );
        }
        return renderField(field);
      })}
      {hasCoordinates && (
        <div className="stack">
          <p className="notice">
            {t(
              'Chọn điểm trên sơ đồ demo hoặc nhập tọa độ chính xác ở trên. Không phải bản đồ địa lý.',
            )}
          </p>
          <button
            type="button"
            className="map"
            style={{ minHeight: 180 }}
            aria-label={t('Chọn vị trí trên sơ đồ demo; dùng ô tọa độ để nhập bằng bàn phím')}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const x = event.detail === 0 ? 0.5 : (event.clientX - rect.left) / rect.width;
              const y = event.detail === 0 ? 0.5 : (event.clientY - rect.top) / rect.height;
              setValue('lng', Number((106.79 + x * 0.06).toFixed(6)), { shouldValidate: true });
              setValue('lat', Number((10.87 - y * 0.05).toFixed(6)), { shouldValidate: true });
            }}
          >
            <svg
              viewBox="0 0 300 180"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
              }}
              aria-hidden="true"
            >
              <circle
                cx="150"
                cy="85"
                r={Math.min(70, Math.max(8, Number(values.radius ?? 50) / 10))}
                fill="var(--tactile-soft)"
                stroke="var(--ink)"
                strokeDasharray="5 3"
              />
              <circle cx="150" cy="85" r="5" fill="var(--ink)" />
            </svg>
            <span className="map-caption">
              {t('Tâm: {p1}, {p3} · {p5} m', {
                p1: String(values.lat),
                p3: String(values.lng),
                p5: String(values.radius),
              })}
            </span>
          </button>
        </div>
      )}
      {failure && (
        <p className="notice error" role="alert">
          {failure}
        </p>
      )}
      <div className="form-actions">
        {closeDialog && (
          <button type="button" className="btn" disabled={isSubmitting} onClick={closeDialog}>
            {t('Hủy')}
          </button>
        )}
        <button type="submit" className="btn primary" disabled={isSubmitting}>
          {isSubmitting ? t('Đang xử lý…') : submit}
        </button>
      </div>
    </form>
  );
}
