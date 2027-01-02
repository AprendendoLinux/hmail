#!/bin/sh
# Junta as licenças das bibliotecas de um programa: sh licencas.sh . >> licencas.txt
set -eu
traco=$(printf '%080d' 0 | tr 0 =)
mostrar() { printf '%s\n%s\n%s\n' "$traco" "$1" "$traco"; find "$2" -maxdepth 1 -type f | grep -iE '/(licen[sc]e|copying|notice|patents)[^/]*$' | sort | while read -r f; do cat "$f"; echo; done; }
mostrar "$(go version | cut -d' ' -f1-3)" "$(go env GOROOT)"
go list -deps -f '{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}}|{{.Dir}}{{end}}{{end}}' "$1" | sort -u | while IFS='|' read -r n d; do [ -z "$n" ] || mostrar "$n" "$d"; done
