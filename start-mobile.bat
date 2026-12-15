@echo off
cd /d "%~dp0"
set "HOST=0.0.0.0"
echo Traffic Tech Field Log will be available on this computer and your Wi-Fi network.
echo On your phone, open: http://nasarudheen-laptop:3000/
echo If the laptop name does not resolve, use its IPv4 address from ipconfig instead.
echo This local starter uses HTTP. HTTPS needs a trusted certificate configured for the laptop name.
echo Allow Node.js through Windows Firewall on Private networks if prompted.
echo.
call start.bat
