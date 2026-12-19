import type { Row } from "./view";

function esc(v: string | number): string {
  const s = String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV (UTF-8, séparateur « ; » pour Excel FR) de la vue courante. */
export function rowsToCsv(rows: Row[], wilayaName: (code: string) => string, unit: string): string {
  const head = ["wilaya", "lieu", `tranche_basse_${unit}`, `tranche_haute_${unit}`, `valeur_${unit}`];
  const lines = rows.map((r) =>
    [wilayaName(r.wilaya), r.label, r.range.lo ?? "", r.range.hi ?? "", Math.round(r.value)].map(esc).join(";"),
  );
  return "\ufeff" + [head.join(";"), ...lines].join("\n") + "\n";
}

export function downloadText(filename: string, text: string, mime = "text/csv;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
