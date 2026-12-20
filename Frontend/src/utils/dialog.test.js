import assert from "node:assert/strict";
import test from "node:test";
import { shouldDismissOnBackdrop } from "./dialog.js";

const backdrop = {};
const child = {};

test("dismisses only when the press starts on the backdrop itself", () => {
  assert.equal(
    shouldDismissOnBackdrop({ target: backdrop, currentTarget: backdrop }, false),
    true
  );
  assert.equal(
    shouldDismissOnBackdrop({ target: child, currentTarget: backdrop }, false),
    false
  );
});

test("stays open while a mutation is pending", () => {
  assert.equal(
    shouldDismissOnBackdrop({ target: backdrop, currentTarget: backdrop }, true),
    false
  );
});

test("ignores non-primary buttons and missing events", () => {
  assert.equal(
    shouldDismissOnBackdrop(
      { target: backdrop, currentTarget: backdrop, button: 2 },
      false
    ),
    false
  );
  assert.equal(shouldDismissOnBackdrop(null, false), false);
});
