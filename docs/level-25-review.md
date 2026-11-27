# Gregory 1.19 level 25 review

`npm run gregory:25` starts the three configured accounts at H-Group 25. Levels 1–25 are selectable in the launcher and in the bots' settings before a game. No Variant and the five- and six-suit versions of Rainbow, Black, Pink, Brown, Omni, and Orange use the same launcher.

## Replay checks

| Position | Expected behavior |
| --- | --- |
| No Variant, seed 201, turn 4 | Honor the Order Chop Move chosen from the starting 1s. Priority uses the established order of 1s. |
| No Variant, seed 735, turns 18–20 | Keep the 5 Stall after rewinding an earlier connection. The next seat gives a direct Green fix because the rank fix could call for unrelated blind plays. |
| Pink, six suits, seed 202, turns 48–51 | Treat the first blind play as the Ignition response. A bystander who expected to respond later cancels that reading. |
| Pink, six suits, seed 201, turns 21–23 | Clear a competing Priority call after the next seat attempts the blind response. |
| Pink, five suits, seed 201, turn 19 | A rank 5 Save on chop keeps the matching rank possibilities, including Pink 5, in the recipient's hand. |
| Pink, five suits, seed 202, turn 7 | Skip a bluff whose focused card depends on a predecessor touched by that same clue. |
| Omni, five suits, seed 201, turn 32 | Infer a Priority signal only if the played card and its competing higher-priority option were both believed playable. |
| Orange, six suits, seed 202, turn 16 | Compare rank 5 Stalls even when a hand has no chop. |

The 5 Pull fixtures cover a first blind response before the recipient's turn, a second responder after that turn, and a clandestine play from the responder's original second slot. The recipient waits for the follow-up before committing to the pulled card. The Priority fixtures exercise a genuine prompt, a valid Load Clue, and the exception for a ready finesse.

[5 Tech](https://hanabi.github.io/level-19) · [Unnecessary Moves](https://hanabi.github.io/level-24) · [Priority](https://hanabi.github.io/level-25) · [Pink](https://hanabi.github.io/variant-specific/pink)

## Remaining misreads

- In No Variant seed 735, two Gentleman's Discard readings still cause strikes on turns 27 and 37. The game reaches 25/25.
- In five-suit Black seed 202, Bob plays a Yellow 3 as Yellow 1 on turn 10. The later Yellow clue leaves the older inference live along with a competing prompt. The game strikes out on turn 28.
- In six-suit Rainbow seed 201, the rank clue on turn 29 produces competing Finesse and Bluff readings. The first blind response strikes on turn 30. The game strikes out on turn 39.
- In six-suit Orange seed 201, the revised order of the opening 1s changes the rest of the game. Alice's Blue 2 still carries a Blue 3 inference when another Blue 2 plays. She strikes on turn 37, and the game strikes out on turn 61.

## Full-game results

The four-seat level 25 matrix completed all 27 games across 13 configurations. It reached the maximum score in 6 games and recorded 7 strikeouts. Scores rose in 9 games and fell in 5 of the 26 games that both versions completed.

All three No Variant games reached 25/25. The strike column includes intentional convention plays and unintentional misplays. A maximum score can include strikes.

| Variant | Seed | 1.18 | 1.19 | 1.19 strike turns |
| --- | ---: | ---: | ---: | --- |
| No Variant | 201 | 13/25 | 25/25 | 36 |
| No Variant | 202 | 25/25 | 25/25 | — |
| No Variant | 735 | 21/25 | 25/25 | 27, 37 |
| Rainbow (5 Suits) | 201 | 10/25 | 25/25 | — |
| Rainbow (5 Suits) | 202 | 22/25 | 22/25 | 44, 45 |
| Rainbow (6 Suits) | 201 | 14/30 | 14/30 | 30, 36, 39 |
| Rainbow (6 Suits) | 202 | 28/30 | 28/30 | — |
| Black (5 Suits) | 201 | 22/25 | 21/25 | — |
| Black (5 Suits) | 202 | 8/25 | 8/25 | 10, 14, 28 |
| Black (6 Suits) | 201 | 28/30 | 22/30 | 26 |
| Black (6 Suits) | 202 | 24/30 | 24/30 | — |
| Pink (5 Suits) | 201 | 24/25 | 24/25 | 26 |
| Pink (5 Suits) | 202 | 22/25 | 23/25 | — |
| Pink (6 Suits) | 201 | 6/30 | 10/30 | 19, 22, 33 |
| Pink (6 Suits) | 202 | 30/30 | 28/30 | — |
| Brown (5 Suits) | 201 | 22/25 | 25/25 | — |
| Brown (5 Suits) | 202 | 4/25 | 23/25 | 52, 54 |
| Brown (6 Suits) | 201 | 29/30 | 29/30 | — |
| Brown (6 Suits) | 202 | 26/30 | 26/30 | 51, 60, 72 |
| Omni (5 Suits) | 201 | 12/25 | 24/25 | 25, 33 |
| Omni (5 Suits) | 202 | 19/25 | 19/25 | 16, 50, 54 |
| Omni (6 Suits) | 201 | 25/30 | 25/30 | 43 |
| Omni (6 Suits) | 202 | 27/30 | 25/30 | 19, 49, 73 |
| Orange (5 Suits) | 201 | 25/25 | 25/25 | — |
| Orange (5 Suits) | 202 | 15/25 | 18/25 | 34, 45 |
| Orange (6 Suits) | 201 | 30/30 | 15/30 | 37, 47, 61 |
| Orange (6 Suits) | 202 | Engine error | 26/30 | 16 |

Reproduce a four-seat run from the project directory with the variant and seed from the table.

```sh
npm run self-play -- 'variant=Rainbow (5 Suits)' players=4 level=25 seed=201 games=1
```

## Verification

Verified with Node.js 22.17.0. TypeScript and ESLint passed. The final build passed 76 convention and replay regressions and all 28 live tests. The live tests include 26 three-process WebSocket scenarios covering levels 16 and 25 across every supported variant and verifying card notes.

The broader run passed 714 tests and skipped three existing cases. Two endgame tests reached the solver's time limit during the concurrent benchmark. All five endgame tests passed in an isolated rerun on the final code.

Additional No Variant runs reached 25/25 at level 1 (three seats, seed 733), 24/25 at level 10 (four seats, seed 734), and 25/25 at level 16 (four seats, seed 201).
