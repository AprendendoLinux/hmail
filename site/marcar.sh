#!/bin/sh
# Põe ?v=MARCA nos endereços dos arquivos do site. A folha de estilo vem primeiro, porque a marca dela
# depende das imagens que ela cita. As fontes ficam de fora: o endereço delas se repete no topo e na folha.
set -eu
cd "$1/publico"
marca() { # marca ARQUIVO_CITADO ONDE...
  f=$1; shift; v=$(md5sum ".$f" | cut -c1-10); e=$(echo "$f" | sed 's/\./\\./g')
  sed -i "s#$e\([\")]\)#$f?v=$v\1#g" "$@"
}
paginas="$(find . -name '*.html') $(find ../partes -name '*.html')"
for f in $(find img -type f | sort); do marca "/$f" estilo.css $paginas; done
marca /estilo.css $paginas; marca /site.js $paginas; marca /mural.js $paginas
