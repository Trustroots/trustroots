#!/usr/bin/env bash
set -euo pipefail

version=${1:?Expected MongoDB version}
shell=mongosh
if [ "$version" = 4.4 ]; then
  shell=mongo
fi
image=$(bash scripts/ci/pull-image.sh "library/mongo:$version" public.ecr.aws/docker)
container=$(docker run --detach --pull never --tmpfs /data/db \
  --publish 127.0.0.1:27017:27017 "$image")
for attempt in {1..12}; do
  if docker exec "$container" "$shell" --quiet --eval 'quit(db.adminCommand({ping:1}).ok ? 0 : 1)'; then
    exit 0
  fi
  sleep 5
done
docker logs "$container"
exit 1
