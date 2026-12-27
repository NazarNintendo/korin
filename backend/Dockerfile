FROM ghcr.io/astral-sh/uv:0.10.8 AS uv
FROM python:3.12.13-slim-bookworm
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_PYTHON_DOWNLOADS=never UV_NO_CACHE=1 PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
COPY korin ./korin
COPY migrations ./migrations
RUN mkdir -p /var/lib/korin-calendar && chown 10001:10001 /var/lib/korin-calendar && chmod 700 /var/lib/korin-calendar
USER 10001:10001
CMD ["/app/.venv/bin/uvicorn", "korin.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
