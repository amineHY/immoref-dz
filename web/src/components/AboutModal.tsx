import { useEffect, useRef } from "react";
import type { Meta } from "../lib/types";
import type { T } from "./Filters";

interface Props {
  meta: Meta;
  t: T;
  onClose: () => void;
}

export function AboutModal({ meta, t, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose} data-testid="about-backdrop">
      <div
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        data-testid="about"
      >
        <header className="detail-head">
          <h2 id="about-title">{t("about.title")}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("panel.close")}>
            ✕
          </button>
        </header>
        <h3>{t("about.what.h")}</h3>
        <p>{t("about.what.p")}</p>
        <h3>{t("about.use.h")}</h3>
        <p>{t("about.use.p")}</p>
        <h3>{t("about.read.h")}</h3>
        <p>{t("about.read.p")}</p>
        <p className="warn">{t("about.p2")}</p>
        <p>{t("about.p3")}</p>
        <p>{t("about.p4")}</p>
        <p>{t("about.p5")}</p>
        <p className="muted small">
          {t("about.source")} : {meta.source} · {meta.generated}
        </p>
        <p>
          <a href="https://github.com/amineHY/immoref-dz" target="_blank" rel="noreferrer">
            {t("about.contrib")} ↗
          </a>
        </p>
      </div>
    </div>
  );
}
