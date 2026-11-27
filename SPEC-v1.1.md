# Kolkheti v1.1 — agreed 2026-11-27 (one update, one world reset; accounts, items, titles kept)

1. **Island map**: everything outside Georgia's border becomes sea (no mountain frame). Big Caucasus stays as mountains inside the border.
2. **Boats**: fishing boat (fish spots in sea and lakes, brings food to the port), transport boat (carries up to 10 units, lands on any shore), war boat (archers), fire/ram boat (strong vs boats, short range).
3. **პორტი**: placeable only on the shore (touching sea or lake water), trains all boats, drop-off for fish.
4. **ბაზარი page**: გზა, ჭა, ღობე, კოცონი, ნიშანი leave the villager's main build list and go to a ბაზარი build page (needs a market); same costs and effects, villagers still build them.
5. **მაღარო rework**: clear visual feedback (workers going in and out, ore carts, dust/smoke, progress, "+gold" popups), new design and animations; villagers stay at the mine automatically.
6. **Admin panel**: tabs — Players (searchable table: online, town, resources; kick/ban/give/camera), Events & bosses, Weather, Shop & მონეტა, Suggestions, Server (status, save, restart, wipe). Test every admin function and fix what's broken.
7. **Suggestion box**: players send an idea or a bug report. Admin reviews; approved ideas go on a public board with the author's name, status (planned / done) and likes. Bug reports stay private. Approved = the author gets a random gift box.
8. **Flowers**: decorative flowers in the ბაზარი decoration list.
9. **Map size 70% of the current area** (~740x370), same Georgian shape; also fix the camera lag itself.
10. **Chat tabs**: All / Team / Private (/w name).
11. **Daily gift boxes** can also give a random decoration or 1–2 მონეტა.
12. **მონეტა currency**: 1 ₾ = 10 მონეტა; packs 5 ₾ = 50, 10 ₾ = 110, 20 ₾ = 240 (bank transfer + admin approval, as now). Skins priced 20–100 მონეტა. Weekly top 10 at the wipe: #1 50, #2 30, #3 20, #4–10 10. Small amounts (1–2) from gift boxes. "Watch an ad" button built but switched off until an ad-network account exists.
13. **Mobile controls**: selection (select-box mode, select all army / all idle, long-press = all of a type), orders (tap to select, tap ground to move/attack, command bar: attack-move, stop, home), camera (smoother pan/pinch, bigger minimap, home button), bottom panel as a slide-up drawer with bigger buttons.

## As built (2026-11-27)

- Map: 768x392 tiles, playable land = 69% of v1.0, sea all around, MAP_VERSION 3 (world resets on first start; accounts, items, titles, suggestions kept). ~300 fish tiles in shoals off the coast and in lakes.
- Panning: open-sea chunks share one cached picture; chunk building is time-budgeted (6 ms desktop / 4 ms phone) and the ring around the view is built ahead.
- Port (პორტი, 175 wood, 3x3): needs ≥2 sea/lake tiles touching it. Boats: fishing (60w), transport (120w, 10 riders), war boat (110w 40g, range 6), fire boat (100w 60g, +14 vs ships). Walkers can't chase boats out to sea. Board: select units → tap the transport. Unload: transport → tap the shore, or the გადასხმა button. A sunk transport kills its riders.
- ბაზარი page in the villager's build list: road, well, fence, campfire, sign (need a finished market). Flowers: d_roses, d_poppies, d_tulips, d_flowerpot.
- Mine: worker badge (⛏ n/5), live ore cart/lantern/dust, "+1 ოქრო +2 ქვა" popups, panel shows workers and rate, "მუშების შევსება" button, builders start mining, rally point on a mine works.
- Coins: shop priced in coins (skins 60–100, banners 20–40, colors 40–50, frames 20–60, pass 50). Packs c50/c110/c240 by bank transfer (admin approves in Admin → მაღაზია). Wipe top 10: 50/30/20/10×7. Gift boxes: decoration (free to place, no market needed) or 1–2 coins. Ad button exists, RULES.adsOn=false.
- Suggestion box (menu → იდეები): idea/bug, 5 per day. Admin → იდეები: approve (author gets a gift box, server-wide announcement), done, reject. Bugs stay private (approved bug also gets a box). Public board with likes.
- Admin panel: tabs Players (search, online filter, camera to town, kick/ban/unban, resources, coins), Events/Bosses, Weather, Shop, Ideas, Server (status, announcement, see map, save, restart, wipe).
- Chat: tabs All / Team / Private; "/w name text" from any tab; click a name to reply; Tab key switches channel.
- Mobile: right-side command bar (army, idle, box select, attack-move, stop, home, big map, clear), long-press a unit = all of its type on screen, flick panning with inertia, slide-up panel drawer, big minimap overlay.
- Fix: selecting exactly one unit no longer breaks the bottom panel (old bug since v0.8).
- Load test v1.1: 100 bots → avg tick 3.8 ms, worst 15 ms, 282 MB.
