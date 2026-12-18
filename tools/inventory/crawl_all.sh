#!/bin/bash
# Crawl every main-menu entry (one emulator at a time). Usage: crawl_all.sh [names...]
cd "$(dirname "$0")"
run() { python3 crawl.py "$@"; }
todo=("$@"); [ ${#todo[@]} -eq 0 ] && todo=(calllog contacts calendar messages memo apps alarms settings)
for n in "${todo[@]}"; do
  case $n in
    calllog)  run calllog 5 lsk 1 ;;
    contacts) run contacts 5 lsk 2 ;;
    calendar) run calendar 5 lsk 3 ;;
    messages) run messages 5 lsk 5 ;;
    memo)     run memo 5 lsk 6 ;;
    apps)     run apps 5 lsk 7 ;;
    alarms)   run alarms 5 lsk 8 ;;
    settings) run settings 4 lsk 9 ;;
    calopts)  run calopts 5 lsk 3 lsk ;;
  esac
done
