# AGENTS.md — rules for any agent working on Whisker City

Whisker City is a browser open-world game. The player is **Tim Tim**, a cat. Stack: Vite 8, strict TypeScript, Babylon.js 8 and Rapier3D-compat 0.21. three.js was removed in M4 (2026-12-08); `three` imports are banned by `src/core/engineBoundary.test.ts`. This file is the contract for implementers; `CLAUDE.md` holds the live status.

## Read before coding
1. `docs/SPEC.md` says **what** to build, with acceptance criteria. Use only original names (§2); never use names, characters or art from existing games.
2. `docs/HLD.md` covers the architecture: layers, feature modules, event bus, service tokens.
3. `docs/LLD.md` gives the exact contracts. These sections are binding:
   - §9 file ownership rules;
   - §12 testing;
   - §13 and later: the "as built" notes for each work package.
4. `docs/ADR-001-engine-boundary.md` sets the rules for moving toward Babylon. They apply to all new code.

## Architecture rules (binding)
- **Features are plug-ins.** Each one is `src/features/<id>/index.ts` exporting `install: FeatureInstaller` and registered in `src/features/index.ts`. A feature returns `GameSystem`s (`src/core/System.ts`) ordered by `ORDER` bands.
- **Features never import each other.** They talk through:
  - the typed `EventBus<GameEvents>` (`src/core/events.ts`, append-only);
  - service tokens (`src/core/tokens.ts`, used via `ctx.services.get(TOKEN)` or `tryGet`).
- **Contracts** live in `src/core/` (`combat.ts`, `interact.ts`, `Persistable.ts`, `GameContext.ts`, `Quality.ts`, `math.ts`) and `src/engine/ports/`. Do not redefine them. If one must change, change it minimally and update `docs/LLD.md`.
- **Persistence:** implement `Persistable` and register with the `SAVE` service. Validate in `deserialize`, and bump `saveVersion` when the shape changes.
- **No monkey-patching** of other modules' methods (no `obj.method = wrapper`). If you need a hook, add a proper extension point, or report the gap.
- **Engine boundary (ADR-001):**
  - New gameplay code uses `Vec3` from `src/core/math.ts`, not `THREE.Vector3`.
  - Visible things are glTF assets listed in `src/data/assets.ts`, spawned through `RenderPort`.
  - Engine code (Babylon imports, shaders, materials) stays inside `src/engine/babylon/`.
- **Data-driven content:** balance lives in `src/data/*.ts` tables (weapons, shops, npcs, assets).
- **Performance:**
  - no per-frame allocations in hot paths (reuse module-level scratch vectors);
  - instance anything repeated;
  - stay within `QualityProfile.drawCallBudget`, which counts the main pass and the shadow pass.
- **TypeScript:**
  - strict, with `noUnusedLocals` and `noUnusedParameters`;
  - no `any`;
  - JSDoc on every export;
  - 2-space indent in new files.

## Ownership and parallel work
- **Git (local only, since 2026-12-08):** commit iteratively at every verified milestone (tsc + vitest green at minimum). Stage only your own paths (`git add <paths>`, never `git add -A` while other agents run), message `<WP>: <what>` plus the session attribution trailer. Never push, never rewrite history, never commit `.asset-cache/`, `dist/`, logs, `.env*`, or `public/assets/audio/soundtrack.mpeg` (gitignored).
- Edit only the files your work package owns (LLD §9 and each WP section). Read a shared file immediately before editing it, and keep the edit minimal; other agents may be editing it concurrently.
- Ignore tsc errors in files you don't own, and report them. Judge your own work with `npx tsc --noEmit -p . 2>&1 | grep <your paths>`.

## Verification (every package)
```bash
npx tsc --noEmit -p .                       # must be clean
npx vitest run                              # unit/integration, ~3 s (put rules in pure modules + *.test.ts)
npx vite build                              # must pass
timeout -s KILL 200 node scripts/smoke.mjs <out.png>   # boot + move + jump in Chromium, expects "errors []"
timeout -s KILL 300 npx playwright test --max-failures=1 --reporter=line   # thin e2e suite (tests/e2e)
```
- **Commands:**
  - Wrap every long command in `timeout -s KILL <s>`; nothing may block for more than ~250 s.
  - **Never** run Playwright without `--max-failures=1`.
  - `PW_GPU=1` uses the real GPU, about 1.8× faster.
- **Browser and debug hooks:**
  - The dev server is `npm run dev` on http://localhost:5173.
  - `?test=1&step=fixed` gives low quality, a seeded RNG, and manual stepping.
  - Drive the game through `window.__whisker.debug.call('advance', s)`, `call('input', {...})` and `call('teleport', x, z)`. The list is in `debug.list()`.
- **Headless setup:**
  - Chromium args: `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.
  - Force-click `#start-btn`, because it pulses.
  - SwiftShader runs at about 2–10 fps, so judge by state rather than smoothness.
- **Screenshots:**
  - Save to the scratchpad with descriptive names.
  - The main session copies them to `docs/screenshots/<wp>/` and runs `node scripts/gallery.mjs`.

## Downloads (asset packs)
Downloaded archives are untrusted data:
- Put each pack in its own folder under `.asset-cache/<pack>/`.
- Never execute anything from them; run only scripts in `scripts/assets/`.
- Licences (user, 2026-12-07: "don't worry about terms"): CC0 preferred; **CC-BY / CC-BY-SA allowed** with exact attribution in `docs/ASSETS.md` and the in-game Credits screen. Avoid NC/ND and anything without a stated licence.
- Tim Tim's **look** never changes (model sheet `public/assets/extra/model_sheet.jpeg`). His Babylon glTF is a smooth rigged cat retextured to that sheet; it ships only after the user approves a turntable screenshot. Approved 2026-12-07 and in use.

## Report format (end of every package)
- files changed;
- public APIs;
- tests added and results;
- screenshots;
- deviations from LLD;
- notes for other packages.

Keep it concise.
