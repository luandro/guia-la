#!/usr/bin/env bash
# Runs one Maestro flow REPEAT times against an iOS app on an iPhone
# simulator and records per-run results (M4a: S13 on iOS, twin of
# run-flows.sh).
#
# Env:
#   APP_PATH  the .app bundle, installed again before every iteration
#   APP_ID    iOS bundle id that is uninstalled before every iteration
#   OUT_DIR   where results.tsv, the JUnit XML, the debug output and one
#             video per iteration go
#   FLOW      the Maestro flow file
#   REPEAT    canonical decimal 1..20 iterations (default 1)
#   MAESTRO_DRIVER_STARTUP_TIMEOUT
#             how long Maestro waits for its iOS driver, in ms (default
#             600000)
#
# Needs xcrun, node and Maestro on PATH: node reads the JSON device list and
# starts the recorder. Written for bash 3.2 as well, the bash macOS ships.
#
# A failed iteration is recorded, not fatal: the loop always finishes so the
# flake rate has a denominator. Exit 0 only when every iteration passed.
#
# results.tsv exit column:
#   0      the iteration passed
#   other  Maestro's exit status for a failed flow
#   other  simctl install's exit status when the app could not be installed
# A preparation failure (install) records 0 seconds, skips Maestro and the
# recording for that iteration and continues with the next one.
#
# Before the loop the script stops without a results file when an input is
# invalid (exit 2), no iPhone is available (exit 2) or the simulator does
# not boot (the simctl exit status).
set -euo pipefail

REPEAT="${REPEAT:-1}"

# Maestro waits 120 s for its iOS driver by default. On a CI Mac the first
# start took just longer than that, so wait up to 10 minutes.
export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-600000}"

# Canonical decimal only, checked before any arithmetic: 08, 00001 or an
# oversized digit string would pass a numeric comparison and then break the
# loop arithmetic (octal) or overflow it.
if ! [[ "$REPEAT" =~ ^([1-9]|1[0-9]|20)$ ]]; then
  echo "error: REPEAT must be a decimal integer from 1 to 20 (got '$REPEAT')" >&2
  exit 2
fi

for name in APP_PATH APP_ID OUT_DIR FLOW; do
  if [ -z "${!name:-}" ]; then
    echo "error: $name is required" >&2
    exit 2
  fi
done

# APP_ID is passed to simctl, so accept only an iOS bundle id: ASCII letters,
# digits and hyphens, in dot-separated parts.
if ! [[ "$APP_ID" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]]; then
  echo "error: APP_ID must be an iOS bundle id (got '$APP_ID')" >&2
  exit 2
fi

# The bundle is installed once per iteration. A path that is not there would
# show up as REPEAT failed iterations; stop here instead.
if [ ! -d "$APP_PATH" ]; then
  echo "error: APP_PATH must be an existing directory, the .app bundle (got '$APP_PATH')" >&2
  exit 2
fi

# The recorder is started by path (see start_recorder), so the tool is
# resolved once here. Every call below uses the path xcrun reports.
SIMCTL="$(xcrun --find simctl)"

# The first available iPhone in the list, whatever its runtime. `available`
# already leaves out what the active Xcode cannot run. The filter exits 3
# when the list holds no iPhone; any other status is a failed listing.
pick_code=0
udid="$(
  "$SIMCTL" list devices available --json |
    node -e '
      const text = require("node:fs").readFileSync(0, "utf8");
      const list = JSON.parse(text);
      const iphone = Object.values(list.devices ?? {}).flat().find(
        (device) =>
          typeof device.name === "string" &&
          device.name.startsWith("iPhone") &&
          typeof device.udid === "string" &&
          device.udid !== "",
      );
      if (!iphone) process.exit(3);
      process.stdout.write(iphone.udid);
    '
)" || pick_code=$?
case "$pick_code" in
  0) ;;
  3)
    echo "error: no available iPhone simulator: the list of available devices holds none" >&2
    exit 2
    ;;
  *)
    echo "error: could not read the simulator list: simctl list devices available --json exited $pick_code" >&2
    exit "$pick_code"
    ;;
