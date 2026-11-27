# Gregory 1.18 strike and score review

The 1.17 fixed-seed reruns had 15 strikes across ten games. The review replayed each strike from the bot's seat and checked the giver's visible cards, earlier clues, and waiting connections. The comparisons use the original decks and levels. The four new seeds for each of No Variant, Black and Rainbow use four players at level 16.

## Every strike from the 1.17 reruns

| Game and turn | What the bot thought | What the replay showed |
| --- | --- | --- |
| No Variant, level 1, 17 | Bob played Blue 1 as Yellow 1. | An earlier number-1 clue gave two ancillary 1s the same inference after the other suits played. An optional number-1 clue on turn 2 had overlapped cards Bob might hold. Rank 5 to Cathy on turn 16 saved Red 5 in the branch, but Bob still misplayed. The new opening priority lets Bob play or give an unduplicated clue before that optional multi-touch. |
| No Variant, level 10, 35 | Cathy played an unclued, chop-moved Purple 3 as Green 4. | Her private useful identities had narrowed to Green 4. Purple 3 remained literally possible. Yellow to Alice on turn 34 still left Cathy making the same guess. The chop move now protects the card until actual information establishes a play. |
| No Variant, level 16, 40 | Donald played chop-moved Red 2 as Blue 5. | His private inference had lost other possibilities while the actual card had never been play-clued. A rank-5 save to Cathy on turn 37 let Cathy play Green 3 and avoided the double-strike sequence. |
| No Variant, level 16, 41 | Alice played Purple 3 after a supposed Gentleman's Discard. | Bob had discarded Green 4 as a duplicate. Alice assigned the transfer to her slot 1. Both copies of Green 4 were discarded later in this game. Saving Cathy on turn 37 kept the first Green 4 and gave the team the Green 3 play. |
| No Variant, level 25, 20 | Donald tried a 5 Pull Finesse after a rank-5 clue. | He originally read turn 18 as a 5 Stall. A rewind after Cathy's discard re-evaluated it and invented a blind order. Keeping the original stall removed this strike in a trial. Later clues in that trial caused a fresh strikeout, so the final comparison records the remaining issue. |
| No Variant, level 25, 50 | Bob blind-played Yellow 4 as Red 4. | His real Red 4 had an old Green 4 note. He read the red chain as a blind continuation where other seats saw a prompt. Rank 3 to Cathy on turn 44 avoided the strike through turn 51. |
| Black five suits, 11 | Cathy played Green 1 as Red 2. | Donald's turn-8 rank 3 to Alice looked like several different chains. His planned self-finesse used a slot Alice couldn't identify, and Cathy thought she was meant to supply Red 2. Red to Alice on turn 8 avoided the two strikes through turn 13. |
| Black five suits, 13 | Alice played Yellow 2 as Red 2 or Green 2. | The same turn-8 clue left several hypotheses after Cathy's miss. Rank 4 to Cathy was another tested turn-8 clue that avoided both strikes. The clue finder now checks the target's view when a rank clue needs another seat to play before a blind play in the target's own hand. |
| Black six suits, 22 | Bob played Yellow 3 as Yellow 1. | Cathy intended a 3 Bluff by cluing yellow on turn 19. Bob thought Donald's Green 2 answered the earlier rank-4 clue and read yellow as direct. Green to Donald gave the same Green 2 play and avoided the strike through turn 24. The full game score could fall with that substitution, so the benchmark tracks this separately. |
| Brown five suits, 40 | Donald played Brown 4 as Brown 2. | The same giver had touched his Brown card and later touched another player's Brown cards. Good Touch incorrectly removed the older Brown 4 from Donald's notes. A rank-4 clue on turn 39 took the branch into three strikes. The inference fix keeps the Brown 4 possibility and the later misplay check guards against interpreting a failed useful play as positional. |
| Brown five suits, 47 | Cathy played Red 4 as Red 3. | Three seats saw a Distribution Clue on turn 45. Cathy couldn't see the duplicate in her own hand and used the conventional play reading. Rank 4 to Bob advanced Green 4, followed by Cathy's Green 5. |
| Brown six suits, 54 | Bob played a chop-moved Brown 1 as Red 4. | The lone live inference came from elimination. The card had no literal play information. Red to Bob was unavailable from the preceding seat. Keeping the chop-moved card off the play list resolves the original decision. |
| Omni six suits, 41 | Alice played Blue 2 as Yellow 3. | The turn-35 rank-4 clue expected a prompt on a clued Yellow 3 whose note Alice had as Purple 3. Yellow to Alice changed the sequence but still produced a strike by turn 42. |
| Omni six suits, 55 | Cathy played Omni 2 as Omni 3. | The turn-49 rank-4 clue needed a prompt on an Omni 3. Cathy assigned the prompt to her Omni 2 after a multi-touch blue clue. Red to Donald on turn 49 avoided this strike through turn 56, with fewer plays. |
| Omni five suits, 14 | Bob played Omni 3 as Green 2 or Omni 2. | Green on turn 11 re-touched two Omni cards already touched by rank 2. Rank 3 to Bob on turn 11 allowed the real Omni 2 play and avoided the strike through turn 16. |

