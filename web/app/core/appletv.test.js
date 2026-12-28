import { test } from "node:test";
import assert from "node:assert/strict";
import { appleTv, tvCode } from "./appletv.js";

test("an Apple TV's code is 6 digits", () => {
  assert.equal(tvCode("123 456"), "123456");
  for (const no of ["1234", "1234567", "12345a", "", null]) assert.equal(tvCode(no), null, String(no));
});

test("pairing asks for the code when the TV shows it", async () => {
  const sent = [];
  const native = {
    call: async (method, params, emit) => {
      sent.push([method, params]);
      if (method === "appletv.pair") emit({ step: "code" });
      return method === "appletv.code" ? { ok: true } : { id: "tv" };
    },
  };
  const tv = appleTv(native);
  let asked = 0;
  assert.deepEqual(await tv.pair("tv", () => asked++), { id: "tv" });
  assert.equal(asked, 1);
  assert.equal(await tv.code("123456"), true);
  assert.deepEqual(sent, [["appletv.pair", { id: "tv" }], ["appletv.code", { code: "123456" }]]);
});

test("install reports its steps", async () => {
  const steps = [];
  const native = { call: async (_m, _p, emit) => { emit({ step: "upload", done: 0.5 }); emit({ step: "install", done: 1 }); return { ok: true }; } };
  await appleTv(native).install("tv", "/a.ipa", (s, d) => steps.push([s, d]));
  assert.deepEqual(steps, [["upload", 0.5], ["install", 1]]);
});
