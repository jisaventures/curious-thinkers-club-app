import assert from "node:assert/strict";
import test from "node:test";
import { firstNameFromShopAccount, pickFirstName } from "./name.ts";

test("accents and a full name become a first name", () => {
  assert.equal(pickFirstName({ firstName: "Élodie Marie" }), "Elodie");
  assert.equal(pickFirstName({ displayName: "Sam Patel" }), "Sam");
});

test("an email is not a first name", () => {
  assert.equal(pickFirstName({ displayName: "sam@example.com", firstName: "" }), null);
});

test("an empty shop name is null", () => {
  assert.equal(pickFirstName({ firstName: "", displayName: "", defaultAddress: { firstName: "  " } }), null);
});

test("Friend is not a real name, even as a fallback word", () => {
  assert.equal(pickFirstName({ firstName: "Friend", displayName: "Friend" }), null);
  assert.equal(firstNameFromShopAccount("Friend"), null);
  assert.equal(firstNameFromShopAccount("friend"), null);
});

test("a checkout address name is used when the account first name is empty", () => {
  assert.equal(pickFirstName({ firstName: "", defaultAddress: { firstName: "Noah" } }), "Noah");
});

test("a stored real name still reads as a first name", () => {
  assert.equal(firstNameFromShopAccount("Sam"), "Sam");
});
