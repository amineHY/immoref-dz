import type { T } from "./Filters";

interface Props {
  wilayaName: string | null;
  communeName: string | null;
  t: T;
  onRoot: () => void;
  onWilaya: () => void;
}

/** Fil d'Ariane : Algérie › wilaya › commune — chaque niveau ramène à la vue correspondante. */
export function Breadcrumb({ wilayaName, communeName, t, onRoot, onWilaya }: Props) {
  const crumbs: { label: string; onClick?: () => void }[] = [
    { label: t("crumb.root"), onClick: wilayaName ? onRoot : undefined },
  ];
  if (wilayaName) crumbs.push({ label: wilayaName, onClick: communeName ? onWilaya : undefined });
  if (communeName) crumbs.push({ label: communeName });
  return (
    <nav className="breadcrumb" aria-label={t("crumb.label")} data-testid="breadcrumb">
      <ol>
        {crumbs.map((c, i) => (
          <li key={i} aria-current={i === crumbs.length - 1 ? "page" : undefined}>
            {c.onClick ? (
              <button type="button" className="link" onClick={c.onClick}>
                {c.label}
              </button>
            ) : (
              <span>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
