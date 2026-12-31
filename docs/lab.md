# The lab

The real `web/app/` in a browser at phone, tablet or wide width, with a chat beside it whose agent changes the app
while you watch. It runs on [agent-lab](https://github.com/FIZL0/agent-lab); this repo's side is `tools/lab/`.

    uv tool install git+https://github.com/FIZL0/agent-lab    # once
    agent-lab open --adapter . --chat --tailnet              # from the repo folder

`open` prints the URL to use (HTTPS on the tailnet, path /lab/chat?t=lab) and returns at once; the lab runs in the
background. On the desktop it also prints the local address (stderr); its port is picked at start. The tailnet port is
stable per checkout (in 10100-10899). Without `--idle`, the lab stops itself after 15 minutes unused; `--idle 0` keeps
it up. Stop it with `agent-lab stop --adapter .`. Its chats are saved and come back.

Without Tailscale up, `--tailnet` fails with exit code 3 but the lab still runs and its local URL is printed; leave
`--tailnet` off for just the local URL. A copy of agent-lab too old to have `open` needs `uv tool upgrade agent-lab`.

The Lab entry on the run's Tools page (`[run.tools.lab]` in runner.toml) starts it with `--idle 0` and keeps it up until
you press Stop; its Use link is the tailnet address for the main checkout. Anyone on the tailnet can use the chat while
it runs.

- **Change something**: write it in the chat, or press Pick and click the part you mean. Each chat edits a git worktree
  of its own, never the main checkout, and the page reloads on every edit of its
  code (reload it yourself after changing a picture).
- **Keep it** saves the change as a patch and queues a task that lands it.
- **Switch the build**: pick Jailbreak (the start), Lite or Web under **Build** in the bar above the page; the page
  reloads as that build, and the browser remembers the pick. It is one pick for the whole lab: every open tab gets it.
  Reload the page after changing the width of Web: wide, it shows the page a PC gets. The switch needs agent-lab 0.3.0.

## What is real

- Real: the app's files, and the public sources, icons and app lookups, fetched by the site's own server code
  (`worker/node.mjs`, on a loopback port).
- Find Sources' list is not the live site's Source Directory: the lab builds it from the app sources that
  `web/app/lists.json` recommends (no jailbreak repos, none modded), read for real when the page first opens. A source
  that fails or is too slow is left out and tried again next time. A row's "found" day is the source's last update.
- Fake: the phone. Installed packages are the concept page's sample. Installing, updating and removing tweaks and apps
  runs through every step on a timer and downloads nothing. The browser remembers what is installed, for each build;
  the app's own data (added sources, its record of what it installed) is shared between the builds. Removing a package
  leaves the packages that needed it. Start over with `ifizboxNative.labReset()` in the browser's console, which forgets
  both builds' installs and the app's data. The sideload build has a made-up certificate.
- Accounts, votes and reviews don't work, and nothing is sent to the live site.
- Links are real: opened on an iPhone, a source's Install or Add to Sileo leaves the lab and does what it says.
- The chat's Compare view of variations doesn't work with this app; switch between them one at a time.
- It is Chromium, not an iPhone's web view: touch gestures and iOS bugs still need the Simulator or a phone.
