import { test } from "node:test";
import assert from "node:assert/strict";
import { foreignName } from "./language.js";

test("a script none of the device's languages uses is foreign; Latin never is", () => {
  for (const name of ["游戏盒子", "ゲーム", "게임", "Игры", "ألعاب", "משחקים", "เกม", "Παιχνίδια", "खेल"]) assert.equal(foreignName(name, "", ["en-US"]), true, name);
  for (const name of ["Game Box", "Éditeur", "Spiele 2", "🎮"]) assert.equal(foreignName(name, "", ["en-US"]), false, name);
});

test("a language of the device makes its script readable, whatever its region", () => {
  assert.equal(foreignName("游戏盒子", "", ["en-US", "zh-Hans-CN"]), false);
  assert.equal(foreignName("ゲーム", "", ["ja-JP"]), false);
  assert.equal(foreignName("ゲーム", "", ["zh-TW"]), true);
  assert.equal(foreignName("Игры", "", ["UK"]), false);
});

test("a script typed in the search is not foreign", () => {
  assert.equal(foreignName("游戏盒子", "游戏", ["en"]), false);
  assert.equal(foreignName("游戏盒子", "game", ["en"]), true);
});
