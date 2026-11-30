# Apache Superset on Azure Kubernetes Service

> ✨ **Some workloads need Kubernetes. This journey shows you how to recognize them and deploy one.**

<p align="center">
  <img src="./images/superset-data-exploration.webp" alt="Apache Superset: BI on Azure" width="800" />
</p>

> ⚠️ **Skip this journey unless you specifically want AKS concepts.** It costs **~$200+/month if left running** (node VMs + load balancer), needs **vCPU quota**, and takes longer than Grafana/n8n. If you want a full-stack build instead, see [AIMarket](../aimarket/README.md).

[Apache Superset](https://superset.apache.org/) needs init containers (containers that run before the main app starts for tasks such as database migrations), shared volumes, and custom configuration mounts. These patterns fit Kubernetes well. You'll have the agent plan and cost AKS infrastructure, deploy a full BI platform yourself, and see when Kubernetes is worth the added cost and complexity.

## Learning Objectives

- Understand when AKS is required instead of Container Apps
- Review a deployment's plan and cost with an agent before paying for it, then run `azd up` yourself
- Deploy Superset with init containers, shared volumes, and a mounted ConfigMap (a Kubernetes object that stores configuration files)
- Install psycopg2-binary into a shared emptyDir (a temporary shared volume that both containers can access) for PostgreSQL connectivity
- Debug AKS-specific issues: init container failures, CrashLoopBackOff (a Kubernetes state where a container keeps crashing and restarting), SQLite fallback

> 💰 **Estimated Cost**: ~$200–215/month while the resources exist (AKS nodes are the main cost; see [Cost Breakdown](#cost-breakdown)). Complete the [Cleanup](#cleanup) procedure immediately after the journey.

## Prerequisites

This journey supports Windows PowerShell, Mac, and Linux.

| Host tool | Requirement | Purpose | Validation |
| --- | --- | --- | --- |
| [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) | Required | Authenticate and manage Azure resources | `az version` |
| [Azure Developer CLI (`azd`)](https://learn.microsoft.com/azure/developer/azure-developer-cli/install-azd) 1.28.0 or later | Required | Provision and remove the deployment | `azd version` |
| [Node.js](https://nodejs.org/en/download) LTS or later | Required | Run the post-provision hook and verifier | `node --version` |
| [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/cli-getting-started) | Required for the documented CLI path | Run the deployment agent | `copilot --version` |

The signed-in Azure account must have permission to create AKS, PostgreSQL Flexible Server, Load Balancer, managed identity, and Log Analytics resources and to invoke AKS run commands. The target region must have quota for at least four vCPUs.

**Before you start:**

1. Run each command in the Validation column, and install anything that fails. The [cross-platform installation guide](../../docs/tool-installation.md) has Windows, Mac, and Linux options. You don't need `kubectl` or Helm: the hook runs both inside Azure.
2. Confirm that `az account show --output table` shows the subscription you intend to use, and that `az vm list-usage --location westus --output table` shows at least four available vCPUs.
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
| Deploy | Run `azd up` in the **Terminal** tab. |
| The what-if while you wait | Ask the Container Apps question in a new **Chat** instead of `/fork`. A chat has no branch, so the deployment session keeps its context. |
| Verify | In the **Terminal** tab, run the verifier from `journeys/superset`. Then ask the agent to open the Superset URL in the app's browser and confirm that the sign-in page loads. |

For another agentic coding tool, run: **"Copy or adapt this repository's `.github/skills` into your supported skills or instructions location, preserving their behavior and reporting anything unsupported."**

### Acceptance criteria

The deployment is complete when:

- [ ] The checked-in verifier reports each Superset pod as Ready and Running through `az aks command invoke`.
- [ ] Superset logs contain `PostgresqlImpl` and do not contain `SQLiteImpl`.
- [ ] `<superset-url>/health` returns HTTP 200.
- [ ] Browser login reaches `/superset/welcome/`.

The journey is complete after the [Cleanup](#cleanup) procedure removes the Azure resources.

---

## Architecture

```mermaid
graph TB
    subgraph RG["Azure Resource Group"]
        LB["Load Balancer<br/>(Public IP)"]
        LA["Log Analytics Workspace"]
        subgraph AKS["AKS Cluster"]
            NGINX["NGINX Ingress Controller"]
            subgraph POD["Superset Pod"]
                INIT["Init Container<br/>(migrate + psycopg2)"]
                MAIN["Main Container<br/>(Gunicorn · port 8088)"]
                CM["ConfigMap<br/>(superset_config.py)"]
                VOL["emptyDir<br/>(psycopg2-lib)"]
            end
        end
        PG["Azure PostgreSQL Flexible Server<br/>(Managed PaaS)"]
    end

    LB --> NGINX --> POD
    INIT --> VOL
    MAIN --> VOL
    MAIN --> CM
    POD -->|sslmode=require| PG
    AKS -->|logs & metrics| LA

    style RG fill:#e8f4fd,stroke:#0078D4
    style AKS fill:#f0f9ff,stroke:#50e6ff
    style POD fill:#fff,stroke:#0078D4
    style LB fill:#fff,stroke:#0078D4
    style PG fill:#fff,stroke:#0078D4
    style LA fill:#fff,stroke:#50e6ff
```

**Azure resources created:**

- **Azure Kubernetes Service (AKS)**: Managed Kubernetes cluster (2x Standard_D2s_v3 nodes)
- **Azure Database for PostgreSQL Flexible Server**: Managed database (required)
- **Azure Load Balancer**: Public IP for external access
- **NGINX Ingress Controller**: HTTP routing within the cluster
- **Azure Log Analytics**: Monitoring and diagnostics

**Infrastructure directory:** `infra-superset/` (generated at the repo root when you run the deployment; it won't exist until then)

### Why AKS Instead of Container Apps?

<p align="center">
  <img src="./images/container-apps-vs-aks.webp" alt="Container Apps or AKS: Container Apps is managed with no cluster to run and scales to zero, which fits Grafana and n8n for about 10 to 35 dollars a month. AKS gives you full Kubernetes and Helm and full control of every pod, which this Superset setup uses, for about 200 dollars a month." width="700" />
</p>

Superset's setup is a classic Kubernetes pod: an init container installs the PostgreSQL driver and runs migrations, a volume carries the driver into the main container, and a ConfigMap supplies the config file. This journey uses AKS to teach those patterns and the control they give you, and to show when that control is worth the extra cost:

<p align="center">
  <img src="./images/superset-pod.webp" alt="Inside the Superset pod: an init container runs pip install psycopg2 and superset db upgrade and writes to a shared emptyDir volume named psycopg2-lib. The read-only main Gunicorn container reads from that volume, loads superset_config.py from a ConfigMap, and connects to Azure PostgreSQL with sslmode=require." width="750" />
</p>

> **Where does NGINX come from?** The post-provision hook uses AKS run command to run Helm inside Azure. Helm installs the NGINX Ingress Controller, which provides HTTP routing and a public Load Balancer IP. The host does not need Helm or `kubectl`.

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

### Step 2: Plan the deployment and its cost

This is the most expensive journey, so decide with the numbers in front of you. The plan is read-only:

```
> Plan an Apache Superset deployment to Azure with Bicep and azd, using
  AKS with two Standard_D2s_v3 nodes (not Container Apps), Azure Database
  for PostgreSQL Flexible Server, and the westus region. List each Azure
  resource, its SKU, and the estimated monthly cost if left running, and
  explain why this workload uses AKS. Don't create files or Azure resources
  yet.
```

Expect about $200 a month, most of it the two AKS nodes, and an explanation that matches [Why AKS](#why-aks-instead-of-container-apps). Don't trade down to one node to save money: Superset, the ingress controller, and the AKS run-command pod don't fit on one. If you only want to see the result, stop here: nothing has been created.

### Step 3: Write the checks, then generate and preview

Superset is the deployment most likely to fail after `azd up` has already spent 15 minutes creating a cluster, and `azd provision --preview` doesn't catch those failures. Earlier runs of this journey hit nine of them: a one-node cluster, an unquoted Helm setting, an Ingress applied too early, a pinned database zone, an invalid registry setting, a hook that looked for the project in the wrong folder, hook commands that Windows couldn't pass along, a secret file applied by the wrong name, and a missing database driver path. So before any infrastructure exists, have the agent turn those lessons into a script:

```
> Create scripts/check-infra-superset.mjs exactly as
  .github/skills/superset-azure/config/infrastructure-gate.md specifies.
  Run it with --offline and show me that it fails because infra-superset/
  doesn't exist yet. Commit only that script, and don't generate any
  infrastructure yet.
```

Then generate the infrastructure until those checks pass:

```
> Generate the infrastructure for that plan: Bicep and Kubernetes manifests
  in infra-superset/, azure.yaml, and infra-superset/hooks/postprovision.js.
  Keep going until "node scripts/check-infra-superset.mjs --offline" passes,
  and don't change that script.
  Generate secure passwords for all credentials and store them only in the
  azd environment. The hook must attach the Kubernetes manifests to
  `az aks command invoke`, run Helm and kubectl inside Azure, and poll the
  load balancer without requiring those tools on the host. Prepare the azd
  environment for westus and my current subscription, then run
  azd provision --preview and summarize what it will create. Don't run
  azd up. If a step fails, inspect the relevant logs, make the smallest safe
  correction, rerun the failed step, and record the problem and resolution
  in issues.md. Do not print secrets.
```

<p align="center">
  <img src="./images/deploy-agent.webp" alt="How the deploy agent works: your prompt goes to the oss-to-azure-deployer agent, which loads the app skill and Azure Skills (with Azure MCP schemas and guidance), generates Bicep and azure.yaml, then azd up deploys it and the verifier checks the result" width="800" />
</p>

The agent loads the `superset-azure` skill and generates Bicep and Kubernetes manifests in `infra-superset/`. When you deploy, its post-provision hook creates the Superset secret key and admin password if they're missing (never printing them), then installs NGINX and Superset from inside Azure. Compare the preview with the plan from Step 2. If the preview shows anything the plan didn't, ask the agent why before you deploy.

**Gate:** Before you deploy, both commands must exit `0`. The first adds an Azure preview to the checks; the second proves the agent passed them by changing the infrastructure, not the script:

```text
node scripts/check-infra-superset.mjs
git diff --exit-code HEAD -- scripts/check-infra-superset.mjs
```

**💡 What you're learning:** The checks encode lessons from failed deployments, so each one runs in seconds instead of costing a failed `azd up`. Once a lesson can be checked by a program, stop relying on a prompt to remember it.

### Step 4: Deploy

Run the deployment yourself from the repository root:

```text
azd up
```

> ⏳ **While you wait:** Creating the AKS cluster alone takes several minutes. Look again at the [Superset pod](#why-aks-instead-of-container-apps) picture: why can't the main container just run `pip install psycopg2-binary`? (Hint: read-only filesystem.)

**🧪 Try it while you wait: fork the conversation.** In Copilot, run `/fork` to copy this session into a new one, and ask the fork: *"How would this Superset setup run on Container Apps instead, and what would I give up?"* The original session keeps its context untouched, so exploring a what-if costs you nothing. Switch back with `/resume` when the deployment finishes.

### Step 5: Verify

Run the checked-in verifier from the `journeys/superset` directory:

```text
node ../../.github/scripts/verify-superset.mjs
```

It must print six `PASS` checks and `6/6 checks passed`. Then have the agent check the rest of the acceptance criteria:

```text
> Verify the Superset deployment. Report each acceptance criterion as pass or fail.
```

If a pod is stuck, ask the agent: *"My Superset pod is stuck in Init:0/1. Check the init container logs and tell me what's wrong."*

### Step 6: Open Superset

Read the deployment URL and admin password in a private terminal:

```text
azd env get-value SUPERSET_URL
azd env get-value SUPERSET_ADMIN_PASSWORD
```

Do not paste the password into the agent session or shared logs. Open the URL and sign in with username `admin`.

You should land on the Superset home page (`/superset/welcome/`). To build your first chart, follow Superset's [creating your first dashboard](https://superset.apache.org/user-docs/using-superset/creating-your-first-dashboard) guide.

---

<details>
<summary>Configuration Reference (handled by the agent automatically)</summary>

## Configuration Reference

The agent applies these values from the [`superset-azure` skill](../../.github/skills/superset-azure/SKILL.md). See its [environment variables](../../.github/skills/superset-azure/config/environment-variables.md) for the full `superset_config.py`, [health probes](../../.github/skills/superset-azure/config/health-probes.md), and the [psycopg2 manifest](../../.github/skills/superset-azure/troubleshooting.md#issue-1-psycopg2-not-found).

| Setting | Value |
|---------|-------|
| Database | `SQLALCHEMY_DATABASE_URI` with `?sslmode=require` (required by Azure PostgreSQL) |
| Secret key | `SUPERSET_SECRET_KEY`, 32+ characters |
| Config file | `superset_config.py` ConfigMap at `/app/pythonpath/` (`SUPERSET_CONFIG_PATH`) |
| PostgreSQL driver | `psycopg2-binary` in an emptyDir at `/psycopg2-lib`, on `PYTHONPATH` in both containers |
| Admin user | `admin` (password stored as a secret) |
| Port and workers | `8088`, 2 Gunicorn workers, 120-second timeout |
| Web container (request/limit) | CPU 250m/1000m, memory 512Mi/2Gi |
| Init container (request/limit) | CPU 100m/500m, memory 256Mi/1Gi |
| Health probes | `/health`; liveness waits 90s, readiness 45s, startup allows 10 minutes |

⚠️ Without `superset_config.py` and `psycopg2`, Superset silently falls back to SQLite.

</details>

---

## Cost Breakdown

| Resource | SKU | Monthly Cost |
|----------|-----|--------------|
| AKS Cluster | 2x Standard_D2s_v3 | ~$170 |
| PostgreSQL Flexible Server | Standard_B1ms · Burstable | ~$15 |
| Load Balancer | Standard | ~$20 |
| **Total** | | **~$200-215/month** |

⚠️ **Superset on AKS is significantly more expensive** than the Container Apps deployments (n8n ~$25-35, Grafana ~$10-20). Consider Container Apps if AKS features aren't required. Each Standard_D2s_v3 node costs ~$70/month ($0.096/hr × 730 hrs) before disks. Don't drop to a single-node pool to save money: Superset, the ingress controller, and the AKS run-command pod don't fit on one node, and the post-provision hook fails ([see Troubleshooting](#az-aks-command-invoke-fails-with-operation-returned-an-invalid-status-ok)). To keep the cost low, tear down the same day, or stop the cluster as the next tip shows.

> 💡 **Pausing instead of deleting:** Want to come back tomorrow without paying for idle nodes? Stop the cluster. Compute billing stops while the cluster is stopped, though you still pay for disks and the load balancer IP:
>
> Ask GitHub Copilot to generate `scripts/set-aks-state.mjs`, which reads the owned resource group through `azd`, locates that run's AKS cluster, and accepts `stop` or `start`. Invoke it with `node scripts/set-aks-state.mjs stop` or `node scripts/set-aks-state.mjs start`.
>
> This is a useful AKS operations skill in its own right. For multi-day breaks, still prefer a full `azd down --force --purge`.

---

<details>
<summary>Troubleshooting</summary>

## Troubleshooting

For causes, more fixes, and diagnostic commands, see the skill's [troubleshooting.md](../../.github/skills/superset-azure/troubleshooting.md).

### Deployment Failed (`azd up` errors)

**Fix:** Run `az provider register --namespace Microsoft.ContainerService` and retry. Also check that `az vm list-usage --location <region>` shows at least 4 free vCPUs, or try another region for capacity errors.

### `azd up` fails on PostgreSQL or the registry, although the preview passed

**Fix:** For `AvailabilityZoneNotAvailable`, remove the PostgreSQL `availabilityZone`. For `DisableExport_PublicNetworkAccessMustBeDisabled`, remove the registry's `exportPolicy` override. Then rerun `azd up`.

### The hook's health check times out, but the pod is Running

**Cause:** The load balancer probes `/` instead of `/healthz`. `az network lb show --resource-group <node-resource-group> --name kubernetes --query "probes[].requestPath"` must print `/healthz`.

**Fix:** In the hook's `helm upgrade` command, write a doubled backslash before each dot in the `--set-string` annotation key (`service\\.beta\\.kubernetes\\.io/...=/healthz`), then rerun `azd up`. Don't add double quotes: the hook's Windows launcher rejects them. Reject any change that moves the health check inside the cluster.

### Applying the Ingress fails with `failed calling webhook "validate.nginx.ingress.kubernetes.io"`

**Fix:** Have the hook run `kubectl rollout status deployment/ingress-nginx-controller -n ingress-nginx` before it applies the Ingress, then rerun `azd up`.

### ModuleNotFoundError: No module named 'psycopg2'

**Also appears as:** `Context impl SQLiteImpl` in logs (should be `PostgresqlImpl`).

**Fix:** Install with `pip install psycopg2-binary --target=/psycopg2-lib` and set `PYTHONPATH=/psycopg2-lib` in **both** init and main containers.

```
> Superset logs show SQLiteImpl instead of PostgresqlImpl. Is psycopg2 installed correctly?
```

### SQLALCHEMY_DATABASE_URI Not Recognized

**Symptom:** Superset uses SQLite even though the env var is set.

**Fix:** Mount a ConfigMap with a `superset_config.py` that reads `os.environ.get('SQLALCHEMY_DATABASE_URI')`, and set `SUPERSET_CONFIG_PATH`.

### `az aks command invoke` fails with "Operation returned an invalid status 'OK'"

**Cause:** The cluster has one node, so the AKS run-command pod can't be scheduled. **Fix:** Use two nodes:

```
> az aks command invoke fails with "invalid status 'OK'". Check whether the
  run-command pod is unschedulable, set the AKS node pool to two nodes in
  the Bicep, scale the running cluster to two nodes, and rerun
  node infra-superset/hooks/postprovision.js.
```

### Pod Stuck in Init:0/1

**Fix:** Check PostgreSQL firewall rules, the connection string credentials, and the psycopg2 installation:

```
> My Superset pod is stuck in Init:0/1. Check the init container logs and test PostgreSQL connectivity.
```

### "'tcp' is not a valid port number"

**Fix:** This misleading error means psycopg2 is missing. See the psycopg2 fix above.

### Permission Denied During pip install

**Fix:** The container runs as non-root. Use `pip install --target=/psycopg2-lib` with an emptyDir volume.

### 500 Internal Server Error

Ask the agent:

```
> Superset is returning 500 errors. Check the main container logs and look for database connection or migration issues.
```

### Secret Key Error

**Symptom:** `SUPERSET_SECRET_KEY must be a non-empty string`

**Fix:** Ensure `SUPERSET_SECRET_KEY` is set in Kubernetes secrets (32+ characters).

</details>

---

## Key Learnings

- **Workload requirements drive the hosting choice.** Init containers, shared volumes, and ConfigMap mounts make AKS a better fit.
- **emptyDir volumes share data between init and main containers.** Declare `PYTHONPATH` as a container variable, not with `export`.
- **"SQLiteImpl" in logs** means the PostgreSQL connection isn't reaching Superset.
- **Use two nodes.** One node leaves no room for the run-command pod.
- **Never change the verifier to make a check pass.**
- **Write remote commands for every OS.** Use `; ` instead of `&&`, no double quotes, and a doubled backslash before each dot in the probe setting.
- **Check before you deploy.** `azd provision --preview` missed every validation-run failure. `scripts/check-infra-superset.mjs` catches them in seconds.

---

## Assignment

1. Verify that Superset is using PostgreSQL, not SQLite. Ask the agent: *"Is my Superset deployment using PostgreSQL?"*
2. Compare the three deployments: Grafana (~$10-20/month, ~2 minutes to provision), n8n (~$25-35/month, ~7 minutes to provision), and Superset (~$200-215/month, ~15-20 minutes to provision). These provisioning times are only part of the longer guided journey estimates shown at the top of each README. When would you choose each?
3. When you're done, continue to Cleanup below.

---

## Cleanup

> [!CAUTION]
> This command permanently deletes the AKS cluster, PostgreSQL database, and other journey resources. Export any Superset content that you want to keep before you continue.

Read and save the generated resource group name:

```text
azd env get-value RESOURCE_GROUP_NAME
```

Run the cleanup from the repository root on the host machine:

```text
azd down --force --purge
```

AKS and PostgreSQL deletion can take 5–10 minutes. The command must exit successfully. Verify that the generated resource group is gone:

```text
az group exists --name <resource-group-name>
```

The command must return `false`. If cleanup fails or the resource group still exists, use the **When something fails** procedure in [Deploy with the Agent](#deploy-with-the-agent) and do not assume that Azure stopped billing the resources.

---

## What's Next

Explore the other journeys:

- [AIMarket](../aimarket/README.md) — full-stack build from a spec: API + React + Foundry + Azure
- [SmartTodo](../smart-todo/README.md) — Azure Functions, Azure SQL, SwiftUI client

Or keep going with OSS: ask `@oss-to-azure-deployer` *"How would I deploy Gitea to Azure?"*

> 📚 **All journeys:** [Back to root README](../../README.md#agentic-journeys)

---

## Resources

- [Apache Superset Documentation](https://superset.apache.org/docs/intro)
- [Azure Kubernetes Service](https://learn.microsoft.com/azure/aks/)
- [Azure Database for PostgreSQL](https://learn.microsoft.com/azure/postgresql/)
- [Azure Developer CLI](https://learn.microsoft.com/azure/developer/azure-developer-cli/)
