import type { Lang, Range } from "./types";

const LOCALES: Record<Lang, string> = { fr: "fr-FR", en: "en-GB", ar: "ar-DZ-u-nu-latn" };

export function fmtNumber(n: number, lang: Lang = "fr"): string {
  return new Intl.NumberFormat(LOCALES[lang], { maximumFractionDigits: 0 }).format(Math.round(n));
}

/** 1 250 000 -> « 1,25 M » ; 45 000 -> « 45 k » ; 850 -> « 850 ». */
export function fmtCompact(n: number, lang: Lang = "fr"): string {
  const abs = Math.abs(n);
  const f = (v: number, digits: number) =>
    new Intl.NumberFormat(LOCALES[lang], { maximumFractionDigits: digits }).format(v);
  if (abs >= 1e9) return `${f(n / 1e9, 2)} Md`;
  if (abs >= 1e6) return `${f(n / 1e6, 2)} M`;
  if (abs >= 1e4) return `${f(n / 1e3, 0)} k`;
  if (abs >= 1e3) return `${f(n / 1e3, 1)} k`;
  return f(n, 0);
}

export function fmtRange(r: Range, lang: Lang = "fr", compact = false): string {
  const f = (v: number) => (compact ? fmtCompact(v, lang) : fmtNumber(v, lang));
  if (r.lo == null && r.hi == null) return "—";
  if (r.lo == null) return `≤ ${f(r.hi as number)}`;
  if (r.hi == null) return `≥ ${f(r.lo)}`;
  return r.lo === r.hi ? f(r.lo) : `${f(r.lo)} – ${f(r.hi)}`;
}

export function fmtPct(p: number | null, lang: Lang = "fr"): string {
  if (p == null || !Number.isFinite(p)) return "—";
  const v = Math.round(p);
  const sign = v > 0 ? "+" : v < 0 ? "−" : "";
  return `${sign}${new Intl.NumberFormat(LOCALES[lang]).format(Math.abs(v))} %`;
}

/** Normalisation pour la recherche : minuscules, sans accents ni ponctuation. */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
