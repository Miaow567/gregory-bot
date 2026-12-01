# Convention coverage

The H-Group engine is cumulative. It uses clue focus, positive and negative card information, visible copies, the stacks, each player's available actions, and the turn order to decide how to interpret a signal. It saves the card orders of possible blind plays at clue time so a later draw cannot change the meaning of a response. [H-Group reference](https://hanabi.github.io/reference)

| Level | Rules and interactions in the engine |
| --- | --- |
| 1–11 | Will Bot's core focus, saves, prompts, finesses, chop moves, tempo clues, special discards, endgame and bluff logic. |
| 12 | Focus inversion, stale 1s, asymmetry after the first discard, and duplication responsibility for 2 saves. |
| 13–14 | Intermediate bluffs, trash finesses and bluffs, trash pushes, and trash order chop moves from the core. |
| 15 | Double and Hard Double Bluffs, Pestilent Double Bluffs, and immediate resolution across two turns. |
| 16 | 5 Color Ejections, Unknown Trash and Unknown Dupe Discharges, and distinguishable Trash Push Ejections and Discharges. |
| 17 | Duplicitous play and tempo readings, assisted trash chop moves, and direct and blind Time Travel Chop Moves. |
| 18 | Discard, double discard, 2 and trash-touch elimination, positive and negative single-outs, elimination finesses, and riding deductions. |
| 19 | Early 5's Chop Moves, 5 Pulls and connecting plays, 5 Pull Promises, 5 Number Ejections and Discharges, and their effects on later finesse positions. |
| 20 | Occupied and Suboptimal clues, Out-of-Order fixes, and No-Information Double Bluffs. |
| 21 | Replay, Poke, Trash and Bomb Ignitions, and Chop Move Ignitions. |
| 22 | Echo Scream, Composition, Rebellious and Sacrifice Discards, and protection for some phantom playables. |
| 23 | 4 Charms, Blaze Discards and Hesitation Blind-Plays. |
| 24 | Unnecessary Trash Push Ignition, and chop move and trash push effects of unnecessary trash signals. |
| 25 | Priority ordering, Priority Prompt, Finesse and Bluff, Load Clues, and Trust and layered readings. |

Advanced signals depend on what each player could reasonably know at the time. The engine checks concrete cases for all levels, including position signals, replacement interpretations after a response, and precedence over simpler moves. The level 25 suite exercises a reverse second play and a layered response to a clandestine 5 Pull. More complex combinations, including the multi-step Bad Chop Move Ejection and Paused Priority, have limited coverage. Gregory checks for competing blind responses when evaluating advanced clues. Ambiguous readings can still lead to misplays.

The [convention audit](convention-audit.md) records the checks for each level and variant, replay regressions, and self-play results.

A ready finesse takes priority over routine saves, ordinary plays, and endgame suggestions. From level 5, a certain finesse can wait for an imminent save that the play itself cannot cover, or for another finesse that only the current player can give. A possible bluff calls for an immediate response. [Urgency Principle](https://hanabi.github.io/level-5#urgency-principle-playing-into-finesses-as-soon-as-possible) · [Deferring Bluffs](https://hanabi.github.io/level-15#deferring-a-bluff)

## Live variants

| Variant | Rules in use |
| --- | --- |
| No Variant | Standard focus, saves, prompts, and finesses. |
| Rainbow | Rainbow touches, prompt priority, and colour clue focus. |
| Black | Single-copy counts and Black save rules. |
| Pink | Pink Promise, the 1's Assumption, Pink fixes, and positional tempo. |
| Brown | Colour saves, loaded plays, rightmost tempo focus, immediate double clue inversion, and rank positional clues. |
| White | White cards take rank clues only. The Always Loaded Principle applies to rank 3 and 4 on chop. Three-suit White uses Full Finesse for 5s and skips 3 Bluffs. |
| Omni | Pink conventions, Soft Good Touch, and Mud Clues using eligible cards from oldest to newest. |
| Orange | Inverted play and discard requests, chop fixes, accidental plays from chop, Orange finesses, rank play assumptions, and supported Orange bluffs and discharges. |

White is supported with three to six suits. The other named variants are supported in their standard five- and six-suit forms. Dark and mixed variants have separate rules. Orange's layered discards and less common bluff combinations have limited coverage. [Brown](https://hanabi.github.io/variant-specific/brown) · [White](https://hanabi.github.io/variant-specific/white) · [3 Suits](https://hanabi.github.io/variant-specific/3-suits) · [Omni](https://hanabi.github.io/variant-specific/omni) · [Orange](https://hanabi.github.io/variant-specific/orange)