esac

# boot refuses a device that is already booted, so its status alone is not
# fatal. bootstatus -b boots what is not booted and returns once the device
# is up; its status is.
"$SIMCTL" boot "$udid" ||
  echo "note: simctl boot exited $?; waiting on bootstatus" >&2
"$SIMCTL" bootstatus "$udid" -b

# start_recorder <video>: starts the recording of the simulator's display
# and prints the pid of the recorder, or nothing when it did not start.
#
# bash makes a background job of a non-interactive script ignore SIGINT, and
# SIGINT is what makes simctl finish the file. So the recorder is not a job
# of this shell: node, started in the foreground, starts it detached.
start_recorder() {
  node -e '
    const { spawn } = require("node:child_process");
    const [tool, ...args] = process.argv.slice(1);
    const recorder = spawn(tool, args, {
      stdio: ["ignore", "ignore", "inherit"],
      detached: true,
    });
    recorder.on("spawn", () => {
      process.stdout.write(String(recorder.pid) + "\n");
    });
    recorder.on("error", (error) => {
      console.error("recorder: " + error.message);
      process.exitCode = 1;
    });
    recorder.unref();
  ' "$SIMCTL" io "$udid" recordVideo --force "$1"
}

# stop_recorder <pid> <run>: SIGINT makes simctl finish the file and exit.
# The recorder is not a job of this shell, so there is nothing to wait for:
# it is gone once the file is written. One that is still there after 15
# seconds is killed: its video is lost, the iteration result is not.
stop_recorder() {
  local pid="$1" run="$2" polls=0
  kill -INT "$pid" 2>/dev/null || return 0
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$polls" -ge 30 ]; then
      kill -KILL "$pid" 2>/dev/null || true
      echo "warning: run $run: the recorder ignored SIGINT for 15 seconds and was killed; its video is unusable" >&2
      return 0
    fi
    sleep 0.5
    polls=$((polls + 1))
  done
}

mkdir -p "$OUT_DIR"
printf 'run\tresult\tseconds\texit\n' > "$OUT_DIR/results.tsv"
passes=0

for ((i = 1; i <= REPEAT; i++)); do
  # Installing over an installed app keeps its data container, so the app is
  # uninstalled first. Nothing is installed before the first iteration: there
  # the uninstall fails or has nothing to do, and both are the clean state
  # wanted here, so its status is not checked. Data that survived by accident
  # cannot pass either: the flow starts at the first-launch language picker.
  "$SIMCTL" uninstall "$udid" "$APP_ID" || true
  install_code=0
  "$SIMCTL" install "$udid" "$APP_PATH" || install_code=$?
  if [ "$install_code" -ne 0 ]; then
    printf '%s\t%s\t%s\t%s\n' "$i" fail 0 "$install_code" >> "$OUT_DIR/results.tsv"
    continue
  fi

  # simctl records until it receives SIGINT and writes the last of the file
  # on the way out.
  video="$OUT_DIR/run-$i.mp4"
  recorder="$(start_recorder "$video")" || recorder=""
  if [ -z "$recorder" ]; then
    echo "warning: run $i: the recorder did not start, so there is no video" >&2
  fi

  # The recorder sends no ready signal and misses the first frames while it
  # starts: give it a moment before the app can launch.
  sleep 1

  # The preparation above is not part of the measured iteration.
  start=$(date +%s)
  code=0
  maestro test --device "$udid" "$FLOW" \
    --format junit --output "$OUT_DIR/run-$i.xml" \
    --test-output-dir "$OUT_DIR/run-$i" \
    --debug-output "$OUT_DIR/run-$i" \
    --flatten-debug-output || code=$?
  seconds=$(( $(date +%s) - start ))

  stop_recorder "$recorder" "$i"
  if [ ! -s "$video" ]; then
    echo "warning: run $i has no video ($video)" >&2
  fi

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
