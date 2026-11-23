# კოლხეთი (Kolkheti) — v0.5

An always-online, browser-based real-time strategy game in the style of Age of Empires II. The map is West Georgia: Samegrelo, Imereti, Guria, Adjara, and Racha up to the Caucasus. Everything players see is in Georgian, and the world wipes every Monday at 00:00 Georgian time.


## New in v0.5

- **Villagers**:
  - "ავტო" buttons (food / wood / gold / stone). Villagers on auto find work by themselves.
  - Auto-food uses free farms, then berries, then hunting, and builds a new farm if needed.
  - Villagers no longer stop when a spot can't be reached; they pick another one. They return to their previous job after building.
- **Pathfinding**: units ordered together share one route search, and each tick's search work is capped, so big armies don't freeze the server.
- **ბაზარი (market)**:
  - Buy and sell food, wood and stone for gold, 100 at a time. Prices are shared by everyone and move with trading.
  - Players can post trade offers that other players accept.
- **Teams**: up to 3 players. Teammates can't attack each other and can use each other's gates.
- **Wildlife and bandits** roam the map:
  - Deer and boars can be hunted for food.
  - Wolves and bears attack.
  - Bandit camps raid villages, and beating them pays gold.
- **New Georgian army**:
  - მეშუბე (spearman, strong vs cavalry) and შურდულოსანი (slinger): barracks
  - აზნაური (heavy noble cavalry): stable
  - ხევსური (elite warrior) and ტარანი (battering ram, attacks buildings only): new ციხე-სიმაგრე (fortress)
- **Town hall rules**:
  - At most 3 town halls per player.
  - A player who loses every town hall has 30 minutes to build a new one before the whole base crumbles.
- **Upgrade cards**: destroying an enemy town hall gives a choice of 3 random cards: common, rare, epic or legendary (e.g. fire arrows, Golden Fleece).
- **Gift boxes**: 3 per day. The player picks 1 of 3 boxes: 5 villagers, 10 soldiers, a free building or resources. Rewarded video ads plug into `openBoxes()` in `client/js/main.js` once an ad network approves the site.
- **Leaderboard**:
  - დიდება = gold held
  - ქალაქები = town halls
  - გამარჯვებები = enemy town halls destroyed
- **Donation box** (heart button).
- **Interface**: the chat can be closed, and the bottom menu can be hidden.
- **Server safety**:
  - The game restarts itself cleanly if memory goes over 700 MB.
  - Error logging is throttled, and the log file is capped at 5 MB.
  - Browsers that connect by polling receive updates at half the rate, which halves the load on Apache.
  - An optional direct secure port is available (see below).

### Direct secure port (strongly recommended on cPanel)

Every player connected by HTTPS polling keeps one Apache worker busy all the time. With many players this can exhaust Apache and take every site on the server offline.

The game also listens on **port 8443** with your domain's own AutoSSL certificate, and browsers connect there directly, bypassing Apache. To turn it on, open the port once in WHM: **WHM → Plugins → ConfigServer Security & Firewall → Firewall Configuration** → add `8443` to **TCP_IN** → **Change** → **Restart csf+lfd**. `/status` then shows `"wss":8443`.

## Run it on your PC (Windows)

1. Install **Node.js LTS** from nodejs.org (use the normal installer and click Next through it).
2. Double-click **`start.bat`**. On the first run it installs what it needs, then opens the game at `http://localhost:8080`.
3. To play with friends on the same Wi-Fi, they open `http://YOUR-PC-IP:8080`.

## What's in v0.1

- **Map**: 320×280 tiles (about 190×165 km), built from real coordinates:
  - Black Sea coast and Paliastomi lake
  - Rioni, Enguri, Tskhenistskali, Kvirila, Tekhuri, Supsa, Khobistskali and Adjaristskali rivers, crossable at fords
  - Kolkheti swamps, the Caucasus in the north, the Likhi range with the Rikoti pass, and the Adjara mountains
  - 29 historic cities: Poti, Kutaisi, Vani, Gelati, Nokalakevi and others
- **Economy**: villagers (გლეხი) gather food, wood, gold and stone. Buildings:
  - ქალაქის ცენტრი (town center)
  - სახლი (house)
  - ყანა (farm)
  - საწყობი (storage camp)
  - ყაზარმა (barracks)
  - საჯინიბო (stable)
  - სვანური კოშკი (Svan tower)
