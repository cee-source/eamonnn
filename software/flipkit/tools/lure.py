import subprocess, os, tempfile, time, re

_procs = {}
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
dhcp-range=192.168.4.2,192.168.4.20,255.255.255.0,24h
dhcp-option=3,192.168.4.1
dhcp-option=6,192.168.4.1
address=/#/192.168.4.1
log-queries
log-facility={dns_log}
"""

def _run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)

def start(ssid='Free WiFi'):
    if _procs.get('hostapd'):
        return {'error': 'Already running'}

    # Release wlan0 from NetworkManager so hostapd can use it as an AP
    _run(['sudo', 'systemctl', 'stop', 'dnsmasq'])
    _run(['sudo', 'nmcli', 'device', 'disconnect', 'wlan0'])
    _run(['sudo', 'nmcli', 'device', 'set', 'wlan0', 'managed', 'no'])
    time.sleep(1)

    hconf = tempfile.NamedTemporaryFile(mode='w', suffix='.conf', delete=False)
    hconf.write(HOSTAPD_CONF.format(ssid=ssid))
    hconf.flush()

    dconf = tempfile.NamedTemporaryFile(mode='w', suffix='.conf', delete=False)
    dconf.write(DNSMASQ_CONF.format(dns_log=_DNS_LOG))
    dconf.flush()

    try:
        open(_DNS_LOG, 'w').close()
    except Exception:
        pass

    _run(['sudo', 'ip', 'addr', 'flush', 'dev', 'wlan0'])
    _run(['sudo', 'ip', 'addr', 'add', '192.168.4.1/24', 'dev', 'wlan0'])
    _run(['sudo', 'ip', 'link', 'set', 'wlan0', 'up'])
    time.sleep(0.5)

    _run(['sudo', 'iptables', '-t', 'nat', '-A', 'PREROUTING', '-i', 'wlan0',
          '-p', 'tcp', '--dport', '80', '-j', 'REDIRECT', '--to-port', '5000'])

    hp = subprocess.Popen(['sudo', 'hostapd', hconf.name],
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    _procs['hostapd'] = hp
    _procs['hostapd_conf'] = hconf.name

    dp = subprocess.Popen(['sudo', 'dnsmasq', '--no-daemon', '-C', dconf.name],
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    _procs['dnsmasq'] = dp
    _procs['dnsmasq_conf'] = dconf.name
    _procs['ssid'] = ssid

    return {'status': 'started', 'ssid': ssid, 'ip': '192.168.4.1'}

def stop():
    for key in ('hostapd', 'dnsmasq'):
        p = _procs.pop(key, None)
        if p:
            try:
                subprocess.run(['sudo', 'kill', str(p.pid)])
            except Exception:
                pass
    for key in ('hostapd_conf', 'dnsmasq_conf'):
        path = _procs.pop(key, None)
        if path and os.path.exists(path):
            os.unlink(path)
    _run(['sudo', 'ip', 'addr', 'del', '192.168.4.1/24', 'dev', 'wlan0'])
    _run(['sudo', 'iptables', '-t', 'nat', '-D', 'PREROUTING', '-i', 'wlan0',
          '-p', 'tcp', '--dport', '80', '-j', 'REDIRECT', '--to-port', '5000'])
    # Hand wlan0 back to NetworkManager — it will auto-reconnect to saved networks
    _run(['sudo', 'nmcli', 'device', 'set', 'wlan0', 'managed', 'yes'])
    _procs.pop('ssid', None)
    return {'status': 'stopped'}

def status():
    running = bool(_procs.get('hostapd'))
    return {'running': running, 'ssid': _procs.get('ssid', '—') if running else '—'}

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
                # Skip our own infrastructure queries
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
