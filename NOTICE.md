# Source and license

This is a modified version of [Will Hanabi Bot](https://github.com/will-hanabi-bot/hanabi-bot), pinned at commit [7fe96649](https://github.com/will-hanabi-bot/hanabi-bot/commit/7fe96649b09476ed6f5b8f5bd53004ced3b3b396). The original authors and contributors retain their rights in that work. The project and its modifications are provided under the GNU General Public License, version 3. See [LICENSE](LICENSE).

The Gregory changes, prepared November 26, 2026, include H-Group level selection and convention logic through level 25, the native WebSocket client, card review notes, the launcher, and regression tests.

The convention implementation uses the [H-Group reference](https://hanabi.github.io/learning-path), reviewed at [8620f641](https://github.com/hanabi/hanabi.github.io/commit/8620f641477df68f11a5f38a4cf3d74e3500c30e). The reference is licensed under CC BY-SA 4.0. The project implements the rules in code.

The two catalog files in `src/data/` come from [Hanabi Live](https://github.com/Hanabi-Live/hanabi-live) at [488fe1bb](https://github.com/Hanabi-Live/hanabi-live/commit/488fe1bb0e05875be76d78f3d257c06269f64fa6), under that project's GPL-3.0 license. The same revision's [wire contracts](https://github.com/Hanabi-Live/hanabi-live/tree/488fe1bb0e05875be76d78f3d257c06269f64fa6/server/protocol) describe the native client's requests and events.

The numeric replay fixtures use the deal and recorded actions from Hanab Live games 2080923, 2080948, 2081161, 2081473, 2081488, 2082754, 2082800, 2082801, 2082809, 2085920, 2085922, 2085925, 2086830, and 2086832. The fixtures use generic player names and omit card notes.
