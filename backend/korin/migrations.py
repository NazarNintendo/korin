from pathlib import Path

from neo4j import AsyncDriver


async def migrate(driver: AsyncDriver, database: str) -> None:
    root = Path(__file__).resolve().parents[1] / "migrations"
    async with driver.session(database=database) as session:
        await (
            await session.run(
                "CREATE CONSTRAINT migration_version IF NOT EXISTS "
                "FOR (m:KorinMigration) REQUIRE m.version IS UNIQUE"
            )
        ).consume()
        result = await session.run(
            "MATCH (m:KorinMigration) RETURN m.version AS version"
        )
        applied = {record["version"] async for record in result}
        for migration in sorted(root.glob("[0-9]*.cypher")):
            if migration.stem in applied:
                continue
            for statement in migration.read_text(encoding="utf-8").split(";"):
                if statement.strip():
                    await (await session.run(statement.strip())).consume()
            await (
                await session.run(
                    "MERGE (:KorinMigration {version: $version})",
                    version=migration.stem,
                )
            ).consume()