- **Defenses**: three kinds, all drawn as a line by clicking a start and an end point:
  - წნული ღობე — the traditional Georgian wattle fence; cheap wood
  - ქვის გალავანი — stone wall
  - კარიბჭე — stone arched gate; opens only for its owner's units
- **Church (ეკლესია)**, a cross-dome church that trains:
  - მონაზონი (nun): automatically heals damaged soldiers and buildings nearby. You can also right-click a target.
  - მამაო (holy father): farms within his blessing radius produce 50% more food, 80% with the ლოცვა upgrade. Select him to see the radius.
- **Upgrades**:
  - Town center: ორლესული ცული (axe), ფოლადის წერაქვი (pickaxe), ქართული გუთანი (plough), კალათა (basket), ქალამნები (traditional shoes, villager speed), ქვითკირი (masonry, sturdier buildings)
  - სამჭედლო (blacksmith): ხმლის წრთობა I–III (attack), ჯაჭვის პერანგი I–III (armor), შორსმსროლელი მშვილდი (range)
  - Church: ლოცვა (stronger blessing), წმინდა მალამო (faster healing)
- **Surrender**: the 🏳️ დანებება button in the top bar (ფარ-ხმლის დაყრა) gives up your realm after asking to confirm, and lets you start fresh somewhere else.
- **Army**: swordsmen (მახვილოსანი), archers (მშვილდოსანი) and horsemen (მხედარი). Combat includes auto-aggro, retaliation and building damage. Towers and the town center shoot arrows.
- **Multiplayer**: the server is authoritative and runs 10 ticks per second. Each player only receives what's on their screen. About 100 players fit in one world.
- **Protection**: new players can't be attacked for 15 minutes. Attacking someone ends your own protection early.
- **Cities and glory (დიდება)**: whoever has the most buildings near a historic city controls it and earns glory.
- **Weekly wipe**: every Monday 00:00 (UTC+4). The top 10 go into the Hall of Fame shown on the login screen. Player accounts survive the wipe.
- **Saving**: the world saves to `server/data/world.json` every minute and on shutdown, so a restart doesn't lose progress.
- **Sound**: everything is synthesized in the browser, no audio files needed:
  - work: wood chopping, pickaxe on stone, farm rustling, construction hammering
  - combat: sword clashes, arrows, horse neighs
  - church: bells, healing chimes
  - events: upgrade fanfare, sad surrender horn
  - ambience: sea waves near the coast, birds over forests
  - For Georgian voice lines, see below.

## Controls

| Input | Action |
|---|---|
| Left click / drag | Select one unit / a group of units |
| Double click | Select all units of that type |
| Right click | Move, gather, build or attack (depends on what you click) |
| Right click with a building selected | Set its rally point |
| W A S D / arrow keys / screen edges / middle mouse | Move the camera (WASD works on a Georgian keyboard too) |
| Mouse wheel | Zoom |
| `H` | Jump to your town center |
| `.` | Find an idle villager |
| `1`–`9` | Panel buttons |
| Shift + place | Keep placing the same building / keep drawing wall |
| `Delete` | Delete the selected unit or building |
| `Enter` | Chat |

## Playing on phones and tablets

The game detects touch screens and switches to touch controls and a compact layout.

| Touch | Action |
|---|---|
| Tap | Select a unit or building |
| Tap the ground / an enemy / a resource | Move / attack / gather with the selected units |
| Double-tap a unit | Select all of that type on screen |
| Long-press, then drag | Draw a selection box |
| Drag with one finger | Move the camera |
| Pinch with two fingers | Zoom |
| Build | Tap a spot to see the building there, then tap the green outline to confirm |
| Fence / wall | Tap the start, then tap the end |
| Long-press a button | Show its description |
| ✕ | Clear the selection |
| 💬 / ⛶ | Open chat / go fullscreen in landscape |

- Landscape works best. Portrait still works, and the game suggests turning the phone sideways.
- **Install it like an app**: open the game and choose **Add to Home Screen**. In Chrome on Android it's in the ⋮ menu; in Safari on iPhone it's under Share. It then opens fullscreen with its own icon. Note that this needs HTTPS once the game is online; your cPanel AutoSSL handles that.
- iPhones don't allow the ⛶ fullscreen button in Safari. Add to Home Screen gives the same fullscreen result.
- On phones the game saves battery and memory: sharper graphics are capped, fewer map pieces are kept in memory, and you can't zoom out quite as far.

## Georgian voice lines

Until you record real voices, browsers that have a Georgian speech voice speak the lines automatically. Microsoft Edge on Windows has one.

To add real recordings:

