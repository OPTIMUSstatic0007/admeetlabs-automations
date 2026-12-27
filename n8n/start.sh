#!/bin/sh
# Loads each canvas once, so changes made inside n8n are kept. Delete .n8n/.canvas-<name> to load one again.
for file in /flows/*.json; do
  id=$(basename "$file" .json); mark=/home/node/.n8n/.canvas-$id
  [ -f "$mark" ] && continue
  n8n import:workflow --input="$file" && n8n publish:workflow --id="$id" && touch "$mark" || exit 1
done
exec n8n start
