# iFizBox's install server (Cloudflare Worker)

The sideload app signs every app **on the iPhone**; your certificate and key never leave it. iOS still needs a
server for two things, and this Worker is that server:

- **The install manifest.** iOS installs only from an `itms-services` link whose manifest comes over real HTTPS.
  iFizBox serves the signed app itself at `127.0.0.1`; the Worker hands iOS a manifest pointing there.
- **iFizBox's own updates.** iOS closes iFizBox while it installs the new one, and iFizBox's local server closes with
  it, so the signed update waits here for 10 minutes (Cloudflare KV) and installs from here.
- **Apps the website signed in the browser**: the website signs with zsign as WebAssembly in your browser and
  leaves the signed app here for the same 10 minutes, for iOS's install prompt.

Beside those it stores only what you send it for other features: iFizBox Account's encrypted blobs (KV, ciphertext
only), package reviews (the `REVIEWS` D1 database, tokens and addresses hashed) and push devices with the sources
they follow (the `PUSH` D1 database). The tweak index (the `TWEAKS` D1 database) keeps only public facts about public
Tweak Sources' packages, nothing about who asked. The source directory (the `DIRECTORY` D1 database) keeps public facts about app sources, the
links offered with Submit, and reports with addresses only as salted hashes. It logs no request bodies. iFizBox uses `https://sign.ifizbox.com` unless you set your own.

## What it serves

| Path | What it does |
|---|---|
| `/` | the website: `web/app/` as static assets, revalidated on every load |
| `/api/fetch` | the website's fetch proxy (APT repos and AltStore sources don't let a page read them), kept off private addresses: Cloudflare's fetch can't reach private or loopback ones, and literal private hosts and `localhost` are refused up front (a self-hosted `node.mjs` also resolves and checks every host and redirect itself), with time limits and a 64 MB cap on plain fetches (IPAs up to `MAX_UPLOAD_MB`). A GitHub repo's details and releases (a repo added as a source) go through GitHub's API with the server's token, kept 10 minutes |
| `/api/applookup`, `/api/appreviews`, `/api/ipainfo` | App Store details and reviews for an app, and an IPA's `Info.plist` (supported iOS versions) |
| `/sign/status` | tells the sideload app's Settings > Installation & Signing the server answers |
| `/sign/manifest`, `/sign/host/*` | the install manifest iOS needs when the app signs on the phone, and iFizBox's own update held for 10 minutes while iOS replaces the app |
| `/sign/upload`, `/sign/up/*` | an app the website signed in the browser, held for 10 minutes for iOS's install prompt |
| `/repo/` | iFizBox's flat APT repo, served from the latest GitHub release's assets |
| `/repo/source.json` | iFizBox's AltStore source |
| `/apple/*` | the website's App Store Connect calls with your own API key (Apple sends no CORS headers), and the free Apple ID sign-in relay where a deploy turns it on; allow-listed hosts and paths, nothing logged |
| `/api/account/*` | iFizBox Account ([docs/account.md](../docs/account.md)) |
| `/reviews/*` | package reviews (Cloudflare D1) |

## Host your own (free, about a minute)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/RyanAHayden/iFizBox/tree/main/worker)

Or by hand, with Node installed:

```sh
git clone https://github.com/RyanAHayden/iFizBox && cd iFizBox/worker
npx wrangler login
npx wrangler deploy        # makes the KV storage on the first deploy and prints your https://….workers.dev address
```

<img src="../docs/img/crop-signing-server.png" alt="Settings > Installation & Signing > Signing Server" width="300" align="right">

Then in iFizBox: **Settings > Installation & Signing > Signing Server**, paste that address, and **Check Server**.

<br clear="right">

### On your own PC or in Docker

The same code runs on Node 22 (`worker/node.mjs`): the website, `/api/fetch` and `/sign/*`, with held updates in
memory.

```sh
git clone https://github.com/RyanAHayden/iFizBox && cd iFizBox
node worker/node.mjs                       # http://0.0.0.0:8787 (PORT, HOST, HOST_IDS, TTL as below)
# or Docker:
docker build -f worker/Dockerfile -t ifizbox . && docker run -d --restart unless-stopped -p 8787:8787 -v ifizbox-data:/data ifizbox
```

**Reviews** (`/reviews/*`) are kept in a SQLite file through Node's built-in `node:sqlite` (Node 22.5+, nothing to
install): `reviews.db` in the folder you start it from, or `REVIEWS_DB=/path/to/reviews.db` (`REVIEWS_DB=off` keeps
none). The Docker image keeps it at `/data/reviews.db`: the `-v ifizbox-data:/data` volume above keeps it across
updates. `REVIEWS_ADMIN=<a long secret>` lets you delete a review (`DELETE /reviews/<package>/<id>` with
`Authorization: Bearer <secret>`); `REVIEWS_SALT` salts the stored token and address hashes, `REVIEW_DAILY` caps
writes per address a day (40) and `REPORT_HIDE` is the reports that hide a review (3), as on the Worker.

