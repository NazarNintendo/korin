# Working on korin

- Keep the app private and local. Use an isolated Compose project and fresh volume for any test that writes records. Preserve the user's `.env`, archive volume and backups.
- Run `./start.sh` in Bash or Git Bash to start Korin and open its URL. Compose binds the frontend and Neo4j Bolt to loopback, on ports 8081 and 7687 by default. Use distinct host ports for isolated Compose projects.
- The Compose backend waits for Neo4j and RustFS to become healthy. RustFS stays on the Compose network.
- Run `./backup.sh` to capture Neo4j and the RustFS volume in gitignored `backups/`. Test script changes against a separate Compose project and fresh volumes.
- Keep date validation in `backend/korin/models.py`, Cypher and writes in the repository, and traversal in `graph.py`. Use parameters for values and acquire the archive write lock before reading mutation preconditions.
- Keep the frontend date contract in sync with Pydantic. Keep ELK coordinates and junctions in the frontend. Bundle assets locally.
- In `backend/` run `uv sync --locked`, `uv run --locked ruff format --check`, `uv run --locked ruff check`, `uv run --locked mypy` and `uv run --locked pytest`.
- In `frontend/` run `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. Use the README's isolated setup for the integration and browser suites.
- Use focused Conventional Commits. Keep personal data and credentials out of source control, logs and screenshots.
