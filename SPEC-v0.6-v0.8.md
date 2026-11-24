# Kolkheti v0.6–v0.8 decisions (agreed 2026-11-24)

## v0.6 — smoothness, art, numbers, stances
**10. Low FPS (units jump, PC + phone)**
- Client interpolation between snapshots (render ~1 snapshot behind), so motion is smooth at any update rate.
- Lower server send rate (snapshots) to save CPU/bandwidth; browser fills gaps.

**1. Detailed style (everything at once)**
- Textures (stone, planks, roof tiles, grass tufts), lit/shaded sides, ground shadows, props.
- Team colour on banners, shields, roof trim.
- Animations: chimney smoke + waving flags; swaying wheat/trees + water shimmer; working villagers (hoe, axe, hammer); fire/smoke on damaged buildings.
- Graphics setting Low/High, auto-picked by device, player can change.
- Georgian flag always the full five-cross design; player-owned things use team-colour banners.

**3. Stats in the info panel (under HP)**
- Full list: attack, armour, range, speed, sight, bonuses vs classes.
- Format `Attack 12 (+3)`, bonus green, tap to see sources.
- Shown for enemy units/buildings too.

**4. Stances**: აგრესიული (default; chase up to 8 tiles then return), დაცვა (hold spot; ranged still shoot in range), პასიური (never attack).

## v0.7 — fog, scout, formations, upgrades
**2. Fog of war**: AoE-style (explored terrain/buildings stay as last seen; enemy units only in current sight). Teams share vision. Animals and bandits hidden too.
- მზვერავი: trained at the TOWN CENTER (changed 2026-11-24), ~60 food + 30 gold, very fast, weak, cannot attack, sight ~3x.
- "რუკის გამოჩენა" reward (in boxes and in the 3 cards): one random player's city visible for 2 minutes.

**5. ეკლები**: smithy research, 2000 wood, 10 min, all walls + gates (not fences). Melee/rams hitting the wall take ~3 dmg per hit; enemies next to it move 30% slower.

**6. შურდული**: per-tower upgrade (~150 wood, 100 stone, 50 gold). Arrows stay; every ~4 s a slow rock drops close under the tower, small radius, hits EVERYONE underneath (friendly fire).

**7. Formations**: line, box, column, spread. Group moves at slowest unit speed; ranged auto-placed behind melee. Buttons in the info panel when 2+ soldiers selected.

**8. Bow range**: SMITHY like the other army upgrades (changed 2026-11-24), 2 levels +1 tile each (L1 200 wood + 100 gold, L2 400 wood + 250 gold). Archers only. Also raises archer sight by the same amount.

## v0.8 — truce, mine, decorations, music, admin
**9. მოლაპარაკების მაგიდა**: 400 wood + 400 gold (no palace requirement stated), one per player. Unlocks ზავი: 1 h protection for 1000 gold. Broken (gold lost) by attacking another player's units or buildings; animals/bandits don't count. Cannot buy while under attack or within 5 min after a fight; can extend. White pigeon circles the protected town hall with time left.

**13. Decorations (ბაზარი)**: looks only; fires/torches give light. Items: Georgian flagpole, skulls, fires, statues (Tamar, David the Builder, horseman), qvevri, vine arch, cart, haystack, stone cross, wishing tree, torches, lanterns, bonfire. 500–2000 gold, max 15 per player, destroyable, not counted in the 300 limit.

**11. Music (procedural)**: panduri/chonguri, three-voice choir, doli drums, salamuri. Peace/battle switching. Rotating Megrelian, Gurian, Svan, Kakhetian-inspired pieces.

**12. Admin account "ადმინი"**: plays normally with a town, plus admin powers: kick/ban, announcements, give resources, world control (see whole map, save, restart, wipe), lightning strike that destroys a player's building. Password as given by the owner (not stored in this file).

**14. მაღარო**: must touch rocky/mountain ground; 150 wood + 100 stone; max 3; up to 5 villagers, each ~1 gold + 2 stone per 10 s; never runs out.
