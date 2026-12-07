"""Redacted diagnostic output for the protected staging workflow."""
import json
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener

from disposable_db import REF
from staging_edge_smoke import NoRedirect


def inventory():
    token = os.environ.get("SUPABASE_ACCESS_TOKEN")
    if not token:
        raise SystemExit("Staging management credential missing.")
    request = Request(f"https://api.supabase.com/v1/projects/{REF}/functions",
                      headers={"Authorization": "Bearer " + token})
    try:
        with build_opener(NoRedirect()).open(request, timeout=20) as response:
            functions = json.load(response)
    except HTTPError as exc:
        raise SystemExit(f"Staging Management API function listing returned HTTP {exc.code}.") from None
    except (URLError, TimeoutError, ValueError):
        raise SystemExit("Staging Management API inventory could not be verified.") from None
    if not isinstance(functions, list) or any(not isinstance(item, dict) for item in functions):
        raise SystemExit("Unexpected staging Management API inventory format.")
    for slug in ("identity-lifecycle", "email-attachments"):
        matches = [item for item in functions if item.get("slug") == slug]
        if len(matches) > 1:
            raise SystemExit("Unexpected duplicate staging function.")
        if not matches:
            print(f"{slug}: absent")
            continue
        version = matches[0].get("version")
        verify_jwt = matches[0].get("verify_jwt")
        version = version if type(version) is int else "unknown"
        verify_jwt = verify_jwt if isinstance(verify_jwt, bool) else "unknown"
        print(f"{slug}: present, version={version}, gateway JWT verification={verify_jwt}")
    print("Token can list functions on the designated staging project. Write authorization remains unverified.")


def classify():
    log = (Path(os.environ["RUNNER_TEMP"]) / "staging-edge-deploy.log").read_text(errors="replace")
    checks = (
        (r"AccessTokenRequiredError|access token not provided", "Management credential missing"),
        (r"(?i)status(?: code)?[\s\":=]+401\b|\b401 unauthorized\b", "HTTP 401 authentication failure"),
        (r"(?i)status(?: code)?[\s\":=]+403\b|\b403 forbidden\b", "HTTP 403 access denied"),
        (r"(?i)status(?: code)?[\s\":=]+404\b", "HTTP 404 remote resource unavailable"),
        (r"(?i)unknown (?:flag|option)|unrecognized (?:flag|option)", "CLI rejected an option"),
        (r"(?i)cannot connect to (?:the )?docker daemon", "Docker daemon unavailable"),
        (r"(?i)failed to (?:bundle|build)|bundle generation failed", "Function bundling failed"),
    )
    for pattern, label in checks:
        if re.search(pattern, log):
            print(f"Sanitized deployment diagnostic: {label}.")
            break
    else:
        print("Deployment error did not match a reviewed diagnostic. Raw output withheld.")


if __name__ == "__main__":
    if sys.argv[1:] == ["inventory"]:
        inventory()
    elif sys.argv[1:] == ["classify"]:
        classify()
    else:
        raise SystemExit("Unknown staging diagnostic mode.")