## Missing points and deck position

- **No Variant, level 1, seed 733.** Red 5 started in Cathy's hand. The team spent its last clue before the bot's ambiguous 1 play, then Cathy discarded Red 5 with no clue available.
- **No Variant, level 16, seed 201.** The two Green 4s were drawn well before the final round. The team threw both away. Better save timing and the chop-move change let the rerun play through Green 5.
- **No Variant, level 25, seed 735.** Red 4 was dealt at the start. An incorrect Green 4 note blocked the red sequence. Yellow 5 was the 49th card, which also constrained the last round.
- **No Variant, level 16, fresh seed 302.** Green 5 was the 28th card. It stayed in Donald's hand until Green 4 played after his last turn. The missing point came from the sequence and seat order.
- **Black, fresh seed 302.** The multi-touch black clue on turn 5 protected Black 5 on chop in three views. The target inverted the focus and tried to play Black 2 as Black 1. The new reading retains the legitimate Black save.
- **Rainbow, six suits, fresh seed 303.** Two Purple 1s were thought to be live from their clues. A later blind play of Purple 1 exposed the duplicate possibility before the first strike. The new play selection accounts for this evidence on older ancillary rank clues.

An offline search with the actual deck and hands verified that 25/25 was still reachable at three undrawn cards in the original No Variant seed 302 and Black five-suit seed 301. In the original Rainbow six-suit seed 304, the ability to reach 30/30 was already gone by that point. The search tests legal action order and draw timing with full information.

The endgame solver now distinguishes different unfinished stacks in its cache. It checks which players still have a turn, uses the same slot for both recipients of a Double Positional Misplay, and searches for a winning order when an undrawn critical is still feasible. When every remaining turn must score, a bot with a spare strike can use the remaining physical copies to choose a play that gives the visible hands a viable sequence.

In the No Variant seed 304 trial, Cathy had to play Purple 4 immediately. Cluing Green 5 consumed her last turn and left Purple 5 waiting. The final version plays Purple 4, Purple 5, and Green 5 in order for 25/25.

## Strikes still seen in the original benchmark

| Game | Turn | Reading |
| --- | ---: | --- |
| Black five suits | 21 | Donald's rank-2 clue touched a spent Yellow 2. Alice inferred another suit and played it. The earlier turn-8 sequence is gone. |
| Black six suits | 22 | The disagreement over Donald's Green 2 and the Yellow 3 clue still produces the direct Yellow 1 reading. |
| Omni six suits | 47 | Green to Bob on turn 44 left Cathy with an uncertain Green 3 finesse on Red 1. |
| Omni six suits | 55 | The turn-48 discard was read as a positional call on Cathy's Red 2, which she believed could be Red 4, Green 3, or Blue 3. |
| No Variant, level 1 | 50 | Bob pushed an ancillary Green 1 as Green 5 after Green 4 played. The game later reached 25/25. |
| No Variant, level 25 | 20 | The rewind-created 5 Pull obligation still fires in this deck. |
| Pink six suits, level 25 | 51 | A rank-1 clue on turn 48 looked like an Unnecessary Trash Push Ignition to Cathy. She played her unmarked Purple 1 in response. The game reached 30/30. |

