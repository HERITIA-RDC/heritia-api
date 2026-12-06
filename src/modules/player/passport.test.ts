import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CULTURAL_PASSPORT_PATTERN,
  formatPassportNumber,
  normalizePassportSearch,
  passportInitials,
} from "./passport.service.js";

test("passport initials use the verified first and last names", () => {
  assert.equal(passportInitials(" Éric ", "Nguyễn"), "EN");
  assert.equal(passportInitials("Jean-Pierre", "D'Arc"), "JD");
  assert.equal(passportInitials("Æva", "Œuvre"), "AO");
  assert.throws(() => passportInitials("9alice", "Martin"), { code: "PASSPORT_IDENTITY_INVALID" });
  assert.throws(() => passportInitials("", "Martin"), { code: "PASSPORT_IDENTITY_INVALID" });
});

test("passport numbers reject zero and malformed identifiers", () => {
  assert.equal(normalizePassportSearch(" en0001-h "), "EN0001-H");
  assert.equal(CULTURAL_PASSPORT_PATTERN.test("EN9999-H"), true);
  assert.equal(CULTURAL_PASSPORT_PATTERN.test("EN0000-H"), false);
  assert.throws(() => normalizePassportSearch("EN0000-H"), { code: "PASSPORT_NUMBER_INVALID" });
  assert.throws(() => normalizePassportSearch("EN10000-H"), { code: "PASSPORT_NUMBER_INVALID" });
});

test("passport numbering preserves four digits through the complete range", () => {
  for (const value of [1, 9, 10, 99, 100, 999, 1000, 9999]) {
    assert.equal(formatPassportNumber("HA", value), `HA${String(value).padStart(4, "0")}-H`);
  }
  assert.throws(() => formatPassportNumber("HA", 0), { code: "PASSPORT_NUMBER_INVALID" });
  assert.throws(() => formatPassportNumber("HA", 10_000), { code: "PASSPORT_NUMBER_INVALID" });
});
