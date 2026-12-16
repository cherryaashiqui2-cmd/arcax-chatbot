# 3D world assets

All files here are free to use with no attribution required.

| Path | Source | Licence |
|---|---|---|
| models/SchoolDesk_01, SchoolChair_01, potted_plant_04, bunsen_burner, vintage_microscope, Barrel_01, wooden_crate_01, street_lamp_01, painted_wooden_bench, moon_rock_01, moon_rock_03, rock_07, ocean_buoy | Poly Haven (https://polyhaven.com/models), glTF 1k; textures downscaled to 512 px | CC0 1.0 |
| models/human/Casual2_Female.glb (converted to binary glTF, unchanged) | Quaternius, Ultimate Animated Character Pack (https://quaternius.com/packs/ultimatedanimatedcharacter.html); file taken from a public CC0 redistribution on GitHub (TheFlameFoundation/MagicWorlds); material colours are tinted at runtime | CC0 1.0 |
| models/human/Casual2_Male.glb (converted to binary glTF, unchanged) | Quaternius, Ultimate Animated Character Pack (https://quaternius.com/packs/ultimatedanimatedcharacter.html); file taken from a public CC0 redistribution on GitHub (TheFlameFoundation/MagicWorlds); material colours are tinted at runtime | CC0 1.0 |
| waternormals.jpg | three.js examples/textures (https://github.com/mrdoob/three.js) | MIT, (c) three.js authors |

Everything else in the world (terrain, sky, trees, buildings, pods, avatar, robot, the Mars rover, the animal cell, the volcano, the arena and the marble tomb) is generated procedurally in src/world/.

## HDRI skies (public/world/hdri) — Poly Haven, CC0 1.0
Each sky ships as the original 1k `.hdr` (image-based lighting) plus a 2k `.jpg` made from the 2k `.hdr` (linear radiance × the measured scale, sRGB-encoded) for the visible background.
- kloofendal_48d_partly_cloudy_puresky: https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky
- kloofendal_overcast_puresky: https://polyhaven.com/a/kloofendal_overcast_puresky
- syferfontein_18d_clear_puresky: https://polyhaven.com/a/syferfontein_18d_clear_puresky

## PBR textures (public/world/tex/<name>/diff|nor|rough.jpg) — Poly Haven, CC0 1.0, 1k (roughness downscaled to 512)
aerial_sand, leafy_grass, forest_floor, large_sandstone_blocks, castle_brick_07, brick_wall_02, laminate_floor_02, asphalt_02, cobblestone_01, cracked_red_ground, dark_rock, marble_01 — https://polyhaven.com/a/<name>
