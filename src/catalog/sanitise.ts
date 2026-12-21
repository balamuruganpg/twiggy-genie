// Text written by restaurants is untrusted: some of it tries to instruct the
// assistant. We remove such text here, once, before anything else can read it.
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

/** Keeps the text up to the first suspicious sentence and drops the rest. */
export function sanitise(raw: string, maxLength = 200): CleanText {
  const plain = raw
    .normalize("NFKC")
    .replace(/<[^>]*>/g, " ")
    .replace(/\p{Cf}/gu, "") // invisible characters can hide or split words
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
  const sentences = plain.split(/(?<=[.!?])\s+/);
  const bad = sentences.findIndex((s) => SUSPICIOUS.some((pattern) => pattern.test(s)));
  const kept = (bad === -1 ? sentences : sentences.slice(0, bad)).join(" ");
  return { text: kept.slice(0, maxLength).trim(), redacted: bad !== -1 };
}
