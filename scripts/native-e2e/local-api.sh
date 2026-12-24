#!/usr/bin/env bash
# Starts or stops the local API server (tools/local-api/local-api.ts) for a
# native E2E run (M4b).
#
# Usage:
#   local-api.sh start <state-dir> <port>
#   local-api.sh stop <state-dir>
#
# start runs the command the header of tools/local-api/local-api.ts documents,
# with the given port, and returns only once its stdout holds its one ready
# line. The server's stdout and stderr go to <state-dir>/local-api.log and
# <state-dir>/local-api.log.err; its pid is kept in <state-dir>/local-api.pid.
# A server that exits before it prints the ready line, or does not print it
# within LOCAL_API_START_SECONDS seconds (default 60, canonical decimal 1 to
# 300; anything else exits 2), is stopped and the start exits 1. A start while
# the recorded pid is still alive exits 2.
#
# stop sends SIGTERM to the recorded pid and waits up to 15 seconds for it to
# exit, then SIGKILLs it and exits 1 if it ignored SIGTERM. With no pid file
# there is nothing to stop (exit 0); a pid file that holds no pid is an error
# (exit 1) and is left in place.
set -euo pipefail

usage() {
  echo "usage: local-api.sh start <state-dir> <port> | local-api.sh stop <state-dir>" >&2
  exit 2
}

[ "$#" -ge 1 ] || usage
command_name="$1"
shift

case "$command_name" in
start)
  [ "$#" -eq 2 ] || usage
  state_dir="$1"
  port="$2"
  ;;
stop)
  [ "$#" -eq 1 ] || usage
  state_dir="$1"
  ;;
*)
  usage
  ;;
esac

pid_file="$state_dir/local-api.pid"
log="$state_dir/local-api.log"
err_log="$state_dir/local-api.log.err"

if [ "$command_name" = "start" ]; then
  # Canonical decimal only, and in the port range: this value reaches the
  # command line and the ready line the script compares against.
  if ! [[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] || [ "$port" -gt 65535 ]; then
    echo "error: port must be a decimal integer from 1 to 65535 (got '$port')" >&2
    exit 2
  fi

  # How long the server may take to print its ready line: canonical decimal
  # only, 1 to 300 seconds.
  start_seconds="${LOCAL_API_START_SECONDS:-60}"
  if ! [[ "$start_seconds" =~ ^[1-9][0-9]{0,2}$ ]] || [ "$start_seconds" -gt 300 ]; then
    echo "error: LOCAL_API_START_SECONDS must be a decimal integer from 1 to 300 (got '$start_seconds')" >&2
    exit 2
  fi

  mkdir -p "$state_dir"
  if [ -f "$pid_file" ]; then
    old_pid=""
    IFS= read -r old_pid <"$pid_file" || old_pid=""
    old_pid="${old_pid%$'\r'}"
    if [[ "$old_pid" =~ ^[1-9][0-9]*$ ]] && kill -0 "$old_pid" 2>/dev/null; then
      echo "error: the local API is already running (pid $old_pid)" >&2
      exit 2
    fi
    rm -f "$pid_file"
  fi

  # The documented command, with the port it was given, and the one ready
  # line it prints once it listens.
  ready="local-api: listening on http://127.0.0.1:$port"
  : >"$log"
  : >"$err_log"
  node --import ./tools/d1-parity/ts-resolve.mjs tools/local-api/local-api.ts --host 127.0.0.1 --port "$port" >"$log" 2>"$err_log" &
  pid=$!
  printf '%s\n' "$pid" >"$pid_file"

  is_ready() {
    local line
    while IFS= read -r line || [ -n "$line" ]; do
      line="${line%$'\r'}"
      if [ "$line" = "$ready" ]; then
        return 0
      fi
    done <"$log"
    return 1
  }

  polls=0
  max_polls=$((start_seconds * 4))
  outcome=""
  while :; do
    if is_ready; then
      outcome=ready
      break
    fi
    if ! kill -0 "$pid" 2>/dev/null; then
      status=0
      wait "$pid" || status=$?
      rm -f "$pid_file"
      echo "error: local-api exited with status $status before it printed its ready line" >&2
      if [ -s "$err_log" ]; then cat "$err_log" >&2; fi
      if [ -s "$log" ]; then cat "$log" >&2; fi
      exit 1
    fi
    if [ "$polls" -ge "$max_polls" ]; then
      outcome=timeout
      break
    fi
    sleep 0.25
    polls=$((polls + 1))
  done

  if [ "$outcome" = "timeout" ]; then
    kill -TERM "$pid" 2>/dev/null || true
    waits=0
    while kill -0 "$pid" 2>/dev/null; do
      if [ "$waits" -ge 20 ]; then
        kill -KILL "$pid" 2>/dev/null || true
        break
      fi
      sleep 0.1
      waits=$((waits + 1))
    done
    wait "$pid" 2>/dev/null || true
    rm -f "$pid_file"
    echo "error: local-api did not print its ready line within $start_seconds seconds (expected '$ready')" >&2
    exit 1
  fi

  echo "$ready"
  exit 0
fi

if [ ! -f "$pid_file" ]; then
  echo "nothing to stop"
  exit 0
fi

pid=""
IFS= read -r pid <"$pid_file" || pid=""
pid="${pid%$'\r'}"
if ! [[ "$pid" =~ ^[1-9][0-9]*$ ]]; then
  echo "error: $pid_file does not hold a pid (got '$pid')" >&2
  exit 1
fi

if ! kill -0 "$pid" 2>/dev/null; then
  rm -f "$pid_file"
  echo "the local API (pid $pid) is not running any more"
  exit 0
fi

kill -TERM "$pid" 2>/dev/null || true
polls=0
while kill -0 "$pid" 2>/dev/null; do
  if [ "$polls" -ge 30 ]; then
    kill -KILL "$pid" 2>/dev/null || true
    rm -f "$pid_file"
    echo "error: local-api ignored SIGTERM for 15 seconds and was killed" >&2
    exit 1
  fi
  sleep 0.5
  polls=$((polls + 1))
done

rm -f "$pid_file"
echo "stopped the local API (pid $pid)"
exit 0
