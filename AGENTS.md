# Agents and Skills

This repository contains agentic journeys that build and deploy applications to Azure using GitHub Copilot agents, skills, and Azure Developer CLI (azd).

## Journeys

Journeys are self-contained — learners can start with any of them. The root `README.md` → Agentic journeys table lists them all with cost estimates.

**Plugin (canonical — use everywhere):**

```
/plugin marketplace add microsoft/azure-skills
/plugin install azure@azure-skills
```

Do not use alternate marketplace names.

## Prerequisites

Install the **Azure Skills plugin** for access to Azure-specific MCP and skills tools (Bicep schemas, deployment planning, architecture diagrams, log analysis):

```bash
copilot
```

Once inside the interactive session, add the marketplace (first time only):

```
> /plugin marketplace add microsoft/azure-skills
```

Then install the plugin:

```
> /plugin install azure@azure-skills
```

## Agent & Skill System

This repo uses GitHub Copilot's **agents** and **skills** for organized AI assistance:

- **Agents = WHO** - Personas with specific jobs (~100 lines, workflow-focused)
- **Skills = HOW** - Reusable patterns and implementation details

### Available Agents

| Agent | Purpose | When to Use |
|-------|---------|-------------|
| `@oss-to-azure-deployer` | Deploy OSS apps to Azure | Full deployment journey: requirements -> IaC -> deploy -> verify |
| `tdd-builder` | Red/green test-driven implementation of an issue or plan section | SmartTodo phases and the Phase 4 cloud agent: failing tests first, then code, without changing the tests |

### Available Skills

Skills are loaded automatically based on context:

**App-specific skills:**
| Skill | Purpose |
|-------|---------|
| `n8n-azure` | n8n workflow automation (Container Apps + PostgreSQL) |
| `grafana-azure` | Grafana visualization (Container Apps + SQLite/PostgreSQL) |
| `superset-azure` | Apache Superset BI platform (AKS + PostgreSQL) |

**Development patterns:**
| Skill | Purpose |
|-------|---------|
| `data-access-abstraction` | Repository pattern for swappable data layers (SQLite, Cosmos DB, PostgreSQL) |
| `container-apps-deployment` | Container Apps + ACR deployment patterns (ACR auth, zone redundancy, SPA deploy, azure.yaml) |
| `journey-runner` | Run a journey end-to-end: extract prompts, build, deploy, verify |
| `journey-template` | Create a new agentic journey from an app idea (full-stack or OSS deployment) |
| `journey-test-harness` | Run all journeys as a test suite: build, deploy, screenshot, teardown, report |
| `grill-plan` | Interview the user about an issue or plan before coding, including each plan's Decision Points, and produce a Decisions table and test list |

### Workflow

1. **OSS deployments:** Use `@oss-to-azure-deployer` to guide the entire journey
2. **Full-stack journeys (e.g., AIMarket, SmartTodo):** Follow the journey's PLAN.md and use skills as needed. SmartTodo uses `grill-plan` and `tdd-builder` with deterministic gates for every phase
3. **Skills load automatically** based on the app being deployed
4. **Azure MCP tools** provide real-time schema lookups, deployment planning, and troubleshooting
5. **Troubleshooting:** Reference app-specific troubleshooting.md files and use `azure_deploy_app_logs`

---

## Azure MCP Server Tools

The Azure MCP plugin provides these tools for use throughout the deployment lifecycle:

| Tool | Purpose | When to Use |
|------|---------|-------------|
| `azure_bicep_schema` | Get latest API versions + property definitions | When generating or updating Bicep resource definitions |
| `azure_deploy_iac_guidance` | Bicep/Terraform best practices with azd | When choosing IaC approach or setting up project structure |
| `azure_deploy_plan` | Generate deployment plans | Before `azd up` -- validates configuration and dependencies |
| `azure_deploy_architecture` | Generate Mermaid architecture diagrams | When documenting or visualizing deployment architecture |
| `azure_deploy_app_logs` | Fetch Log Analytics logs | Post-deployment troubleshooting (CrashLoopBackOff, connection errors) |
| `azure_deploy_pipeline` | CI/CD pipeline guidance | When setting up GitHub Actions for automated deployments |
| `azure_terraform_best_practices` | Terraform-specific Azure guidance | When using Terraform instead of Bicep |

---

## Commands

These commands must work from PowerShell, Windows Terminal, Mac, and Linux. Don't use shell command substitution for stateful operations.

