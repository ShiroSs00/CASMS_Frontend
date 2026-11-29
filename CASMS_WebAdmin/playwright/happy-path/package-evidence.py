"""Package only verified happy-path evidence and sanitized reports, never auth state."""
import argparse
import hashlib
import json
import os
import pathlib
import re
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
ARTIFACTS = ROOT / 'artifacts/happy-path'
FE = ROOT.parent
BE = FE.parent / 'CASMS_Backend'
JWT = re.compile(rb'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+')
TEXT = {'.json', '.txt', '.md', '.csv', '.xml', '.log', '.trace', '.network', '.stacks', '.html'}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--runs', nargs=3, required=True)
    parser.add_argument('--audit', required=True)
    args = parser.parse_args()
    private = pathlib.Path(os.environ['LOCALAPPDATA']) / 'CASMS/dataset-private/seed-state.local.json'
    accounts = json.loads(private.read_text(encoding='utf-8')).get('accounts', {})
    passwords = [row['password'].encode() for row in accounts.values() if isinstance(row, dict) and len(row.get('password', '')) >= 8]

    def verify_text(name, content):
        if JWT.search(content) or any(password in content for password in passwords):
            raise RuntimeError('Private credential found; refusing to package ' + name)

    files = []
    for run in args.runs:
        folder = ARTIFACTS / run
        state = json.loads((folder/'run-state.json').read_text(encoding='utf-8'))
        if state.get('outcome') != 'PASSED_SHIP_TO_PUBLIC_SALE':
            raise RuntimeError('Run is not accepted: ' + run)
        sessions = list(folder.rglob('session.json'))
        if len(sessions) < 10:
            raise RuntimeError('Missing role sessions for ' + run)
        for file in sessions:
            if json.loads(file.read_text(encoding='utf-8')).get('errors'):
                raise RuntimeError('Browser errors in ' + str(file))
        for file in folder.rglob('trace.zip'):
            metadata = json.loads(file.with_name('trace-sanitization.json').read_text(encoding='utf-8'))
            if metadata.get('verified') is not True:
                raise RuntimeError('Unverified trace ' + str(file))
            with zipfile.ZipFile(file) as trace:
                for name in trace.namelist():
                    if pathlib.Path(name).suffix in TEXT:
                        verify_text(name, trace.read(name))
        files.extend((file, 'evidence/'+run+'/'+str(file.relative_to(folder)).replace('\\', '/')) for file in folder.rglob('*') if file.is_file())
    audit = ARTIFACTS/args.audit
    if not audit.is_dir():
        raise RuntimeError('Missing final audit directory')
    files.extend((file, 'evidence/'+args.audit+'/'+str(file.relative_to(audit)).replace('\\', '/')) for file in audit.rglob('*') if file.is_file())
    reports = FE/'reports/full-happy-path'
    files.extend((file, 'reports/'+file.name) for file in reports.iterdir() if file.is_file() and file.suffix in {'.md', '.json', '.log', '.csv'})
    for name in ['postgres-test-run.json', 'postgres-regressions.log', 'targeted-runtime-tests.log']:
        file = BE/'reports/full-happy-path'/name
        if file.exists(): files.append((file, 'backend/'+name))
    manifest = []
    destination = ARTIFACTS/'CASMS_FULL_HAPPY_PATH_EVIDENCE.zip'
    with zipfile.ZipFile(destination, 'w', zipfile.ZIP_DEFLATED, compresslevel=3) as output:
        for file, name in sorted(files, key=lambda item: item[1]):
            content = file.read_bytes()
            if file.suffix in TEXT: verify_text(name, content)
            if file.name == 'trace.zip':
                metadata = json.loads(file.with_name('trace-sanitization.json').read_text(encoding='utf-8'))
                if metadata.get('verified') is not True:
                    raise RuntimeError('Unverified trace ' + str(file))
                with zipfile.ZipFile(file) as trace:
                    for entry in trace.namelist():
                        if pathlib.Path(entry).suffix in TEXT:
                            verify_text(name + '/' + entry, trace.read(entry))
            manifest.append({'path': name, 'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest()})
            output.writestr(name, content)
        output.writestr('MANIFEST.json', json.dumps(manifest, ensure_ascii=False, indent=2))
    with zipfile.ZipFile(destination) as check:
        if check.testzip() is not None: raise RuntimeError('Evidence ZIP verification failed')
    summary = {'file': str(destination), 'bytes': destination.stat().st_size, 'sha256': hashlib.file_digest(destination.open('rb'), 'sha256').hexdigest(), 'files': len(manifest), 'runs': args.runs, 'audit': args.audit, 'credentialScanPassed': True, 'archiveVerified': True}
    (reports/'evidence-package.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(summary, ensure_ascii=False))

if __name__ == '__main__': main()
