// Stock Zombies calls are kept qualified so a mapper can find the original
// implementation in raw/maps. All identifiers and field values are validated
// by the compiler before reaching this emitter.
export function emitGameAction(type, values, { line, comment, variable, quoted, weapon }) {
  const v = values;
  const player = v.player && variable(v.player);
  const weapons = "maps\\_zombiemode_weapons::";
  const perks = "maps\\_zombiemode_perks::";

  if (player) {
    comment("Only players have an inventory or perks. Stop this sequence for any other activator.");
    line("if (!isDefined(" + player + ") || !isPlayer(" + player + "))");
    line("return;", 1);
  }
  switch (type) {
    case "give": {
      const reward = v.as ? variable(v.as) : weapon;
      if (v.as) {
        comment("Keep the weapon ID so later steps can refer to this exact reward.");
        line(reward + " = " + weapon + ";");
      }
      comment("Add this weapon ID to the player's inventory.");
      line(player + " giveWeapon(" + reward + ");");
      if (v.as) {
        comment("Only continue to the next step if the player has the reward.");
        line("if (!(" + player + " hasWeapon(" + reward + ")))");
        line("return;", 1);
      }
      break;
    }
    case "take":
    case "equip":
    case "clip": {
      comment("Check ownership before changing the active weapon, ammo or inventory.");
      line("if (" + player + " hasWeapon(" + weapon + "))");
      if (type === "take") line(player + " takeWeapon(" + weapon + ");", 1);
      if (type === "equip") line(player + " switchToWeapon(" + weapon + ");", 1);
      if (type === "clip") line(player + " setWeaponAmmoClip(" + weapon + ", " + v.amount + ");", 1);
      break;
    }
    case "waitLoadout":
      comment("Wait for this player's own starting weapons to finish being assigned.");
      line(player + ' maps\\_utility::player_flag_wait("loadout_given");');
      break;
    case "perk": {
      const perk = quoted(v.perk);
      comment("Skip downed players and existing owners. Give the perk and its stock HUD icon.");
      line("if (isAlive(" + player + ") && !(" + player + " maps\\_laststand::player_is_in_laststand()) && !(" + player + " hasPerk(" + perk + ")))");
      line("{");
      line(player + " setPerk(" + perk + ");", 1);
      if (v.perk === "specialty_armorvest") {
        line(player + '.maxhealth = level.zombie_vars["zombie_perk_juggernaut_health"];', 1);
        line(player + ".health = " + player + ".maxhealth;", 1);
      }
      line(player + " " + perks + "perk_hud_create(" + perk + ");", 1);
      line("// The stock watcher removes the perk and its HUD icon when this player goes down.", 1);
      line(player + " thread " + perks + "perk_think(" + perk + ");", 1);
      line("}");
      break;
    }
    case "maxAmmo":
      comment("Look up the registered power-up by its string key. Its struct contains the HUD message.");
      line('if (isDefined(level.zombie_powerups) && isDefined(level.zombie_powerups["full_ammo"]))');
      line('level thread maps\\_zombiemode_powerups::full_ammo_powerup(level.zombie_powerups["full_ammo"]);', 1);
      break;
    case "boxLimit":
      comment("The stock box checks how many players own this item when it builds the next reward pool.");
      line("if (isDefined(level.zombie_weapons) && isDefined(level.zombie_weapons[" + weapon + "]))");
      line(weapons + "add_limited_weapon(" + weapon + ", " + v.amount + ");", 1);
      break;
    case "wallBuy": {
      const trigger = variable(v.entity);
      const display = variable(v.display);
      comment("Use an item included in the map's Zombies weapon table. The table supplies the prices and hint.");
      line("if (!isDefined(level.zombie_weapons) || !isDefined(level.zombie_weapons[" + weapon + "]))");
      line("{");
      line('println("Wall purchase: include the weapon in the Zombies weapon table.");', 1);
      line("return;", 1);
      line("}");
      line(trigger + ".zombie_weapon_upgrade = " + weapon + ";");
      line(trigger + ".target = " + display + ".targetname;");
      line(trigger + " setHintString(" + weapons + "get_weapon_hint(" + weapon + "));");
      line(trigger + ' setCursorHint("HINT_NOICON");');
      line(trigger + " useTriggerRequireLookAt();");
      line(display + " hide();");
      comment("Start the existing wall-buy listener once. It handles points, repeat ammo purchases and revealing the model.");
      line(trigger + " thread " + weapons + "weapon_spawn_think();");
      break;
    }
    default:
      throw Error("Missing GSC emitter for " + type);
  }
}
