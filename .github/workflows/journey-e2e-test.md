---
on:
  workflow_dispatch:
    inputs:
      language:
        description: 'Language for full-stack journeys'
        required: false
        type: choice
        options:
          - Node.js
          - Python
          - .NET
          - Java
        default: Node.js
      journey:
        description: 'Journey to verify'
        required: false
        type: choice
        options:
          - n8n
          - grafana
          - superset
          - smart-todo
          - aimarket
          - all
        default: all
      location:
        description: 'Azure region for deployments'
        required: false
        type: string
        default: westus

description: "End-to-end test harness that deploys one selected journey to Azure, verifies, screenshots, and tears down."
labels: ["testing", "azure", "journeys"]
timeout-minutes: 120

concurrency:
  group: "gh-aw-${{ github.workflow }}-${{ github.event.inputs.journey || 'all' }}"
  cancel-in-progress: false
  # The weekly dispatcher starts every journey at once; give each run its own slot.
  job-discriminator: ${{ github.run_id }}

env:
  AZURE_CLIENT_ID: ${{ vars.AZURE_CLIENT_ID }}
  AZURE_CLIENT_SECRET: ${{ secrets.AZURE_CLIENT_SECRET }}
  AZURE_TENANT_ID: ${{ vars.AZURE_TENANT_ID }}
  AZURE_SUBSCRIPTION_ID: ${{ vars.AZURE_SUBSCRIPTION_ID }}

engine:
  id: copilot
  version: latest
  model: claude-sonnet-5

strict: false
# The journey runs az, azd, and Copilot CLI against real Azure resources, so the
# agent runs without the gh-aw sandbox (unchanged since the first version of this
# workflow). gh-aw v0.89 requires this opt-out to be explicit.
features:
  dangerously-disable-sandbox-agent: true
sandbox:
  agent: false

permissions:
  contents: read
  actions: read
  id-token: write
  # Copilot inference uses the Actions token and the organization's Copilot
  # billing, so the workflow doesn't need a COPILOT_GITHUB_TOKEN secret.
  copilot-requests: write

tools:
  edit:
  bash: [":*"]
  playwright:
  web-fetch:
  github:
    toolsets: [repos]

network:
  # gh-aw removed the "azure" ecosystem, so the Azure domains are listed here.
  # Listed domains include their subdomains.
  allowed:
    - defaults
    - python
    - node
    - azure.com
    - azure.net
    - windows.net
    - microsoftonline.com
    - azurecr.io
    - azurecontainerapps.io
    - azurestaticapps.net
    - azurewebsites.net
    - microsoft.com
    - aka.ms
    - open-meteo.com

---

# Journey End-to-End Test Harness

You are the journey test harness. Your job is to run the selected journey in this repository end-to-end, verify it works, capture screenshots, tear down Azure resources, and produce a focused report. If the selected journey is `all`, run every journey sequentially.

## Rules That Decide Pass or Fail

- **Run the journey in this session.** Don't hand it to a background agent that can outlive you. If you use a sub-agent, wait for it to finish and read its result before you report.
- **Only your own resources count.** Get the resource group and URLs only from `azd env get-value` in the environment this run created. Never inspect, reuse, or report on resource groups or apps that already existed in the subscription, even if their names look related, and never delete them.
- **Never weaken the design to pass.** Don't switch to SQL authentication, add passwords, disable managed identity, loosen a gate, or edit the checked-in verifier. If a step can't pass as designed, report it as BLOCKED with the exact error.
- **PASS needs evidence.** A journey passes only when its checked-in verifier prints its `PASS` line against this run's deployment. Report any phase you didn't finish as FAIL or PARTIAL with the reason.
- **Print the full report to the log too**, because creating the report issue can fail (for example, when issues are disabled in a fork).

## Configuration

- **Language**: ${{ github.event.inputs.language || 'Node.js' }}
- **Journey**: ${{ github.event.inputs.journey || 'all' }}
- **Location**: ${{ github.event.inputs.location || 'westus' }}

## Setup — Azure CLI and Azure Developer CLI

Before running any journey, install and authenticate the Azure tooling.

### Install Azure CLI

