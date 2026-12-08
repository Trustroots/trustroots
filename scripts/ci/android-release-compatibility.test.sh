#!/usr/bin/env bash
# Run the workflow's version and publish steps against a local release store.
set -euo pipefail

root=$(pwd)
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cd "$fixture"
export GITHUB_RUN_NUMBER=200 GITHUB_SHA=fixture-commit
export RUNNER_TEMP="$fixture" GITHUB_ENV="$fixture/env"
mkdir release tags published
workflow_step() {
  ruby -ryaml -e 'puts YAML.load_file(ARGV[0]).fetch("jobs").fetch("release").fetch("steps").find { |s| s["name"] == ARGV[1] }.fetch("run")' \
    "$root/.github/workflows/android-preview-release.yml" "$1"
}

git() {
  [[ "$1 $2 $3" == "push --atomic origin" ]]
  shift 3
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
      [[ "$2" == --clobber && $(cat "$directory/draft") == true ]]
      cp "$1" "$directory/"
      ;;
    edit)
      [[ "$1" == --draft=false ]]
      echo false > "$directory/draft"
      ;;
    download)
      [[ "$1" == --pattern && "$3" == --dir ]]
      mkdir -p "$4"
      cp "$directory/$2" "$4/"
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
  abort "incorrect F-Droid version" unless [code, version] == ARGV[1..2]
  base = "https://github.com/Trustroots/trustroots/releases/download/"
  url = recipe.fetch("Binaries").gsub("%v", version).gsub("%c", code)
  abort "unreachable binary URL" unless url.start_with?(base) && File.read("published/" + url.delete_prefix(base)) == "signed-fixture\n"
  pinned = recipe.fetch("Builds").find { |b| b.fetch("versionCode") == 100066 }
  old_url = pinned.fetch("binary", recipe.fetch("Binaries")).gsub("%v", pinned.fetch("versionName")).gsub("%c", "100066")
  abort "historical APK moved" unless old_url == base + "android-preview-100066-v0.1-20261110-1020/trustroots-android-0.1-20261110-1020.apk"
' "$root/distribution/fdroid/metadata/org.trustroots.android.yml" "$ANDROID_VERSION_CODE" "$ANDROID_VERSION_NAME"

# Freeze the discovery contract used by APKs shipped before numbered releases.
bridge="published/android-preview-${ANDROID_VERSION_CODE}-v${ANDROID_VERSION_NAME}"
[[ "${bridge#published/}" =~ ^android-preview-[0-9]+(-v[0-9A-Za-z._-]+)?$ ]]
[[ -f "$bridge/prerelease" && $(cat "$bridge/draft") == false && -s "$bridge/$apk" ]]
[[ $(cat "published/v$ANDROID_VERSION_NAME/title") == "$ANDROID_VERSION_NAME" ]]
[[ $(cat "$bridge/title") == "Android preview $ANDROID_VERSION_NAME" ]]
[[ "$apk" =~ ^trustroots-android-[0-9A-Za-z._-]+\.apk$ ]]
grep -Eq "\\bBuild ${ANDROID_VERSION_CODE}\\b" "$bridge/notes"
cmp "$bridge/$apk" "published/v$ANDROID_VERSION_NAME/$apk"

# Zapstore should publish the versioned release only once.
ruby -ryaml -e '
  filter = Regexp.new(YAML.load_file(ARGV[0]).fetch("release_filter"))
  abort "Zapstore skipped numbered release" unless filter.match?(ARGV[1])
  abort "Zapstore selected compatibility release" if filter.match?(ARGV[2])
' "$root/zapstore.yaml" "v$ANDROID_VERSION_NAME" "${bridge#published/}"

# A retry must reuse the signed bytes from the canonical release.
mv "$bridge" first-bridge
echo rebuilt-fixture > "release/$apk"
source publish.sh
cmp "$bridge/$apk" "first-bridge/$apk"

# GitHub can leave a draft if its asset upload fails.
echo true > "$bridge/draft"
echo incomplete > "$bridge/$apk"
source publish.sh
[[ $(cat "$bridge/draft") == false ]]
cmp "$bridge/$apk" "first-bridge/$apk"
