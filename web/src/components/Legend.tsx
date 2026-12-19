import { NO_DATA_COLOR, RAMP, type Scale } from "../lib/color";
import { fmtCompact } from "../lib/format";
import type { Lang, Theme } from "../lib/types";
import type { T } from "./Filters";

interface Props {
  scale: Scale | null;
  unit: string;
  scoped: boolean;
  lang: Lang;
  theme: Theme;
  t: T;
}

export function Legend({ scale, unit, scoped, lang, theme, t }: Props) {
  return (
    <section className="card legend" aria-label={t("legend.title")} data-testid="legend">
      <div className="legend-head">
        <strong>{t("legend.title")}</strong>
        <span className="muted">{unit}</span>
      </div>
      {scale ? (
        <>
          <div className="ramp" style={{ background: `linear-gradient(90deg, ${RAMP.join(",")})` }} />
          <div className="ticks">
            {scale.ticks.map((v, i) => (
              <span key={i}>{fmtCompact(v, lang)}</span>
            ))}
          </div>
        </>
      ) : (
        <p className="muted">{t("detail.noData")}</p>
      )}
      <div className="legend-foot">
        <span className="swatch" style={{ background: NO_DATA_COLOR[theme] }} /> {t("legend.nodata")}
        <span className="muted scope">{scoped ? t("legend.scopeWilaya") : t("legend.scopeNational")}</span>
      </div>
      <p className="muted small">{t("legend.note")}</p>
    </section>
  );
}
