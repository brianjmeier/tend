"""The requests a Home reads, rendered beside its build by requests-beside.ts."""
import json


def requests_of(build):
    return json.loads((build / 'requests.json').read_text())


def filled(requests, name, *args):
    rendered = requests[name]
    if len(rendered['params']) != len(args):
        raise ValueError(f'{name} takes {rendered["params"]}, and was given {len(args)} values')
    slots = {'{{' + param + '}}': arg for param, arg in zip(rendered['params'], args)}

    def fill(value):
        if isinstance(value, str):
            if value in slots:
                return slots[value]
            for token, arg in slots.items():
                if isinstance(arg, str):
                    value = value.replace(token, arg)
            return value
        if isinstance(value, list):
            return [fill(one) for one in value]
        if isinstance(value, dict):
            return {key: fill(one) for key, one in value.items()}
        return value

    return rendered['procedure'], fill(rendered['input'])


def asker(request, data, requests):
    def ask(name, *args):
        procedure, body = filled(requests, name, *args)
        return request(data, 'POST', '/v1/rpc/' + procedure, body)
    return ask
