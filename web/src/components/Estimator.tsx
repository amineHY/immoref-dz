import { useState } from "react";
import { fmtRange } from "../lib/format";
import { estimate } from "../lib/query";
import type { Lang, Range } from "../lib/types";
import type { T } from "./Filters";

interface Props {
  range: Range;
  unit: string;
  lang: Lang;
  t: T;
}

export function Estimator({ range, unit, lang, t }: Props) {
  const [surface, setSurface] = useState("");
  const perHa = unit.includes("ha");
  const total = estimate(range, Number(surface.replace(",", ".")));
  const has = total.lo != null || total.hi != null;
  return (
    <div className="estimator" data-testid="estimator">
      <h4>{t("estimator.title")}</h4>
      <label className="field inline">
        <span>{perHa ? t("estimator.surface").replace("m²", "ha") : t("estimator.surface")}</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          data-testid="estimator-input"
          value={surface}
          onChange={(e) => setSurface(e.target.value)}
        />
      </label>
      {has && (
        <p className="estimate" data-testid="estimator-result">
          <span className="muted small">{t("estimator.result")}</span>
          <strong>{fmtRange(total, lang)} DA</strong>
        </p>
      )}
      {perHa && <p className="muted small">{t("estimator.hint")}</p>}
    </div>
  );
}
