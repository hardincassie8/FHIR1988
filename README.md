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
2. The app redirects to the SMART Health IT R4 sandbox.
3. Select or sign in as a synthetic patient in the sandbox.
4. After authorization, the sandbox redirects back to the app.
5. The app uses the SMART authorization session to read the patient record and request observations.

The app uses the `fhirclient` JavaScript library from a CDN and the SMART standalone launch flow. The requested read scopes include:

- `patient/Patient.read`
- `patient/Observation.read`
- `patient/AllergyIntolerance.read`
- `patient/Condition.read`
- `patient/MedicationRequest.read`
- `patient/Immunization.read`

The current page displays patient demographics and selected observations. The additional scopes are included in the authorization request for the SMART launch demonstration; they do not mean those additional resource types are currently shown in the interface.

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

The workflow is manual-only. The observations are not added merely by opening the app or publishing the website. They must be written successfully to the configured FHIR sandbox before the app can retrieve them. The workflow targets the configured SMART Health IT simulator endpoint; make sure the patient you select in the app is the same synthetic sandbox patient if you want to see these sample observations.

## Repository files

| File or folder | Purpose |
| --- | --- |
| `index.html` | Main patient record page. Completes the SMART authorization callback, reads the patient, retrieves observations, and renders the result tables. |
| `launch.html` | Starts the SMART standalone patient sign-in and authorization flow. |
| `health.html` | Simple static-hosting check to confirm that GitHub Pages is serving the repository. |
| `scripts/seed-addie-observations.sh` | Creates or updates the synthetic height, weight, HDL, and LDL observations and verifies the results. |
| `.github/workflows/seed-addie-observations.yml` | Manually triggered GitHub Actions workflow that runs the synthetic observation seeding script. |
| `.nojekyll` | Tells GitHub Pages to serve the repository files without Jekyll processing. |
| `README.md` | Project overview, app behavior, setup, and usage instructions. |

## Technology and architecture

- **Frontend:** HTML, CSS, and vanilla JavaScript.
- **FHIR integration:** SMART on FHIR using the `fhirclient` JavaScript library.
- **FHIR version:** R4.
- **Hosting:** GitHub Pages.
- **Automation:** GitHub Actions for the optional synthetic observation seeding workflow.
- **Backend:** None. The app is a static client-side application; it does not introduce a custom server or database.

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
