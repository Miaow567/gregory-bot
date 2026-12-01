# Gregory H-Group bot

Gregory plays cooperative Hanabi on Hanab Live. Choose any H-Group level from **1 to 25** before a game. The bot supports **No Variant**, **White with 3 to 6 suits**, and the **5- and 6-suit** versions of Rainbow, Black, Pink, Brown, Omni, and Orange. [H-Group learning path](https://hanabi.github.io/learning-path) · [Hanab Live bot documentation](https://github.com/Hanabi-Live/hanabi-live/blob/main/docs/features.md#bots)

## Start the three bots at level 25

Open the `gregory-bot` checkout and keep your existing `.env` there. Use Node.js 22.17 or later. For a new checkout, run:

```sh
git clone git@github.com:Miaow567/gregory-bot.git
cd gregory-bot
npm ci
cp .env.template .env
```

Fill in the three account passwords in `.env`, then start the bots:

```sh
npm run gregory:25
```

The launcher uses the account names and passwords from your existing setup. Keep the terminal running while you play. Use `npm run gregory:16` for level 16 or `npm run gregory -- level=20` for another level. To register new accounts with credentials you chose, use `npm run gregory:25 -- --create-accounts`.

To update, stop the launcher with Ctrl+C, then run these commands from the checkout:

```sh
git pull --ff-only
npm ci
npm run gregory:25
```

Your `.env` stays local and is ignored by Git. The original setup and gameplay priorities are recorded in the [project handoff](docs/project-handoff.md).

The [GitHub baseline validation](docs/github-baseline.md) records the imported release and checks performed for this checkout.

## Run the three bots

For a fresh setup, copy the configuration template from the extracted project directory.

```sh
cp .env.template .env
```

In `.env`, fill in `HANABI_PASSWORD1`, `HANABI_PASSWORD2`, and `HANABI_PASSWORD3`. The default names are `greg-bot-1`, `greg-bot-2`, and `greg-bot-3`. Edit the corresponding `HANABI_USERNAME` entries to use different accounts. Set `HANABI_CONTROLLERS` to a comma-separated list of usernames if you want to restrict changes to the bots' settings.

```sh
npm run gregory:25
```

The three accounts run in separate processes. Set `HANABI_USERNAME` and `HANABI_PASSWORD` and use `npm start -- level=25` for one account.

## Play a game

Create a table in one of the supported variants and invite the bots from Hanab Live private chat. Use `/pm greg-bot-1 /join` or append the table password after `/join` for a password-protected table. Repeat for the other accounts.

| Command in the bot's private chat | Effect |
| --- | --- |
| `/level 16` | Select H-Group level 16 for the next game. |
| `/settings HGroup 25` | Select H-Group level 25 for the next game. |
| `/settings` | Show the configured or active level. |
| `/leave` | Leave the current table. |
| `/rejoin` | Reattach to the bot's ongoing game. |

From the table chat, `/setall HGroup 25` applies the same setting to the Gregory bots currently seated there. Start the game after all participants agree on the level. Players can restart a disconnected bot with the same account, and it can restore the active level from its first card note and reconstruct its state from the game history.

## Read the card notes

Each bot writes its own notes on cards across the table. The notes include inferred identities, expected plays, reasons to wait, elimination candidates, and safe discards. If someone misplays, Gregory records the revealed card and what the stack needed on the card they played. When there was a specific play Gregory expected, it also marks that card. Its expectations are based on its own game view and can differ from another player's reading.

Hover over a card in the shared replay to see the bots' notes alongside the players' notes. Hanab Live keeps other players' notes private during active play and makes them available in the replay. [Hanab Live notes](https://github.com/Hanabi-Live/hanabi-live/blob/main/docs/features.md#notes)

## Verify locally

```sh
npm ci
npm run check
npm test
npm run self-play -- 'variant=Orange (5 Suits)' level=25 games=3 players=4 seed=201
```

The WebSocket tests launch three Gregory processes against a local fixture and check their actions and card notes. Self-play runs full games, checks move legality and agreement on the public state, and writes the actions and notes to `seeds/`.

To inspect what the fourth seat would do after the first 19 moves of a saved game, use the replay command. It accepts Hanab Live exports and self-play recordings.

```sh
npm run replay -- file=test/fixtures/replays/2081161.json level=16 index=3 turns=19
```

See [convention coverage](docs/conventions.md) for the advanced rules and the [convention audit](docs/convention-audit.md) for checks by level. The [strikeout review](docs/strikeout-review.md) traces the original benchmark strikes, tested clue alternatives, and the 1.17 results.

The [1.18 strike and score review](docs/score-and-strike-review.md) covers the next 15 strikes, No Variant's lost points, and matched fresh-seed comparisons for No Variant, Black and Rainbow.

The [1.19 level 25 review](docs/level-25-review.md) describes the updated conventions and compares the same decks across the supported variants.
