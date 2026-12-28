from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager, closing
from pathlib import Path
from typing import Annotated
from uuid import UUID, uuid4

import boto3
import httpx
from botocore.config import Config
from fastapi import Depends, FastAPI, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from neo4j import AsyncGraphDatabase
from neo4j.exceptions import ServiceUnavailable, SessionExpired
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .calendar_api import router as calendar_router
from .google_calendar import GoogleCalendar
from .graph import adjacent, archive_stats, neighborhood
from .migrations import migrate
from .models import (
    ArchiveStats,
    Details,
    Graph,
    Home,
    Person,
    PersonFields,
    Relationship,
    RelationshipInput,
    RelativeInput,
    RelativeResult,
    ResearchNote,
    ResearchNoteFields,
    Sex,
    TreeGraph,
    View,
)
from .photos import MAX_PHOTO_BYTES, Photos, validate_photo
from .repository import (
    Repository,
    get_person,
    insert_relationship,
    insert_research_note,
    research_notes,
)
from .storage import ArchiveError


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    database = os.environ.get("NEO4J_DATABASE", "neo4j")
    uri = os.environ.get("NEO4J_URI", "bolt://127.0.0.1:7687")
    user = os.environ.get("NEO4J_USER", "neo4j")
    async with (
        AsyncGraphDatabase.driver(
            uri, auth=(user, os.environ["NEO4J_PASSWORD"]), max_transaction_retry_time=5
        ) as driver,
        httpx.AsyncClient(timeout=20) as http,
    ):
        app.state.calendar_lock = asyncio.Lock()
        app.state.calendar = GoogleCalendar(
            http, Path(os.getenv("KORIN_CALENDAR_DIR", ".calendar-auth"))
        )
        await driver.verify_connectivity()
        await migrate(driver, database)
        app.state.repository = Repository(driver, database)
        endpoint = os.environ.get("KORIN_S3_ENDPOINT")
        app.state.photos = None
        if endpoint:
            with closing(
                boto3.client(
                    "s3",
                    endpoint_url=endpoint,
                    aws_access_key_id=os.environ["RUSTFS_ACCESS_KEY"],
                    aws_secret_access_key=os.environ["RUSTFS_SECRET_KEY"],
                    region_name="us-east-1",
                    config=Config(
                        s3={"addressing_style": "path"},
                        connect_timeout=3,
                        read_timeout=5,
                        retries={"total_max_attempts": 2},
                    ),
                )
            ) as client:
                app.state.photos = Photos(client)
                yield
        else:
            yield


def repository(request: Request) -> Repository:
    repo: Repository = request.app.state.repository
    return repo


Repo = Annotated[Repository, Depends(repository)]
app = FastAPI(title="korin", version="0.1.0", lifespan=lifespan)
app.include_router(calendar_router)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", "127.0.0.1", "backend", "testserver"],
)


@app.exception_handler(ArchiveError)
async def archive_error(_: Request, error: ArchiveError) -> JSONResponse:
    return JSONResponse({"message": error.message}, status_code=error.status)


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, error: RequestValidationError) -> JSONResponse:
    issues = [
        {"field": ".".join(map(str, issue["loc"][1:])), "message": issue["msg"]}
        for issue in error.errors()
    ]
    return JSONResponse(
        {"message": "Review the information and try again.", "issues": issues}, 422
    )


@app.exception_handler(ServiceUnavailable)
@app.exception_handler(SessionExpired)
async def connection_error(_: Request, __: Exception) -> JSONResponse:
    return JSONResponse(
        {"message": "The archive database is temporarily unavailable."}, 503
    )


