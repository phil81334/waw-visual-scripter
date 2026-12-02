# WaW Visual Scripter

Build scripts for World at War single player, multiplayer and Zombies. Wire nodes in **Graphs** or assemble blocks in **Behaviours**, see the GSC change as you work, then export one commented script for your map. Made by [phil81334](https://github.com/phil81334) with JavaScript, Rust and Tauri.

WaW Visual Scripter is not affiliated with Treyarch, Activision or any modding community.

![The Escalator starter in the maximized Graphs workspace, with wired nodes alongside generated GSC](images/graphs-workspace.jpg)

**More screenshots** · [Behaviours workspace](images/behaviours-workspace.jpg) · [Engine Functions scripting reference](images/engine-functions-reference.jpg)

## Download and run

1. On Windows x64, download **waw-visual-scripter.exe** under **Assets** on the [latest GitHub release](https://github.com/phil81334/waw-visual-scripter/releases/latest).
2. Run it from any folder. If Windows needs the web runtime, install the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download-section).
3. Open **Starters…** and choose a game mode, or open **Reference…** to look up a function offline. The executable includes 41 behaviour starters, three graph starters and the reference for 458 engine functions and 180 utility functions.

The editor runs independently of the game and Modtools. **Save** and **Save as…** write editable `.wawvs` documents. **Export** writes a GSC script for inclusion in your mod. Follow **Map setup** to connect it to your map, then build and playtest with your normal WaW tools. The editor checks inputs, connections and variable references. Asset availability, Radiant targetnames and gameplay still need checking in your map.

## Graph workspace

### What belongs in the node library

Graphs combine GSC language primitives with World at War operations. Variables, comparisons, control flow and arrays should be usable on their own and composable into reusable graphs. Gameplay nodes can give common actions readable names. Search should also find those nodes by their GSC names, such as `getEntArray` for **Find entities**. Keep one set of categories based on what the nodes do, such as **Logic**, **Variables**, **Collections** and **Entities**. Behaviours uses guided blocks for common tasks.

Each launch starts with an empty Graphs workspace. **New graph**, **Open…** and **Starters…** add graphs to the sidebar and open one tab per graph. The sidebar lists open graphs. Click a name to switch to its tab, and close the graph from its tab. Each document keeps its own undo history and canvas position during the session. The app warns before closing an unsaved document and lists all unsaved documents by workspace before quitting. **Save as…** saves an editable `.wawvs` document. **Export** writes the active document's script.

**Save** (Ctrl+S) asks for a file on the first save, then writes back to that file. **Save as…** (Ctrl+Shift+S) lets you choose another location or name. On the first save, a file name such as `Array append.wawvs` sets the default graph title to **Array append** and the default GSC filename to `array_append.gsc`. Any title or script filename you already entered is kept.

In **Graphs → Starters…**, select an example, then **Open in Graph**:

- [Random player weapon](ui/graphs/random_player_weapon.wawvs) (Zombies) waits for the starting players, checks the list length and selects one player. The same winner feeds the loadout, weapon and name nodes. Change the weapon ID in **Give weapon** or the announcement in **Show message**.
- [Escalator](ui/graphs/escalator.wawvs) (all three modes) builds a rounded path between two Radiant markers. **For each** starts a worker for each tread. Change the marker targetnames, turn radius or travel speed. **Map setup** lists the required entities.
- [Count a group](ui/graphs/count_group.wawvs) (all three modes) passes a list of Radiant entities into a custom function and prints the count it returns. Double-click the **count_group** call to see how it works.

Drag a node from the library to place it on the canvas or inside a frame. Click a library entry for automatic placement. Connect pins by clicking them in turn or dragging between them. Gold pins control execution from **Main**. Green pins pass values and support multiple consumers. Alt-click a pin to disconnect it. **Branch** has True and False paths and a shared Next output. **For each** exposes its item inside Body and continues at Next. A node must run before another node can use its value.

**Set variable** assigns a named local and can update it later. **Get variable** reads its value at that point in execution. Assign a variable before reading it on every path. **Equal (==)** and **Compare numbers** produce Boolean values. Wire one into **Branch → Condition** to drive its True or False path. Older graphs with the combined **Compare and branch** node still open and export.

Scroll to zoom at the pointer and hold the middle mouse button to pan. Press **Space** on the canvas to search and add a node at the pointer. Use the arrow keys and **Enter** to choose a result. Right-click for graph actions such as **Add node**, **Frame selection**, **Duplicate** or **Disconnect pin**. **Shift+F10** also opens the menu.

Left-click selects an item. Drag on empty space to box-select, or Shift/Ctrl-click to change the selection. Drag selected nodes together. **F** fits the selection or the whole graph. Use **Ctrl+A**, **Ctrl+C/X/V**, **Ctrl+D**, **Delete**, **Ctrl+Z** and **Ctrl+Y** on the canvas. Inside text fields the usual text-editing shortcuts apply.

Click empty canvas to clear the selection and its GSC highlight. **Snap to grid** aligns nodes, frames and comments as you place or move them. A frame and its contents keep their spacing when moved together.

Choose **Frame** to enclose selected items, or create an empty frame and drag nodes into it. Drag the title bar to move its contents together, double-click the title to rename it, and drag the bottom corner to resize. Moving an item out releases it. Deleting just the frame keeps its contents. Choose **Comment** to add an editable note. Frames, comments and group membership are saved in the graph document. The live preview and exported GSC use the executable nodes and wires.

### Open and reuse graphs

1. Create or open the graph as usual. To accept values, add **Inputs** from **Graph interface** and click **Edit inputs…** on the node. Add **Outputs** and click **Edit outputs…** to return named values. Both nodes are optional. Renaming a pin keeps its wires.
2. Wire execution from **Main** through the actions. If you added **Outputs**, wire the last action's **Next** to its **Run**, then wire each return value into its matching data pin. **Inputs** passes values through its data pins.
3. With the source open, switch to the destination graph and drag the source's name from the **Graphs** list into the canvas. Wire the new call's **Run**, **Next** and any exposed data pins. A graph with no inputs or outputs has just the execution pins.
4. Each call uses a copy saved inside the destination document, including its dependencies. To pick up edits to the source, drag it in again and replace the old call. Use **Open graph** on a call node to inspect a copy in its own tab. Select the call node to highlight the generated GSC call and definition.

Use **Hide GSC** in the toolbar to give the visual editor the full width. **Show GSC** restores the preview and the splitter position.

Use a **Number** or **Text** node to supply a literal argument. For example, give a function a Number input called `duration` and wire it to **Wait → Seconds**. The calling graph then controls the delay.

**Create array** creates an empty indexed array. **Read array item** and **Set array item** use a whole-number index, starting at zero. To append, send the same array to **Array length** and **Set array item**, then use the length as the index. The setter's **Updated array** pin carries that array after the write. Use **Array** and **Any value** pins to pass an array and an item through a reusable graph.

Calls run synchronously, so a wait inside a graph also pauses its caller. Put the call in **Start sequence** when it should run in parallel. A graph can return nothing, one value directly, or multiple named values. For multiple outputs the exporter packs the values into one GSC array and unpacks them at the call node. Exporting a graph with exposed pins gives it a callable `main` with those arguments and return values. A graph with no data pins keeps the threaded map startup entry point.

## Starter behaviours

Click **Starters…** to browse examples for your current game mode. Pick a starter on the left to read its generated GSC on the right. You can search or switch modes inside the popup. **Open in Behaviours** loads the previewed script’s editable blocks. Doors, movement, sparks and collection examples appear in all three modes. Expand **Map setup** in the editor for the current document’s Radiant entities, targetnames and integration calls.

| Mode | Starter | Stock script to compare (under `raw/maps`) |
| --- | --- | --- |
| Single player | [Show a mission objective and complete it on arrival](ui/examples/sp_village_objective.wawvs) | `mak.gsc` creates the objective, and `ber2b.gsc` marks an objective done. |
| Single player | [Pause allied battle chatter during a scene](ui/examples/sp_quiet_dialogue.wawvs) | `ber2_event2.gsc` turns allied chatter off and on. |
| Single player | [Apply a brief shellshock effect to a player](ui/examples/sp_shellshock_zone.wawvs) | `ber1b_fx.gsc` precaches the preset used in `ber1b.gsc`. |
| Multiplayer | [Read and announce both team scores](ui/examples/mp_team_scores.wawvs) | `mp/gametypes/_globallogic.gsc` reads the Allies and Axis scores. |
| Multiplayer | [Play a sound for one team](ui/examples/mp_team_cue.wawvs) | `mp/gametypes/koth.gsc` sends different cues to opposing teams. |
| Multiplayer | [Reserve a use trigger for one team](ui/examples/mp_team_switch.wawvs) | `mp/gametypes/_gameobjects.gsc` assigns use triggers to Allies or Axis. |

Change the active document's game mode beside its title. **New** uses the active document's mode or defaults to Zombies when no document is open. Saving a document stores its mode. Older documents open as Zombies. Changing modes keeps your blocks and field values so you can adapt them. Replace any mode-specific assets and remove blocks flagged as unavailable before exporting.

**Reference…** opens the offline function reference. Search **All functions** for a name such as `giveWeapon`. For a complete worked behaviour, such as opening a hinged door, use **Starters…** in the toolbar.

Drag the bottom-right corner of either popup to resize it, or focus the corner and use the arrow keys. Each popup remembers its own size. Double-click the corner or press Home while it has focus to restore the default.

Each function entry shows who calls it, its parameters and result, a short GSC example and the file and line where the World at War mod tools use that call form. Variables such as `player`, `marker` and `weapon_id` stand for values supplied by your map. Use assets included in your WaW mod.

Choose **Engine functions** for built-in calls such as `GetPlayers()` or **Utility functions** for helpers defined in the stock GSC scripts. Search by name or paste a qualified name such as `maps\mp\_utility::printOnTeam`. Each utility entry cites its definition and a caller. Where scripts define helpers with the same name, the results show the module path.

The reference opens in the behaviour’s mode. Each function shows a stock call site for the selected mode. **All modes** also includes helpers whose only indexed callers are shared scripts.

| Starter | What to try |
| --- | --- |
| [Single hinged door](ui/examples/hinged_door.wawvs) | Link a brushmodel to a hinge origin. Reverse the yaw angle to swing the other way. |
| [Double hinged doors](ui/examples/double_hinged_door.wawvs) | Rotate two outside hinges in opposite directions on the same use. |
| [Single sliding door](ui/examples/sliding_door.wawvs) | Move the destination marker into the left or right pocket to choose the opening direction. |
| [Double sliding doors](ui/examples/double_sliding_door.wawvs) | Send both panels into their wall pockets together. |
| [Move an object](ui/examples/move_object.wawvs) | Change the travel time between a mover and its destination. |
| [Power-on sound](ui/examples/power_chime.wawvs) | Play a sound at a speaker when the Zombies power flag is set. |
| [Sparks on use](ui/examples/switch_sparks.wawvs) | Precache an effect and play a burst at an emitter when the switch is used. |
| [Two-switch puzzle](ui/examples/two_switches.wawvs) | Listen for two switches independently and remember each activation using a flag. |
| [Escalator](ui/examples/escalator.wawvs) | Move an array of brushmodels around a closed path. |

### Player inventory, Zombies and spawning

| Mapper question | Starter |
| --- | --- |
| How do I give, switch or remove one gun? | [Give a weapon](ui/examples/give_carbine.wawvs), [switch to an owned sidearm](ui/examples/switch_sidearm.wawvs), [take a weapon](ui/examples/take_carbine.wawvs) |
| How do I change offhand inventory? | [Give two stick grenades](ui/examples/give_grenades.wawvs), [remove a Molotov](ui/examples/take_equipment.wawvs) |
| How do I give the starting co-op group a list of weapons? | [Starting weapon list](ui/examples/starting_weapon_list.wawvs) |
| How do I reward one randomly chosen player and announce who got it? | [Give one random player a weapon](ui/examples/random_player_weapon.wawvs) waits for the starting loadout, gives the weapon and tells everyone the winner’s name and weapon ID. Change the ID in **Give weapon** or the wording in **Show message**. |
| How do I show everyone the host’s name? | [Show the host’s name](ui/examples/host_name.wawvs) uses the stock co-op host lookup and reads the player's display name. |
| How do I grant a perk or a team power-up? | [Give Speed Cola](ui/examples/grant_perk.wawvs), [activate Max Ammo](ui/examples/max_ammo.wawvs) |
| How do I change box eligibility or set up a wall buy? | [Limit a mystery-box reward](ui/examples/box_weapon_limit.wawvs), [start a stock wall purchase](ui/examples/stock_wall_buy.wawvs) |
| How do I get names from a string-keyed table? | [Pick a registered weapon](ui/examples/registry_reward.wawvs) |
| How do I spawn an object at a random location or move it using an origin? | [Choose one of five markers](ui/examples/random_prop.wawvs), [spawn a moving anchor](ui/examples/spawn_anchor.wawvs) |
| How do I attach an effect to a player model? | [Play FX on a tag](ui/examples/player_tag_fx.wawvs) |

**Create weapon list** takes comma-separated IDs. **For each** and **Pick random item** keep track of whether a list holds entities or weapon names. In a Weapon field, choose a suggestion such as `$reward` to use the value produced by an earlier block. Literal weapon IDs and listed weapons that need precaching appear in the generated `init()`.

### Structs and string-keyed arrays

Open either example under **Starters… → Collections**. Both work without Radiant entities or precaching.

- [Store and read a struct field](ui/examples/struct_message.wawvs) creates `settings`, writes `Station online` into its `message` field, reads it back as `greeting` and displays it to the players. Change **Type** to **Number** and **Value** to `42` to see how the generated assignment changes.
- [Look up messages by room name](ui/examples/room_messages.wawvs) stores two messages under `lobby` and `workshop`. **Get array keys** supplies a list for **For each**. Inside the loop, **Read keyed entry** uses `$room` to look up the current message. Add a third entry above **Get array keys** to include another room.

Each write accepts **Text**, **Number** or **Variable**. Choose **Variable** to reuse a value read by an earlier block. In a **Key** box, enter a literal room name, choose `$room` to use a variable, or type `$$` for a literal leading dollar sign. Writing the same field or key replaces its value. A read of a missing field or key logs a message and ends that sequence.

## Author a behaviour

1. Choose **New** to create a behaviour or **Open…** to load a saved `.wawvs` document in a tab. Switch between open behaviours from the sidebar or their tabs. Close a behaviour from its tab. Edit its title above the editor and its script filename under **Map setup**.
2. Click a block in the library to insert it. Click an existing row to insert after it, or **+ Add nested step** to insert inside a sequence, condition or loop. Use the arrows to reorder siblings. Undo and redo are beside **Behaviours**.
3. Use **Find entity** for a unique Radiant targetname or **Find entities** for a group. The **As** field names the result for later rows. Entity, array and path fields suggest names available at that point in the sequence.
4. Select a row to highlight its generated code. Warnings explain missing values or references. You can save an unfinished document and come back to it.
5. **Save** (Ctrl+S) writes to the behaviour's open file. On the first save it asks where to put the file. Use **Save as…** to pick a different name or location. **Export** writes the script. Expand **Map setup** for the generated integration calls and Radiant targetnames, or to edit designer notes saved in the document.

In the Windows app, **Open…**, **Save as…** and **Export** use the built-in file picker. Browse from a drive or paste a folder path and press Enter. Double-click a document to open it. The picker remembers the last document folder and GSC export folder separately. Choosing an existing file in **Save as…** or **Export** asks for confirmation.

Drag the top edge of the open **Map setup** panel to make room for notes. With the divider focused, use the up and down arrows to adjust its height. Double-click to restore its default height.

### Connect an exported script to your map

The GSC header and **Map setup** show two stages. Call the generated `init()` once during precaching when the behaviour uses assets that require it. Call its `main()` once after startup. The behaviour starts its own thread.

| Mode | Map script | Pre-cache | Post-startup |
| --- | --- | --- | --- |
| Single player | `maps\<mapname>.gsc` | With the mission precaches before `maps\_load::main()`, as in `ber1.gsc`. | After that loader, once any mission entities the behaviour needs exist. |
| Multiplayer | `maps\mp\<mapname>.gsc` | With the map precaches before `maps\mp\_load::main()`, as in `mp_castle.gsc`. | After that loader in the map's `main()`. |
| Zombies | `maps\<mapname>.gsc` | In the map's precache callback, named `preCacheMyFX` in the UGX template. | After `maps\_zombiemode::main()` in the map script. |

## Escalator example

[Openable behaviour document](ui/examples/escalator.wawvs)

- Keep the sloping support as ordinary world geometry. Make each moving tread a separate `script_brushmodel` with the same targetname, `escalator_step`. Give each tread its own origin brush centred on that tread so its script origin matches its placement.
- Place two `script_origin` entities at the centres of the semicircular turns. Name one `escalator_lower` and the other `escalator_upper`. They must have different origins. The vector between them defines the slope.
- The example uses a turn radius of 24 world units. Arrange tread origins along two parallel runs 48 units apart and around the semicircular ends. Offset the runs perpendicular to the slope. Give the treads the angles you want them to keep. The route passes through their origins.
- Open **Starters… → Escalator**. **For each → Together** starts one worker per tread. **Follow path** projects each tread’s starting origin onto the route, then moves it around both straight runs and rounded turns. The example speed is 48 world units per second. Treads with coincident origins start together. Placing them close to the intended path avoids a visible correction at startup.
- Export `escalator.gsc` to the folder shown in **Map setup**, include it in your mod build and use the post-startup call shown for your mode. This example uses no precache assets.

**Wait for flag** uses the installed `common_scripts\utility` functions. For a co-op behaviour that needs every starting player, place **Wait for flag → all_players_connected** before **Get players**. Use **electricity_on** when power is a prerequisite. The escalator depends on neither.

## Maintain the scripting reference

The reference uses original descriptions and examples. Candidate names come from **CODSCRIPT → Script Commands** in the WaW mod tools’ `bin/wordfile.txt`. Before publishing an entry, check its meaning, receiver and arguments against a call in the stock WaW GSC files. File and line references use the stock mod tools through version 1.4. Some functions have additional call forms, and some examples come from multiplayer scripts.

To check or extend coverage, edit `ui/reference/functions.json` and run `python tools/audit_reference.py <WaW-mod-tools-directory>`. The audit checks the receiver and argument count in each example, finds a matching stock call and rebuilds the bundled file-and-line index. To review a new function, add `--inventory candidates.csv`. The CSV includes observed argument counts and sample locations for each name, flags possible script-defined functions and identifies names for which the scan found no direct call. Read the surrounding GSC to establish the meaning of the arguments and how the caller uses the result.

For utility entries, edit `ui/reference/utilities.json` and run the same audit against the stock tools. It checks the declaration, qualified example and cited caller, and rebuilds the per-mode citations. Published line numbers refer to the stock scripts. Modified mod-tool installations can shift them, so use the qualified name to find a definition in a patched copy.

For background, see the [UGX scripting reference](https://www.ugx-mods.com/script/), [Zeroy’s WaW scripting basics](https://wiki.zeroy.com/index.php?title=Call_of_Duty_5:_Scripting_Basics) and [WaW reference index](https://wiki.zeroy.com/index.php?title=Call_of_Duty_5:_Scripting_Reference).

## Run from source

Download the source ZIP from the release, extract it, and open the folder containing `package.json`. For a Windows x64 build, install [Node.js LTS with npm](https://nodejs.org/en/download), [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development with C++**, MSVC and the Windows SDK, the [Rust MSVC toolchain](https://rust-lang.org/tools/install/) and the WebView2 runtime linked above. Open a fresh terminal in the extracted folder.

| Command | Result |
| --- | --- |
| `npm ci` | Check the JavaScript lockfile. The frontend uses plain JavaScript. |
| `npm run dev` | Compile and open the desktop app. Allow time for Cargo to download and compile dependencies on the first build. |
| `npm run build` | Build the Windows executable and package the versioned EXE, source ZIP and checksums. An existing archived version is preserved. |
| `py -m http.server 8080 --bind 127.0.0.1 --directory ui` | With Python installed, preview the browser UI at `http://127.0.0.1:8080/`. The browser uses uploads and downloads for files. |

After building, run **`release/v0.3.0/waw-visual-scripter.exe`**. Each version has its own folder under `release/`. The source ZIP and checksums go in `.local/release-artifacts/` under the same version.

To run the automated checks:

```powershell
cargo build --locked --release --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
node --test
```

With Playwright available to Node, run `node tools/verify-file-picker.cjs release/v0.3.0/waw-visual-scripter.exe` to check the packaged executable. It verifies Save and Save As, reopens a saved behaviour in a fresh instance and compares the exported GSC with the editor preview. Its files and WebView2 profiles stay under `.local/verification`.

## Project layout

| Directory | Contents |
| --- | --- |
| [ui/](ui/) | Graphs and Behaviours editors, GSC generator and file picker |
| [ui/graphs/](ui/graphs/) | Editable starter graphs |
| [ui/examples/](ui/examples/) | Editable starter behaviours |
| [ui/reference/](ui/reference/) | Offline function entries and stock script citations |
| [src-tauri/](src-tauri/) | Windows host, file operations and Cargo lockfile |
| [test/](test/) and [tools/](tools/) | Compiler and reference tests, research tools, packaging and executable verification |

Application code is GPL-3.0-only. [Licence](LICENCE) · [Credits and third-party notices](ATTRIBUTION.md)
