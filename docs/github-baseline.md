# GitHub baseline validation

Verified on November 27, 2026, using Node.js 22.17.0 and npm 10.9.2 on the owner's Mac.

## Source

- Destination: [Miaow567/gregory-bot](https://github.com/Miaow567/gregory-bot), branch `main`.
- Preserved the existing initial commit, `49797f3`, as the parent of the import.
- Imported the contents of `gregory-hgroup-bot-1.19.0.zip` at the repository root, so `package.json`, `src/`, and `test/` are directly in the checkout.
- ZIP SHA-256: `705c6fd2691eee0d43b27bffe28d47af476dca4b42b964a7d7bc5c78286a9a08`.
- All 188 extracted release files matched the ZIP byte for byte before import.
- `src/constants.js` reports `BOT_VERSION = '1.19.0-gregory'`.
- Bot source, tests, dependency lockfile, `LICENSE`, and `NOTICE.md` remain identical to the release. The README adds GitHub setup and update commands. The original handoff is saved as [project-handoff.md](project-handoff.md).

## Local checks

| Check | Result |
| --- | --- |
| `npm ci` | Passed; installed the locked dependencies |
| `npm run check` | Passed |
| `npm run lint` | Passed |
| `npm run test:live` | 28 passed, including 26 three-process WebSocket scenarios at levels 16 and 25 across all 13 supported configurations |
| `node --experimental-strip-types --test test/h-group/advanced.js test/h-group/replayed-clues.js test/h-group/finesse-deferral.js` | 76 passed |

The WebSocket suite required permission to bind a localhost port outside the execution sandbox. Its successful run used the local protocol fixture and test credentials. No real Hanab Live account sessions were started. The broader `npm test` suite and full-game benchmark matrix were not rerun for this import; their historical results are in the release reviews.

## Configuration and follow-up

Neither supplied project folder contained a local `.env`. Copy `.env.template` to `.env` in this checkout and fill in the three account passwords before launching. Git ignores `.env`, `node_modules/`, and `seeds/`; the repository includes only the placeholder template.

Gameplay behavior remains the 1.19 release baseline. The known remaining misreads and first positions to investigate are listed in [the handoff](project-handoff.md#next-gameplay-work) and [the level-25 review](level-25-review.md#remaining-misreads).
