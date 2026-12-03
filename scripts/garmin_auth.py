"""Shared Garmin auth helper. Never prints the API key."""
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from garmin_personal_api import GarminPersonalApiClient, HttpError, PersonalApiAuthenticator

ROOT = Path(__file__).resolve().parent.parent
TOKEN_CACHE = ROOT / ".garmin_token.json"


def get_client() -> GarminPersonalApiClient:
    load_dotenv(ROOT / ".env")
    key = os.environ.get("GARMIN_PERSONAL_API_KEY")
    if not key:
        sys.exit("GARMIN_PERSONAL_API_KEY missing from .env")
    auth = PersonalApiAuthenticator(bearer_token_cache_file=TOKEN_CACHE)
    try:
        token = auth.obtain_token(key)
    except HttpError as e:
        if e.status_code in (401, 403):
            sys.exit(f"Garmin token request failed with HTTP {e.status_code}: "
                     "the API key looks expired or revoked. Stopping.")
        raise
    return GarminPersonalApiClient(token.access_token)


if __name__ == "__main__":
    c = get_client()
    print("auth OK; token cached at", TOKEN_CACHE.name)
