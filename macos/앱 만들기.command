#!/bin/zsh
set -eu
cd "${0:A:h}"
./build.sh
open "../dist/화장품 뉴스 스탠드.app"
