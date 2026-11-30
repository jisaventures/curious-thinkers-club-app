import assert from "node:assert/strict";
import test from "node:test";
import { firstNameFromShopAccount, pickFirstName } from "./name.ts";

test("accents and a full name become a first name", () => {
  assert.deepEqual(pickFirstName({ firstName: "Élodie Marie" }), { name: "Elodie", source: "profile" });
  assert.deepEqual(pickFirstName({ displayName: "Sam Patel" }), { name: "Sam", source: "displayName" });
});

test("an email is not a first name", () => {
  assert.deepEqual(pickFirstName({ displayName: "sam@example.com", firstName: "" }), { name: null, source: "none" });
});

test("an empty shop name is none", () => {
  assert.deepEqual(pickFirstName({ firstName: "", displayName: "", defaultAddress: { firstName: "  " } }), { name: null, source: "none" });
});

test("Friend is not a real name, even as a fallback word", () => {
  assert.deepEqual(pickFirstName({ firstName: "Friend", displayName: "Friend" }), { name: null, source: "none" });
  assert.equal(firstNameFromShopAccount("Friend"), null);
  assert.equal(firstNameFromShopAccount("friend"), null);
});

test("a checkout address name is used when the account first name is empty", () => {
  assert.deepEqual(pickFirstName({ firstName: "", defaultAddress: { firstName: "Noah" } }), { name: "Noah", source: "defaultAddress" });
});

test("an order billing address supplies the name when the profile is empty", () => {
  assert.deepEqual(
    pickFirstName({
      firstName: "",
      displayName: "josh@example.com",
      orders: [{ billingAddress: { firstName: "Josh" }, shippingAddress: { firstName: "Alex" } }],
    }),
    { name: "Josh", source: "orderBilling" },
  );
});

test("a stored real name still reads as a first name", () => {
  assert.equal(firstNameFromShopAccount("Sam"), "Sam");
});