[H-Group Black conventions](https://hanabi.github.io/variant-specific/black) · [Focus Inversion](https://hanabi.github.io/level-12#focus-inversion) · [Endgame conventions](https://hanabi.github.io/level-8) · [5 Pull Finesses](https://hanabi.github.io/level-19#the-5-pull-prompt--the-5-pull-finesse)

## Rerun results

The original 17 games went from 15 strikes to 7. The updated runs had 0 strikeouts. Scores rose in 5 games and fell in 5.

| Variant | Level | Seed | 1.17 score | 1.18 score | Strike turns in 1.18 |
| --- | ---: | ---: | ---: | ---: | --- |
| Black (5 Suits) | 16 | 201 | 18/25 | 21/25 | 21 |
| Black (6 Suits) | 16 | 201 | 30/30 | 29/30 | 22 |
| Brown (5 Suits) | 16 | 201 | 21/25 | 25/25 | — |
| Brown (6 Suits) | 16 | 201 | 29/30 | 29/30 | — |
| Omni (6 Suits) | 16 | 201 | 30/30 | 25/30 | 47, 55 |
| Omni (5 Suits) | 16 | 201 | 24/25 | 22/25 | — |
| Orange (5 Suits) | 16 | 201 | 25/25 | 25/25 | — |
| Orange (6 Suits) | 16 | 201 | 30/30 | 30/30 | — |
| Pink (5 Suits) | 16 | 201 | 24/25 | 24/25 | — |
| Pink (6 Suits) | 25 | 202 | 28/30 | 30/30 | 51 |
| Pink (6 Suits) | 16 | 201 | 30/30 | 30/30 | — |
| No Variant | 1 | 733 | 24/25 | 25/25 | 50 |
| No Variant | 10 | 734 | 25/25 | 24/25 | — |
| No Variant | 16 | 201 | 23/25 | 25/25 | — |
| No Variant | 25 | 735 | 22/25 | 21/25 | 20 |
| Rainbow (5 Suits) | 16 | 201 | 25/25 | 25/25 | — |
| Rainbow (6 Suits) | 16 | 201 | 30/30 | 30/30 | — |

### Fresh level-16 seeds

| Variant | Seed | 1.17 score | 1.18 score | Strike turns in 1.18 |
| --- | ---: | ---: | ---: | --- |
| No Variant | 301 | 25/25 | 25/25 | — |
| No Variant | 302 | 24/25 | 25/25 | — |
| No Variant | 303 | 25/25 | 25/25 | — |
| No Variant | 304 | 25/25 | 25/25 | 6 |
| Black (5 Suits) | 301 | 24/25 | 24/25 | — |
| Black (5 Suits) | 302 | 21/25 | 24/25 | 24, 33 |
| Black (5 Suits) | 303 | 23/25 | 23/25 | 41, 45 |
| Black (5 Suits) | 304 | 24/25 | 22/25 | 42 |
| Black (6 Suits) | 301 | 28/30 | 28/30 | 14 |
| Black (6 Suits) | 302 | 26/30 | 30/30 | 18 |
| Black (6 Suits) | 303 | 22/30 | 22/30 | 53, 62 |
| Black (6 Suits) | 304 | 19/30 | 19/30 | 48, 50, 51 |
| Rainbow (5 Suits) | 301 | 23/25 | 23/25 | 10, 32 |
| Rainbow (5 Suits) | 302 | 23/25 | 22/25 | 25, 32 |
| Rainbow (5 Suits) | 303 | 25/25 | 25/25 | — |
| Rainbow (5 Suits) | 304 | 25/25 | 25/25 | — |
| Rainbow (6 Suits) | 301 | 28/30 | 26/30 | — |
| Rainbow (6 Suits) | 302 | 28/30 | 28/30 | 25, 49 |
| Rainbow (6 Suits) | 303 | 8/30 | 30/30 | — |
| Rainbow (6 Suits) | 304 | 29/30 | 30/30 | — |

### Verification

Node.js 22.17.0 passed 694 tests, with three existing skips. That includes 14 local three-bot WebSocket scenarios. Type checking and lint passed. The benchmark replayed the same opening deals and seeds, then reran the final round after the last-turn change. A full standalone replay of No Variant seed 304 also reached 25/25.

To rerun seed 201 with four level-16 players, run the following in the extracted folder.

```sh
npm run self-play -- players=4 level=16 games=1 seed=201
```
