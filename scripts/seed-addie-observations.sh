#!/usr/bin/env bash
set -euo pipefail

: "${FHIR_BASE_URL:?Set FHIR_BASE_URL to the exact FHIR endpoint used by the SMART launch app}"
FHIR_BASE_URL="${FHIR_BASE_URL%/}"
FHIR_BEARER_TOKEN="${FHIR_BEARER_TOKEN:-}"

headers=(-H "Accept: application/fhir+json" -H "Content-Type: application/fhir+json")
if [[ -n "$FHIR_BEARER_TOKEN" ]]; then
  headers+=(-H "Authorization: Bearer $FHIR_BEARER_TOKEN")
fi

request() {
  local method="$1" url="$2"
  shift 2
  curl --fail-with-body --silent --show-error --retry 2 --retry-delay 2 \
    -X "$method" "${headers[@]}" "$@" "$url"
}

echo "Checking configured FHIR endpoint: $FHIR_BASE_URL"
metadata="$(request GET "$FHIR_BASE_URL/metadata")"
[[ "$(jq -r '.resourceType // empty' <<<"$metadata")" == "CapabilityStatement" ]] || {
  echo "Configured endpoint did not return a FHIR CapabilityStatement." >&2
  exit 1
}

patients="$(request GET "$FHIR_BASE_URL/Patient?given=Addie&family=Tremblay&birthdate=1992-03-30&_count=10")"
patient_count="$(jq '[.entry[]?.resource | select(.resourceType == "Patient") | select(.birthDate == "1992-03-30") | select(any(.name[]?; (([.given[]?] | join(" ") | ascii_downcase | contains("addie")) and ((.family // "" | ascii_downcase) == "tremblay")) or ((.text // "" | ascii_downcase | contains("addie")) and (.text // "" | ascii_downcase | contains("tremblay")))))] | length' <<<"$patients")"
if [[ "$patient_count" != "1" ]]; then
  echo "Expected exactly one Addie Tremblay (DOB 1992-03-30); found $patient_count. No resources were written." >&2
  exit 1
fi
patient_id="$(jq -r '[.entry[]?.resource | select(.resourceType == "Patient") | select(.birthDate == "1992-03-30") | select(any(.name[]?; (([.given[]?] | join(" ") | ascii_downcase | contains("addie")) and ((.family // "" | ascii_downcase) == "tremblay")) or ((.text // "" | ascii_downcase | contains("addie")) and (.text // "" | ascii_downcase | contains("tremblay")))))] | .[0].id' <<<"$patients")"
[[ -n "$patient_id" && "$patient_id" != "null" ]] || { echo "Could not resolve Addie Tremblay's Patient ID." >&2; exit 1; }
echo "Resolved synthetic Patient/$patient_id"

# Three dated HDL/LDL pairs. These values are illustrative synthetic demo data.
while IFS='|' read -r date code display value unit; do
  [[ -n "$date" ]] || continue
  existing="$(request GET "$FHIR_BASE_URL/Observation?patient=$patient_id&code=http%3A%2F%2Floinc.org%7C$code&date=eq$date&_count=20")"
  exists="$(jq --arg code "$code" --arg date "$date" '[.entry[]?.resource | select(.resourceType == "Observation") | select(any(.code.coding[]?; .system == "http://loinc.org" and .code == $code)) | select((.effectiveDateTime // "" | startswith($date)))] | length' <<<"$existing")"
  if [[ "$exists" != "0" ]]; then
    echo "Already present: $display on $date (skipping)"
    continue
  fi

  payload="$(jq -n --arg patient "$patient_id" --arg date "$date" --arg code "$code" --arg display "$display" --argjson value "$value" --arg unit "$unit" '{
    resourceType:"Observation",
    status:"final",
    category:[{coding:[{system:"http://terminology.hl7.org/CodeSystem/observation-category",code:"laboratory",display:"Laboratory"}]}],
    code:{coding:[{system:"http://loinc.org",code:$code,display:$display}],text:$display},
    subject:{reference:("Patient/"+$patient)},
    effectiveDateTime:($date+"T12:00:00Z"),
    valueQuantity:{value:$value,unit:$unit,system:"http://unitsofmeasure.org",code:$unit}
  }')"
  response="$(request POST "$FHIR_BASE_URL/Observation" --data "$payload")"
  created_id="$(jq -r '.id // empty' <<<"$response")"
  [[ -n "$created_id" ]] || { echo "FHIR server did not return an Observation ID for $display on $date." >&2; exit 1; }
  echo "Created Observation/$created_id: $display $value $unit on $date"
done <<'DATA'
2026-01-01|2085-9|Cholesterol in HDL|35|mg/dL
2026-01-01|13457-7|Cholesterol in LDL|145|mg/dL
2026-06-01|2085-9|Cholesterol in HDL|38|mg/dL
2026-06-01|13457-7|Cholesterol in LDL|138|mg/dL
2026-12-01|2085-9|Cholesterol in HDL|40|mg/dL
2026-12-01|13457-7|Cholesterol in LDL|130|mg/dL
DATA

echo "Seeding completed. Verifying all six patient-scoped observations..."
for code in 2085-9 13457-7; do
  count="$(request GET "$FHIR_BASE_URL/Observation?patient=$patient_id&code=http%3A%2F%2Floinc.org%7C$code&_count=100" | jq --arg code "$code" '[.entry[]?.resource | select(.resourceType == "Observation") | select(any(.code.coding[]?; .system == "http://loinc.org" and .code == $code)) | select(.effectiveDateTime >= "2026-01-01" and .effectiveDateTime < "2027-01-01")] | length')"
  if [[ "$count" -lt 3 ]]; then
    echo "Verification failed: expected at least three $code observations in 2026; found $count." >&2
    exit 1
  fi
done
echo "Verification passed for Patient/$patient_id."
