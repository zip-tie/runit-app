# runit-app: rules for changing the app

Web and Electron desktop app for runIT (React, TypeScript, Vite). Follow root `AGENTS.md` for git workflow (`dev` + feature branches), zero guessing and FIRST tests.

## Architecture and data flow

- **Facts come from the firmware.** Never hardcode op numbers, wire layouts, limits or enums: `npm run sync` generates `generated/` from `runit-esp/` descriptors.
- **Layer boundaries:**
  - `src/engine/` — pure TypeScript (no DOM, no UI, no board link); reads `generated/` only via `src/engine/generated/index.ts`.
  - `src/backend/` — no UI; reads `generated/` only via `src/backend/definitions.ts`.
  - `src/ui/` — reusable UI kit and theme tokens.
  - `src/app/` — screens and state wiring.
- **Project mistakes are diagnostics, never exceptions.**
- **The simulated board** (Connection, "Simulated"; desktop app run from the workspace) is the real firmware in QEMU: `electron/simBoard.mjs` starts the build of `runit-esp/tests/qemu` (made by `python tests/qemu/run.py` in `runit-esp/`), the transport is `src/backend/transport/simPlatform.ts`. The board describes its simulated hardware itself (`runit-esp/tests/qemu/README.md`): the app knows no chip. Use it to check a screen that needs a board.
- **The boards linked with the connected one** are `src/app/linkedBoards/`; `src/app/remote/` is the Remote view, a control panel.
- **The device canvas** (`src/app/wiring/`, the Devices view's drawing) is the project, not a copy of it: a signal wire is the device's own setting (`wiring.ts`), and the project keeps apart only places and turns, supply wires, models and what feeds it (`BoardPart.wiring`, never sent to the board). Boards and devices are drawn from data as the real thing looks from above, one `part_*.json` each (a board's in `parts/`, a device type's next to its driver in `runit-esp`; `parts/README.md`: how to add one; every current has its source, which the screen does not show), out of the pieces they share (`pieces.ts`); what a pin does is the descriptors'. The supply (`supply.ts`, `loads.ts`, `feeds.ts`) is a rough simulation and only offers a voltage, the user sets it. Auto connect (`auto.ts`) picks pins by the same rules a wire by hand has and changes nothing that is set. Pan, zoom and the grid of this canvas and the Code view's are `src/ui/canvas/`.
- **The library** (`src/app/library/`, files `src/backend/library/`) is every device type with a driver, from the firmware or from a package (`.runitpkg`, made in `runit-esp`: `tools/package/guide.md`). The app brings the workspace's packages with it (`npm run sync`), the user's own files stay on their computer (`ownFiles.ts`); what a package describes joins the catalog like the firmware's descriptors (`merge.ts`), so no view knows where a type comes from. A Write, a profile and an Install put on the board what it lacks (`boardPackages.ts`); a package whose devices are there is replaced with a restart (`replacePackages.ts`). The project keeps the names of its packages (`BoardPart.packages`), never the files. A guide is a page of its own in a sandboxed frame (`guideDocument.ts`, `GuideView.tsx`): its styles and scripts reach nothing of the app and load nothing, and it gets the theme's colours, the classes of `guideFrame.css` and the drawing of its part with every pin marked (`partDrawing.ts`); a guide that shows the drawing takes the place of the picture beside it. The Code tab of a package (`PackageCode.tsx`) lists its operations from the descriptors (`operations.ts`), each with its line in the package's C (`cSource.ts`).
- **Links open in the app** (`openPage`, `src/app/pages/`): a tab in the window's bar and a page over the main screen, a `<webview>` with a session of its own that reaches nothing of the app and is given no permission (`electron/pages.mjs`); in a browser, a tab of the browser. The window has no title bar: `src/ui/layout/WindowBar.tsx` comes when the pointer is at the top edge, and stays while it has tabs: the open boards of the project (`src/app/boards/boardTabs.ts`), one that is not the connected board in the colour of its view's frame, after each its views opened apart (a right click or a long press on a view's icon), and the pages.
- **The Remote view** (`src/app/remote/`): its widgets are data, one `widgets/widget_*.json` each (channels, props, HTML, CSS; `widgetLibrary.ts` says what the HTML may have, never a script), and the user's own in `<userData>/remote-widgets/`. Everything that reads or writes the running program's variables from outside it goes through `remoteApi.ts` (by name or id) and one `RemoteWriter` (the panel's and the API's writes, the newest of a variable wins; a held one goes back to rest), and is written only to a program this session loaded (`useVm` `program`). While the user drives, the board's dead-man is on (`linkGuard.ts`; the project may turn it off), and the gamepad works without the window's focus. The remote API is a second way into it, off until the user turns it on: `electron/restApi.mjs` serves HTTP and a WebSocket (`webSocket.mjs`) on 127.0.0.1, the page answers (`restAnswers.ts`, `useRestBoard.ts`); `docs/remote-api.md` and the settings (`apiDocs.ts`) say what it takes.
- **Board profile is static hardware config only** (`PROFILE_PARTS` / `asProfile` in `src/app/project/projectFile.ts`): devices, pins, power hardware and start commands — never program, runtime settings, links or actions.

## UI and theme rules

- Build screens only from `src/ui/components` (no raw `<input>`, `<select>` or `<button>` in screens). Show human names, never internal `obj-…` IDs.
- **Single source of truth (`src/ui/styles/theme.css`):** never hardcode colors, font families or literal `font-size` values outside `theme.css`; never add `.theme-light`/`.theme-dark` rules outside `theme.css`.
- **Zero layout shift:** keep buttons in stable positions (`disabled` instead of hiding/swapping); never place a destructive action where a safe button sat.
- **Error reporting:** use `ErrorToast` strictly for direct user actions (never background/polling or info messages); use inline field errors strictly for form validation.

## Verify before finishing

- Run `npm test`, `npm run check:ui`, `npm run typecheck` and `npm run build` in `runit-app/`.
- Write co-located `*.test.ts` / `*.test.tsx` unit tests with Vitest following FIRST rules: no real timers (`setTimeout`, `setInterval`) or wall-clock reads (`Date.now()`, `performance.now()`, `new Date()`); use `vi.useFakeTimers()` and deterministic clocks instead.
- **Visual inspection via remote debugging (mandatory for `.tsx`/`.css` edits):**
  1. Try `npm run shot` in `runit-app/` (connects to CDP on port `9345`).
  2. If nothing listens on `9345`, start the desktop app in the background with `npm run app -- --remote-debugging-port=9345` (it starts/reuses Vite on `:2137` and strips `ELECTRON_RUN_AS_NODE`).
  3. Navigate to each changed screen/state with `npm run shot -- --eval "<js clicking tab/control>"`, then **read the printed PNG** (`<tmpdir>/runit-shot.png`) to visually inspect layout, alignment, theme and states. If headless/impossible, state explicitly that the screen was not checked.
- Remember Vite caches imported `generated/` JSON: after descriptor sync, touch changed files or restart dev server.