@app.middleware("http")
async def archive_headers(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
async def health(repo: Repo) -> dict[str, str]:
    await repo.home()
    return {"status": "ready"}


@app.get("/api/home")
async def home(repo: Repo) -> Home:
    return await repo.home()


@app.post("/api/home", status_code=201)
async def create_home(fields: PersonFields, repo: Repo) -> Person:
    return await repo.create_person(fields, first=True)


@app.put("/api/home/{person_id}")
async def set_home(person_id: UUID, repo: Repo) -> Home:
    return await repo.set_home(str(person_id))


@app.get("/api/people")
async def search(
    repo: Repo, q: Annotated[str, Query(max_length=643)] = "", sex: Sex | None = None
) -> list[Person]:
    return await repo.search(q, sex)


@app.post("/api/people", status_code=201)
async def create_person(fields: PersonFields, repo: Repo) -> Person:
    return await repo.create_person(fields)


@app.get("/api/people/{person_id}")
async def person(person_id: UUID, repo: Repo) -> Person:
    return await repo.read(get_person, str(person_id))


@app.put("/api/people/{person_id}")
async def edit_person(person_id: UUID, fields: PersonFields, repo: Repo) -> Person:
    return await repo.update_person(str(person_id), fields)


@app.get("/api/people/{person_id}/research-notes")
async def list_research_notes(person_id: UUID, repo: Repo) -> list[ResearchNote]:
    return await repo.read(research_notes, str(person_id))


@app.post("/api/people/{person_id}/research-notes", status_code=201)
async def add_research_note(
    person_id: UUID, fields: ResearchNoteFields, repo: Repo
) -> ResearchNote:
    return await repo.write(insert_research_note, str(person_id), str(uuid4()), fields)


@app.get("/api/people/{person_id}/photo")
async def photo(person_id: UUID, request: Request) -> Response:
    photos: Photos | None = request.app.state.photos
    data = await run_in_threadpool(photos.read, str(person_id)) if photos else None
    if data is None:
        return Response(status_code=204)
    return Response(data, media_type="image/jpeg")


@app.put("/api/people/{person_id}/photo", status_code=204)
async def replace_photo(person_id: UUID, request: Request, repo: Repo) -> Response:
    photos: Photos | None = request.app.state.photos
    if photos is None:
        raise ArchiveError(503, "Photo storage is temporarily unavailable.")
    if request.headers.get("content-type") != "image/jpeg":
        raise ArchiveError(415, "Upload a cropped 512 × 512 JPEG.")
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > MAX_PHOTO_BYTES:
            raise ArchiveError(413, "The cropped photo exceeds 1 MB.")
        payload.extend(chunk)
    data = await run_in_threadpool(validate_photo, bytes(payload))
    await repo.write(get_person, str(person_id))
    await run_in_threadpool(photos.replace, str(person_id), data)
    return Response(status_code=204)


@app.get("/api/people/{person_id}/relationships")
async def relationships(person_id: UUID, repo: Repo) -> Graph:
    return await repo.read(adjacent, str(person_id))


@app.post("/api/people/{person_id}/relatives", status_code=201)
async def add_relative(
    person_id: UUID, fields: RelativeInput, repo: Repo
) -> RelativeResult:
    return await repo.add_relative(str(person_id), fields)


@app.post("/api/relationships", status_code=201)
async def add_relationship(fields: RelationshipInput, repo: Repo) -> Relationship:
    return await repo.write(
        insert_relationship, str(fields.source), str(fields.target), fields.details
    )


@app.put("/api/relationships/{edge_id}")
async def edit_relationship(
    edge_id: UUID, details: Details, repo: Repo
) -> Relationship:
    return await repo.update_relationship(str(edge_id), details)


@app.delete("/api/relationships/{edge_id}", status_code=204)
async def unlink_relationship(edge_id: UUID, repo: Repo) -> Response:
    await repo.unlink(str(edge_id))
    return Response(status_code=204)


@app.get("/api/stats")
async def stats(repo: Repo) -> ArchiveStats:
    return await repo.read(archive_stats)


@app.get("/api/graph/{person_id}")
async def graph(
    person_id: UUID,
    repo: Repo,
    view: View = View.extended,
    depth: Annotated[int, Query(ge=1, le=20)] = 2,
    blocked: Annotated[list[UUID] | None, Query(max_length=180)] = None,
    expanded: Annotated[list[UUID] | None, Query(max_length=180)] = None,
) -> TreeGraph:
    return await repo.read(
        neighborhood,
        str(person_id),
        view,
        depth,
        set(map(str, blocked or [])),
        set(map(str, expanded or [])),
    )
