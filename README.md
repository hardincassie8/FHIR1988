# SMART on FHIR Patient Record App

A lightweight, patient-facing SMART on FHIR application built with plain HTML, CSS, and JavaScript. It is hosted as a static website on GitHub Pages and connects to the SMART Health IT FHIR R4 sandbox.

The app demonstrates how a patient can authorize access to a FHIR record and view selected information from that record in a simple, readable interface. It is an educational demonstration, not a production electronic health record or a medical decision-making tool.

**Live app:** https://hardincassie8.github.io/FHIR1988/

## What the app does

After a patient signs in through the SMART sandbox, the app:

1. Reads the signed-in patient's demographic information.
2. Retrieves that patient's supported FHIR Observation resources.
3. Displays height, weight, and blood pressure in a date-based table.
4. Displays HDL and LDL laboratory results in a second date-based table.
5. Shows measurements with their units and formats height and weight as whole numbers.
6. Follows FHIR search pagination so results can be collected when the server returns more than one page.

The two result tables use the same three most recent dates represented by the patient's HDL and LDL observations. Measurements are displayed in rows and dates in columns. If a measurement is not available for a date, the app displays a dash.

### Information displayed

| Section | Information | FHIR resource and LOINC codes |
| --- | --- | --- |
| Patient information | Name, gender, birth date, and calculated age | `Patient` |
| Height, Weight, and Vital Signs | Height, weight, and blood pressure | `Observation`: height `8302-2`, weight `29463-7`, blood pressure panel `85354-9`, systolic `8480-6`, diastolic `8462-4` |
| Laboratory Results | HDL and LDL cholesterol | `Observation`: HDL `2085-9`, LDL `13457-7` |

The app reads the patient selected during the SMART authorization process. Observation searches are scoped to that signed-in patient's ID. It does not display a general list of sandbox patients.

## How sign-in works

