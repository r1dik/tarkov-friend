# Tarkov Friend

Escape from Tarkov companion for a second screen: live map with your quest objectives, a quest tracker, flea market prices with the best trader for each item, and tracking that follows what you do in game.

## Run it

1. Download `TarkovFriend.exe` from the latest release on GitHub and run it. (Windows may ask you to confirm the first time, since the app isn't signed.)
2. It opens the app in its own window at http://localhost:7270. Drag that window to your second monitor. Keep the small console window open while you play; closing it stops the app.

Running from source instead: install Node.js 20+ and double-click `start.bat`.

Phone: turn on "Let my phone open this app" in Settings, restart, then open `http://<your PC's IP>:7270` on your phone.

## What it does

- **Map**: tarkov.dev's maps with markers for your active quests' objectives (and, if you want, quests you could take), PMC/Scav extracts and transits. Switches to the map you load into.
- **Quests**: search, filter by trader, map, Kappa; mark active or done. Quests you start, finish or fail in game are picked up automatically from the game log.
- **Flea market**: lowest flea price, the flea fee, what you keep, the best trader price, and a "sell to" verdict. Works for PvP, PvE and PvP season.
- **Your position**: take a screenshot in raid and your position and facing show on the map.

## Safe with BattlEye

Only reads the game's log files and the names of your screenshots. It never reads game memory, injects anything, or sends input. Same approach as TarkovMonitor and tarkov.dev's remote map.

## Data

From [tarkov.dev](https://tarkov.dev) (community, open source). Cached in `%APPDATA%\TarkovFriend`, so it opens instantly and keeps working if tarkov.dev is briefly down. Your settings and quest progress live there too.

## Develop

`npm test` runs the tests (no install needed, Node 20+).
