# Fall 2026 Break the Code Credential Demonstration Script

**Target length:** about 7 minutes  
**Recording:** OBS Studio, screen and microphone. A camera is not required.  
**App:** https://hardincassie8.github.io/FHIR1988/launch.html  
**Repository:** https://github.com/hardincassie8/FHIR1988

Use this as a speaking guide. The most important part is to show the actual working app and the actual code while explaining it in your own words. Do not display passwords, access tokens, secret values, or the full SMART Health Link URL in the recording.

---

## 0:00–0:45 | Introduction and purpose

**On screen:** Open the live app's sign-in page.

**Say:**

"Hello. This is my SMART on FHIR patient record application. It is a patient-facing demonstration built with HTML, CSS, and JavaScript. It connects to the SMART Health IT FHIR R4 sandbox.

The purpose is to let a patient authorize access to a health record and review selected information in one place. The app displays patient demographics, vital signs, and selected laboratory results. It also includes a patient-sharing feature that lets the Addie demonstration patient share an encrypted International Patient Summary using a SMART Health Link and QR code.

Compared with the starter app, I added a patient-specific record view, observation searches, date-based tables, mobile-friendly formatting, and the encrypted patient-summary sharing workflow."

## 0:45–1:30 | Demonstrate the working app

**On screen:** Select **Browse patients**. In the patient-browser window, search for and select Addie Tremblay, then submit. Return to the app and wait for the record to load.

**Say:**

"I start from the patient sign-in page and use Browse patients to open the SMART Health IT patient browser. I select the patient record there and submit the selection. The app then starts the SMART standalone authorization process for that patient.

Here is the patient record after sign-in. The top section displays the patient's name, gender, date of birth, and age. The tables show the available height, weight, blood pressure, HDL, and LDL results by date. The dates are columns and the measurements are rows. The values include their units, and the layout can be scrolled on a smaller phone screen when needed."

## 1:30–2:25 | FHIR data retrieval and use

**On screen:** Show the two tables, then open the repository's `index.html` and show the Patient read and Observation search functions.

**Say:**

"The app connects to the SMART Health IT R4 sandbox. It reads the authorized Patient resource using `client.patient.read()`. From that resource, it uses the patient's ID, name, gender, and birth date.

It then searches the Observation resource for that specific patient. The searches use LOINC codes for height, weight, the blood pressure panel and its systolic and diastolic components, HDL, and LDL. Each search includes the patient ID, so it does not mix results from different patients.

The code also follows the next links in FHIR search Bundles. This lets it retrieve additional pages if the server divides the results across multiple responses. The app combines the returned observations and uses their dates, values, and units to build the two result tables."

## 2:25–4:15 | SMART workflow and settings

**On screen:** Open `launch.html`. Show the patient ID being used to build the sandbox issuer and the `FHIR.oauth2.authorize()` configuration. Then open `index.html` and show `FHIR.oauth2.ready()`.

**Say:**

"This app uses a SMART standalone patient launch, not an EHR launch. The patient browser returns the selected patient ID. In launch.html, the app places that ID into the SMART Health IT simulator launch configuration and builds the FHIR server issuer URL, or iss.

The client ID is my_web_app. This is the public identifier for the application. It is not a client secret and it is not an access token.

The requested scopes include launch/patient, openid, and fhirUser, plus patient-level read access for Patient, Observation, AllergyIntolerance, Condition, MedicationRequest, and Immunization. Launch/patient requests the patient context. Openid requests OpenID Connect authentication, and fhirUser requests the FHIR identity of the authenticated user. Patient.read requests access to the Patient resource, and Observation.read requests access to measurements and other observations. AllergyIntolerance.read, Condition.read, MedicationRequest.read, and Immunization.read request access to allergy, condition, medication-request, and immunization records. The server may grant fewer scopes than the app requests. Although several resource scopes are requested, the current interface displays Patient and Observation information only.

The redirect URI is the GitHub Pages index.html page. After authorization, the SMART service sends the browser back to that address. The redirect must match the app configuration.

This line, FHIR.oauth2.authorize(), starts the authorization process. The fhirclient library and SMART server handle the authorization-code and access-token exchange.

