import { useState } from "react";
import type { City, Diet } from "./api.js";

const DIETS: [Diet, string][] = [
  ["veg", "Veg"], ["jain", "Jain"], ["eggetarian", "Egg"], ["nonveg", "Non-veg"],
];
const ALLERGENS = [
  ["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["gluten", "Gluten"],
  ["egg", "Egg"], ["soy", "Soy"], ["shellfish", "Shellfish"],
] as const;
const CITY_NAMES: City[] = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export interface Profile { diet: Diet; allergens: string[]; city: City; budget: number | null }
export const NEW_PROFILE: Profile = { diet: "veg", allergens: [], city: "Bengaluru", budget: null };

/** Diet, allergies, city and budget: the same for guests, sign-up and the profile page. */
export function ProfileFields({ value, onChange }: { value: Profile; onChange(value: Profile): void }) {
  const known: readonly string[] = ALLERGENS.map(([id]) => id);
  const [other, setOther] = useState(value.allergens.filter((a) => !known.includes(a)).join(", "));
  const set = (change: Partial<Profile>) => onChange({ ...value, ...change });
  const chosen = value.allergens.filter((a) => known.includes(a));
  const withOther = (list: string[], text: string) =>
    [...list, ...text.split(",").map((word) => word.trim()).filter(Boolean)];

  return (
    <>
      <fieldset>
        <legend>Diet</legend>
        <div className="choices">
          {DIETS.map(([id, label]) => (
            <label key={id}>
              <input type="radio" name="diet" checked={value.diet === id} onChange={() => set({ diet: id })} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Allergies</legend>
        <div className="choices">
          {ALLERGENS.map(([id, label]) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={chosen.includes(id)}
                onChange={(e) =>
                  set({ allergens: withOther(e.target.checked ? [...chosen, id] : chosen.filter((a) => a !== id), other) })
                }
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <label className="field">
          Anything else
          <input
            value={other}
            maxLength={100}
            placeholder="sesame, mustard"
            onChange={(e) => {
              setOther(e.target.value);
              set({ allergens: withOther(chosen, e.target.value) });
            }}
          />
        </label>
      </fieldset>
      <div className="pair">
        <label className="field">
          City
          <select value={value.city} onChange={(e) => set({ city: e.target.value as City })}>
            {CITY_NAMES.map((city) => <option key={city}>{city}</option>)}
          </select>
        </label>
        <label className="field">
          Budget per order, ₹
          <input
            type="number"
            min={0}
            max={1000000}
            inputMode="numeric"
            placeholder="No limit"
            value={value.budget ?? ""}
            onChange={(e) => set({ budget: e.target.value === "" ? null : Number(e.target.value) })}
          />
        </label>
      </div>
    </>
  );
}
