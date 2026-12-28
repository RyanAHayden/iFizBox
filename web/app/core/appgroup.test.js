// B778: a LiveContainer signed with a free Apple ID gets its App Group (core/appgroup.js), against a fake developer
// portal that, as Apple's, puts a group in a profile only once it is registered and assigned to that App ID.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runSetup, otherProfiles } from "./freeroute.js";
import { addAppProfile, addExtensionProfiles } from "../signing/freeappid.js";
import { encodePlist } from "./gsa.js";
import { parsePlist } from "./signing.js";
import { groupFixPlan } from "./groupfix.js";

const TEAM = "AB12CD34EF";
const UDID = "00008130-0011223344556677";
const GROUP = `group.com.SideStore.SideStore.${TEAM}`;
const LC = `com.kdt.livecontainer.${TEAM}`;
const APP_GROUPS = "com.apple.security.application-groups";

function fakePortal({ appIds = [], groups = [], fail = null } = {}) {
  const log = [];
  const assigned = new Map(); // appIdId -> group IDs
  const byId = (id) => appIds.find((a) => a.appIdId === id);
  return {
    log, groups,
    async listDevices() { return [{ deviceNumber: UDID }]; },
    async listCerts() { return [{ serialNumber: "01", status: "Issued" }]; },
    async listAppIds() { return { appIds: appIds.map((a) => ({ ...a, features: { ...a.features } })) }; },
    async addAppId(t, identifier) {
      const a = { appIdId: `ID${appIds.length + 1}`, identifier, features: {} };
      appIds.push(a);
      return { ...a };
    },
    async listAppGroups() { log.push("listAppGroups"); if (fail) throw fail; return groups.map((g) => ({ ...g })); },
    async addAppGroup(t, identifier) {
      log.push(`addAppGroup ${identifier}`);
      const g = { applicationGroup: `G${groups.length + 1}`, identifier };
      groups.push(g);
      return g;
    },
    async enableAppGroups(t, appIdId) { log.push(`enableAppGroups ${byId(appIdId).identifier}`); byId(appIdId).features.APG3427HIY = true; },
    async assignAppGroup(t, appIdId, groupIds) {
      assert.equal(byId(appIdId).features.APG3427HIY, true, "Apple refuses a group on an App ID without the feature");
      log.push(`assignAppGroup ${byId(appIdId).identifier}`);
      assigned.set(appIdId, groupIds);
    },
    async downloadProfile(t, appIdId) {
      const mine = (assigned.get(appIdId) ?? []).map((id) => groups.find((g) => g.applicationGroup === id).identifier);
      const profile = { Name: "iOS Team Provisioning Profile", TeamIdentifier: [TEAM], ExpirationDate: new Date("2026-11-26T00:00:00Z"),
        ProvisionedDevices: [UDID], Entitlements: { "application-identifier": `${TEAM}.${byId(appIdId).identifier}`,
          "get-task-allow": true, ...(mine.length ? { [APP_GROUPS]: mine } : {}) } };
      return { encodedProfile: new TextEncoder().encode(`junk${encodePlist(profile)}junk`) };
    },
  };
}

const groupsOf = (data) => {
  const text = new TextDecoder().decode(data);
  return parsePlist(text.slice(text.indexOf("<?xml"), text.indexOf("</plist>") + 8)).Entitlements[APP_GROUPS] ?? [];
};
const saved = { teamId: TEAM, serial: "01", p12: Uint8Array.of(1), password: "p" };
const setup = (portal, bundleId) => runSetup({ portal, teamId: TEAM, phone: { udid: UDID }, saved, bundleId });
const shell = () => {
  const profiles = [];
  return { profiles, async call(method, args) { if (method === "signing.addProfile") profiles.push(Uint8Array.from(atob(args.profile), (c) => c.charCodeAt(0))); return {}; } };
};

test("B778: setup gives LiveContainer's App ID the App Group, registered once", async () => {
  const portal = fakePortal();
  const r = await setup(portal, "com.kdt.livecontainer");
  assert.deepEqual(groupsOf(r.profile.data), [GROUP]);
  await setup(portal, "com.kdt.livecontainer");
  assert.equal(portal.groups.length, 1);
  assert.equal(portal.log.filter((l) => l.startsWith("enableAppGroups")).length, 1);
});

test("B778: an install on the phone gives LiveContainer and its extensions the group", async () => {
  const portal = fakePortal({ groups: [{ applicationGroup: "G9", identifier: GROUP }] });
  const native = shell();
  await addAppProfile({ native, portal, teamId: TEAM, bundleId: "com.kdt.livecontainer" });
  await addExtensionProfiles({ native, portal, teamId: TEAM, extensions: [{ identifier: `${LC}.LiveProcess` }, { identifier: `${LC}.ShareExtension` }] });
  assert.deepEqual(native.profiles.map(groupsOf), [[GROUP], [GROUP], [GROUP]]);
  assert.equal(portal.log.some((l) => l.startsWith("addAppGroup")), false, "the team's group is reused");
});

test("B778: a renewal's profiles for LiveContainer's App IDs have the group, an App ID made before it too", async () => {
  const portal = fakePortal({ appIds: [{ appIdId: "A", identifier: LC, features: {} }, { appIdId: "B", identifier: `${LC}.LiveProcess`, features: {} }] });
  const got = await otherProfiles({ portal, teamId: TEAM, appId: "com.ryha.ifizbox",
    apps: [{ appId: `${TEAM}.${LC}`, extensionAppIds: [`${TEAM}.${LC}.LiveProcess`] }] });
  assert.deepEqual(got.map(groupsOf), [[GROUP], [GROUP]]);
});

test("B778: other apps get no group; a refused group still gives the profile; an ended session stops", async () => {
  const portal = fakePortal();
  const r = await setup(portal, "com.example.app");
  assert.deepEqual(groupsOf(r.profile.data), []);
  assert.deepEqual(portal.log, []);
  const refused = await setup(fakePortal({ fail: new Error("no groups today") }), "com.kdt.livecontainer");
  assert.deepEqual(groupsOf(refused.profile.data), []);
  await assert.rejects(setup(fakePortal({ fail: Object.assign(new Error("gone"), { kind: "session" }) }), "com.kdt.livecontainer"), /gone/);
});

test("B778: the group fix leaves a store's team group alone: nothing is copied out of it", () => {
  const original = { [APP_GROUPS]: ["group.com.SideStore.SideStore", "group.com.rileytestut.AltStore"] };
  const plan = groupFixPlan(original, { [APP_GROUPS]: [GROUP] });
  assert.deepEqual(plan, { groups: original[APP_GROUPS], target: "", keychain: false });
});