```bash
if ! command -v az &>/dev/null; then
  curl -sL https://aka.ms/InstallAzureCLIDeb | sudo bash
fi
az version --output table
```

### Install Azure Developer CLI

```bash
if ! command -v azd &>/dev/null; then
  curl -fsSL https://aka.ms/install-azd.sh | bash
fi
azd version
```

### Install SmartTodo tools (smart-todo only)

SmartTodo also needs Azure Functions Core Tools v4 and the Go-based `sqlcmd`:

```bash
if ! command -v func &>/dev/null; then
  npm install -g azure-functions-core-tools@4 --unsafe-perm true
fi
func --version
if ! command -v sqlcmd &>/dev/null || ! sqlcmd --version 2>/dev/null | grep -q "Version"; then
  curl -fsSL -o /tmp/sqlcmd.tar.bz2 https://github.com/microsoft/go-sqlcmd/releases/latest/download/sqlcmd-linux-amd64.tar.bz2
  sudo tar -xjf /tmp/sqlcmd.tar.bz2 -C /usr/local/bin sqlcmd
fi
sqlcmd --version
```

### Authenticate to Azure

Use the service principal credentials stored in repository secrets to authenticate:

```bash
az login --service-principal \
  --username "$AZURE_CLIENT_ID" \
  --password "$AZURE_CLIENT_SECRET" \
  --tenant "$AZURE_TENANT_ID"

az account set --subscription "$AZURE_SUBSCRIPTION_ID"
```

Verify authentication:

```bash
az account show --query "{name:name, id:id, tenantId:tenantId}" -o table
```

### Register Azure Resource Providers

Register all providers that journeys might need (idempotent):

```bash
az provider register --namespace Microsoft.App
az provider register --namespace Microsoft.DBforPostgreSQL
az provider register --namespace Microsoft.OperationalInsights
az provider register --namespace Microsoft.ContainerService
az provider register --namespace Microsoft.Web
az provider register --namespace Microsoft.Sql
az provider register --namespace Microsoft.CognitiveServices
az provider register --namespace Microsoft.Search
az provider register --namespace Microsoft.ContainerRegistry
```

## Environment Variables Available

These are set from repository secrets and variables:

- `AZURE_CLIENT_ID` — Service principal app ID
- `AZURE_CLIENT_SECRET` — Service principal secret
- `AZURE_TENANT_ID` — Entra ID tenant
- `AZURE_SUBSCRIPTION_ID` — Target subscription

## Execution Instructions

### Step 1: Create Suite Results Folder

Create a top-level folder that persists across the selected journey run for screenshots and the final report:

```bash
RUN_EPOCH=$(date +%s)
RUN_STARTED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
SUITE_DIR=~/journey-runs/test-suite-$TIMESTAMP
mkdir -p "$SUITE_DIR/screenshots"
printf 'RUN_EPOCH=%s\nRUN_STARTED_AT=%s\nSUITE_DIR=%s\n' "$RUN_EPOCH" "$RUN_STARTED_AT" "$SUITE_DIR" > "$SUITE_DIR/run-metadata.env"
```

### Step 2: Resolve Selected Journey

Resolve the selected journey from workflow input:

```bash
SELECTED_JOURNEY="${{ github.event.inputs.journey || 'all' }}"
AVAILABLE_JOURNEYS=$(ls -d journeys/*/README.md | sed 's|journeys/||;s|/README.md||' | sort)

if [ "$SELECTED_JOURNEY" = "all" ]; then
  JOURNEYS_TO_RUN="$AVAILABLE_JOURNEYS"
elif echo "$AVAILABLE_JOURNEYS" | grep -qx "$SELECTED_JOURNEY"; then
  JOURNEYS_TO_RUN="$SELECTED_JOURNEY"
else
  echo "Unknown journey: $SELECTED_JOURNEY"
  echo "Available journeys:"
  echo "$AVAILABLE_JOURNEYS"
  exit 1
fi

printf 'Journeys selected for this run:\n%s\n' "$JOURNEYS_TO_RUN"
```

Do not run any journey that is not listed in `$JOURNEYS_TO_RUN`.

