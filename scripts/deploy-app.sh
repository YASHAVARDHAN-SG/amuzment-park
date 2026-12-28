#!/usr/bin/env bash
set -euo pipefail
umask 077
exec 9>/run/wonderpark-release.lock
flock -n 9
cd /etc/wonderpark
test -s api.env
grep -Eq '^JWT_SECRET=.{32,}$' api.env
grep -q '^WEB_ORIGIN=.' api.env
grep -q '^DATABASE_URL=.' api.env
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -f "$DOCKER_CONFIG/config.json"; rmdir "$DOCKER_CONFIG"' EXIT
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin "${API_IMAGE%%/*}"
docker pull "$API_IMAGE"
docker pull "$WEB_IMAGE"
docker network inspect wonderpark >/dev/null 2>&1 || docker network create wonderpark

# Keep the old pair running until the new API passes its health check.
release=$(date +%s)
api="wonderpark-api-$release"
web="wonderpark-web-$release"
old_api=$(docker ps -aq --filter label=wonderpark.role=api)
old_web=$(docker ps -aq --filter label=wonderpark.role=web)
rollback() {
  docker rm -f "$web" "$api" >/dev/null 2>&1 || true
  docker network rm "wp-$release" >/dev/null 2>&1 || true
  if [[ -n "$old_web" ]]; then docker start $old_web; fi
}
trap rollback ERR
docker run -d --name "$api" --network wonderpark --network-alias "api-$release" \
  --label wonderpark.role=api --restart unless-stopped --env-file api.env \
  -e API_PORT=4000 "$API_IMAGE"
healthy=false
for attempt in {1..30}; do
  if docker exec "$api" node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1))" 2>/dev/null; then
    healthy=true
    break
  fi
  sleep 3
done
[[ "$healthy" == true ]]
# Resolve nginx's fixed upstream name to this release on its own network.
docker network create "wp-$release"
docker network connect --alias api "wp-$release" "$api"
if [[ -n "$old_web" ]]; then docker stop $old_web; fi
docker run -d --name "$web" --network "wp-$release" --label wonderpark.role=web \
  --restart unless-stopped -p 80:8080 "$WEB_IMAGE"
curl -fsS --retry 10 --retry-connrefused --retry-delay 2 http://127.0.0.1/ >/dev/null
curl -fsS http://127.0.0.1/api/health >/dev/null
trap - ERR
for container in $old_web $old_api; do
  previous=$(docker inspect --format '{{.Name}}' "$container")
  docker rm -f "$container"
  docker network rm "wp-${previous##*-}" >/dev/null 2>&1 || true
done
