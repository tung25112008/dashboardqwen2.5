"""Notebook cell body: stable API key from Colab Secrets, no keys in outputs."""
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import requests
from google.colab import userdata

key = userdata.get('QWEN_GATEWAY_TOKEN').strip()
assert len(key) >= 24 and not any(ch.isspace() for ch in key), 'Secret QWEN_GATEWAY_TOKEN chua hop le'
base = 'http://127.0.0.1:18081'
headers = {'Authorization': 'Bearer ' + key}
assert requests.get('http://127.0.0.1:18080/health', timeout=5).ok, 'Khoi dong model (o 3) truoc'
assert Path('/content/qwen_harness_gateway.py').is_file(), 'Chay o ghi module gateway truoc'
try:
    probe = requests.get(base + '/stats', headers=headers, timeout=5)
except requests.ConnectionError:
    probe = None
if probe is not None:
    assert probe.ok, 'Gateway dang chay voi khoa khac. Kiem tra secret, khong tu dong doi khoa cua tien trinh dang chay.'
    print('Gateway da chay; da xac minh khoa co dinh tu Colab Secrets.')
else:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 18081))
    path = Path('/content/qwen_harness_token.txt')
    descriptor = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, 'w') as stream:
        stream.write(key)
    os.chmod(path, 0o600)
    env = os.environ.copy()
    env.update(GATEWAY_TOKENS=key + ':harness', LLAMA_URL='http://127.0.0.1:18080',
               FALLBACK_BASE_URL='', FALLBACK_API_KEY='', FALLBACK_MODELS='')
    with open('/content/qwen_harness_gateway.log', 'w') as log:
        qh_gateway = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'qwen_harness_gateway:app',
            '--host', '127.0.0.1', '--port', '18081'], cwd='/content', env=env,
            stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
    Path('/content/qwen_harness_gateway.pid').write_text(str(qh_gateway.pid))
    for _ in range(30):
        assert qh_gateway.poll() is None, 'Gateway dung som; xem log gateway (khong chia se khoa)'
        try:
            if requests.get(base + '/stats', headers=headers, timeout=3).ok:
                break
        except requests.RequestException:
            pass
        time.sleep(1)
    else:
        raise RuntimeError('Gateway chua san sang sau 30 lan kiem tra')
    print('Gateway READY voi khoa co dinh tu Colab Secrets.')
assert requests.get(base + '/stats', timeout=5).status_code == 401, 'Gateway phai yeu cau khoa'
Path('/content/qwen_harness_token.txt').write_text(key)
os.chmod('/content/qwen_harness_token.txt', 0o600)
del key, headers
