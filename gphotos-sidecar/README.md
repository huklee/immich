# gphotos-sidecar

Clones recent Google Photos into Immich and carries out Immich cleanup deletes in Google Photos.
The Google Photos API can no longer list a library or delete anything, so this drives a real Chrome
window (dedicated profile, CDP on `127.0.0.1:9333`). See `docs/PRD.md`.

## Setup

```sh
cd gphotos-sidecar && npm install
node src/main.ts login      # opens Chrome; log in to Google Photos once
```

Config: `~/Library/Application Support/gphotos-sidecar/config.json` (created on first run, mode 600).

| Key | Default | Meaning |
|---|---|---|
| `immichUrl` | `http://127.0.0.1:2283` | Immich server |
| `apiKey` | | Immich API key (asset read/upload/update/delete) |
| `syncFrom` / `syncDays` | `null` / `365` | Import items taken after `syncFrom`, else the last `syncDays` days |
| `syncLimit` | `500` | Max downloads per run |
| `syncHour` | `3` | Daily sync hour for `daemon` |
| `deletePollMinutes` | `10` | How often `daemon` checks for due deletes |
| `actionDelayMs` | `1500` | Pause between page actions |
| `maxConsecutiveFailures` | `5` | Stop a delete run after this many failures in a row |

## Commands

```sh
node src/main.ts status   # login state, imported count, last runs
node src/main.ts sync     # import new items in the sync window
node src/main.ts delete   # delete Immich's "due" queue items in Google Photos, report results
node src/main.ts daemon   # sync daily + delete when items are due
node src/main.ts takeout <dir>  # import an unzipped Google Takeout (Google Photos) folder
```

- Imported items are uploaded with `deviceId=gphotos-sidecar`; the Google item id is stored in the
  asset metadata key `gphotos` (`{ id, url }`) and in `state.json`.
- Live photos download as a zip; both files are uploaded and Immich pairs them.
- While Immich's `cleanup.dryRun` is on, `delete` only checks that each item still exists.
- Every import and delete is appended to `actions.log`.
- All Google page selectors live in `src/selectors.ts`.

## Tests

`npm test` runs the sidecar against a fake Google Photos site and a fake Immich server in headless Chrome.
