#!/bin/sh
# Change le numéro de version des fichiers pour forcer les navigateurs à recharger le code.
V=$(date +%Y%m%d%H%M)
sed -i -E "s#(from '\.{1,2}/[^']+\.js)(\?v=[0-9]+)?'#\1?v=$V'#g" js/*.js js/views/*.js
sed -i -E "s#(href=\"css/[a-z]+\.css)(\?v=[0-9]+)?\"#\1?v=$V\"#g; s#(src=\"js/app\.js)(\?v=[0-9]+)?\"#\1?v=$V\"#g" index.html
sed -i -E "s#const CACHE = 'vallee-[^']+'#const CACHE = 'vallee-$V'#" sw.js
echo "version $V"
