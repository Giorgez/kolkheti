# Kolkheti v1.0 — agreed 2026-11-26 (one big update)

Hosting: Oracle Cloud free tier, http://150.230.155.244/ (no domain yet). Deploy = same zip via MobaXterm; game run with pm2 (`pm2 start server/server.js --name kolkheti`), auto-restarts after file changes when run under pm2.

1. **Full Georgia map**: 4x area at current scale (~640x560 tiles). Switches immediately on upload (world reset; accounts, cosmetics, titles kept). New players pick a region on the login screen.
2. **Boss events** (admin-started): Shah Abbas army (1616, Kakheti), Jalal ad-Din at Tbilisi (1226), Mongol horde (1236, cavalry waves from the east), Devi/dragon (folklore). Admin: pick target region/city/player and strength; live control (retarget, add waves, retreat); set rewards (gold, boxes, cards, title); can directly command the boss army. Boss damage: destroys buildings but never town halls.
3. **Weather**: rain, wind, snow; automatic for the whole map, changes every 20–40 min (admin can still force). Light effects: rain farms +10%, arrows -15% range; snow everyone 15% slower; wind arrows drift, fires spread.
4. **Functional decorations**: road (everyone walks faster, drag-build like walls, villagers build, cheap stone), bridge (cross rivers), watchtower post (big sight, no attack), well/ჭა (villagers nearby +10%, puts out fires), bonfire camp (nearby units heal slowly), signpost/rally banner (new units walk to it, label on map).
5. **Menu window**: top bar keeps resources, protection timer and one big menu button; everything else goes into a pop-up grid of large illustrated icons.
6. **QoL**: control groups Ctrl+1..9, idle villager/soldier finder, double-click selects all of a type; shift-click queue 5, repeat-train toggle, rally on resources starts work; clickable attack alerts + event log (last 20); tooltips with cost/effect/hotkey + hotkey cheat sheet.
7. **Performance check** (server and client).
8. **Replaceable audio**: client/audio/voice/ and client/audio/music/ with a list of exact file names; a file present replaces the generated sound, missing files keep the current one. mp3 or wav.
9. **Sound rework**: farming and fighting less repetitive, less noisy in big crowds, more realistic, fill missing sounds.
10. **Bug**: admin lightning button didn't appear on other players' buildings — fixed.

## As built (2026-11-26)

- Map: 880x440 tiles (whole Georgia incl. Abkhazia, Samtskhe-Javakheti, Kakheti), 13 start regions, MAP_VERSION=2 triggers the world reset on first start.
- Roads/bridges are drag-built foundations that turn into ROAD/BRIDGE ground tiles when finished (road 2 stone, bridge 15 wood + 10 stone, bridge line max 12). Road +35% speed, bridge +25%.
- New buildings: post (sight 15), well (radius 6: villagers +10%, burning buildings recover to 60%), campfire (radius 4: +1 hp/s), sign (max 5, rename from its panel, label on map + minimap; new units walk to the nearest one if the building has no rally point).
- Weather: clear/rain/wind/snow (weights 40/25/20/15), 20–40 min; admin forces kind + minutes (then automatic again). Wind: 12% of arrows at units miss; burning buildings burn faster and can light a neighbour downwind (not town halls, not protected players).
- Bosses (admin panel → ბოსი): kind, strength 1–5, target = selected player, gold per winner. Live: retarget, +wave, retreat, "ლაშქრის მართვა" (admin selects boss units and right-clicks). Score = damage dealt to the boss army; killing the lord wins (top 3: gold + gift box + upgrade card + title). If time runs out the army leaves and nobody wins. Boss units are not saved across restarts.
- Menu: top bar = resources, weather, protection, one "მენიუ" button; 18 illustrated tiles. Event log (L), hotkeys (F1 / ?), idle finders (. and , plus buttons above the panel), Space = last attack, Ctrl/Alt+1–9 groups (Chrome reserves Ctrl+1–9 for tabs, so Alt works everywhere), Shift-click trains 5, ↻ repeat button.
- Audio: client/audio/{voice,music,sfx}/ with README.txt and silent placeholder .wav files (<4 KB = ignored). Server lists the folders at /audio/index.json. Music moods: peace, battle, boss.
  **Future zips must not include files inside client/audio/voice|music|sfx (only README.txt), so the user's recordings are never overwritten.**
- Performance: 100 bots → avg tick 4.9 ms, max 24 ms, 321 MB RAM. /status now shows tickMs and tickMaxMs. Zoomed-out terrain is drawn from half-resolution chunks.
