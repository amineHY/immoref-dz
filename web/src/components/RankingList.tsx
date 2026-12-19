import { useState } from "react";
import { fmtRange } from "../lib/format";
import type { Lang } from "../lib/types";
import type { Row } from "../lib/view";
import type { T } from "./Filters";
import { RangeBar } from "./RangeBar";

interface Props {
  title: string;
  rows: Row[];
  unit: string;
  lang: Lang;
  selectedId: string | null;
  t: T;
  onPick: (row: Row) => void;
  onExport: () => void;
  onBack?: () => void;
}

const SHOWN = 10;

export function RankingList({ title, rows, unit, lang, selectedId, t, onPick, onExport, onBack }: Props) {
  const [mode, setMode] = useState<"top" | "bottom" | "all">("top");
  const max = Math.max(0, ...rows.map((r) => r.range.hi ?? r.range.lo ?? 0));
  const shown =
    mode === "top" ? rows.slice(0, SHOWN) : mode === "bottom" ? rows.slice(-SHOWN).reverse() : rows;
  return (
    <section className="card ranking" aria-label={title} data-testid="ranking">
      <header className="ranking-head">
        <h3>{title}</h3>
        <span className="muted small">{unit}</span>
      </header>
      {onBack && (
        <button type="button" className="link" onClick={onBack} data-testid="ranking-back">
          {t("panel.back")}
        </button>
      )}
      <div className="segmented small" role="tablist">
        {(["top", "bottom", "all"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={mode === m ? "on" : ""}
            data-testid={`rank-${m}`}
            onClick={() => setMode(m)}
          >
            {m === "top" ? t("panel.ranking.top") : m === "bottom" ? t("panel.ranking.bottom") : t("panel.ranking.all", { n: rows.length })}
          </button>
        ))}
      </div>
      <ol className="rank-list" data-testid="rank-list">
        {shown.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              className={`rank-row ${selectedId === r.id ? "on" : ""}`}
              onClick={() => onPick(r)}
              title={`${r.label} — ${fmtRange(r.range, lang)} ${unit}`}
            >
              <span className="rank-name">{r.label}</span>
              <RangeBar range={r.range} max={max} lang={lang} />
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="muted">{t("detail.noData")}</li>}
      </ol>
      <button type="button" className="btn ghost" onClick={onExport} data-testid="export-csv">
        ⬇ {t("export.csv")}
      </button>
    </section>
  );
}
