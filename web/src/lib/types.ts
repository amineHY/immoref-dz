export type ZoneId = "all" | "centre_ville" | "residentielle" | "peripherique" | "eloignement";
export type Measure = "lo" | "mid" | "hi";
export type Lang = "fr" | "ar" | "en";
export type Theme = "dark" | "light";
export type Level = "wilaya" | "commune";

/** 8 valeurs : zone × (min, max), dans l'ordre centre-ville, résidentielle, périphérique, éloignement. */
export type Values = (number | null)[];

export interface TypeMeta {
  id: string;
  label: string;
  series: number;
}
export interface NatureMeta {
  id: string;
  label: string;
  unit: string;
  types: TypeMeta[];
}
export interface WilayaMeta {
  code: string;
  name: string;
  nameAr: string;
  bbox: [number, number, number, number];
  period: string | null;
  communesPriced: number;
  communesOnMap: number;
}
export interface Meta {
  generated: string;
  source: string;
  series: string[];
  natures: NatureMeta[];
  zones: { id: string; label: string }[];
  wilayas: WilayaMeta[];
}
export interface CommuneRecord {
  /** nom */
  n: string;
  /** code wilaya */
  w: string;
  /** 1 si un polygone existe sur la carte */
  g: 0 | 1;
  /** séries : index -> 8 valeurs */
  p: Record<string, Values>;
}
/** index de série -> 8 médianes + nombre de communes */
export type Aggregates = Record<string, Record<string, (number | null)[]>>;

export interface Dataset {
  meta: Meta;
  communes: Record<string, CommuneRecord>;
  aggregates: Aggregates;
  wilayaByCode: Map<string, WilayaMeta>;
  communeIdsByWilaya: Map<string, string[]>;
}

export interface Filters {
  nature: string;
  type: string;
  zone: ZoneId;
  measure: Measure;
}

export interface Selection {
  wilaya: string | null;
  commune: string | null;
}

export interface Range {
  lo: number | null;
  hi: number | null;
}

export type BasemapId = "plan" | "relief" | "satellite" | "none";
export type AmenityKind = "sante" | "ecole" | "universite" | "mosquee";
export type AmenityCounts = Partial<Record<AmenityKind, number>>;
export interface AmenityStats {
  generated: string;
  total: AmenityCounts;
  wilayas: Record<string, AmenityCounts>;
  communes: Record<string, AmenityCounts>;
}
