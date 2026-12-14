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
- **Quests you already have**: Quests tab, "Bring in quests I have". Reads every log the game kept on this PC, or reads screenshots of your in-game Tasks list (on this PC, with the bundled Tesseract OCR) and lets you confirm the matches before saving. Marking a quest also offers to mark the earlier quests it needs as done.
- **Screenshot button and hotkey**: "Take a screenshot" in the same panel, or set a hotkey in Settings (like Ctrl+Shift+F9) and press it with your Tasks list open in the game. Each picture is read as it comes in. Pictures stay in the app's own temp folder until you save or clear the list, then they're deleted (and on the next start, if the app was closed in between). Your game's own screenshot folder is never changed.
- **Flea market**: lowest flea price, the flea fee, what you keep, the best trader price, and a "sell to" verdict. Works for PvP, PvE and PvP season.
- **Game modes as separate characters**: the menu at the top right switches between PvP, PvP season and PvE. Each mode keeps its own quest progress, level, Intelligence Center and Hideout Management (set them in Settings for the mode you're on), and flea prices follow the mode. The app switches by itself when the game's log says which mode you launched, and you can still pick another one by hand to look at it. Quests the game reports always go to the mode that session runs in, and pictures of your Tasks list are saved to the character you were on when you read them. Settings from before 0.5.0 became your PvP character.
- **Your position**: take a screenshot in raid and your position and facing show on the map.

- **Updates**: the app checks GitHub for a new version when it starts and every 4 hours. Click "Update to …" at the top (or in Settings) and it downloads the new exe, checks it against the release's checksum, swaps it in and restarts. Turn on "Install updates by themselves" in Settings to skip the click; it never updates during a raid.

## Safe with BattlEye

Only reads the game's log files and the names of your screenshots. It never reads game memory, injects anything, or sends input. The screenshot button copies the monitor the way the Snipping Tool or OBS display capture does; it asks Windows which monitor the game window is on, and never opens the game process. The hotkey is Windows' normal global shortcut (RegisterHotKey), not a keyboard hook. If the game runs in Fullscreen mode the picture may come out black; Borderless works. Same approach as TarkovMonitor and tarkov.dev's remote map.

## Data

Text in pictures is read with [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0), bundled in `public/vendor/tesseract`.

From [tarkov.dev](https://tarkov.dev) (community, open source). Cached in `%APPDATA%\TarkovFriend`, so it opens instantly and keeps working if tarkov.dev is briefly down. Your settings and quest progress live there too.

## Develop

`npm test` runs the tests (no install needed, Node 20+).
