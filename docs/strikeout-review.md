# Gregory 1.17 strikeout review

I replayed all 21 strikes from the seven 1.16 benchmark strikeouts. All games had four seats. The seed was 201 at level 16. The level-25 Pink game used seed 202. Turn numbers count from the first player action. Each bot replayed the same deal with its own hand hidden.

For the clue experiments below, I replaced one move with the named legal clue and let all four unmodified 1.16 bots choose the subsequent moves through the cited turn. A successful branch can change later draws, discards and clues. Avoiding a strike through the named turn shows that a better line was available at that point. Full game scores come from separate runs of the updated policy with no forced clues.

## Every original strike

| Game and turn | What caused the strike | Clue experiment or repair |
| --- | --- | --- |
| Black 5, 11 | Cathy played Green 1 as Red 2. Donald's turn-8 rank 3 to Alice intended a delayed Red 3, with Bob's Red 1 and Alice's older Red 2. Cathy assigned the missing Red 2 to her own finesse position. | Red to Alice on turn 8 touches both red cards and avoids both early strikes through turn 13. Yellow to Cathy is another safe line over that window. |
| Black 5, 13 | Alice played Yellow 2 as Red 2 or Green 2. The same turn-8 clue still looked like a possible Self-Finesse or bluff after Alice played Black 2 and Bob played Red 1. | The turn-8 Red clue avoids this second strike too. The intermediate Black 2 and Red 1 plays alone give weak evidence about where Red 2 sits. |
| Black 5, 41 | Alice played Yellow 5 as a possible Yellow 4 after Cathy's turn-39 Blue 1 discard. Blue 1 was Cathy's privately known trash. Alice incorrectly read that discard as positional. | Green to Donald on turn 37 avoids the later strike. Changing the turn-40 clue alone failed in the tested branch. Gregory now checks the discarder’s first privately known trash before calling a positional play. |
| Brown 5, 40 | Donald played a clued Brown 4 as Brown 2. An earlier Brown clue touched Brown 1 and Brown 4. Donald's private inference later eliminated Brown 4 and he chose an ordinary play. Some observers interpreted the failed play as positional. | Changing Cathy's turn-39 clue to Brown, Red, Yellow or rank 4 to Alice still led to the same strike. The fault is in Donald’s existing inference and was still observed in the full rerun. |
| Brown 5, 47 | Cathy played Red 4 as Red 3. Alice's turn-45 rank 4 to Donald was a Distribution Clue for the other Red 4. Cathy’s own older Red 4 fell out of her inferences. | Rank 4 to Bob on turn 45 keeps the Green 4 play and avoids the strike through turn 47. Rank 5 to Cathy also works over that window. The duplicate Red 4 error remains possible. |
| Brown 5, 58 | Bob blind-played a chop-moved Brown 1 as Brown 2 on the last strike. The endgame solver found no winning strategy, then a fallback reused a card already excluded by the normal risk check. | The tested turn-57 rank 5 to Cathy still leads to the strike. The repaired fallback considers only eligible playable cards and chooses Brown to Alice when replaying turn 58. |
| Rainbow 6, 28 | Donald played another Green 1 as Green 3. Alice's turn-21 Green clue to Bob looked like a Locked Hand Save to Alice, and a route through Green 1 and Green 2 to Donald. | The rank 4 alternative at turn 21 still strikes. Earlier, Yellow to Alice on turn 20 touches Rainbow 4 alone and avoids the strike through turn 28. |
| Rainbow 6, 31 | Cathy still had a Green 3 hypothesis from turn 21 and played Yellow 4. The false connection survived Donald's unrelated strike. | Rank 3 to Cathy on turn 30 clears the immediate failure in the replay. Several other legal clues on turn 30 leave it in place. |
| Rainbow 6, 34 | Bob played the original Green 4 as Green 3. Alice's rank 1 fix on turn 33 clarified Rainbow 1 and left the Green 4 inference exposed. | Green to Donald on turn 33 calls the real Green 3 and avoids the strike through turn 34. |
| Omni 6, 42 | Bob played Blue 1 as Red 3. Cathy’s earlier rank 1 fix and the emergency discard that followed gave the bots different chop notes. Alice intended to save Yellow 4 with rank 4 on turn 41. Bob read a Self-Finesse. | Rank 1 to Bob on turn 41 produces a Trash Chop Move and avoids both strikes through turn 44 in the replay. Yellow to Bob still causes two strikes. The earlier trash fix now takes precedence over stalling. |
| Omni 6, 44 | Donald played Red 1 as Yellow 2. His view of the turn-41 clue still needed a blind Yellow 2 before Alice's known Yellow 3. | The turn-41 rank 1 alternative avoids the follow-on strike too. |
| Omni 6, 47 | Alice's rank 4 to Donald on turn 45 looked like a Double Bluff to Cathy. Bob played Purple 2 on the first response and Cathy incorrectly played Red 2 on the second. | Rank 5 or rank 2 to Bob on turn 45 keeps the Purple 2 play and avoids the strike. The clue finder now checks the second responder’s likely signal too. |
| Pink 6, level 25, 26 | Bob played Green 1 as Purple 3. Alice's turn-21 rank 4 to Bob was a save. Bob also retained a speculative Self-Finesse for Purple 4 after Donald played Purple 2. | Green to Bob on turn 21 touches the threatened Green 4 and avoids the strike. The recipient now keeps a plausible rank save without inventing the remaining blind play in their own hand. |
| Pink 6, level 25, 47 | Cathy played a previously stalled Purple 5 as Green 5 after Bob played Green 4. The rank-5 clue had left several suits open and subsequent Good Touch inferences narrowed it incorrectly. | Pink to Alice on turn 42 changes the action sequence and avoids the strike through turn 47. The turn-43 alternatives Pink and rank 1 to Alice still produce the Purple 5 misplay. |
| Pink 6, level 25, 57 | Alice played Green 2 after a false Gentleman's Discard from Donald. Donald's turn-56 Red 3 discard was ordinary in his own view. Alice marked her newest card as the transferred Red 3, which was actually in her next slot. | Yellow to Donald on turn 55 gets him to play Yellow 5 and avoids the discard and follow-on strike. Rank 5 to Donald also works. A Pink clue to Alice still strikes. |
| Brown 6, 35 | Bob's turn-34 Yellow clue touched two Yellow 4s and Yellow 3. Bob intended a normal connection through Cathy's Yellow 2. Cathy read an Unknown Dupe Discharge and played Green 1 from her third finesse position. | Rank 3 to Alice connects through the real Yellow 2. The updated bot chooses this on the original position. The replay gains three points with zero strikes through turn 37. |
| Brown 6, 37 | Alice played a Yellow 4 as Yellow 2. The initial clue and the failed response left her with the wrong Yellow 2 assignment. | Rank 3 to Alice on turn 34 also prevents this second strike, with Alice playing Yellow 3 on turn 37. |
| Brown 6, 68 | Donald played Brown 5 as Brown 4 after interpreting Bob's turn-66 discard of a now-trash chop-moved Purple 3 as positional. Brown 4 was in Donald's next slot. | Brown to Donald on turn 66 gets him to play the actual Brown 4 on turn 68. Recluing Brown a turn later in the tested branch still leaves the false positional play. |
| Pink 6, level 16, 42 | Bob had already played Yellow 2 into Alice's turn-37 bluff. Cathy discarded its focus, Blue 2, and Bob later tried to answer the old bluff with Blue 4. | Yellow to Bob on turn 37 gets Yellow 2 directly and avoids the strike. The engine now retires an outstanding ordinary connection when its focus leaves the hand. |
| Pink 6, level 16, 58 | After Purple to Bob on turn 55 touched Purple 5 and a chop-moved Purple 3, Donald correctly played Blue 3 into the bluff. Bob then played the dead Purple 3 as Purple 4. | A legal rank 3 to Bob on turn 55 avoids the strike through turn 58, with mixed readings and some loss of tempo. Cluing Blue to Donald instead still leads to the Purple 3 strike. The misleading older chop-move inference is the risk in this position. |
| Pink 6, level 16, 67 | Alice's turn-65 rank 4 touched playable Purple 4 and spent Yellow 4. Cathy assigned Purple 4 to Yellow 4 and the endgame solver trusted that inference. | Purple to Cathy on turn 65 gets the real Purple 4 on turn 67, with all four seats reading a play. |

