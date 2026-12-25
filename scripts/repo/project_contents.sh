#!/usr/bin/env bash
OUT="project_contents.txt"

{
  printf '===== PROJECT CONTENTS =====\n\n'
  printf '===== PROJECT TREE (with file metadata) =====\n\n'

  count_lines() {
    awk 'END { print NR }' "$1"
  }

  human_size() {
    awk -v bytes="$1" 'BEGIN {
      if (bytes < 1024) {
        printf "%d B", bytes
        exit
      }
      split("KB MB GB", units)
      value = bytes / 1024
      unit = 1
      while (value >= 1024 && unit < 3) {
        value /= 1024
        unit++
      }
      printf "%.1f %s", value, units[unit]
    }'
  }

  describe_file() {
    local path=$1
    local bytes mime
    bytes=$(wc -c < "$path" | tr -d ' ')
    if [[ $bytes -eq 0 ]]; then
      printf 'empty'
      return
    fi

    mime=$(file -b --mime-type "$path" 2>/dev/null || true)
    case "$mime" in
      text/*|application/json|application/javascript|application/xml|image/svg+xml)
        local lines
        lines=$(count_lines "$path")
        if [[ $lines -eq 1 ]]; then
          printf '1 line'
        else
          printf '%s lines' "$lines"
        fi
        ;;
      image/*)
        local dims=''
        if command -v sips >/dev/null 2>&1; then
          dims=$(sips -g pixelWidth -g pixelHeight "$path" 2>/dev/null | awk '/pixelWidth:/ { w = $2 } /pixelHeight:/ { h = $2 } END { if (w != "" && h != "") print w "x" h }')
        fi
        if [[ -n $dims ]]; then
          printf '%s, %s' "$dims" "$(human_size "$bytes")"
        else
          printf '%s' "$(human_size "$bytes")"
        fi
        ;;
      *)
        printf '%s' "$(human_size "$bytes")"
        ;;
    esac
  }

  tree -I 'dist|node_modules|Test-*.svelte|test-*.md|test-*.astro|test.css' -fi --noreport \
  | while IFS= read -r path; do
      if [[ -d $path ]]; then
        printf '%s\n' "$path"
      elif [[ -f $path ]]; then
        printf '%s (%s)\n' "$path" "$(describe_file "$path")"
      fi
    done \
  | awk '
    {
      split($0, parts, "/");
      depth = length(parts) - 1;
      indent = "";
      for (i = 1; i < depth; i++) indent = indent "│   ";
      if (depth > 0) {
        sub(".*/", "", $0);
        printf "%s├── %s\n", indent, $0;
      } else {
        print $0;
      }
    }'

  printf '\n\n===== FILE CONTENTS =====\n\n'
  find . -type f \
    ! -path "*/node_modules/*" \
    ! -path "*/dist/*" \
    ! -path "*/scripts/*" \
    ! -path "*/tests/*" \
    ! -path "*/.blocklist/*" \
    ! -path "*/.contact-exports/*" \
    ! -path "*/.git/*" \
    ! -path "*/.local/*" \
    ! -path "*/.astro/*" \
    ! -path "*/.wrangler/*" \
    ! -path "*/src/wrappers/Test-*.svelte" \
    ! -path "*/src/content/test-*.md" \
    ! -path "*/src/pages/test-*.astro" \
    ! -path "*/src/styles/test.css" \
    ! -name ".*" \
    ! -name "package-lock.json" \
    ! -name "pnpm-lock.yaml" \
    ! -name "disposable-domains.ts" \
    ! -name "*.svg" \
    ! -name "*.jpg" \
    ! -name "*.webp" \
    ! -name "*.pdf" \
    ! -name "*.avif" \
    ! -name "*.ttf" \
    ! -name "*.woff2" \
    ! -name "*.d.ts" \
    ! -name "*.ico" \
    ! -name "*.png" \
    ! -name "*.gif" \
    ! -name "$OUT" \
  -print | while read -r file; do
      if [ -f "$file" ]; then
        echo "$file"
        cat "$file"
        printf '\n\n'
      fi
    done
} > "$OUT"

echo "Processing complete."