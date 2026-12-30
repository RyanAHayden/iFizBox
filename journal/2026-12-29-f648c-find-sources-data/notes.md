# F648c: Find Sources, its data in the app

## Did
- `web/app/core/directory.js`: reads `/api/directory.json` (site: own origin; app: ifizbox.com); offline, missing or
  not a list gives an empty list and is asked again next time.
- `web/app/screens/addbutton.js` (moresources.js keeps its own copy until F648f).
- `web/app/catalog.js`: a catalog of its own for a source not added, read only when a question names its key.
- `web/app/screens/manage.js`: `directoryRows`, `addDirectorySource`, `addUnadded`; the source's page is the added
  source's page plus a "Find Sources" group.

## Decisions
- Directory entries are not added to `appSourceRows` (the lab did): More Sources reads each row's URL for its icon.
- Install's adder travels with the preview (one line in `shared-app-preview.js`, outside the files list), so the shared
  link's Add Source alert is not overwritten.
- "Report This Source" left out (it sent nothing); noted on F648j.
- ADD also asks the Source Warning first, as Add Source does.

- After the spec review: a suggested source's page waits 3 s at most for the directory, and an installed package
  with the same ID no longer stands in for a not-added source's app.

## Failed
- A static import of directory.js in catalog.js broke `module-graph.test.js` (128 modules); now `import()`.
- Writing the journal under the run's plan folder was refused (outside the worktree), so it is here.
- The notes for F648f and F648j first landed on F648c; filed again on the right tasks.

## Checked
- `node --test` directory and catalog-unadded tests.
- `tools/smoke/open.mjs`, sideload mode, a made-up source: source page, app page, Install, Unknown Source, Add
  Source, source added, Confirm page.

## Not verified
- Against the real server list (ifizbox.com does not serve it until a release).
- On a phone or the Simulator.
- Opened by address before the list was read, the bar title says "Source" instead of the name (the page's header
  shows the name).
