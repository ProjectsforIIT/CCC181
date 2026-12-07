"""Target-scoped hosted Edge smoke checks for a pre-provisioned ordinary employee."""
import json
import os
import re
import sys
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from disposable_db import REF, VerificationError


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def main(mode):
    if (os.getenv("GITHUB_ACTIONS"), os.getenv("GITHUB_REPOSITORY"),
        os.getenv("GITHUB_REF"), os.getenv("GITHUB_EVENT_NAME")) != (
            "true", "ProjectsforIIT/CCC181", "refs/heads/main", "workflow_dispatch"):
        raise VerificationError("Use the protected manual staging workflow.")
    key = os.environ["DISPOSABLE_SUPABASE_PUBLISHABLE_KEY"]
    if not re.fullmatch(r"sb_publishable_[\w-]+", key):
        raise VerificationError("Missing staging publishable key.")
    credentials = {"email": os.environ["SMOKE_EMAIL"], "password": os.environ["SMOKE_PASSWORD"]}
    if not all(credentials.values()):
        raise VerificationError("A pre-provisioned staging employee is required.")
    opener = build_opener(NoRedirect())

    def send(path, body=None, token=None):
        headers = {"apikey": key, "Content-Type": "application/json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        request = Request(f"https://{REF}.supabase.co{path}",
                          data=None if body is None else json.dumps(body).encode(), headers=headers)
        try:
            with opener.open(request, timeout=20) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            with error:
                return error.code, json.load(error)

    status, login = send("/auth/v1/token?grant_type=password", credentials)
    token = login.get("access_token")
    if status != 200 or not token:
        raise VerificationError("Staging employee sign-in failed.")
    status, roles = send("/rest/v1/rpc/identity_self_roles", {}, token)
    if status != 200 or roles != []:
        raise VerificationError("Smoke identity must have no system roles.")
    status, profiles = send("/rest/v1/profiles?select=id,active", token=token)
    if status != 200 or profiles != [{"id": login["user"]["id"], "active": True}]:
        raise VerificationError("Smoke identity must have its own active profile.")
    print("Verified the dedicated active ordinary employee.")
    if mode == "employee":
        return
    identity = "/functions/v1/identity-lifecycle"
    attachments = "/functions/v1/email-attachments?action=cleanup"
    for path, payload, bearer, expected, code in (
        (identity, {"action": "list_accounts"}, None, 401, "authentication_required"),
        (attachments, {}, None, 401, "authentication_required"),
        (identity, {"action": "list_accounts"}, token, 403, "admin_aal2_required"),
        (attachments, {}, token, 403, "cleanup_denied"),
    ):
        status, body = send(path, payload, bearer)
        if status != expected or body.get("error") != code:
            raise VerificationError("A staged Edge handler returned an unexpected authorization result.")
    print("Both staged handlers denied anonymous and ordinary employee requests.")


if __name__ == "__main__":
    try:
        if sys.argv[1:] not in (["employee"], ["denials"]):
            raise VerificationError("Unknown Edge smoke mode.")
        main(sys.argv[1])
    except VerificationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception:
        raise SystemExit("Staging Edge verification failed. Raw diagnostics withheld.") from None
