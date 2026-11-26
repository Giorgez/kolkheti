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
