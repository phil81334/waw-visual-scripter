"""Locate direct uses of documented call forms in stock WaW game-mode scripts."""

import re
from collections import defaultdict
from pathlib import PurePosixPath


DECLARATION = re.compile(r'^[ \t]*(\w+)\s*\(([^()]*)\)\s*\{', re.M)
INCLUDE = re.compile(r'^\s*#include\s+([\w\\]+)\s*;', re.M | re.I)
QUALIFIER = re.compile(r'([\w\\]+)::\s*$')


def mode_for_path(path):
    script = PurePosixPath(path.lower())
    if script.parts[:3] == ('raw', 'maps', 'mp'):
        return 'Multiplayer'
    if script.parent.as_posix() != 'raw/maps':
        return None
    if script.stem.startswith(('_zombiemode', 'nazi_zombie_', 'payload_zombiemode')):
        return 'Zombies'
    # Shared raw/maps helpers alone do not establish campaign use.
    if re.match(r'^(ber[123]b?|hol[123]|oki[123]|pel[12]b?|see[12]|rhi[123]|mak|pby_fly|fly|intro_pac|credits)(_|$)', script.stem):
        return 'Single player'
    return None


def find_calls(files, engine_names, utility_modules, mask, call_pattern, call_form):
    sources = {p: mask(read().decode('latin1')) for p, read in sorted(files)}
    definitions = {}
    for path, source in sources.items():
        module = path[4:-4].lower().replace('/', '\\')
        definitions[module] = {m[1].lower() for m in DECLARATION.finditer(source)}

    hits = defaultdict(dict)
    for path, source in sources.items():
        module = path[4:-4].lower().replace('/', '\\')
        mode = mode_for_path(path)
        included = {m[1].lower() for m in INCLUDE.finditer(source)}
        owners = defaultdict(list)
        for imported in included:
            for name in definitions.get(imported, ()):
                owners[name].append(imported)
        for call in call_pattern.finditer(source):
            name = call[1].lower()
            if name not in engine_names and name not in utility_modules:
                continue
            start = call.start()
            prefix = source[max(0, start - 120):start]
            qualifier = QUALIFIER.search(prefix)
            if qualifier:
                owner = qualifier[1].lower()
                start -= len(qualifier[0])
            elif prefix.rstrip().endswith('::'):
                continue
            elif name in definitions[module]:
                owner = module
            elif len(owners[name]) == 1:
                owner = owners[name][0]
            elif owners[name]:
                continue
            else:
                owner = ''
            if owner and owner not in utility_modules.get(name, ()):
                continue
            if not owner and name not in engine_names:
                continue
            result = call_form(source, call, start)
            if not result:
                continue
            form, _ = result
            key = (owner, name, *form)
            samples = hits[key]
            if mode not in samples:
                line = source.count('\n', 0, call.start()) + 1
                samples[mode] = f'{path}:{line}'
    return hits
