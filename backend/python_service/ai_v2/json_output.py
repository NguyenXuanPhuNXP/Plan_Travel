import json
import re


def decode_generated_json(generated: str):
    """Decode model JSON, repairing only an unambiguous missing comma."""
    start = generated.find("{")
    if start < 0:
        raise ValueError("No JSON object")
    candidate = generated[start:]
    decoder = json.JSONDecoder()
    try:
        value, _ = decoder.raw_decode(candidate)
    except json.JSONDecodeError as first_error:
        # Local models often omit the separator after a nested object. A `}`
        # is a complete JSON value terminator just like a string, scalar, or
        # array close; only repair it when the next token is clearly a key.
        value_end_before_key = r'("(?:\\.|[^"\\])*"|true|false|null|-?\d+(?:\.\d+)?|[\]}])'
        missing_comma = re.compile(value_end_before_key + r'(\s*)(?="(?:\\.|[^"\\])*"\s*:)')
        repaired, count = missing_comma.subn(r'\1,\2', candidate)
        if not count:
            raise first_error
        value, _ = decoder.raw_decode(repaired)
    if not isinstance(value, dict):
        raise ValueError("Expected JSON object")
    return value
