import { AMENITY_COLOR, AMENITY_KINDS, BASEMAPS } from "../lib/basemap";
import type { AmenityKind, AmenityStats, BasemapId } from "../lib/types";
import type { T } from "./Filters";

interface Props {
  basemap: BasemapId;
  opacity: number;
  kinds: AmenityKind[];
  stats: AmenityStats | null;
  t: T;
  onBasemap: (b: BasemapId) => void;
  onOpacity: (o: number) => void;
  onKinds: (k: AmenityKind[]) => void;
}

/** Fond de carte réel (relief, satellite), transparence des couleurs et équipements OpenStreetMap. */
export function MapLayers({ basemap, opacity, kinds, stats, t, onBasemap, onOpacity, onKinds }: Props) {
  const toggle = (k: AmenityKind) => onKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]);
  return (
    <section className="card layers" aria-label={t("layers.title")} data-testid="layers">
      <strong>{t("layers.title")}</strong>
      <div className="segmented small" role="group" aria-label={t("layers.basemap")}>
        {BASEMAPS.map((b) => (
          <button key={b} type="button" className={basemap === b ? "on" : ""} aria-pressed={basemap === b} data-testid={`basemap-${b}`} onClick={() => onBasemap(b)}>
            {t(`basemap.${b}`)}
          </button>
        ))}
      </div>
      {basemap !== "none" && (
        <label className="field">
          <span>
            {t("layers.opacity")} · {Math.round(opacity * 100)} %
          </span>
          <input type="range" min={20} max={100} step={5} value={Math.round(opacity * 100)} onChange={(e) => onOpacity(Number(e.target.value) / 100)} data-testid="opacity" />
        </label>
      )}
      <fieldset className="amenities">
        <legend>{t("layers.amenities")}</legend>
        {AMENITY_KINDS.map((k) => (
          <label key={k} className="check">
            <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggle(k)} data-testid={`amenity-${k}`} />
            <span className="dot" style={{ background: AMENITY_COLOR[k] }} aria-hidden="true" />
            <span>{t(`amenity.${k}`)}</span>
            {stats?.total[k] != null && <span className="muted small count">{stats.total[k]!.toLocaleString("fr-FR")}</span>}
          </label>
        ))}
        <p className="muted small">{t("layers.amenities.hint")}</p>
      </fieldset>
    </section>
  );
}
