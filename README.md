# Give, Not Gamble

A free Windows app that blocks gambling sites in your browsers and points the money somewhere good.

![The app window](site/app.png)

**[Download GiveNotGamble.exe](../../releases/latest/download/GiveNotGamble.exe)** for Windows 10 and 11. Nothing to install.

1. Open the file. Windows may say it doesn't recognise the app, because it has no paid certificate: choose **More info**, then **Run anyway**.
2. Windows asks for permission, because the block covers the whole computer. Choose **Yes**.
3. Pick a length and press **Block gambling sites**. Then close and reopen your browsers.

You can add time later. The app won't take the block off before the date you chose.

## What it blocks

- Over 8,000 of the most visited gambling sites, by name.
- Any other site with casino, slot or betting words in its address, so many new sites are blocked the day they open.
- Prediction markets such as Polymarket and Kalshi, only if you tick the box.

## What it can't do

- It covers about 70% of the 750,000 gambling addresses on public lists. The popular ones are in; most of the rest are throwaway copies.
- Opera ignores the name rules, and its built-in VPN can go around the list.
- It covers this computer only, not your phone.
- Someone determined, with administrator rights, can undo it.
- Some harmless sites about poker, betting or lotteries are blocked too. [Tell us](../../issues) about wrong ones.

## What it changes on your computer

| Where | What |
|---|---|
| `HKLM\SOFTWARE\Policies`, for Chrome, Edge, Brave, Vivaldi, Chromium and Firefox | A proxy rule that sends gambling addresses to a dead end and leaves everything else alone. Your browser will say it is "managed". |
| `C:\Windows\System32\drivers\etc\hosts` | A marked section with the list of sites |
| `HKLM\SOFTWARE\GiveNotGamble` | Your dates and the weekly amount you typed |

It doesn't run in the background, connect to the internet or collect anything. If a browser already has a proxy rule from an employer or another blocker, the app leaves that browser alone and tells you. When your time is over, **Remove the block** takes out only what the app added.

## Giving

The buttons open the charities' own pages. The app never handles money, nobody here gets a share, and the charities are not partners.

## Get support

Blocking is one step. [Gambling Therapy](https://www.gamblingtherapy.org/) gives free support online in any country, and [BetBlocker](https://betblocker.org/) is a charity with free blockers for phones too.

## Build it yourself

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
```

This uses the C# compiler that ships with Windows. `build.ps1 -Test` and then `tests\test.ps1` run the tests against a scratch copy (needs Node.js). `tools/build_lists.py` rebuilds the site list.

## Credits and licence

GPL-3.0. The site list is made from [HaGeZi's DNS blocklists](https://github.com/hagezi/dns-blocklists) (GPL-3.0), [StevenBlack/hosts](https://github.com/StevenBlack/hosts) (MIT), [Sinfonietta/hostfiles](https://github.com/Sinfonietta/hostfiles) (MIT), [The Block List Project](https://github.com/blocklistproject/Lists) (Unlicense) and [ShadowWhisperer/BlockLists](https://github.com/ShadowWhisperer/BlockLists) (Unlicense), kept to sites in the [Tranco](https://tranco-list.eu) top million. The website font is Bricolage Grotesque (OFL).
