"""Pure normalization helpers (no DB). Rules come from shared/rules.json so Node uses the same ones."""
import json
import re
from datetime import date
from urllib.parse import urlsplit, urlunsplit

# Paths are relative to the working dir: project root locally, /app in the container.
RULES_PATH = "shared/rules.json"

with open(RULES_PATH, encoding="utf-8") as f:
    RULES = json.load(f)

REMOTE_RES = [re.compile(p) for p in RULES["remote_patterns"]]
NOISE_RES = [re.compile(p) for p in RULES["noise_patterns"]]
PUNCT_RE = re.compile(RULES["punctuation_pattern"])
SENIORITY = RULES["seniority"]
ABBREVIATIONS = RULES["abbreviations"]
# Lowercase lookup so "athens" and "Athens" resolve to the same city.
CITIES = {name.lower(): (name, code) for name, code in RULES["cities"].items()}

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
REMOTE_CITY_RE = re.compile(r"^remote\s*\((.+)\)$", re.IGNORECASE)


def normalize_title(raw):
    """Return (normalized_title, seniority, remote_hint)."""
    text = raw.lower()

    # Remote markers are noise too, so detect them before they are removed.
    remote_hint = any(r.search(text) for r in REMOTE_RES)

    for r in NOISE_RES:
        text = r.sub(" ", text)
    text = PUNCT_RE.sub(" ", text)

    seniority = None
    words = []
    for word in text.split():
        if word in SENIORITY:
            seniority = seniority or SENIORITY[word]
            continue
        # Leftover separators such as a lone "-" carry no meaning.
        if not word.strip("-–—"):
            continue
        words.append(ABBREVIATIONS.get(word, word))

    return " ".join(words), seniority or RULES["default_seniority"], remote_hint


def _city(name, country=None):
    name = name.strip()
    if not name:
        return None
    known = CITIES.get(name.lower())
    if known:
        return known[0], country or known[1]
    return name, country


def parse_location(value):
    """Return (city, country, is_remote) or None if the location is invalid."""
    if isinstance(value, dict):
        if not isinstance(value.get("city"), str):
            return None
        found = _city(value["city"], value.get("country") or None)
        return (*found, False) if found else None

    if not isinstance(value, str) or not value.strip():
        return None
    value = value.strip()

    if value.lower() == "remote":
        return None, None, True

    m = REMOTE_CITY_RE.match(value)
    if m:
        found = _city(m.group(1))
        return (*found, True) if found else None

    # "Berlin, DE" or just "Athens"
    parts = [p.strip() for p in value.split(",")]
    if len(parts) > 2:
        return None
    found = _city(parts[0], parts[1].upper() if len(parts) == 2 and parts[1] else None)
    return (*found, False) if found else None


def parse_date(value):
    """Strict YYYY-MM-DD only; anything else ("yesterday", "2026-13-45") is invalid."""
    if not isinstance(value, str) or not DATE_RE.match(value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def canonical_url(url):
    """Same posting can appear with tracking params, so drop query and fragment."""
    parts = urlsplit(url.strip())
    path = parts.path.rstrip("/")
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), path, "", ""))
