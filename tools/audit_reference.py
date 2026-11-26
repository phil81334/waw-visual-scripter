"""Build the offline GSC reference index from World at War mod tools."""

import argparse
from collections import Counter, defaultdict
import csv
import json
import re
from pathlib import Path

from reference_modes import find_calls


REFERENCE = Path(__file__).resolve().parents[1] / "ui" / "reference"
COMMENTS = re.compile(r'"(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/')
CALL = re.compile(r'\b([A-Za-z_]\w*)\s*\(')


def without_comments(source):
    def replace(match):
        token = match.group()
        if token.startswith('"'):
            return '"' + re.sub(r'[^\n]', ' ', token[1:-1]) + '"'
        return re.sub(r'[^\n]', ' ', token)
    return COMMENTS.sub(replace, source)


def argument_count(source, start):
    depth = commas = 0
    for offset, ch in enumerate(source[start:start + 1600]):
        if ch == ')' and depth == 0:
            return commas + int(bool(source[start:start + offset].strip())), start + offset + 1
        if ch in '([':
            depth += 1
        elif ch in ')]':
            depth -= 1
        elif ch == ',' and depth == 0:
            commas += 1
    return -1, start


def command_inventory(wordfile):
    gsc = re.split(r'^/L\d+"CODSCRIPT"', wordfile, flags=re.M | re.I)[1]
    commands = re.search(r'^/C7"Script Commands"[^\n]*\n(.*?)(?=^/|\Z)', gsc, re.M | re.S | re.I)
    return set(re.findall(r'\b[a-z_]\w*\b', commands[1].lower()))


def call_form(source, call, start=None):
    start = call.start() if start is None else start
    prefix = source[source.rfind('\n', 0, start) + 1:start].rstrip()
    if prefix.endswith('::'):
        return None
    prefix = re.sub(r'\bthread$', '', prefix, flags=re.I).rstrip()
    has_receiver = re.search(r'(?:\w|\]|\))$', prefix) and not re.search(
        r'\b(?:return|wait|if|while|else)$', prefix, re.I)
    count, end = argument_count(source, call.end())
    if count < 0 or re.match(r'\s*\{', source[end:end + 256]):
        return None
    return ('method' if has_receiver else 'global', count), end


def documented_form(entry):
    return ('method' if entry['receiver'] else 'global', len(entry['parameters']))


def check_examples(entries):
    for name, entry in entries.items():
        source = without_comments(entry['example'])
        matches = (call_form(source, call) for call in CALL.finditer(source)
                   if call[1].lower() == name)
        if entry['arity'] != len(entry['parameters']) or not any(
                result and result[0] == documented_form(entry) for result in matches):
            raise SystemExit(f'Example does not use the documented call form: {name}')


def check_utilities(root, entries):
    scripts = {}

    def cited_source(citation):
        path, number = citation.rsplit(':', 1)
        if path not in scripts:
            scripts[path] = without_comments((root / path).read_text(encoding='latin1'))
        source = scripts[path]
        lines = source.splitlines(keepends=True)
        index = int(number) - 1
        if not 0 <= index < len(lines):
            raise SystemExit(f'Invalid source location: {citation}')
        return source, sum(map(len, lines[:index])), lines[index]

    for entry in entries:
        module, name = entry['module'], entry['name']
        definition = entry['definition']
        path = 'raw/' + module.replace('\\', '/') + '.gsc'
        if definition.rsplit(':', 1)[0] != path:
            raise SystemExit(f'Wrong defining module: {definition}')
        source, offset, _ = cited_source(definition)
        declaration = re.match(r'\s*' + re.escape(name) + r'\s*\(([^()]*)\)\s*\{', source[offset:], re.I)
        params = [p['name'].lower() for p in entry['parameters']]
        if not declaration:
            raise SystemExit(f'Missing utility definition at {definition}: {name}')
        declared = [p.strip().lower() for p in declaration[1].split(',') if p.strip()]
        if params != declared[:len(params)]:
            raise SystemExit(f'Parameters disagree with {definition}: {name}')

        qualified = module + '::'
        def matches_call(source, start, end, allow_included):
            for call in CALL.finditer(source, start, end):
                if call[1].lower() != name.lower():
                    continue
                prefix = source[:call.start()].lower()
                position = call.start()
                if prefix.endswith(qualified.lower()):
                    position -= len(qualified)
                elif prefix.endswith('::') or not allow_included:
                    continue
                result = call_form(source, call, position)
                if result and result[0] == documented_form(entry):
                    return True
            return False

        example = without_comments(entry['example'])
        if not matches_call(example, 0, len(example), False):
            raise SystemExit(f'Example lacks the documented qualified call: {module}::{name}')
        source, offset, line = cited_source(entry['source'])
        included = re.search(r'^\s*#include\s+' + re.escape(module) + r'\s*;', source, re.M | re.I)
        local_definition = re.search(r'^\s*' + re.escape(name) + r'\s*\([^()]*\)\s*\{', source, re.M | re.I)
        same_script = entry['source'].rsplit(':', 1)[0] == path
        if not matches_call(source, offset, offset + len(line), same_script or (included and not local_definition)):
            raise SystemExit(f"Cannot verify {module}::{name} at {entry['source']}")


