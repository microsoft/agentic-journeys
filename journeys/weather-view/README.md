# WeatherView - Five-Day Forecast on Azure

> ✨ **Turn a small product plan into a polished, accessible weather app and ship it globally using Azure Static Web Apps.**

<p align="center">
  <img src="./images/weather-view-hero.webp" alt="WeatherView five-day forecast running on Azure Static Web Apps" width="800" />
</p>

You'll build WeatherView from a shared spec using vanilla HTML, CSS, and JavaScript. GitHub Copilot will help you turn the plan into a responsive five-day forecast, test the behaviors that matter, generate Bicep, and deploy the finished site to Azure Static Web Apps with `azd`.

## Learning Objectives

- Turn a product plan into small, reviewable prompts
- Use Copilot CLI plan mode, `@` file mentions, `/diff`, and `/rewind`
- Build modular browser code around the live Open-Meteo APIs
- Review generated UI code for accessibility, resilience, and performance
- Write repeatable tests that prove the app works, not only that it builds
- Generate and validate Bicep with the Azure Skills plugin
- Deploy with `azd up`, verify in a browser, and remove only the resources this journey created

> 💰 **Estimated Cost**: **$0/month for the Azure Static Web Apps Free tier within its quotas**. Complete [Cleanup](#cleanup) the same day anyway so the journey leaves no resources behind.

## Prerequisites

This journey supports Windows PowerShell, Command Prompt, Mac, and Linux.

| Host tool | Requirement | Purpose | Validation |
|---|---|---|---|
| [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) | Required | Authenticate, inspect the selected subscription, and register the Static Web Apps provider | `az version` |
| [Azure Developer CLI (`azd`)](https://learn.microsoft.com/azure/developer/azure-developer-cli/install-azd) 1.28.0 or later | Required | Provision, deploy, and remove the application | `azd version` |
| [Node.js](https://nodejs.org/en/download) LTS or later | Required | Run the local server, tests, verifier, and browser tooling | `node --version` |
| [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/cli-getting-started) | Required for the documented CLI path | Run the coding agent and Azure Skills plugin | `copilot --version` |
| Git | Required | Create the isolated application workspace and inspect changes | `git --version` |

**Before you start:**

1. Run each command in the Validation column, and install anything that fails. The [cross-platform installation guide](../../docs/tool-installation.md) has Windows, Mac, and Linux options.
2. Confirm that `az account show --output table` shows the subscription you intend to use.
3. Run `azd config set auth.useAzCliAuth true`, so `azd` reuses your Azure CLI sign-in.
4. Inside `copilot`, install the Azure Skills plugin once: `/plugin marketplace add microsoft/azure-skills`, then `/plugin install azure@azure-skills`. Use only this marketplace and plugin name.

### In the Copilot app

Every prompt in this guide also works in the [GitHub Copilot app](https://github.com/features/ai/github-app). Use this table to find each feature:

| Step | In the Copilot app |
| --- | --- |
| Open the workspace | After Phase 1 Step 1 creates `weather-view-workspace`, select **+** next to **Projects**, select **Open folder**, and choose `weather-view-workspace`. Start a session with **Current checkout**. |
| Accept the repository configuration | When the app asks, review and accept `.github/github-app.yml`. It tells the agent to work in `journeys/weather-view`, installs dependencies when a session starts, and adds a **Run WeatherView** script. |
| Install the Azure plugin | Open **Customize** → **Plugins**, add the `microsoft/azure-skills` marketplace with **Manage marketplaces**, then install `azure`. |
| Plan mode and `/diff` | Select **Plan** in the mode menu. Review uncommitted changes in the **Changes** tab. |
| Run and check the app | Run the **Run WeatherView** script. The app opens the local URL in its browser. Ask the agent to use the browser to check keyboard focus and phone width, then check the result yourself. |
| Shell commands | Use the **Terminal** tab. |

For another agentic coding tool, run: **"Copy or adapt this repository's `.github/skills` into your supported skills or instructions location, preserving their behavior and reporting anything unsupported."**

### Acceptance criteria

You are done when:

- [ ] **Local app:** The app meets "Product Experience," "Application States and Resilience," and "Accessibility and Performance" in [`PLAN.md`](./PLAN.md#product-experience). The unit tests, browser tests, and local verifier pass.
- [ ] **Azure deployment:** The checked-in verifier and the deployed browser check pass against `WEB_URL`, with no required resource failures.
- [ ] **Screenshot:** You capture a full-page screenshot of the deployed app.
- [ ] **Cleanup:** [Cleanup](#cleanup) removes the exact resource group created by this run.

The [Verification Checklist](#verification-checklist) lists each check in order.

---

## Architecture

```mermaid
graph LR
    USER["Browser<br/>Location · City Search · Theme · Units"]

    subgraph RG["Azure Resource Group"]
        SWA["Azure Static Web Apps<br/>Free tier<br/>HTML · CSS · JavaScript"]
    end

    GEO["Open-Meteo Geocoding API<br/>City → coordinates"]
    FORECAST["Open-Meteo Forecast API<br/>Five daily forecasts"]
    STORAGE["Browser Storage<br/>Preferences · Last location · Cache"]

    USER -->|HTTPS| SWA
    SWA -->|static assets| USER
    USER -->|city query| GEO
    USER -->|coordinates + unit| FORECAST
    USER <--> STORAGE

    style RG fill:#e8f4fd,stroke:#0078D4
    style SWA fill:#fff,stroke:#0078D4
    style USER fill:#f5f5f5,stroke:#333
    style GEO fill:#fff,stroke:#50e6ff
    style FORECAST fill:#fff,stroke:#50e6ff
    style STORAGE fill:#fff,stroke:#777
```

**Deployment components and external services:** Azure Static Web Apps Free tier hosts the site. The Open-Meteo Forecast and Geocoding APIs supply weather data and city lookup without an API key. Browser geolocation and storage supply the first location and keep user preferences.

No backend, database, container, deployment token, paid weather API, or local Docker installation is required.

---

## The Spec

WeatherView is driven by [`PLAN.md`](./PLAN.md) which defines the browser flow, city search, error states, tests, and Azure deployment contract.

Open the spec before you begin. GitHub Copilot will use its exact section names throughout the journey. Its [Project Structure](./PLAN.md#project-structure) section lists every file. The core browser modules are `index.html` (app shell), `styles.css` (layout and themes), `weather-api.js` (API calls and validation), `weather-maps.js` (weather codes), and `app.js` (state and rendering).

---

## The Journey

<p align="center">
  <img src="./images/weather-view-at-a-glance.webp" alt="WeatherView at a glance: 1 read the plan, 2 build the shell, 3 add live weather, 4 test and verify, 5 deploy to Azure" width="800" />
</p>

WeatherView is built in three phases: build the product experience, test and harden it, then deploy it to Azure Static Web Apps.

**How this journey works:** Ask GitHub Copilot for one bounded change. Check the result against `PLAN.md`, run it yourself, and fix only the gaps you see. The loop is: generate → inspect → test → refine.

**What AI model should I choose?** Use a capable frontier model for architecture, reviews, infrastructure, and hard debugging. A smaller model is often enough for focused tests and narrow fixes. If a model keeps missing requirements, switch with `/model` instead of making the prompt longer. Check your usage with `/usage`.

**Keep the session lean.** Every prompt sends the whole conversation again, so a long session costs more. `PLAN.md` holds the context that matters. At the start of each phase, run `/compact` to summarize the conversation, or `/new` to start fresh.

<details>
<summary><strong>When something fails</strong></summary>

AI code generation isn't deterministic, so expect an occasional failure. Stay in the same Copilot session, remove tokens, cookies, subscription IDs, and `.azure` values from the output, and use this prompt:

```text
The following command failed during <journey phase> on <OS and shell>:

<exact command>

Relevant error output:

<redacted error output>

Inspect the relevant application or Azure state, explain the root cause,
make the smallest safe fix, rerun the failed step, and run the applicable
verifier. Don't change the checked-in verifier. Record the issue and
resolution in issues.md. Do not print secrets.
```

After the fix, run `git diff -- :/.github/scripts`. It must print nothing: a fix that edits the checked-in verifier hides the problem instead of solving it. If the fix doesn't hold, ask again, and don't accept "contact support" until the agent has narrowed the failure to one resource or setting.

If the journey itself looks wrong, not just your run of it, [report a journey problem](https://github.com/microsoft/agentic-journeys/issues/new?template=journey-failure.yml).

</details>

### Phase 1: Build the Weather Experience

<p align="center">
  <img src="./images/weather-view-build.webp" alt="Building WeatherView from the shared specification" width="800" />
</p>

#### Step 1: Create an isolated workspace

Build the app in its own workspace, so it becomes its own Git repository and this one stays untouched. Copying files needs no judgment, so a script does it. From the journeys repository root, run:

```text
node .github/scripts/create-workspace.mjs weather-view
```

It copies the journey, agents, skills, scripts, and docs into `../weather-view-workspace`, adds a `.gitignore` that keeps secrets and generated files out, and commits everything on `main`. Then start Copilot in the new workspace:

```text
cd ../weather-view-workspace/journeys/weather-view
copilot
```

#### Step 2: Plan, then scaffold the accessible app shell

> **Default stack:** vanilla HTML5 + CSS + modern JavaScript ES modules. Do not substitute a framework or UI library.

Have Copilot plan before it writes anything. Press **Shift+Tab** until the mode indicator shows **plan**, then attach the spec with an `@` mention:

```
> @PLAN.md Plan how you'll build the WeatherView app shell described in
  "Choose Your Stack," "Project Structure," "Product Experience," and
  "Accessibility and Performance." List each file you'll create and what it
  will contain. Don't write any code yet.
```

Read the plan. If it adds a framework, a backend, a build tool, or files `PLAN.md` doesn't ask for, say so now, while changing course costs one sentence. When it looks right, press **Shift+Tab** to leave plan mode and build it:

```
> Build the app shell you just planned: create index.html, styles.css,
  package.json, app.js, weather-api.js, and weather-maps.js as PLAN.md
  specifies. For this step, build the semantic app shell and responsive
  visual system only:
  - header/navigation with branded title
  - labeled city search
  - Celsius/Fahrenheit control
  - light/dark theme control
  - aria-live status region
  - resolved-location heading area
  - forecast-grid container with five realistic placeholder cards
  - responsive design tokens, visible focus, reduced-motion support, and both
    themes
  Do not call external APIs yet. Add a local start script that accepts a
  configurable port and does not require a global package. Log issues to
  issues.md.
```

**🔍 Inspect what was generated:**

- Does the page use semantic landmarks and one clear heading hierarchy?
- Does every control have a visible label or clear accessible name?
- Can you reach every control with Tab and see where focus is?
- At phone width, does the layout reflow without horizontal scrolling?

Start the app with the command in the generated `package.json`. Open it in a browser, resize it to phone width, and make one pass through the controls using only the keyboard.

Then run `/diff` to see every file this step created or changed. After each build step, use `/diff` to check what the agent did before you build on it.

**💡 What you're learning:** Building the shell first keeps visual and accessibility decisions easy to review. If API code and UI arrive in one large change, it is harder to tell where a failure comes from.

#### Step 3: Add weather data, geolocation, and city search

```
> Read "Primary User Flow," "City Search," "Weather Data," "Weather Code
  Mapping," "Caching," and "Application States and Resilience" in PLAN.md.
  Implement the real WeatherView behavior in weather-api.js, weather-maps.js,
  and app.js:
  - browser geolocation with a bounded wait and Seattle fallback
  - Open-Meteo city geocoding and five-day forecast requests
  - strict payload validation and normalized day objects
  - WMO code labels/icons with an unknown-code fallback
  - exactly five forecast cards in one DOM update
  - source-unit refetch for Celsius/Fahrenheit
  - persisted theme, unit, and last successful location
  - a ten-minute location+unit cache
  - explicit loading, no-result, malformed-data, network-error, and retry states
  Keep the previous successful forecast visible when a city search or refresh
  fails. Do not introduce a framework, API key, backend, or image dependency.
  Log issues to issues.md.
```

**🔍 Inspect the API and state code:** [`PLAN.md` "Weather Data"](./PLAN.md#weather-data) and "City Search" list every rule, such as `URLSearchParams`, five aligned values, and no request for an empty search. Check these first:

1. If geolocation is denied, does the status explain the Seattle fallback without showing an error?
2. Does changing units call Open-Meteo with a different `temperature_unit` instead of converting old values?
3. Does a failed request keep the last good forecast visible?
4. Can an unknown weather code render safely?
5. Does a forecast date stay the same calendar day in `America/Phoenix`, or does midnight parsing shift it back?

Run the app and test it yourself. Search for your city, change units, change themes, and reload. Then block geolocation in browser permissions and reload again.

<p align="center">
  <img src="./images/normalization-boundary.webp" alt="The normalization boundary: the Open-Meteo response holds parallel arrays for time, weather code, max, and min. Validation requires five aligned values, then produces five day objects that render as five cards. Invalid data shows a safe error and keeps the last forecast." width="800" />
</p>

**💡 What you're learning:** External API code needs a normalization boundary. The rest of the UI should consume one stable model rather than know that Open-Meteo returns parallel arrays.

#### 🧪 Try it yourself: Undo a change with `/rewind`

Agents make changes you won't always want to keep. Ask for one on purpose:

```
> Replace the five forecast cards with a single horizontal carousel that
  shows one day at a time. This is a throwaway experiment that I'll undo, so
  don't change PLAN.md and don't ask me questions; just make the change.
```

Without that last sentence, a good agent sees that `PLAN.md` requires five visible cards and asks before it changes anything. Run `/diff` to see what it touched. Then undo it:

1. Run `/rewind` and pick that turn.
2. Choose **Conversation + files**. (The default, **Conversation only**, leaves your files as they are.)
3. Review the list of files it will restore, and press **Enter**.

Reload the page and confirm the five cards are back. Because you can undo a turn, it costs little to try an idea and throw it away.

---

### Phase 2: Test, Verify, and Refine

<p align="center">
  <img src="./images/weather-view-verify.webp" alt="Testing WeatherView accessibility, resilience, and forecast behavior on a mobile viewport" width="360" />
</p>

#### Step 1: Generate targeted tests

```
> Read "Local Tooling and Tests" in PLAN.md. Add tests for every listed
  behavior. Use Node's built-in test runner for pure module tests when
  practical. Add Playwright as a pinned development dependency for browser
  behavior and use its bundled Chromium, not a branded Chrome channel.
  Browser tests must mock geolocation and Open-Meteo responses deterministically
  for success, no-result, malformed-payload, and network-failure cases. They
  must assert exactly five cards, city search, unit refetch, preference
  persistence, retry behavior, accessible names, and visible keyboard focus.
  Add test and test:e2e package scripts and tell me the exact one-time Chromium
  install command. Do not weaken application behavior to make tests pass.
```

Run the generated tests yourself. If Playwright's Chromium isn't installed yet, run the install command the agent gave you. Skip the `--with-deps` flag: it installs system packages and needs administrator rights, which this journey doesn't require.

**🔍 Inspect the tests:** [`PLAN.md` "Local Tooling and Tests"](./PLAN.md#local-tooling-and-tests) lists every behavior the tests must cover. Spot-check three of them:

- Do API unit tests fail on arrays with four or six values, not only on missing objects?
- Do browser tests mock geolocation, so they don't depend on your location?
- Do error tests prove the previous successful cards remain visible?

Also check that tests wait for visible UI state instead of fixed sleeps.

#### Step 2: Generate the local verification script before running it

Have Copilot write the verifier before you run it, so you've read every script you execute.

```
> Create scripts/verify-app.mjs in this journey directory as specified in
  "Local Tooling and Tests" in PLAN.md. It must work on Windows, Mac, and Linux
  with Node.js LTS or later. It must:
  1. accept --base-url and default to the documented local URL
  2. request index.html, styles.css, app.js, weather-api.js, and weather-maps.js
  3. fail on any non-2xx response or missing required app-shell marker
  4. call Open-Meteo for Seattle with all required daily fields,
     forecast_days=5, timezone=auto, and temperature_unit=celsius
  5. validate exactly five aligned forecast days
  6. print a short PASS summary and exit 0, or print the exact failed assertion
     and exit nonzero
  Use fetch and Node standard-library APIs only. Do not start, stop, or kill an
  unrelated process. Add an npm verify script and tell me how to start the app
  in one terminal and run the verifier in another. Then show me the created
  file before running it.
```

Start the local server using the generated project command. In a second terminal, run:

```text
node scripts/verify-app.mjs --base-url http://localhost:<your-port>
```

The script must print a PASS summary. Stop only the local server you started for this test.

**💡 What you're learning:** Verification scripts are executable acceptance criteria. Creating one before deployment gives you a repeatable contract that can later target the live URL.

#### Step 3: Run a focused quality review

```
> /review Review the completed WeatherView implementation against PLAN.md.
  Skip the "Azure Deployment" section; Phase 3 builds it. Focus on
  correctness, accessibility, resilience, performance, browser security, and
  test gaps. Identify missing or incorrectly implemented requirements with
  file and line evidence. Do not suggest a framework rewrite.
```

Read the findings before you fix anything. Then have the agent fix the ones that matter:

```
> Fix the high-confidence correctness, accessibility, security, and
  reliability findings from that review. Add a test for each fix, then rerun
  the unit tests, browser tests, and scripts/verify-app.mjs.
```

> **💡 Get another perspective:** Use `/rubber-duck` with the same bounded review question against another model. Act only on specific, reproducible findings tied to `PLAN.md`.

#### 🧪 Try it yourself: Inject a malformed response

Use the Playwright network mock to return five dates but only four maximum temperatures. Confirm that WeatherView shows the user-safe error, keeps previous forecast cards when available, and offers a keyboard-accessible Retry action. Ask GitHub Copilot to explain why rendering partial parallel arrays is unsafe.

---

### Phase 3: Deploy to Azure Static Web Apps

<p align="center">
  <img src="./images/weather-view-azure.webp" alt="WeatherView deployed to Azure Static Web Apps with Bicep and azd" width="800" />
</p>

#### Step 1: Generate Bicep and azd configuration with Azure Skills

Azure Skills gives Copilot current Bicep schemas, deployment planning, and validation that the base model may not have. Confirm this session can use it:

```
> Confirm whether the Azure Skills plugin is available in this session. List
  the Azure skills or MCP tools you can use for Bicep schema lookup,
  infrastructure guidance, deployment planning, validation, and deployment.
  Do not create files or Azure resources yet. If the plugin is unavailable,
  stop and tell me to install azure@azure-skills.
```

The next prompt is short on purpose. The full deployment contract is in [`PLAN.md` "Azure Deployment"](./PLAN.md#azure-deployment), and Azure Skills supplies current schemas.

```
> Read the "Azure Deployment" section in PLAN.md. Use the installed Azure
  Skills plugin, including current Bicep schema and azd infrastructure
  guidance, to create everything that section specifies for the WeatherView
  deployment: the Bicep in infra/, main.parameters.json, azure.yaml,
  scripts/build-static.mjs with its npm build script, and
  staticwebapp.config.json. Follow the section's "Bicep Requirements,"
  "azure.yaml," and "Static Web Apps Configuration" contracts exactly, and do
  not create anything the section prohibits. Log real generation or
  validation issues to issues.md.
```

If GitHub Copilot asks questions, accept answers consistent with `PLAN.md`: Static Web Apps Free, default/fallback Static Web Apps location `eastus2`, and no backend.

#### Step 2: Let GitHub Copilot prepare the azd environment

Let the agent prepare the environment instead of copying values through a chain of `az` commands:

```
> Prepare this WeatherView azd environment for deployment. Do not run azd up
  and do not create application resources.
  1. Confirm Azure CLI and azd authentication are healthy and identify the
     selected subscription by name.
  2. Confirm the Microsoft.Web provider is Registered; register only that
     provider if necessary and wait for registration to complete.
  3. Read the current subscription ID and set AZURE_SUBSCRIPTION_ID in the
     selected azd environment as a literal value. Do not use shell command
     substitution.
  4. Set AZURE_LOCATION to eastus2 unless this environment already has a
     supported intentional choice.
  5. Use Azure Skills deployment planning to check the final plan.
  Stop and report any missing authentication or permission instead of guessing.
  Do not print tokens or secrets. At the end, show the subscription name and
  the names of environment keys set, but redact the subscription ID.
```

`Microsoft.Web` is the only provider this journey needs; don't let the agent register others.

#### Step 3: Perform a read-only pre-deployment review

```
> Use Azure Skills to perform a read-only pre-deployment review of WeatherView.
  Do not modify files and do not create Azure resources. Check every
  requirement in PLAN.md's "Azure Deployment" section, including "Bicep
  Requirements," "azure.yaml," "Static Web Apps Configuration," and every
  prohibition it states, and confirm that tests and local verification still
  pass. Skip checks that need a live deployment; Step 5 runs them. Run Azure
  Skills validation plus any existing read-only azd/Bicep validation that does
  not create resources, including azd provision --preview. Return:
  1. PRE-DEPLOYMENT STATUS: READY or NOT READY
  2. a table with PASS or FAIL plus file/line evidence for every requirement
  3. each blocking issue and its smallest exact fix
  Do not report READY while a required check is unresolved.
```

If the status is `NOT READY`, ask GitHub Copilot to fix only the failed checks, then rerun the same read-only review.

**💡 What you're learning:** A deployment can be valid and still target the wrong resource. The `azd-service-name: web` tag links the Bicep resource to the `web` service in `azure.yaml`. Neither prompt lists the requirements, because `PLAN.md` is the contract. When you find a new deployment gotcha, add it to the plan, not to a longer prompt.

#### Step 4: Run the deployment yourself

Run the one command that matters from `journeys/weather-view`:

```text
azd up
```

The agent already prepared the environment, so `azd` shouldn't ask questions. Wait until provisioning and the `web` deployment both succeed.

> ⏳ **While you wait:** Open `infra/main.bicep` and trace the environment name from azd parameter to resource-group name, Static Web App name, service tag, and `WEB_URL` output. Ask GitHub Copilot: *"Explain how azd finds the Static Web App resource and deploys this project without a deployment token or GitHub Actions workflow."*

If `azd up` fails, use the "When something fails" prompt in the same session, so the agent diagnoses the current files and deployment state with Azure Skills.

#### Step 5: Verify the live deployment

Run the checked-in verifier from `journeys/weather-view`:

```text
node ../../.github/scripts/verify-weather-view.mjs
```

It must print:

```text
PASS: WeatherView assets and five-day Open-Meteo contract verified
```

It reads `WEB_URL` through `azd`, checks the deployed page, modules, and security markers, and fails unless Open-Meteo returns exactly five aligned days for Seattle.

Now ask GitHub Copilot to create and run deployed browser acceptance before you rely on a screenshot:

```
> Create scripts/verify-deployed-browser.mjs for WeatherView using the pinned
  project-local Playwright dependency and bundled Chromium. Read WEB_URL with
  azd using an argument array. In a fresh browser context:
  - deny geolocation so the Seattle fallback is deterministic
  - open WEB_URL and require exactly five forecast cards
  - search for Phoenix and require the visible location to change while five
    cards remain
  - switch to Fahrenheit and require °F, reload, and require it to persist
  - switch theme, reload, and require the selected theme to persist
  - verify the controls have accessible names and a keyboard focus indicator
  - record console errors and failed document, script, stylesheet, fetch, XHR,
    and image requests; fail on any required-resource failure
  - save a full-page screenshot to artifacts/weather-view-azure.png
  Exit nonzero on any failed assertion. Do not use fixed delays when an
  observable UI state is available. Then run the script and show its PASS
  summary plus screenshot path.
```

Open the value returned by this command in your own browser:

```text
azd env get-value WEB_URL
```

Complete one human pass:

1. Confirm five readable cards at desktop and narrow mobile widths.
2. Search for a city near you.
3. Switch units and reload.
4. Switch themes and reload.
5. Navigate every control with the keyboard.
6. In browser developer tools, confirm there are no console errors and forecast/geocoding requests go directly to Open-Meteo over HTTPS.

#### 🧪 Try it yourself: Add a compact forecast mode

```
> Add an accessible compact/comfortable density control to WeatherView. Persist
  the choice, preserve the existing responsive layout and focus behavior, and
  add a Playwright test that reloads the page and proves the preference remains.
```

Run all tests and both deployed verifiers again before accepting the change.

---

<details>
<summary><strong>How Agentic AI is Used</strong></summary>

## How Agentic AI is Used

<p align="center">
  <img src="./images/weather-view-agentic-workflow.webp" alt="WeatherView agentic workflow: generate, inspect, test, refine, and deploy" width="800" />
</p>

This journey uses agentic AI in several distinct roles:

| Layer | Use Case | What It Demonstrates |
|---|---|---|
| **Planning** | `PLAN.md` turns product intent into implementation contracts | One spec can serve many focused prompts |
| **Code and test generation** | GitHub Copilot builds the shell, API boundary, state, tests, and verifiers in steps | Small steps are easier to inspect, and verification should run as code |
| **Code review** | You check generated UI against accessibility and resilience requirements | Working code can still miss product requirements |
| **Azure Skills and infrastructure** | The plugin supplies current Bicep schemas, planning, and validation for the Static Web Apps Bicep | Service tags and outputs connect the Bicep to azd |
| **Debugging** | GitHub Copilot uses exact failures and Azure context to make small fixes | An agent helps most when evidence and scope are clear |

</details>

---

## Cost Breakdown

| Resource | SKU | Monthly cost if left running |
|---|---|---|
| Azure Static Web Apps | Free | $0 within Free-tier quotas |
| Open-Meteo APIs | Free public API | $0, subject to fair-use limits |
| **Total** | | **$0 within documented quotas** |

This journey is free under normal lab usage. Cleanup still matters: it proves the deployment is repeatable and keeps forgotten resources from piling up.

---

## Troubleshooting

Each entry gives the cause and the first safe fix. If the fix doesn't work, use the "When something fails" prompt in [The Journey](#the-journey).

### The page loads but no forecast cards appear

**Cause:** An Open-Meteo request failed, the Content Security Policy blocks it, or validation correctly rejected an unexpected response.

**Fix:** Save the exact console and network error from browser developer tools. Ask GitHub Copilot to compare `staticwebapp.config.json`, `weather-api.js`, and the response with `PLAN.md`. Do not remove the whole Content Security Policy. Allow only the required Open-Meteo HTTPS origins.

### City search reports no result

**Cause:** The geocoding API found no match, or the search input was empty.

**Fix:** Try a more specific city, such as `Phoenix, Arizona`. The app must keep the previous forecast visible, show the inline no-result message, and make no request for empty input.

### Fahrenheit changes but reverts after reload

**Cause:** The unit is not saved as `weather-view-unit`, or startup code overwrites it before reading it.

**Fix:** Inspect storage in browser developer tools. Ask GitHub Copilot to trace initialization and add a reload regression test. Do not convert cached Celsius values. Refetch in Fahrenheit.

### `azd up` cannot find the deployment target

**Cause:** The Static Web App is missing the `azd-service-name: web` tag, the `azure.yaml` service key differs, or the Bicep did not deploy.

**Fix:** Rerun the Phase 3 read-only review. The `web` key in `azure.yaml` and the `azd-service-name` tag must match exactly.

If the tag is already there (`az staticwebapp list --resource-group <resource-group> --query "[].tags"`), azd looked the app up seconds after creating it, before Azure indexed its tags. Wait a minute, then run `azd deploy` to publish again. If it reports the same error, wait another minute and retry.

### `azd up` says the service source and output folder cannot both be the root

**Cause:** Azure Static Web Apps does not allow `project: .` to also be the publish output folder.

**Fix:** Follow [`PLAN.md` "azure.yaml"](./PLAN.md#azureyaml): add `scripts/build-static.mjs` and an npm `build` script, and set `dist: dist`. Run the build, check that `dist/` holds only the site files, and rerun `azd up`. Do not move the journey or publish tests and infrastructure.

### Static Web Apps is unavailable in the selected region

**Cause:** The resource group accepts more regions than Azure Static Web Apps does.

**Fix:** Map the Static Web App to a supported location such as `eastus2`. The resource group can stay in the selected location. The generated module should already do this.

### A route or reload returns 404

**Cause:** The navigation fallback in `staticwebapp.config.json` is missing, or its excludes are too broad.

**Fix:** Restore the fallback to `/index.html`. Exclude only real static assets, so a missing JavaScript or CSS file still returns a real 404.

### Deployment fails with `Exec format error` or `cannot execute binary file`

**Cause:** This happens only on some ARM64 machines, such as certain Windows on ARM or Linux ARM laptops. `azd up` created the Static Web App. Then the Microsoft upload tool that it downloads could not run, because it has no build for your chip.

**Fix:** Expand the workaround below to upload your files from a temporary machine in Azure. If you have another computer with an Intel or AMD chip, you can rerun `azd up` there with the same environment name.

<details>
<summary><strong>Workaround: upload from a temporary machine in Azure</strong></summary>

Use this only after `azd up` creates the Static Web App and then fails with the error above. The workaround starts one short-lived container in Azure, uploads your files from it, and then deletes it. The container costs a small amount while it runs, and it isn't part of your app. You don't need Docker on your own machine.

Paste this prompt into the existing GitHub Copilot CLI session:

```text
The WeatherView azd deployment provisioned the Static Web App, but its publish
step failed because StaticSitesClient cannot execute on this ARM64 host. Use the
Azure Skills plugin and the existing selected azd environment to complete only
the static-content upload through a temporary x64 Azure Container Instance.

Requirements:
- Do not change Bicep, azure.yaml, the Static Web App, or application behavior.
- Run npm run build and verify dist contains only the six expected site assets.
- Read RESOURCE_GROUP_NAME and STATIC_WEB_APP_NAME from azd. Stop if either is
  missing or if the resource group does not belong to the selected environment.
- Explain that Microsoft.ContainerInstance will be registered and one temporary
  container group will be created. Wait for my approval before registering the
  provider or creating the container group.
- Retrieve the Static Web Apps deployment token only in process memory. Never
  print it, write it to disk, put it in a command argument, or include it in logs.
- Pass the token to the container as a secure environment value. Use a pinned
  Microsoft-hosted x64 image and a pinned Static Web Apps CLI version.
- Upload only dist. Wait for the publisher to terminate with exit code 0.
- In a finally block, delete the temporary container group and verify that the
  exact container group no longer exists, including after a failed upload.
- Run ../../.github/scripts/verify-weather-view.mjs after publishing.
- Report the deployed URL, verifier result, temporary resource name, and deletion
  result. Redact tokens, credentials, and subscription identifiers.
```

The agent explains what it plans to create and waits for your approval. Once it finishes, confirm all three:

1. The upload finished successfully.
2. `node ../../.github/scripts/verify-weather-view.mjs` prints PASS.
3. The temporary container is gone.

If you can't create temporary resources, copy the workspace to a computer with an Intel or AMD chip, sign in there, and rerun `azd up` with the same environment name.

</details>

### Browser verification reports a Content Security Policy console error

**Cause:** An inline `<script>` in `index.html`, usually a theme bootstrap that runs before first paint. The deployed `script-src 'self'` policy blocks it, and the local server doesn't send that header, so the error appears only in Azure.

**Fix:** Move the script into `theme-bootstrap.js`, load it with `<script src>`, add it to the build list, and run `azd deploy`. Don't add `'unsafe-inline'` to the policy.

### Browser verification fails on geolocation

**Cause:** The automated context inherited an unpredictable host location or permission state.

**Fix:** The deployed browser verifier must deny geolocation and assert the deterministic Seattle fallback. Test granted geolocation separately with a mocked browser location.

---

## Verification Checklist

This is the one list of checks for this journey. From `journeys/weather-view` in the isolated workspace, confirm each one passed:

1. The unit and browser tests pass with the exact package scripts (Phase 2, Step 1).
2. The local verifier passes against the running local server (Phase 2, Step 2).
3. `azd up` finishes both provisioning and the `web` deployment (Phase 3, Step 4).
4. The checked-in verifier prints PASS:

   ```text
   node ../../.github/scripts/verify-weather-view.mjs
   ```

5. `scripts/verify-deployed-browser.mjs` passes, and `artifacts/weather-view-azure.png` and the browser failure log look correct (Phase 3, Step 5).
6. You completed the manual desktop, mobile-width, persistence, and keyboard pass (Phase 3, Step 5).

Do not call the deployment complete from HTTP 200 alone.

---

## What You Built

| You did | You now know how to |
| --- | --- |
| Turned `PLAN.md` into small, reviewable prompts | Give an agent a contract instead of a wall of instructions |
| Planned before building, checked `/diff`, and undid a turn with `/rewind` | Steer an agent step by step, and back out safely |
| Reviewed the shell, the API boundary, and the tests | Catch accessibility and resilience gaps in generated code |
| Generated a verifier before running it | Make acceptance criteria executable |
| Generated Bicep with Azure Skills and ran `azd up` | Deploy a static site with no backend, token, or pipeline |
| Verified the live site and captured a screenshot | Prove a deployment works, not just that it returned HTTP 200 |

---

<details>
<summary>Lessons from validation runs</summary>

## Lessons from Validation Runs

Each rule below exists because a validation run broke without it:

- **The agent edited this tutorial.** Asked to "document" commands, it wrote them into this README. Now those prompts say "tell me", and `PLAN.md` says not to edit `README.md`.
- **The code review built Phase 3 early.** `/review` flagged the missing Azure files, and the fix step created them. Now the Phase 2 review skips "Azure Deployment."
- **The pre-deployment review couldn't run its preview.** The `azd` environment didn't exist yet. Now the agent prepares the environment first.
- **The deployed app logged a Content Security Policy error.** An inline theme script worked locally, where the server sends no policy header. Now inline scripts aren't allowed, and the deployed browser check fails on console errors.
- **`/rewind` left the files changed.** The default, **Conversation only**, keeps your files. Now the exercise says to pick **Conversation + files**. The prompt also says it's an experiment, so a careful agent doesn't stop to ask about the five-card rule.
- **`azd up` couldn't find the app it had just created.** It looked up the new Static Web App by tag too soon, and an immediate `azd deploy` hit the same error. Now Troubleshooting says to wait a minute, then run `azd deploy`.
- **The verifier failed with `fetch failed` right after deployment.** A new Static Web App can take a minute to answer. Now the verifier waits up to three minutes for the site.

</details>

---

## Assignment

1. **Add a saved-locations list:** Save up to five unique locations. Select one, observe whether the forecast updates without geolocation, then ask GitHub Copilot how it prevents duplicate entries and stale cache collisions.
2. **Add an offline snapshot:** Store the last successful forecast with a timestamp and label it clearly when offline. Disable the network in browser developer tools, observe the result, then ask GitHub Copilot why stale data needs a visible age.
3. **Audit contrast:** Use browser accessibility tooling in both themes. Fix one real contrast issue, rerun browser tests, and ask GitHub Copilot to explain why automated contrast checks do not replace keyboard and screen-reader review.
4. When finished, continue to Cleanup.

---

## Cleanup

> [!CAUTION]
> This permanently removes the WeatherView Azure Static Web App and its resource group. Save the deployed URL, screenshot, or logs you want to retain before continuing.

Read and save the exact resource group name created by this environment:

```text
azd env get-value RESOURCE_GROUP_NAME
```

From `journeys/weather-view`, run:

```text
azd down --force --purge
```

The command must exit successfully. Verify only the recorded group:

```text
az group exists --name <resource-group-name>
```

It must return `false`. If deletion is still in progress, wait and query that same exact name again. Do not broaden cleanup to unrelated resource groups or other azd environments.

---

## What's Next

Explore related journeys:

- [AIMarket](../aimarket/README.md) — add a backend, semantic product search, Foundry chat, and Container Apps
- [SmartTodo](../smart-todo/README.md) — combine Azure Functions, Azure SQL, Foundry, and a SwiftUI client
- [Grafana](../grafana/README.md) — deploy an existing application to Container Apps with an agent

> 📚 **All journeys:** [Back to root README](../../README.md#agentic-journeys)

---

## Resources

- [WeatherView Spec](./PLAN.md)
- [Azure Static Web Apps documentation](https://learn.microsoft.com/azure/static-web-apps/)
- [Azure Static Web Apps configuration](https://learn.microsoft.com/azure/static-web-apps/configuration)
- [Azure Developer CLI](https://learn.microsoft.com/azure/developer/azure-developer-cli/)
- [Azure Verified Modules](https://azure.github.io/Azure-Verified-Modules/indexes/bicep/)
- [Open-Meteo Forecast API](https://open-meteo.com/en/docs)
- [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api)
- [WMO weather interpretation codes](https://open-meteo.com/en/docs#weather_variable_documentation)
- [Web Content Accessibility Guidelines](https://www.w3.org/WAI/standards-guidelines/wcag/)