1. Record short `.mp3` files and put them in `client/sounds/voice/`.
2. List them in `client/sounds/voice/manifest.json`:

```json
{ "ack_attack": ["attack1.mp3", "attack2.mp3"], "select_villager": ["vill1.mp3"] }
```

Keys and suggested lines (2–3 takes each, 2 or 3 different voices):

| key | lines |
|---|---|
| select_villager | დიახ? · გისმენთ! · რას ბრძანებთ? |
| select_military | მზად ვარ! · ბრძანეთ! |
| select_nun | ღმერთი გფარავდეთ. · გისმენთ, შვილო. |
| select_priest | მშვიდობა ყოველთა. · ღმერთმა დალოცოს ეს მიწა. |
| ack_heal | ვუშველი! · ღმერთი შეეწევა. |
| research | ახალი ცოდნა შევიძინეთ! |
| surrender | ფარ-ხმალი დავყარეთ... |
| ack_move | მივდივარ! · კარგი! · დიახ, ბატონო! |
| ack_gather | ახლავე! · შევაგროვებ! |
| ack_build | ავაშენებ! · საქმეს შევუდგები! |
| ack_attack | წინ! · შევუტიოთ! · გაუმარჯოს! |
| under_attack | თავს გვესხმიან! |
| built | შენობა მზადაა! |
| trained | მზად ვარ! |
| housed | სახლები გვჭირდება! |

## Putting it online

### Option A — cPanel Application Manager (how games.poti.ge runs)

1. Upload the zip to your home folder (not `public_html`) and extract it, so the game is in `~/kolkheti`.
2. In cPanel, open **Application Manager → Register Application**:
   - Application path: `kolkheti`
   - Domain: your domain, Base URL: `/`
   - Mode: production
   - Passenger then starts `app.js`.
3. How it runs:
   - `app.js` starts the real game server **once**, as a background process on the private port 39271, and passes all web traffic to it.
   - The world keeps running even when Passenger stops idle apps, and every visitor shares the same world.
   - If the background process ever stops, the next visitor starts it again.
4. Connection: Apache on cPanel blocks WebSockets, so the browser automatically switches to HTTPS long-polling instead. Nothing needs configuring.
5. **Updating**: upload the new zip with "Overwrite existing files" ticked and extract it. Within about 15 seconds the game saves the world and restarts on the new code.
6. Logs and saves are in `~/kolkheti/server/game.log` and `~/kolkheti/server/data/`.

### Option B — a small dedicated VPS (more robust)

Any VPS with 1–2 GB of RAM works (Hetzner, Contabo, etc.). Install Node, run `npm install` and `node server.js` inside `server/`, and keep it alive with `pm2`. Put Nginx or Caddy in front for HTTPS, with WebSocket support at `/ws`.

### Settings (environment variables)

| var | default | meaning |
|---|---|---|
| `PORT` | 8080 | port |
| `MAX_PLAYERS` | 120 | accounts per world |
| `DEV_RICH` | (none) | testing only: everyone starts with 9999 of everything |
| `ADMIN_KEY` | (none) | enables `/admin/wipe?key=…` to wipe manually |
| `WIPE_MINUTES` | (none) | testing only: wipe every N minutes |
| `DATA_DIR` | server/data | where saves live |

To run several worlds (e.g. კოლხეთი-1 and კოლხეთი-2), start another copy with a different `PORT` and `DATA_DIR`.

## Files

```
server/map.js       map generator (real geography + weekly random resources)
server/game.js      the whole simulation (units, buildings, economy, combat)
server/pathfind.js  A* pathfinding
server/defs.js      ALL balance numbers: costs, HP, damage, speeds (edit here)
server/server.js    web server, WebSocket, weekly wipe, saving
client/js/ka.js     ALL Georgian text (edit wording here)
client/js/render.js isometric graphics (drawn in code; replace with real sprites later)
client/js/main.js   controls, UI, minimap
client/js/audio.js  sound effects + voice
test/               bots and simulation tests
```

## Known limits / next steps

1. **Art**: everything is drawn in code. Real isometric sprites (Blender renders or an artist) are the biggest visual upgrade.
2. **No fog of war or ages yet.** Next features: ages (Colchis → Iberia → Golden Age), a market and siege weapons.
3. **Mobile/touch** controls aren't done yet. Desktop browsers only.
4. **Accounts** are name-plus-browser-token only. If you clear the browser, you lose access to the account. Add proper login before a public launch.
5. **Abkhazia, Svaneti beyond Jvari, and East Georgia** are outside this map on purpose.