```text
# Read the subscription ID, then pass the returned value to azd
az account show --query id -o tsv
azd env set AZURE_SUBSCRIPTION_ID <subscription-id>
azd config set auth.useAzCliAuth true
azd up

# Tear down all resources (prefer purge for AI soft-delete)
azd down --force --purge

# View deployment outputs
azd env get-value <OUTPUT_NAME>

# Read these two values, then pass them to Azure CLI
azd env get-value CONTAINER_APP_NAME
azd env get-value RESOURCE_GROUP_NAME
az containerapp logs show --name <container-app-name> --resource-group <resource-group-name> --follow
```

**Pre-deployment requirement** (run once per subscription):
```text
az provider register --namespace Microsoft.App
az provider register --namespace Microsoft.DBforPostgreSQL
az provider register --namespace Microsoft.OperationalInsights
az provider register --namespace Microsoft.ContainerService  # AKS only
az provider register --namespace Microsoft.Web               # Functions and Static Web Apps
```

### Cross-platform verification helpers

The repository smoke checks are Node.js scripts and require Node.js LTS or later. Select the correct `azd` environment before running one:

```text
node .github/scripts/verify-grafana.mjs
node .github/scripts/verify-n8n.mjs
node .github/scripts/verify-superset.mjs
node .github/scripts/verify-aimarket.mjs
node .github/scripts/verify-smart-todo.mjs
node .github/scripts/verify-weather-view.mjs
```

Configure the journey E2E repository variables and secrets interactively with `node .github/scripts/setup-journey-tests.mjs`. The script asks before creating or rotating a service-principal credential. Never print or commit secret values.

### GitHub Copilot app settings

Each journey README has an "In the Copilot app" table, so the journey stays self-contained. The app reads `.github/github-app.yml`. This repository's file adds verify scripts for the OSS journeys. Build journeys keep a template (`journeys/<journey>/github-app.yml`, or `journeys/smart-todo/setup/github-app.yml`) that `create-workspace.mjs` or `setup.mjs` copies into the workspace. On `session.create`, the template runs `node .github/scripts/app-session-setup.mjs <journey-dir>`, which copies `local.settings.example.json` and runs `npm ci` only where dependencies are missing.

---

## Architecture

- **Infrastructure as Code**: Bicep with modular structure per journey
- **Deployment Tool**: Azure Developer CLI (azd) configured via `azure.yaml`
- **Hosting**: Azure Static Web Apps (WeatherView), Azure Container Apps (n8n, Grafana, AIMarket), Azure Functions (SmartTodo), or AKS (Superset)
- **Database**: Azure Database for PostgreSQL Flexible Server, Cosmos DB, or SQLite (local dev)
- **Post-provisioning**: Hooks configure app-specific settings after deployment (e.g., WEBHOOK_URL)

### Infrastructure Pattern

Each journey contains its own infrastructure. For OSS deployments, infrastructure is generated fresh by the `azure-prepare` plugin skill. For full-stack journeys, infrastructure lives alongside the application code:

```
journeys/<app>/
├── README.md
├── PLAN.md               # Full-stack journeys only
├── azure.yaml
├── infra/
│   ├── main.bicep
│   ├── main.parameters.json
│   ├── abbreviations.json
│   ├── modules/
│   └── hooks/
└── src/                   # Full-stack journeys only
```

---

## Key Conventions

### Bicep Patterns

- **Prefer AVM modules, but do not get stuck on them in CI journey runs.** Start with Azure Verified Modules (`br/public:avm/...`) for consistency and best-practice defaults. If an AVM module blocks the run because of parameter drift, unsupported passthrough, or schema mismatch, switch that resource to raw `Microsoft.*` Bicep/ARM in the generated working directory and document why in the report. A passing, teardown-safe journey beats an elegant module that can't deploy.
- **Scope split** -- if the journey creates its own resource group, keep `main.bicep` at subscription scope and place resources in a resource-group-scoped module such as `resources.bicep`. Do not mix resource-group resources directly into a subscription-scope file.
- **AI resources** -- use `br/public:avm/ptn/ai-ml/ai-foundry` for Microsoft Foundry (AIServices + Project + model deployments) when the module supports the needed parameters
- **Monitoring** -- use `br/public:avm/ptn/azd/monitoring` for Log Analytics + Application Insights when the module supports the needed parameters
- **Container Apps** -- start with `br/public:avm/res/app/container-app` and `br/public:avm/res/app/managed-environment`; fall back to raw `Microsoft.App/containerApps` or `Microsoft.App/managedEnvironments` if AVM parameter drift blocks deployment
- **Container Registry** -- use `br/public:avm/res/container-registry/registry`
- **Search** -- use `br/public:avm/res/search/search-service`
- Use `newGuid()` only as parameter defaults (Bicep limitation): `param encryptionKey string = newGuid()`
- Generate unique resource names with: `uniqueString(subscription().id, environmentName, location)`
- Store abbreviations in `infra/abbreviations.json` for consistent naming
- Output names use SCREAMING_SNAKE_CASE to match azd conventions

