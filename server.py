#!/usr/bin/env python3
"""
ResQ360 - Universal Multi-Port Access Server
Binds both standard ports (80, 443) and fallback ports (8080, 8443)
so you can access ResQ360 with or without typing a port number!
"""

import http.server
import socketserver
import os
import sys
import socket
import ssl
import subprocess
import json
import threading

DIRECTORY = os.path.dirname(os.path.abspath(__file__))
CERT_FILE = os.path.join(DIRECTORY, "resq360_cert.pem")
KEY_FILE = os.path.join(DIRECTORY, "resq360_key.pem")

def get_local_ip():
    """Detects primary LAN IP address of this Mac."""
    for iface in ['en0', 'en1', 'en2']:
        try:
            res = subprocess.check_output(['ipconfig', 'getifaddr', iface], stderr=subprocess.DEVNULL).decode().strip()
            if res:
                return res
        except Exception:
            pass

    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
        if ip and ip != '127.0.0.1':
            return ip
    except Exception:
        pass
    finally:
        s.close()

    return '192.168.1.10'

def ensure_ssl_certificates(lan_ip):
    """Generates self-signed TLS certificate with SAN for localhost and LAN IP."""
    if os.path.exists(CERT_FILE) and os.path.exists(KEY_FILE):
        return CERT_FILE, KEY_FILE

    print(f"  🔐 Generating self-signed TLS certificate with SAN for LAN IP {lan_ip}...")
    san = f"subjectAltName=DNS:localhost,IP:127.0.0.1,IP:{lan_ip}"
    cmd = [
        "openssl", "req", "-x509", "-newkey", "rsa:2048",
        "-keyout", KEY_FILE,
        "-out", CERT_FILE,
        "-days", "365",
        "-nodes",
        "-subj", "/CN=ResQ360 Emergency Hub",
        "-addext", san
    ]
    try:
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception:
        cnf_content = f"""
[req]
default_bits = 2048
prompt = no
default_md = sha256
x509_extensions = req_ext
distinguished_name = dn

[dn]
CN = ResQ360 Emergency Hub

[req_ext]
subjectAltName = @alt_names

[alt_names]
DNS.1 = localhost
IP.1 = 127.0.0.1
IP.2 = {lan_ip}
"""
        cnf_path = os.path.join(DIRECTORY, "openssl_temp.cnf")
        try:
            with open(cnf_path, "w") as f:
                f.write(cnf_content)
            subprocess.run([
                "openssl", "req", "-x509", "-newkey", "rsa:2048",
                "-keyout", KEY_FILE,
                "-out", CERT_FILE,
                "-days", "365",
                "-nodes",
                "-config", cnf_path
            ], check=True)
        finally:
            if os.path.exists(cnf_path):
                os.remove(cnf_path)

    return CERT_FILE, KEY_FILE

class ResQHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def do_GET(self):
        is_https = getattr(self.server, 'is_https', False)
        protocol = "https" if is_https else "http"
        port = self.server.server_address[1]
        ip = get_local_ip()

        if self.path == '/api/lan-ip':
            data = json.dumps({
                "ip": ip,
                "port": port,
                "protocol": protocol,
                "url": f"{protocol}://{ip}:{port}" if port not in (80, 443) else f"{protocol}://{ip}",
                "http_url": f"http://{ip}",
                "https_url": f"https://{ip}"
            }).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        if self.path == '/api/ip-location':
            import urllib.request
            endpoints = [
                'https://get.geojs.io/v1/ip/geo.json',
                'https://api.bigdatacloud.net/data/reverse-geocode-client',
                'https://ipwho.is/'
            ]
            ssl_ctx = ssl._create_unverified_context()
            for ep in endpoints:
                try:
                    req = urllib.request.Request(ep, headers={'User-Agent': 'ResQ360/1.0'})
                    with urllib.request.urlopen(req, timeout=3, context=ssl_ctx) as resp:
                        if resp.status == 200:
                            d = json.loads(resp.read().decode('utf-8'))
                            lat = float(d.get('latitude') or d.get('lat') or 0)
                            lng = float(d.get('longitude') or d.get('lon') or 0)
                            city = d.get('city') or d.get('region') or d.get('locality') or ''
                            country = d.get('country') or d.get('countryName') or ''
                            if lat != 0 and lng != 0:
                                res_data = json.dumps({'lat': lat, 'lng': lng, 'city': city, 'country': country, 'success': True}).encode('utf-8')
                                self.send_response(200)
                                self.send_header('Content-Type', 'application/json')
                                self.send_header('Content-Length', str(len(res_data)))
                                self.end_headers()
                                self.wfile.write(res_data)
                                return
                except Exception:
                    continue

            fallback = b'{"success": false}'
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(fallback)))
            self.end_headers()
            self.wfile.write(fallback)
            return

        return super().do_GET()

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate')
        super().end_headers()

