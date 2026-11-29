"""Remove credentials from Playwright's JSON/JSONL trace records and body resources."""
import argparse
import json
import pathlib
import re
import zipfile

SECRET_KEY = re.compile(r'password|secret|authorization|cookie|(?:access|refresh|guest)[_-]?token|jwt', re.I)
JWT = re.compile(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+')


def records(text):
    try:
        return [json.loads(text)], False
    except (ValueError, TypeError):
        try:
            return [json.loads(line) for line in text.splitlines() if line.strip()], True
        except (ValueError, TypeError):
            return None, False


def clean_trace(source, destination):
    secrets = set()

    def collect(value):
        if isinstance(value, dict):
            for key, item in value.items():
                if SECRET_KEY.search(key) and isinstance(item, str) and len(item) >= 8:
                    secrets.add(item)
                collect(item)
            if SECRET_KEY.search(str(value.get('name', ''))) and isinstance(value.get('value'), str):
                if len(value['value']) >= 8:
                    secrets.add(value['value'])
        elif isinstance(value, list):
            for item in value:
                collect(item)
        elif isinstance(value, str) and value.lstrip().startswith(('{', '[')):
            try:
                collect(json.loads(value))
            except ValueError:
                pass

    with zipfile.ZipFile(source) as archive:
        entries = [(info, archive.read(info.filename)) for info in archive.infolist()]
    for _, content in entries:
        try:
            parsed, _ = records(content.decode('utf-8'))
            if parsed is not None:
                collect(parsed)
        except UnicodeError:
            pass

    def redact(value):
        if isinstance(value, dict):
            result = {key: ([] if isinstance(item, list) else {} if isinstance(item, dict) else '[REDACTED]') if SECRET_KEY.search(key) else redact(item) for key, item in value.items()}
            if SECRET_KEY.search(str(value.get('name', ''))) and 'value' in value:
                result['value'] = '[REDACTED]'
            return result
        if isinstance(value, list):
            return [redact(item) for item in value]
        if isinstance(value, str) and value.lstrip().startswith(('{', '[')):
            try:
                return json.dumps(redact(json.loads(value)), ensure_ascii=False)
            except ValueError:
                pass
        return value

    with zipfile.ZipFile(destination, 'w', zipfile.ZIP_DEFLATED) as output:
        for info, content in entries:
            try:
                text = content.decode('utf-8')
                parsed, json_lines = records(text)
                if parsed is not None:
                    text = '\n'.join(json.dumps(redact(item), ensure_ascii=False) for item in parsed) if json_lines else json.dumps(redact(parsed[0]), ensure_ascii=False)
                for secret in sorted(secrets, key=len, reverse=True):
                    text = text.replace(secret, '[REDACTED]')
                    text = text.replace(json.dumps(secret, ensure_ascii=False)[1:-1], '[REDACTED]')
                text = JWT.sub('[JWT_REDACTED]', text)
                if JWT.search(text) or any(secret in text for secret in secrets):
                    raise ValueError('Trace sanitization verification failed')
                content = text.encode('utf-8')
            except UnicodeError:
                pass
            output.writestr(info, content)
    with zipfile.ZipFile(destination) as verified:
        if verified.testzip() is not None:
            raise ValueError('Sanitized trace archive is corrupt')
    return {'redactedValues': len(secrets), 'entries': len(entries), 'verified': True}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=pathlib.Path)
    parser.add_argument('destination', type=pathlib.Path)
    args = parser.parse_args()
    print(json.dumps(clean_trace(args.source, args.destination)))