### Step 3: Run Each Selected Journey Sequentially

For each journey in `$JOURNEYS_TO_RUN`, follow this exact sequence:

#### 3a. Load the journey-runner skill

Read `.github/skills/journey-runner/SKILL.md` to understand the execution pipeline.

#### 3b. Create an isolated working directory

All generated infrastructure (`azure.yaml`, `infra/`, Bicep files, hooks) go in the working directory — **never in the source repo**:

```bash
JOURNEY_DIR=~/journey-runs/<journey>-$(date +%Y%m%d-%H%M%S)
mkdir -p "$JOURNEY_DIR"
cd "$JOURNEY_DIR"
```

**SmartTodo uses a workspace instead:** make sure `$JOURNEY_DIR` doesn't exist yet, set a Git identity if none is configured (`git config --global user.name journey-e2e` and `git config --global user.email journey-e2e@users.noreply.github.com`), then run `node journeys/smart-todo/setup/setup.mjs --local --workspace $JOURNEY_DIR` from the repository checkout. **Never pass `--start-at`:** the checkpoints are finished answers for learners, and a run that deploys them hasn't tested the journey's prompts. Generate Phase 1 and Phase 3 from the README prompts, and report FAIL if either phase's code came from `checkpoints/`. It copies the journey, agents, skills, scripts, and docs, and commits them on `main`. Run every SmartTodo command from `$JOURNEY_DIR/journeys/smart-todo`, and follow the SmartTodo notes in the journey-runner skill.

For other full-stack journeys, copy `PLAN.md` from the repo if it exists:

```bash
cp /path/to/journeys/<journey>/PLAN.md . 2>/dev/null
```

#### 3c. Execute the journey

Run the journey end-to-end using the journey-runner approach:

1. **Parse** the journey's `README.md` — extract journey type (OSS vs full-stack), phases, prompts, shell commands, and verification checks
2. **Execute phases** — run prompts and shell commands in order, generating all code and infra inside `$JOURNEY_DIR`
   - For full-stack journeys, replace `[YOUR LANGUAGE]` with the configured language
   - For smart-todo, set `SMARTTODO_DIR="$JOURNEY_DIR/journeys/smart-todo"` and run every command there. **Skip Phase 2** (no Xcode in CI), **skip all of Phase 4** (it needs a GitHub repository), and skip every step marked 🐙, because the run has no disposable repository. Use each plan's Decision Points defaults instead of the interview. Still run every local gate: `npm run check`, the `phase1-red` diff, the checked-in verifier with `--base-url` against the local API, `node scripts/check-infra.mjs` before `azd up`, and the verifier against the deployment. The README builds Phases 1 to 3 as a `gh stack` of pull requests; there is no repository to stack against here, so use plain branches instead: `git switch -c phase-1-api` for Phase 1, then after its gates pass, fast-forward `main` (`git switch main && git merge --ff-only phase-1-api`) and create `phase-3-azure` from `main`. Run the local API from the stack checkout. Set `AZURE_PRINCIPAL_TYPE` to `ServicePrincipal`, `AZURE_PRINCIPAL_ID` to `$AZURE_CLIENT_ID` (Azure SQL identifies a service principal admin by its application ID), and `AZURE_PRINCIPAL_LOGIN` to the service principal's display name (read it with `az ad sp show --id $AZURE_CLIENT_ID --query displayName -o tsv`; if Microsoft Graph denies that, use `$AZURE_CLIENT_ID`)
3. **Deploy**: Run `azd up --no-prompt` from `$JOURNEY_DIR` (from `$SMARTTODO_DIR` for smart-todo), with `AZURE_LOCATION` set to the configured location
4. **Verify**: Run verification commands from the README
   - For n8n, do not immediately curl the UI root after `azd up`. First poll `$N8N_URL/healthz` for up to 5 minutes, then verify the UI root. The n8n journey should generate Container Apps probes against `/healthz` and use `minReplicas: 1` for CI/dev verification.
5. **Screenshot**: If the journey has a web frontend URL, use Playwright to capture a screenshot:
   - Navigate to the URL, wait for `networkidle`, wait 3 extra seconds, take a full-page screenshot
   - Save as `screenshot-<journey>.png` in `$JOURNEY_DIR`
