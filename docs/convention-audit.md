# Gregory 1.16 convention audit

This audit reviewed the H-Group chapters through level 25, the guides for the six supported variant families, and the code paths that interpret and select moves. The table names the rule families reviewed and the cases exercised by the regression suite. The cases cover both giving and reading clues where fixtures exist. [H-Group reference](https://hanabi.github.io/reference) · [Variant-specific conventions](https://hanabi.github.io/variant-specific)

## Review by level

| Level | Rules reviewed | Representative checks |
| --- | --- | --- |
| 1 | Chop, focus, Good Touch, saves, minimum value, prompt and finesse, notes, rewind and empathy | Focus on chop versus a fresh touch, visible duplicates on 2 saves, unclued plays, and the first discard. |
| 2 | 5 Stalls, multiple prompts and finesses, reverse and self-finesses, wrong prompts and strike recovery | Early 5 Stall with a playable clue available, staged reverse and self-finesses, protection from stomping, and cancellation after a revealed card. |
| 3 | Multiple 1s, fixes and reclues, Sarcastic Discards, efficiency, tempo and Information Lock | 1 play order, fixes that touch several cards, and identification of a duplicate after a discard. |
| 4 | Trash, 5 and Order Chop Moves, prompts on moved cards and accidental moves | Retouch without fresh chop movement, a moved card followed by a new clue, and Pink Promise for the 5 one away from chop. |
| 5 | Hidden, layered, clandestine, queued and ambiguous finesses, Guide Principle and urgency | Multiple stacked inferences, uncertain prompts, an imminent 5 save that can defer a finesse, and a routine 2 save that yields to the finesse. |
| 6 | Valuable and non-valuable tempo, Tempo Clue Chop Moves, focus shifting and discard modulation | Tempo and chop movement with several clued cards, single-card exceptions and focus transitions. |
| 7 | Scream, Shout and Generation Discards, riding, and blind plays on moved cards | Emergency stall following both Scream and Shout, including generation and the updated chop. |
| 8 | Last round, positional discards and misplays, distribution, pace and burning | Single and double positional signals, final-round finesse priority, playable cards left to draw and a solvable endgame that needs a clue. |
| 9 | Stall severity and precedence, DDA, fill-in, locked hands, anxiety and eight clues | Available alternative clues, locked-hand responses, and stalls when tempo or DDA changes priorities. |
| 10 | Gentleman's and Baton Discards, layered, Sarcastic, Certain and Composition Finesses | Baton transfers, Composition Finesse and effects of ordinary Sarcastic Discards on a prior connection. |
| 11 | Bluff seat, Self-Bluffs, already-clued connections, Bob's Truth, Guide and Occam's Razor | Invalid bluff targets, queued and prompt restrictions, and plays where an ordinary connection takes precedence. |
| 12 | Asymmetry, duplication responsibility, selfish and ego clues, stale 1s and focus inversion | Focus inversion with negative information at the level boundary and a stale duplicate 1 after the opening discard. |
| 13 | 3, Critical Colour, Hard, Hard 3, Known and Good Touch Bluffs | Intermediate bluff candidates, immediate responses and valid targets through known connections. |
| 14 | Trash order, Shout Discard Order, Trash Push prompts and finesses, reverse trash and forced Gentleman's Discard | Trash play versus chop movement, Trash Push focus and preservation of useful clued cards. |
| 15 | Double, Hard Double and Pestilent Double Bluffs, deferral and the two-play limit | Both responding seats, missing finesse position, a missed immediate response, expiration and correction of a provisional self-finesse. |
| 16 | 5 Colour Ejections, Unknown Trash and Unknown Dupe Discharges | Second and third finesse positions, in-hand versus cross-hand duplicates, useful side touches and a live Trash Chop Move that previously triggered a discharge. |
| 17 | Duplicitous value, blind and tempo plays, Assisted Trash Chop Move and both Time Travel forms | Direct focus played as a duplicate and the resulting chop move. |
| 18 | Discard and double-discard elimination, 2 elimination, single-outs, riding, finesses and trash touches | Narrowing by negative clues, elimination plays and their interaction with chop focus. |
| 19 | Low-score rank 5, Early 5's Chop Move, 5 Pull and its routes, 5 Number Ejection and Discharge | Rank versus colour play at the score boundary, a nonplayable pull target, Pink Promise, chop saves, number ejections and the later finesse position. |
| 20 | Occupied, Out-of-Order, Suboptimal and No-Information moves | Fix arriving before the intended play, reverse connection before a fix, and preserving identity of useful side touches. |
| 21 | Replay, Trash, Poke, Chop Move and Bomb Ignitions | Replay ignition with two responders and chop-move ignition confirmed by a blind play. |
| 22 | Phantom playables, Sacrifice, Echo Scream, Composition and Rebellious Discards | Echo past a loaded player to protect a critical card. |
| 23 | 4 Charm, Blaze Discard and Hesitation Blind-Play | Fourth position only when Double Bluff is unavailable and Blaze at the original finesse index. |
| 24 | Unnecessary trash moves, ignitions, chop moves and pushes | An off-chop trash finesse that also moves chop. |
| 25 | Priority ordering, prompts, finesses, bluffs, layers, Load, Pause and Trust | Higher-rank Priority Prompt, a successor that has already played, Load Clue on the real focus and a pending Load alongside a ready finesse. |

The regular suites are in `test/h-group/level-*.js` and their subdirectories. `advanced.js`, `finesse-deferral.js` and `replayed-clues.js` contain the newer convention and replay checks. An opening fixture exercises the legal-move path at every level. Some compound signals still need dedicated fixtures, especially reverse and clandestine 5 Pulls, the Bad Chop Move Ejection follow-up and layered Paused Priority.

## Variants and connection checks

| Variant | Focus of the checks |
| --- | --- |
| No Variant | Base focus, saves, prompts, finesse ordering, endgame solver and the reproduced seed 201 Double Bluff. |
| Rainbow | Multi-colour prompts, delayed plays through Rainbow identities and colour focus. Unproven Rainbow finesse ambiguity remains a skipped test. |
| Black | Single-copy accounting, Black 2 and 5 save exceptions and the number-versus-colour distinction. |
| Pink | Pink Promise, 1's Assumption, fixes, positional tempo and the focus of 5 Stalls, 5's Chop Moves and 5 Pulls. Three real replay positions exercise competing readings. |
| Brown | Brown saves and loaded plays, rightmost tempo focus, immediate double clues and positional rank clues. |
| Omni | Rank and colour touches, Soft Good Touch and Mud Clue slot order. The benchmark also exercises an asymmetric chop reading. |
| Orange | Wire play and discard inversion, chop fixes, loaded ranks, Orange finesses, and selected bluff and discharge cases. More combinations of layered discards need fixtures. |

Three independent Gregory processes joined a local Hanab Live protocol fixture for each supported variant and suit count. The fixture checks clue touches, plays, discards, turn ownership, notes and level configuration. Full self-play separately checks every proposed move with the native action validator and compares public state across the simulated seats after each move.

## Replays and rule corrections

| Position | Regression check |
| --- | --- |
| [2080923](https://hanab.live/shared-replay/2080923#29) | A two-1 clue reads as Trash Chop Move and the next bot avoids the unsupported Unknown Trash Discharge play. |
| [2080948](https://hanab.live/shared-replay/2080948#39) | The earlier rank clue keeps the normal connection ahead of a Pestilent Double Bluff. |
| [2081161](https://hanab.live/shared-replay/2081161) | All seats read the 5 Stall. At turn 20, the recipient's slot 1 stays clear of the speculative finesse. |
| No Variant, four seats, level 16, seed 201 | The first play leaves the pending connection available for review. The second blind play corrects the recipient's provisional notes before their turn. |

At level 19, the low-score phase reserves ordinary rank 5 for saves, stalls and special signals. A 5 Pull requires a possible playable card, including the supported delayed cases. Colour plays and normal-score rank 5 plays remain available. Out-of-order fixes and Priority Load Clues also recheck the card's order before acting. [5 Tech](https://hanabi.github.io/level-19) · [Priority](https://hanabi.github.io/level-25)

## Full-game results

The Node.js 22.17.0 release check ran 679 tests, with 676 passing, three existing skips and zero failures. All 14 three-process WebSocket scenarios passed. The opening, replay, endgame and variant checks are included in the full test count.

These 17 games used fixed decks generated from the given seeds. Every run completed with legal wire actions and agreement on the public game state. Some legal decisions still cost strikes. The level-16 No Variant seed 201 improved from a 14/25 strikeout in 1.15 to 24/25 in 1.16. The other seven repeated cases finished with the same scores and outcomes as 1.15.

| Variant | Players | Level | Seed | Score | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| No Variant | 3 | 1 | 733 | 24/25 | Reached the reduced maximum after losing a critical card |
| No Variant | 4 | 10 | 734 | 25/25 | Perfect |
| No Variant | 4 | 16 | 201 | 24/25 | Out of pace |
| No Variant | 4 | 25 | 735 | 22/25 | Out of pace |
| Rainbow (5 Suits) | 4 | 16 | 201 | 25/25 | Perfect |
| Rainbow (6 Suits) | 4 | 16 | 201 | 11/30 | Strikeout |
| Black (5 Suits) | 4 | 16 | 201 | 12/25 | Strikeout |
| Black (6 Suits) | 4 | 16 | 201 | 30/30 | Perfect |
| Pink (5 Suits) | 4 | 16 | 201 | 24/25 | Out of pace |
| Pink (6 Suits) | 4 | 16 | 201 | 26/30 | Strikeout |
| Pink (6 Suits) | 4 | 25 | 202 | 17/30 | Strikeout |
| Brown (5 Suits) | 4 | 16 | 201 | 20/25 | Strikeout |
| Brown (6 Suits) | 4 | 16 | 201 | 26/30 | Strikeout |
| Omni (5 Suits) | 4 | 16 | 201 | 24/25 | Out of pace |
| Omni (6 Suits) | 4 | 16 | 201 | 13/30 | Strikeout |
| Orange (5 Suits) | 4 | 16 | 201 | 25/25 | Perfect |
| Orange (6 Suits) | 4 | 16 | 201 | 30/30 | Perfect |

The six-suit Omni seed contains a remaining ambiguity after an emergency discard. The recipient has moved the Yellow 4 off chop on their own view, then reads the giver's intended 4 Save as a Self-Finesse. Larger samples and dedicated tests of these competing readings would be needed to estimate reliability across a full game.

Reproduce any row from the project directory with the corresponding variant, level, player count and seed.

```sh
npm run self-play -- 'variant=No Variant' level=16 players=4 seed=201 games=1
```
