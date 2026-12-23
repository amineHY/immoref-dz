/**
 * Valeurs mémorisées dans localStorage, avec repli en mémoire pour la durée
 * de la page quand le stockage est indisponible (navigation privée stricte,
 * cookies bloqués, quota dépassé) : un choix fait une fois n'est pas redemandé
 * à chaque tap.
 */
const memory = new Map<string, string>();

export function readStored(key: string): string | null {
  try {
    const v = localStorage.getItem(key);
    if (v !== null) return v;
  } catch {
    /* stockage indisponible : repli mémoire */
  }
  return memory.get(key) ?? null;
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    memory.delete(key);
  } catch {
    /* stockage indisponible : la valeur reste en mémoire pour la session */
    memory.set(key, value);
  }
}
