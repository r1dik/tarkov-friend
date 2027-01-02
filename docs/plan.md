# Tarkov Friend: plan

A companion app for Escape from Tarkov that runs on your gaming PC next to the game and shows:

1. **Map** of the current raid, with markers for the objectives of the quests you have active, extracts, and your last known position.
2. **Quests**: searchable list, filter by trader, map and status, mark active or done by hand.
3. **Flea market**: search any item, see flea price, the fee after you list it, what you keep, and which trader pays the most ("best vendor"), with a clear "sell to X" verdict.
4. **Tracking**: follows the game's own log files and screenshot names, so it knows which map you loaded into, when a raid ends, which quests you started, finished or failed, and where you were when you took a screenshot.

## Safety with BattlEye

The app only **reads files the game writes for anyone to read**:

- the log folder (`<game folder>\Logs\log_*\*application*.log` and `*notifications*.log`)
- the screenshot folder (`Documents\Escape From Tarkov\Screenshots`), and only the file names

It never reads or touches game memory, never injects anything, never hooks the game window, never sends keys or mouse input, and never talks to the game's servers. This is the same approach TarkovMonitor and tarkov.dev's remote map use. Nothing about it is automation.

## Data sources

| What | Source | Notes |
|---|---|---|
| Quests, objectives, objective positions, maps, extracts | tarkov.dev GraphQL API (`https://api.tarkov.dev/graphql`) | Documented, free, no key. Queried with `gameMode: regular` (PvP) or `pve`. |
| Flea and trader prices, PvP and PvE | same GraphQL API | `items { lastLowPrice avg24hPrice basePrice sellFor buyFor }` plus `fleaMarket { sellOfferFeeRate sellRequirementFeeRate minPlayerLevel }`. |
| Flea and trader prices, **PvP season** | tarkov.dev's prebuilt data (`https://json.tarkov.dev/pvp-season/items` and `/traders`) | The GraphQL API only knows `regular` and `pve`; tarkov.dev's own site reads season prices from these files. If season data can't be read, the app says so and falls back to regular PvP prices. |
| Map drawings and coordinate transforms | tarkov.dev's open-source `maps.json` (GitHub) + map SVGs/tiles on `assets.tarkov.dev` | Same maps you see on tarkov.dev, MIT licensed. |

Nothing from the current wipe is hard-coded. Every quest, price and map comes from the live data each time the app starts (cached on disk so it opens instantly and keeps working if tarkov.dev is briefly down). A **New season** button clears your quest progress for a fresh wipe.

Flea fee is computed with the standard formula (base price, listing price, the two fee rates from the API, Intelligence Center and Hideout Management levels from Settings), so it stays right if the rates change in a new season.

## Stack and why

**A small local app: Node.js backend + web UI in your browser (or as an app window).**

- Tracking needs a process on the PC that can watch the log and screenshot folders. Node does that with no extra installs beyond Node itself.
- The UI is a web page served by that process at `http://localhost:7270`. Put it on your second or third monitor, or open it on your phone over your home network (setting), with no separate phone app.
- No build pipeline is needed to try it: `start.bat` runs it. It can later be wrapped as a single .exe, or rebuilt in Flutter if you'd rather match STREMLIKE.
- Everything is testable here in the cloud, so the first version arrives working, not just compiling.

Map rendering uses Leaflet (bundled, no CDN) with the same coordinate system tarkov.dev uses, so markers land where tarkov.dev puts them.

## Layout

```
tarkov/app/
  server.js            local web server + API + live events (SSE)
  lib/tarkovdev.js     GraphQL + season JSON client, disk cache
  lib/flea.js          flea fee, best trader, verdict
  lib/logparse.js      turns log text into events (pure, tested)
  lib/logwatch.js      finds the Logs folder, tails the newest session's logs
  lib/screens.js       parses position from screenshot file names
  lib/progress.js      quest progress store (active / done / failed)
  lib/settings.js      settings file in %APPDATA%\TarkovFriend
  public/              the UI (map, quests, flea, settings)
  test/                node:test tests with sample logs and API data
  start.bat            Windows launcher
```

## Tracking details

| Game writes | App does |
|---|---|
| `TRACE-NetworkGameCreate ... Location: bigmap ...` | switches the map to Customs |
| `Got notification \| UserMatchOver` | marks raid over (missing from many raids) |
| `PrepareSelectedProfileLocally ProfileId:`, `CompleteSelectedProfile`, `SelectProfile`, `Init: pstrGameVersion` | back in the menu: out of the raid, unless its start line comes again |
| `Got notification \| ChatMessageReceived` with message type 10 / 11 / 12 | quest started / failed / completed (task id from `templateId`) |
| `Session mode: Regular / Pve / PvpSeason` | shows which mode you're in and can switch flea prices to match |
| new screenshot `...[HH-MM]_x, y, z_qx, qy, qz, qw (0).png` | drops your position and facing on the map |

Tip for position: bind a key to screenshot in game; each screenshot updates your dot. The app never deletes your screenshots (optional setting to clean them later).

## Known limits in v1

- Quests you started before the app was running aren't known until you mark them (or the game logs a change). There's a one-time "import from tarkov.dev progress" idea for later.
- Multi-floor maps show the ground floor drawing; markers on other floors still show, with their height in the popup.
- Season flea prices depend on tarkov.dev publishing season data when the season starts.

## Steps

1. Plan (this file).
2. Map with quest markers + quest list.
3. Flea market module with best vendor.
4. Log and screenshot tracking.
5. GitHub repo and Windows build, only after the owner says yes.
