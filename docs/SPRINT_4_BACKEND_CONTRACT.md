# Sprint 4 backend contract

Use [generated public types](../src/types/database.sprint4.ts) for new consumers. Existing frontend clients retain their current contract. Role, account, session and assignment checks use the current database state. [Approved decisions](SPRINT_4_DECISIONS.md)

## Search, dashboards and archive

- `search_work(p_query, p_kind, p_after?, p_limit?)` accepts `flow` or `email`, a trimmed literal substring of 1–200 characters, and a limit from 1–100 (default 25). Pass the last result ID as the exclusive UUID cursor. Rows contain `id, name, flow_id, brand_id`. Flow matches for assignees expose only necessary parent context. Email matches apply email scope. Percent and underscore are literal.
- Query `emails` through RLS with an explicit ID cursor and optional stage/status filters. Filter `archived_at` to null for current work, use `status=deployed` with no archive timestamp for completed work, and use non-null `archived_at` for the manager's archive. Use the existing handoff and history RPCs.
- `set_email_archive(p_email, p_expected_version, p_archive)` returns the updated deployed email with its incremented version. Send true to archive and false to restore. The archive flag is separate from workflow state. Handle `42501` as unavailable and `PT409` as a state/version conflict. Refetch before trying again. Archive hides the record and associated history, parent context, assignments and attachments from ordinary assignees. Restore reinstates their ordinary live scope. Audit records and finalized files are retained.

## Attachments

Use the signed-in user's bearer for both operations against `/functions/v1/email-attachments`.

| Request | Contract |
|---|---|
| `POST ?email_id=<UUID>` | Send raw bytes, an exact approved MIME type and percent-encoded `X-File-Name`. Maximum 10,000,000 bytes. Returns HTTP 201 with `{ id }` after finalization. |
| `GET ?id=<UUID>` | Returns authenticated attachment bytes as an uncached download. Attachments outside current scope are unavailable. Fetch as a blob and use the authorized display name from metadata. |

For attachment lists, explicitly select `id,email_id,uploaded_by,display_name,media_type,byte_size,created_at,finalized_at` from `email_attachments` with an email filter and UUID pagination. Pending uploads are hidden. Use `415` for a body, extension or MIME mismatch and `413` for oversized uploads. If a result is uncertain, refetch the finalized list before retrying the upload. An outstanding reservation or partial upload stays hidden and becomes eligible for cleanup. The transport creates opaque UUID object paths and disables upserts. The service compares Storage-recorded MIME and size before finalization. Signature and OOXML checks identify formats and provide no malware-scanning guarantee.

## Local setup and protected cleanup

Start the unlinked local stack with the pinned CLI in [local setup](SUPABASE_LOCAL.md). The tracked config enables Storage. In a disposable checkout, enable the local Edge Runtime and serve `email-attachments` with `ATTACHMENTS_APP_ORIGIN` set to the exact local frontend origin. Use the provider-supplied local Auth and service bindings. The function config delegates authorization to the handler, which verifies user tokens with Auth and checks the separate cleanup bearer for the operator route. Keep `ATTACHMENTS_CLEANUP_KEY` in an ignored server-only binding, using a dedicated random secret. It is optional for upload/download and required for cleanup.

An authorized operator invokes `POST ?action=cleanup` with that cleanup bearer and without an Origin header. Each call claims at most 100 abandoned reservations at least 24 hours old, then deletes only those UUID paths through the Storage API. Failed removals and late writes are eligible on a later sweep. Finalized records are excluded. Deployment and scheduling for an approved environment remain D09 operational gates.

The isolated regression uses real PostgreSQL and PostgREST with synthetic Auth and Storage catalog fixtures. Request tests use a mocked Storage adapter to exercise file validation, upload/finalization order and verified download/cleanup boundaries. Real isolated Storage and Edge Runtime passed 44 checks using the canonical migrations, synthetic users and files. The run verified authenticated upload/download, direct Storage denial, existing-token revocation, archive visibility, finalized retention and abandoned-object cleanup. Hosted verification remains a release gate. [Live evidence](https://github.com/ProjectsforIIT/CCC181/actions/runs/47673182533/artifacts/15997193468)
