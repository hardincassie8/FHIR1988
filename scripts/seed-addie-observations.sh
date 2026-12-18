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

# Read every page of a FHIR search so existing records and verification are not
# limited to the first Bundle page.
fetch_all_resources() {
  local url="$1" bundle next page resources='[]'
  while [[ -n "$url" ]]; do
    bundle="$(request GET "$url")"
    page="$(jq -c '[.entry[]?.resource // empty]' <<<"$bundle")"
    resources="$(jq -cn --argjson old "$resources" --argjson page "$page" '$old + $page')"
    next="$(jq -r '[.link[]? | select(.relation == "next") | .url][0] // empty' <<<"$bundle")"
    if [[ -n "$next" && "$next" == /* ]]; then
      next="${FHIR_BASE_URL%/}$next"
    fi
    url="$next"
  done
  printf '%s\n' "$resources"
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

# Ensure the six expected dated HDL/LDL observations exist with the exact values.
# Existing matching records are updated if their value is incorrect; reruns do not
# create duplicates for the same patient, LOINC code, and effective date.
while IFS='|' read -r date category code display value unit; do
  [[ -n "$date" ]] || continue
  token="http://loinc.org|$code"
  encoded_token="$(jq -rn --arg value "$token" '$value|@uri')"
  existing="$(fetch_all_resources "$FHIR_BASE_URL/Observation?patient=$patient_id&code=$encoded_token&_count=100")"
  matches="$(jq --arg code "$code" --arg date "$date" --arg patient "$patient_id" '[.[] | select(.resourceType == "Observation") | select(any(.code.coding[]?; .system == "http://loinc.org" and .code == $code)) | select((.effectiveDateTime // "" | startswith($date))) | select(.subject.reference == ("Patient/"+$patient))]' <<<"$existing")"
  match_count="$(jq 'length' <<<"$matches")"
  if [[ "$match_count" -gt 1 ]]; then
    echo "Found $match_count duplicate records for $display on $date. Refusing to create or update an ambiguous record." >&2
    exit 1
  fi

  resource_id="$(jq -r '.[0].id // empty' <<<"$matches")"
  current_value="$(jq -r '.[0].valueQuantity.value // empty' <<<"$matches")"
  if [[ -n "$resource_id" && "$current_value" == "$value" ]]; then
    echo "Verified existing: $display $value $unit on $date"
    continue
  fi

  category_display="Laboratory"
  if [[ "$category" == "vital-signs" ]]; then category_display="Vital Signs"; fi
  payload="$(jq -n --arg id "$resource_id" --arg patient "$patient_id" --arg date "$date" --arg category "$category" --arg category_display "$category_display" --arg code "$code" --arg display "$display" --argjson value "$value" --arg unit "$unit" '{
    resourceType:"Observation",
    status:"final",
    category:[{coding:[{system:"http://terminology.hl7.org/CodeSystem/observation-category",code:$category,display:$category_display}]}],
    code:{coding:[{system:"http://loinc.org",code:$code,display:$display}],text:$display},
    subject:{reference:("Patient/"+$patient)},
    effectiveDateTime:($date+"T12:00:00Z"),
    valueQuantity:{value:$value,unit:$unit,system:"http://unitsofmeasure.org",code:$unit}
  } + (if $id == "" then {} else {id:$id} end)')"

  if [[ -n "$resource_id" ]]; then
    response="$(request PUT "$FHIR_BASE_URL/Observation/$resource_id" --data "$payload")"
    action="Updated"
  else
    response="$(request POST "$FHIR_BASE_URL/Observation" --data "$payload")"
    action="Created"
  fi
  saved_id="$(jq -r '.id // empty' <<<"$response")"
  [[ -n "$saved_id" ]] || { echo "FHIR server did not return an Observation ID for $display on $date." >&2; exit 1; }
  echo "$action Observation/$saved_id: $display $value $unit on $date"
done <<'DATA'
2026-01-01|laboratory|2085-9|Cholesterol in HDL|35|mg/dL
2026-01-01|laboratory|13457-7|Cholesterol in LDL|145|mg/dL
2026-06-01|laboratory|2085-9|Cholesterol in HDL|38|mg/dL
2026-06-01|laboratory|13457-7|Cholesterol in LDL|138|mg/dL
2026-12-01|laboratory|2085-9|Cholesterol in HDL|40|mg/dL
2026-12-01|laboratory|13457-7|Cholesterol in LDL|130|mg/dL
2026-01-01|vital-signs|8302-2|Body height|165|cm
2026-01-01|vital-signs|29463-7|Body weight|72|kg
2026-06-01|vital-signs|8302-2|Body height|165|cm
2026-06-01|vital-signs|29463-7|Body weight|70|kg
2026-12-01|vital-signs|8302-2|Body height|165|cm
2026-12-01|vital-signs|29463-7|Body weight|68|kg
DATA

echo "Verifying all twelve exact patient-scoped observations..."
all_observations="$(fetch_all_resources "$FHIR_BASE_URL/Observation?patient=$patient_id&_count=100")"
verified=0
while IFS='|' read -r date category code display value unit; do
  [[ -n "$date" ]] || continue
  count="$(jq --arg code "$code" --arg date "$date" --arg patient "$patient_id" --arg unit "$unit" --argjson value "$value" '[.[] | select(.resourceType == "Observation") | select(any(.code.coding[]?; .system == "http://loinc.org" and .code == $code)) | select(.subject.reference == ("Patient/"+$patient)) | select((.effectiveDateTime // "" | startswith($date))) | select(.valueQuantity.value == $value and (.valueQuantity.unit == $unit or .valueQuantity.code == $unit))] | length' <<<"$all_observations")"
  if [[ "$count" -ne 1 ]]; then
    echo "Verification failed for $display on $date: expected exactly one value $value; found $count." >&2
    exit 1
  fi
  ((verified+=1))
done <<'DATA'
2026-01-01|laboratory|2085-9|Cholesterol in HDL|35|mg/dL
2026-01-01|laboratory|13457-7|Cholesterol in LDL|145|mg/dL
2026-06-01|laboratory|2085-9|Cholesterol in HDL|38|mg/dL
2026-06-01|laboratory|13457-7|Cholesterol in LDL|138|mg/dL
2026-12-01|laboratory|2085-9|Cholesterol in HDL|40|mg/dL
2026-12-01|laboratory|13457-7|Cholesterol in LDL|130|mg/dL
2026-01-01|vital-signs|8302-2|Body height|165|cm
2026-01-01|vital-signs|29463-7|Body weight|72|kg
2026-06-01|vital-signs|8302-2|Body height|165|cm
2026-06-01|vital-signs|29463-7|Body weight|70|kg
2026-12-01|vital-signs|8302-2|Body height|165|cm
2026-12-01|vital-signs|29463-7|Body weight|68|kg
DATA

echo "Verification passed: all $verified expected laboratory and vital-sign observations, including units, exist for Patient/$patient_id."
