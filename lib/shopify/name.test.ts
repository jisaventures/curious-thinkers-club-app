import assert from "node:assert/strict";
import test from "node:test";
import { applyAccountProfile, firstNameFromShopAccount, nameSavePlan, pickFirstName, welcomeFirstName } from "./name.ts";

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

test("Friend is overwritten by the Shopify profile name on the signed-in account", () => {
  const plan = nameSavePlan({ pickedName: "Josh", pickedSource: "profile", storedDisplayName: "Friend", adult: false });
  assert.deepEqual(plan, { writeName: true, name: "Josh" });
  assert.equal(welcomeFirstName("Friend", "Josh"), "Josh");
  assert.equal(welcomeFirstName("Sam", "Josh"), "Sam");
  assert.equal(firstNameFromShopAccount("Josh") === null, false);
});

test("a profile save updates the signed-in account and moves the current customer gid", () => {
  const rows = applyAccountProfile(
    [
      { id: "signed-in", display_name: "Friend", shopify_customer_id: "gid://shopify/Customer/old" },
      { id: "other", display_name: "Pat", shopify_customer_id: "gid://shopify/Customer/new" },
    ],
    "signed-in",
    { name: "Josh", source: "profile", customerGid: "gid://shopify/Customer/new" },
    false,
  );
  const signedIn = rows.find((row) => row.id === "signed-in");
  const other = rows.find((row) => row.id === "other");
  assert.equal(signedIn?.display_name, "Josh");
  assert.equal(signedIn?.shopify_customer_id, "gid://shopify/Customer/new");
  assert.equal(other?.shopify_customer_id, null);
  assert.equal(firstNameFromShopAccount(signedIn?.display_name) === null, false);
  assert.equal(welcomeFirstName(signedIn?.display_name, "Josh"), "Josh");
});
