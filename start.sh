#!/bin/bash
cd "$(dirname "$0")"

echo "================================================================="
echo "  🚨 RESQ360 - EMERGENCY RESPONSE HUB (DUAL ACCESS) 🚨"
echo "================================================================="
echo "  💻 Starting server on http://localhost:8080..."
echo "  📱 For Mobile Phone: Connect to same Wi-Fi & scan QR in app."
echo "================================================================="
echo ""

if which xdg-open > /dev/null; then
    xdg-open "http://localhost:8080" &
elif which open > /dev/null; then
    open "http://localhost:8080" &
fi

if which python3 > /dev/null; then
    python3 server.py 8080
elif which python > /dev/null; then
    python server.py 8080
else
    echo "Python is not installed. Please install Python 3."
fi
