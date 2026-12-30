// B603: an app's repo that only came from the source's repo or a release is a guess: a repo that just hosts an
// AltStore source and its IPAs holds no code. Ask GitHub before Source Code says "Public on GitHub".
import { appGithub, appNamesGithub } from "./previews.js";
import { readGithubRepo } from "./github.js";

// True when appGithub found its repo only from the source's repo or an IPA's release, not an explicit field.
export const appGithubIsGuess = (app) => Boolean(appGithub(app)) && !appNamesGithub(app);

// Does the repo hold code? GitHub gives a repo with no code language null. A failed read, or an answer without the
// field (a proxy answer kept from before trimRepo passed it on), keeps the guess (true).
export async function appCodeIsPublic(backend, gh) {
  if (!gh) return false;
  try {
    const { info } = await readGithubRepo(backend, { user: gh.owner ?? gh.user, repo: gh.repo });
    return info.language !== null;
  } catch { return true; }
}
