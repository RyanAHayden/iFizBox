# The lab

The real `web/app/` in a browser at phone, tablet or wide width, with a chat beside it whose agent changes the app
while you watch. It runs on [agent-lab](https://github.com/FIZL0/agent-lab); this repo's side is `tools/lab/`.

    uv tool install git+https://github.com/FIZL0/agent-lab    # once
    tools/lab/serve.sh

Open http://127.0.0.1:8104 on the desktop. With Tailscale up it is also served over HTTPS on the tailnet, port 10004;
that is the Lab entry on the run's Tools page. Anyone on the tailnet can use the chat while it runs.

- **Change something**: write it in the chat, or press Pick and click the part you mean. Each chat edits a git worktree
  of its own, never the main checkout, and the page reloads on every edit of its
  code (reload it yourself after changing a picture).
- **Keep it** saves the change as a patch and queues a task that lands it.
- **Switch the build**: open `/lab-mode/jailbreak` (the start), `/lab-mode/sideload` or `/lab-mode/site`. Reload the page
  after changing the width of the site: wide, it shows the page a PC gets.

## What is real

- Real: the app's files, and the public sources, icons and app lookups, fetched by the site's own server code
  (`worker/node.mjs`, on a loopback port).
- Fake: the phone. Installed packages are the concept page's sample; installing, signing, accounts, votes and reviews
  don't work, and nothing is sent to the live site.
- Links are real: opened on an iPhone, a source's Install or Add to Sileo leaves the lab and does what it says.
- The chat's Compare view of variations doesn't work with this app; switch between them one at a time.
- It is Chromium, not an iPhone's web view: touch gestures and iOS bugs still need the Simulator or a phone.
