"""Colab cell body: authenticated reverse tunnel to the owner's Solare server."""
import gzip
import hashlib
import os
import re
import subprocess
import time
from pathlib import Path

import requests
from google.colab import userdata

relay_url = 'https://qwen-tung25112008.duckdns.org:26553'
relay_fingerprint = 'OoT/1QJ6HUpKYkcSz/wKp0YPLeHcaCBmljg5XE7mHBs='
gateway_key = userdata.get('QWEN_GATEWAY_TOKEN').strip()
headers = {'Authorization': 'Bearer ' + gateway_key}
assert requests.get('http://127.0.0.1:18081/stats', headers=headers, timeout=5).ok, 'Chay gateway 7b truoc'
assert requests.get(relay_url + '/relay-healthz', timeout=20).ok, 'VPS relay HTTPS chua san sang'

binary = Path('/content/qwen-chisel')
if not binary.is_file():
    version = '1.13.1'
    name = f'chisel_{version}_linux_amd64.gz'
    base = f'https://github.com/jpillora/chisel/releases/download/v{version}/'
    sums_response = requests.get(base + f'chisel_{version}_checksums.txt', timeout=30)
    sums_response.raise_for_status()
    expected = next(line.split()[0] for line in sums_response.text.splitlines() if line.split()[-1] == name)
    response = requests.get(base + name, timeout=90)
    response.raise_for_status()
    assert hashlib.sha256(response.content).hexdigest() == expected, 'Checksum chisel khong khop'
    executable = gzip.decompress(response.content)
    assert executable.startswith(b'\x7fELF') and len(executable) < 60_000_000
    binary.write_bytes(executable)
    binary.chmod(0o700)
    print('Da tai chisel 1.13.1 va xac minh checksum nha phat hanh.')

pidfile = Path('/content/qwen_vps_tunnel.pid')
existing = None
if pidfile.is_file():
    pid = int(pidfile.read_text())
    command_file = Path(f'/proc/{pid}/cmdline')
    if command_file.exists():
        command = command_file.read_bytes().split(b'\0')
        if command and command[0] == str(binary).encode() and relay_url.encode() + b'/_colab_tunnel' in command:
            existing = pid
if existing is None:
    auth = userdata.get('QWEN_VPS_TUNNEL_AUTH').strip()
    assert re.fullmatch(r'colab:[A-Za-z0-9_-]{40,}', auth), 'Secret QWEN_VPS_TUNNEL_AUTH chua hop le'
    env = os.environ.copy()
    env['AUTH'] = auth
    with open('/content/qwen_vps_tunnel.log', 'w') as log:
        qh_vps_tunnel = subprocess.Popen([str(binary), 'client', '--fingerprint', relay_fingerprint,
            '--keepalive', '10s', '--max-retry-interval', '30s', relay_url + '/_colab_tunnel',
            'R:127.0.0.1:18083:127.0.0.1:18081'], env=env, stdin=subprocess.DEVNULL,
            stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    pidfile.write_text(str(qh_vps_tunnel.pid))
    del auth
else:
    print('Tai su dung tunnel VPS dang chay, PID:', existing)

ready = False
for _ in range(30):
    if existing is None and qh_vps_tunnel.poll() is not None:
        raise RuntimeError('Tunnel dung som. Xem log rieng /content/qwen_vps_tunnel.log; khong chia se thong tin xac thuc.')
    try:
        response = requests.get(relay_url + '/stats', headers=headers, timeout=5)
        if response.ok and 'dashboard' in response.json():
            ready = True
            break
    except (requests.RequestException, ValueError):
        pass
    time.sleep(1)
assert ready, 'Tunnel chua san sang sau khi thu ket noi; kiem tra VPS va Colab'
assert requests.get(relay_url + '/stats', timeout=10).status_code == 401, 'Gateway phai chan yeu cau khong khoa'
if 'qh_vps_tunnel' in globals():
    qh_tunnel = qh_vps_tunnel
qh_api_url = relay_url + '/v1'
Path('/content/qwen_harness_api_url.txt').write_text(qh_api_url)
print('VPS TUNNEL READY:', qh_api_url)
print('Stats co khoa: HTTP 200 | Khong khoa: HTTP 401')
print('HTTPS hop le va fingerprint server da duoc xac minh; khong dung ngrok cho duong nay.')
del gateway_key, headers
