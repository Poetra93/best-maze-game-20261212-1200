# best-maze-game-20261212-1200

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/Poetra93/best-maze-game-20261212-1200/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/Poetra93/best-maze-game-20261212-1200/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**Lantern of the Sunken Vault** — five procedurally generated maze vaults
(four different generation algorithms), explored by lantern-light with a
map that fills only where you have walked. Find each vault's brass key — a
real detour off the solution path — then reach the sealed, glowing exit
before your lantern oil, which is both timer and health, runs dry. Gems
reward dead ends, chalk marks your route, dash spends stamina, and
lantern-hunting sentries plus spike traps tax your oil for every wrong
turn. Timed, step-counted, scored, with three difficulties, synthesised
sound, keyboard/mouse/touch controls, and seeded vaults you can replay.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

The game is static files under `game/` with no build step and no network
requests; any static HTTP server works. `main.ts` is the make.fun hand-in
program: it copies `game/` and `screenshots/` to the output directory and
writes `dossier.json`.

Controls: WASD/arrows move, Shift dash, C or click chalk, P pause,
R relight the vault, M sound. Touch: drag to steer, tap to chalk.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
