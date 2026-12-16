# Play-test results — 16 December 2026

Run in the real game via the debug API, stepping the simulation at a fixed 60 ticks per second
(the in-app browser pane throttles itself to ~5 fps, so real-time frame rates there are meaningless).
"Ground foot speed" is how fast a foot moves while it is planted: ~0 means no foot sliding.

| # | Scenario | Result |
|---|---|---|
| 1 | Standing still | Pass: idle clip, feet still (0.01 m/s) |
| 2 | Walk/jog forward | Pass: jog clip at 3.7 m/s; planted foot 0.0–0.3 m/s (fixed this session: strides were mis-measured) |
| 3 | Diagonal | Pass: body turns to face the diagonal, same gait as forward |
| 4 | Run | Pass: jog clip (3.7 m/s) |
| 5 | Sprint | Pass: sprint clip at 6.4 m/s; drops back to jog when stamina runs out |
| 6 | Turn around | Pass: 180° in 0.35 s, smooth facing blend |
| 7 | Crouch | Pass: crouch idle/walk clips at 1.9 m/s |
| 8 | Enter building | Pass: both doors of Maple Street House; roof cut away, camera never inside a wall |
| 9 | Fight zombie | Pass: walker chased, 5 bat swings to kill, blood spray and pool, bat durability drops, kill counted |
| 10 | Narrow spaces | Pass: 2 m internal doorway at three offsets; walking into a wall or car now stops the legs (fixed: no moonwalking) |
| — | Jump | Fixed: was 1.18 m (floaty), now 0.57 m with start/loop/land clips |
| — | Camera framing | Fixed: player fills 13% of screen height at default zoom (spec 12–18%); max zoom-out reduced 12 m → 10 m |
| — | Zombie speed | Pass: chase speed capped at 3.4 m/s, below the player's 3.7 m/s jog |
| — | Performance | Fixed: the new weed models had added ~15 million triangles; removed/limited (now ~2.5 M from props) |
