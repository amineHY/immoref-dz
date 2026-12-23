import type { ReactNode } from "react";
import type { T } from "./Filters";

interface Props {
  /** Réduite à l'en-tête (nom, fourchette) pendant qu'on manipule la carte. */
  peek: boolean;
  t: T;
  onToggle: () => void;
  children: ReactNode;
}

/**
 * Fiche du lieu en carte du bas (mobile, onglet Carte) : elle s'affiche au
 * tap sur la carte au-dessus de la feuille filtres fermée, sans couvrir toute
 * la carte. Comme les widgets du haut, elle s'efface en partie quand on
 * manipule la carte ; la poignée (ou un tap sur la fiche réduite) la rouvre.
 */
export function PlaceCard({ peek, t, onToggle, children }: Props) {
  return (
    <div
      className={`place-card${peek ? " peek" : ""}`}
      data-testid="place-card"
      data-state={peek ? "peek" : "open"}
      onClick={peek ? onToggle : undefined}
    >
      <button
        type="button"
        className="place-card-handle"
        aria-expanded={!peek}
        aria-label={peek ? t("place.expand") : t("place.collapse")}
        data-testid="place-card-toggle"
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
      >
        <span className="sheet-grip" aria-hidden="true" />
      </button>
      <div className="place-card-body">{children}</div>
    </div>
  );
}
