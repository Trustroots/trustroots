#!/usr/bin/env bash
# Run the workflow's version and publish steps against a local release store.
set -euo pipefail

root=$(pwd)
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cd "$fixture"
export GITHUB_RUN_NUMBER=131 GITHUB_SHA=fixture-commit
export RUNNER_TEMP="$fixture" GITHUB_ENV="$fixture/env"
mkdir release tags published
workflow_step() {
  ruby -ryaml -e 'puts YAML.load_file(ARGV[0]).fetch("jobs").fetch("release").fetch("steps").find { |s| s["name"] == ARGV[1] }.fetch("run")' \
    "$root/.github/workflows/android-preview-release.yml" "$1"
}

git() {
  [[ "$1 $2" == "push origin" ]]
  shift 2
  for ref in "$@"; do
    [[ "$ref" == "$GITHUB_SHA:refs/tags/"* ]]
    touch "tags/${ref#*:refs/tags/}"
  done
}

gh() {
  local command="$2" tag="$3" directory="published/$3"
  shift 3
  case "$command" in
    view) [[ -d "$directory" ]] && cat "$directory/draft" ;;
    create)
      [[ -f "tags/$tag" && ! -d "$directory" ]]
      mkdir "$directory"
      while [[ "$1" != --* ]]; do cp "$1" "$directory/"; shift; done
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --prerelease) touch "$directory/prerelease"; shift ;;
          --verify-tag) shift ;;
          --title|--notes) echo "$2" > "$directory/${1#--}"; shift 2 ;;
          *) return 1 ;;
        esac
      done
      echo false > "$directory/draft"
      ;;
    upload)
      [[ $(cat "$directory/draft") == true ]]
      while [[ "$1" != --clobber ]]; do cp "$1" "$directory/"; shift; done
      ;;
    edit)
      [[ "$1" == --draft=false ]]
      echo false > "$directory/draft"
      ;;
    *) return 1 ;;
  esac
}

workflow_step 'Set preview version' > version.sh
source version.sh
source "$GITHUB_ENV"
apk="trustroots-android-${ANDROID_VERSION_NAME}.apk"
echo signed-fixture > "release/$apk"
workflow_step 'Publish GitHub prerelease' > publish.sh
source publish.sh

# The existing F-Droid recipe extracts the version and build from a source tag.
# Resolve its binary URL just as a client would, then read the published asset.
ruby -ryaml -e '
  recipe = YAML.load_file(ARGV[0])
  expected = Regexp.new(recipe.fetch("UpdateCheckMode").delete_prefix("Tags "))
  tag = Dir.children("tags").find { |t| expected.match?(t) } or abort "no F-Droid source tag"
  _, code_pattern, _, version_pattern = recipe.fetch("UpdateCheckData").split("|")
  code = tag.match(Regexp.new(code_pattern))[1]
  version = tag.match(Regexp.new(version_pattern))[1]
  abort "F-Droid matched the legacy tag" if expected.match?("android-preview-100131-v0.1.131")
  abort "incorrect F-Droid offset" unless recipe.fetch("VercodeOperation") == ["100000 + %c"]
  code = (100000 + Integer(code)).to_s
  abort "incorrect F-Droid version" unless [code, version] == ARGV[1..2]
  base = "https://github.com/Trustroots/trustroots/releases/download/"
  url = recipe.fetch("Binaries").gsub("%v", version).gsub("%c", code)
  abort "unreachable binary URL" unless url.start_with?(base) && File.read("published/" + url.delete_prefix(base)) == "signed-fixture\n"
  pinned = recipe.fetch("Builds").find { |b| b.fetch("versionCode") == 100066 }
  old_url = pinned.fetch("binary", recipe.fetch("Binaries")).gsub("%v", pinned.fetch("versionName")).gsub("%c", "100066")
  abort "historical APK moved" unless old_url == base + "android-preview-100066-v0.1-20261110-1020/trustroots-android-0.1-20261110-1020.apk"
' "$root/distribution/fdroid/metadata/org.trustroots.android.yml" "$ANDROID_VERSION_CODE" "$ANDROID_VERSION_NAME"

# Every tag and release produced by the real publish step must be version-only.
canonical="v$ANDROID_VERSION_NAME"
[[ $(ls tags) == "$canonical" && $(ls published) == "$canonical" ]]
[[ $(cat "published/$canonical/title") == "$ANDROID_VERSION_NAME" ]]
[[ -f "published/$canonical/prerelease" && $(cat "published/$canonical/draft") == false ]]
cmp "release/$apk" "published/$canonical/$apk"

# Zapstore should publish the versioned release only once.
ruby -ryaml -e '
  filter = Regexp.new(YAML.load_file(ARGV[0]).fetch("release_filter"))
  abort "Zapstore skipped numbered release" unless filter.match?(ARGV[1])
  abort "Zapstore selected compatibility release" if filter.match?(ARGV[2])
' "$root/zapstore.yaml" "v$ANDROID_VERSION_NAME" "android-preview-100131-v0.1.131"

# A retry leaves published bytes alone and can finish an interrupted draft.
echo rebuilt-fixture > "release/$apk"
source publish.sh
grep -qx signed-fixture "published/$canonical/$apk"
echo true > "published/$canonical/draft"
source publish.sh
[[ $(cat "published/$canonical/draft") == false ]]
cmp "release/$apk" "published/$canonical/$apk"
[[ $(ls tags) == "$canonical" && $(ls published) == "$canonical" ]]
