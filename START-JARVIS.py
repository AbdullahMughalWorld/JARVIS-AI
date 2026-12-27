import os, re, shutil, subprocess, sys, secrets, time, webbrowser, urllib.request, threading, queue
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND = ROOT / 'backend'
FRONTEND = ROOT / 'frontend'
ENV_FILE = BACKEND / '.env'
processes = []

def update_env(values):
    lines = ENV_FILE.read_text(encoding='utf-8').splitlines() if ENV_FILE.exists() else []
    for key, value in values.items():
        prefix = key + '='
        lines = [line for line in lines if not line.startswith(prefix)]
        lines.append(prefix + value)
    ENV_FILE.write_text('\n'.join(lines) + '\n', encoding='utf-8')

def wait_health(timeout=45):
    end = time.time() + timeout
    while time.time() < end:
        if backend.poll() is not None:
            return False
        try:
            with urllib.request.urlopen('http://127.0.0.1:8010/api/health', timeout=2) as response:
                if response.status == 200:
                    return True
        except Exception:
            time.sleep(1)
    return False

def find_or_install_cloudflared():
    cloudflared = shutil.which('cloudflared')
    if cloudflared:
        return cloudflared
    candidates = [
        Path(os.environ.get('ProgramFiles', r'C:\Program Files')) / 'cloudflared' / 'cloudflared.exe',
        Path(os.environ.get('LOCALAPPDATA', '')) / 'Microsoft' / 'WinGet' / 'Links' / 'cloudflared.exe',
        ROOT / 'tools' / 'cloudflared.exe',
    ]
    found = next((str(p) for p in candidates if p.exists()), None)
    if found:
        return found
    # Install the official Cloudflare tunnel client locally; no admin rights required.
    target = ROOT / 'tools' / 'cloudflared.exe'
    target.parent.mkdir(parents=True, exist_ok=True)
    url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
    try:
        print('\nCloudflared missing. Downloading the official Cloudflare tunnel client...')
        request = urllib.request.Request(url, headers={'User-Agent': 'JARVIS-One-Click-Launcher'})
        with urllib.request.urlopen(request, timeout=45) as response, target.open('wb') as output:
            shutil.copyfileobj(response, output)
        if target.stat().st_size < 5_000_000:
            target.unlink(missing_ok=True)
            raise RuntimeError('Downloaded Cloudflared file was unexpectedly small.')
        return str(target)
    except Exception as exc:
        target.unlink(missing_ok=True)
        print(f'\nWARNING: Could not install Cloudflared automatically: {exc}')
        return None

