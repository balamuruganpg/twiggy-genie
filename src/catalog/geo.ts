import { CITIES, type City } from "../constants.js";

export interface Point {
  lat: number;
  lng: number;
}

// Used when a user has a city but no exact address, as eval users do.
export const CITY_CENTRES: Record<City, Point> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  "new delhi": "Delhi",
  madras: "Chennai",
};

export function parseCity(input: string): City | null {
  const key = input.trim().toLowerCase();
  if (Object.hasOwn(CITY_ALIASES, key)) return CITY_ALIASES[key]!;
  return CITIES.find((c) => c.toLowerCase() === key) ?? null;
}

const EARTH_RADIUS_KM = 6371;
const ROAD_FACTOR = 1.3; // roads are longer than a straight line
const SPEED_KMH = 20; // city traffic

/** Straight-line distance over the globe (haversine formula). */
export function distanceKm(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Whole minutes, rounded up so the promise is not too optimistic. */
export function travelMinutes(from: Point, to: Point): number {
  return Math.max(1, Math.ceil(((distanceKm(from, to) * ROAD_FACTOR) / SPEED_KMH) * 60));
}

export interface Destination extends Point {
  approximate: boolean; // true when we only know the city
}

export function destinationOf(user: {
  city: City;
  lat: number | null;
  lng: number | null;
}): Destination {
  if (user.lat !== null && user.lng !== null) {
    return { lat: user.lat, lng: user.lng, approximate: false };
  }
  return { ...CITY_CENTRES[user.city], approximate: true };
}
