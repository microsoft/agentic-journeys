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

> [!NOTE]
> GitHub Copilot CLI is the documented and validated command-line path. You may adapt the deployment prompt for another agentic coding tool. For another tool, run: **"Copy or adapt this repository's `.github/skills` into your supported skills or instructions location, preserving their behavior and reporting anything unsupported."**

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

### Environment Variables

| Variable | Value | Description |
|----------|-------|-------------|
| `SQLALCHEMY_DATABASE_URI` | `postgresql://...?sslmode=require` | Full PostgreSQL connection string |
| `SUPERSET_SECRET_KEY` | (32+ char string) | Flask secret key for session signing |
| `SUPERSET_CONFIG_PATH` | `/app/pythonpath/superset_config.py` | Path to config file |
| `PYTHONPATH` | `/psycopg2-lib` | Include psycopg2 installation location |
| `ADMIN_USERNAME` | `admin` | Admin username |
| `ADMIN_PASSWORD` | (secret) | Admin password |
| `SUPERSET_WEBSERVER_PORT` | `8088` | Default Superset port |
| `GUNICORN_WORKERS` | `2` | Number of Gunicorn workers |
| `GUNICORN_TIMEOUT` | `120` | Request timeout in seconds |

**Critical:** Azure PostgreSQL requires `?sslmode=require` in the connection string.

### superset_config.py (Required)

⚠️ **Superset does not read environment variables directly for database configuration.** Create a `superset_config.py` file that maps the environment variables to Superset's configuration:

```python
import os

SQLALCHEMY_DATABASE_URI = os.environ.get(
    'SQLALCHEMY_DATABASE_URI',
    'sqlite:////app/superset_home/superset.db'
)
SECRET_KEY = os.environ.get('SUPERSET_SECRET_KEY', 'change-me')

WTF_CSRF_ENABLED = True
WTF_CSRF_EXEMPT_LIST = []
WTF_CSRF_TIME_LIMIT = 60 * 60 * 24 * 365  # 1 year, extended for long dashboard sessions

FEATURE_FLAGS = {
    "DASHBOARD_NATIVE_FILTERS": True,
    "DASHBOARD_CROSS_FILTERS": True,
    "ENABLE_TEMPLATE_PROCESSING": True,
}
```

This is deployed as a Kubernetes ConfigMap mounted at `/app/pythonpath/`.

### psycopg2 Installation (Critical)

The official `apache/superset:latest` image does not include `psycopg2` for PostgreSQL. Without it, Superset silently falls back to SQLite.

**Solution:** Install to an emptyDir volume shared between init and main containers:

```yaml
volumes:
- name: psycopg2-install
  emptyDir: {}

initContainers:
- name: superset-init
  command: ["/bin/sh", "-c"]
  args:
    - |
      pip install psycopg2-binary --target=/psycopg2-lib
      PYTHONPATH=/psycopg2-lib superset db upgrade
      PYTHONPATH=/psycopg2-lib superset fab create-admin ... || true
      PYTHONPATH=/psycopg2-lib superset init
  volumeMounts:
  - name: psycopg2-install
    mountPath: /psycopg2-lib

containers:
- name: superset
  env:
  - name: PYTHONPATH
    value: "/psycopg2-lib"
  volumeMounts:
  - name: psycopg2-install
    mountPath: /psycopg2-lib
```

### Container Resources

| Component | CPU Request | CPU Limit | Memory Request | Memory Limit |
|-----------|-------------|-----------|----------------|--------------|
| Superset Web | 250m | 1000m | 512Mi | 2Gi |
| Init Container | 100m | 500m | 256Mi | 1Gi |

### Health Probes

Superset takes **60-90+ seconds** to start due to database migrations and Flask initialization.

| Probe | Initial Delay | Period | Failure Threshold | Max Wait |
|-------|---------------|--------|-------------------|----------|
| Startup | n/a | 10s | 60 | 10 minutes |
| Liveness | 90s | 15s | 5 | n/a |
| Readiness | 45s | 10s | 5 | n/a |

Health endpoint: `GET /health` → `{"status": "OK"}` (HTTP 200)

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

### Deployment Failed (`azd up` errors)

**Common causes:**
1. **Provider not registered**: Run `az provider register --namespace Microsoft.ContainerService` and retry
2. **Subscription quota exceeded**: Check your VM quota with `az vm list-usage --location <region>`. AKS needs at least 4 vCPUs.
3. **Region capacity**: Try a different region if you see capacity errors

### `azd up` fails on PostgreSQL or the registry, although the preview passed

`azd provision --preview` doesn't run every Azure validation, so some errors only appear in `azd up`. Two seen in validation runs:

- `AvailabilityZoneNotAvailable`: the Bicep pins PostgreSQL to availability zone `1`, which isn't available for every subscription in `westus`. Remove the `availabilityZone` property.
- `DisableExport_PublicNetworkAccessMustBeDisabled`: the registry disables exports while public access is on. Remove the `exportPolicy` override.

Both are one-line fixes. Use the "When something fails" prompt, then rerun `azd up`; it keeps the resources that already succeeded.

### The hook's health check times out, but the pod is Running

**Cause:** The Azure load balancer probes `/` instead of `/healthz`, gets a 404, and drops every public request, even though Superset answers inside the cluster. This happens when the ingress annotation that sets the probe path loses its backslashes in the remote shell that `az aks command invoke` uses.

**Check:** `az network lb show --resource-group <node-resource-group> --name kubernetes --query "probes[].requestPath"` must print `/healthz`.

**Fix:** Put double quotes around the whole `--set-string` value in the hook's `helm upgrade` command, then rerun `azd up`. If the agent instead moves the health check inside the cluster, reject that change: the verifier checks the public URL because that's what you'll use.

