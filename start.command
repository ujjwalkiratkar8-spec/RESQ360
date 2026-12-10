#!/bin/bash
cd "$(dirname "$0")"
chmod +x "$0"
clear

echo "================================================================="
echo "  🚨 RESQ360 - EMERGENCY RESPONSE HUB (MACBOOK & MOBILE) 🚨"
echo "================================================================="
echo "  💻 Launching on MacBook..."
open -a "Google Chrome" "http://localhost:8080" 2>/dev/null || open "http://localhost:8080"
echo "  📱 To open on Mobile Phone (iPhone / Android):"
echo "     Make sure phone is on same Wi-Fi, then scan QR code in app!"
echo "================================================================="
echo ""
python3 server.py 8080

