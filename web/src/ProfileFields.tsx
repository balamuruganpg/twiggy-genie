import { useState } from "react";
import type { City, Diet } from "./api.js";
import { dishPicture } from "./dish-picture.js";

/** `means` is the rule the server uses, in plain words. */
const DIETS: { id: Diet; label: string; dish: string; means: string }[] = [
  { id: "veg", label: "Veg", dish: "Paneer Butter Masala", means: "Vegetarian dishes only, no egg." },
  { id: "jain", label: "Jain", dish: "Millet Khichdi", means: "Vegetarian dishes that are also marked Jain-friendly." },
  { id: "eggetarian", label: "Egg", dish: "Egg Biryani", means: "Vegetarian dishes and dishes with egg." },
  { id: "nonveg", label: "Non-veg", dish: "Butter Chicken", means: "Every dish, with or without meat." },
];
const ALLERGENS = [
  ["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["gluten", "Gluten"],
  ["egg", "Egg"], ["soy", "Soy"], ["shellfish", "Shellfish"],
] as const;
const CITY_NAMES: City[] = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export interface Profile { diet: Diet; allergens: string[]; city: City; budget: number | null }
export const NEW_PROFILE: Profile = { diet: "veg", allergens: [], city: "Bengaluru", budget: null };
interface Props { value: Profile; set(change: Partial<Profile>): void }

/** Diet, allergies, city and budget in one short form, for guests and sign-up. */
export function ProfileFields({ value, onChange }: { value: Profile; onChange(value: Profile): void }) {
  const set = (change: Partial<Profile>) => onChange({ ...value, ...change });
  return (
    <>
      <fieldset>
        <legend>Diet</legend>
        <div className="choices">
          {DIETS.map(({ id, label }) => (
            <label key={id}>
              <input type="radio" name="diet" checked={value.diet === id} onChange={() => set({ diet: id })} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Allergies</legend>
        <Allergies value={value} set={set} />
      </fieldset>
      <div className="pair">
        <label className="field">City<CityChoice value={value} set={set} /></label>
        <label className="field">Budget per order, ₹<BudgetInput value={value} set={set} /></label>
      </div>
    </>
  );
}

/** Each diet as a dish to tap, for the profile page. */
export function DietPlates({ value, set }: Props) {
  return (
    <>
      <div className="diets">
        {DIETS.map(({ id, label, dish }) => (
          <label key={id}>
            <input type="radio" name="diet" checked={value.diet === id} onChange={() => set({ diet: id })} />
            <span><img src={dishPicture(dish)} alt="" />{label}</span>
          </label>
        ))}
      </div>
      <p className="quiet">{DIETS.find(({ id }) => id === value.diet)?.means}</p>
    </>
  );
}

export function Allergies({ value, set }: Props) {
  const known: readonly string[] = ALLERGENS.map(([id]) => id);
  const [other, setOther] = useState(value.allergens.filter((a) => !known.includes(a)).join(", "));
  const chosen = value.allergens.filter((a) => known.includes(a));
  const withOther = (list: string[], text: string) =>
    [...list, ...text.split(",").map((word) => word.trim()).filter(Boolean)];
  return (
    <>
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
    </>
  );
}

export const CityChoice = ({ value, set }: Props) => (
  <select value={value.city} onChange={(e) => set({ city: e.target.value as City })}>
    {CITY_NAMES.map((city) => <option key={city}>{city}</option>)}
  </select>
);

export const BudgetInput = ({ value, set }: Props) => (
  <input
    type="number"
    min={0}
    max={1000000}
    inputMode="numeric"
    placeholder="No limit"
    value={value.budget ?? ""}
    onChange={(e) => set({ budget: e.target.value === "" ? null : Number(e.target.value) })}
  />
);
