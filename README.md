![корінь · korin · [ˈkɔrʲinʲ], framed by engravings of oak roots and branches](docs/artwork/korin-banner.jpg)

# korin

Korin is a private family archive for building a family tree from your own records. The Ukrainian name **корінь**, pronounced **[ˈkɔrʲinʲ]**, means “root.”

## Run locally

Install Docker with Compose v2 or later. Copy the environment template into the repository root, then set `NEO4J_PASSWORD` in `.env` to a local password of at least eight characters. Compose uses that password when it first initializes the archive volume.

```sh
cp .env.example .env
# In PowerShell, use Copy-Item .env.example .env
docker compose up -d --build --wait
```

Open [Korin on localhost](http://127.0.0.1:8081). The first start applies the schema migrations and opens an empty family tree. The frontend is the only published service and binds to loopback. Change `KORIN_PORT` in `.env` if port 8081 is busy. The API has a readiness check at [`/api/health`](http://127.0.0.1:8081/api/health). Docker needs network access for the first build and image pulls. The built application operates locally.

Korin assumes a single trusted user with access to the machine. Keep the frontend bound to loopback and keep `.env`, the archive volume and backups private. `docker compose down` preserves the named `archive` volume.

## Build your tree

1. Choose **Add yourself**. Provide the names and dates you know. The first record becomes the home person.
2. Select a card to inspect its record and open the relative actions. Choose **Add child** and optionally select an existing second parent. With **Add father**, **Add mother** or **Add parent**, a surname and an approximate birth year are enough to start an old branch.
3. Choose **Link existing** to reuse a record. The create form also suggests possible matches by name. Search across names, birth surnames and aliases to find people anywhere in the archive, including disconnected records.
4. Switch between **Ancestors**, **Descendants** and **Extended family**. Zoom or fit the canvas, add generations, or expand and collapse from a card. **Focus tree** centers the view on the selected person. **Home** returns to your saved starting point.
5. Use **Edit person** for names and dates. Open the pencil next to a relationship to correct its details or unlink it. Both people remain in the archive after unlinking.

## How records are stored

Neo4j Community Edition stores the archive, including home focus, as the authoritative database. Each person has one application UUID. Parentage points from parent to child and carries independent kind and role fields. Partnerships are stored once in canonical direction. For a repeat union between the same people, record a distinct start date. Parents can share children independently of any partnership. A sibling action links the selected shared parents, and siblings remain discoverable through those links.

The canvas starts at two graph steps and can expand to eight steps or 180 people, with individual branch expansion. Ancestors and Descendants traverse only parentage. Extended family traverses direct parentage and partnerships. A person reached through several paths keeps one card and its connections. Co-parent junctions are computed by the frontend from the visible child links.

A date stores a qualifier and up to two calendar bounds. Each bound keeps its original precision (year, month or day). `Before` and `after` exclude the whole stated bound. An approximate date has no assumed error margin. Overlapping estimates are allowed. A recorded death date requires deceased status, and deceased status can be recorded without a date.

Changes that affect multiple records use one Neo4j transaction. A write lock on the archive metadata serializes validation and mutation across backend sessions, including ancestry checks and duplicate detection. [Neo4j managed transactions](https://neo4j.com/docs/python-manual/current/transactions/)

## Develop and test

Use Python 3.12 with [uv](https://docs.astral.sh/uv/) and Node.js 24 with npm. For host development start Neo4j with the development override, which publishes Bolt on loopback. Set `KORIN_BOLT_PORT` to change it.

```sh
docker compose -f compose.yaml -f compose.dev.yaml up -d --wait neo4j
```

In one terminal, set `NEO4J_PASSWORD` from your local `.env` in the terminal environment. Set `NEO4J_URI` if using a nondefault Bolt port. The host backend listens at [127.0.0.1:8000](http://127.0.0.1:8000/api/health).

```sh
cd backend
uv sync --locked
uv run --locked uvicorn korin.main:app --no-access-log
```

In another terminal run Vite at [127.0.0.1:5173](http://127.0.0.1:5173). Vite proxies `/api` to the host backend. Set `KORIN_API_TARGET` if the backend is on a different port.

```sh
cd frontend
npm ci
npm run dev
```

Run these checks from their respective directories.

| Backend | Frontend |
| --- | --- |
| `uv run --locked ruff format --check` | `npm run format:check` |
| `uv run --locked ruff check` | `npm run lint` |
| `uv run --locked mypy` | `npm run typecheck` |
| `uv run --locked pytest` | `npm test` and `npm run build` |

For integration tests, use a fresh Compose project and an unused loopback Bolt port. Set `NEO4J_URI`, `NEO4J_PASSWORD` and `KORIN_INTEGRATION=isolated-empty` in the test terminal, then run `uv run --locked pytest -m integration` in `backend/`. The test checks that the archive is empty before writing synthetic fixtures.

For the browser smoke test, start another fresh Compose project with a different `KORIN_PORT`. In `frontend/`, run `npx playwright install chromium`, set `KORIN_E2E_URL` to that project's app URL, and run `npm run test:browser`. The browser test writes synthetic data and requires an empty archive. Use a new project and volume for each run.

### Migrations

The backend runs `backend/migrations/*.cypher` in filename order at startup. Add a numbered file and make each statement repeatable, including validation or backfill steps. Each completed file is recorded in Neo4j, so a restart can safely retry an interrupted migration. Back up the archive before upgrading a volume with real records.

### Optional storage

The `storage` profile starts RustFS at `rustfs:9000` on the Compose network, with its own `objects` volume. Set `RUSTFS_ACCESS_KEY` and `RUSTFS_SECRET_KEY` before enabling it. The first release uses Neo4j alone, so RustFS is available for future media support.

```sh
docker compose --profile storage up -d --wait
```

### Back up and restore

Neo4j Community Edition uses an offline dump. Use a writable backup directory outside version control. The example below uses the ignored `backups/` directory and an absolute bind mount. On Linux, give the container's Neo4j user (UID 7474) write access to that directory. Keep the source image version and the database password information separately from the dump.

```sh
mkdir -p backups
docker compose stop frontend backend neo4j
docker compose run --rm --no-deps -v "${PWD}/backups:/backups" neo4j neo4j-admin database dump neo4j --to-path=/backups
docker compose up -d --wait
```

Restore into a fresh project and volume first. Put `neo4j.dump` in the backup directory, choose an unused frontend port in the environment, then load before starting Neo4j. Confirm home focus, relationships and dates through the UI. [Neo4j offline backup](https://neo4j.com/docs/operations-manual/current/backup-restore/offline-backup/) · [Restore from a dump](https://neo4j.com/docs/operations-manual/current/backup-restore/restore-dump/)

```sh
docker compose -p korin-restore run --rm --no-deps -v "${PWD}/backups:/backups" neo4j neo4j-admin database load neo4j --from-path=/backups
docker compose -p korin-restore up -d --wait
```

### Banner source

The [oak engraving](docs/artwork/oak-engraving.png) is the original generated plate. [The typesetting script](docs/artwork/typeset.py) checks glyph coverage and exports the 2560 × 1280 banner. To regenerate it on Windows, supply Georgia, Georgia Italic and Arial from the system fonts directory.

```sh
uvx --with pillow==13.0.0 --with fonttools python docs/artwork/typeset.py --serif C:/Windows/Fonts/georgia.ttf --italic C:/Windows/Fonts/georgiai.ttf --ipa C:/Windows/Fonts/arial.ttf
```
