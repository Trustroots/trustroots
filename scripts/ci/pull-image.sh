#!/usr/bin/env bash
set -euo pipefail

# Keep the entire tag or digest intact. Only the registry prefix changes.
image=${1:?Expected Docker Hub repository and version}
mirror=${2:?Expected mirror prefix}
if ! docker pull "$image" >&2; then
  image="$mirror/$image"
  echo "Docker Hub pull failed, trying $image" >&2
  docker pull "$image" >&2
fi
printf '%s\n' "$image"
