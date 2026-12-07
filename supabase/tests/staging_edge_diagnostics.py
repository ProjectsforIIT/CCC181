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
    # The CLI message can include raw Management API response bodies.
    # Print only reviewed codes and bounded facts extracted from that message.
    codes = {
        "HostedMutationConsentRequiredError": "Check that CLI consent follows independent approval.",
        "AccessTokenRequiredError": "Check the protected staging token binding.",
        "LinkBranchNotLinkedError": "Check the explicit staging project ref.",
        "FunctionsDeployFailedError": "Check the API status or bundle details below.",
        "FunctionsApiStatusError": "Check the staging Management API status below.",
        "FunctionsApiTransportError": "Check Management API network connectivity.",
        "FunctionDeployError": "Check the selected function entrypoint and configuration.",
        "FunctionImportMapSyntaxError": "Check the selected function import map.",
        "NoFunctionsToDeployError": "Check function discovery in the reviewed checkout.",
    }
    messages = []
    reported = set()
    for line in log.splitlines():
        if not line.startswith("{"):
            continue
        try:
            event = json.loads(line)
        except ValueError:
            continue
        error = event.get("error") if isinstance(event, dict) else None
        if not isinstance(error, dict):
            continue
        code = error.get("code")
        if isinstance(code, str) and code in codes and code not in reported:
            print(f"CLI diagnostic {code}. {codes[code]}")
            reported.add(code)
        if isinstance(error.get("message"), str):
            messages.append(error["message"])

    details = "\n".join(messages) if messages else log
    status = re.search(
        r"(?i)(?:unexpected (?:create|update|deploy|bulk update) function status|status(?: code)?)[\s\":=]+([45]\d{2})\b",
        details,
    )
    if status:
        number = status[1]
        advice = {
            "401": "Check token validity and expiry.",
            "403": "Confirm edge_functions_write on the staging project.",
            "404": "Verify the staging ref and hosted function inventory.",
            "429": "Check provider limits before retrying.",
        }.get(number, "Inspect the project function state before retrying.")
        print(f"Management API HTTP {number}. {advice}")
    if re.search(r"(?i)failed to (?:bundle|build)|bundle generation failed|worker bundle", details):
        print("Server-side bundling failed. Check local imports and pinned npm dependencies.")
    for file, line in sorted(set(re.findall(
        r"(?:identity-lifecycle|email-attachments)/(index\.ts|handler\.ts):(\d{1,5})\b", details
    ))):
        print(f"Function source location: {file}:{line}.")
    if not reported and not status:
        print("No reviewed structured error code or HTTP status was available. Raw output withheld.")


if __name__ == "__main__":
    if sys.argv[1:] == ["inventory"]:
        inventory()
    elif sys.argv[1:] == ["classify"]:
        classify()
    else:
        raise SystemExit("Unknown staging diagnostic mode.")