class DualServer(socketserver.TCPServer):
    allow_reuse_address = True
    def __init__(self, server_address, RequestHandlerClass, is_https=False):
        self.is_https = is_https
        super().__init__(server_address, RequestHandlerClass)

def serve_http(port, active_ports):
    try:
        with DualServer(("", port), ResQHandler, is_https=False) as httpd:
            active_ports.append(f"HTTP:{port}")
            httpd.serve_forever()
    except Exception as e:
        pass

def serve_https(port, cert_file, key_file, active_ports):
    try:
        with DualServer(("", port), ResQHandler, is_https=True) as httpsd:
            ssl_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ssl_context.load_cert_chain(certfile=cert_file, keyfile=key_file)
            httpsd.socket = ssl_context.wrap_socket(httpsd.socket, server_side=True)
            active_ports.append(f"HTTPS:{port}")
            httpsd.serve_forever()
    except Exception as e:
        pass

def main():
    os.chdir(DIRECTORY)
    local_ip = get_local_ip()
    cert_file, key_file = ensure_ssl_certificates(local_ip)

    active_ports = []

    # Bind multiple ports so users never get "connection refused" whether they type port or not!
    # Ports: 80 (Standard Web HTTP), 443 (Standard Web HTTPS), 8080 (Alt HTTP), 8443 (Alt HTTPS)
    threads = [
        threading.Thread(target=serve_http, args=(80, active_ports), daemon=True),
        threading.Thread(target=serve_http, args=(8080, active_ports), daemon=True),
        threading.Thread(target=serve_https, args=(443, cert_file, key_file, active_ports), daemon=True),
        threading.Thread(target=serve_https, args=(8443, cert_file, key_file, active_ports), daemon=True),
    ]

    for t in threads:
        t.start()

    # Small pause to allow socket binding
    import time
    time.sleep(0.4)

    print("=" * 70, flush=True)
    print("  🚨 RESQ360 - EMERGENCY RESPONSE HUB HOST ACTIVE 🚨", flush=True)
    print("=" * 70, flush=True)
    print("  💻 LAPTOP ACCESS (This Mac):", flush=True)
    print("     ➜ http://localhost", flush=True)
    print("     ➜ http://localhost:8080", flush=True)
    print("     ➜ https://localhost", flush=True)
    print("", flush=True)
    print("  📱 MOBILE ACCESS (iPhone & Android on same Wi-Fi):", flush=True)
    print(f"     ➜ http://{local_ip}          [ZERO-CONFIG: Direct standard link]", flush=True)
    print(f"     ➜ https://{local_ip}         [RECOMMENDED: Full GPS, Motion & Audio]", flush=True)
    print(f"     ➜ http://{local_ip}:8080     [Port 8080 alternative]", flush=True)
    print(f"     ➜ https://{local_ip}:8443    [Port 8443 alternative]", flush=True)
    print("", flush=True)
    print("  🟢 Multi-port listening active on:", ", ".join(active_ports), flush=True)
    print("=" * 70, flush=True)

    try:
        while True:
            threading.Event().wait(3600)
    except KeyboardInterrupt:
        print("\n  Shutting down ResQ360 server. Stay safe!", flush=True)

if __name__ == "__main__":
    main()
