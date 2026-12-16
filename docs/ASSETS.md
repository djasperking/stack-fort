# Asset register

Every third-party file the game uses, where it came from, and its license.
Downloaded files live in `public/assets/` and `public/ui/icons/` (asset folders are
not committed; run `npm run assets` and `python scripts/prep-chars.py` to fetch and prepare them).
Last checked: 16 December 2026.

| Asset | Source | License | Format | Used for | Attribution |
|---|---|---|---|---|---|
| Universal Base Characters (Superhero male and female bodies, hair, eyebrows) | Quaternius — https://quaternius.itch.io/universal-base-characters | CC0 1.0 | glTF + PNG/JPG textures | Player, zombies (re-dressed with the clothing shader) | Not required (credited anyway) |
| Universal Animation Library 1 (walk, jog, sprint, crouch, jump, pistol, melee, hit, death, driving, sitting, talking clips) | Quaternius — https://opengameart.org/content/universal-animation-library | CC0 1.0 | FBX/GLB, packed to `anims.json` | Player and zombie animation | Not required |
| Universal Animation Library 2 (zombie walk, idle, attack; folded arms, calling for help, throw) | Quaternius — https://opengameart.org/content/universal-animation-library-2 | CC0 1.0 | GLB, packed to `anims.json` | Zombie and survivor animation | Not required |
| Animated animals: Deer, Stag, Wolf, Fox, Cow (with walk, gallop, eat, attack, death clips) | Quaternius, via Poly Pizza — https://poly.pizza/u/Quaternius | CC0 1.0 | GLB (`public/assets/animals/`) | Wildlife and farm animals | Not required (credited anyway) |
| HDRI sky `kloofendal_48d_partly_cloudy_puresky` | Poly Haven — https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 1.0 | HDR 2k | Sky and image-based lighting | Not required |
| Texture `worn_asphalt` | Poly Haven — https://polyhaven.com/a/worn_asphalt | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `sparse_grass` | Poly Haven — https://polyhaven.com/a/sparse_grass | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `cracked_concrete` | Poly Haven — https://polyhaven.com/a/cracked_concrete | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `worn_plaster_wall` | Poly Haven — https://polyhaven.com/a/worn_plaster_wall | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `weathered_planks` | Poly Haven — https://polyhaven.com/a/weathered_planks | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `concrete_block_wall` | Poly Haven — https://polyhaven.com/a/concrete_block_wall | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `red_brick_03` | Poly Haven — https://polyhaven.com/a/red_brick_03 | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `roof_tiles` | Poly Haven — https://polyhaven.com/a/roof_tiles | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `rusty_corrugated_iron` | Poly Haven — https://polyhaven.com/a/rusty_corrugated_iron | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `wood_planks_dirt` | Poly Haven — https://polyhaven.com/a/wood_planks_dirt | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `concrete_floor_worn_001` | Poly Haven — https://polyhaven.com/a/concrete_floor_worn_001 | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `rusty_metal_02` | Poly Haven — https://polyhaven.com/a/rusty_metal_02 | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `wooden_rough_planks` | Poly Haven — https://polyhaven.com/a/wooden_rough_planks | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `forest_ground_04` | Poly Haven — https://polyhaven.com/a/forest_ground_04 | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Texture `pine_bark` | Poly Haven — https://polyhaven.com/a/pine_bark | CC0 1.0 | JPG 1k (diffuse, normal, roughness) | Ground, roads, walls, roofs, props | Not required |
| Model `Barrel_01` | Poly Haven — https://polyhaven.com/a/Barrel_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `wooden_crate_01` | Poly Haven — https://polyhaven.com/a/wooden_crate_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `old_military_crate` | Poly Haven — https://polyhaven.com/a/old_military_crate | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `metal_toolbox` | Poly Haven — https://polyhaven.com/a/metal_toolbox | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `medical_box` | Poly Haven — https://polyhaven.com/a/medical_box | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `metal_trash_can` | Poly Haven — https://polyhaven.com/a/metal_trash_can | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `old_tyre` | Poly Haven — https://polyhaven.com/a/old_tyre | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `steel_frame_shelves_01` | Poly Haven — https://polyhaven.com/a/steel_frame_shelves_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `metal_office_desk` | Poly Haven — https://polyhaven.com/a/metal_office_desk | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `painted_wooden_cabinet` | Poly Haven — https://polyhaven.com/a/painted_wooden_cabinet | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `drawer_cabinet` | Poly Haven — https://polyhaven.com/a/drawer_cabinet | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `utility_box_01` | Poly Haven — https://polyhaven.com/a/utility_box_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `sofa_02` | Poly Haven — https://polyhaven.com/a/sofa_02 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `trashbag` | Poly Haven — https://polyhaven.com/a/trashbag | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `wooden_military_crate` | Poly Haven — https://polyhaven.com/a/wooden_military_crate | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `ammo_box` | Poly Haven — https://polyhaven.com/a/ammo_box | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `service_pistol` | Poly Haven — https://polyhaven.com/a/service_pistol | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `bolt_action_rifle_7_62` | Poly Haven — https://polyhaven.com/a/bolt_action_rifle_7_62 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `machete` | Poly Haven — https://polyhaven.com/a/machete | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `crowbar_01` | Poly Haven — https://polyhaven.com/a/crowbar_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `wooden_axe` | Poly Haven — https://polyhaven.com/a/wooden_axe | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `portable_generator` | Poly Haven — https://polyhaven.com/a/portable_generator | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `security_camera_01` | Poly Haven — https://polyhaven.com/a/security_camera_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `portable_searchlight` | Poly Haven — https://polyhaven.com/a/portable_searchlight | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `rollershutter_door` | Poly Haven — https://polyhaven.com/a/rollershutter_door | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `russian_food_cans_01` | Poly Haven — https://polyhaven.com/a/russian_food_cans_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `covered_car` | Poly Haven — https://polyhaven.com/a/covered_car | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `street_lamp_01` | Poly Haven — https://polyhaven.com/a/street_lamp_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `concrete_road_barrier_02` | Poly Haven — https://polyhaven.com/a/concrete_road_barrier_02 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `fern_02` | Poly Haven — https://polyhaven.com/a/fern_02 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `weed_plant_02` | Poly Haven — https://polyhaven.com/a/weed_plant_02 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `hand_truck` | Poly Haven — https://polyhaven.com/a/hand_truck | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `industrial_storage_cart` | Poly Haven — https://polyhaven.com/a/industrial_storage_cart | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `plastic_crate_02` | Poly Haven — https://polyhaven.com/a/plastic_crate_02 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `wooden_crate_02` | Poly Haven — https://polyhaven.com/a/wooden_crate_02 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `propane_tank` | Poly Haven — https://polyhaven.com/a/propane_tank | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `tree_stump_01` | Poly Haven — https://polyhaven.com/a/tree_stump_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `WetFloorSign_01` | Poly Haven — https://polyhaven.com/a/WetFloorSign_01 | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| Model `fire_hydrant` | Poly Haven — https://polyhaven.com/a/fire_hydrant | CC0 1.0 | glTF 1k | World props, weapons, foliage | Not required |
| 73 UI icons (list below) | game-icons.net — https://game-icons.net (GitHub game-icons/icons) | CC BY 3.0 | SVG, recoloured white | HUD, inventory, loot, build menu | **Required** — see Credits |