When the browser returns, index.html calls FHIR.oauth2.ready(). This restores the authorized SMART client and makes it ready for authorized FHIR requests. The app then reads the Patient resource and requests that patient's observations. The access token is used by the authorized client and is not hard-coded in the public source code."

## 4:15–5:00 | Accurate and understandable information

**On screen:** Show the demographic section and both result tables. If useful, briefly show the code for the empty state and error message.

**Say:**

"I designed the results to be easy to compare. Dates appear across the top, measurements appear down the side, and values include their units. Height and weight are shown as whole numbers.

The app also avoids treating missing information as a negative result. If a demographic field is missing, it displays 'Not recorded.' If there are no matching observations, it displays an empty-state message. If an Observation request fails, it displays an error while keeping the patient information that was already loaded.

The app is not a complete medical record. It does not currently show allergies, conditions, medications, immunizations, or every possible observation. A missing result in this app does not mean the patient does not have that information."

## 5:00–5:40 | Responsible development

**On screen:** Show the README's security section or the GitHub Actions workflow file without opening or displaying secret values.

**Say:**

"This project uses synthetic sandbox data only. Addie Tremblay and the example measurements are demonstration data, not a real patient record.

I protect credentials by keeping them out of the public repository. The SMART access token is obtained through authorization and used by the authorized client. The IPS Bundle, Cloudflare API token, account ID, and upload credential are stored as GitHub Actions secrets. The complete SMART Health Link is stored as a Cloudflare Worker secret. I do not put passwords, access tokens, secret values, or the complete QR link in the source code.

This is an educational project. It is not a production medical record system and should not be used with real patient information."

## 5:40–6:55 | Requirement 6: Kill the Clipboard, SMART Health Link, and QR code

**On screen:** Return to the Addie patient record. Show the **Share patient summary** heading and QR code. Use a phone camera to scan the QR code if possible. Show the recipient-facing viewer and the displayed summary.

**Say:**

"My app also includes the optional patient-facing Kill the Clipboard feature. The Addie demonstration patient can share an International Patient Summary through a SMART Health Link and QR code.

The app only displays this sharing section after the signed-in SMART session has been checked by the Cloudflare Worker and the Worker confirms that the selected patient matches the configured Addie demonstration patient.

The QR code opens the browser-based viewer. The recipient does not need to sign in or install a separate application. The viewer retrieves the SHL manifest and encrypted FHIR content from the Worker and Cloudflare R2. The decryption key is in the link fragment, so the browser uses it to decrypt the content locally. The key is not sent to the Worker.

Here is the recipient view. It displays the patient summary and provides a way to download the FHIR IPS JSON. The summary includes the patient demographics and the available height, weight, HDL, and LDL observations. This can reduce repeated intake questions and manual data entry because the patient can share structured information that is already available.

For this demonstration, the link does not have a passcode or expiration. Anyone who obtains the complete QR code or link can open the summary, so it should only be shared with the intended recipient. This is a demonstration workflow, not a production sharing service."

## 6:55–7:15 | Closing

**On screen:** Show the patient record or repository README.

**Say:**

"To summarize, this app demonstrates a SMART standalone launch, authorized FHIR R4 data retrieval, a patient-friendly results view, and an encrypted IPS sharing workflow using a SMART Health Link and QR code. The source code and launch instructions are available in the public GitHub repository. Thank you."

---

## Before recording

- [ ] Confirm the live app opens from the sign-in URL.
- [ ] Confirm the patient-browser popup works and select the correct Addie Tremblay record.
- [ ] Confirm the demographics and both result tables load.
- [ ] Confirm the QR code appears and the viewer opens.
- [ ] If possible, scan the QR code with a phone camera and show the recipient experience.
- [ ] Show the actual `launch.html` and `index.html` code for SMART authorization and FHIR retrieval.
- [ ] Do not open GitHub Actions secret values or display the full SMART Health Link.
- [ ] Record screen and microphone in OBS Studio. Camera is optional.
- [ ] Aim for 6–8 minutes and keep the entire recording under 10:00.
- [ ] Upload the finished recording to YouTube, set access so reviewers can watch without requesting permission, and test the link in a private/incognito browser window.
- [ ] Submit the live app link, repository link, README, and YouTube recording link.
