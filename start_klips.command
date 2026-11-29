#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
chmod +x "$0" KLIPS.command KURULUM.command start_klips.command KLIPS.app/Contents/MacOS/KLIPS 2>/dev/null
exec /bin/bash "$DIR/KLIPS.command"
