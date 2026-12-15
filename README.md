# Tarkov Friend

Escape from Tarkov companion for a second screen: live map with your quest objectives, a quest tracker, flea market prices with the best trader for each item, and tracking that follows what you do in game.

## Run it

1. Download `TarkovFriend.exe` from the latest release on GitHub and run it. (Windows may ask you to confirm the first time, since the app isn't signed.)
2. It opens the app in its own window at http://localhost:7270. Drag that window to your second monitor. Keep the small console window open while you play; closing it stops the app.

Running from source instead: install Node.js 20+ and double-click `start.bat`.

Phone: turn on "Let my phone open this app" in Settings, restart, then open `http://<your PC's IP>:7270` on your phone.

## What it does

- **Map**: tarkov.dev's maps with markers for your active quests' objectives (and, if you want, quests you could take), PMC/Scav extracts and transits. Switches to the map you load into.
- **More on the map**: bosses with their spawn chance, one marker per spawn area (Bosses, on by default; bosses that share an area share a marker), cultists on their own box since they only come out at night, locked doors with the key that opens them (doors your active quests need are marked in gold and show with your quest objectives), switches and levers, loot spots (safes, caches and jackets) PMC spawns, one dot per spawn area, and valuable loose loot (spots where an item worth more than the amount you pick can spawn, like a LEDX or a GPU; hover a marker for the item names and prices, click it for the full list). Each has its own box under Show and follows the game mode you're on.
- **One map for day and night**: Night Factory shows as Factory and Labs Dark as Labs; a boss's popup gives both odds (Tagilla: day and night raids).
- **Floors**: buildings on several levels (the Resort on Shoreline, the Customs dorms, the Interchange mall and more) get a small floor picker on the map, right beside the building. Picking a floor there fades the ground level under that building and shows that floor's own map on top (Factory's tunnels, the Resort's floors), and dims its markers on other floors; every other building keeps its own floor. Where tarkov.dev has no picture of a floor in the Pictures style, the drawing of it shows instead. A marker's popup says which floor it's on and has a link to switch to it. Only buildings whose floors show something of their own get a picker, and buildings less than 12 m apart with the same floors share one. In the Drawing style every floor is drawn: where tarkov.dev's drawing leaves a floor out (Customs' boiler room and warehouse 17, Reserve's buildings and tunnels), the floor is traced from tarkov.dev's floor pictures (tools/trace-floors.js) into flat shapes in the same style, and the Customs oilrig & panda building's floors are drawn by hand. Reserve's buildings are named and picked by chess piece (White King, Black Bishop and so on), with Underground North and South as their own pickers; its sniper towers have no picker. Streets blocks each get their own picker. Interchange's levels are named Parking, 1st Floor and 2nd Floor. Markers on another floor of their building stay faint. Clicking a quest in the list switches its buildings to the quest's floors.
- **Hand-drawn extras**: things tarkov.dev's map leaves out, drawn by hand and lined up with its map, so they may be a little off: room numbers on every floor of both Customs dorms (including the marked room), the Customs oilrig & panda building's floors, the bunker on Woods, and a red line on Factory where the outside area east of the hallway is a one-way entrance. Factory's Gate 2 is not shown as an extract. Ramps and escalators are yellow like stairs.
- **Interchange stores**: IDEA (blue), Goshan (red) and OLI (green) are outlined and named on the map. The outlines were traced by hand from tarkov.dev's floor pictures. Floors that cover a whole map (Icebreaker's decks, for one) get the picker in the map's top-right corner.
- **Quests**: search, filter by trader, map, Kappa; mark active or done. Quests you start, finish or fail in game are picked up automatically from the game log.
- **Quests you already have**: Quests tab, "Bring in quests I have". Reads every log the game kept on this PC, or reads screenshots of your in-game Tasks list (on this PC, with the bundled Tesseract OCR) and lets you confirm the matches before saving. Marking a quest also offers to mark the earlier quests it needs as done.
- **Screenshot button and hotkey**: "Take a screenshot" in the same panel, or set a hotkey in Settings (like Ctrl+Shift+F9) and press it with your Tasks list open in the game. Each picture is read as it comes in. Pictures stay in the app's own temp folder until you save or clear the list, then they're deleted (and on the next start, if the app was closed in between). Your game's own screenshot folder is never changed.
- **Stash value**: Flea market tab, "Value my stash from a picture". Take a screenshot with the button (or your hotkey), drop or paste one, and the app finds the items in the grid on this PC by their picture and short name, then prices each at the better of flea (after the fee) and the best trader for your game mode, with a total. Items it isn't sure about are marked "check" and you can fix any row by typing the right name. The first time it downloads item pictures from tarkov.dev (about 40 seconds). Items inside backpacks and cases aren't counted. Pictures are deleted when you clear the list, like quest pictures.
- **Flea market**: lowest flea price, the flea fee, what you keep, the best trader price, and a "sell to" verdict. Works for PvP, PvE and PvP season.
- **Game modes as separate characters**: the menu at the top right switches between PvP, PvP season and PvE. Each mode keeps its own quest progress, level, Intelligence Center and Hideout Management (set them in Settings for the mode you're on), and flea prices follow the mode. The app switches by itself when the game's log says which mode you launched, and you can still pick another one by hand to look at it. Quests the game reports always go to the mode that session runs in, and pictures of your Tasks list are saved to the character you were on when you read them. Settings from before 0.5.0 became your PvP character.
- **Loot checker (in raid)**: Loot tab. Set two hotkeys there (both off until you do). The check key prices the item under your mouse: name, the better of flea (after the fee) and the best trader, price per slot, and whether one of your open quests or a hideout upgrade needs it. The scan key reads every open grid on the screen (pockets, rig, backpack, the body or container you're looting) and ranks what it finds by price per slot. Keep the app open on a second monitor or your phone, or turn on the small popup next to the mouse (a separate window on top, works in Borderless). Pictures are deleted as soon as they're read. Items still showing "?" (not examined) can't be priced. Optional hover check (off by default): with the game window in front, resting the mouse on an item for a moment (0.4 to 1.5 s, your pick) checks it with no key press; it takes the same quick screen picture each time and stays quiet when no item is under the mouse.
- **Your position**: take a screenshot in raid and your position and facing show on the map.

- **Updates**: the app checks GitHub for a new version when it starts and every 4 hours. Click "Update to …" at the top (or in Settings) and it downloads the new exe, checks it against the release's checksum, swaps it in and restarts. Turn on "Install updates by themselves" in Settings to skip the click; it never updates during a raid.

## Safe with BattlEye

Only reads the game's log files and the names of your screenshots. It never reads game memory, injects anything, or sends input. The screenshot button copies the monitor the way the Snipping Tool or OBS display capture does; it asks Windows which monitor the game window is on, and never opens the game process. The hotkeys are Windows' normal global shortcuts (RegisterHotKey), not a keyboard hook. The hover check only asks Windows where the pointer is and which window is in front. The loot popup is the app's own window drawn on top; nothing is drawn into the game. If the game runs in Fullscreen mode the picture may come out black; Borderless works. Same approach as TarkovMonitor and tarkov.dev's remote map.

## Data

Text in pictures is read with [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0), bundled in `public/vendor/tesseract`.

From [tarkov.dev](https://tarkov.dev) (community, open source). Cached in `%APPDATA%\TarkovFriend`, so it opens instantly and keeps working if tarkov.dev is briefly down. Your settings and quest progress live there too.

## Develop

`npm test` runs the tests (no install needed, Node 20+).
