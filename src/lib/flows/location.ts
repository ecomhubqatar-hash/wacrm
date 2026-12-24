/**
 * Read a map position out of what people paste: "25.2854, 51.5310" or a
 * full Google Maps address. Short links (maps.app.goo.gl) carry no
 * position, so they give null.
 */
export function readCoordinates(text: string): { latitude: string; longitude: string } | null {
  const n = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
  let input = text.trim();
  try {
    input = decodeURIComponent(input);
  } catch {
    // Not encoded: use it as it is.
  }
  const patterns = [
    // The pin itself comes before the map's centre ("@…").
    new RegExp(`!3d${n}!4d${n}`),
    new RegExp(String.raw`[?&](?:q|query|ll|destination)=(?:loc:)?${n},\s*${n}`),
    new RegExp(String.raw`@${n},${n}`),
    new RegExp(String.raw`^${n}\s*[,; ]\s*${n}$`),
  ];
  for (const pattern of patterns) {
    const hit = pattern.exec(input);
    if (hit && isValidCoordinates(hit[1], hit[2])) {
      return { latitude: hit[1], longitude: hit[2] };
    }
  }
  return null;
}

export function isValidCoordinates(latitude: unknown, longitude: unknown): boolean {
  const lat = String(latitude ?? "").trim();
  const lng = String(longitude ?? "").trim();
  if (!lat || !lng) return false;
  return Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180;
}
