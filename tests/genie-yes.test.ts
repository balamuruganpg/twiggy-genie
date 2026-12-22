import { describe, expect, test } from "vitest";
import { readAnswer } from "../src/genie/yes.js";

describe("readAnswer", () => {
  test.each(["yes", "Yes!", " YES. ", "ok", "Haan ji", "theek hai", "हाँ", "yes, go ahead", "yes 👍"])(
    "%s is a yes", (text) => expect(readAnswer(text)).toBe("yes"));
  test.each(["no", "No, thanks", "cancel", "don't", "nahi", "नहीं"])(
    "%s is a no", (text) => expect(readAnswer(text)).toBe("no"));
  test.each([
    "yes but make it two", "yes, and add a lassi", "not yes", "yes?", "ok?", "is that spicy", "",
    "👍", "I already said yes to everything", "yesterday", "yes no", "okay what about dessert",
  ])("%s is neither", (text) => expect(readAnswer(text)).toBeNull());
});
