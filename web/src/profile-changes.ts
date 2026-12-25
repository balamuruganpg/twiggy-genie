import type { Account } from "./api.js";

export interface Place { lat: number; lng: number }
const text = (value: string | null) => value?.trim() || null;
const sorted = (list: string[]) => [...list].sort().join("|");

/** What the server should store after an edit, or null if nothing changed. */
export function changesIn(edited: Account, saved: Account, place: Place | null) {
  const { diet, allergens, city, budget } = edited;
  const name = text(edited.name), address_line = text(edited.address_line);
  const moved = city !== saved.city || address_line !== saved.address_line || place !== null;
  const isSame = !moved && name === saved.name && diet === saved.diet && budget === saved.budget
    && sorted(allergens) === sorted(saved.allergens);
  // The server forgets the old location when the address changes, so send it only then.
  return isSame ? null : { name, diet, allergens, budget, ...(moved && { city, address_line, ...place }) };
}
