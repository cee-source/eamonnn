import subprocess, os, tempfile, time, re

_state = {}
_captures = []
_DNS_LOG = '/tmp/fk_dns.log'

HOSTAPD_CONF = """\
interface=wlan0
driver=nl80211
ssid={ssid}
hw_mode=g
channel=6
wmm_enabled=0
macaddr_acl=0
auth_algs=1
ignore_broadcast_ssid=0
"""

DNSMASQ_CONF = """\
interface=wlan0
bind-interfaces
dhcp-range=192.168.4.2,192.168.4.50,255.255.255.0,24h
dhcp-option=3,192.168.4.1
dhcp-option=6,192.168.4.1
address=/#/192.168.4.1
no-resolv
log-queries
log-facility={dns_log}
"""

def _run(cmd, timeout=10):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except Exception:
        return None


def start(ssid='Free WiFi'):
    if _state.get('running'):
        return {'error': 'Already running'}

    # Kill anything holding wlan0
    _run(['sudo', 'rfkill', 'unblock', 'wifi'])
    _run(['sudo', 'pkill', '-9', '-f', 'hostapd'])
    _run(['sudo', 'pkill', '-9', '-f', 'wpa_supplicant'])
    _run(['sudo', 'systemctl', 'stop', 'dnsmasq'])
    _run(['sudo', 'nmcli', 'device', 'set', 'wlan0', 'managed', 'no'])
    time.sleep(1)

    # Clean interface setup
    _run(['sudo', 'ip', 'link',  'set', 'wlan0', 'down'])
    _run(['sudo', 'ip', 'addr',  'flush', 'dev',  'wlan0'])
    _run(['sudo', 'ip', 'link',  'set', 'wlan0', 'up'])
    _run(['sudo', 'ip', 'addr',  'add', '192.168.4.1/24', 'dev', 'wlan0'])

    # Write config files
    hconf = tempfile.NamedTemporaryFile(mode='w', suffix='.conf', delete=False)
    hconf.write(HOSTAPD_CONF.format(ssid=ssid))
    hconf.flush(); hconf.close()

    dconf = tempfile.NamedTemporaryFile(mode='w', suffix='.conf', delete=False)
    dconf.write(DNSMASQ_CONF.format(dns_log=_DNS_LOG))
    dconf.flush(); dconf.close()

    try:
        open(_DNS_LOG, 'w').close()
    except Exception:
        pass

    # Port 80 → Flask captive portal
    _run(['sudo', 'iptables', '-t', 'nat', '-A', 'PREROUTING',
          '-i', 'wlan0', '-p', 'tcp', '--dport', '80',
          '-j', 'REDIRECT', '--to-port', '5000'])

    # Start hostapd and check it stays alive
    hp_log = open('/tmp/fk_hostapd.log', 'w')
    hp = subprocess.Popen(['sudo', 'hostapd', hconf.name],
                          stdout=hp_log, stderr=hp_log)
    time.sleep(2)
    if hp.poll() is not None:
        hp_log.close()
        err = open('/tmp/fk_hostapd.log').read()[-400:].strip()
        _cleanup_iface()
        return {'error': 'hostapd failed: ' + (err or 'unknown — check /tmp/fk_hostapd.log')}

    # Start dnsmasq
    dp_log = open('/tmp/fk_dnsmasq.log', 'w')
    dp = subprocess.Popen(['sudo', 'dnsmasq', '--no-daemon', '-C', dconf.name],
                          stdout=dp_log, stderr=dp_log)

    _state.update({
        'running': True, 'ssid': ssid,
        '_hp': hp, '_dp': dp,
        '_hconf': hconf.name, '_dconf': dconf.name,
        '_hp_log': hp_log, '_dp_log': dp_log,
    })
    return {'status': 'started', 'ssid': ssid, 'ip': '192.168.4.1'}


def stop():
    for key in ('_hp', '_dp'):
        p = _state.get(key)
        if p:
            try:
                subprocess.run(['sudo', 'kill', str(p.pid)])
            except Exception:
                pass
    for key in ('_hp_log', '_dp_log'):
        f = _state.get(key)
        if f:
            try: f.close()
            except Exception: pass
    for key in ('_hconf', '_dconf'):
        path = _state.get(key)
        if path and os.path.exists(path):
            try: os.unlink(path)
            except Exception: pass
    _cleanup_iface()
    _run(['sudo', 'nmcli', 'device', 'set', 'wlan0', 'managed', 'yes'])
    _state.clear()
    return {'status': 'stopped'}


def _cleanup_iface():
    _run(['sudo', 'iptables', '-t', 'nat', '-D', 'PREROUTING',
          '-i', 'wlan0', '-p', 'tcp', '--dport', '80',
          '-j', 'REDIRECT', '--to-port', '5000'])
    _run(['sudo', 'ip', 'addr', 'del', '192.168.4.1/24', 'dev', 'wlan0'])


def status():
    running = bool(_state.get('running'))
    return {'running': running, 'ssid': _state.get('ssid', '—') if running else '—'}


def clients():
    result = []
    try:
        leases = '/var/lib/misc/dnsmasq.leases'
        if os.path.exists(leases):
            for line in open(leases):
                p = line.strip().split()
                if len(p) >= 4:
                    result.append({
                        'mac': p[1], 'ip': p[2],
                        'hostname': p[3] if p[3] != '*' else 'Unknown'
                    })
    except Exception:
        pass
    return result


def dns_log(limit=40):
    result = []
    try:
        if not os.path.exists(_DNS_LOG):
            return result
        lines = open(_DNS_LOG).readlines()
        for line in reversed(lines[-200:]):
            m = re.search(r'query\[A[^]]*\]\s+(\S+)\s+from\s+(192\.168\.4\.\d+)', line)
            if m:
                domain, src = m.group(1), m.group(2)
                if domain in ('192.168.4.1', 'localhost'):
                    continue
                ts = line[:15].strip() if len(line) > 15 else ''
                result.append({'domain': domain, 'from': src, 'ts': ts})
                if len(result) >= limit:
                    break
    except Exception:
        pass
    return result


def add_capture(data):
    _captures.insert(0, data)
    if len(_captures) > 50:
        _captures.pop()


def get_captures():
    return list(_captures)
