import type { Aggregates, AmenityStats, CommuneRecord, Dataset, Meta } from "./types";

export function buildDataset(
  meta: Meta,
  communes: Record<string, CommuneRecord>,
  aggregates: Aggregates,
): Dataset {
  const wilayaByCode = new Map(meta.wilayas.map((w) => [w.code, w]));
  const communeIdsByWilaya = new Map<string, string[]>();
  for (const [id, c] of Object.entries(communes)) {
    const list = communeIdsByWilaya.get(c.w);
    if (list) list.push(id);
    else communeIdsByWilaya.set(c.w, [id]);
  }
  return { meta, communes, aggregates, wilayaByCode, communeIdsByWilaya };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function loadDataset(base = import.meta.env.BASE_URL): Promise<Dataset> {
  const root = `${base}data/`;
  const [meta, prices, aggregates] = await Promise.all([
    getJson<Meta>(`${root}meta.json`),
    getJson<{ communes: Record<string, CommuneRecord> }>(`${root}prices.json`),
    getJson<Aggregates>(`${root}aggregates.json`),
  ]);
  return buildDataset(meta, prices.communes, aggregates);
}

export function seriesIndex(ds: Dataset, nature: string, type: string): number | null {
  const n = ds.meta.natures.find((x) => x.id === nature);
  const t = n?.types.find((x) => x.id === type);
  return t ? t.series : null;
}

export function unitOf(ds: Dataset, nature: string): string {
  return ds.meta.natures.find((x) => x.id === nature)?.unit ?? "DA/m²";
}

/** Statistiques d'équipements (OpenStreetMap) : facultatives, le site fonctionne sans. */
export async function loadAmenityStats(base = import.meta.env.BASE_URL): Promise<AmenityStats | null> {
  try {
    const stats = await getJson<AmenityStats>(`${base}data/amenities_stats.json`);
    return stats?.total && stats.wilayas && stats.communes ? stats : null;
  } catch {
    return null;
  }
}
