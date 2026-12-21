// The seven allergens the dataset records.
export const KNOWN_ALLERGENS = [
  "gluten", "dairy", "peanut", "tree_nut", "soy", "egg", "shellfish",
] as const;
type Known = (typeof KNOWN_ALLERGENS)[number];

// Every key is lower case and singular, which is how `words` returns text.
const SYNONYMS: Record<string, readonly Known[]> = {
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"], atta: ["gluten"],
  rava: ["gluten"], sooji: ["gluten"], suji: ["gluten"], semolina: ["gluten"],
  barley: ["gluten"], rye: ["gluten"], celiac: ["gluten"], coeliac: ["gluten"],
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], paneer: ["dairy"],
  ghee: ["dairy"], butter: ["dairy"], cheese: ["dairy"], cream: ["dairy"],
  curd: ["dairy"], dahi: ["dairy"], yogurt: ["dairy"], yoghurt: ["dairy"],
  khoya: ["dairy"], mawa: ["dairy"], casein: ["dairy"], whey: ["dairy"],
  peanut: ["peanut"], groundnut: ["peanut"], moongphali: ["peanut"], mungfali: ["peanut"],
  cashew: ["tree_nut"], kaju: ["tree_nut"], almond: ["tree_nut"], badam: ["tree_nut"],
  pista: ["tree_nut"], pistachio: ["tree_nut"], walnut: ["tree_nut"], akhrot: ["tree_nut"],
  hazelnut: ["tree_nut"], pecan: ["tree_nut"], macadamia: ["tree_nut"],
  // Just "nuts" is ambiguous, so it covers both kinds.
  nut: ["peanut", "tree_nut"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], tofu: ["soy"],
  egg: ["egg"], anda: ["egg"], mayonnaise: ["egg"], mayo: ["egg"],
  shellfish: ["shellfish"], crustacean: ["shellfish"], prawn: ["shellfish"],
  shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"], jhinga: ["shellfish"],
};

// Phrases whose single words would mean something else.
const PHRASES: Record<string, readonly string[]> = {
  "tree nut": ["tree_nut"],
  "ground nut": ["peanut"],
  "peanut butter": ["peanut"],
  "sea food": ["shellfish", "fish"],
  seafood: ["shellfish", "fish"],
};

const NOT_AN_ALLERGEN = new Set(["", "none", "no", "nil", "na", "n a", "nothing"]);

/** Lower-case words with a plural "s" removed: "Tree-Nuts" gives ["tree", "nut"]. */
export function words(text: string): string[] {
  return (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((w) =>
    w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w,
  );
}

function knownIn(tokens: string[]): Known[] {
  const phrase = tokens.join(" ");
  if (/\btree nut\b/.test(phrase)) {
    return ["tree_nut", ...knownIn(phrase.replace(/\btree nut\b/g, "").split(" "))];
  }
  return tokens.flatMap((t) => (Object.hasOwn(SYNONYMS, t) ? SYNONYMS[t]! : []));
}

/**
 * Turns free text into allergen names. "groundnuts" becomes "peanut".
 * An allergen the dataset does not record, such as "sesame", is kept as typed.
 */
export function parseAllergens(input: readonly string[]): string[] {
  const found = input.flatMap((raw) =>
    raw.split(/[,;/&]|\band\b/i).flatMap((part): readonly string[] => {
      const tokens = words(part);
      const phrase = tokens.join(" ");
      if (NOT_AN_ALLERGEN.has(phrase)) return [];
      if (Object.hasOwn(PHRASES, phrase)) return PHRASES[phrase]!;
      const known = knownIn(tokens);
      return known.length > 0 ? known : [phrase];
    }),
  );
  return [...new Set(found)];
}

export function isKnownAllergen(name: string): boolean {
  return (KNOWN_ALLERGENS as readonly string[]).includes(name);
}

/** Allergens a dish name gives away, such as "Paneer Tikka" for dairy. */
export function allergensInName(name: string): string[] {
  return [...new Set(knownIn(words(name)))];
}
