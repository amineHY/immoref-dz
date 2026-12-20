import type { T } from "./Filters";

interface Props {
  t: T;
  onClose: () => void;
  onHow: () => void;
}

/** Carte d'accueil première visite : dit en trois lignes ce que fait le site.
 *  Fermée une fois, elle ne réapparaît pas (localStorage, géré par App). */
export function IntroCard({ t, onClose, onHow }: Props) {
  return (
    <section className="intro-card" aria-label={t("intro.title")} data-testid="intro">
      <button type="button" className="icon-btn intro-close" onClick={onClose} aria-label={t("intro.close")}>
        ✕
      </button>
      <h2>{t("intro.title")}</h2>
      <p>{t("intro.body")}</p>
      <div className="intro-actions">
        <button type="button" className="btn intro-explore" onClick={onClose} data-testid="intro-explore">
          {t("intro.explore")}
        </button>
        <button type="button" className="btn ghost intro-how" onClick={onHow} data-testid="intro-how">
          {t("intro.how")}
        </button>
      </div>
    </section>
  );
}
