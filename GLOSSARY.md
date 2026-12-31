# s1 glossary

The words for each thing in s1: what the person says, what the app shows and what the code calls it, with
a plain definition and the words to avoid. Kept by `agent-runner glossary` (add, show, forget); no implementation
detail. (Format after mattpocock/skills domain-modeling, MIT.)

## Language

**Tweak Index**:
ifizbox.com's list of which app each tweak of a Tweak Source works in, read from the tweak's own files before anyone opens it. The app and the site carry a copy of the whole index (web/app/tweak-index.json), so a phone reads it without saying which sources it has
_Said_: shared tweak index
_On screen_: Works in: <app>; Update Tweak Index
_In code_: core/tweakindex.js, core/tweakindexfile.js, worker/src/tweakindex.js, GET /api/tweaks, GET /api/tweaks.json, web/app/tweak-index.json, loadTweakIndex
_Avoid_: tweak database, tweak cache

**Details**:
The page for one package or app: its header, then Details, Reviews and Related, with the Details pane in Cydia's style
_Said_: package page, app page, details page
_On screen_: Details
_In code_: screens/details.js, renderPackage, renderApp, DETAILS_TITLE
_Avoid_: package page, app page, info page

**Preview**:
The sideways strip of pictures on a Details page: screenshots, banners or a repo's pictures
_Said_: screenshots, gallery
_On screen_: Preview
_In code_: PREVIEW_HEADER, previewSlot, galleryGroup
_Avoid_: Screenshots

**Add Tweaks**:
The page under an app's Details that lists the tweaks from your Tweak Sources that work in that app, each with ADD, and More Tweaks for the rest; a tweak with no verdict yet is listed under Made for as a guess, and left out of the app's tweak count
_Said_: add tweaks page, add tweaks sheet
_On screen_: Add Tweaks
_In code_: renderAddTweaks, addtweaks:<bundle id>, addTweaksItems, addTweakButton, addTweaksGroup, addTweaksContext, queueHooks, addToThisApp
_Avoid_: tweak picker, inject tweaks page

**Console Log**:
The kept output of one install, re-sign or queue run, saved on the iPhone line by line from its start; one cut off by closing the app reads Stopped
_Said_: install log, run log
_On screen_: Console Logs, Console Log; Running…, Completed, Failed, Cancelled, Stopped
_In code_: runLogs, createRunLog, start(), runStatusText, loggedBridge
_Avoid_: history, transcript

**Status-bar strip**:
The band at the top of the screen behind iOS's clock and battery, above the nav bar; plain black in the iOS 6 style
_Said_: status-bar strip
_On screen_: (none)
_In code_: --site-strip, --top-inset, LaunchStatusStrip
_Avoid_: status bar area, notch strip

**Native controls**:
In the iOS 26 style, on phones whose browser draws iOS 26's own form controls, the page uses those (switch, search field, menus, progress bar) instead of its drawn copies
_Said_: the actual native input boxes
_On screen_: (none: the iOS 26 style draws them)
_In code_: data-controls="native", native-controls.js, drawsIos26Controls
_Avoid_: real controls, system controls

**Report an Issue**:
A row under Console Logs that opens a new GitHub issue filled in with the app's version, iOS, the device and a Console Log
_Said_: report a bug, file an issue
_On screen_: Report an Issue
_In code_: core/report-issue.js, issueUrl, reportIssue, reportLog
_Avoid_: bug report, feedback

**Scope bar**:
The row of segments under a search bar that picks which kind of item a list shows
_Said_: scope bar, segments
_On screen_: All | Tweaks | Themes | Apps
_In code_: segments(), .scope-segments, ui.segments, NativeSegments
_Avoid_: tab bar, filter tabs

**Route Failure**:
The last check or install on This iPhone couldn't reach the phone; it is shown as the broken state, with its Fix button, until a check passes
_Said_: installs being refused, pairing broken
_On screen_: iPhone Refused / Couldn't Connect / Pairing Lost / No Network Extensions (red status, Fix button, Home tile: Installs are failing · Fix in Settings)
_In code_: routeFailure, rememberRouteFailure, clearRouteFailure, routeFailureOf, ifizbox.routeFailure
_Avoid_: pairing error, connection error

