import { natureLabel } from "../lib/i18n";
import type { Dataset, Filters as F, Lang, Measure, ZoneId } from "../lib/types";

export type T = (key: string, vars?: Record<string, string | number>) => string;

interface Props {
  ds: Dataset;
  filters: F;
  lang: Lang;
  t: T;
  onChange: (next: Partial<F>) => void;
}

const ZONES: ZoneId[] = ["all", "centre_ville", "residentielle", "peripherique", "eloignement"];
const MEASURES: Measure[] = ["lo", "mid", "hi"];

export function Filters({ ds, filters, lang, t, onChange }: Props) {
  const nature = ds.meta.natures.find((n) => n.id === filters.nature) ?? ds.meta.natures[0];
  return (
    <section className="card filters" aria-label={t("filters.nature")}>
      <label className="field">
        <span>{t("filters.nature")}</span>
        <select
          data-testid="select-nature"
          value={filters.nature}
          onChange={(e) => {
            const n = ds.meta.natures.find((x) => x.id === e.target.value);
            if (!n) return;
            const keep = n.types.find((x) => x.id === filters.type) ?? n.types.find((x) => x.id === "economique") ?? n.types[0];
            onChange({ nature: n.id, type: keep.id });
          }}
        >
          {ds.meta.natures.map((n) => (
            <option key={n.id} value={n.id}>
              {natureLabel(lang, n.id, n.label)}
            </option>
          ))}
        </select>
      </label>

      <div className="field">
        <span id="lbl-type">{t("filters.type")}</span>
        <div className="chips" role="radiogroup" aria-labelledby="lbl-type">
          {nature.types.map((ty) => (
            <button
              key={ty.id}
              type="button"
              role="radio"
              aria-checked={filters.type === ty.id}
              className={`chip ${filters.type === ty.id ? "on" : ""}`}
              data-testid={`type-${ty.id}`}
              onClick={() => onChange({ type: ty.id })}
            >
              {ty.label}
            </button>
          ))}
        </div>
      </div>

      <label className="field">
        <span>{t("filters.zone")}</span>
        <select data-testid="select-zone" value={filters.zone} onChange={(e) => onChange({ zone: e.target.value as ZoneId })}>
          {ZONES.map((z) => (
            <option key={z} value={z}>
              {t(`zone.${z}`)}
            </option>
          ))}
        </select>
      </label>

      <div className="field">
        <span id="lbl-measure">{t("filters.measure")}</span>
        <div className="segmented" role="radiogroup" aria-labelledby="lbl-measure">
          {MEASURES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={filters.measure === m}
              className={filters.measure === m ? "on" : ""}
              data-testid={`measure-${m}`}
              onClick={() => onChange({ measure: m })}
            >
              {t(`measure.${m}`)}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
