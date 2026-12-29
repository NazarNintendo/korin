![корінь · korin · [ˈkɔrʲinʲ], framed by engravings of oak roots and branches](docs/artwork/korin-banner.jpg)

# korin

Korin is a private family archive for building a family tree from your own records. The Ukrainian name **корінь**, pronounced **[ˈkɔrʲinʲ]**, means “root.”

## Run locally

Install Docker with Compose v2 or later. For a fresh setup, copy the environment template into the repository root, then set `NEO4J_PASSWORD` in `.env` to a local password of at least eight characters. Compose uses that password when it first initializes the archive volume.

```sh
cp .env.example .env
# In PowerShell, use Copy-Item .env.example .env
```

Run the launcher in Bash or Git Bash on Windows. It builds and starts Korin, waits for Compose health checks, and opens the published app in your default browser.

```sh
./start.sh
```

To start Compose directly, run:

```sh
docker compose up -d --build --wait
```

The backend waits for Neo4j and RustFS to become healthy. The first start applies the schema migrations and opens an empty family tree. Compose publishes the frontend and Neo4j Bolt on loopback. Change `KORIN_PORT` in `.env` if port 8081 is busy. Docker needs network access for the first build and image pulls. The built application operates locally. [Korin on localhost](http://127.0.0.1:8081) · [API readiness](http://127.0.0.1:8081/api/health)

In Neo4j Desktop, connect to `bolt://127.0.0.1:7687`. Use the database and username `neo4j` with your `NEO4J_PASSWORD` from `.env`. Set `KORIN_BOLT_PORT` for a different host port.

Korin assumes a single trusted user with access to the machine. Keep the frontend bound to loopback and keep `.env`, the volumes and backups private. `docker compose down` preserves the named `archive` and `objects` volumes.

## Build your tree

1. Choose **Add yourself**. Select **Male** or **Female** and provide the names and dates you know. The first record becomes the home person.
2. Select a card to inspect its record and open the relative actions. Choose **Add child** and optionally select an existing second parent. With **Add father**, **Add mother** or **Add parent**, a surname and an approximate birth year are enough to start an old branch.
3. Choose **Link existing** to reuse a record. The create form also suggests possible matches by name. Search across names, birth surnames and aliases to find people anywhere in the archive, including disconnected records.
4. Switch between **Ancestors**, **Descendants** and **Extended family**. Zoom or fit the canvas, add generations, or expand and collapse from a card. **Download PNG** exports the whole tree for the current view and branch settings at high resolution, including cards outside the canvas. **Focus** centers the view on the selected person. **Home** returns to your saved starting point.
5. Use **Edit** for names, dates, a biography in Markdown and a birthplace. When adding or editing a person, choose **Open Google Maps** to find the birthplace in a new tab. Right-click the spot, click the coordinates to copy them, then paste them into **Latitude, longitude** and enter the **Place name**. The sidebar rounds coordinates to two decimal places. Select the birthplace name to open Google Maps in a new tab with the full saved coordinates. Choose the camera button on the portrait to add or replace a photo. Use the grid and head outline to align the crop. Drag or use the arrow keys to move the photo, adjust its zoom, and set its rotation with the slider or angle field. The saved photo appears on the tree card and in the sidebar. Select the sidebar portrait to see the full saved image.
6. Open the pencil next to a relationship to correct its details or unlink it. Both people remain in the archive after unlinking. Marriage uses a solid gold line, partnership uses dashed gold, and a crossed-out heart marks either type as ended. Adoptive parentage uses a dashed line.

Choose **English** or **Українська** from the language picker in the header. Korin saves the choice in the browser.

### Verification status

Choose **Confirmed** (`real`) when you know who a person is and how they belong in the tree. Choose **Alleged** (`alleged`) when either point is uncertain. Record the source and what still needs checking in the person's biography. A cream question mark on a copper circle identifies alleged people under their portrait in the sidebar, on the tree and in the exported PNG. Search results and relationship lists show “Alleged” beside their names.

Verification applies to the person. It is independent of life status and the kind of parentage. On upgrade, existing records receive `real` once. New entries default to Confirmed. Use **Edit** to change the status when you find evidence.

### Relationships and kinship

**Relationships** counts all direct links for the selected person, including people outside the current tree view. Parents come first, followed by partners, then children. Parents and children are ordered by birth date and partnerships by start date, earliest first. Unknown dates come last in each group, with ties sorted by name. Each recorded union has its own row.

**Kinship in this view** counts people whose kinship can be inferred from the parent–child links in the current graph. It lists grandparents, parents’ siblings, siblings, first cousins, siblings’ children and grandchildren, in that order. Each group uses the same birth-date ordering. Sharing one parent is enough to be siblings. All kinds of parentage count. Partnerships alone do not establish kinship. A person reached by several paths appears once, with their applicable labels. Changing the view or hiding a branch can remove a connecting link and change this list.

**Surname map** shows the number of people in the current graph and the archive total for each visible surname group. Both counts use current surnames and combine unambiguous variants such as Корольова and Корольов. Birth surnames and aliases are excluded.

### Research notes

Open a person's sidebar and choose **+** next to **Research notes**. Enter a reference, what you found and the date you checked it. Include the volume and page or entry number so the record can be found again. You can also add an HTTP or HTTPS source link. Opening a link visits the external site.

Notes are private to the local archive. Each note is a separate Neo4j record linked to one person. Saving a note leaves their personal fields, verification status and family connections unchanged. Expand a reference to read the finding. Notes are append-only, so add a follow-up if new evidence changes a conclusion. Database backups include the notes.

## Google Calendar (optional)

Korin can link a person's birthday and death anniversary independently. Existing Forms and Apps Script submissions keep working. The archive does not need a Google connection to open or edit records.

### Connect once

1. Open a person's sidebar and choose the settings icon beside **Google Calendar**. Use the same local address throughout setup.
2. In a separate Google Cloud project, [enable the Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com). Configure [Google Auth Platform](https://console.cloud.google.com/auth/overview) for your own account. For an external project in Testing, add yourself as a test user. Google limits refresh tokens for these projects to [seven days](https://developers.google.com/identity/protocols/oauth2#expiration). Use **Reconnect** if needed.
3. [Create an OAuth client](https://console.cloud.google.com/auth/clients) of type **Web application**. Add the exact authorized redirect URI shown in Korin, normally `http://127.0.0.1:8081/api/calendar/oauth/callback`. Download the client JSON and keep it private, outside the repository.
4. Select that JSON file in Korin, choose **Continue with Google** and sign in with the account that owns **Birthdays** and **Death Anniversaries**. The two calendars must be uniquely named secondary calendars. Korin resolves their IDs on connection. It requests [calendar list read access and event access on owned calendars](https://developers.google.com/identity/protocols/oauth2/scopes#calendar). Its backend restricts event operations to the two resolved IDs.

Korin keeps the client secret and refresh token in a private file in the local `calendar_auth` Docker volume, or `backend/.calendar-auth/` for host development. The file is protected by filesystem permissions. Keep it off shared drives. Archive backups include the links in Neo4j and exclude the credentials. Reconnect after a restore. **Disconnect** removes local credentials and keeps all links and events. To revoke the grant at Google, use [Google Account connections](https://myaccount.google.com/connections).

### Review and link series

- In Calendar settings, choose **Review birthdays** or **Review death anniversaries**. Korin reads yearly all-day series and compares names, aliases, birth surnames and original dates locally. No people are imported. Select each person manually and choose **Link selected**. **Show all** and search include unmatched series. Leaving a row unlinked has no effect on Google.
- In a person's sidebar, the chain icon checks for existing series. Select one to link it or choose **New series**. Both actions require an exact year, month and day and at least one current name field. Hover or focus the crossed-out chain for an explanation. New events are free, all-day yearly series with pop-ups 9,540, 900 and 0 minutes beforehand. February 29 recurs only in leap years.
- Korin writes the given name, patronymic and current surname in that order. Aliases and birth surnames help find matches but stay out of titles. Linking alone leaves Google unchanged. Korin flags differences between the current record and the last saved Google title and date.
- **View** opens Google Calendar. **Review** or the pencil icon fetches the current series. **Update entire series** applies Korin’s name and date. On creation and update, the description begins with **Date of birth:** or **Date of death:** and the original date in `DD.MM.YYYY` format. The next line is **Origin:** korin. An update replaces **Origin:** Google form and keeps additional notes and reminders.
- **Delete series…** requires confirmation. It deletes all occurrences from Google Calendar, then removes the link in Korin. The person’s record stays intact. If Google rejects the request, Korin keeps the link. If the series is already gone, reopen the pencil to confirm removal of the stale link. Manage special recurrence rules, guest events and locked series directly in Google.

Only explicit Calendar actions contact Google. Retries in the same creation dialog reuse the event ID. If you reopen the dialog after a timeout, check for existing series first. If a person was edited during a request, review the series again before linking it.

## How records are stored

Neo4j Community Edition stores the archive, including home focus, as the authoritative database. Each person has one application UUID and a required sex. The migration sets existing records without a sex to **Male**. Correct these records with **Edit**. Parentage points from parent to child, and the parent’s sex determines the role label. The parentage kind is recorded on the link. Partnerships are stored once in canonical direction. For a repeat union between the same people, record a distinct start date. Parents can share children independently of any partnership. A sibling action links the selected shared parents, and siblings remain discoverable through those links.

The canvas starts at two graph steps. Choose a span from one to twenty steps, with up to 180 people in view. Use **+** to reveal hidden relatives or reopen a branch you closed, and **−** to collapse a branch. Ancestors and Descendants traverse only parentage. Extended family traverses direct parentage and partnerships. A person reached through several paths keeps one card and its connections. Co-parent junctions are computed by the frontend from the visible child links.

A date stores a qualifier and up to two calendar bounds. Each bound keeps its original precision (year, month or day). `Before` and `after` exclude the whole stated bound. An approximate date has no assumed error margin. Overlapping estimates are allowed. A recorded death date requires deceased status, and deceased status can be recorded without a date.

Changes that affect multiple records use one Neo4j transaction. A write lock on the archive metadata serializes validation and mutation across backend sessions, including ancestry checks and duplicate detection. [Neo4j managed transactions](https://neo4j.com/docs/python-manual/current/transactions/)

## Develop and test

Use Python 3.12 with [uv](https://docs.astral.sh/uv/) and Node.js 24 with npm. For host development, start Neo4j and RustFS with Compose.

```sh
docker compose up -d --wait neo4j rustfs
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

For integration tests, use a fresh Compose project and set `KORIN_BOLT_PORT` to an unused port. Set `NEO4J_URI` to that Bolt address, set `NEO4J_PASSWORD` and `KORIN_INTEGRATION=isolated-empty`, then run `uv run --locked pytest -m integration` in `backend/`. The test checks that the archive is empty before writing synthetic fixtures.

For the browser smoke test, start another fresh Compose project with unused `KORIN_PORT` and `KORIN_BOLT_PORT` values. In `frontend/`, run `npx playwright install chromium`, set `KORIN_E2E_URL` to that project's app URL, and run `npm run test:browser`. The browser test writes synthetic data and requires an empty archive. Use a new project and volume for each run.

### Migrations

The backend runs `backend/migrations/*.cypher` in filename order at startup. Add a numbered file and make each statement repeatable, including validation or backfill steps. Each completed file is recorded in Neo4j, so a restart can safely retry an interrupted migration. Back up the archive before upgrading a volume with real records.

### Object storage

Compose starts RustFS at `rustfs:9000` on the internal network. Its data persists in the `objects` volume. Set `RUSTFS_ACCESS_KEY` and `RUSTFS_SECRET_KEY` in `.env` for local credentials. The first photo upload creates the private, unversioned `korin-photos` bucket. Each replacement overwrites the person’s single 512 × 512 JPEG. Existing backups retain the photos captured when they were made. Use the Compose app to develop and verify photo uploads, since RustFS is kept on the internal network by default.

### Back up and restore

Run the backup script in Bash or Git Bash after the Compose project has been started.

```sh
./backup.sh
```

Neo4j Community Edition requires an offline dump. The script briefly stops the running services to capture `neo4j.dump`, `system.dump`, and the RustFS `objects.tar.gz`. It restarts the same containers with their original port bindings, then verifies the dumps by loading them into temporary storage. It also checks the object archive and writes `SHA256SUMS`. [Neo4j offline backup](https://neo4j.com/docs/operations-manual/current/backup-restore/offline-backup/)

The final line prints the UTC-stamped directory under gitignored `backups/`. A project lock prevents overlapping backups, and failed runs leave their work in a hidden `.partial-…` directory. Keep the backup private. Keep `.env` separately, since a full restore uses the original Neo4j password and RustFS credentials.

Restore into a fresh Compose project with unused frontend and Bolt ports. Set `backup` to the directory printed by the script. Older Neo4j-only backups restore into a project with an empty RustFS volume. The example uses `sha256sum` from Git Bash or Linux. On macOS, use `shasum -a 256 -c SHA256SUMS`. [Restore from a Neo4j dump](https://neo4j.com/docs/operations-manual/current/backup-restore/restore-dump/)

```sh
backup=backups/REPLACE-WITH-BACKUP-DIRECTORY
(
    set -euo pipefail
    export COMPOSE_PROJECT_NAME=korin-restore KORIN_PORT=8082 KORIN_BOLT_PORT=17687 MSYS_NO_PATHCONV=1
    (cd "$backup" && sha256sum -c SHA256SUMS)
    for database in neo4j system; do
        docker compose run --rm --no-deps -T neo4j \
            neo4j-admin database load "$database" --from-stdin < "$backup/$database.dump"
    done
    if [[ -f "$backup/objects.tar.gz" ]]; then
        docker compose run --rm --no-deps -T --user 0:0 --entrypoint tar rustfs \
            -C /data -xzpf - < "$backup/objects.tar.gz"
    fi
    docker compose up -d --build --wait
)
```

Open the restored app at `http://127.0.0.1:8082` and confirm the home person, relationships and dates.

### Banner source

The [oak engraving](docs/artwork/oak-engraving.png) is the original generated plate. [The typesetting script](docs/artwork/typeset.py) checks glyph coverage and exports the 2560 × 1280 banner. To regenerate it on Windows, supply Georgia, Georgia Italic and Arial from the system fonts directory.

```sh
uvx --with pillow==13.0.0 --with fonttools python docs/artwork/typeset.py --serif C:/Windows/Fonts/georgia.ttf --italic C:/Windows/Fonts/georgiai.ttf --ipa C:/Windows/Fonts/arial.ttf
```
