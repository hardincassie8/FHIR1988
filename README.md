# SMART on FHIR Patient Record App

A patient-facing SMART on FHIR demonstration built with HTML, CSS, and vanilla JavaScript. The app is hosted on GitHub Pages and connects to the SMART Health IT FHIR R4 sandbox.

**Live app:** https://hardincassie8.github.io/FHIR1988/  
**Starting/sign-in page:** https://hardincassie8.github.io/FHIR1988/launch.html  
**Repository:** https://github.com/hardincassie8/FHIR1988

This README supports the Fall 2026 Break the Code credential demonstration. The recording must still show the app working and explain the requirements; this document does not replace the recording.

## Reviewer launch instructions

The app uses a SMART standalone patient launch. No local installation or build step is needed.

1. Open the [patient sign-in page](https://hardincassie8.github.io/FHIR1988/launch.html).
2. Select **Browse patients**. A separate SMART Health IT patient-browser window opens.
3. Search for and select a patient in the R4 sandbox, then submit the selection in the patient-browser window.
4. Return to the app tab. The app starts SMART authorization for the selected patient and redirects to the patient-record page after authorization.
5. If the patient-browser window does not open, allow popups for the GitHub Pages site and select **Browse patients** again.
6. Wait for the patient demographics and observation tables to load.

For the patient-sharing demonstration, select the Addie Tremblay record with date of birth **March 30, 1992**. The **Share patient summary** section is only available for this matching patient. Other selected patients can use the patient record viewer but will not see Addie's sharing section.

**Successful launch:** the patient-record page shows the selected patient's name, gender, birth date, age, and the available observation tables. For Addie Tremblay, it also verifies the SMART session with the sharing Worker and displays the encrypted SMART Health Link QR code when the link is configured.

The app does not use an EHR launch. The patient-browser selection supplies the patient ID used to build the SMART sandbox issuer URL. The SMART Health IT sandbox provides the authorization service and FHIR R4 endpoint.

## Requirement 1: Working app and clear purpose

This app is intended for patients and demonstrates a simple way to view selected information from a FHIR record after authorizing access. It addresses the problem of health information being difficult for patients to review and share across systems.

After sign-in, the patient can:
- View demographic information from the FHIR Patient resource.
- Review height, weight, and blood pressure observations.
- Review HDL and LDL laboratory observations.
- Compare available results by date in responsive tables.
- For the configured Addie demonstration patient, open a patient summary through an encrypted SMART Health Link and QR code.

The app extends a basic SMART launch by adding a patient-record view, patient-specific observation retrieval, date-based result tables, pagination handling, responsive mobile styling, and a patient-controlled sharing demonstration.

## Requirement 2: FHIR data retrieval and use

**Sandbox and version:** SMART Health IT R4 sandbox.

**FHIR resources used by the displayed app:**

| Resource | Information used | Purpose |
| --- | --- | --- |
| `Patient` | `id`, `name`, `gender`, `birthDate` | Identifies the authorized patient and displays demographics. |
| `Observation` | LOINC-coded measurements, effective date, value, and units | Supplies the patient's vital signs and laboratory history. |

The app reads the Patient resource using `client.patient.read()` after SMART authorization. It then searches Observation resources using the authorized patient's ID and each requested LOINC code. The searches are patient-scoped and sorted by date. The app follows FHIR search Bundle links with relation `next` so it can collect additional result pages. It checks for repeated page links to avoid an endless pagination loop.

The requested Observation codes are:
- Height: LOINC `8302-2`
- Weight: LOINC `29463-7`
- Blood pressure panel: LOINC `85354-9`
- Systolic blood pressure: LOINC `8480-6`
- Diastolic blood pressure: LOINC `8462-4`
- HDL cholesterol: LOINC `2085-9`
- LDL cholesterol: LOINC `13457-7`

The interface places dates in columns and measurements in rows. Values are shown with their units. Height and weight are formatted as whole numbers. A dash represents a value that is not available for a displayed date; it does not mean the patient has a normal result or that the information does not exist elsewhere.

Here is what each requested scope is for:\n- `launch/patient`: asks for the patient context for this standalone launch.\n- `openid`: requests OpenID Connect authentication and an identity result.\n- `fhirUser`: requests the FHIR identity of the authenticated user.\n- `patient/Patient.read`: requests permission to read the patient resource.\n- `patient/Observation.read`: requests permission to read the patient's observations.\n- `patient/AllergyIntolerance.read`: requests permission to read allergy-intolerance records.\n- `patient/Condition.read`: requests permission to read condition/problem records.\n- `patient/MedicationRequest.read`: requests permission to read medication requests.\n- `patient/Immunization.read`: requests permission to read immunization records.\n\nThe current patient-record interface retrieves and displays Patient and Observation resources only. The other resource scopes are requested but those resource types are not currently retrieved or displayed. A requested scope should not be mistaken for a feature that is already implemented.

## Requirement 3: SMART workflow and settings

The app uses the `fhirclient` JavaScript library (version 3.0.1) and the SMART standalone patient launch. The authorization-code and access-token flow is handled by the SMART library and the sandbox.

| Setting or function | Current app configuration and explanation |
| --- | --- |
| Launch type | Standalone patient launch. The user selects a patient through the SMART Health IT patient browser; this is not an EHR launch. |
| FHIR server base URL (`iss`) | `launch.html` builds the SMART Health IT R4 simulator URL using the selected patient ID. The issuer is passed to the SMART client as `iss`. The SMART client discovers the server's authorization endpoints through its SMART configuration/capability metadata. |
| Client ID | `my_web_app`. This is the public identifier for the app, not a client secret and not an access token. |
| Scopes | `launch/patient`, `openid`, `fhirUser`, `patient/Patient.read`, `patient/Observation.read`, `patient/AllergyIntolerance.read`, `patient/Condition.read`, `patient/MedicationRequest.read`, and `patient/Immunization.read`. These request patient context, identity information, and patient-level read access. The server may grant fewer scopes than requested. The app currently displays Patient and Observation data only. |
| Redirect URI | `https://hardincassie8.github.io/FHIR1988/index.html`. This is where the browser returns after authorization. It must match the app's configured redirect address. |
| Starting authorization | `FHIR.oauth2.authorize({...})` in `launch.html` sends the browser to the SMART authorization service with the client ID, scopes, issuer, and redirect URI. |
| Completing authorization | `FHIR.oauth2.ready()` in `index.html` restores the authorized client after the browser returns. The library handles the authorization response and token exchange, then provides the client used for authorized FHIR requests. |

The sequence is: patient selection, SMART authorization request, authorization-server sign-in/approval, redirect to `index.html`, authorized-client restoration and token handling, Patient read, then patient-scoped Observation searches. The app does not place an access token in the source code.

## Requirement 4: Accurate and understandable information

The app uses plain labels, displays measurement units, groups results by date, and adjusts its tables for smaller screens. Missing demographic fields are shown as **Not recorded**. If no matching observations are returned, the page displays an empty-state message. If an Observation request fails, the app displays an error while keeping the available patient information visible.

The app only shows the supported Patient fields and selected Observation types described above. It is not a complete medical record. It does not currently display allergies, conditions, medications, immunizations, procedures, or a complete clinical history. Missing information must not be interpreted as proof that the patient has no such history.

## Requirement 5: Responsible development

**Synthetic data:** This public demonstration uses synthetic sandbox data, including the Addie Tremblay demonstration patient and the example observations listed below. It does not use real patient records.

**Secret protection:** The repository is public. Passwords, SMART access tokens, the full SMART Health Link, its decryption key, and Cloudflare credentials must not be committed. SMART access tokens are obtained during authorization and used by the authorized client for FHIR requests. GitHub Actions credentials are stored as repository secrets, and the Worker stores the generated viewer URL as a Worker secret. Do not include secret values in source code, screenshots, the recording, or submitted documents.

The SMART Health Link workflow uses these GitHub Actions repository secrets:
- `IPS_BUNDLE_JSON`: the FHIR document Bundle used to create the patient summary.
- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token used by the workflow to update the Worker secret.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account identifier.
- `SHL_UPLOAD_TOKEN`: a random upload credential used by the workflow and Worker for protected uploads.

The Worker also uses the `SHL_BUCKET` R2 bucket binding, the `SHL_UPLOAD_TOKEN` secret for upload authorization, and the `SHL_VIEWER_URL` secret for the complete viewer link. The full viewer URL and decryption key are not stored in the public repository.

**Limitations:** This is an educational demonstration, not a production medical-record service. It depends on the SMART Health IT sandbox, GitHub Pages, Cloudflare Workers, and Cloudflare R2. It has no production identity proofing, clinical workflow, or production-grade patient support. The patient summary contains only the data included in the prepared IPS Bundle. Anyone who receives the QR code or complete SMART Health Link can open the shared demonstration summary.

## Requirement 6: Patient-facing Kill the Clipboard feature

**Applicable: Yes.** The app is patient-facing and includes an IPS patient summary shared through a SMART Health Link and QR code.

The signed-in Addie demonstration patient can display a QR code that opens an encrypted FHIR IPS document in the browser-based viewer. A recipient can scan the code with a phone camera and open the summary without signing in or installing a separate app. The viewer retrieves the SHL manifest and encrypted content from the Cloudflare Worker/R2 service, then decrypts the content locally in the recipient's browser. The decryption key is carried in the link fragment and is not sent to the Worker.

The app verifies the signed-in SMART session before showing the share link. The Worker uses the SMART bearer token to read the selected Patient resource from the FHIR server and checks that it matches the configured Addie patient. The recipient does not need a SMART account because the QR code contains the share link.

The QR workflow shares the prepared IPS Bundle, including the patient demographics and the available height, weight, HDL, and LDL observations. It can reduce repeated manual entry by allowing a recipient to view or download structured FHIR information rather than asking the patient to re-enter those same details.

**Current sharing behavior and limitation:** the generated demonstration link has no passcode and no expiration. Anyone who obtains the QR code or complete link can access the summary. Treat the QR code as a bearer credential and share it only with the intended recipient. This is not a production sharing service.

### Generate or refresh the SMART Health Link

The workflow is manual-only. Run it when a new link is needed or when the source IPS Bundle has been intentionally updated.

1. Open the repository's [Actions tab](https://github.com/hardincassie8/FHIR1988/actions).
2. Select **Create Addie SMART Health Link**.
3. Select **Run workflow**.
4. Wait for the run to complete successfully. The workflow prepares the IPS Bundle, validates it against FHIR R4 and HL7 IPS 2.0.1, encrypts it, uploads the encrypted files to R2 through the Worker, retrieves the manifest and encrypted content, decrypts them for verification, and saves the complete viewer URL as the Worker secret `SHL_VIEWER_URL`.
5. Open the [patient sign-in page](https://hardincassie8.github.io/FHIR1988/launch.html), select **Browse patients**, and choose Addie Tremblay (DOB March 30, 1992).
6. After the patient record loads, confirm that **Share patient summary** displays the QR code and **Open encrypted IPS viewer** link.
7. Scan the QR code with a phone camera. Confirm that the viewer opens and displays the patient summary. The recipient should not need to sign in or install an app.

The workflow is manual-only. A successful workflow run verifies retrieval and decryption of the SHL content; the final live QR scan should also be demonstrated in the recording.

### Sharing service setup reference

The sharing service consists of the `cloudflare-worker.js` Worker and an R2 bucket binding named `SHL_BUCKET`. The deployed Worker URL is configured in `index.html` and in the workflow. The Worker must be deployed with the code in this repository and have the required R2 binding and secrets configured. Do not replace the Worker URL or change its secrets during a credential recording. If the sharing service is changed, update and redeploy the Worker and then rerun the SHL workflow.

## Synthetic observation example data

The manually triggered **Reload synthetic Addie Tremblay observations** workflow creates or updates and verifies these example measurements in the configured SMART Health IT sandbox:

| Date | Height | Weight | HDL | LDL |
| --- | ---: | ---: | ---: | ---: |
| January 1, 2026 | 165 cm | 72 kg | 35 mg/dL | 145 mg/dL |
| June 1, 2026 | 165 cm | 70 kg | 38 mg/dL | 138 mg/dL |
| December 1, 2026 | 165 cm | 68 kg | 40 mg/dL | 130 mg/dL |

To run it, open **Actions**, choose **Reload synthetic Addie Tremblay observations**, and select **Run workflow**. The workflow resolves Addie by name and date of birth, then creates or updates the twelve observations for that Patient ID and verifies the values and units. It is manual-only; opening the app does not seed data.

## Repository files

| File | Purpose |
| --- | --- |
| `launch.html` | Patient selection and SMART authorization start. |
| `index.html` | SMART callback, patient demographics, Observation retrieval, result tables, and Addie QR display. |
| `shl-viewer.html` | Recipient-facing viewer that retrieves and decrypts the SMART Health Link in the browser. |
| `cloudflare-worker.js` | Verifies the signed-in patient and serves encrypted SHL objects from R2. |
| `scripts/prepare-ips-bundle.mjs` | Normalizes IPS Bundle references and prepares a temporary validation file. |
| `scripts/create-addie-shl.mjs` | Creates, uploads, retrieves, and verifies the encrypted SMART Health Link. |
| `.github/workflows/create-addie-smart-health-link.yml` | Manual workflow for creating or refreshing the SHL. |
| `scripts/seed-addie-observations.sh` | Creates or updates and verifies the example FHIR Observations. |
| `.github/workflows/seed-addie-observations.yml` | Manual workflow for loading the example observations. |
| `README.md` | Project and reviewer instructions. |
| `CREDENTIAL-DEMO-SCRIPT.md` | Suggested narration and on-screen sequence for the credential recording. |

## Technology and architecture

- HTML, CSS, and vanilla JavaScript; no frontend framework or build step.
- SMART on FHIR using `fhirclient` 3.0.1.
- FHIR R4 resources from the SMART Health IT sandbox.
- GitHub Pages for the patient-facing application and viewer.
- GitHub Actions for the manual observation seeding and SHL creation workflows.
- Cloudflare Worker and R2 for protected upload and encrypted SHL storage.
- Browser-side QR generation and AES-GCM decryption.

## Limitations and safe use

- This is an educational demonstration, not a clinical application.
- Only the Patient and selected Observation information described above is displayed.
- Sandbox availability and data may change.
- The QR link has no passcode or expiry, so anyone with the complete link can access the shared summary.
- Use synthetic data only. Never add real patient information, passwords, access tokens, or secrets to this public repository.
- The GitHub Pages site and QR viewer are publicly reachable; access to the shared IPS is controlled by possession of the SMART Health Link, not by recipient sign-in.

## Useful links

- [Live app](https://hardincassie8.github.io/FHIR1988/)
- [Patient sign-in page](https://hardincassie8.github.io/FHIR1988/launch.html)
- [GitHub repository](https://github.com/hardincassie8/FHIR1988)
- [GitHub Actions](https://github.com/hardincassie8/FHIR1988/actions)
- [SMART Health IT sandbox](https://launch.smarthealthit.org/)
- [SMART App Launch specification](https://hl7.org/fhir/smart-app-launch/app-launch.html)
- [FHIR R4 specification](https://hl7.org/fhir/R4/)
