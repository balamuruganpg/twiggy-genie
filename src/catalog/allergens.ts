// The seven allergens the dataset records.
export const KNOWN_ALLERGENS = [
  "gluten", "dairy", "peanut", "tree_nut", "soy", "egg", "shellfish",
] as const;
type Known = (typeof KNOWN_ALLERGENS)[number];

/** Stores each key the way `words` returns text, so Hindi spellings match as well. */
function byWords<T extends string>(table: Record<string, readonly T[]>) {
  return Object.fromEntries(Object.entries(table).map(([key, value]) => [words(key).join(" "), value]));
}

const SYNONYMS = byWords<Known>({
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"], atta: ["gluten"],
  rava: ["gluten"], sooji: ["gluten"], suji: ["gluten"], semolina: ["gluten"],
  barley: ["gluten"], rye: ["gluten"], celiac: ["gluten"], coeliac: ["gluten"],
  गेहूं: ["gluten"], गेहूँ: ["gluten"], मैदा: ["gluten"], आटा: ["gluten"], सूजी: ["gluten"],
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], paneer: ["dairy"],
  ghee: ["dairy"], butter: ["dairy"], cheese: ["dairy"], cream: ["dairy"],
  curd: ["dairy"], dahi: ["dairy"], yogurt: ["dairy"], yoghurt: ["dairy"],
  khoya: ["dairy"], mawa: ["dairy"], casein: ["dairy"], whey: ["dairy"],
  khoa: ["dairy"], malai: ["dairy"], chenna: ["dairy"], chhena: ["dairy"], doodh: ["dairy"],
  makhan: ["dairy"], buttermilk: ["dairy"], lassi: ["dairy"], raita: ["dairy"],
  दूध: ["dairy"], पनीर: ["dairy"], घी: ["dairy"], दही: ["dairy"], मक्खन: ["dairy"], मलाई: ["dairy"],
  peanut: ["peanut"], groundnut: ["peanut"], moongphali: ["peanut"], mungfali: ["peanut"],
  moongfali: ["peanut"], mungphali: ["peanut"], मूंगफली: ["peanut"], मूँगफली: ["peanut"],
  cashew: ["tree_nut"], kaju: ["tree_nut"], almond: ["tree_nut"], badam: ["tree_nut"],
  pista: ["tree_nut"], pistachio: ["tree_nut"], walnut: ["tree_nut"], akhrot: ["tree_nut"],
  hazelnut: ["tree_nut"], pecan: ["tree_nut"], macadamia: ["tree_nut"],
  treenut: ["tree_nut"], cashewnut: ["tree_nut"], dryfruit: ["tree_nut"], mewa: ["tree_nut"],
  काजू: ["tree_nut"], बादाम: ["tree_nut"], पिस्ता: ["tree_nut"], अखरोट: ["tree_nut"], मेवा: ["tree_nut"], मेवे: ["tree_nut"],
  // Just "nuts" is ambiguous, so it covers both kinds.
  nut: ["peanut", "tree_nut"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], tofu: ["soy"],
  soyabean: ["soy"], सोया: ["soy"], सोयाबीन: ["soy"],
  egg: ["egg"], anda: ["egg"], mayonnaise: ["egg"], mayo: ["egg"],
  अंडा: ["egg"], अंडे: ["egg"], अण्डा: ["egg"], अण्डे: ["egg"],
  shellfish: ["shellfish"], crustacean: ["shellfish"], prawn: ["shellfish"],
  shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"], jhinga: ["shellfish"],
  mollusc: ["shellfish"], mollusk: ["shellfish"], oyster: ["shellfish"], mussel: ["shellfish"],
  clam: ["shellfish"], squid: ["shellfish"], scallop: ["shellfish"],
  झींगा: ["shellfish"], झींगे: ["shellfish"], केकड़ा: ["shellfish"],
});

// Two-word phrases, and words that also cover something the dataset does not record.
// Never add a phrase that hides an allergen its words would give. "Peanut butter" is
// deliberately absent: it counts as peanut and dairy, because "peanuts - butter" is a list.
const PHRASES = byWords<string>({
  "tree nut": ["tree_nut"],
  "dry fruit": ["tree_nut"],
  "dried fruit": ["tree_nut"],
  "ground nut": ["peanut"],
  "soy bean": ["soy"],
  "soya bean": ["soy"],
  "shell fish": ["shellfish"],
  "sea food": ["shellfish", "fish"],
  seafood: ["shellfish", "fish"],
});

// Words people wrap around an allergen. Any other unknown word is kept.
const FILLER = new Set(
  ("a an any the i im am is are my me to of in from with without and or plus no not none nil na n " +
    "nothing free avoid may might can contain containing include trace allergy allergic allergen " +
    "intolerance intolerant sensitive severe mild product food item please और या से एलर्जी").split(" "),
);

/** Lower-case words with a plural "s" removed: "Tree-Nuts" gives ["tree", "nut"]. */
export function words(text: string): string[] {
  // Latin accents are removed; marks in other scripts, such as Hindi vowels, are kept.
  const plain = text
    .normalize("NFKD")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFKC");
  return (plain.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map((w) =>
    w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w,
  );
}

/** Reads left to right, preferring two-word phrases, and keeps what it cannot place. */
function classify(tokens: string[]): { found: string[]; unknown: string[] } {
  const found: string[] = [];
  const unknown: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const pair = `${token} ${tokens[i + 1] ?? ""}`;
    if (Object.hasOwn(PHRASES, pair)) {
      found.push(...PHRASES[pair]!);
      i++; // the phrase used the next word too
    } else if (Object.hasOwn(PHRASES, token)) {
      found.push(...PHRASES[token]!);
    } else if (Object.hasOwn(SYNONYMS, token)) {
      found.push(...SYNONYMS[token]!);
    } else if (!FILLER.has(token)) {
      unknown.push(token);
    }
  }
  return { found, unknown };
}

// Anything that separates list items, so a phrase cannot span two of them.
const SEPARATORS = /[^\p{L}\p{M}\p{N}\p{Cf}\p{Zs}\p{Pd}\t_'’]+|\b(?:and|or|plus|with)\b/iu;

/**
 * Turns free text into allergen names. "groundnuts" becomes "peanut".
 * Words we do not recognise, such as "sesame", are kept, never dropped:
 * they are matched against dish names and reported as unverified.
 */
export function parseAllergens(input: readonly string[]): string[] {
  const all = input.flatMap((raw) => raw.normalize("NFKC").split(SEPARATORS)).map((part) => classify(words(part)));
  return [...new Set(all.flatMap(({ found, unknown }) => [...found, ...unknown]))];
}

export function isKnownAllergen(name: string): boolean {
  return (KNOWN_ALLERGENS as readonly string[]).includes(name);
}

/** Allergens a dish name gives away, such as "Paneer Tikka" for dairy. */
export function allergensInName(name: string): string[] {
  return [...new Set(classify(words(name)).found)].filter(isKnownAllergen);
}
