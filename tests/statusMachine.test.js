import test from "node:test";
import assert from "node:assert/strict";
import {
  canTransition,
  canRejectOffer,
  SERVICE_STATUSES,
  STATUS_TRANSITIONS,
  ENGINEER_JOB_STATUSES,
} from "../src/modules/service-management/services/statusMachine.js";

test("intake transitions follow the documented state machine", () => {
  assert.equal(canTransition("submitted", "under_review"), true);
  assert.equal(canTransition("under_review", "assigned"), true);
  assert.equal(canTransition("submitted", "completed"), false);
  assert.equal(canTransition("completed", "under_review"), false);
});

test("engineer job transitions are terminal-safe", () => {
  assert.equal(canTransition("assigned", "accepted"), true);
  assert.equal(canTransition("accepted", "on_the_way"), true);
  assert.equal(canTransition("work_in_progress", "completed"), true);
  assert.equal(canTransition("completed", "work_in_progress"), false);
  for (const status of ["completed", "unable_to_complete", "rejected", "cancelled"]) {
    assert.deepEqual(STATUS_TRANSITIONS[status], [], `${status} must be terminal`);
  }
});

test("offer rejection is only legal from the assigned state", () => {
  assert.equal(canRejectOffer("assigned"), true);
  assert.equal(canRejectOffer("accepted"), false);
  assert.equal(canRejectOffer("on_the_way"), false);
  assert.equal(canRejectOffer(undefined), false);
});

test("every engineer job status is a supported service status", () => {
  for (const status of ENGINEER_JOB_STATUSES) {
    assert.ok(SERVICE_STATUSES.includes(status), `${status} missing from SERVICE_STATUSES`);
  }
});