## Made in code (not downloaded)

Grass cards, bark and leaf canopies, cardboard, the clothing/rot/blood shader on characters,
shopping carts, utility poles and wires, road signs, rubble piles, buildings, the airfield and farm,
all vehicles (sedans, police cars, the pickup truck, the dirt bike and the rescue helicopter: shaped
bodies with wheel arches, glass, lights and moving wheels/rotors),
the bunker, build-mode structures, rain and lightning, and all sound effects (Web Audio synthesis).

## Known gaps

- **Vehicles** are built in code. No free realistic car, bike or helicopter models could be
  downloaded without an account: the CC0 packs (Quaternius Cars, Kenney Car Kit) are
  cartoon-style, and the realistic ones (Sketchfab, Fab) need a sign-in. The code-built bodies
  have proper silhouettes; swapping in licensed models later only needs new meshes.
- **Animals** are low-poly (Quaternius style), a little simpler than the characters.

## Credits (shown in game)

Characters, animals and animations by Quaternius (CC0). Textures, models and sky by Poly Haven (CC0).
Icons by delapouite, john-colburn, lorc, sbed, skoll from game-icons.net, licensed CC BY 3.0
(https://creativecommons.org/licenses/by/3.0/).

## Icon list

| File | game-icons.net source (author/name) |
|---|---|
| `health.svg` | delapouite/heart-beats |
| `stamina.svg` | lorc/lightning-frequency |
| `food.svg` | lorc/meat |
| `water.svg` | sbed/water-drop |
| `rest.svg` | delapouite/night-sleep |
| `noise.svg` | lorc/radar-sweep |
| `weight.svg` | delapouite/weight |
| `sun.svg` | lorc/sun |
| `cloud.svg` | lorc/cloudy-fork |
| `rain.svg` | lorc/raining |
| `storm.svg` | lorc/heavy-rain |
| `moon.svg` | lorc/moon |
| `night.svg` | lorc/night-sky |
| `compass.svg` | lorc/compass |
| `fist.svg` | lorc/fist |
| `kitchen_knife.svg` | lorc/bowie-knife |
| `lead_pipe.svg` | delapouite/lead-pipe |
| `baseball_bat.svg` | delapouite/baseball-bat |
| `nightstick.svg` | delapouite/baseball-bat |
| `crowbar.svg` | delapouite/crowbar |
| `machete.svg` | lorc/machete |
| `spiked_bat.svg` | delapouite/baseball-bat |
| `fire_axe.svg` | lorc/fire-axe |
| `service_pistol.svg` | john-colburn/pistol-gun |
| `revolver.svg` | skoll/revolver |
| `pump_shotgun.svg` | delapouite/sawed-off-shotgun |
| `hunting_rifle.svg` | skoll/winchester-rifle |
| `patrol_carbine.svg` | skoll/ak47 |
| `ammo.svg` | lorc/bullets |
| `bandage.svg` | lorc/bandage-roll |
| `rag_bandage.svg` | lorc/bandage-roll |
| `splint.svg` | lorc/broken-bone |
| `painkillers.svg` | lorc/pill |
| `disinfectant.svg` | lorc/round-bottom-flask |
| `antibiotics.svg` | delapouite/medicines |
| `first_aid_kit.svg` | delapouite/first-aid-kit |
| `trauma_kit.svg` | lorc/syringe |
| `canned_beans.svg` | delapouite/jelly-beans |
| `chips.svg` | delapouite/chips-bag |
| `energy_bar.svg` | delapouite/canned-fish |
| `raw_meat.svg` | lorc/meat |
| `cooked_meat.svg` | lorc/meat |
| `field_ration.svg` | delapouite/canned-fish |
| `bottled_water.svg` | delapouite/water-bottle |
| `soda.svg` | delapouite/water-bottle |
| `dirty_water.svg` | lorc/drop |
| `coffee.svg` | delapouite/coffee-cup |
| `scrap_metal.svg` | delapouite/metal-plate |
| `wood_planks.svg` | delapouite/wood-pile |
| `nails.svg` | lorc/nails |
| `cloth.svg` | delapouite/rolled-cloth |
| `duct_tape.svg` | delapouite/sewing-string |
| `copper_wire.svg` | delapouite/wire-coil |
| `battery.svg` | lorc/processor |
| `electronics.svg` | lorc/circuitry |
| `fuel_can.svg` | delapouite/jerrycan |
| `gunpowder.svg` | delapouite/powder-bag |
| `circuit_board.svg` | lorc/circuitry |
| `generator_parts.svg` | delapouite/power-generator |
| `repair_kit.svg` | lorc/spanner |
| `flashlight.svg` | delapouite/flashlight |
| `small_backpack.svg` | delapouite/backpack |
| `hiking_pack.svg` | delapouite/backpack |
| `bleeding.svg` | lorc/bleeding-wound |
| `sprain.svg` | lorc/broken-bone |
| `infection.svg` | lorc/virus |
| `wall.svg` | delapouite/brick-wall |
| `door.svg` | delapouite/door |
| `barricade.svg` | lorc/barbed-wire |
| `repair.svg` | lorc/hammer-nails |
| `dismantle.svg` | lorc/gears |
| `campfire.svg` | lorc/campfire |
| `box.svg` | delapouite/cardboard-box-closed |
