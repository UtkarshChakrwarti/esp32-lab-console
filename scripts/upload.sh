#!/bin/sh
set -eu
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
serial_port=${1:-/dev/cu.usbmodem101}
board_fqbn='esp32:esp32:esp32c3:CDCOnBoot=cdc,PartitionScheme=huge_app'
arduino-cli compile --fqbn "$board_fqbn" --build-path "$task_root/build" "$task_root/firmware/LabConsole"
arduino-cli upload --fqbn "$board_fqbn" --port "$serial_port" --input-dir "$task_root/build" "$task_root/firmware/LabConsole"
