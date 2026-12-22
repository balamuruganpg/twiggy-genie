// Decides in code, not in the AI, whether a message is a plain yes or no. Only
// whole messages count: "yes but make it two" is an edit, not an approval.

const YES = new Set([
  "yes", "y", "yes please", "yeah", "yep", "yup", "ok", "okay", "sure", "confirm", "confirmed",
  "i confirm", "go ahead", "yes go ahead", "place it", "yes place it", "place order",
  "place the order", "yes place the order", "order it", "yes order it",
  "haan", "han", "haan ji", "ji haan", "theek hai", "thik hai", "haan kar do", "order kar do",
  "हाँ", "हां", "जी हाँ", "जी हां", "ठीक है",
]);
const NO = new Set([
  "no", "n", "nope", "no thanks", "no thank you", "cancel", "stop", "dont", "do not", "not now",
  "nahi", "nahin", "mat karo", "नहीं", "नही",
]);

/** Lower case, without punctuation or emoji. Hindi vowel signs are kept. */
const plain = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

export function readAnswer(text: string): "yes" | "no" | null {
  // A question such as "ok?" asks for something; it does not agree to anything.
  if (/[?？]/.test(text)) return null;
  const answer = plain(text);
  return YES.has(answer) ? "yes" : NO.has(answer) ? "no" : null;
}
