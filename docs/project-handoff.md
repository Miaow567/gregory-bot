# Gregory project handoff

Gregory is a cooperative Hanabi bot for Hanab Live. The owner wants to run three bots from their Mac, play as the fourth seat, and get updates through GitHub. The destination is [Miaow567/gregory-bot](https://github.com/Miaow567/gregory-bot). The owner has opened a local Codex chat with access to their Gregory folder.

## First task in the local checkout

1. Find the project root using `package.json`. Check `src/constants.js` for `BOT_VERSION = '1.19.0-gregory'`. The existing folder may be an older download. The tested baseline is the [Gregory 1.19.0 release ZIP](https://chatgpt.com/library?file_id=libfile_9931d9914190819188da504c1ba489ff&account_id=personal). Preserve the owner's local changes if importing it.
2. Check the current Git status and the destination history. Publish the verified source to `Miaow567/gregory-bot` using the owner's GitHub login on the Mac. Use an initial commit for an empty repo, or integrate with the existing branch and preserve its commits. Retain `LICENSE` and `NOTICE.md`.
3. Keep the Mac's `.env` and its Hanab Live account credentials local. Track `.env.template` with placeholders. The release's `.gitignore` covers `.env`, `node_modules/`, and `seeds/`. Check the staged file list before publishing.
4. Save this handoff as `docs/project-handoff.md` so future Codex chats can read it from the repo. Report the branch, commit or pull request, and validation results.

The 1.19.0 release ZIP has SHA-256 `705c6fd2691eee0d43b27bffe28d47af476dca4b42b964a7d7bc5c78286a9a08`. The previous workspace prepared the release and tested it locally. The status of the owner's checkout and GitHub repo should come from the local Codex chat.

## What the owner wants to preserve

- Every H-Group level from 1 through 25 remains selectable. Keep level 16 available. Support No Variant and the standard five- and six-suit versions of Rainbow, Black, Pink, Brown, Omni, and Orange. These are 13 tested configurations. Dark and mixed variants have additional conventions.
- Launch three separate Hanab Live bot accounts using the existing `.env`. `npm run gregory:25` sets level 25, `npm run gregory:16` sets level 16, and `npm run gregory -- level=20` is an example of choosing another level. Use Node.js 22.17 or newer. The private commands include `/level` and `/settings`. The table command `/setall HGroup 25` configures the seated bots for the next game.
- Write independent card notes for everyone at the table, including the human. Record inferred identities, the expected next play or reason to wait, and the revealed mistake and needed rank when a card misplays. Describe alternate plays as the bot's own reading. Other players' notes are visible in the shared replay.
- Favor clues whose intended reads are well supported from the receivers' perspectives. Use context to distinguish ordinary finesses, bluffs, ejections, discharges, and trash chop moves. Keep endgame and recovery after mild errors in scope. A ready finesse should play promptly unless the convention at the selected level permits a specific deferral. Possible bluffs require immediate responses.
- Aim for frequent maximum scores in No Variant, Black, and Rainbow. Compare play quality on matched decks and inspect the first avoidable strike or lost critical card. A game that reaches the maximum score can still contain misplays.
- Will Bot is the starting point for the convention engine. Hanab Live's protocol and the H-Group guides describe the intended behavior. Preserve the useful implementation where it fits those rules. [Hanab Live bot documentation](https://github.com/Hanabi-Live/hanabi-live/blob/main/docs/features.md#bots) · [H-Group reference](https://hanabi.github.io/reference) · [Variant conventions](https://hanabi.github.io/variant-specific)

## Project map

| Area | Where to look |
| --- | --- |
| Run the bots | `README.md`, `.env.template`, `scripts/run-gregory.mjs` |
| Login, WebSocket protocol, settings, and reconnect | `src/live/native-bot.ts`, `src/live/protocol.ts`, `src/tools/settings.ts`, `test/live/` |
| H-Group decisions and level gates | `src/conventions/h-group.js`, `src/conventions/h-group/h-constants.js`, `src/conventions/h-group/take-action.js` |
| Clue choice and interpretation | `src/conventions/h-group/clue-finder/`, `src/conventions/h-group/clue-interpretation/` |
| Advanced signals and their timing | `src/conventions/h-group/advanced/clue-context.js`, `clue-signals.js`, `signals.js`, and `priority.js` in the same directory |
| Variant rules and card notes | `src/variants.js`, `src/conventions/h-group/variants/`, `src/conventions/h-group/review-notes.js` |
| Replay and tests | `src/replay.js`, `src/tools/replay-history.js`, `src/self-play.js`, `test/fixtures/replays/`, `test/h-group/replayed-clues.js`, `test/h-group/advanced.js`, `test/h-group/finesse-deferral.js` |
| Convention and benchmark history | `docs/conventions.md`, `docs/convention-audit.md`, `docs/strikeout-review.md`, `docs/score-and-strike-review.md`, `docs/level-25-review.md` |

## Replays that motivated earlier fixes

| Replay | Reading to preserve |
| --- | --- |
| [2080923, turn 29](https://hanab.live/shared-replay/2080923#29) | The two-1 clue in Pink is a Trash Chop Move. Require an actual justified play response before reading an Unknown Trash Discharge. |
| [2080948, turn 39](https://hanab.live/shared-replay/2080948#39) | The ordinary Pink finesse has an available connection. It takes precedence over a speculative Pestilent Double Bluff. |
| [2081161](https://hanab.live/shared-replay/2081161) | All seats read the 5 Stall. The later play decision should leave the suspect blind slot alone. |

These replays ship in `test/fixtures/replays/`. The 1.19 level-25 review documents the later fixes for the same timing issue in a seeded game, a direct Green fix clue, Priority preserving the starting-hand order of clued 1s and Order Chop Moves, 5 Pull follow-ups, competing Ignition responses, Pink 5 Saves and bluff focus, and Orange 5 Stall ranking for hands without chop. The docs also flag limited coverage of compound Bad Chop Move Ejections, Paused Priority, and some Orange combinations. [5 Tech](https://hanabi.github.io/level-19) · [Unnecessary Moves](https://hanabi.github.io/level-24) · [Priority](https://hanabi.github.io/level-25)

## Next gameplay work

After establishing the GitHub baseline, use these four-player, level-25 cases to reproduce the major open issues. `turns` in the replay command counts completed moves. For the state immediately before turn 10, pass `turns=9`. `index` is zero-based. The four-seat self-play order is Alice, Bob, Cathy, Donald.

| Case | 1.19 result | First position to inspect |
| --- | --- | --- |
| Black (5 Suits), seed 202 | 8/25, strikeout | Bob, index 1, turn 10. He plays Yellow 3 as Yellow 1 after the later Yellow clue leaves an old inference live alongside a competing prompt. Check the giver's clue options and what Bob can know. |
| Rainbow (6 Suits), seed 201 | 14/30, strikeout | Bob, index 1, turn 30. The rank clue one turn earlier creates competing Finesse and Bluff readings. The later strikes may depend on this first failure. |
| Orange (6 Suits), seed 201 | 15/30, strikeout, down from 30/30 in 1.18 | Alice, index 0, turn 37. The opening 1s are played in a different order in 1.19. Later, Alice carries a Blue 3 inference on Blue 2 after another Blue 2 plays. Compare the clue and the updates after the intervening plays in the acting seat's view. |
| Pink (6 Suits), seed 201 | 10/30, strikeout | Cathy, index 2, turn 19. Inspect this first strike before treating the later strikes on turns 22 and 33 as independent bugs. |
| No Variant, seed 735 | 25/25 with two strikes | Cathy on turn 27 and Alice on turn 37. Both remaining strikes involve Gentleman's Discard readings. Keep the 5 Stall and direct Green fix earlier in this game. |

Example for the Black case. The self-play command writes `seeds/202.json`. Copy or rename that file before running another variant with seed 202 if you want both recordings.

```sh
npm run self-play -- 'variant=Black (5 Suits)' players=4 level=25 seed=202 games=1
npm run replay -- file=seeds/202.json level=25 index=1 turns=9
```

Inspect the actor's view with their hand hidden. For a proposed clue, check the giver, the focus, the history of touches and chop moves, the responses already expected from other seats, and whether each seat can read the proposed signal. Card order numbers stay stable as draws change slots. Check the variant's touch rules and Orange's play/discard inversion when interpreting recordings. Compare alternative clues on the same recorded position, add a focused regression for the rule being corrected, then compare full-game outcomes across the changed case and the other variants.

## Verified baseline

- The final 1.19 matrix finished 27 level-25 games across all 13 configurations. All three No Variant decks scored 25/25. Rainbow (5 Suits) seed 201 reached 25/25. The matrix had seven strikeouts, and six-suit Orange seed 202 completed at 26/30 after the earlier engine error was fixed. `docs/level-25-review.md` lists every score and strike turn.
- Final checks passed TypeScript, ESLint, 76 targeted convention and replay tests, and 28 live tests. The live suite includes 26 tests that launch three bot processes and exercise the Hanab Live protocol and card notes against a local fixture. They cover both levels 16 and 25 across the supported configurations.
- Two solver tests reached their time limit during a broader run that overlapped the benchmark. All five endgame tests passed in an isolated rerun. If a solver test times out under load, rerun `test/h-group/h-endgames.js` on its own and compare the result.

Use these checks for the first import. `npm test` runs the broader suite.

```sh
npm ci
npm run check
npm run lint
npm run test:live
node --experimental-strip-types --test test/h-group/advanced.js test/h-group/replayed-clues.js test/h-group/finesse-deferral.js
```
