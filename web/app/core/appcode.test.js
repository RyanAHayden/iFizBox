// B603: Source Code says "Public on GitHub" only when the app's repo holds code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appStanza } from "./altstore.js";
import { parseIpaSource } from "./sources/ipa.js";
import { appGithub } from "./previews.js";
import { appGithubIsGuess, appCodeIsPublic } from "./appcode.js";
import { trimRepo } from "../../../worker/src/github.js";

const url = "https://raw.githubusercontent.com/yodaluca23/Fusion-AltStore/refs/heads/main/source.json";
const stanza = (app) => appStanza(parseIpaSource("altstore", { name: "Fusion Source", apps: [app] }).apps[0], { url, name: "Fusion Source" }).ipa;
const fusion = stanza({ bundleIdentifier: "f", name: "Fusion",
  versions: [{ version: "1", downloadURL: "https://github.com/yodaluca23/Fusion-AltStore/releases/download/v1/Fusion.ipa" }] });
const backendOf = (info) => ({ text: async (u) => (/releases/.test(u) ? "[]" : JSON.stringify(info)) });

test("a Fusion-like app's repo is a guess, and a repo with no language holds no code", async () => {
  assert.deepEqual(appGithub(fusion), { owner: "yodaluca23", repo: "Fusion-AltStore" });
  assert.equal(appGithubIsGuess(fusion), true);
  assert.equal(await appCodeIsPublic(backendOf({ language: null, size: 20 }), appGithub(fusion)), false);
  assert.equal(await appCodeIsPublic(backendOf({ language: "Swift" }), { owner: "claration", repo: "Feather" }), true);
});

test("the site's proxy answer still says whether the repo holds code", async () => {
  const gh = (repo) => ({ owner: "dev", repo });
  assert.equal(await appCodeIsPublic(backendOf(trimRepo({ language: "Swift" })), gh("Code")), true);
  assert.equal(await appCodeIsPublic(backendOf(trimRepo({ language: null })), gh("Releases")), false);
  // An answer without the field says nothing: the guess is kept.
  assert.equal(await appCodeIsPublic(backendOf({ name: "Old" }), gh("Old")), true);
});

test("an explicit code or website field is trusted, not a guess", () => {
  const app = stanza({ bundleIdentifier: "g", name: "G", sourceURL: "https://github.com/dev/G", versions: [{ version: "1", downloadURL: "https://cdn.dev/g.ipa" }] });
  assert.deepEqual(appGithub(app), { owner: "dev", repo: "G" });
  assert.equal(appGithubIsGuess(app), false);
});