**Signing Server Fallback**:
After a This iPhone install couldn't reach the phone, the same install or failed apps go again through the default Signing Server, for that install or run only
_Said_: use the signing server instead, fall back to ifizbox.com
_On screen_: Use the Signing Server
_In code_: serverFallback, USE_SERVER, useServer, server: true (installOnDevice, openPrepared)
_Avoid_: server retry, fallback route

**Pairing Advertisement**:
How the app offers itself to iOS for pairing while the Pairing page runs; iOS lists it as one Pair with row, and its code is the one on the page
_Said_: Pair with iFizBox row
_On screen_: Settings > Privacy & Security > Developer Mode > Other Devices: Pair with iFizBox
_In code_: pairOnPhone, DNSServiceRegister, PairSession, leaveGrace
_Avoid_: pairing offer, broadcast

**Glass bars**:
In the app on iOS 26 and later under the iOS 26 style, the tab bar and the nav bar's buttons drawn by iOS itself as Liquid Glass over the page
_Said_: real Liquid Glass, glass bars
_In code_: ui.glass, NativeGlass.swift, nav/glass.js, data-glass
_Avoid_: native tab bar, UITabBar

**Era Icon**:
The app's icon drawn in one iOS era's look, with a light and a dark picture; the icon a Theme > Style era gives when the icon matches the theme
_Said_: era app icon, iOS 7 icon
_On screen_: Theme > App Icon > Eras: iOS 7, iOS 13, iOS 26
_In code_: ERA_ICONS, APP_ICONS era entries, native/icon/era/, alternates.ERAS
_Avoid_: style icon, retro icon

**Swipe Back**:
Dragging a pushed page to the right to go back to the page below it, from the left edge or from anywhere on the page
_Said_: swipe back, back swipe, edge swipe
_On screen_: (a gesture: no wording)
_In code_: nav/swipe.js attachEdgeSwipe, attachPageSwipe, pageSwipeBlocked
_Avoid_: back gesture, pop gesture

**Built-in VPN**:
The app's own VPN that lets This iPhone installs reach iOS on the phone itself; on only while an install connects
_Said_: built-in VPN
_On screen_: iFizBox VPN
_In code_: LocalVPN, BUILTIN_VPN, builtinVPN, vpn.*
_Avoid_: LocalDevVPN, loopback VPN

**App Tweaks**:
The section under All Sources in the sideload build that lists every tweak from your Tweak Sources that can be added to an app
_Said_: App Tweaks
_On screen_: App Tweaks
_In code_: APP_TWEAKS, tweakRows
_Avoid_: injectable section, tweak apps

**Anchored menu**:
In the iOS 26 style, the choices a button offers, shown as a rounded list that grows out of that button and folds back into it
_Said_: menu that pops out of the button
_On screen_: (a list of choices over the button)
_In code_: menuSheet, .action-menu
_Avoid_: popover, dropdown

**Installed Apps**:
The jailbreak app's page of the apps on this iPhone (App Store and other apps), each with Decrypt and Inject Tweaks
_Said_: installed apps
_On screen_: Installed Apps
_In code_: core/userapps.js, screens/userapps.js, renderUserApps, ifizbox-helper user-apps, USERAPPS
_Avoid_: user apps list, app list

**Decrypt**:
Making an IPA of an App Store app on this iPhone with its encryption taken off, kept in My IPAs
_Said_: decrypt
_On screen_: Decrypt, Decrypt Again
_In code_: decrypt-app, library.decrypt, decryptApp, native/helper/decrypt.c
_Avoid_: dump, crack

**Full-Row Swipe**:
Deleting or removing a row by dragging the whole row off the screen to the left, as in Mail; used in the iOS 7, 13 and 26 styles
_Said_: full-row swipe, swipe to delete like Mail
_On screen_: (a row dragged off its left edge, red behind it)
_In code_: nav/rowswipe.js attachRowSwipe full, fullSwipeEra; screens/installed.js attachDeleteSwipe
_Avoid_: swipe-to-delete button

**Saved IPA**:
The copy of an IPA that a custom install (Custom Install, a URL or a link) keeps in My IPAs with the options it was signed with, so a re-sign uses it instead of downloading again
_Said_: saves the IPA into My IPAs automatically
_On screen_: My IPAs
_In code_: saveInstalledIpa, savedIpa, savedResignJob, saveIpaCopy, saveCustomIpa
_Avoid_: cached IPA, autosave copy

