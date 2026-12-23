import { useCallback, useEffect, useRef, useState } from "react";

/** Interactions qui comptent comme « usage » : tap, clic, clavier, molette, toucher — carte comprise. */
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/**
 * Éléments d'interface qui s'effacent après `delay` ms sans aucune interaction.
 *
 * - Toute interaction n'importe où dans la page (y compris sur la carte) relance
 *   le compte à rebours tant que les éléments sont visibles.
 * - Tant que `busy` est vrai (menu, recherche, feuille ou modale ouverts), rien
 *   ne s'efface ; le compte à rebours repart quand `busy` redevient faux.
 * - `hide()` efface tout de suite (pan/zoom de la carte), `show()` fait
 *   réapparaître et relance le délai, `poke()` relance le délai pour un
 *   changement qui ne passe pas par le DOM (Précédent du navigateur, géolocalisation).
 * - Sans `enabled` (desktop), rien ne s'efface jamais.
 */
export function useIdleHide(enabled: boolean, busy: boolean, delay = 7000) {
  const [visible, setVisible] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const arm = useCallback(() => {
    clearTimeout(timer.current);
    if (!enabled || busyRef.current) return;
    timer.current = setTimeout(() => setVisible(false), delay);
  }, [enabled, delay]);

  const show = useCallback(() => {
    setVisible(true);
    arm();
  }, [arm]);
  const hide = useCallback(() => {
    if (!enabled || busyRef.current) return;
    clearTimeout(timer.current);
    setVisible(false);
  }, [enabled]);
  const poke = useCallback(() => {
    if (visibleRef.current) arm();
  }, [arm]);

  useEffect(() => {
    if (visible) arm();
    else clearTimeout(timer.current);
    return () => clearTimeout(timer.current);
  }, [visible, busy, arm]);

  useEffect(() => {
    if (!enabled) {
      setVisible(true);
      return;
    }
    const opts = { capture: true, passive: true } as const;
    for (const type of ACTIVITY_EVENTS) document.addEventListener(type, poke, opts);
    return () => {
      for (const type of ACTIVITY_EVENTS) document.removeEventListener(type, poke, opts);
    };
  }, [enabled, poke]);

  return { visible, show, hide, poke };
}
