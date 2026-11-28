#!/usr/bin/env bash
set -euo pipefail

SERVICE="web"
MIN_REPLICAS=2
MAX_REPLICAS=6
SCALE_UP_CPU=25
SCALE_DOWN_CPU=10
CHECK_INTERVAL=5
SCALE_UP_COOLDOWN=20
SCALE_DOWN_COOLDOWN=60

LAST_SCALE_TIME=0
LAST_ACTION="none"

echo "Starting Docker Compose auto-scaler for '$SERVICE' (min=$MIN_REPLICAS, max=$MAX_REPLICAS)..."

while true; do
  CONTAINERS=$(docker compose ps -q "$SERVICE")
  CURRENT=$(echo "$CONTAINERS" | grep -c . || true)

  if [ "$CURRENT" -eq 0 ]; then
    sleep "$CHECK_INTERVAL"
    continue
  fi

  AVG_CPU=$(docker stats --no-stream --format "{{.CPUPerc}}" $CONTAINERS \
    | tr -d '%' \
    | awk '{sum+=$1; n++} END {if (n>0) printf "%.0f", sum/n; else print 0}')

  NOW=$(date +%s)
  ELAPSED=$((NOW - LAST_SCALE_TIME))

  echo "[$(date +%H:%M:%S)] Replicas: $CURRENT | Avg CPU: ${AVG_CPU}% | Since last scale: ${ELAPSED}s"

  if [ "$AVG_CPU" -gt "$SCALE_UP_CPU" ] && [ "$CURRENT" -lt "$MAX_REPLICAS" ]; then
    if [ "$LAST_ACTION" = "none" ] || [ "$ELAPSED" -ge "$SCALE_UP_COOLDOWN" ]; then
      NEXT=$((CURRENT + 1))
      echo " -> High CPU (${AVG_CPU}%). Scaling UP to $NEXT replicas..."
      docker compose up -d --scale "$SERVICE=$NEXT" --no-recreate
      LAST_SCALE_TIME=$NOW
      LAST_ACTION="up"
    else
      echo " -> High CPU, but in scale-up cooldown ($((SCALE_UP_COOLDOWN - ELAPSED))s left)."
    fi
  elif [ "$AVG_CPU" -lt "$SCALE_DOWN_CPU" ] && [ "$CURRENT" -gt "$MIN_REPLICAS" ]; then
    if [ "$LAST_ACTION" = "none" ] || [ "$ELAPSED" -ge "$SCALE_DOWN_COOLDOWN" ]; then
      NEXT=$((CURRENT - 1))
      echo " -> Low CPU (${AVG_CPU}%). Scaling DOWN to $NEXT replicas..."
      docker compose up -d --scale "$SERVICE=$NEXT" --no-recreate
      LAST_SCALE_TIME=$NOW
      LAST_ACTION="down"
    else
      echo " -> Low CPU, but in scale-down cooldown ($((SCALE_DOWN_COOLDOWN - ELAPSED))s left)."
    fi
  fi

  sleep "$CHECK_INTERVAL"
done