**Information group**:
The group at the bottom of a source page listing its status: Trust, Website, Updated or Not Responding, Last Release, HTTPS and Signed Releases
_Said_: Information
_On screen_: Information
_In code_: screens/sourcepage.js infoGroup, .source-info
_Avoid_: status footer, facts group, Trust group

**Source Filters**:
The switches in Sources > Manage > Filters that leave kinds of packages (old, unknown iOS, paid, older copies, jailbreak-only tweaks in Lite) out of every list, for all sources or one source
_Said_: filters
_On screen_: Filters
_In code_: core/sourcefilters.js, settings.sourceFilters, catalog.setFilters
_Avoid_: source rules, package filters

**Version**:
The page under a package's or app's Details that lists its versions, each row an install button with the chevron (an installed one that can't be reinstalled says INSTALLED); its notes fold to three lines with Show More
_Said_: versions, version page
_On screen_: Version
_In code_: screens/browse.js version rows (version-go), packages.css .version-go, Details' Version row
_Avoid_: version history, change version

**Waiting Bar**:
The full bar with moving stripes on a run's row whose app is signed and waiting its turn to install
_Said_: waiting bar, moving stripes
_On screen_: Signed: Waiting to Install
_In code_: qr-wait, is-waiting
_Avoid_: barber pole, sweep

**Waiting IPA**:
An IPA fully downloaded for an install that hasn't gone through, kept unsigned on the iPhone for up to a week so a retry signs it again instead of downloading it
_Said_: the cached local IPA
_On screen_: Using the IPA already downloaded
_In code_: WaitingIPA, IPAFetch, listedOf
_Avoid_: cached IPA, pending IPA

**Idle VPN**:
Another app's VPN that is selected in Settings > VPN with Connect On Demand on, but not connected right now
_Said_: selected but idle On Demand VPN
_On screen_: idle VPN
_In code_: LocalVPN.otherVPNSelected, otherVPNOn
_Avoid_: sleeping VPN, inactive VPN

**Dark cover**:
Something black under the iOS status bar (the run page, a full-screen photo, the ground around a card sheet) that needs light status-bar text while it is up
_Said_: black full-screen page
_In code_: coverDark, darkCovered, onDarkCover
_Avoid_: overlay, scrim

**Cannot Comply**:
What the Confirm sheet becomes when apt, or the part that asks it, won't go ahead with the queue: why, the way out per package, and Close, which keeps the queue
_Said_: the error sheet when queuing
_On screen_: Cannot Comply; Close; Remove <name> from Queue
_In code_: openConfirm, refusedGroups, unqueueGroup, helperRefusal, refusalIds
_Avoid_: error sheet, failed Confirm

**Airplane wait**:
On cellular, a This iPhone install holds after signing until Wi-Fi is joined or Airplane Mode is on
_Said_: the airplane wait
_On screen_: Join Wi-Fi or turn on Airplane Mode
_In code_: LocalVPN.waitOffCellular, AIRPLANE_ON, airplaneStatus
_Avoid_: cellular pause, data off wait

**Set Up Steps**:
The numbered steps that set up This iPhone, in order: 1. Pair This iPhone, 2. Allow iFizBox VPN, 3. Test Connection. Through LocalDevVPN, step 2 is Turn On LocalDevVPN. A step that's done is checked and the next one is open; the group is there until This iPhone is set up, and its footer says once is enough
_Said_: set up steps, setup steps
_On screen_: This iPhone > Set Up
_In code_: setupSteps, SETUP_FOOTER, iphoneStatus
_Avoid_: setup checklist, wizard

**App wait**:
A This iPhone install paused because the app is in the background; it goes on when the app is opened
_Said_: waiting for iFizBox
_On screen_: Waiting for iFizBox
_In code_: APP_WAIT, appWait, LocalVPN.pause
_Avoid_: paused install, background wait

**Quiet Pairing Check**:
The background check of This iPhone's pairing that runs at most once a day, on Wi-Fi with no other VPN, and keeps a pairing failure as Home's Route Failure. It shows no alert, opens no page and never forgets a pairing.
_Said_: quiet pairing check
_On screen_: (none: only Home's red tile)
_In code_: quietPairingCheck, quietCheckDue, quietCheckAllowed, ifizbox.quietPairingCheck
_Avoid_: background verify, auto check

**Restore My VPN**:
Optional, off by default: after the queue's last install or check, once nothing uses the built-in VPN (for iFizBox's own update, just before iFizBox closes), the Restore My VPN Shortcut turns on the other VPN that was up before it (remembered by a store run), once for the queue. Unasked only while the app stayed in front; once it was left or killed, the page is asked (`restore.due`) and answers (`restore.answer`: on, not now or never). The built-in VPN's configuration stays, so iOS asks to allow it only once
_Said_: Restore My VPN switch
_On screen_: Restore My VPN, Turn Your VPN Back On?
_In code_: LocalVPN.restore, vpn.setRestore, RestoreBack, RestoreBack.never, RestoreDue, restore.due, restore.answer, askRestore, restoreask.js
_Avoid_: put-back, give back VPN

**On Cellular**:
What an install straight onto this iPhone does while the phone is on cellular data: ask each time, run the Shortcut, or go through the Signing Server
_Said_: on cellular
_On screen_: On Cellular: Ask Each Time / Use Shortcut / Use Signing Server
_In code_: core/cellular.js, onCellularChoice, signing/cellularsetup.js
_Avoid_: cellular mode, data mode

**Cellular Installs**:
The one Shortcut that turns cellular data off while This iPhone installs connect, then on again
_Said_: cellular installs shortcut
_On screen_: Cellular Installs
_In code_: CellularShortcut, cellular-installs.plist, CellularRun, cellularrun.js, cellularsetup.js
_Avoid_: Install Switch, Cellular Shortcuts

**Restore My VPN Shortcut**:
The Shortcut that remembers the VPN that is on (store run) and turns it on again after the built-in VPN was used (back run)
_Said_: switch-back Shortcut
_On screen_: Restore My VPN, Remember My VPN
_In code_: RestoreShortcut, RestoreShortcutBridge, restoreshortcut.js, restoresetup.js, restore-vpn.plist
_Avoid_: Install Switch, put-back Shortcut

**Pairing Limit**:
How long one pairing waits for its code to be typed: 10 minutes from its start, then it stops and the page offers a new code
_Said_: pairing stops after 10 minutes
_On screen_: The code expired after 10 minutes. / Get New Code
_In code_: pairLimit, PairSession.expired, codeExpired, CODE_EXPIRED, NEW_CODE
_Avoid_: pairing timeout

**Filter panel**:
The list of choices that drops down from under a page's scope bar and limits which packages the page lists
_Said_: filter panel, Filter
_On screen_: Filter
_In code_: screens/filterpanel.js, openFilterPanel, .filter-drop
_Avoid_: filter sheet, filter menu

**Sort**:
The order a list opened from Browse is shown in, picked in its Filter panel; the list's own order comes first
_Said_: sort, sorting options
_On screen_: Sort: Name | Newest | Rating
_In code_: filters.sort, listSorts, SORT_ICONS
_Avoid_: order by, ranking

**Run Strip**:
The black line under every tab's nav bar while a run's page is put away with Hide: how the run goes, or its summary; tapping it brings the page back
_Said_: the strip with Show
_On screen_: Show
_In code_: screens/runstrip.js, qr-strip
_Avoid_: banner, mini bar

**Computer Install**:
The free Apple ID route's one-time install of the app from a computer by USB: the website signs the app and shows a code, and the setup command on the computer installs what the code names
_Said_: computer install, bootstrap download
_On screen_: Computer Install; Download for a Computer Install
_In code_: screens/computer-install.js, computerInstallBlock, worker/src/setup.js, tools/setup
_Avoid_: bootstrap, USB install, desktop install

**Group Fix Revision**:
The number raised by hand when a new group fix holds a change that apps already signed with it should get by a re-sign
_Said_: dylib revision
_On screen_: none
_In code_: SignerStamp.groupFixRevision, WEB_GROUPFIX_REVISION
_Avoid_: dylib version

**Reach**:
Which installed apps a marked signer change is for: every app, or only those with the group fix
_Said_: which apps it affects
_On screen_: none
_In code_: SignerStamp.reaches, WEB_REACHES, reach
_Avoid_: scope

**Connect Through**:
This iPhone's choice of how installs reach iOS on the phone: the built-in VPN, or LocalDevVPN, a free App Store app the person turns on before each install; a free Apple ID has LocalDevVPN only
_Said_: Connect Through, LocalDevVPN choice
_On screen_: This iPhone > Connect Through: iFizBox VPN / LocalDevVPN
_In code_: vpn.setVia, vpn.via, LocalVPN.viaApp, viaApp, canConnect, ownVPN, routeVPN
_Avoid_: connect with, route, external VPN

**Reload Bar**:
The strip above the tab bar that says what a refresh is doing, and where a failure with no page of its own is told, with Show Info for the log
_Said_: the toast, the bottom bar
_On screen_: Updating Sources; Some sources couldn't be updated.; Cancel; Show Info
_In code_: nav/reloadbar.js, showReloadBar, showReloadFailure, .reload-bar
_Avoid_: toast

**Finish Setup**:
The fallback step after a Computer Install, for when the setup command can't leave the record's key in the installed app: a link on the website, tapped on the iPhone, that gives the app the key to the Free Apple ID record it carries
_Said_: finish-setup page
_On screen_: After the Install; Finish Setup
_In code_: finishSetupSection, finishSetupLink, recordKey, ifizbox://free-id#<key>, ifizbox.freeid.key, sealRecord, openRecord
_Avoid_: activation, pairing

**Claim**:
The client Apple's sign-in is told it is talking to: the one an anisette server advertises, or a current Mac.
_In code_: claim, CURRENT_MAC, anisette.use
_Avoid_: client identity, persona

**App Refresh**:
Giving installed free Apple ID apps a new profile so they last another week, without installing them again; apps that can't take one are signed again
_Said_: Refresh
_On screen_: Refreshing Apps
_In code_: signing.refresh, ProfileRefresh, refreshApps
_Avoid_: profile renewal pass

**Donate page**:
The page from Home or Credits with the Ko-fi link and what the app took to build.
_Said_: Donate button
_On screen_: Donate
_In code_: screens/donate.js, #/home/donate, core/devstats.js, tools/dev_stats.py
_Avoid_: tip jar

**Phone Setup**:
The free Apple ID route's first install with no computer (iOS 27): the setup command run on the iPhone itself, in the Open Minis app, pairs through Developer Mode and installs through LocalDevVPN
_Said_: No-computer first install
_On screen_: Install Without a Computer
_In code_: core::phone, tools/setup/core/src/phone.rs, tools/setup/cli/src/minis.rs
_Avoid_: helper, BariStore route

**Upgrade**:
A newer version of an app or tweak than the one on the phone, and the action that installs it. A refresh of a source's list is not one
_Said_: update
_On screen_: Upgrade; Upgrade App; Upgrade N Apps; With Upgrades; Tweak Upgrade
_In code_: manageSheet update, manage-update, upgrade
_Avoid_: Update (for an app or tweak version)

**Trust Vote**:
One anonymous Trust or Don't Trust per device for a source; everyone sees the share who trust it once 10 people have voted
_Said_: trust vote, source ratings
_On screen_: Do You Trust This Source?: Trust / Don't Trust; 96% trust it
_In code_: screens/sourcevotes.js, core/sourcevotes.js, worker/src/sourcevotes.js, voteGroup, /votes
_Avoid_: rating, stars, review

**Paired Apple TV**:
An Apple TV the Lite app has been given the code for, so it can send apps to it over Wi-Fi
_Said_: Apple TV
_On screen_: Your Apple TVs
_In code_: AppleTV.TV, appletv.pair, appletv.list, appleTv, TVAdvert
_Avoid_: linked TV, connected TV

**Shared Filters**:
The Filter panel's Installed, Price, Source and Section choices, one saved set that Search and every list with a Filter button go by; Sort is each list's own
_Said_: filters saved across all lists
_On screen_: Filters
_In code_: settings.listFilters, searchscope.js sharedFilters
_Avoid_: list filters, page filters

**TV profile**:
The provisioning profile that lets an app run on a paired Apple TV; it lists the TV and is separate from the iPhone's
_Said_: tvOS provisioning profile
_On screen_: tvOS profile
_In code_: TVSign, appletv.sign, tvProfile, tvFreeProfile
_Avoid_: tvOS certificate

**App Store lookup pacing**:
Lists ask the App Store about their apps a few dozen at a time and no faster than Apple allows, the rows on screen first
_In code_: storeQueue, storeAsk, olderWatcher
_Avoid_: App Store queue

**Apple TV reminder**:
The notification that asks for the app to be opened on the Apple TV's Wi-Fi before an app on that TV expires
_Said_: notification
_On screen_: Re-sign Apple TV Apps
_In code_: tvReminders, appletv.remind, AppleTVReminder, remindTvApps
_Avoid_: background re-sign

**Floating guide**:
A small picture-in-picture window over Settings that shows, step by step, which row to tap
_Said_: video pop out for tutorials
_In code_: GuidePiP, guide.*
_Avoid_: pop out, PiP tutorial, video guide

**Apple TV certificate**:
A certificate and tvOS profile bought for an Apple TV, kept beside the iPhone's and used for the TVs its profile lists
_Said_: Apple TV certificate
_On screen_: Apple TV Certificate
_In code_: SignStore.TVCertificate, appletv.cert.*, tvCertSlot, tvCertFor
_Avoid_: TV identity, second certificate

**Live Lists**:
The lists of sources the app and the site offer, kept current from the project's main branch without a new release; they never add or remove a source you have
_Said_: live lists
_On screen_: Recommended; Find App Sources
_In code_: web/app/lists.json, core/livelists.js, worker/src/lists.js, GET /api/lists.json, readLists
_Avoid_: remote config, feed

**LiveContainer guest**:
iFizBox, or any app, running inside LiveContainer instead of from its own Home Screen icon
_Said_: guest
_On screen_: inside LiveContainer
_In code_: inGuest, inLiveContainer, data-guest

**GitHub build**:
An app file that the app's own GitHub release has and its source does not list; shown in Version History and Apps for Apple TV, never what Install takes by itself and never an update
_Said_: the IPAs a source has and skips
_On screen_: GitHub
_In code_: fromGithub, core/ghbuilds.js, withGhBuilds, addGhBuilds
_Avoid_: extra IPA, added build

**Build**:
One of several IPAs that a version of an app has, told apart by what it includes or the iOS it needs
_Said_: build
_On screen_: Which Build?
_In code_: sameBuilds, buildLabels, core/appbuilds.js
_Avoid_: variant

**Source Directory**:
ifizbox.com's list of app sources a person has not added, with their apps and icons, collected by the server so a phone never contacts a source just to list or search it
_Said_: server list for Find Sources
_On screen_: Find Sources
_In code_: worker/src/directory.js, GET /api/directory.json, /api/directory/icon, DIRECTORY
_Avoid_: source catalog, source index

**Submitted Source**:
A link someone offers for Find Sources. It is checked and then held, unlisted, until a person approves it.
_Said_: Submit
_On screen_: Submit a Source
_In code_: POST /api/directory/submit, directory-submit.js, via 'user'
_Avoid_: submission

**Source Report**:
Someone saying a listed source is malware or does not work. Enough of them add a warning; they never hide or block it.
_Said_: Report
_On screen_: Report This Source
_In code_: POST /api/directory/report, directory_reports, flag
_Avoid_: flagging, complaint

**Apple TV mark**:
A note that an app was put on a paired Apple TV another way, so its updates are offered; it is never re-signed by itself
_Said_: Mark as Installed
_On screen_: Mark as Installed on Apple TV
_In code_: appletv-mark.js, marked
_Avoid_: manual install record

**Owner Page**:
The password-protected page on the server where its owner signs in to browse the Source Directory: waiting, reported, listed and refused sources
_Said_: owner page for Find Sources
_On screen_: iFizBox sources
_In code_: worker/src/directory-admin.js, /admin/sources, DIRECTORY_ADMIN
_Avoid_: admin panel, dashboard

**Your Device**:
The group on Help that says whether this iPhone on its iOS version has a public jailbreak, and which ones. App builds only.
_Said_: can my iPhone be jailbroken
_On screen_: Your Device
_In code_: screens/jailbreakhelp.js, core/jailbreaks.js, supportFor
_Avoid_: compatibility checker
