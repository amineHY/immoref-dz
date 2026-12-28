export interface Coordinates {
  lat: number;
  lng: number;
  /** true quand l'ordre longitude, latitude a été reconnu et corrigé (cas algérien non ambigu). */
  swapped: boolean;
}

const NUM = String.raw`[+-]?\d+(?:[.,]\d+)?`;

function num(s: string): number {
  return Number(s.replace(",", "."));
}

function valid(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Ordre inversé « longitude, latitude » : on ne corrige que si c'est non ambigu
 * pour l'Algérie (latitude 18,9–37,2 ; longitude −8,7–12), par ex. « 3.06, 36.75 ».
 */
function finish(a: number, b: number): Coordinates | null {
  if (a >= -8.7 && a <= 12 && b >= 18.9 && b <= 37.2 && !(a >= 18.9 && a <= 37.2)) {
    return { lat: b, lng: a, swapped: true };
  }
  return valid(a, b) ? { lat: a, lng: b, swapped: false } : null;
}

function pair(a: string, b: string): Coordinates | null {
  return finish(num(a), num(b));
}

/** Degrés-minutes-secondes : 36°45'14"N 3°03'32"E (secondes et décimales optionnelles). */
function parseDms(s: string): Coordinates | null {
  const re = /(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+(?:[.,]\d+)?)\s*['′]\s*)?(?:(\d+(?:[.,]\d+)?)\s*["″]\s*)?([NSEW])/gi;
  const parts = [...s.matchAll(re)];
  if (parts.length !== 2) return null;
  const value = (m: RegExpMatchArray) => {
    const v = num(m[1]) + (m[2] ? num(m[2]) / 60 : 0) + (m[3] ? num(m[3]) / 3600 : 0);
    return /[SW]/i.test(m[4]) ? -v : v;
  };
  const latPart = parts.find((m) => /[NS]/i.test(m[4]));
  const lngPart = parts.find((m) => /[EW]/i.test(m[4]));
  if (!latPart || !lngPart) return null;
  const lat = value(latPart);
  const lng = value(lngPart);
  return valid(lat, lng) ? { lat, lng, swapped: false } : null;
}

/**
 * Lit des coordonnées GPS collées par l'utilisateur, dans les formats courants :
 * « 36.75, 3.06 », « 36,75 ; 3,06 », « 36.75 3.06 », « lat=36.75&lng=3.06 »,
 * degrés-minutes-secondes, et liens Google Maps (/@lat,lng, ?q=lat,lng,
 * !3dlat!4dlng…). Renvoie null si rien de fiable n'est reconnu.
 * Les liens raccourcis (maps.app.goo.gl) ne contiennent pas les coordonnées :
 * ils ne sont pas résolus (pas d'appel réseau).
 */
export function parseCoordinates(raw: string): Coordinates | null {
  let s = raw.trim();
  if (!s) return null;
  try {
    s = decodeURIComponent(s);
  } catch {
    /* texte déjà décodé ou % isolé : on garde tel quel */
  }

  const dms = parseDms(s);
  if (dms) return dms;

  // Lien Google Maps, forme « place » : ...!3d36.75!4d3.06...
  let m = s.match(new RegExp(String.raw`!3d(${NUM})!4d(${NUM})`));
  if (m) return pair(m[1], m[2]);

  // Paramètres nommés : lat=…&lng/lon/long=… (ou l'inverse), q/query/ll/center=lat,lng
  const latM = s.match(new RegExp(String.raw`(?:^|[?&;\s])lat(?:itude)?\s*[:=]\s*(${NUM})`, "i"));
  const lngM = s.match(new RegExp(String.raw`(?:^|[?&;\s])(?:lng|lon|long|longitude)\s*[:=]\s*(${NUM})`, "i"));
  if (latM && lngM) return pair(latM[1], lngM[1]);
  m = s.match(new RegExp(String.raw`(?:^|[?&])(?:q|query|ll|center|destination)\s*=\s*(${NUM})\s*[,;]\s*(${NUM})`, "i"));
  if (m) return pair(m[1], m[2]);

  // Lien Google Maps, forme « @lat,lng,zoom »
  m = s.match(new RegExp(String.raw`@(${NUM})\s*,\s*(${NUM})`));
  if (m) return pair(m[1], m[2]);

  // Texte libre : deux nombres, séparés par virgule, point-virgule ou espace.
  // Virgule décimale française : « 36,75 ; 3,06 » ou « 36,75, 3,06 » (4 morceaux).
  const cleaned = s.replace(/^[(\[]|[)\]]$/g, "").trim();
  const tokens = cleaned.split(/[\s;]+/).filter(Boolean);
  if (tokens.length === 2) {
    const a = tokens[0].replace(/,$/, "");
    const b = tokens[1];
    if (new RegExp(`^${NUM}$`).test(a) && new RegExp(`^${NUM}$`).test(b)) return pair(a, b);
  }
  const commaParts = cleaned.split(",").map((p) => p.trim());
  if (commaParts.length === 2 && commaParts.every((p) => new RegExp(`^${NUM}$`).test(p))) {
    return pair(commaParts[0], commaParts[1]);
  }
  if (commaParts.length === 4 && commaParts.every((p) => /^\d+$/.test(p))) {
    return pair(`${commaParts[0]},${commaParts[1]}`, `${commaParts[2]},${commaParts[3]}`);
  }
  return null;
}
