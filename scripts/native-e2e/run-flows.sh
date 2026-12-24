#!/usr/bin/env bash
# Runs one Maestro flow REPEAT times against an installed Android app and
# records per-run results (Phase 05, task 8: S13, the flake rate).
#
# Env:
#   APK_PATH  release APK installed once before the loop
#   APP_ID    Android package id whose state is cleared before every iteration
#   OUT_DIR   where results.tsv, the JUnit XML and the debug output go
#   FLOW      the Maestro flow file
#   REPEAT    canonical decimal 1..20 iterations (default 1)
#
# A failed iteration is recorded, not fatal: the loop always finishes so the
# flake rate has a denominator. Exit 0 only when every iteration passed.
#
# results.tsv exit column:
#   0      the iteration passed
#   other  Maestro's exit status for a failed flow
#   other  pm clear's exit status when the state could not be cleared
#   90     adb failed or the device shell reported an unexpected pidof status
#   91     the app process was still alive after 20 polls
# A preparation failure (pm clear, 90 or 91) records 0 seconds, skips Maestro
# for that iteration and continues with the next one.
set -euo pipefail

REPEAT="${REPEAT:-1}"

# Canonical decimal only, checked before any arithmetic: 08, 00001 or an
# oversized digit string would pass a numeric comparison and then break the
# loop arithmetic (octal) or overflow it.
if ! [[ "$REPEAT" =~ ^([1-9]|1[0-9]|20)$ ]]; then
  echo "error: REPEAT must be a decimal integer from 1 to 20 (got '$REPEAT')" >&2
  exit 2
fi

for name in APK_PATH APP_ID OUT_DIR FLOW; do
  if [ -z "${!name:-}" ]; then
    echo "error: $name is required" >&2
    exit 2
  fi
done

# APP_ID is passed to the device shell, so accept only an Android package id.
if ! [[ "$APP_ID" =~ ^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$ ]]; then
  echo "error: APP_ID must be an Android package id (got '$APP_ID')" >&2
  exit 2
fi

mkdir -p "$OUT_DIR"
adb install -r "$APK_PATH"

printf 'run\tresult\tseconds\texit\n' > "$OUT_DIR/results.tsv"
passes=0

for ((i = 1; i <= REPEAT; i++)); do
  # Clear the state here, not inside launchApp: Maestro's own clear and
  # force-stop race Android's task cleanup against the launch, which can kill
  # the freshly started process. A failed clear is recorded, not fatal.
  clear_code=0
  adb shell pm clear "$APP_ID" || clear_code=$?
  if [ "$clear_code" -ne 0 ]; then
    printf '%s\t%s\t%s\t%s\n' "$i" fail 0 "$clear_code" >> "$OUT_DIR/results.tsv"
    continue
  fi

  # pm clear kills the process asynchronously: wait until pidof reports it
  # gone, at most 20 polls 0.5 s apart. The marker line (rc=$?) tells "no
  # process" (status exactly 1) apart from a failed adb call or any other
  # pidof status, which prints no marker or a different one: those must never
  # read as a clean start. Only the last ^rc=[0-9]+$ line counts, so stray
  # output cannot fake a status; adb may terminate lines with CRLF.
  prep_code=""
  for ((poll = 1; poll <= 20; poll++)); do
    if ! out=$(adb shell "pidof $APP_ID; echo rc=\$?"); then
      prep_code=90
      break
    fi
    pidof_rc=""
    while IFS= read -r line; do
      line="${line%$'\r'}"
      if [[ "$line" =~ ^rc=([0-9]+)$ ]]; then
        pidof_rc="${BASH_REMATCH[1]}"
      fi
    done <<< "$out"
    case "$pidof_rc" in
      1) break ;; # the process is gone
      0) ;;       # still alive
      *) prep_code=90; break ;; # no marker or an unexpected pidof status
    esac
    if [ "$poll" -eq 20 ]; then
      prep_code=91
      break
    fi
    sleep 0.5
  done
  if [ -n "$prep_code" ]; then
    printf '%s\t%s\t%s\t%s\n' "$i" fail 0 "$prep_code" >> "$OUT_DIR/results.tsv"
    continue
  fi

  # The preparation above is not part of the measured iteration.
  start=$(date +%s)
  code=0
  maestro test "$FLOW" \
    --format junit --output "$OUT_DIR/run-$i.xml" \
    --test-output-dir "$OUT_DIR/run-$i" \
    --debug-output "$OUT_DIR/run-$i" \
    --flatten-debug-output || code=$?
  seconds=$(( $(date +%s) - start ))

  if [ "$code" -eq 0 ]; then
    result=pass
    passes=$((passes + 1))
  else
    result=fail
  fi
  printf '%s\t%s\t%s\t%s\n' "$i" "$result" "$seconds" "$code" >> "$OUT_DIR/results.tsv"
done

echo "Maestro smoke flow: $passes/$REPEAT run(s) passed"
cat "$OUT_DIR/results.tsv"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Native E2E smoke results"
    echo
    echo "| run | result | seconds | exit |"
    echo "| --- | --- | --- | --- |"
    while IFS=$'\t' read -r run result seconds code; do
      echo "| $run | $result | $seconds | $code |"
    done < <(tail -n +2 "$OUT_DIR/results.tsv")
  } >> "$GITHUB_STEP_SUMMARY"
fi

if [ "$passes" -ne "$REPEAT" ]; then
  exit 1
fi
exit 0
