# Sprint 4 approvals

The project stakeholder approved the following on 7 December 2026.

| Decision | Approved scope |
|---|---|
| D01 | Managing Strategists can view completed and archived emails within their managed brands. |
| D02 | Campaign means Email Flow. Flow names and email titles support scoped, case-insensitive search. |
| D03 | Managing Strategists can archive deployed emails and restore them to completed status. Preserve attachments and history. No hard deletion. |
| D09 attachments | Use private Supabase Storage. Permit PDF, JPG/JPEG, PNG, WebP and DOCX, up to 10 MB per file. Validate type and size server-side and generate object paths. Live managing Strategists and current active assignees may upload to non-archived, non-deployed emails. Downloads require live scope. Prefer authenticated downloads. If signed URLs become necessary, cap them at 60 seconds. Preserve finalized files throughout the record lifetime. Deny ordinary file deletion and overwrite. Clean abandoned uploads after 24 hours through a protected process. |

The approved implementation uses authenticated download streaming and never issues signed URLs. Type identification checks format signatures and the DOCX package structure. Malware scanning remains outside scope. D09 hosted staging, credential custody, operational ownership, deployment, cutover and release approval remain open.

[Backend contract](SPRINT_4_BACKEND_CONTRACT.md) · [Decision register](REQUIREMENTS.md#decision-register)
