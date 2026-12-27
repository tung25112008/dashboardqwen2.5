"""Notebook cell body: install ngrok and reuse the account's fixed dev domain."""
import json
import os
import platform
import re
import subprocess
import tarfile
import time
import urllib.request
from pathlib import Path

import requests
from google.colab import userdata

domain = globals().get('NGROK_DOMAIN', os.environ.get('NGROK_DOMAIN', 'cussed-celtic-aftermost.ngrok-free.dev')).strip().removeprefix('https://').rstrip('/')
assert re.fullmatch(r'[a-z0-9-]+\.ngrok-free\.(dev|app)', domain), 'Nhap dung dev domain duoc ngrok cap'
url = 'https://' + domain
key_path = Path('/content/qwen_harness_token.txt')
assert key_path.is_file(), 'Chay o gateway 7b truoc'
gateway_key = key_path.read_text().strip()
headers = {'Authorization': 'Bearer ' + gateway_key, 'ngrok-skip-browser-warning': '1'}
assert requests.get('http://127.0.0.1:18081/stats', headers=headers, timeout=5).ok, 'Gateway chua san sang'

binary = Path('/content/qwen-ngrok')
if not binary.is_file():
    assert platform.machine() in ('x86_64', 'amd64'), 'Can ban ngrok phu hop kien truc may ao'
    archive = Path('/content/qwen-ngrok.tgz')
    urllib.request.urlretrieve('https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz', archive)
    with tarfile.open(archive, 'r:gz') as bundle:
        member = bundle.getmember('ngrok')
        assert member.isfile(), 'Goi ngrok khong hop le'
        binary.write_bytes(bundle.extractfile(member).read())
    binary.chmod(0o700)
    archive.unlink()
print(subprocess.check_output([str(binary), 'version'], text=True).strip())

def tunnels():
    try:
        response = requests.get('http://127.0.0.1:4040/api/tunnels', timeout=3)
        response.raise_for_status()
        return response.json().get('tunnels', [])
    except (requests.RequestException, ValueError):
        return []

existing = tunnels()
matching = [item for item in existing if item.get('public_url') == url]
if matching:
    assert str(matching[0].get('config', {}).get('addr', '')).rstrip('/') == 'http://127.0.0.1:18081', 'Domain dang tro dich khac; khong thay doi tu dong'
    print('Tai su dung ngrok tunnel dang chay.')
else:
    assert not existing, 'Co ngrok agent khac dang chay. Kiem tra truoc khi mo them.'
    token = userdata.get('NGROK_AUTHTOKEN').strip()
    assert len(token) > 20 and not any(c.isspace() for c in token), 'Secret NGROK_AUTHTOKEN chua hop le'
    env = os.environ.copy()
    env['NGROK_AUTHTOKEN'] = token
    with open('/content/qwen_ngrok.log', 'w') as log:
        qh_ngrok = subprocess.Popen([str(binary), 'http', 'http://127.0.0.1:18081', '--url=' + url,
            '--inspect=false', '--log=stdout', '--log-format=json'], env=env,
            stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    Path('/content/qwen_ngrok.pid').write_text(str(qh_ngrok.pid))
    del token
    for _ in range(45):
        if qh_ngrok.poll() is not None:
            log_text = Path('/content/qwen_ngrok.log').read_text(errors='replace')
            codes = sorted(set(re.findall(r'ERR_NGROK_\d+', log_text)))
            raise RuntimeError('Ngrok dung som. Ma loi: ' + ', '.join(codes) + '. Xem log rieng trong runtime; khong in khoa.')
        if any(item.get('public_url') == url for item in tunnels()):
            break
        time.sleep(1)
    else:
        raise RuntimeError('Ngrok chua san sang. Kiem tra agent va han muc tai khoan.')

response = requests.get(url + '/stats', headers=headers, timeout=30)
assert response.ok, 'Domain chua truy cap duoc gateway: HTTP ' + str(response.status_code)
assert 'dashboard' in response.json(), 'Nguon chua co dashboard metrics'
anonymous = requests.get(url + '/stats', headers={'ngrok-skip-browser-warning': '1'}, timeout=20)
assert anonymous.status_code == 401, 'Phai chan truy cap thong ke khong co khoa'
if 'qh_tunnel' in globals() and getattr(qh_tunnel, 'args', None) and 'cloudflared' in str(qh_tunnel.args):
    qh_old_cloudflared = qh_tunnel
if 'qh_ngrok' in globals():
    qh_tunnel = qh_ngrok
qh_api_url = url + '/v1'
Path('/content/qwen_harness_api_url.txt').write_text(qh_api_url)
print('NGROK READY - hostname co dinh:', url)
print('Base URL API:', qh_api_url)
print('Stats HTTP:', response.status_code, '| Khong khoa:', anonymous.status_code)
print('Khoa duoc doc tu Colab Secrets, khong ghi vao ma notebook.')
del gateway_key, headers