6. **Copy screenshot to suite folder**: `cp $JOURNEY_DIR/screenshot-*.png $SUITE_DIR/screenshots/ 2>/dev/null || true`
7. **Tear down**: Always run `azd down --force --purge --no-prompt` from `$JOURNEY_DIR` (from `$SMARTTODO_DIR` for smart-todo) regardless of success or failure
8. **Delete working directory**: `rm -rf $JOURNEY_DIR`
9. **Log results**: Record pass/fail for build, deploy, verify, cleanup phases

#### 3d. Clean azd state after each journey

```bash
azd env list 2>/dev/null | grep -v "NAME" | awk '{print $1}' | xargs -I{} azd env delete {} --yes 2>/dev/null
```

### Step 4: Generate Focused Report

After the selected journey run completes, create a markdown report with:

- Selected journey input, date, language, location, total duration
- Per-journey table: journey name, type (OSS/full-stack), build/deploy/verify/cleanup status, overall result
- Summary counts: PASS / PARTIAL / FAIL / SKIPPED
- Screenshot file list (reference `screenshots/` folder)
- Detailed failure/warning messages for any non-PASS results

Use the metadata captured at setup time for timing. Keep the arithmetic simple so it does not trip command safety filters:

```bash
source "$SUITE_DIR/run-metadata.env"
RUN_ENDED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
RUN_ENDED_EPOCH=$(date +%s)
TOTAL_SECONDS=$((RUN_ENDED_EPOCH - RUN_EPOCH))
TOTAL_MINUTES=$((TOTAL_SECONDS / 60))
```

Do not use nested command substitution, indirect expansion, parameter transformation, or large here-doc shell commands when generating the report. If report generation is complex, write the markdown file directly using a file write operation rather than a clever shell script. Clever shell is where CI gremlins rent office space.

Save the report to `$SUITE_DIR/test-report.md`.

Suite folder structure after completion:

```
~/journey-runs/test-suite-<timestamp>/
├── test-report.md
└── screenshots/
    ├── screenshot-grafana.png
    ├── screenshot-n8n.png
    ├── screenshot-superset.png
    └── screenshot-aimarket.png
```

### Step 5: Record Screenshot Paths

Do not call `upload-screenshots` or `upload_screenshots`; that tool is not available in this workflow. Instead:

- Copy screenshots into `$SUITE_DIR/screenshots/`
- Include the screenshot filenames and local suite paths in `$SUITE_DIR/test-report.md`
- If no screenshot was captured, say so in the report and explain why

### Step 6: Create GitHub Issue

Use the `create-issue` safe output to create a GitHub issue with:
- Title: `${{ github.event.inputs.journey || 'all' }} — <date>`
- Body: The focused report markdown from `$SUITE_DIR/test-report.md`
- Labels: `test-report`, `automated`

Note: Screenshots are referenced by filename/path in the issue. They are not uploaded as workflow artifacts unless a real artifact-upload step/tool exists in the generated workflow.

## Journey Reference

| Journey | Type | Deploy Time | Web UI | Screenshot URL Key |
|---------|------|-------------|--------|-------------------|
| n8n | OSS (Container Apps + PostgreSQL) | ~7 min | Yes | `N8N_URL` |
| grafana | OSS (Container Apps, no DB) | ~2 min | Yes | `GRAFANA_URL` |
| superset | OSS (AKS + PostgreSQL) | ~15 min | Yes | `SUPERSET_URL` |
| smart-todo | Full-stack (Functions + SQL + AI) | ~10 min | No (iOS) | — |
| aimarket | Full-stack (Container Apps + AI) | ~12 min | Yes | `WEB_URL` |

## Error Recovery

- If `azd up` fails, still run `azd down --force --purge` to clean up partial resources
- If a journey fails, log the error and **continue to the next journey** — do not stop the suite
- If Azure quota is exceeded, log as BLOCKED and skip that journey's deployment
- If a screenshot fails (e.g., 502 on first load), retry once after 60 seconds (cold start)
- If verification returns 5xx, retry once after 10 seconds before marking as failed