### Health Probes (Critical for Container Apps)

Slow-starting apps require extended startup time:
- **Liveness probe**: `initialDelaySeconds: 60`
- **Startup probe**: Use a 5-minute window. With the AVM Container App module, use `failureThreshold: 10` and `periodSeconds: 30` because AVM caps `failureThreshold` at 10.
- **Probe path**: Use the app's dedicated health endpoint when available, for n8n use `/healthz` instead of `/`.

Without this, containers enter CrashLoopBackOff before initialization completes.

### PostgreSQL Connectivity

Azure PostgreSQL requires specific environment variables:
```
DB_POSTGRESDB_SSL_ENABLED=true
DB_POSTGRESDB_SSL_REJECT_UNAUTHORIZED=false
DB_POSTGRESDB_CONNECTION_TIMEOUT=60000
```

Always use the FQDN from `postgresServer.properties.fullyQualifiedDomainName`.

---

## Adding New Journeys

### OSS Deployment Journeys

To add a new OSS app deployment (e.g., Gitea, Plausible):

**Step 1: Create app-specific skill** in `.github/skills/<app>-azure/`:
```
<app>-azure/
├── SKILL.md              # Overview, quick start, architecture, verification
├── config/
│   ├── environment-variables.md
│   └── health-probes.md
└── troubleshooting.md
```

SKILL.md must include YAML frontmatter:
```yaml
---
name: <app>-azure
description: Deploy <App> to Azure. Use when deploying <App> for <purpose>.
---
```

**Step 2: Create journey directory** in `journeys/<app>/` with a README.md.

**Step 3: Document app quirks** -- required env vars, health probe timing, database requirements, post-deployment configuration.

### Full-Stack Journeys

To add a new full-stack journey (e.g., AIMarket):

**Step 1: Create journey directory** in `journeys/<app>/` with README.md and PLAN.md.

**Step 2: Create any needed skills** in `.github/skills/` for reusable patterns.

**Step 3: Infrastructure** goes in `journeys/<app>/infra/` with Bicep modules.

---

## Project Structure

```
journeys/
├── grafana/                      # Grafana OSS deployment journey
│   └── README.md
├── n8n/                          # n8n OSS deployment journey
│   └── README.md
├── superset/                     # Apache Superset OSS deployment journey
│   └── README.md
├── aimarket/                     # Full-stack journey (API + frontend + AI)
│   ├── README.md
│   ├── PLAN.md
│   └── github-app.yml            # Copilot app settings, copied into the workspace
├── smart-todo/                   # Full-stack journey (iOS + Functions + AI), test-first with GitHub gates
│   ├── README.md
│   ├── PLAN.md                   # Vision, quality gates, CI, rulesets, the pull request stack
│   ├── PLAN-phase1-api.md … PLAN-phase4-factory.md
│   ├── setup/                    # setup.mjs, ci.yml, ruleset.json, github-app.yml (workspace + repository setup)
│   ├── starter/ios/              # Starter SwiftUI app; Phase 2 builds the detail screen
│   ├── checkpoints/              # Finished code per phase, for --start-at
│   ├── scripts/test-ios.mjs      # iOS quality gate
│   └── images/                   # Architecture diagram and UI mockups
└── weather-view/                 # Static web journey (vanilla JS + Static Web Apps)
    ├── README.md
    ├── PLAN.md
    └── github-app.yml            # Copilot app settings, copied into the workspace
.github/
├── github-app.yml                # Copilot app settings for this repository (OSS journeys)
├── agents/
│   ├── oss-to-azure-deployer.agent.md
│   └── tdd-builder.agent.md
└── skills/
    ├── n8n-azure/                # n8n-specific config
    │   ├── SKILL.md
    │   ├── config/
    │   └── troubleshooting.md
    ├── grafana-azure/            # Grafana-specific config
    │   ├── SKILL.md
    │   ├── config/
    │   └── troubleshooting.md
    ├── superset-azure/           # Superset-specific config
    │   ├── SKILL.md
    │   ├── config/
    │   └── troubleshooting.md
    └── data-access-abstraction/  # Repository pattern for swappable data layers
        └── SKILL.md
    └── container-apps-deployment/ # ACR auth, zone redundancy, SPA deploy patterns
        └── SKILL.md
    └── journey-template/        # Template for creating new agentic journeys
        └── SKILL.md
    └── journey-runner/          # Run journeys end-to-end: prompts → build → deploy → verify
        └── SKILL.md
    └── journey-test-harness/   # Test suite: run all journeys, deploy, screenshot, teardown
        └── SKILL.md
    └── grill-plan/             # Plan interview before coding: decisions + test list
        └── SKILL.md
AGENTS.md                         # This file
README.md
```
