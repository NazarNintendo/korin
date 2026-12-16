#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# Keep Git Bash from rewriting paths passed to Linux containers.
case "$(uname -s)" in MINGW*|MSYS*) export MSYS_NO_PATHCONV=1 ;; esac

compose=(docker compose --profile storage)
if command -v sha256sum >/dev/null; then
    checksum=(sha256sum)
elif command -v shasum >/dev/null; then
    checksum=(shasum -a 256)
else
    echo "Install sha256sum or shasum to verify backup checksums." >&2
    exit 1
fi

service_id() {
    "${compose[@]}" ps --all --quiet "$1" | tr -d '\r'
}

inspect() {
    docker inspect --format "$1" "$2" | tr -d '\r'
}

wait_healthy() {
    local service=$1 container=$2 status deadline=$((SECONDS + 120))
    while (( SECONDS < deadline )); do
        status=$(inspect '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container") || return 1
        case "$status" in
            healthy|running) return 0 ;;
            exited|dead|unhealthy) break ;;
        esac
        sleep 1
    done
    echo "$service did not become ready." >&2
    return 1
}

db=$(service_id neo4j)
if [[ -z $db ]]; then
    echo "Start the selected Korin Compose project before backing up its archive." >&2
    exit 1
fi
project=$(inspect '{{index .Config.Labels "com.docker.compose.project"}}' "$db")
image=$(inspect '{{.Image}}' "$db")

mkdir -p backups
lock="backups/.backup-$project.lock"
if ! mkdir "$lock"; then
    echo "Cannot acquire $lock. Check for an active backup before removing a stale lock." >&2
    exit 1
fi

stage=''
completed=''
stopped_ids=()
stopped_names=()

restart_services() {
    local index failed=0
    [[ -n ${stopped_ids[0]+set} ]] || return 0
    for (( index=${#stopped_ids[@]}-1; index>=0; index-- )); do
        [[ -n ${stopped_ids[index]} ]] || continue
        if docker start "${stopped_ids[index]}" >/dev/null &&
            wait_healthy "${stopped_names[index]}" "${stopped_ids[index]}"; then
            stopped_ids[index]=''
        else
            failed=1
        fi
    done
    return "$failed"
}

finish() {
    local result=$?
    trap - EXIT
    trap '' HUP INT TERM
    if ! restart_services; then
        echo "Service recovery failed. Check docker compose ps --all." >&2
        result=1
    fi
    if ! rmdir "$lock"; then
        echo "Could not remove the backup lock at $lock." >&2
        result=1
    fi
    if [[ -n $completed ]]; then
        echo "Verified backup saved to $PWD/$completed"
    elif [[ -n $stage ]]; then
        echo "Backup incomplete. Partial files are in $PWD/$stage" >&2
    fi
    exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

stop_service() {
    local service=$1 container=$2
    [[ -n $container ]] || return 0
    case "$(inspect '{{.State.Status}}' "$container")" in
        running)
            stopped_ids+=("$container")
            stopped_names+=("$service")
            docker stop --timeout 60 "$container" >/dev/null
            ;;
        exited|created) ;;
        *) echo "Cannot back up while $service is in its current state." >&2; return 1 ;;
    esac
    if [[ $service == neo4j || $service == rustfs ]] &&
        [[ $(inspect '{{.State.ExitCode}}' "$container") == 137 ]]; then
        echo "$service was killed before a graceful shutdown. Restart it before retrying." >&2
        return 1
    fi
}

frontend=$(service_id frontend)
backend=$(service_id backend)
store=$(service_id rustfs)
if [[ -n $store ]]; then
    objects=$(inspect '{{range .Mounts}}{{if and (eq .Destination "/data") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}' "$store")
    if [[ -z $objects ]]; then
        echo "Could not find the RustFS volume at /data." >&2
        exit 1
    fi
else
    # The optional volume can outlive a removed RustFS container.
    objects=$(docker volume ls --quiet --filter "label=com.docker.compose.project=$project" \
        --filter 'label=com.docker.compose.volume=objects' | tr -d '\r')
    if [[ $objects == *$'\n'* ]]; then
        echo "More than one RustFS volume matches $project." >&2
        exit 1
    fi
fi

stage=$(mktemp -d "backups/.partial-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
stop_service frontend "$frontend"
stop_service backend "$backend"
stop_service rustfs "$store"
stop_service neo4j "$db"

echo "Dumping the Neo4j databases."
for database in neo4j system; do
    docker run --rm --network none --hostname localhost --volumes-from "$db" --entrypoint neo4j-admin "$image" \
        database dump "$database" --to-stdout > "$stage/$database.dump"
done

archives=(neo4j.dump system.dump)
if [[ -n $objects ]]; then
    echo "Archiving the RustFS data volume."
    docker run --rm --network none --volume "$objects:/objects:ro" --entrypoint tar "$image" \
        -C /objects -cf - . | gzip -c > "$stage/objects.tar.gz"
    archives+=(objects.tar.gz)
fi
restart_services

# Load every dump into fresh temporary storage. This reads the entire dump and
# leaves the original database and its volume out of the verification.
for database in neo4j system; do
    docker run --rm --network none --hostname localhost -i --volume /data --entrypoint neo4j-admin "$image" \
        database load "$database" --from-stdin < "$stage/$database.dump"
done
if [[ -n $objects ]]; then
    tar -tzf "$stage/objects.tar.gz" > "$stage/objects.list"
    gzip -t "$stage/objects.tar.gz"
fi
(
    cd -- "$stage"
    "${checksum[@]}" "${archives[@]}" > SHA256SUMS
    "${checksum[@]}" -c SHA256SUMS
)

destination="backups/${stage#backups/.partial-}"
if [[ -e $destination ]]; then
    echo "The backup destination already exists: $destination" >&2
    exit 1
fi
mv -- "$stage" "$destination"
completed=$destination
