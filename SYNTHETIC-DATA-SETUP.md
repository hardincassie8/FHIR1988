# Synthetic Addie Tremblay observations

This repository includes a separate, manually triggerable GitHub Actions workflow to seed synthetic HDL/LDL observations. The patient-facing SMART app remains read-only.

## Synthetic data

The seeder resolves exactly one Patient named Addie Tremblay with birth date 1992-03-30, then creates these six FHIR R4 Observation resources:

| Date | HDL (LOINC 2085-9) | LDL (LOINC 13457-7) |
|---|---:|---:|
| 2026-01-01 | 35 mg/dL | 145 mg/dL |
| 2026-06-01 | 38 mg/dL | 138 mg/dL |
| 2026-12-01 | 40 mg/dL | 130 mg/dL |

All values are illustrative synthetic demo values. The seeder never creates or modifies a Patient. It skips an observation when the same patient, LOINC code, and effective date already exist, making repeat runs safe after nightly resets.

## Required GitHub Actions secrets

In **Settings → Secrets and variables → Actions → New repository secret**, configure:

- `FHIR_BASE_URL`: the exact FHIR base URL for the simulator instance used by `launch.html`, ending in `/fhir`.
- `FHIR_BEARER_TOKEN`: optional only if the configured endpoint accepts writes without authentication; otherwise a valid write-capable bearer token is required.

**Important:** Do not use `https://r4.smarthealthit.org` unless you also change the app to read from that same server. It is a separate open sandbox and is not automatically the same data store as the SMART launch simulator. The seeder checks the configured endpoint's FHIR metadata and verifies that exactly one matching Addie Tremblay patient exists before writing. The workflow cannot infer or authenticate to the launch simulator on its own.

Do not paste tokens into source files, workflow YAML, or commit history. A short-lived SMART user token is not suitable for a daily scheduled workflow; use a stable, authorized sandbox write credential only if the sandbox provides one.

## Run manually

1. Configure the secrets above.
2. Open **Actions → Reload synthetic Addie Tremblay lab data → Run workflow**.
3. Inspect the run log. It reports the resolved Patient ID, skipped/created observations, and final verification.

The workflow also checks twice daily in UTC but runs the seeder only when the local time is 7:00 AM in `America/Chicago`, handling daylight-saving changes.

## Safety and scope

- This workflow writes only Observation resources for the one matching synthetic Patient.
- It does not change `launch.html` scopes or the read-only app.
- It does not delete or update existing observations.
- If the patient search is ambiguous, the workflow stops before any write.
- The workflow does not run successfully until the correct endpoint and any required write credential are configured.
