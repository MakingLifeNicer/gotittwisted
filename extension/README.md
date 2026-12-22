# Got It Twisted for browsers

A browser extension that blocks gambling sites in one browser, for a week or for good, and helps you keep the money. One source for Firefox, Chrome and Edge (Manifest V3).

**It is weaker than the Windows app.** It covers only the browser it is installed in, and anyone at the computer can switch it off or remove it in the browser's add-on settings in seconds. The extension says so on its own screen. On Windows, the free app at [gotittwisted.com](https://gotittwisted.com) blocks every browser on the computer and is much harder to undo.

Status: **version 1.1.0 can be downloaded from [gotittwisted.com/addon](https://gotittwisted.com/addon/).** It is not in the Chrome Web Store, and Mozilla has not signed it.

## What it does

- Blocks the same sites as the Windows app, by the same rule (`Engine.BuildPac`):
  - A site is blocked if a name rule (`data/names.txt`) matches it, or if it or a parent name is on the site list (`data/domains.txt`).
  - A site is never blocked if it or a parent name is on `data/allow.txt`, or it matches `data/allow_names.txt` (help services, sports scores).
  - Prediction markets (`data/predictions.txt`) are blocked only while the box is ticked.
- A gambling page is replaced by the extension's own page: calm words, the house, "Put the bet somewhere better", the 20-minute timer and the Gambling Therapy link. The page is never told which address was stopped, so it can't offer a link back to it.
- The panel (toolbar button, or the add-on's options page) has the Windows app's choices and words: For good (recommended), 1 week, 1 month, 6 months, 1 year. "Add time" only moves the end later. There is no early way out. "Remove the block" appears only once the time is over. "Also block prediction markets" stays ticked until the block ends. The house has 30 windows and one lights up for each day. "In a usual week I gambled" shows the money kept.
- Same look as `src/Window.xaml`: black and white, with pink only for warnings. The headings use our own lettering, `src/straight.woff2`, drawn for this project.
- No account, no ads, no tracking, no network requests of its own, no remote code. Dates and amounts stay in the browser's local extension storage.

## How the blocking works

The browser itself applies the rules, through `declarativeNetRequest`: the extension's code never sees the pages you visit.

- `tools/make_rules.py` turns `data/` into seven rule files in `src/rules/`. Nothing is typed twice. It writes nothing unless the rules agree with the real rule (see Tests).
  - `gambling.json`: the allowed help sites (priority 3, always win), then a block of every request to a listed site or a name-rule match, except page loads (priority 1). 69 rules, 63 of them regexes.
  - `gambling_pages.json`: page loads of the same sites are sent to `blocked.html` (priority 2). 60 rules, 55 regexes.
  - `gambling_pages_plain.json`: the same page loads, blocked plainly (the browser's own error page).
  - `predictions*.json`: the same three parts for prediction markets, plus `predictions_allow.json`, which keeps them open when the box is not ticked.
  - Why page loads have two files: when the extension has no host access, Firefox ignores the redirect rule, and it does **not** then apply a lower block rule for the same request: the request goes through (tested, Firefox 159). So `background.js` checks for host access and turns on either the page-redirect file or the plain-block file, and switches again whenever access is given or taken away (`permissions.onAdded` / `onRemoved`).
- Browsers match a regex against the whole address, and Chrome's regexes (RE2) have no look-ahead. So each name rule is rewritten into a regex that can only match inside the site name (not the path, not a `user:password@` part), with `(?!h)` spelled out. Long word lists are split over several rules, because Chrome refuses a regex that compiles too big. At most 118 regex rules are on at once (173 in all the files); Chrome allows 1,000.
- `site.com./` (with a final dot) is the same site as `site.com/`, but browsers' site lists don't match it. A rule sends such an address to the address without the dot, where the other rules apply. Without host access, every address ending in a dot is blocked instead.
- `background.js` turns the rule files on and off to match what is stored, on install, on update, at browser start, and after every change. The rules in `block.js` (same as `Engine.Block` / `Engine.Unblock`) are the only way to change the block: the panel asks the background, which refuses an early removal.

## Permissions

| Permission | Why |
|---|---|
| `declarativeNetRequest` | The browser blocks requests by the extension's rule files. With this permission, blocking needs no host access, so the block keeps working even if host access is taken away. Chrome shows "Block content on any page". |
| `host_permissions: *://*/*` | Only so the browser may send a gambling page to the extension's own calm page instead of an error page. If the person takes it away, the extension switches to plain blocking (tested in Firefox; in Chrome and Edge the switch is not tested, because a test cannot take away a permission the manifest requires). The name rules can match any site, so it can't be narrower. There are no content scripts: no code of the extension runs on, or reads, any page. Chrome shows "Read and change all your data on all websites", and Firefox similar. |
| `storage` | Keeps the dates, the prediction box, the weekly amount and the timer, in this browser only (`storage.local`). Nothing is synced or sent. |

`web_accessible_resources` lists `blocked.html` only, so a redirected page can open it. Firefox declares `data_collection_permissions: { required: ["none"] }`.

## What a person in an urge might try

| They try | What happens |
|---|---|
| Switch the extension off, or remove it | **Works, in seconds.** The extension can't stop it and doesn't try: stores forbid it, and the panel says it plainly. Removing it also deletes its stored dates. |
| A private window | Blocked only if the extension is allowed in private windows (off by default in Firefox, Chrome and Edge). The panel checks and says how to allow it. That setting can be switched off again. |
| Another browser, another browser profile, a phone | **Not blocked.** Each needs its own install. The Windows app covers every browser on the computer. |
| Move the computer's clock forward | **Ends a timed block early.** The extension has no clock of its own and makes no network requests to check one. "For good" never ends, whatever the clock says. The Windows app has the same gap; the Android app uses network time. |
| Untick prediction markets, pick a shorter time | Refused: the tick stays and the end only moves later. |
| A VPN, another DNS, DNS-over-HTTPS | **Still blocked.** The browser blocks by address before any lookup. |
| `site.com.`, capital letters, a port, `user@site.com` | Still blocked (all tested). |
| An IP address, a translation or archive service showing the site, a site not on any list and without a gambling word in its name | Not blocked. Same as the Windows app. |
| Clear browsing data | Doesn't touch the extension's storage. |
| Edit the extension's storage with developer tools | Possible for someone technical. It is no stronger than removing the extension. |
| Take away the extension's access to all sites | Firefox: still blocked, with the browser's error page instead of the calm page (tested). Chrome and Edge: should be the same, not tested. |
| Opera | Not tested. |

## Known small leaks

- Because `blocked.html` is a web-accessible resource, a web page can find out that this extension is installed (Chrome uses a fixed extension ID; Firefox uses a random ID per install, so it is harder there). This tells a site that the person uses a gambling block. Chrome's `use_dynamic_url` would hide it but is not used, because redirect rules need a fixed address. Not tested further.
- In a Chrome or Edge incognito window, opening an extension page from a redirect may fail with an error page instead of the calm page (Chrome keeps incognito extension pages apart unless `"incognito": "split"`). The page is still blocked either way. Not tested.

## Firefox for Android

The manifest allows Firefox for Android 142 and later (`gecko_android`). **Not tested here, and not confirmed from Mozilla's pages: whether `declarativeNetRequest` and the redirect page work the same on Android.** This computer has no Android Firefox. Self-hosted add-ons can only be installed on Android through a hidden "install from file" menu, so in practice it needs the Mozilla add-ons site (AMO).

## Build

```
python -I extension/tools/make_rules.py          # after data/ changes; writes src/rules/
python -I extension/tools/make_rules.py --check  # exit 1 if src/rules/ is out of date
python -I extension/build.py
```

`build.py` checks the rules, then writes `dist/gotittwisted-extension-<version>-firefox.zip` and `-chrome.zip` and prints their SHA-256. Both zips hold the same files. Only `manifest.json` differs: Firefox gets `background.scripts` and `browser_specific_settings`, and Chrome/Edge get `background.service_worker` and `minimum_chrome_version`. That way neither store sees keys it warns about. The zips are reproducible: same input, same bytes (fixed order, dates and modes, LF line ends).

## Tests

All use throw-away profiles in the temp folder and never touch a real browser profile.

```
node extension/tests/unit.js                                   # the rule and the dates
powershell -ExecutionPolicy Bypass -File extension/tests/real_pac.ps1   # the same, against the Windows app's own PAC rule
node extension/tests/firefox.js ["path\to\firefox.exe"]         # real Firefox, over WebDriver BiDi
node extension/tests/chrome.js ["path\to\chrome.exe or msedge.exe"]     # real Chrome or Edge, over the DevTools protocol
```

- `unit.js` runs the rule files the way a browser does and checks them against `tests/pac.js`. It also checks the dates: the end never moves earlier, for good stays for good, the prediction tick stays on, and removal only works once the time is over.
- `real_pac.ps1` builds a scratch test copy of the Windows app into the temp folder. It asks that copy for its proxy rule (`/pac`, which only writes a file) and checks the extension's rules against it on about 98,600 addresses.
- `firefox.js` and `chrome.js` install the built zip and do the following:
  - Block through the panel, the way a person would.
  - Open a listed site, a subdomain, made-up casino names, the help site, an ordinary site and prediction markets (box off and on), plus addresses with a final dot, capitals, a port or plain http.
  - Restart the browser.
  - Move the stored end date into the past and remove the block.
  - Set the block to for good.
  - Run the browser's own rule engine (`testMatchOutcome`) on every listed site and its `www.` name, in a copy of the build that adds the `declarativeNetRequestFeedback` permission.
- **A computer that already blocks gambling.** The test computer may already block gambling sites by other means (the Windows app, a DNS filter, a browser policy), so a page that fails to load proves nothing. Every "blocked" check therefore requires the extension's own page (`…/blocked.html`). Each test first records what the computer does without the extension. Where a browser policy stops some listed sites before any extension can act, the test picks listed sites that reach the extension. Every gambling name the tests open resolves to 127.0.0.1, so nothing is ever fetched from a real gambling site.
- Firefox installs the zip as a temporary add-on, because release Firefox only keeps signed add-ons. A temporary add-on is removed when Firefox closes. So the restart check reinstalls it into the same profile, with its storage kept, and checks that the block comes back from storage. A signed add-on would simply stay installed.
- Chrome 137 needs `--disable-features=DisableLoadExtensionCommandLineSwitch` to load an unpacked extension from the command line. Later Chrome versions may drop that switch.

## Files

```
src/manifest.json     the manifest (build.py trims it per browser)
src/background.js     keeps the rule files in step with the stored block; the only way to change it
src/block.js          dates and money: same rules as Engine.Block / Engine.Unblock (no browser calls)
src/panel.*  ui.js    the panel (popup and options page)
src/blocked.*         the page shown in place of a gambling site
src/rules/*.json      made by tools/make_rules.py from data/
tools/make_rules.py   data/ -> rules, with --check
build.py              the zips
tests/                unit.js, real_pac.ps1, sim.js, firefox.js + bidi.js, chrome.js
```

## Sources

Read in December 2026:

- MDN, declarativeNetRequest: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/declarativeNetRequest
  - Rule priority and action order.
  - Rulesets limited by MAX_NUMBER_OF_ENABLED_STATIC_RULESETS (10).
  - "Invalid static rules in permanently installed extensions are ignored."
- MDN, RuleCondition (regexFilter format "not stable and varies across browsers", ASCII only): https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/declarativeNetRequest/RuleCondition
- MDN, RuleAction: "redirect" needs host permissions, and "Without these permissions, matching rules are ignored." Block needs none with the `declarativeNetRequest` permission. https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/declarativeNetRequest/RuleAction
- MDN, `browser_specific_settings`: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings
  - The `gecko.id` format, which MV3 needs for signing.
  - `strict_min_version`.
  - `gecko_android`.
  - `data_collection_permissions`, with `required: ["none"]`.
- Firefox built-in data consent (required for new add-ons from 3 November 2025; Firefox 140 desktop, 142 Android): https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/
- MDN, `host_permissions`: users can grant or revoke them, and Firefox 127 and later show them at install. https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions
- MDN, `background`: Firefox has no `service_worker`, and specifying both `scripts` and `service_worker` works in Firefox 121 and later. https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background
- Chrome, declarativeNetRequest: https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest
  - 1000 regex rules, and each regex "less than 2KB once compiled".
  - 100 static rulesets, 50 enabled, 30,000 guaranteed rules.
  - Priority, then "allow … > block > upgradeScheme > redirect".
  - Redirect targets must be web accessible.
- Chrome, web_accessible_resources: https://developer.chrome.com/docs/extensions/reference/manifest/web-accessible-resources
- Chrome, extension.isAllowedIncognitoAccess: https://developer.chrome.com/docs/extensions/reference/api/extension

Not read: Chrome's page on removing `--load-extension` (the address tried returned 404). The `DisableLoadExtensionCommandLineSwitch` switch was found to work by testing on Chrome 137.
