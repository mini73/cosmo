import assert from "node:assert/strict";
import test from "node:test";
import {dismissDialog} from "../../app/static/motion.mjs";

function fixture(duration) {
  const dialog = Object.assign(new EventTarget(), {
    open: true, dataset: {}, ownerDocument: new EventTarget(),
    close() { this.open = false; this.calls++; this.dispatchEvent(new Event("close")); }, calls: 0
  });
  let expired, delay;
  const options = {
    duration,
    schedule(fn, ms) { expired = fn; delay = ms; return 1; },
    cancel() { expired = null; }
  };
  return {dialog, dismiss: () => dismissDialog(dialog, options), expire: () => expired?.(), delay: () => delay};
}

test("D03 only the dialog's opacity completes dismissal, repeated input closes once", () => {
  const {dialog, dismiss, expire} = fixture(200);
  dismiss(); dismiss();
  assert.ok(dialog.open);
  for (const [propertyName, pseudoElement] of [["transform",""], ["opacity","::backdrop"]]) {
    dialog.dispatchEvent(Object.assign(new Event("transitionend"), {propertyName,pseudoElement}));
    assert.ok(dialog.open);
  }
  dialog.dispatchEvent(Object.assign(new Event("transitionend"), {propertyName:"opacity",pseudoElement:""}));
  expire(); assert.equal(dialog.calls, 1); assert.equal(dialog.dataset.closing, undefined);
});

test("D03 zero duration closes synchronously, a missing signal releases the modal within 900ms", () => {
  const zero = fixture(0); zero.dismiss(); assert.equal(zero.dialog.open,false);
  const missed = fixture(200); missed.dismiss();
  assert.ok(missed.delay()>0 && missed.delay()<=900); missed.expire();
  assert.equal(missed.dialog.open,false); assert.equal(missed.dialog.dataset.closing,undefined);
});

test("D03 switching tabs during dismissal removes the pending input block", () => {
  const {dialog,dismiss,expire}=fixture(200); dismiss();
  dialog.ownerDocument.hidden=true;
  dialog.ownerDocument.dispatchEvent(new Event("visibilitychange"));
  expire(); assert.equal(dialog.calls,1); assert.equal(dialog.dataset.closing,undefined);
});
