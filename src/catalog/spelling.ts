// Common other spellings of the dishes we sell, so "biriyani" finds the biryani.
// A fixed list and not a guess by similarity: a guess could turn one dish into another.
import { words } from "./allergens.js";

const TYPED_AS: Record<string, string> = {
  biryani: "biriyani briyani biriani biryaani bryani",
  dosa: "dossa dosai dhosa thosai",
  idli: "idly iddli",
  sambar: "sambhar sambaar",
  vada: "vadai wada",
  paneer: "panner panir paner",
  puri: "poori",
  pav: "paav",
  khichdi: "khichri kichdi kichadi",
  chole: "chhole choley",
  bhature: "bhatura bhatoora",
  paratha: "parantha",
  tikka: "tika",
  makhani: "makhni",
  manchurian: "manchuria manchurean",
  noodles: "noodels nudels",
  chilli: "chili chilly",
  schezwan: "szechuan szechwan sichuan",
  chicken: "chiken chikken",
  gulab: "gulaab",
  jamun: "jamoon",
  brownie: "browny",
};

/** From what people type to the word on the menus, both as `words` returns them. */
export const SPELLINGS = new Map(
  Object.entries(TYPED_AS).flatMap(([real, typed]) => words(typed).map((t) => [t, words(real)[0]!] as const)),
);

/** For searches only. Allergies have their own list, which must never guess. */
export const searchWords = (query: string): string[] => words(query).map((w) => SPELLINGS.get(w) ?? w);