1. Open the [patient sign-in page](https://hardincassie8.github.io/FHIR1988/launch.html).
2. Select **Browse patients**. This opens the SMART Health IT patient browser in a separate window.
3. Search the available sandbox patients and select the patient you want to use.
4. Submit the selection in the patient browser. The sign-in page uses that patient's ID to start SMART authorization.
5. If your browser blocks the patient browser window, allow popups for the app and try again.
6. The SMART sandbox completes authorization and redirects back to `index.html`.
7. The app restores the authorized connection and reads the selected patient's record and supported observations.

The patient picker is intended to let you search the broader sandbox patient collection instead of relying on the sandbox sign-in dropdown, which only shows a limited set of patients. The app displays the record for the patient you selected; it does not display a list of all patients inside the patient-record page.

The app uses the `fhirclient` JavaScript library from a CDN and the SMART standalone launch flow. The requested read scopes include:

- `patient/Patient.read`
- `patient/Observation.read`
- `patient/AllergyIntolerance.read`
- `patient/Condition.read`
- `patient/MedicationRequest.read`
- `patient/Immunization.read`

The current page displays patient demographics and selected observations. The additional scopes are included in the authorization request for the SMART launch demonstration; they do not mean those additional resource types are currently shown in the interface.

## SMART configuration and authorization explained

The SMART settings below are configured in `launch.html`. In plain language, they tell the SMART server which app is requesting access, which patient sign-in flow to use, what information the app wants permission to read, and where the browser should return after sign-in.

| Setting or function | What it means | How this app uses it |
| --- | --- | --- |
| Launch type | The kind of SMART sign-in being started. | The app uses a standalone patient launch. The patient first chooses a record in the SMART Health IT patient browser, and the app starts authorization for that selected patient. |
| Issuer (`iss`) | The address of the FHIR server that provides the records and SMART authorization service. | `launch.html` builds the SMART Health IT R4 simulator URL and passes it as `iss`. |
| Client ID (`clientId`) | The public identifier for the application. It tells the SMART server which app is requesting access. It is not a password or client secret. | The configured value is `my_web_app`. |
| Scopes (`scope`) | The permissions the app asks the patient to grant. | The app requests `openid`, `fhirUser`, `launch/patient`, and patient-level read access for Patient, Observation, AllergyIntolerance, Condition, MedicationRequest, and Immunization. |
| Redirect URI (`redirectUri`) | The page the SMART server sends the browser back to after authorization. | The app sets this to `index.html`, which resolves to the deployed app's patient-record page. |
| `FHIR.oauth2.authorize()` | Starts authorization and sends the browser to the SMART authorization server. | This runs in `launch.html` with the client ID, scopes, issuer, and redirect URI. |
| `FHIR.oauth2.ready()` | Restores the authorized SMART client after the browser returns to the app. | This runs in `index.html`. The app then reads the signed-in Patient resource and requests that patient's Observation resources. |

### What happens during sign-in

1. The patient opens the sign-in page and selects **Browse patients**.
2. The patient browser opens in a separate window and allows the user to search for and select a sandbox patient.
3. After the selection is submitted, `launch.html` receives the selected patient ID and builds the SMART sandbox issuer URL for that patient.
4. `launch.html` calls `FHIR.oauth2.authorize()` with the issuer, client ID, scopes, and redirect URI.
5. The SMART sandbox completes authorization and redirects the browser to `index.html`.
6. `index.html` calls `FHIR.oauth2.ready()` to restore the authorized client.
7. The app reads the Patient resource and uses that patient's ID to search for the supported Observation codes.
8. The app displays the selected patient's demographics and available results in its two tables.

### Understanding the requested scopes

The current scope request includes read permissions for Patient, Observation, AllergyIntolerance, Condition, MedicationRequest, and Immunization, in addition to the SMART/OIDC launch scopes. The current interface displays Patient demographics and selected Observation data only. A requested permission is not proof that the app currently retrieves or displays that resource type.

## QR-code access and privacy

The QR code is intended to carry a SMART Health Link that includes the decryption key in the URL fragment. The IPS should remain encrypted at rest and should be decrypted only in the recipient's browser after opening the QR link. Do not publish a decrypted IPS JSON file in this public repository.

The GitHub Pages viewer uses a Cloudflare Worker for two tasks: it verifies the signed-in SMART session before returning the QR link to the patient app, and it relays encrypted-content requests to FHIRfly. The complete SHL URL (including its decryption key) is stored only as the Worker secret `SHL_VIEWER_URL`; it is not published in this repository. The Worker validates the SMART bearer token by reading the selected Patient resource from the authorized FHIR server and checking the expected Addie patient identity. The QR recipient does not need to sign in. The recipient's browser reads the decryption key from the QR link fragment and decrypts the JWE locally. Anyone who obtains the QR code or complete link can access this demonstration summary.

Only use synthetic demonstration information in this public repository. Do not publish real patient information.

## Security and privacy

This repository is public, so credentials and private patient information must never be committed to it.

- **No passwords or access tokens in the repository:** The app does not include a patient's password, SMART access token, or other login credentials in its source files. The patient signs in through the SMART Health IT authorization service. The app uses the authorized SMART client to make permitted FHIR requests; it does not ask the patient to put a password or token into the repository.
- **SMART access tokens:** After authorization, the `fhirclient` library manages the authorized session and supplies the access token when the app makes requests to the FHIR server. The token is used for those authorized requests; it must not be copied into source code, README examples, screenshots, or commits.
- **GitHub Actions secrets:** The optional `FHIR_BEARER_TOKEN` used by the observation-seeding workflow and the `FHIRFLY_API_KEY` used by the SMART Health Link workflow are read from GitHub Actions repository secrets. They are passed to workflows as environment variables and are not written into source files. Add them under **Settings → Secrets and variables → Actions** when needed. Never put either value directly in a workflow file or commit it to the repository.
- **Use demonstration data only:** Do not enter, upload, seed, or share real patient information in this public project. The Addie Tremblay record and its observations are synthetic demonstration data.
- **Not a production medical record system:** This app is an educational demonstration. It has no custom backend, production identity management, or production security controls, and it is not designed or approved for storing, sharing, or making clinical decisions from real patient information.

## Synthetic sample observations

This repository includes a manually triggered GitHub Actions workflow for loading example observations for the synthetic Addie Tremblay patient in the configured SMART Health IT sandbox.

The script is designed to create or update these sample results for three dates:

| Date | Height | Weight | HDL | LDL |
| --- | ---: | ---: | ---: | ---: |
| January 1, 2026 | 165 cm | 72 kg | 35 mg/dL | 145 mg/dL |
| June 1, 2026 | 165 cm | 70 kg | 38 mg/dL | 138 mg/dL |
| December 1, 2026 | 165 cm | 68 kg | 40 mg/dL | 130 mg/dL |

These are synthetic demonstration values, not real patient measurements. The script checks for existing observations by patient, code, and date to avoid creating duplicates on repeated runs, and verifies the saved values and units.

To run the workflow:

1. Open the repository's [Actions tab](https://github.com/hardincassie8/FHIR1988/actions).
2. Select **Reload synthetic Addie Tremblay observations**.
3. Choose **Run workflow**.
4. Open the run and confirm the seeding and verification steps succeed.
5. Return to the app's [patient sign-in page](https://hardincassie8.github.io/FHIR1988/launch.html), select **Browse patients**, and choose the same Addie Tremblay record used by the workflow.

The workflow is manual-only. The observations are not added merely by opening the app or publishing the website. The script resolves Addie Tremblay in its configured FHIR simulator endpoint, then creates or updates and verifies the twelve observations for that Patient ID. To see those values in the app, select the matching Addie Tremblay patient record in the patient browser. Selecting a different Addie record or another patient will show that patient's data instead. The seeding workflow was not changed as part of the patient-picker update because its patient lookup and observation verification are already scoped to Addie's resolved Patient ID.

## Patient summary and SMART Health Link

When the signed-in patient matches Addie Tremblay (date of birth March 30, 1992), the patient record page displays a **Share patient summary** section. It includes a QR code and a direct link that open the encrypted IPS in this repository's browser-based SMART Health Link viewer. The IPS document is not published as a public file. It is available to recipients through the encrypted QR link.

The SMART Health Link is created from the existing `ips-addie.json` document. The workflow reads the FHIR document Bundle from the private GitHub Actions secret `IPS_BUNDLE_JSON`. The IPS source is not stored as a public website file. FHIRfly encrypts the Bundle before uploading it to hosted storage. The generated viewer URL is uploaded directly to the Cloudflare Worker secret `SHL_VIEWER_URL`; it is not published to GitHub Pages. The QR code encodes an HTTPS deep link to `shl-viewer.html` on this GitHub Pages site. That page retrieves the encrypted file from FHIRfly and decrypts it locally in the recipient's browser using the key in the URL fragment. The decryption key is not sent to the GitHub Pages server. A recipient can scan the QR code with a phone camera and view the IPS without signing in or installing a separate app. The link uses manifest mode (SHL flag `L`), without a passcode and with no expiration for this demonstration. The viewer sends the manifest `POST` through the Cloudflare Worker, then retrieves the encrypted file through the same relay.

### One-time Cloudflare Worker setup

1. Create a free account at [Cloudflare](https://dash.cloudflare.com/sign-up).
2. In **Workers & Pages**, create and deploy a Worker named exactly `fhir1988-shl-proxy`.
3. Open **Edit code**, replace the starter code with [`cloudflare-worker.js`](./cloudflare-worker.js), and deploy.
4. Copy the Worker URL. In both `index.html` and `shl-viewer.html`, replace `PASTE_YOUR_CLOUDFLARE_WORKER_URL_HERE` with that exact URL (without a trailing slash), then commit the changes.
5. In Cloudflare, open **Workers & Pages → fhir1988-shl-proxy → Settings → Variables and Secrets**. Confirm the Worker can use the secret binding named `SHL_VIEWER_URL`; the GitHub workflow will create/update it automatically.

The Worker accepts requests from this GitHub Pages origin only. Its `/link` endpoint checks the SMART bearer token against the selected FHIR Patient resource and returns the secret link only for Addie Tremblay (DOB 1992-03-30). Its `/proxy` endpoint relays only to `api.fhirfly.io`. It never receives the SHL decryption key during QR viewing.

### One-time FHIRfly setup

1. Create a free FHIRfly account at [fhirfly.io](https://fhirfly.io/).
2. Create an API key in the FHIRfly dashboard. The key is used by the workflow to upload the encrypted IPS to FHIRfly hosted storage.
3. In this GitHub repository, open **Settings → Secrets and variables → Actions**.
4. Select **New repository secret**.
5. Name the secret `FHIRFLY_API_KEY` and paste the API key as its value. Do not put the key in a source file, workflow file, README, or chat message.
6. Add the complete IPS Bundle JSON as the GitHub Actions secret `IPS_BUNDLE_JSON`. You can open the [previously committed IPS JSON](https://raw.githubusercontent.com/hardincassie8/FHIR1988/b7ca69cd5718699e4ad85212e6b10dcb855a7a8b/ips-addie.json), copy the entire JSON document, and paste it as the secret value. The file is about 21 KB, within GitHub's 48 KB secret limit.
7. Create a Cloudflare API token with **Workers Scripts Write** permission for this account. Add it as the GitHub Actions secret `CLOUDFLARE_API_TOKEN`.
8. Add the Cloudflare account ID as the GitHub Actions secret `CLOUDFLARE_ACCOUNT_ID`. Do not share these values in chat or commit them to the repository.

### Generate or refresh the QR code

1. Open the repository's [Actions tab](https://github.com/hardincassie8/FHIR1988/actions).
2. Select **Create Addie SMART Health Link**.
3. Choose **Run workflow**.
4. Wait for the workflow to finish successfully. It reads the private `IPS_BUNDLE_JSON` secret, checks that it is the expected Addie Tremblay document, encrypts it, uploads it to FHIRfly hosted storage, retrieves the manifest with a `POST`, downloads the encrypted JWE, decrypts it server-side for verification, and confirms it is a FHIR document Bundle. It then sends the complete viewer link directly to Cloudflare as the `SHL_VIEWER_URL` Worker secret. The link is never committed to the public repository. Sign in to the app and select the matching Addie Tremblay record. The app verifies the authorized SMART session with the Worker, then shows the encrypted QR code and an **Open encrypted IPS viewer** link.

The workflow is manual-only. Run it again if you intentionally need to create a replacement link. Each successful run creates a new SHL; older links may remain active until revoked or otherwise removed through FHIRfly.

### Sharing and privacy

The complete viewer URL and QR code contain the decryption key. The complete URL is stored in the Cloudflare Worker secret `SHL_VIEWER_URL`; it is not stored in a public GitHub file. The signed-in app requests it only after the Worker verifies the SMART bearer token and Addie patient identity. Anyone who obtains the QR code or complete viewer URL can open and decrypt this demonstration IPS. FHIRfly stores the encrypted content, not the decryption key. Do not publish decrypted IPS JSON or real patient information. Only use this public sharing setup with the project's synthetic demonstration data.

The custom viewer reads the SMART Health Link payload from the URL fragment and performs AES-256-GCM decryption locally in the browser. The decryption key is never sent to Cloudflare, FHIRfly, or GitHub Pages.

Other versions of the summary:


## Repository files

| File or folder | Purpose |
| --- | --- |
| `index.html` | Main patient record page. Completes the SMART authorization callback, reads the patient, retrieves observations, renders the result tables, and shows the Addie SMART Health Link QR code. |
| `launch.html` | Starts the SMART standalone patient sign-in and authorization flow. |

| `scripts/store-shl-cloudflare.mjs` | Sends the generated SHL URL directly to Cloudflare as a Worker secret without logging or committing the URL. |
| `scripts/create-addie-shl.mjs` | Reads the private IPS Bundle secret, creates an encrypted FHIRfly SMART Health Link, and verifies manifest retrieval, content download, decryption, and the FHIR document Bundle. |
| `.github/workflows/create-addie-smart-health-link.yml` | Manual workflow that creates the Addie SMART Health Link and stores it as a Cloudflare Worker secret. |
| `health.html` | Simple static-hosting check to confirm that GitHub Pages is serving the repository. |
| `scripts/seed-addie-observations.sh` | Creates or updates the synthetic height, weight, HDL, and LDL observations and verifies the results. |
| `.github/workflows/seed-addie-observations.yml` | Manually triggered GitHub Actions workflow that runs the synthetic observation seeding script. |
| `.nojekyll` | Tells GitHub Pages to serve the repository files without Jekyll processing. |
| `README.md` | Project overview, app behavior, setup, and usage instructions. |

## Technology and architecture

- **Frontend:** HTML, CSS, and vanilla JavaScript.
- **UI design:** Consistent typography, soft blue and green colors, accessible contrast, and responsive layouts for desktop and mobile devices.
- **FHIR integration:** SMART on FHIR using the `fhirclient` JavaScript library.
- **FHIR version:** R4.
- **Hosting:** GitHub Pages.
- **Automation:** GitHub Actions for the optional synthetic observation seeding workflow.
- **Backend:** The patient app remains a static client-side application with no custom server or database. A manual GitHub Actions workflow uses the FHIRfly SDK server-side to create the encrypted SMART Health Link.

## Run the app locally

Because this is a static application, there is no package installation or build step. You can preview the files with a local static web server, but the SMART redirect URI and OAuth configuration must match the URL where the app is hosted. The published GitHub Pages URL is already used by this project.

## Publish with GitHub Pages

1. Keep the application files at the root of the repository and push changes to the `main` branch.
2. In GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the `/(root)` folder, then save.
5. Wait for GitHub Pages to finish deploying.
6. Open the [live app](https://hardincassie8.github.io/FHIR1988/) or the [sign-in page](https://hardincassie8.github.io/FHIR1988/launch.html).

### Useful links

| Resource | Link |
| --- | --- |
| Live patient app | https://hardincassie8.github.io/FHIR1988/ |
| Patient sign-in | https://hardincassie8.github.io/FHIR1988/launch.html |
| Static health check | https://hardincassie8.github.io/FHIR1988/health.html |
| GitHub repository | https://github.com/hardincassie8/FHIR1988 |
| GitHub Actions | https://github.com/hardincassie8/FHIR1988/actions |
| SMART Health IT sandbox | https://launch.smarthealthit.org/ |
| SMART App Launch specification | https://hl7.org/fhir/smart-app-launch/app-launch.html |
| FHIR R4 specification | https://hl7.org/fhir/R4/ |

## Important limitations

- This project is a learning and demonstration application. It is not intended for clinical use.
- The app depends on the SMART Health IT sandbox and its availability, test data, and authorization behavior.
- The app displays only the patient information and observation types described above; it is not a complete medical record viewer.
- The application has no custom backend or database. It reads data from the authorized FHIR server in the browser.
- Synthetic sample values are for demonstration only and should not be interpreted as actual health information.
- Do not use real patient information or credentials in this public demonstration repository.
