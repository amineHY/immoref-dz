import { useEffect, useMemo, useRef, useState } from "react";
import { search, type SearchHit, type SearchIndex } from "../lib/search";
import type { T } from "./Filters";

interface Props {
  index: SearchIndex;
  wilayaName: (code: string) => string;
  t: T;
  onPick: (hit: SearchHit) => void;
  /** Mobile : la barre est repliée derrière une loupe ; le raccourci / doit la déployer. */
  onRequestOpen?: () => void;
}

export function SearchBox({ index, wilayaName, t, onPick, onRequestOpen }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => search(index, q), [index, q]);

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
        aria-activedescendant={open && hits[active] ? `hit-${active}` : undefined}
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
            setActive((a) => Math.min(hits.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && hits[active]) {
            choose(hits[active]);
          } else if (e.key === "Escape") {
            setQ("");
            setOpen(false);
            input.current?.blur();
          }
        }}
      />
      {open && q.trim() !== "" && (
        <ul id="search-list" role="listbox" className="search-list" data-testid="search-list">
          {hits.length === 0 && <li className="muted empty">{t("search.empty")}</li>}
          {hits.map((h, i) => (
            <li
              key={`${h.kind}-${h.id}`}
              id={`hit-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(h);
              }}
              onMouseEnter={() => setActive(i)}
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
