"""Regression checks for the FAC6-tested launch arguments."""
import json
import os
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def assert_launch_args(args, host, port, threads):
    expected = {
        '--workers': '1', '--worker-class': 'gthread', '--threads': str(threads),
        '--keep-alive': '0', '--timeout': '60', '--graceful-timeout': '30',
        '--bind': f'{host}:{port}',
    }
    for flag, value in expected.items():
        assert args.count(flag) == 1
        assert args[args.index(flag) + 1] == value
    assert args[-1] == 'server:app'


def clean_env():
    return {key: value for key, value in os.environ.items()
            if key not in ('TEMP_DASH_HOST', 'TEMP_DASH_PORT', 'TEMP_DASH_THREADS')}


def test_native_launcher(tmp_path):
    shutil.copy2(ROOT / 'run_production.sh', tmp_path)
    executable = tmp_path / '.venv/bin/gunicorn'
    executable.parent.mkdir(parents=True)
    executable.write_text('#!/usr/bin/env python3\nimport json, sys\nprint(json.dumps(sys.argv[1:]))\n')
    executable.chmod(0o755)
    env = clean_env()
    cmd = ['bash', str(tmp_path / 'run_production.sh')]
    assert_launch_args(json.loads(subprocess.check_output(cmd, env=env)), '0.0.0.0', 8050, 40)
    env.update(TEMP_DASH_HOST='127.0.0.1', TEMP_DASH_PORT='8051', TEMP_DASH_THREADS='12')
    assert_launch_args(json.loads(subprocess.check_output(cmd, env=env)), '127.0.0.1', 8051, 12)


def test_docker_launcher(tmp_path):
    line = next(line for line in (ROOT / 'Dockerfile').read_text().splitlines() if line.startswith('CMD '))
    cmd = json.loads(line[4:])
    executable = tmp_path / 'gunicorn'
    executable.write_text('#!/usr/bin/env python3\nimport json, sys\nprint(json.dumps(sys.argv[1:]))\n')
    executable.chmod(0o755)
    env = clean_env()
    env['PATH'] = str(tmp_path) + os.pathsep + env['PATH']
    assert_launch_args(json.loads(subprocess.check_output(cmd, env=env)), '0.0.0.0', 8050, 40)
    env.update(TEMP_DASH_HOST='127.0.0.1', TEMP_DASH_PORT='8051', TEMP_DASH_THREADS='12')
    assert_launch_args(json.loads(subprocess.check_output(cmd, env=env)), '127.0.0.1', 8051, 12)
    assert 'ExecStart=/home/sirius/siriustemp/run_production.sh' in (ROOT / 'systemd/siriustemp.service.example').read_text()
