import { useEffect, useMemo, useRef, useState } from "react";
import { search, type SearchHit, type SearchIndex } from "../lib/search";
import { parseCoordinates, type Coordinates } from "../lib/coords";
import type { T } from "./Filters";

interface Props {
  index: SearchIndex;
  wilayaName: (code: string) => string;
  t: T;
  onPick: (hit: SearchHit) => void;
  /** Coordonnées GPS collées dans la recherche : à projeter sur la carte. */
  onPickCoords?: (c: Coordinates) => void;
  /** Mobile : la barre est repliée derrière une loupe ; le raccourci / doit la déployer. */
  onRequestOpen?: () => void;
}

export function SearchBox({ index, wilayaName, t, onPick, onPickCoords, onRequestOpen }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => search(index, q), [index, q]);
  const coords = useMemo(() => (onPickCoords ? parseCoordinates(q) : null), [q, onPickCoords]);
  const count = hits.length + (coords ? 1 : 0);

  // Raccourci « / » pour focaliser la recherche
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        onRequestOpen?.();
        // Laisser la barre se déployer (mobile) avant de prendre le focus.
        setTimeout(() => input.current?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onRequestOpen]);

  const choose = (hit: SearchHit) => {
    onPick(hit);
    setQ("");
    setOpen(false);
    input.current?.blur();
  };
  const chooseCoords = () => {
    if (!coords) return;
    onPickCoords?.(coords);
    setQ("");
    setOpen(false);
    input.current?.blur();
  };
  // Ligne 0 = coordonnées (si reconnues), puis les résultats de recherche.
  const chooseActive = () => {
    if (coords && active === 0) chooseCoords();
    else if (hits[active - (coords ? 1 : 0)]) choose(hits[active - (coords ? 1 : 0)]);
  };

  return (
    <div className="search" role="combobox" aria-expanded={open && q !== ""} aria-haspopup="listbox" aria-owns="search-list">
      <input
        ref={input}
        type="search"
        data-testid="search-input"
        value={q}
        placeholder={t("search.placeholder")}
        aria-label={t("search.placeholder")}
        aria-controls="search-list"
        aria-activedescendant={open && count > 0 ? `hit-${active}` : undefined}
        autoComplete="off"
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(count - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && count > 0) {
            chooseActive();
          } else if (e.key === "Escape") {
            setQ("");
            setOpen(false);
            input.current?.blur();
          }
        }}
      />
      {open && q.trim() !== "" && (
        <ul id="search-list" role="listbox" className="search-list" data-testid="search-list">
          {count === 0 && <li className="muted empty">{t("search.empty")}</li>}
          {coords && (
            <li
              id="hit-0"
              role="option"
              aria-selected={active === 0}
              className={active === 0 ? "active" : ""}
              data-testid="coords-hit"
              onMouseDown={(e) => {
                e.preventDefault();
                chooseCoords();
              }}
              onMouseEnter={() => setActive(0)}
            >
              <span>📍 {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}</span>
              <span className="muted small">{t("search.coords")} · {t("search.coordsGo")}</span>
            </li>
          )}
          {hits.map((h, i) => (
            <li
              key={`${h.kind}-${h.id}`}
              id={`hit-${i + (coords ? 1 : 0)}`}
              role="option"
              aria-selected={i + (coords ? 1 : 0) === active}
              className={i + (coords ? 1 : 0) === active ? "active" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(h);
              }}
              onMouseEnter={() => setActive(i + (coords ? 1 : 0))}
            >
              <span>{h.label}</span>
              <span className="muted small">{h.kind === "wilaya" ? t("search.wilaya") : wilayaName(h.wilaya)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
