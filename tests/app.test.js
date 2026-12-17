import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

test("health endpoint answers without touching MongoDB", async (t) => {
  const server = createApp().listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once("listening", resolve));

  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(
    (({ status, service }) => ({ status, service }))(await response.json()),
    { status: "ok", service: "rayviq-backend" },
  );
});

test("unknown paths return a structured 404 problem", async (t) => {
  const server = createApp().listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once("listening", resolve));

  const { port } = server.address();
  /* Use a non-/api path so the DB middleware is not invoked in this smoke test. */
  const response = await fetch(`http://127.0.0.1:${port}/does-not-exist`);
  assert.equal(response.status, 404);
  const body = await response.json();
  assert.equal(body.status, 404);
  assert.ok(body.type.includes("rayviq.example/problems"));
});
