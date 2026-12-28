// B778: LiveContainer's App Group on a free Apple ID. LiveContainer keeps what its extensions share (the guest apps its
// share sheet lists, the signing certificate Multitask's LiveProcess reads) in the group SideStore or AltStore
// registers, group.com.SideStore.SideStore.<TEAMID>, and finds it by that name. A free team's profile has no group
// until one is registered, the App ID gets the App Groups feature and the group is assigned to it (as SideStore does).
//
//   await downloadFreeProfile({ portal, teamId, appId, log })  the App ID's provisioningProfile, its group assigned
//       first when the App ID is LiveContainer's or one of its extensions' (appId: listAppIds' or addAppId's)
// SPDX-License-Identifier: GPL-3.0-or-later
export const LIVECONTAINER_ID = "com.kdt.livecontainer"; // here, not in freeroute.js, which imports this file

const SIDESTORE_GROUP = "group.com.SideStore.SideStore";
const ALTSTORE_GROUP = "group.com.rileytestut.AltStore";

async function assignStoreGroup({ portal, teamId, appId }) {
  const groups = await portal.listAppGroups(teamId);
  const named = (name) => groups.find((g) => String(g.identifier).toLowerCase() === `${name}.${teamId}`.toLowerCase());
  const side = named(SIDESTORE_GROUP) ?? await portal.addAppGroup(teamId, `${SIDESTORE_GROUP}.${teamId}`, "SideStore");
  if (!appId.features?.APG3427HIY) await portal.enableAppGroups(teamId, appId.appIdId);
  // one AltStore made stays assigned: a LiveContainer it installed keeps its apps there
  const ids = [side, named(ALTSTORE_GROUP)].filter(Boolean).map((g) => g.applicationGroup);
  await portal.assignAppGroup(teamId, appId.appIdId, ids);
}

// A group Apple refuses is logged and the profile downloaded without it (LiveContainer still installs and runs apps);
// an ended session stops.
export async function downloadFreeProfile({ portal, teamId, appId, log = (line) => console.warn(line) }) {
  if (String(appId?.identifier ?? "").startsWith(`${LIVECONTAINER_ID}.`)) {
    try {
      await assignStoreGroup({ portal, teamId, appId });
    } catch (e) {
      if (e?.kind === "session") throw e;
      log(`No App Group for ${appId.identifier}: ${e?.message ?? e}`);
    }
  }
  return (await portal.downloadProfile(teamId, appId.appIdId));
}
