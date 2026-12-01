import { gameModes } from "./blocks.js";

// Shared behaviours generate setup instructions for the mode chosen in the starter browser.
function group(section, modes, ...files) {
  return files.map(filename => ({ filename, section, modes }));
}

export const starterCatalog = [
  ...group("Mission events", ["Single player"],
    "sp_patrol_order", "sp_supply_cache", "sp_cargo_lift", "sp_radio_report", "sp_village_objective", "sp_quiet_dialogue", "sp_shellshock_zone"),
  ...group("Match events", ["Multiplayer"],
    "mp_team_radio", "mp_supply_pickup", "mp_open_route", "mp_beacon", "mp_team_scores", "mp_team_cue", "mp_team_switch"),
  ...group("Doors", gameModes,
    "hinged_door", "double_hinged_door", "sliding_door", "double_sliding_door"),
  ...group("Movement and effects", gameModes,
    "move_object", "switch_sparks"),
  ...group("Movement and effects", ["Zombies"],
    "power_chime"),
  ...group("Player inventory", ["Zombies"],
    "give_carbine", "switch_sidearm", "take_carbine", "give_grenades", "take_equipment", "starting_weapon_list", "random_player_weapon"),
  ...group("Players", ["Zombies"],
    "host_name"),
  ...group("Zombies utilities", ["Zombies"],
    "grant_perk", "max_ammo", "box_weapon_limit", "stock_wall_buy", "registry_reward"),
  ...group("Spawning and tags", ["Zombies"],
    "random_prop", "player_tag_fx", "spawn_anchor"),
  ...group("Collections", gameModes,
    "struct_message", "room_messages"),
  ...group("Sequences", ["Zombies"],
    "two_switches"),
  ...group("Sequences", gameModes,
    "escalator"),
];

export const graphCatalog = [
  ...group("Players", ["Zombies"], "random_player_weapon"),
  ...group("Movement", gameModes, "escalator"),
  ...group("Functions", gameModes, "count_group"),
];