iOS takes the install manifest **only over HTTPS with a trusted certificate**, so put it behind one of:

- **Tailscale** (phone on your tailnet): `tailscale serve --bg 8787` gives `https://<machine>.<tailnet>.ts.net`;
- **Cloudflare Tunnel** (`cloudflared tunnel --url http://localhost:8787`) or **Caddy** with your own domain.

These pass the `Host` header through, which is the address the install links use. `X-Forwarded-Host` is ignored
unless you set `TRUST_PROXY=1` (only behind a proxy that sets it), so a visitor can't point those links elsewhere.

Then put that `https://` address in **Settings > Installation & Signing > Signing Server**.

### Settings (`wrangler.toml`)

- `HOST_IDS`: the bundle IDs it holds signed apps for. `*` (the default) holds any app. `*.ifizbox` limits it to IDs
  ending in `.ifizbox`.
- `TTL`: seconds a held update stays (600), and an app the website signed in the browser.
- `MAX_UPLOAD_MB`: the largest IPA the website signs in the browser (512): it downloads through `/api/fetch?kind=ipa`
  and comes back signed to `/sign/upload`, in 20 MB parts, for `TTL` seconds. `0` turns website signing off here.
- `FETCH_RATE`, `HOST_RATE`, `UPLOAD_RATE`: requests per address a minute to `/api/fetch` (300), `POST /sign/host`
  (10) and `POST /sign/upload` (12: each website install sends 2; its parts aren't counted). More get a 429. With the
  `FETCH_RATE_LIMIT`, `HOST_RATE_LIMIT` and `UPLOAD_RATE_LIMIT` rate-limit bindings (`[[ratelimits]]`) the count holds
  across Cloudflare's isolates and the binding's own `limit` applies; without them each isolate counts in memory, as
  `node.mjs` does. `0` turns that memory count off. `node.mjs` counts the connecting address, or, behind a proxy on
  the same machine (`tailscale serve`, Caddy, `cloudflared`), the last `X-Forwarded-For` entry; a proxy that sends
  none puts every visitor in one count.
- `GITHUB_TOKEN` (optional, a secret: `npx wrangler secret put GITHUB_TOKEN`): a GitHub token with **no permissions**
  (public repositories only). GitHub limits anonymous downloads per address, and a Worker's address is shared with
  other sites, so the website's downloads of IPAs on GitHub releases can get "429". With the token, those retry
  through GitHub's API, limited per token instead. A copy on your own PC doesn't need it (your address is yours).
- `APPLE_RELAY` (off unless `"1"`): the `/apple/<host>/<path>` relay for a free Apple ID sign-in in the browser
  (`src/apple-relay.js`, used by `web/app/core/gsa.js`). It forwards only to gsa.apple.com's sign-in paths,
  developerservices2.apple.com's Xcode API and a few public anisette servers, from this site's own pages, with size
  and time caps, and it never logs or keeps what passes through. Off, `/apple/status` and those paths are a 404, and
  the website hides Use a Free Apple ID; ifizbox.com turns it on (`wrangler.ifizbox.toml`). Self-hosted with `node.mjs`, set `APPLE_RELAY=1` in its environment: it
  forwards the anisette WebSocket (`/apple/<anisette host>/v3/provisioning_session`, only those hosts and that path, over TLS) and
  trusts Apple Root CA (`worker/apple-root-ca.pem`, besides Node's list) for `*.apple.com` only; `APPLE_CA=<file>` swaps that file, `APPLE_CA=off` drops it. Requests to gsa.apple.com ask for a fresh connection (Apple answers a reused one with 5xx): `node.mjs` sends `Connection: close`, but a Cloudflare Worker's runtime drops that header, so on ifizbox.com the relay cannot force one.
  `/apple/api.appstoreconnect.apple.com/v1/{devices,certificates,bundleIds,bundleIdCapabilities,profiles}` is not
  part of it and passes through **even with `APPLE_RELAY` off**: the website's own provisioning profiles with your
  App Store Connect API key (`web/app/core/asc.js`; Apple sends no CORS headers). Only for that host the
  Authorization header (your JWT) goes out and DELETE is allowed (an old profile, before its new one). The caps and
  the same-origin rule apply as above, and nothing is logged or kept.

- **Push notifications** (`src/push.js`, `docs/push.md`): the sideload app's update alerts, sent through Apple's push
  service. They need an **APNs Auth Key** from the Apple Developer team that owns your iFizBox's App ID
  (developer.apple.com > Keys > + > Apple Push Notifications service; an App Store Connect API key can't do it):
  `npx wrangler secret put APNS_KEY` (paste the `AuthKey_<id>.p8` file's text), then `APNS_KEY_ID` and
  `APNS_TEAM_ID`, and `APNS_TOPICS` if your iFizBox runs under another bundle ID than `com.ryha.ifizbox`. The
  devices are kept in the `PUSH` D1 database (made on the first deploy) and checked every 30 minutes (the Cron
  Trigger in `[triggers]`). One run reads a limited number of sources (20, to fit Cloudflare's Free plan), and devices take turns, so with more followed sources each is checked less often. Without the key push stays off on your server, the app's Settings shows no Push switch, and update
  alerts come from the app's own background check. `node.mjs` has no push.

## Source directory

Find Sources lists app sources from `/api/directory.json`, collected by an hourly Cron Trigger (`15 * * * *`, see
`src/directory.js`): about 10 sources are read each run, and new ones are looked for once a day. They come from
[iOS-Hub](https://github.com/CaseyCZ/iOS-Hub)'s source registry (MIT licence, credited here) and from GitHub repos
with the topic `altstore-source` or `sidestore-source`. A source file over 3 MB is not read, so such a source is never
listed.

A source is listed only if it is not on the piracy list, no one refused it, and one of these holds: it is reviewed in
iOS-Hub's registry (not its `community` collections), it is Recommended or Known Safe in `lists.json`, the operator
approved it, or it has at least 10 trust votes with 80% saying Trust. An optional `GITHUB_TOKEN` (above) raises
GitHub's limits. `node.mjs` has no directory: it answers an empty list, and both POSTs below answer 503.

People can offer a link with Submit in Find Sources: `POST /api/directory/submit` with `{url}`. The server reads it with
the same limits as the list (public addresses only, 3 MB, the piracy list) and holds it for the operator. A submitted
source (`via = 'user'`) is listed only once the operator approves it (`approved = 1`), even if it is in `lists.json` or
has trust votes. At most 300 wait at once, and each address may submit 5 a minute and 20 a day.

Report This Source sends `POST /api/directory/report` with `{url, reason}`, `reason` being `malware` or `broken`. It
counts only for listed sources, one report per network per source, and each address may send 10 a minute and 50 a day.
At 10 reporting networks the list entry gets `flag` and the source page shows a warning. Reports never hide or block a
source.

The **Owner Page** (`/admin/sources`) is a plain page for the server's owner, not part of the website's app, with no
accounts. It lists the Waiting, Reported, Listed and Refused sources, each read source with Browse Apps. **Approve**
sets `approved = 1` (and lifts a refusal of other addresses of the same repo or place) on a source not listed now (not
on piracy-list ones). **Refuse** sets `approved = -1`, holding for the whole place, on one not refused. **Clear Reports**
deletes that source's reports, so its warning goes. A change shows in Find Sources within 30 minutes.

Its password is the secret `DIRECTORY_ADMIN`: `npx wrangler secret put DIRECTORY_ADMIN` from `worker/` (add
`-c wrangler.ifizbox.toml` only for ifizbox.com's own Worker). Use a long random one. Without the secret, or without the
`DIRECTORY` D1 database (so also on `node.mjs`), every `/admin/sources` route is a 404 (`src/directory-admin.js`).
Signing in lasts 7 days (a cookie, SameSite=Strict); a new password signs everyone out; each address (IPv4, or IPv6
/64) gets 5 wrong tries per 15 minutes. A POST is refused (403) unless it comes from the page's own site (Origin
header, and Sec-Fetch-Site where the browser sends it).

The same actions from the command line, for a self-hoster without the secret: run these from `worker/` with the default
config (`-c wrangler.ifizbox.toml` only for ifizbox.com's own database). The reports are kept in the `directory_reports`
table: `source`, `net`, `reason`, `at`.

```sh
npx wrangler d1 execute ifizbox-directory --remote --command "SELECT key, url, via FROM directory_sources WHERE approved = 0 AND reviewed = 0 AND data IS NOT NULL"
npx wrangler d1 execute ifizbox-directory --remote --command "UPDATE directory_sources SET approved = 1 WHERE key = '<key>'"   # -1 refuses and hides it
npx wrangler d1 execute ifizbox-directory --remote --command "SELECT source, reason, COUNT(*) FROM directory_reports GROUP BY source, reason"
npx wrangler d1 execute ifizbox-directory --remote --command "DELETE FROM directory_reports WHERE source = '<key>'"   # clears a source's reports
```

The list is cached for 30 minutes, so a change shows within that time.

## Routes

| | |
|---|---|
| `GET /sign/status` | `{ok, ttl, worker: true}` |
| `GET /sign/manifest?bundleid=&version=&title=&port=&path=` | the manifest for `http://127.0.0.1:<port>/<path>` |
| `POST /sign/host?bundleid=&version=&title=` (body: the IPA, up to 95 MB) | `{itms, manifest, expiresIn}` |
| `POST /sign/host?bundleid=&version=&title=&size=` (no body) | `{token, partSize, parts}`: then `PUT /sign/host/<token>/<i>` each 20 MB part and `POST /sign/host/<token>/done` → `{itms, manifest, expiresIn}` (the app sends it so; KV holds 25 MB a value) |
| `GET /sign/host/<token>/manifest.plist`, `/app.ipa` | what that link fetches (each looks again for a few seconds before a 404, as KV is eventually consistent) |
| `GET /sign/host/<token>/status` | `{manifest, asked, started, finished}`: what iOS has done, each mark in its own KV key. `asked`: iOS's first request for `app.ipa` (Install was tapped; a second question can still be cancelled). `started`: iOS's download began, so the app closes for iOS to install over it. `finished`: the last byte of `app.ipa` |
| `GET /apple/status` | `{"on":true}` with `APPLE_RELAY` on, else a 404 |
| `/apple/<host>/<path>` | the Apple relay above: the free Apple ID hosts with `APPLE_RELAY` on, App Store Connect always |
| `GET /repo/<file>` | iFizBox's own APT repo (`Release`, `Packages`, `Packages.gz`, `*.deb`): the latest GitHub release's asset, fetched here so clients get no redirect (Zebra can't take GitHub's). `IFIZBOX_REPO` (owner/name) for another repo's releases |
| `GET /app-sources.json`, `/tweak-sources.json` | the default source lists a new install starts with (`web/app/`'s copy on GitHub main, kept 5 minutes; the deployed copy when GitHub fails or the file is not a non-empty JSON list). A self-hoster editing their own copy sets `IFIZBOX_REPO` (owner/name) to it; otherwise it gets upstream main's lists |
| `GET /api/tweaks.json` | the whole Tweak Index as one file (`src/tweakindex.js`, format in `web/app/core/tweakindexfile.js`), the same for everyone, made from D1 and cached 30 minutes at the edge. Without D1, or when D1 fails, the deployed `/tweak-index.json` (the copy the release writes); `node.mjs` serves its own copy. The sideload app reads this |
| `GET /api/tweaks?source=<uri>&dist=<dist>[&components=a,b][&bundle=<id>]` | for older builds, which ask per source; the app reads `/api/tweaks.json` now. The tweak index (`src/tweakindex.js`): which app each tweak of that Tweak Source is for (`{enabled, source, pending, tweaks: [{package, version, ok, why, bundles, executables, anyApp, systemOnly, dylibs, needs}]}`), from each free tweak's .deb, downloaded once per version; `bundle` keeps that app's tweaks and the every-app ones. A source not seen before is added and read after the answer; the Cron Trigger reads the rest, `TWEAK_INDEX_PER_RUN` .debs a run (20). A cron run unpacks 6 MB at most (the Packages text counts); a .deb over 4 MB, or one that unpacks to over 5 MB, is left to the phone's own check, and a try is written before the work, so a run killed for CPU can't retry one forever. Kept in the `TWEAKS` D1 database (made on the first deploy); without it `{enabled: false}` and the app checks tweaks on the phone. `node.mjs` has none |
| `GET /api/directory.json` | the app sources Find Sources lists (see [Source directory](#source-directory)); `[]` without the `DIRECTORY` D1 database |
| `GET /api/directory/icon/<id>` | a listed source's icon, fetched here, so a phone never contacts the source's host |
| `POST /api/directory/submit` (body `{url}`) | offers a source for the operator to approve (see [Source directory](#source-directory)); 503 on `node.mjs` |
| `POST /api/directory/report` (body `{url, reason}`) | reports a listed source as `malware` or `broken`; never hides it; 503 on `node.mjs` |
| `GET /admin/sources` | the Owner Page (see [Source directory](#source-directory)); 404 without the `DIRECTORY_ADMIN` secret or the `DIRECTORY` database |
| `POST /admin/sources` | form fields `password`, or `action` = `approve`, `refuse` or `clear` plus `key`; 403 from another site |
| `GET /admin/sources/apps?key=` | the apps of one read source, for Browse Apps on the Owner Page |

`node test.mjs` checks them against an in-memory KV. ifizbox.com's own deploy: `npx wrangler deploy -c wrangler.ifizbox.toml`, run on release tags only by `tools/deploy.sh vX.Y.Z` (which `tools/publish.sh` runs after tagging; a push to main deploys nothing).

The website's **Install** (no app to sign on) signs in the browser (zsign as WebAssembly, `web/app/vendor/zsign`)
and uploads the signed IPA to `/sign/upload` (in parts, kept 10 minutes) for iOS's install prompt.
