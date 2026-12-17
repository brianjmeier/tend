import json
import re

PARAMS = {
    'tendies': [],
    'startHome': ['machine'],
    'programs': ['tendy', 'executable'],
    'ladders': ['tendy'],
    'links': [],
    'write': ['tendy', 'id', 'value'],
    'writeHere': ['id', 'value'],
    'yours': ['machine'],
    'start': ['parent', 'machine'],
    'say': ['tendy', 'words', 'id'],
    'transcript': ['tendy'],
    'keep': ['key', 'value'],
    'kept': ['key'],
}

WHOLE = re.compile(r'\{\{([a-zA-Z]+)\}\}')


def rendered(one):
    return (isinstance(one, dict) and isinstance(one.get('params'), list)
            and all(isinstance(param, str) for param in one['params'])
            and isinstance(one.get('procedure'), str) and 'input' in one)


def read_rendered(raw, where):
    if not isinstance(raw, dict) or not isinstance(raw.get('version'), str) or not isinstance(raw.get('requests'), dict):
        raise ValueError(f'{where} is no rendering of the requests a Home reads')
    offered = raw['requests']
    missing = [name for name, params in PARAMS.items()
               if not rendered(offered.get(name)) or sorted(offered[name]['params']) != sorted(params)]
    if missing:
        raise ValueError(f'{where} (Tend {raw["version"]}) offers no {", ".join(missing)} in the words a gate asks')
    return {name: offered[name] for name in PARAMS}


def requests_of(build):
    path = build / 'requests.json'
    if not path.is_file():
        raise ValueError(f'{build} carries no requests.json, the requests its Home reads')
    return read_rendered(json.loads(path.read_text()), path)


def filled(requests, name, values):
    one = requests[name]
    if sorted(values) != sorted(one['params']):
        raise ValueError(f'{name} takes {", ".join(sorted(one["params"]))}, and was given {", ".join(sorted(values))}')

    def value_of(param):
        if param not in values:
            raise ValueError(f'no value for {{{{{param}}}}}')
        return values[param]

    def inside(match):
        value = value_of(match.group(1))
        if not isinstance(value, str):
            raise ValueError(f'{{{{{match.group(1)}}}}} sits inside text, and its value {json.dumps(value, separators=(",", ":"))} is no text')
        return value

    def fill(value):
        if isinstance(value, str):
            whole = WHOLE.fullmatch(value)
            return value_of(whole.group(1)) if whole else WHOLE.sub(inside, value)
        if isinstance(value, list):
            return [fill(one) for one in value]
        if isinstance(value, dict):
            return {key: fill(one) for key, one in value.items()}
        return value

    return one['procedure'], fill(one['input'])


def asker(request, data, requests):
    def ask(name, values):
        procedure, body = filled(requests, name, values)
        return request(data, 'POST', '/v1/rpc/' + procedure, body)
    return ask