## Changes in the bot

The clue finder estimates how the responding seats could interpret advanced signals and checks their predicted steps against cards the giver can see. It rejects a clue when a modeled immediate response would use the wrong visible card or fail to play. The role check uses the giver’s existing information and masks each responder's own card identities when classifying the clue.

An ordinary connector stops being an obligation once its focus leaves the hand. A Reverse Trash Finesse can still resolve after the recipient discards the focus. A plausible rank save no longer creates a speculative blind play in the recipient’s own hand. A positional response accounts for privately known trash and for the routine discard of a chop-moved card that has become trash. The final-round fallback uses the same last-strike restrictions as ordinary play selection. A Pink or Omni rank fix for known trash can apply during stalling.

The replay experiments also found a crash while considering a Scream Discard for a player with no chop. Gregory now checks that a chop card is available before simulating the save.

[H-Group emergency discards](https://hanabi.github.io/level-7) · [Endgame positional signals](https://hanabi.github.io/level-8) · [Special discards](https://hanabi.github.io/level-10) · [Pink conventions](https://hanabi.github.io/variant-specific/pink) · [Omni conventions](https://hanabi.github.io/variant-specific/omni)

Reproduce the Brown six-suit turn-34 decision from Bob’s seat.

```sh
npm run replay -- file=test/fixtures/replays/strike-brown-6-16.json level=16 index=1 turns=33
npm run self-play -- 'variant=Brown (6 Suits)' level=16 players=4 seed=201 games=1
```

## Fixed-seed reruns

The same 17 seeded decks produced 7 strikeouts in 1.16 and 0 in 1.17. Scores rose in 7 games. The first seven rows are the original strikeout games.

| Variant | Level | Seed | 1.16 score | 1.17 score | 1.16 strikes | 1.17 strikes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Black (5 Suits) | 16 | 201 | 12/25 | 18/25 | 3 | 2 |
| Brown (5 Suits) | 16 | 201 | 20/25 | 21/25 | 3 | 2 |
| Brown (6 Suits) | 16 | 201 | 26/30 | 29/30 | 3 | 1 |
| Rainbow (6 Suits) | 16 | 201 | 11/30 | 30/30 | 3 | 0 |
| Omni (6 Suits) | 16 | 201 | 13/30 | 30/30 | 3 | 2 |
| Pink (6 Suits) | 16 | 201 | 26/30 | 30/30 | 3 | 0 |
| Pink (6 Suits) | 25 | 202 | 17/30 | 28/30 | 3 | 0 |
| No Variant | 1 | 733 | 24/25 | 24/25 | 1 | 1 |
| No Variant | 10 | 734 | 25/25 | 25/25 | 1 | 1 |
| No Variant | 16 | 201 | 24/25 | 23/25 | 2 | 2 |
| No Variant | 25 | 735 | 22/25 | 22/25 | 2 | 2 |
| Rainbow (5 Suits) | 16 | 201 | 25/25 | 25/25 | 0 | 0 |
| Black (6 Suits) | 16 | 201 | 30/30 | 30/30 | 1 | 1 |
| Pink (5 Suits) | 16 | 201 | 24/25 | 24/25 | 0 | 0 |
| Omni (5 Suits) | 16 | 201 | 24/25 | 24/25 | 1 | 1 |
| Orange (5 Suits) | 16 | 201 | 25/25 | 25/25 | 0 | 0 |
| Orange (6 Suits) | 16 | 201 | 30/30 | 30/30 | 0 | 0 |

The fixed seeds still include wrong inferences and strikes. These runs measure the behaviour on those decks.

On Node.js 22.17.0, 684 tests passed and three were skipped. These results include 14 local three-bot WebSocket scenarios and an isolated rerun of the two endgame tests that timed out under concurrent benchmark load. Type checking and lint passed.