def audit(files, wordfile, entries):
    commands = command_inventory(wordfile)
    evidence = {}
    counts = Counter()
    samples = defaultdict(dict)
    declarations = set()
    # Choose short, easy-to-find call sites, preferring Zombies and common scripts.
    def priority(item):
        path = item[0].lower()
        return ('/mp/' in path, '_zombiemode' not in path, '_utility' not in path, len(path), path)
    for path, read in sorted(files, key=priority):
        original = read().decode('latin1')
        source = without_comments(original)
        local_names = set(re.findall(r'^\s*([a-z_]\w*)\s*\([^()]*\)\s*\{', source.lower(), re.M))
        declarations.update(local_names)
        for call in CALL.finditer(source):
            name = call[1].lower()
            if name in local_names or (name not in commands and name not in entries):
                continue
            result = call_form(source, call)
            if result is None:
                continue
            form, end = result
            counts[name] += 1
            if form not in samples[name]:
                line = source.count('\n', 0, call.start()) + 1
                start = original.rfind('\n', 0, call.start()) + 1
                snippet = ' '.join(original[start:end].split())
                samples[name][form] = (f'{path}:{line}', snippet)
            if name in entries and form == documented_form(entries[name]):
                evidence.setdefault(name, samples[name][form][0])
    return {'commandCount': len(commands), 'sources': dict(sorted(evidence.items()))}, commands, counts, samples, declarations


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('waw', type=Path, help='WaW directory containing raw and bin')
    parser.add_argument('--inventory', type=Path, help='Optional CSV of candidate names and reviewed source locations')
    args = parser.parse_args()
    entries = {e['name'].lower(): e for e in json.loads((REFERENCE / 'functions.json').read_text(encoding='utf8'))}
    check_examples(entries)
    utilities = json.loads((REFERENCE / 'utilities.json').read_text(encoding='utf8'))
    check_utilities(args.waw, utilities)
    print(f"WaW: {len(utilities)} utility definitions, examples and stock calls checked")
    files = [(p.relative_to(args.waw).as_posix(), p.read_bytes)
             for p in (args.waw / 'raw').rglob('*.gsc') if 'backup' not in str(p).lower()]
    data, commands, counts, samples, declarations = audit(files, (args.waw / 'bin/wordfile.txt').read_text(encoding='latin1'), entries)
    print(f"WaW: {len(commands)} wordfile candidates, {len(data['sources'])} documented call forms observed")
    missing = entries.keys() - data['sources'].keys()
    if missing:
        raise SystemExit('No matching call site: ' + ', '.join(sorted(missing)))
    modules = defaultdict(set)
    for entry in utilities:
        modules[entry['name'].lower()].add(entry['module'].lower())
    calls = find_calls(files, entries.keys(), modules, without_comments, CALL, call_form)
    mode_sources = {}
    for entry in [*entries.values(), *utilities]:
        module, name = entry.get('module', '').lower(), entry['name'].lower()
        samples = calls.get((module, name, *documented_form(entry)), {})
        key = f'{module}::{name}' if module else name
        mode_sources[key] = {mode: samples[mode] for mode in ('Single player', 'Multiplayer', 'Zombies') if mode in samples}
    data['modeSources'] = mode_sources
    (REFERENCE / 'evidence.json').write_text(json.dumps(data, indent=2) + '\n', encoding='utf8')
    if args.inventory:
        with args.inventory.open('w', newline='', encoding='utf8') as out:
            writer = csv.writer(out)
            writer.writerow(['name', 'WaW wordfile', 'review', 'observed calls', 'WaW reviewed example', 'observed forms and sample locations'])
            for name in sorted(commands | entries.keys()):
                if name in entries:
                    status = 'Documented'
                elif not counts[name]:
                    status = 'No unqualified GSC call found'
                elif name in declarations:
                    status = 'Also defined in GSC; engine identity needs review'
                else:
                    status = 'Observed; parameter or behaviour review outstanding'
                examples = [f'{kind}/{arity} {path} {snippet}' for (kind, arity), (path, snippet) in samples[name].items()]
                writer.writerow([name, name in commands, status, counts[name], data['sources'].get(name, ''), '\n'.join(examples)])


if __name__ == '__main__':
    main()
