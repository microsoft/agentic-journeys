# n8n on Azure Container Apps

> ✨ **Deploy a self-hosted workflow automation platform to Azure by having a conversation with an AI agent.**

<p align="center">
  <img src="./images/n8n-workflow-automation.webp" alt="n8n: Workflow Automation on Azure" width="800" />
</p>

In this journey, you'll deploy [n8n](https://n8n.io), an open-source, self-hosted workflow automation tool, to Azure Container Apps with PostgreSQL. An AI agent plans and generates the infrastructure, you deploy it, and then the agent builds a workflow that runs on it.

## Learning Objectives

- Plan and cost a deployment with the `oss-to-azure-deployer` agent, preview it, then run `azd up` yourself
- See how the agent combines app-specific and Azure skills to generate Bicep
- Configure health probes for a slow-starting container, and set a URL that only exists after deployment
- Have the agent build an n8n workflow while the deployment runs, then run it through the n8n API

> 💰 **Estimated Cost**: ~$25–35/month while the resources exist (see [Cost Breakdown](#cost-breakdown)). Complete the [Cleanup](#cleanup) procedure when you finish the journey.

## Prerequisites

This journey supports Windows PowerShell, Mac, and Linux.

| Host tool | Requirement | Purpose | Validation |
| --- | --- | --- | --- |
| [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) | Required | Authenticate and manage Azure resources | `az version` |
| [Azure Developer CLI (`azd`)](https://learn.microsoft.com/azure/developer/azure-developer-cli/install-azd) 1.28.0 or later | Required | Provision and remove the deployment | `azd version` |
| [Node.js](https://nodejs.org/en/download) LTS or later | Required | Run the cross-platform hook and verifier | `node --version` |
| [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/cli-getting-started) | Required for the documented CLI path | Run the deployment agent | `copilot --version` |

The signed-in Azure account must have permission to create Container Apps, PostgreSQL Flexible Server, Log Analytics, and managed identity resources.

**Before you start:**

1. Run each command in the Validation column, and install anything that fails. The [cross-platform installation guide](../../docs/tool-installation.md) has Windows, Mac, and Linux options.
2. Confirm that `az account show --output table` shows the subscription you intend to use.
3. Run `azd config set auth.useAzCliAuth true`, so `azd` reuses your Azure CLI sign-in.
4. Inside `copilot`, install the Azure Skills plugin once: `/plugin marketplace add microsoft/azure-skills`, then `/plugin install azure@azure-skills`.

### In the Copilot app

Every prompt in this guide also works in the [GitHub Copilot app](https://github.com/features/ai/github-app). Use this table to find each feature:

| Step | In the Copilot app |
| --- | --- |
| Open the repository | Select **+** next to **Projects**, select **Open folder**, and choose your `agentic-journeys` clone. Start a session with **Current checkout**. When the app asks, review and accept `.github/github-app.yml`. |
| Install the Azure plugin | Open **Customize** → **Plugins**, add the `microsoft/azure-skills` marketplace with **Manage marketplaces**, then install `azure`. |
| Select the agent | Select `oss-to-azure-deployer` in the agent picker below the prompt box, instead of `/agent`. |
| Plan mode and `/diff` | Select **Plan** in the mode menu. Review uncommitted changes in the **Changes** tab. |
| Deploy and work in parallel | Run `azd up` in the **Terminal** tab, and keep building the workflow in the session while it runs. |
| Verify | Run the **Verify n8n** script. Then ask the agent to open the n8n URL in the app's browser and confirm that the sign-in page loads. |

For another agentic coding tool, run: **"Copy or adapt this repository's `.github/skills` into your supported skills or instructions location, preserving their behavior and reporting anything unsupported."**

### Acceptance criteria

The deployment is complete when:

- [ ] `<n8n-url>/healthz` returns HTTP 200.
- [ ] The n8n UI returns HTTP 200 and renders either **Set up owner account** or the normal login page.
- [ ] The Container App has a `WEBHOOK_URL` value that uses the deployed HTTPS URL.

The journey is complete after the [Cleanup](#cleanup) procedure removes the Azure resource group.

---

## Architecture

```mermaid
graph TB
    subgraph RG["Azure Resource Group"]
        subgraph CAE["Container Apps Environment"]
            N8N["n8n Container App<br/>(0-3 replicas)"]
        end
        LA["Log Analytics Workspace<br/>(monitoring)"]
        PG["Azure PostgreSQL Flexible Server<br/>(Standard_B1ms · Burstable · 32GB · v16)"]
        MI["User-Assigned Managed Identity"]
    end

    CAE -->|logs & metrics| LA
    N8N -->|SSL/TLS port 5432| PG
    MI -.->|assigned to| N8N

    style RG fill:#e8f4fd,stroke:#0078D4
    style CAE fill:#f0f9ff,stroke:#50e6ff
    style N8N fill:#fff,stroke:#0078D4
    style LA fill:#fff,stroke:#50e6ff
    style PG fill:#fff,stroke:#0078D4
    style MI fill:#fff,stroke:#50e6ff
```

**Azure resources created:**

- **Azure Container Apps**: Serverless hosting with scale-to-zero
- **Azure Database for PostgreSQL Flexible Server**: Managed database for persistent storage
- **Azure Log Analytics**: Centralized monitoring and logging
- **User-Assigned Managed Identity**: Secure access to Azure resources

**Infrastructure directory:** `infra-n8n/` (generated at the repo root when you run the deployment; it won't exist until then)

---

## Deploy with the Agent

<details>
<summary><strong>When something fails</strong></summary>

AI-generated infrastructure isn't deterministic, so expect an occasional failure. Stay in the same Copilot session, remove passwords, tokens, keys, and connection strings from the output, and use this prompt:

```text
The following command failed during <journey phase> on <OS and shell>:

<exact command>

Relevant error output:

<redacted error output>

Inspect the relevant application and Azure logs, explain the root cause,
make the smallest safe fix, rerun the failed step, and run the journey
verifier. Don't change the checked-in verifier. Record the issue and
resolution in issues.md. Do not print secrets.
```

After the fix, run `git diff -- :/.github/scripts`. It must print nothing: a fix that edits the checked-in verifier hides the problem instead of solving it. If the fix doesn't hold, ask again, and don't accept "contact support" until the agent has narrowed the failure to one resource or setting.

If the journey itself looks wrong, not just your run of it, [report a journey problem](https://github.com/microsoft/agentic-journeys/issues/new?template=journey-failure.yml).

</details>

### Step 1: Setup

From the repository root (run `cd agentic-journeys` if you're one level up), start [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/cli-getting-started) and select the deployment agent:

```text
copilot
```

```
> /agent
```

Choose **`oss-to-azure-deployer`**, a custom agent defined in this repository that knows how to deploy open-source apps to Azure. Every prompt below goes to this agent, in this one session.

### Step 2: Plan the deployment

Before anything is created, ask for the plan and what it costs. This is read-only:

```
> Plan an n8n deployment to Azure Container Apps with Bicep and azd:
  PostgreSQL Flexible Server for storage, /healthz for probes, and the
  westus region. List each Azure resource, its SKU, and the estimated
  monthly cost if left running. Don't create files or Azure resources yet.
```

Check the plan against the [architecture](#architecture): a Container App, PostgreSQL Flexible Server, and Log Analytics (a managed identity is optional). PostgreSQL is most of the cost.

### Step 3: Generate and preview

```
> Generate the infrastructure for that plan: Bicep in infra-n8n/,
  azure.yaml, and the post-provision hook that sets WEBHOOK_URL. Generate
  secure passwords for all credentials and store them only in the azd
  environment. Set the Container App minReplicas to 1 so I can verify it
  right away without a cold start, and use n8n's /healthz endpoint for
  startup, readiness, and liveness probes. Prepare the azd environment for
  westus and my current subscription, then run azd provision --preview and
  summarize what it will create. Don't run azd up. If a step fails, inspect
  the relevant logs, make the smallest safe correction, rerun the failed
  step, and record the problem and resolution in issues.md. Do not print
  secrets.
```

<p align="center">
  <img src="./images/deploy-agent.webp" alt="How the deploy agent works: your prompt goes to the oss-to-azure-deployer agent, which loads the app skill and Azure Skills (with Azure MCP schemas and guidance), generates Bicep and azure.yaml, then azd up deploys it and the verifier checks the result" width="800" />
</p>

The agent loads the `n8n-azure` and `container-apps-deployment` skills, uses Azure MCP tools for current Bicep schemas, and generates `infra-n8n/`. Two details make n8n harder than Grafana.

**The probes.** n8n takes more than a minute to start. A default probe gives up sooner and restarts the container in a loop, so the agent sets a five-minute startup window instead (10 tries, 30 seconds apart).

<p align="center">
  <img src="./images/startup-window.webp" alt="Why n8n needs a 5-minute startup window: a default probe kills the container too early, while the startup probe checks /healthz every 30 seconds up to 10 times, and n8n becomes ready after 60 or more seconds" width="750" />
</p>

**The webhook URL.** One setting can't be written up front:

<p align="center">
  <img src="./images/webhook-url.webp" alt="Setting WEBHOOK_URL after deploy: azd up runs and the URL is assigned (the URL only exists after deployment), then the post-provision hook sets WEBHOOK_URL, a new revision starts, and the hook waits for six healthy checks" width="800" />
</p>

The post-provision hook, `infra-n8n/hooks/postprovision.js`, sets `WEBHOOK_URL` once the URL exists. That starts a new Container App revision, so the hook waits until `/healthz` and `/` return HTTP 200 six times in a row over 30 seconds. Compare the preview with the plan from Step 2. If the preview shows anything the plan didn't, ask the agent why before you deploy.

### Step 4: Deploy, and build a workflow while it runs

Deploying is the consequential step, so run it yourself from the repository root, in a second terminal:

```text
azd up
```

Don't start verification until `azd up` and the hook have both finished. The deployment takes several minutes, so put the time to use. In the Copilot session, have the agent build the automation you'll run in Step 6:

```
> My azd up is running in another terminal, so don't run azd or any
  deployment command. Meanwhile, create n8n-workflows/github-zen.json: an
  n8n workflow named "GitHub Zen" with a Webhook trigger (POST, path
  github-zen), an HTTP Request node that calls https://api.github.com/zen,
  and a Respond to Webhook node that returns that text. Then create
  scripts/run-n8n-workflow.mjs. It reads N8N_URL through azd env get-value
  with an argument array and an API key from the N8N_API_KEY environment
  variable, and never prints the key. Through the n8n public API, it creates
  the workflow (or updates the one with the same name), activates it, calls
  its production webhook URL, and prints the response. Don't run it yet.
```

You can ask follow-up questions while you wait:

```
> Why does the liveness probe have a 60-second initial delay?
> What does the post-provision hook do?
```

### Step 5: Verify

Run the checked-in verifier from the repository root:

```text
node .github/scripts/verify-n8n.mjs
```

It must print `PASS: /healthz and UI returned HTTP 200` and the n8n URL. Then have the agent check the rest of the acceptance criteria, including `WEBHOOK_URL`:

```text
> Verify the n8n deployment. Report each acceptance criterion as pass or fail.
```

Open the URL and confirm that you see **Set up owner account** (HTTP 401 isn't a pass). If the container keeps restarting, ask the agent: *"The container is in CrashLoopBackOff. Check the logs and tell me what's wrong."*

### Step 6: Run the workflow Copilot built

1. Open the n8n URL from the verifier and complete **Set up owner account**.
2. In n8n, open **Settings** → **n8n API**, create an API key, and copy it.
3. Put the key in an environment variable in the terminal where you'll run the script. It stays out of the Copilot session and out of files:

   ```powershell
   $env:N8N_API_KEY = "<your-api-key>"
   ```

   On Mac or Linux:

   ```bash
   export N8N_API_KEY=<your-api-key>
   ```

4. From the repository root, run:

   ```text
   node scripts/run-n8n-workflow.mjs
   ```

It prints a line of GitHub Zen. Open **Workflows** in n8n to see the workflow the agent built, and its executions.

**💡 What you're learning:** The production webhook URL comes from `WEBHOOK_URL`, so this call working end to end proves the post-provision hook did its job. You also just split the work: `azd up` ran in one terminal while the agent wrote the automation in another.

---

<details>
<summary>Configuration Reference (handled by the agent automatically)</summary>

## Configuration Reference

The agent applies these values from the [`n8n-azure` skill](../../.github/skills/n8n-azure/SKILL.md). See its [environment variables](../../.github/skills/n8n-azure/config/environment-variables.md) and [health probes](../../.github/skills/n8n-azure/config/health-probes.md) for detail.

| Setting | Value |
|---------|-------|
| Image and port | `docker.io/n8nio/n8n:2.30.6` on port `5678` |
| CPU and memory | 1.0 core, 2 GiB |
| Replicas | 1 to 3 (minimum 0 after verification for scale-to-zero) |
| Database | PostgreSQL FQDN, SSL required |
| Health probes | `/healthz`, 60-second liveness delay, 5-minute startup window |
| Secrets | `postgres-password` and `n8n-encryption-key` (`secretRef`) |
| `WEBHOOK_URL` | Set by the post-provision hook |

Don't probe `/`: the UI root can hang while n8n starts. Don't set the removed `N8N_BASIC_AUTH_*` variables; n8n uses **Set up owner account**.

</details>

---

## Cost Breakdown

| Resource | SKU | Monthly Cost |
|----------|-----|--------------|
| Container Apps (scale-to-zero) | Consumption (1 vCPU, 2GB) | ~$5-15 |
| PostgreSQL Flexible Server | Standard_B1ms · Burstable (32GB) | ~$15 |
| Log Analytics | Pay-per-GB (30-day retention) | ~$2-5 |
| **Total** | | **~$25-35/month** |

After verification, you can set `minReplicas: 0` to reduce idle costs through scale-to-zero. If you keep `minReplicas: 1` for production, expect ~$60-80/month for Container Apps alone.

---

<details>
<summary>Troubleshooting</summary>

## Troubleshooting

For causes, more fixes, and verification commands, see the skill's [troubleshooting.md](../../.github/skills/n8n-azure/troubleshooting.md).

### Container CrashLoopBackOff

**Symptom:** Container restarts repeatedly, logs show health check failures.

**Fix:** n8n needs 60+ seconds to start. Point all probes at `/healthz`, with a 60-second liveness delay and a five-minute startup window. Keep `minReplicas: 1` until the health check passes. Ask the agent to diagnose:

```
> My n8n container keeps restarting. Check the logs and tell me what's wrong.
```

### Database Connection Refused

**Symptom:** n8n logs show `ECONNREFUSED` or SSL handshake errors.

**Fix:** Set `DB_POSTGRESDB_HOST` to the PostgreSQL FQDN, `DB_POSTGRESDB_SSL_ENABLED=true`, `DB_POSTGRESDB_SSL_REJECT_UNAUTHORIZED=false`, and `DB_POSTGRESDB_CONNECTION_TIMEOUT=60000`. Then restart the revision.

### WEBHOOK_URL Not Set

**Symptom:** Webhooks don't work or n8n displays an incorrect webhook URL.

**Fix:** Run the post-provision hook from the repository root. It's safe to run more than once:

```text
node infra-n8n/hooks/postprovision.js
```

If it fails, use the **When something fails** procedure in [Deploy with the Agent](#deploy-with-the-agent).

### Resource Provider 409 Conflicts

**Fix:** Register providers before deployment:

```text
az provider register --namespace Microsoft.App
az provider register --namespace Microsoft.DBforPostgreSQL
az provider register --namespace Microsoft.OperationalInsights
```

### newGuid() Bicep Error

**Fix:** Use `newGuid()` only as a **parameter default value**, such as `param n8nEncryptionKey string = newGuid()`, not in a `var`.

</details>

---

## Key Learnings

- **Post-provision hooks** solve circular dependencies, such as `WEBHOOK_URL` needing the deployed URL.
- **Pin generated passwords** in the `azd` environment. A `newGuid()` password changes on every `azd up`, but the database keeps the first one.
- **Azure MCP tools provide current Bicep schemas.** A made-up API version can pass preview and fail in `azd up`.
- **Register providers first.** This prevents 409 conflicts during deployment.
- **Same agent, different skills.** The agent loaded `n8n-azure` and adapted automatically.

---

## Assignment

1. Ask the agent: *"How would I add a custom domain to my n8n deployment?"*
2. Ask Copilot to extend `n8n-workflows/github-zen.json` with a Set node that adds the current time to the response, then rerun `node scripts/run-n8n-workflow.mjs` and open the new execution in n8n.
3. When you're done, continue to Cleanup below.

---

## Cleanup

> [!CAUTION]
> This command permanently deletes the deployment and its PostgreSQL data. Export each workflow that you want to keep before you continue.

Read and save the resource group name before deletion:

```text
azd env get-value RESOURCE_GROUP_NAME
```

Run the cleanup from the repository root on the host machine:

```text
azd down --force --purge
```

PostgreSQL deletion can take 3–5 minutes. After the command exits successfully, verify the deletion:

```text
az group exists --name <resource-group-name>
```

The command must return `false`.

---

## What's Next

**Take it home:** the same agent deploys other open-source apps. Ask `@oss-to-azure-deployer` *"How would I deploy Uptime Kuma to Azure?"* and compare its plan with this one.

Explore the other journeys:

- [AIMarket](../aimarket/README.md) — full-stack build from a PLAN.md spec with Foundry
- [Superset](../superset/README.md) — AKS, init containers (higher cost)
- [Grafana](../grafana/README.md) — the simplest Container Apps deploy

> 📚 **All journeys:** [Back to root README](../../README.md#agentic-journeys)

---

## Resources

- [n8n Documentation](https://docs.n8n.io/)
- [Azure Container Apps](https://learn.microsoft.com/azure/container-apps/)
- [Azure Database for PostgreSQL](https://learn.microsoft.com/azure/postgresql/)
- [Azure Developer CLI](https://learn.microsoft.com/azure/developer/azure-developer-cli/)
