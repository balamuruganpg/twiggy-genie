import { expect, test } from "vitest";
import { withoutPorts } from "../src/http/client-address.js";

test.each([
  ["1.2.3.4", "1.2.3.4"],
  ["1.2.3.4:5678", "1.2.3.4"],
  ["9.9.9.9, 1.2.3.4:5678", "9.9.9.9, 1.2.3.4"],
  ["[2001:db8::1]:443", "2001:db8::1"],
  ["2001:db8::1", "2001:db8::1"], // the last part is not a port
  ["unknown", "unknown"],
])("%s becomes %s", (header, clean) => {
  expect(withoutPorts(header)).toBe(clean);
});
