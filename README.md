# Bosch ECU AI

Map editors for Bosch engine computers in VW, Audi, Seat, Skoda and Porsche cars, one desktop app per
ECU family. Each one is an Electron app with a command line and an MCP server for Claude.

| App | ECUs | Folder |
|---|---|---|
| ME7 AI (red) | ME7.5 petrol | `apps/me7` |
| EDC15 AI (blue) | EDC15 TDI | `apps/edc15` |
| Motronic AI (grey) | M3.8.x and M5.x petrol | `apps/motronic` |

## Layout

- `core/` holds what EDC15 AI and Motronic AI share: the TypeScript (command line, MCP server, map
  engine, K-line diagnosis, desktop app), the editor page, fonts, tests and build scripts. Names and
  texts that differ per family are written as `@@KEY@@`.
- `apps/<family>/` holds only what differs: `family.json` (the value of every key: names, colours,
  texts), `ui/parts/ident.js` (identifying a read), `ui/parts/mapfind.js` (finding maps in a read),
  its own tests, icon and installer settings.
- `apps/me7` is still a complete app of its own. It is the oldest and has more (logging, flash
  reading, mods), and moves onto the core later.

`core/scripts/build.mjs`, run in an app's folder, fills in the family's keys (`.gen/`), builds the
page and puts the installer pieces in place; `tsc` then compiles `.gen` to `build/`.

## Building

```
pnpm install
pnpm fonts                 # once: fonts for the offline page, into core/ui/fonts
cd apps/motronic
pnpm tools                 # once: xdfkit, for importing definitions
pnpm test                  # build, then run the app's and the core's tests
pnpm start                 # the desktop app
pnpm dist                  # the Windows installer
```

`pnpm build` and `pnpm test` at the top run every app.

Tune files, definitions and logs are never committed (see `.gitignore`).

## Licence

GPL-3.0-only. See LICENSE.
