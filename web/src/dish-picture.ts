/// <reference types="vite/client" />
// One drawing for each kind of dish. "Paneer Biryani (Large)" uses food/paneer_biryani.webp.
const files = import.meta.glob<string>("./food/*.webp", { eager: true, query: "?url", import: "default" });

export const pictureName = (dish: string) =>
  dish.replace(/ \([^)]*\)/g, "").trim().toLowerCase().replace(/[^a-z]+/g, "_");

/** A dish we have no drawing for gets a covered plate, never the picture of other food. */
export const dishPicture = (dish: string): string =>
  files[`./food/${pictureName(dish)}.webp`] ?? files["./food/covered_plate.webp"]!;