def start_optional_tunnel():
    cloudflared = find_or_install_cloudflared()
    if not cloudflared:
        print('\nWARNING: Secure callback tunnel is unavailable. JARVIS will start, but Zapier replies cannot return to the dashboard until Cloudflared is installed.')
        return None
    print('\nStarting optional secure callback tunnel...')
    proc = subprocess.Popen([cloudflared, 'tunnel', '--url', 'http://127.0.0.1:8010', '--no-autoupdate'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    processes.append(proc)
    lines = queue.Queue()
    def reader():
        for line in proc.stdout:
            lines.put(line.rstrip())
    threading.Thread(target=reader, daemon=True).start()
    end = time.time() + 25
    while time.time() < end and proc.poll() is None:
        try:
            line = lines.get(timeout=0.5)
            print(line)
            match = re.search(r'https://[a-z0-9-]+\.trycloudflare\.com', line)
            if match:
                public_url = match.group(0)
                existing = {}
                if ENV_FILE.exists():
                    for item in ENV_FILE.read_text(encoding='utf-8').splitlines():
                        if '=' in item and not item.lstrip().startswith('#'):
                            k, v = item.split('=', 1); existing[k.strip()] = v.strip()
                token = existing.get('JARVIS_CALLBACK_TOKEN') or secrets.token_urlsafe(36)
                update_env({'JARVIS_PUBLIC_CALLBACK_URL': public_url, 'JARVIS_CALLBACK_TOKEN': token})
                print('Secure callback tunnel ready.')
                print('Public callback endpoint: ' + public_url + '/api/zapier-callback')
                return public_url
        except queue.Empty:
            pass
    print('NOTE: Could not establish the optional tunnel. Local JARVIS remains available.')
    return None

print('=' * 58)
print('              JARVIS AI - STARTUP')
print('=' * 58)
if not shutil.which('python') and not shutil.which('py'):
    print('Python was not found. Install Python 3.11+ and try again.'); input('Press Enter to exit...'); sys.exit(1)
if not shutil.which('npm'):
    print('Node.js/npm was not found. Install Node.js LTS and try again.'); input('Press Enter to exit...'); sys.exit(1)

try:
    venv_dir = BACKEND / '.venv'
    py = venv_dir / 'Scripts' / 'python.exe'
    if not py.exists():
        print('\n[1/5] Creating Python environment...')
        subprocess.run([sys.executable, '-m', 'venv', str(venv_dir)], check=True)
    print('\n[2/5] Checking backend packages...')
    subprocess.run([str(py), '-m', 'pip', 'install', '--prefer-binary', '-r', 'requirements.txt'], cwd=BACKEND, check=True)
    print('\n[3/5] Starting backend on http://127.0.0.1:8010 ...')
    backend = subprocess.Popen([str(py), '-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '8010'], cwd=BACKEND)
    processes.append(backend)
    if not wait_health():
        raise RuntimeError('Backend did not become healthy. Check Python packages or port 8010.')
    print('Backend is ONLINE.')

    print('\n[4/5] Preparing frontend...')
    if not (FRONTEND / 'node_modules').exists():
        subprocess.run(['npm', 'install'], cwd=FRONTEND, check=True, shell=True)
    print('[5/5] Starting dashboard...')
    frontend = subprocess.Popen('npm run dev -- --host 127.0.0.1', cwd=FRONTEND, shell=True)
    processes.append(frontend)
    time.sleep(3)
    public_url = start_optional_tunnel()
    if public_url:
        # The backend imported .env before the tunnel URL/token existed. Restart it
        # so load_dotenv() and CALLBACK_TOKEN pick up the newly written credentials.
        print('\nRefreshing backend with the secure callback configuration...')
        backend.terminate()
        try:
            backend.wait(timeout=8)
        except subprocess.TimeoutExpired:
            backend.kill()
            backend.wait(timeout=3)
        if backend in processes:
            processes.remove(backend)
        backend = subprocess.Popen([str(py), '-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '8010'], cwd=BACKEND)
        processes.append(backend)
        if not wait_health(timeout=30):
            raise RuntimeError('Backend did not restart with callback configuration.')
        with urllib.request.urlopen('http://127.0.0.1:8010/api/health', timeout=3) as response:
            import json
            health = json.loads(response.read().decode('utf-8'))
        if health.get('callback_configured'):
            print('SUCCESS: Zapier callback is CONNECTED. Completed AI replies will return to the dashboard.')
        else:
            print('WARNING: Tunnel started, but callback configuration did not load. Check backend/.env permissions.')
    print('\nJARVIS is running: http://127.0.0.1:5173')
    print('Backend health: http://127.0.0.1:8010/api/health')
    print('Keep this window open while using JARVIS.')
    webbrowser.open('http://127.0.0.1:5173')
    print('\nPress Ctrl+C here to stop JARVIS.')
    while True:
        if backend.poll() is not None:
            raise RuntimeError('Backend stopped unexpectedly.')
        if frontend.poll() is not None:
            raise RuntimeError('Frontend stopped unexpectedly.')
        time.sleep(2)
except KeyboardInterrupt:
    print('\nStopping JARVIS...')
except Exception as exc:
    print('\nSTARTUP ERROR:', exc)
    print('If port 8010 is already in use, close the previous JARVIS backend window first.')
    input('Press Enter to close...')
finally:
    for proc in reversed(processes):
        try:
            proc.terminate()
        except Exception:
            pass
