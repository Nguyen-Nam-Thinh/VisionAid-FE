import { t } from '../i18n';
import { useId, useState } from 'react';

/**
 * "Trang [ 7 ] / 12 Đi" next to a pager: type a page number and jump straight to it instead of
 * pressing "Trang sau" many times. Hidden when everything fits on one page.
 */
export function PageJump({
  page,
  pages,
  onGo,
  busy,
}: {
  page: number;
  pages: number;
  onGo: (page: number) => void;
  busy?: boolean;
}) {
  const id = useId();
  // What was typed belongs to the page it was typed on; when the pager moves (arrows, a new
  // filter) the box shows the new page again.
  const [draft, setDraft] = useState({ page, value: String(page) });
  const value = draft.page === page ? draft.value : String(page);
  const setValue = (next: string) => setDraft({ page, value: next });
  if (!Number.isFinite(pages) || pages <= 1) return null;
  const target = Math.trunc(Number(value));
  const valid = Number.isFinite(target) && target >= 1 && target <= pages;
  const go = () => {
    if (!valid) return;
    if (target !== page) onGo(target);
  };
  return (
    <span className="page-jump">
      <label htmlFor={id}>{t('Trang')}</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        max={pages}
        value={value}
        disabled={busy}
        aria-invalid={!valid}
        aria-describedby={id + '-of'}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            // A pager may sit inside a filter form; Enter only jumps.
            e.preventDefault();
            go();
          }
        }}
      />
      <span id={id + '-of'} className="muted">
        {t('/ {pages}', { pages })}
      </span>
      <button
        type="button"
        className="btn small"
        disabled={busy || !valid || target === page}
        onClick={go}
      >
        {t('Đi')}
      </button>
    </span>
  );
}