### Applying the Ingress fails with `failed calling webhook "validate.nginx.ingress.kubernetes.io"`

**Cause:** The hook applied the Ingress seconds after installing NGINX, before its admission webhook had an endpoint. It's a race, so it doesn't happen every time.

**Fix:** Use the "When something fails" prompt. The fix is to wait with `kubectl rollout status deployment/ingress-nginx-controller -n ingress-nginx` before applying the Ingress, then rerun `azd up`.

### ModuleNotFoundError: No module named 'psycopg2'

**Also appears as:** `Context impl SQLiteImpl` in logs (should be `PostgresqlImpl`).

**Cause:** psycopg2-binary not installed or not in PYTHONPATH.

**Fix:** Install with `pip install psycopg2-binary --target=/psycopg2-lib` and set `PYTHONPATH=/psycopg2-lib` in **both** init and main containers.

Ask the agent to diagnose:

```
> Superset logs show SQLiteImpl instead of PostgresqlImpl. Is psycopg2 installed correctly?
```

That log pattern points to a missing psycopg2 installation or `PYTHONPATH` setting. Ask the agent to check both containers.

### SQLALCHEMY_DATABASE_URI Not Recognized

**Symptom:** Superset uses SQLite even though the env var is set.

**Cause:** Superset doesn't read env vars directly. It needs `superset_config.py`.

**Fix:** Create a ConfigMap with `superset_config.py` that reads `os.environ.get('SQLALCHEMY_DATABASE_URI')`, mount it, and set `SUPERSET_CONFIG_PATH`.

### `az aks command invoke` fails with "Operation returned an invalid status 'OK'"

**Cause:** The AKS run-command pod couldn't be scheduled, almost always because the cluster has one node and Superset and the ingress controller already use its CPU. The CLI hides the real reason.

**Fix:** Ask the agent to set the node pool to two nodes in `infra-superset/` and scale the running cluster to match, then rerun the hook:

```
> az aks command invoke fails with "invalid status 'OK'". Check whether the
  run-command pod is unschedulable, set the AKS node pool to two nodes in
  the Bicep, scale the running cluster to two nodes, and rerun
  node infra-superset/hooks/postprovision.js.
```

### Pod Stuck in Init:0/1

**Possible causes:**
1. PostgreSQL not reachable: check firewall rules
2. Wrong credentials: verify connection string
3. psycopg2 not installed: see above

Ask the agent to diagnose:

```
> My Superset pod is stuck in Init:0/1. Check the init container logs and test PostgreSQL connectivity.
```

### "'tcp' is not a valid port number"

**Misleading error.** Despite the wording, this is caused by a missing psycopg2 installation. See the fix above.

### Permission Denied During pip install

**Cause:** The Superset container runs as non-root with read-only virtualenv.

**Writable locations:** `/psycopg2-lib` (emptyDir), `/tmp`, `/app/superset_home/.local/`

**Fix:** Always use `pip install --target=/psycopg2-lib` with an emptyDir volume.

### 500 Internal Server Error

**Check:**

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

- **Workload requirements drive the hosting choice.** Superset's init containers, shared volumes, and ConfigMap mounts make AKS a better fit than Container Apps.
- **emptyDir volumes share data between init and main containers.** This is the pattern for installing runtime dependencies.
- **"SQLiteImpl" in logs means misconfiguration.** If you see this, the PostgreSQL connection string isn't reaching Superset.

---

<details>
<summary>Lessons from validation runs</summary>

## Lessons from Validation Runs

This journey was validated end to end several times, and it's the one most likely to fail after `azd up` has already spent 15 minutes creating a cluster. Each rule below exists because a run broke without it, and `azd provision --preview` caught none of them:

- **`az aks command invoke` failed with `invalid status 'OK'`.** On one node, Superset and NGINX left no room for the run-command pod. Hence: two nodes.
- **The public URL timed out while the pod was healthy.** An unquoted Helm setting lost its backslashes in the remote shell, so the load balancer probed `/` and dropped all traffic. The agent's first "fix" moved the verifier's check inside the cluster so it would pass. Hence: the setting is quoted, and a fix may never change the checked-in verifier.
- **Applying the Ingress failed intermittently.** The hook applied it before NGINX's admission webhook had an endpoint. Hence: the hook waits for the controller first.
- **`azd up` failed on the database and the registry.** The Bicep pinned PostgreSQL to an availability zone that isn't offered everywhere, and combined registry settings that Azure rejects. Hence: no pinned zone, and no disabled export policy with public access.
- **The same hook failed on Windows four ways.** Its commands to `az aks command invoke` used double quotes and `&&`, which the Windows launcher rejects, and Helm's banner made `az` crash on a Windows console. Fixing the quotes then broke the load balancer setting again. Hence: remote commands use `; ` instead of `&&` and no quotes, and the setting's dots use a doubled backslash, which works on every OS.
- **The hook failed with only `azd failed (1)`.** It resolved the repository root one folder too high, so its `azd` commands ran in the wrong place. Hence: the hook supports `--dry-run`, which prints the root it found.
- **A secret never reached the cluster, and a check couldn't import the database driver.** `az aks command invoke` keeps only a file's base name, so a randomly named secret file didn't match the name the hook applied. `PYTHONPATH` set with `export` in the start command was invisible to `kubectl exec`. Hence: fixed file names inside a random folder, and `PYTHONPATH` declared as a container variable.
- **Nine failures, one lesson.** Every rule above is now a check in `scripts/check-infra-superset.mjs`, which you write before the infrastructure. It catches each of them in seconds.

</details>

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
