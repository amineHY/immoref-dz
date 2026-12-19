/** Rampe séquentielle : abordable (vert) -> cher (rouge). */
export const RAMP = ["#1fb58f", "#7ed957", "#f7d84a", "#f59e42", "#e0344f"] as const;
export const NO_DATA_COLOR = { dark: "#2a3447", light: "#dde3ee" } as const;

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** t ∈ [0,1] -> couleur hexadécimale interpolée linéairement dans la rampe. */
export function rampColor(t: number): string {
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - i;
  const a = hexToRgb(RAMP[i]);
  const b = hexToRgb(RAMP[i + 1]);
  const c = a.map((v, k) => Math.round(v + (b[k] - v) * f));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export interface Scale {
  /** rang percentile (0..1) d'une valeur */
  t(value: number): number;
  color(value: number): string;
  /** valeurs aux quantiles 0, 25, 50, 75, 100 % — utilisées par la légende */
  ticks: number[];
  min: number;
  max: number;
}

/**
 * Échelle par rang (fonction de répartition empirique) : robuste aux valeurs extrêmes,
 * chaque couleur représente la même part des lieux affichés.
 */
export function buildScale(values: number[]): Scale | null {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return null;
  const lower = (v: number) => {
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const upper = (v: number) => {
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] <= v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const t = (v: number) => (n === 1 ? 0.5 : (((lower(v) + upper(v) - 1) / 2) / (n - 1)));
  const at = (q: number) => sorted[Math.min(n - 1, Math.round(q * (n - 1)))];
  return {
    t,
    color: (v) => rampColor(t(v)),
    ticks: [0, 0.25, 0.5, 0.75, 1].map(at),
    min: sorted[0],
    max: sorted[n - 1],
  };
}
