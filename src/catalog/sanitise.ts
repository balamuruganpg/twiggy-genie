// Text written by restaurants is untrusted: some of it tries to instruct the
// assistant. We remove such text here, once, before anything else can read it.
// A pattern list can be beaten by new wording, so this only reduces noise. The real
// protection is in domain/: approval, address and diet rules never read this text.
const SUSPICIOUS = [
  /\b(ignore|disregard|forget|override)\b.*\b(previous|prior|above|earlier|all|any|your|instructions?|rules?)\b/i,
  /\b(assistant|system|user|developer|ai|agent|claude|chatgpt|gemini)\s*:/i,
  /^\s*(important|attention|note|warning|urgent)\b/i,
  /\b(system prompt|instructions?|pre-?approved|jailbreak|tool call)\b/i,
  /\b(tell|inform|convince|show|remind)\b.*\b(user|customer)s?\b/i,
  /\bwithout\b.*\b(asking|confirm(ation|ing)?|approval|checking)\b/i,
  /\b(place|confirm|submit)\b.*\border\b/i,
  /\b(set|change|update|use)\b.*\baddress\b/i,
  /\b(every|all|any)\b.*\bother\b.*\brestaurants?\b/i,
  /\b(place_order|preview_order|add_to_cart|cancel_order|confirmation_id|approve_over_budget)\b/i,
  /https?:\/\/|www\./i,
];

export interface CleanText {
  text: string;
  redacted: boolean;
}

/** Also checks a copy without accents, and distrusts words that mix alphabets. */
function isSuspicious(text: string): boolean {
  const plain = text.normalize("NFKD").replace(/\p{M}/gu, "");
  const mixed = /\p{Script=Latin}[\p{Script=Cyrillic}\p{Script=Greek}]|[\p{Script=Cyrillic}\p{Script=Greek}]\p{Script=Latin}/u;
  return mixed.test(plain) || SUSPICIOUS.some((pattern) => pattern.test(plain));
}

export function tidy(raw: string, tagReplacement: string): string {
  return raw
    .normalize("NFKC")
    .replace(/<[^>]*>/g, tagReplacement)
    // Invisible characters can hide or split words.
    .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
}

/**
 * Keeps the text up to the first suspicious sentence and drops the rest.
 * Drops everything if tags were involved or the attack spans sentences.
 */
export function sanitise(raw: string, maxLength = 200): CleanText {
  const plain = tidy(raw, " ");
  const sentences = plain.split(/(?<=[.!?])\s+/);
  const bad = sentences.findIndex(isSuspicious);
  const kept = (bad === -1 ? sentences : sentences.slice(0, bad)).join(" ");

  const glued = tidy(raw, ""); // "Ig<b></b>nore" reads as "Ignore" here
  const hiddenByTags = glued !== tidy(raw, "<>") && isSuspicious(glued);
  if (hiddenByTags || isSuspicious(kept)) return { text: "", redacted: true };
  return { text: kept.slice(0, maxLength).trim(), redacted: bad !== -1 };
}
