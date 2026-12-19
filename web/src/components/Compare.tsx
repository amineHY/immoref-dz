import { fmtPct, fmtRange } from "../lib/format";
import { measureOf, pctDiff, rangeFor } from "../lib/query";
import type { Dataset, Filters, Lang } from "../lib/types";
import { nationalValue, placeName, valuesOf, type Place, type View } from "../lib/view";
import type { T } from "./Filters";
import { RangeBar } from "./RangeBar";

interface Props {
  ds: Dataset;
  places: Place[];
  filters: Filters;
  view: View;
  lang: Lang;
  unit: string;
  t: T;
  onRemove: (p: Place) => void;
  onOpen: (p: Place) => void;
}

export function Compare({ ds, places, filters, view, lang, unit, t, onRemove, onOpen }: Props) {
  if (places.length === 0) return null;
  const rows = places.map((p) => {
    const r = rangeFor(valuesOf(ds, p, view.series), filters.zone);
    return { p, r, v: measureOf(r, filters.measure) };
  });
  const max = Math.max(0, ...rows.map(({ r }) => r.hi ?? r.lo ?? 0));
  const national = nationalValue(ds, filters, view.series);
  return (
    <section className="card compare" aria-label={t("compare.title")} data-testid="compare">
      <header className="ranking-head">
        <h3>{t("compare.title")}</h3>
        <span className="muted small">{unit}</span>
      </header>
      <ul className="compare-list">
        {rows.map(({ p, r, v }) => (
          <li key={`${p.kind}-${p.id}`} data-testid="compare-item">
            <div className="compare-top">
              <button type="button" className="link" onClick={() => onOpen(p)}>
                {placeName(ds, p)}
              </button>
              <span className="muted small">{fmtRange(r, lang)}</span>
              <button type="button" className="icon-btn" aria-label={`${t("compare.remove")} ${placeName(ds, p)}`} onClick={() => onRemove(p)}>
                ✕
              </button>
            </div>
            <RangeBar range={r} max={max} lang={lang} />
            {v != null && <span className="muted small">{fmtPct(pctDiff(v, national), lang)} {t("detail.vsNational")}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
