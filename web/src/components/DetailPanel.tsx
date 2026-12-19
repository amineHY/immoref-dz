import { fmtPct, fmtRange } from "../lib/format";
import { natureLabel } from "../lib/i18n";
import { measureOf, pctDiff, rangeFor, ZONE_ORDER } from "../lib/query";
import { AMENITY_COLOR, AMENITY_KINDS } from "../lib/basemap";
import type { AmenityStats, Dataset, Filters, Lang } from "../lib/types";
import { nationalValue, placeName, valuesOf, wilayaOf, type Place, type View } from "../lib/view";
import type { T } from "./Filters";
import { Estimator } from "./Estimator";
import { RangeBar } from "./RangeBar";

interface Props {
  ds: Dataset;
  place: Place;
  filters: Filters;
  view: View;
  lang: Lang;
  unit: string;
  pinned: boolean;
  canPin: boolean;
  amenities?: AmenityStats | null;
  t: T;
  onTogglePin: () => void;
  onClose: () => void;
  onOpenWilaya: (code: string) => void;
}

export function DetailPanel({ ds, place, filters, view, lang, unit, pinned, canPin, amenities, t, onTogglePin, onClose, onOpenWilaya }: Props) {
  const name = placeName(ds, place);
  const wilayaCode = wilayaOf(ds, place);
  const wilaya = wilayaCode ? ds.wilayaByCode.get(wilayaCode) : undefined;
  const values = valuesOf(ds, place, view.series);
  const range = rangeFor(values, filters.zone);
  const value = measureOf(range, filters.measure);

  // Référence : médiane de la wilaya pour une commune, médiane nationale pour une wilaya.
  const refPlace: Place | null = place.kind === "commune" && wilayaCode ? { kind: "wilaya", id: wilayaCode } : null;
  const refValue = refPlace
    ? measureOf(rangeFor(valuesOf(ds, refPlace, view.series), filters.zone), filters.measure)
    : nationalValue(ds, filters, view.series);
  const diff = pctDiff(value, refValue);

  const zoneRanges = ZONE_ORDER.map((z) => ({ z, r: rangeFor(values, z) }));
  const zoneMax = Math.max(0, ...zoneRanges.map(({ r }) => r.hi ?? r.lo ?? 0));

  const nature = ds.meta.natures.find((n) => n.id === filters.nature);
  const categories = (nature?.types ?? []).map((ty) => ({
    ty,
    r: rangeFor(valuesOf(ds, place, ty.series), filters.zone),
  }));
  const catMax = Math.max(0, ...categories.map(({ r }) => r.hi ?? r.lo ?? 0));
  const typeLabel = nature?.types.find((x) => x.id === filters.type)?.label ?? "";
  const communeCount = place.kind === "wilaya" ? wilaya?.communesPriced : undefined;

  const hasGeometry = place.kind === "wilaya" || ds.communes[place.id]?.g === 1;
  const counts = amenities && hasGeometry ? ((place.kind === "wilaya" ? amenities.wilayas[place.id] : amenities.communes[place.id]) ?? {}) : null;
  const countTotal = counts ? AMENITY_KINDS.reduce((n, k) => n + (counts[k] ?? 0), 0) : 0;

  return (
    <section className="card detail" aria-label={name} data-testid="detail">
      <header className="detail-head">
        <div>
          <h2 data-testid="detail-title">{name}</h2>
          <p className="muted small">
            {place.kind === "wilaya" ? (
              <>
                <bdi lang="ar" dir="rtl">{wilaya?.nameAr}</bdi>
                {communeCount != null && ` · ${communeCount} ${t("detail.communes")}`}
              </>
            ) : (
              <button type="button" className="link" onClick={() => wilayaCode && onOpenWilaya(wilayaCode)}>
                {wilaya?.name}
              </button>
            )}
          </p>
          {wilaya?.period && <p className="muted small">{t("detail.period", { period: wilaya.period })}</p>}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("panel.close")} data-testid="detail-close">
          ✕
        </button>
      </header>

      <p className="muted small">
        {natureLabel(lang, filters.nature, nature?.label ?? "")} · {typeLabel} · {t(`zone.${filters.zone}`)}
      </p>

      {value == null ? (
        <p className="muted" data-testid="detail-nodata">
          {t("detail.noData")}
        </p>
      ) : (
        <div className="headline" data-testid="detail-headline">
          <strong className="big">{fmtRange(range, lang)}</strong>
          <span className="muted"> {unit}</span>
          {diff != null && (
            <span className={`diff ${diff > 0 ? "up" : diff < 0 ? "down" : ""}`} data-testid="detail-diff">
              {fmtPct(diff, lang)} {place.kind === "commune" ? t("detail.vsWilaya") : t("detail.vsNational")}
            </span>
          )}
        </div>
      )}

      {place.kind === "commune" && ds.communes[place.id]?.g === 0 && <p className="muted small">{t("detail.noMap")}</p>}

      {counts && (
        <div className="amenity-summary" data-testid="detail-amenities">
          <h4>{t("detail.amenities")}</h4>
          {countTotal === 0 ? (
            <p className="muted small">{t("detail.amenities.none")}</p>
          ) : (
            <ul>
              {AMENITY_KINDS.filter((k) => counts[k]).map((k) => (
                <li key={k}>
                  <span className="dot" style={{ background: AMENITY_COLOR[k] }} aria-hidden="true" /> {t(`amenity.${k}`)} <strong>{counts[k]}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <h4>{t("detail.zones")}</h4>
      <div className="bars">
        {zoneRanges.map(({ z, r }) => (
          <RangeBar key={z} range={r} max={zoneMax} lang={lang} label={t(`zone.${z}`)} />
        ))}
      </div>

      {categories.length > 1 && (
        <>
          <h4>{t("detail.allCategories")}</h4>
          <div className="bars">
            {categories.map(({ ty, r }) => (
              <RangeBar key={ty.id} range={r} max={catMax} lang={lang} label={ty.label} />
            ))}
          </div>
        </>
      )}

      <Estimator key={`${place.kind}-${place.id}-${view.series}-${filters.zone}`} range={range} unit={unit} lang={lang} t={t} />

      <button type="button" className="btn" onClick={onTogglePin} disabled={!pinned && !canPin} data-testid="pin-btn">
        {pinned ? t("compare.remove") : t("compare.add")}
      </button>
    </section>
  );
}
