# Got It Twisted

A free Windows app that blocks gambling sites in your browsers, for a week or for good, and helps you keep the money.

![The app window](site/app.webp)

**[Download GotItTwisted.exe](../../releases/latest/download/GotItTwisted.exe)** for Windows 10 and 11. Nothing to install.

1. Open the file. Windows may say it doesn't recognise the app, because it has no paid certificate: choose **More info**, then **Run anyway**.
2. Windows asks for permission, because the block covers the whole computer. Choose **Yes**.
3. Pick a length and press **Block gambling sites**. Then close and reopen your browsers.

"For good" is the recommended choice. It has no end date, and the app never offers to take it off. With any other length you can add time, but the app won't take the block off early.

To make it stronger, use a Windows account without administrator rights, and let someone you trust keep the administrator password.

Used version 1.0.0, when it was called Give, Not Gamble? Open the new app once. It takes over your block and keeps your date.

## What it blocks

- Over 8,000 of the most visited gambling sites, by name.
- Any other site with casino, slot or betting words in its address, so many new sites are blocked the day they open.
- Prediction markets such as Polymarket and Kalshi, only if you tick the box.

## What it can't do

- It covers about 70% of the 750,000 gambling addresses on public lists. The popular ones are in; most of the rest are throwaway copies.
- Opera ignores the name rules, and its built-in VPN can go around the list.
- It covers this computer only, not your phone.
- Someone determined, with administrator rights, can undo it, even when it's set to "for good".
- Some harmless sites about poker, betting or lotteries are blocked too. [Tell us](../../issues) about wrong ones.

## In your browser instead

Not on Windows? The [browser add-on](https://gotittwisted.com/addon/) blocks the same sites inside Chrome, Edge or Firefox. It's weaker, because anyone can switch it off in seconds. Its code is in [`extension/`](extension/).

## What it changes on your computer

| Where | What |
|---|---|
| `HKLM\SOFTWARE\Policies`, for Chrome, Edge, Brave, Vivaldi, Chromium and Firefox | A proxy rule that sends gambling addresses to a dead end and leaves everything else alone. Your browser will say it is "managed". |
| `C:\Windows\System32\drivers\etc\hosts` | A marked section with the list of sites |
| `HKLM\SOFTWARE\GotItTwisted` | Your dates and the weekly amount you typed |

It doesn't run in the background, connect to the internet or collect anything. If a browser already has a proxy rule from an employer or another blocker, the app leaves that browser alone and tells you. When your time is over, **Remove the block** takes out only what the app added. A block set to "for good" never gets that button.

## The money you didn't bet

The app suggests better places for it: what you owe, a bill, savings, or someone you trust. It never handles money. "Wait 20 minutes" starts a timer for when the urge hits.

## Make sure it's the real one

Only download it from this GitHub project or [gotittwisted.com](https://gotittwisted.com/). It's free, and it never asks for passwords, bank details or secret wallet words. Nobody from here will message you offering to win back lost money. Every release comes with a `.sha256` file. To check your download, run this and compare the two:

```powershell
Get-FileHash .\GotItTwisted.exe
```

The app's licence lets anyone copy and change its code. It doesn't cover the name Got It Twisted or the ribbon logo, so give your own version a different name and logo. The website has its own rules: see [Copyright and licence](#copyright-and-licence).

## Get support

Blocking is one step. [Gambling Therapy](https://www.gamblingtherapy.org/) gives free support online in any country, and [BetBlocker](https://betblocker.org/) is a charity with free blockers for phones too.

## Build it yourself

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
```

This uses the C# compiler that ships with Windows. `build.ps1 -Test` and then `tests\test.ps1` run the tests against a scratch copy (needs Node.js). `tools/build_lists.py` rebuilds the site list.

## Credits and licence

The app is GPL-3.0. The site list is made from [HaGeZi's DNS blocklists](https://github.com/hagezi/dns-blocklists) (GPL-3.0), [StevenBlack/hosts](https://github.com/StevenBlack/hosts) (MIT), [Sinfonietta/hostfiles](https://github.com/Sinfonietta/hostfiles) (MIT), [The Block List Project](https://github.com/blocklistproject/Lists) (Unlicense) and [ShadowWhisperer/BlockLists](https://github.com/ShadowWhisperer/BlockLists) (Unlicense), kept to sites in the [Tranco](https://tranco-list.eu) top million.

## Copyright and licence

© 2026 Got It Twisted.

- **The Windows app and the browser add-on** (`src/`, `extension/`, `data/`, `tests/`, `tools/`, `build.ps1` and `site/rules.js`) are free under the [GNU GPL, version 3](LICENSE). If you share a changed version, keep our copyright notice, say what you changed, and share your code under the same licence.
- **The website and the money lock** (the rest of `site/`) and the films are ours, all rights reserved. Please don't reuse the words, design, drawings or films without a written yes.
- **The name Got It Twisted and the ribbon logo** are our marks. No licence here covers them.

The details are in [NOTICE.md](NOTICE.md) and on [gotittwisted.com/copyright](https://gotittwisted.com/copyright/).
