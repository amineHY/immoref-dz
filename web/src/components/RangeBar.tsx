import { fmtRange } from "../lib/format";
import type { Lang, Range } from "../lib/types";

interface Props {
  range: Range;
  /** valeur correspondant à 100 % de la piste */
  max: number;
  lang: Lang;
  label?: string;
}

/** Barre de fourchette : le segment va de la tranche basse à la tranche haute. */
export function RangeBar({ range, max, lang, label }: Props) {
  const { lo, hi } = range;
  const has = lo != null || hi != null;
  const a = has && max > 0 ? ((lo ?? hi ?? 0) / max) * 100 : 0;
  const b = has && max > 0 ? ((hi ?? lo ?? 0) / max) * 100 : 0;
  const left = Math.min(a, b);
  const width = Math.max(1.5, Math.abs(b - a));
  return (
    <div className="rangebar" data-testid="rangebar">
      {label && <span className="rb-label">{label}</span>}
      <div className="rb-track" aria-hidden="true">
        {has && <div className="rb-fill" style={{ insetInlineStart: `${left}%`, width: `${width}%` }} />}
      </div>
      <span className="rb-value">{fmtRange(range, lang, true)}</span>
    </div>
  );
}
