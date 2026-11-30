# AIMarket

> ✨ **Build a full-stack marketplace from a spec document, with AI features from search to checkout.**

<p align="center">
  <img src="./images/aimarket-marketplace.webp" alt="AIMarket — AI-Powered Marketplace" width="800" />
</p>

In this journey, you'll build AIMarket, a lightweight marketplace with semantic product search and a shopping assistant. You'll use a shared spec to guide GitHub Copilot as it scaffolds the API and React storefront, then inspect, test, refine, and deploy the result to Azure.

## Learning Objectives

- Use a spec as shared context for GitHub Copilot to scaffold an application
- Build a REST API in Node.js, Python, .NET, or Java
- Build a React storefront that consumes the API
- Add semantic product search with Azure AI Search
- Build an AI shopping assistant with Microsoft Foundry
- Hand a feature to the Copilot cloud agent, then review its pull request with Copilot code review
- Deploy the full stack to Azure Container Apps using `azd`

> 💰 **Estimated Cost**: ~$100–115/month while the resources exist (AI Search Basic is approximately $75 of that cost; see [Cost Breakdown](#cost-breakdown)). Complete the [Cleanup](#cleanup) procedure when you finish the journey.

## Prerequisites

This journey supports Mac, Linux, and Windows.

| Host tool | Requirement | Purpose | Validation |
| --- | --- | --- | --- |
| [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) | Required | Authenticate and manage Azure resources | `az version` |
| [Azure Developer CLI (`azd`)](https://learn.microsoft.com/azure/developer/azure-developer-cli/install-azd) 1.28.0 or later | Required | Provision and remove the deployment | `azd version` |
| [Node.js](https://nodejs.org/en/download) LTS or later | Required | Build the frontend, run hooks, and provide the default API runtime | `node --version` |
| [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/cli-getting-started) | Required for the documented CLI path | Run the coding agent | `copilot --version` |
| [GitHub CLI (`gh`)](https://cli.github.com/) | Required only for the cloud-agent issue and pull-request path | Create issues and manage pull requests | `gh auth status` |
| [Python](https://www.python.org/downloads/) 3.10+, [.NET](https://dotnet.microsoft.com/download) 8+, or [Eclipse Temurin JDK](https://adoptium.net/temurin/releases/?version=25) 25 LTS or later | Required only when selected instead of the default Node.js API | Run the selected API stack | `python --version`, `dotnet --version`, or `java --version` |

**Before you start:**

1. Run each Validation command that applies to you, and install anything that fails. The [cross-platform installation guide](../../docs/tool-installation.md) has Windows, Mac, and Linux options.
2. Confirm that `az account show --output table` shows the subscription you intend to use.
3. Run `azd config set auth.useAzCliAuth true`, so `azd` reuses your Azure CLI sign-in.
4. Inside `copilot`, install the Azure Skills plugin once: `/plugin marketplace add microsoft/azure-skills`, then `/plugin install azure@azure-skills`.

### In the Copilot app

Every prompt in this guide also works in the [GitHub Copilot app](https://github.com/features/ai/github-app). Use this table to find each feature:

| Step | In the Copilot app |
| --- | --- |
| Open the workspace | After Phase 1 creates `aimarket-workspace`, select **+** next to **Projects**, select **Open folder**, and choose `aimarket-workspace`. Start a session with **Current checkout**. |
| Accept the repository configuration | When the app asks, review and accept `.github/github-app.yml`. It tells the agent to work in `journeys/aimarket`, installs dependencies when a session starts, and adds **Run API** and **Run storefront** scripts. |
| Install the Azure plugin | Open **Customize** → **Plugins**, add the `microsoft/azure-skills` marketplace with **Manage marketplaces**, then install `azure`. |
| Plan mode and `/diff` | Select **Plan** in the mode menu. Review uncommitted changes in the **Changes** tab. |
| Run the app (Phases 1 and 2) | Run **Run API**, then **Run storefront**. The app opens the storefront at `http://localhost:5173` in its browser. For a Python, .NET, or Java API, start the API in the **Terminal** tab with the command in `api/README.md`. |
| Review the cloud agent's pull request (Phase 3) | Open the pull request in the app to read the diff, the review comments, and the CI checks in one place. |
| Shell commands | Use the **Terminal** tab. |

For another agentic coding tool, run: **"Copy or adapt this repository's `.github/skills` into your supported skills or instructions location, preserving their behavior and reporting anything unsupported."**

### Acceptance criteria

The local application is complete when:

- [ ] `GET /api/health` returns HTTP 200.
- [ ] The product grid shows all 10 seed products and every product image loads.
- [ ] Placing an order decrements inventory.
- [ ] Semantic search returns relevant catalog products.
- [ ] The chat assistant mentions a real catalog product and does not invent products.

The Azure deployment is complete when the checked-in verifier passes against the deployed API and storefront.

The journey is complete after the [Cleanup](#cleanup) procedure removes the Azure resources.

---

## Architecture

```mermaid
graph TB
    subgraph Clients
        WEB["Web Browser<br/>(Product Grid · Search · Cart · Chat)"]
    end

    subgraph RG["Azure Resource Group"]
        LA["Log Analytics Workspace"]
        APM["Application Insights"]
        ACR["Azure Container Registry"]
        subgraph CAE["Container Apps Environment"]
            API["AIMarket API<br/>(Your language · REST)<br/>SQLite by default · ephemeral<br/>System-assigned identity"]
            FRONTEND["Storefront<br/>(React · Port 80)<br/>System-assigned identity"]
        end
        DB["Optional cloud database<br/>(Cosmos DB or PostgreSQL · not provisioned by default)"]
        SEARCH["Azure AI Search<br/>(Semantic Product Discovery)"]
        AOAI["Microsoft Foundry<br/>(gpt-5-mini · Shopping Assistant)"]
    end

    WEB -->|HTTPS| FRONTEND
    FRONTEND -->|REST| API
    API -.->|optional provider| DB
    API -->|admin key| SEARCH
    API -->|managed identity| AOAI
    ACR -.->|image pull · managed identity| API
    ACR -.->|image pull · managed identity| FRONTEND
    API -->|telemetry| APM
    APM --> LA
    CAE -->|logs & metrics| LA

    style RG fill:#e8f4fd,stroke:#0078D4
    style CAE fill:#f0f9ff,stroke:#50e6ff
    style API fill:#fff,stroke:#0078D4
    style FRONTEND fill:#fff,stroke:#0078D4
    style DB fill:#fff,stroke:#0078D4
    style APM fill:#fff,stroke:#50e6ff
    style SEARCH fill:#fff,stroke:#0078D4
    style AOAI fill:#fff,stroke:#0078D4
    style ACR fill:#fff,stroke:#0078D4
    style LA fill:#fff,stroke:#50e6ff
```

**Deployment components and Azure resources:**

- **Azure Container Apps**: Serverless hosting for the API and frontend
- **Database**: SQLite embedded in the API container (default). See the data persistence note below.
- **Azure AI Search** (Basic tier): Semantic product discovery
- **Microsoft Foundry** (AIServices): gpt-5-mini shopping assistant
- **Azure Container Registry**: Docker image storage
- **Application Insights + Azure Log Analytics**: Application telemetry, monitoring, and diagnostics

> ⚠️ **Data persistence:** The default deployment provisions no database. SQLite lives inside the API container, so orders and inventory changes disappear when it restarts or scales to zero. That's fine for this journey. For persistent data, have GitHub Copilot add a Cosmos DB or PostgreSQL repository, its Bicep, and its credentials, then set `DATA_PROVIDER`.

---

## The Spec

AIMarket is driven by a small set of linked specs. [`PLAN.md`](./PLAN.md) defines the vision, shared decisions, phase boundaries, and end-to-end acceptance criteria. Each phase has a focused implementation plan:

| Phase | Spec |
| --- | --- |
| Build the API | [`PLAN-phase1-api.md`](./PLAN-phase1-api.md) |
| Build the storefront | [`PLAN-phase2-storefront.md`](./PLAN-phase2-storefront.md) |
| Add AI features | [`PLAN-phase3-ai.md`](./PLAN-phase3-ai.md) |
| Deploy to Azure | [`PLAN-phase4-azure.md`](./PLAN-phase4-azure.md) |

Read the [`PLAN.md` overview](./PLAN.md) before you start. Each prompt names the phase-plan section that holds its contract.

You'll build three entities (Product, Order, and User) and the endpoints in [Data Models](./PLAN-phase1-api.md#data-models) and [API Endpoints](./PLAN-phase1-api.md#api-endpoints). Phase 3 adds `POST /api/products/search` ([Semantic Product Search](./PLAN-phase3-ai.md#semantic-product-search)) and `POST /api/chat` ([Shopping Assistant](./PLAN-phase3-ai.md#shopping-assistant)).

---

## The Journey

<p align="center">
  <img src="./images/aimarket-at-a-glance.webp" alt="AIMarket at a glance: 1 build the API (models, data, routes), 2 build the storefront (React product grid and cart), 3 add AI (semantic search and chat), 4 deploy to Azure Container Apps" width="800" />
</p>

**How this journey works:** Ask GitHub Copilot for one piece at a time: generate → inspect → test → refine.

**Which model?** Use a frontier model for architecture, multi-file changes, and hard debugging. A smaller model is often enough for focused code and fixes. If it keeps missing requirements, switch with `/model`.

**Keep the session lean.** Every prompt re-sends the conversation so far. The plans carry the context that matters, so at the start of each phase run `/compact` or `/new`. Check what you've used with `/usage`.

<details>
<summary><strong>When something fails</strong></summary>

Expect an occasional failure. Stay in the same Copilot session, remove passwords, tokens, keys, and connection strings from the output, and use this prompt. Real problems and fixes go in `issues.md` in the AIMarket workspace:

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

### Phase 1: Build the API from the Spec

<p align="center">
  <img src="./images/spec-to-code.webp" alt="Phase 1: Spec to Code" width="800" />
</p>

You'll build the API in stages and review each layer before you build on it.

#### Step 1: Set up the project

Build the app in its own workspace, so it becomes its own GitHub repository and this one stays untouched. From the journeys repository root, run:

```text
node .github/scripts/create-workspace.mjs aimarket
```

It copies the journey, agents, skills, scripts, and docs into `../aimarket-workspace`, adds a `.gitignore` for secrets and generated files (including `aimarket.db`), and commits on `main`. Then start Copilot in the new workspace:

```text
cd ../aimarket-workspace/journeys/aimarket
copilot
```

#### Step 2: Generate the data models

Start with the data models, so you can review them before you build on them.

> **Default stack:** Node.js + TypeScript + Express. Prefer another language? Swap it in the prompt and use the [Choose Your Stack table](./PLAN-phase1-api.md#choose-your-stack) in `PLAN-phase1-api.md`.

📖 **Spec:** [`PLAN.md` overview](./PLAN.md), [Choose Your Stack](./PLAN-phase1-api.md#choose-your-stack), and [Data Models](./PLAN-phase1-api.md#data-models)

```
> Read PLAN.md and PLAN-phase1-api.md in this directory. Create a Node.js/Express with TypeScript
  project in an api/ subdirectory (or my chosen stack if I say otherwise).
  Initialize the project with the standard build files.
  Then create just the data models from the "Data Models" section: Product, Order
  (with OrderItem and ShippingAddress), and User. Include validation functions 
  for each model. Use the recommended framework from the Choose Your Stack 
  table in the spec. If you encounter any issues, log them to issues.md.
```

**🔍 Inspect:** Compare the Product model with the [`Product` section](./PLAN-phase1-api.md#product): the fields, `price > 0`, an allowed `category`, a name of 1-200 characters, and `inventory >= 0`. If anything's off, tell GitHub Copilot, for example:

```
> The Product validation doesn't check that category is one of the allowed 
  values in the "Product" section of PLAN-phase1-api.md. Fix it to reject invalid
  categories.
```

#### Step 3: Generate the data layer with repository pattern

The spec calls for a repository pattern, so you can swap SQLite for Cosmos DB or PostgreSQL later without changing route code.

📖 **Spec:** [Data Access Layer](./PLAN-phase1-api.md#data-access-layer), [Choose Your Stack](./PLAN-phase1-api.md#choose-your-stack), and [Seed Data](./PLAN-phase1-api.md#seed-data)

```
> Read the "Data Access Layer" section in PLAN-phase1-api.md. Create the repository pattern
  for [YOUR LANGUAGE]:
  1. Repository interfaces/protocols for Product, Order, and User
  2. SQLite implementation using the recommended library from the Choose Your Stack table
  3. A factory that reads DATA_PROVIDER env var (default: sqlite)
  4. Seed data from the "Seed Data" section with exact IDs
  Store tags as JSON strings in SQLite and parse them on read.
```

**🔍 Inspect:** In the SQLite implementation, confirm that tags are JSON strings parsed to arrays on read, order items use an `order_items` table, and seed orders don't decrement inventory. To check the first one:

```
> Show me how tags are stored and retrieved in the SQLite implementation. 
  Are they JSON strings in SQLite, parsed to arrays on read?
```

#### Step 4: Generate the API routes

Now add the route handlers that use the repository interfaces.

📖 **Spec:** [API Endpoints](./PLAN-phase1-api.md#api-endpoints) and [Error Format](./PLAN-phase1-api.md#error-format)

```
> Create route handlers for products, orders, and users. Each should
  receive a DataStore (repository) parameter — never import the database 
  directly. Follow the "API Endpoints" section in PLAN-phase1-api.md. Also create a
  global error handler matching the "Error Format" section, and the
  main entry point with CORS, JSON body parsing, a GET /api/health endpoint, 
  and all routes mounted at /api. Configure the API to listen on 0.0.0.0,
  use port 3000 by default, and honor the PORT environment variable. For the
  default Node.js stack, add a package.json "build" script that compiles
  TypeScript and a "start" script that runs the compiled API. Add api/README.md
  with the exact dependency installation, build, and start commands for
  Windows PowerShell, Mac, and Linux.
```

**🔍 Inspect the order rules:** Order creation is the endpoint that needs the closest review. Check that `POST /orders`:
1. Rejects product IDs that don't exist or aren't active.
2. Checks inventory before it creates the order.
3. Decrements inventory after it creates the order.
4. Takes `priceAtPurchase` from the product's current price, not from the request.
5. Calculates `total` on the server.

Missing any one step changes the result. Ask GitHub Copilot to fix gaps one at a time:

```
> The POST /api/orders endpoint doesn't capture priceAtPurchase from the 
  product's current price. It's using the price from the request body, 
  which means a buyer could send any price. Fix it to look up each 
  product's price from the database.
```

#### Step 5: Test the API yourself

From `journeys/aimarket`, start the API in its own terminal:

```text
cd api
npm install
npm run build
npm start
```

It listens on `http://localhost:3000`. (If port 3000 is taken, set `PORT` first: `$env:PORT=3001` in PowerShell, or `PORT=3001 npm start` on Mac and Linux, and use that port below. For Python, .NET, or Java, use the start command in the generated `api/README.md`.)

Open these in your browser: [`/api/health`](http://localhost:3000/api/health) must return `"status": "ok"`, and [`/api/products`](http://localhost:3000/api/products) must list all 10 seed products.

If either request fails, paste the exact start command, terminal error, and HTTP response into GitHub Copilot:

```
> I started the AIMarket API with this command:
  [paste start command]
  Calling http://localhost:3000/api/health failed with:
  [paste exact error or response]
  Diagnose the cause, make the smallest fix, restart the API, and retry the request.
```

When both endpoints respond correctly, stop the API with Ctrl+C. You will restart it with the storefront.

---

### Phase 2: Build the Storefront

<p align="center">
  <img src="./images/react-storefront.webp" alt="Phase 2: React Storefront" width="800" />
</p>

#### Step 1: Generate the React frontend

Replace `[YOUR API PORT]` with the API port (for example, 3000). The frontend proxies `/api` requests to that port.

📖 **Spec:** [`PLAN.md` overview](./PLAN.md), [Frontend](./PLAN-phase2-storefront.md#frontend), [SearchBar: Client-Side Filtering](./PLAN-phase2-storefront.md#searchbar-client-side-filtering), [ChatWidget: Shared Layout](./PLAN-phase2-storefront.md#chatwidget-shared-layout), and [ChatWidget: Placeholder State](./PLAN-phase2-storefront.md#chatwidget-placeholder-state)

```
> Create a React frontend for AIMarket in a client/ directory using Vite, 
  TypeScript, and Tailwind CSS. The frontend is always React regardless of
  your API language. Read PLAN.md and the "Frontend" section in
  PLAN-phase2-storefront.md. Build:
  - Product grid page with the "SearchBar: Client-Side Filtering" behavior and
    category filter buttons
  - Product detail page with Add to Cart
  - Shopping cart page with Place Order
  - A ChatWidget component that follows the "ChatWidget: Shared Layout" and
    "ChatWidget: Placeholder State" sections in PLAN-phase2-storefront.md
  Do not implement "SearchBar: AI Search Integration" or
  "ChatWidget: AI Integration" yet.
  Set up a Vite proxy so /api requests go to http://localhost:[YOUR API PORT].
```

#### Step 2: Run both services together

You need the API and frontend running at the same time:

```
> Create a way to start both the API and the React frontend with a single
  command from the project root, such as 'npm run app'. The API runs in api/
  and the frontend runs in client/. I want to run one command and see both
  start.
```

Start both services with the new command.

**🔍 Open the app at `http://localhost:5173`:**

- Do all 10 products display with images, prices, and ratings?
- In the browser network panel (right-click --> Inspect), do all 10 image requests return HTTP 2xx? Replace any broken seed image with a verified URL before you continue.
- Does typing in the search bar filter products?
- Click "Electronics". Do only 3 products show?
- Click a product → does the detail page load with the full description?
- Add 2 items to the cart → does the cart icon show "2"?
- Go to the cart → are quantities and totals correct?
- Place an order → do you see a confirmation with an order ID?

#### Step 3: Fix something yourself

Fix an issue you actually see in the browser checklist above. Common ones are a cart badge that doesn't update (check `CartContext`), broken images (check `imageUrl` in the seed data), and search that ignores tags. If every check passes, add a small regression test for one of these instead. For example:

```
> The search bar only matches product names but not tags. When I search 
  for "wireless" I should see the headphones. Update the filter logic 
  in ProductGrid to also search tags.
```

Test the frontend in the browser. Generated layout and state code can be valid and still give a poor experience.

<details>
<summary><strong>Bonus: Add Playwright tests for the storefront</strong></summary>

Use Playwright to turn the browser checklist into repeatable end-to-end tests.

```
> Add Playwright end-to-end tests for the AIMarket storefront. Use the
  single command created in Step 2 to start the API and frontend from the
  Playwright webServer configuration, and use http://localhost:5173 as the
  base URL. Test that:
  - all 10 product cards render and every product image loads successfully
  - searching by product name and by tag filters the grid correctly
  - selecting Electronics displays exactly 3 products
  - opening prod-1 displays its full description
  - adding 2 items updates the cart badge, quantities, and total
  - placing an order displays a confirmation containing an order ID
  Use accessible locators instead of fixed delays, keep test data predictable,
  and add a test:e2e script. Tell me how to install Playwright Chromium and
  run the tests on Windows PowerShell, Mac, and Linux.
```

Run the generated Playwright command and confirm every test passes before continuing.

</details>

#### Step 4: Push to GitHub

Phase 3's cloud agent needs a GitHub repository. Run:

```
> Prepare this Git repository for the cloud-agent workflow. Run Git operations
  from the repository root so .github and journeys/aimarket are included.
  Before staging files, inspect .gitignore and the working tree. Ensure secrets,
  .env files, .azure, aimarket.db, node_modules, build output, coverage, and
  Playwright output will not be committed; stop and tell me what needs to be
  fixed if any sensitive or generated files are included. Stage the project,
  commit it with the message "AIMarket: API + React storefront", create a
  private GitHub repository named aimarket with GitHub CLI, and push the
  current branch. When finished, show me the repository URL and final git
  status.
```

Continue working from `journeys/aimarket` for the rest of the journey.

---

### Phase 3: Add AI Features

<p align="center">
  <img src="./images/ai-search-and-chat.webp" alt="Phase 3: AI Features" width="800" />
</p>

You hand the shopping assistant to the Copilot cloud agent, then build semantic search yourself while it works.

#### Step 1: Hand the shopping assistant to the cloud agent

<p align="center">
  <img src="./images/grounded-assistant.webp" alt="A grounded shopping assistant: a question such as What laptops do you have goes to POST /api/chat, which loads the active products into the system prompt and sends it to gpt-5-mini on Microsoft Foundry. The answer recommends UltraBook Pro 15 and mentions only real products." width="800" />
</p>

The assistant is one endpoint and one component, and the plan specifies it fully, so it suits the cloud agent. Delegation is optional:

<p align="center">
  <img src="./images/build-options.webp" alt="Three ways to build the assistant: Option A, build it yourself in your current session; Option B, /delegate to hand off from the CLI; Option C, assign an issue to the Copilot cloud agent. All three end with you reviewing and merging." width="700" />
</p>

📖 **Spec:** [Shopping Assistant](./PLAN-phase3-ai.md#shopping-assistant), [Shopping Assistant Environment Variables](./PLAN-phase3-ai.md#shopping-assistant-environment-variables), [ChatWidget: Shared Layout](./PLAN-phase2-storefront.md#chatwidget-shared-layout), and [ChatWidget: AI Integration](./PLAN-phase2-storefront.md#chatwidget-ai-integration)

**Option A: Build it yourself.** Without the cloud agent, do [Step 2](#step-2-build-semantic-search-while-the-agent-works) first, then run this prompt in your current session and skip Step 3:

```
> Create the AI shopping assistant for AIMarket. Read the
  "Shopping Assistant" section in PLAN-phase3-ai.md and implement its
  POST /api/chat requirements using the Microsoft Foundry SDK for my language.
  Read the "ChatWidget: Shared Layout" and "ChatWidget: AI Integration"
  sections in PLAN-phase2-storefront.md, and the "Shopping Assistant
  Environment Variables" section in PLAN-phase3-ai.md. Implement their
  requirements. Verify the implementation against all referenced plan
  requirements.
```

**Option B: Delegate from your GitHub Copilot session**

`/delegate` sends this task to the Copilot cloud agent, which opens a pull request while you do Step 2.

```
> /delegate Create the AI shopping assistant for AIMarket. Read
  journeys/aimarket/PLAN.md, PLAN-phase2-storefront.md, and PLAN-phase3-ai.md
  in the pushed repository. Implement the requirements
  in "Shopping Assistant," including POST /api/chat. Implement the frontend
  requirements in "ChatWidget: Shared Layout" and
  "ChatWidget: AI Integration." Follow
  "Shopping Assistant Environment Variables" for local and deployed
  configuration. Verify the implementation against all referenced plan
  requirements.
```

**Option C: Create an issue and assign GitHub Copilot cloud agent**

Create a file named `issue-body.md` with this content:

```markdown
## What
Add the AI shopping assistant to AIMarket.

## Spec
Read `journeys/aimarket/PLAN.md`, `PLAN-phase2-storefront.md`, and
`PLAN-phase3-ai.md` in the pushed repository. Implement:
1. **POST /api/chat** endpoint (see 'Shopping Assistant')
   - Uses the Microsoft Foundry SDK for this project's language
   - Fetches all active products and injects them into the system prompt
   - Accepts a messages array for conversation history
   - Returns the assistant's response
2. **ChatWidget** React component (see 'ChatWidget: Shared Layout' and
   'ChatWidget: AI Integration')
   - Floating button bottom-right, expands to chat panel
   - Message list + text input
   - Sends full history with each request

## Acceptance Criteria
- POST /api/chat with 'What laptops do you have?' mentions UltraBook Pro 15
- POST /api/chat can compare UltraBook Pro 15 with another catalog product without returning empty content or HTTP 500
- Assistant does not invent products outside the catalog
- Multi-turn conversation works (follow-up questions)
- ChatWidget opens, sends messages, displays responses
- If `AZURE_OPENAI_ENDPOINT` is missing, endpoint returns 503
- If Foundry returns no usable content, endpoint returns 502 with `AI_RESPONSE_ERROR`
```

Create the issue with one shell-neutral command:

```text
gh issue create --title "Add AI shopping assistant (chat endpoint + ChatWidget)" --body-file issue-body.md
```

Delete `issue-body.md` so it isn't committed with your search work. Open the issue on GitHub and click **"Assign to Copilot"**. Don't wait for the agent. Continue with Step 2.

#### Step 2: Build semantic search while the agent works

Build search yourself, interactively, so you see how the integration works.

📖 **Spec:** [Semantic Product Search](./PLAN-phase3-ai.md#semantic-product-search), [Semantic Search Environment Variables](./PLAN-phase3-ai.md#semantic-search-environment-variables), and [SearchBar: AI Search Integration](./PLAN-phase2-storefront.md#searchbar-ai-search-integration)

```
> Add Azure AI Search integration to AIMarket. Read the
  "Semantic Product Search" section in PLAN-phase3-ai.md, including
  "Semantic Search Environment Variables," and the
  "SearchBar: AI Search Integration" section in PLAN-phase2-storefront.md
  for the full spec.
  Do not provision Azure resources.
  Add a POST /api/products/search endpoint that uses SQLite fallback search
  when Azure Search settings are absent. When settings are present, create or
  update the search index, use semantic ranking, and add a script to push products
  to the index. Wire the React SearchBar's AI Search
  toggle to this endpoint and show "AI-powered results" when it is active.
  Preserve client-side name and tag filtering when AI Search is disabled.
  Use the official Azure AI Search SDK for my language.
```

**🔍 Inspect the search code.** File names depend on your API language, so ask Copilot to find them:

```
> Locate the generated AIMarket files that implement:
  - POST /api/products/search
  - Azure AI Search index creation and semantic configuration
  - the SQLite fallback search
  - the React SearchBar and its AI Search toggle
  Do not modify files. Return a table with each file path and its purpose.
```

<p align="center">
  <img src="./images/semantic-search.webp" alt="Semantic search in two steps: a query such as lightweight for travel goes to POST /api/products/search. Step 1, Azure AI Search returns ranked IDs and scores. Step 2, the database returns full product details, producing ranked results led by UltraBook Pro 15. Without Azure settings, the API falls back to SQLite search." width="800" />
</p>

In those files, find:
- The index's **semantic configuration**. It lets "lightweight for travel" match "UltraBook Pro" without shared words.
- The **two-step lookup**: search returns IDs and scores, then the database returns full product details.
- The **SQLite fallback** (a LIKE query) when Azure AI Search settings aren't set.
- The SearchBar's **AI Search** toggle. On, it calls `POST /api/products/search` and shows "AI-powered results". Off, it keeps client-side name and tag filtering.

Start the API server again:

```
npm start
```

Call the search endpoint directly. The API uses the SQLite fallback until Azure AI Search settings exist.

**Mac, Linux, or Git Bash:**

```bash
curl --fail --request POST http://localhost:3000/api/products/search \
  --header "Content-Type: application/json" \
  --data '{"query":"laptop"}'
```

**PowerShell:**

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://localhost:3000/api/products/search `
  -ContentType application/json `
  -Body '{"query":"laptop"}'
```

The local fallback should return **UltraBook Pro 15** for `"laptop"`. In Phase 4, with Azure AI Search configured, `"something lightweight for travel"` should also return it.

#### Step 3: Review the agent's pull request

The agent opens a **draft** pull request. When its timeline shows that Copilot finished, mark it ready for review (Copilot code review skips drafts):

```text
gh pr ready <PR_NUMBER>
```

Commit your search work first, so the review doesn't disturb it:

```text
git add --all
git commit -m "Add semantic product search"
```

Ask Copilot code review for a second opinion. Its comments appear on the pull request in a few minutes:

```text
gh pr edit <PR_NUMBER> --add-reviewer @copilot
```

Check out the pull request and test the chat endpoint and widget locally:

```text
gh pr checkout <PR_NUMBER>
```

If an API test then fails with `ERR_MODULE_NOT_FOUND`, delete `api/dist` and rerun `npm test`. That folder still holds files compiled from `main`.

**🔍 Review the PR:**

- Does the system prompt fetch the product catalog on each request, not hardcode it?
- Does the code avoid a custom temperature? (The gpt-5 family rejects non-default values.)
- Does it use `minimal` reasoning effort and allow at least 2,000 completion/output tokens? (GPT-5 counts hidden reasoning against this limit.)
- Does the ChatWidget send the full message history?
- What did Copilot code review flag? Fix each comment with an `@copilot` comment, or reply with why it doesn't apply.
- Without `AZURE_OPENAI_ENDPOINT`, does the endpoint return 503?
- When Foundry returns empty content, does it return 502 with `AI_RESPONSE_ERROR`?

If something's off, comment on the PR and let the agent fix it. Then merge:

```text
gh pr merge <PR_NUMBER>
```

Return to `main` and bring in the merged assistant alongside your search work:

```text
git switch main
git pull --rebase
```

Both features register API routes, so Git may report a conflict. If it does, ask Copilot: *"Resolve the rebase conflicts, keeping both the search and chat features, then run the API build and continue the rebase."*

> **If the agent's PR has an issue:** After 2 rounds of feedback, close the PR and use Option A instead. Not every task is a good fit for delegation.

Delegate tasks with clear boundaries and testable acceptance criteria. Use interactive prompts when you need to steer each decision.

#### Step 4: Review the completed application

With both features on `main`, review the whole application before you generate deployment infrastructure.

📖 **Check against:** [`PLAN.md` overview](./PLAN.md), [Phase 1 API plan](./PLAN-phase1-api.md), [Phase 2 Storefront plan](./PLAN-phase2-storefront.md), [Phase 3 AI plan](./PLAN-phase3-ai.md), and [Phase 4 Azure plan](./PLAN-phase4-azure.md)

```text
> /review Review the completed AIMarket implementation against PLAN.md and all
  four PLAN-phase*.md files. The Phase 4 infrastructure comes next, so for
  Phase 4 check only that the app is ready for it.
  Identify missing or incorrectly implemented requirements and correctness,
  security, or reliability issues.
```

Read the findings, then have the agent fix the ones that matter before you deploy:

```
> Fix the high-confidence correctness, security, and reliability findings
  from that review, then rerun the API build and the Playwright tests.
```

> **💡 Get multiple perspectives:** Run `/rubber-duck` with the same review request against other models. Act on findings that are specific, reproducible, and relevant to the plans.

---

### Phase 4: Deploy to Azure

<p align="center">
  <img src="./images/azure-deployment.webp" alt="Phase 4: Deploy to Azure" width="800" />
</p>

Before you generate the Bicep, confirm that a supported model exists in `westus`:

```text
az cognitiveservices model list --location westus --query "[?model.name=='gpt-5-mini' || model.name=='gpt-5.4-mini'].{name:model.name, version:model.version}" --output table
```

The command must list at least one supported model. Stop before provisioning if the result is empty.

#### Step 1: Write the infrastructure gate first

Some Azure mistakes only show up in `azd up`, after minutes of provisioning, because `azd provision --preview` doesn't catch them. Write checks for them before the infrastructure, the same way you write failing tests before code. The [Infrastructure Gate](./PLAN-phase4-azure.md#infrastructure-gate) section lists every check.

📖 **Spec:** [Infrastructure Gate](./PLAN-phase4-azure.md#infrastructure-gate)

```
> Create scripts/check-infra.mjs exactly as the "Infrastructure Gate"
  section of PLAN-phase4-azure.md specifies. Run it with --offline and show
  me that it fails because the infrastructure doesn't exist yet. Commit it
  and tag the commit phase4-red.
```

#### Step 2: Generate infrastructure until the gate passes

📖 **Spec:** [Azure Deployment](./PLAN-phase4-azure.md#azure-deployment) and [`container-apps-deployment` skill](../../.github/skills/container-apps-deployment/SKILL.md)

```
> Read PLAN.md, the "Azure Deployment" section in PLAN-phase4-azure.md, and the container-apps-deployment
  skill. Create everything those two sources specify to deploy AIMarket to Azure Container
  Apps: Bicep in infra/, Dockerfiles and .dockerignore files for api/ and
  client/, azure.yaml, and the required postprovision and postdeploy hooks wired into azure.yaml.
  Default stack: Node.js API + React client. Set the location to westus.
  Keep going until "node scripts/check-infra.mjs --offline" passes, and
  don't change scripts/check-infra.mjs. Log issues to issues.md.
```

If Copilot asks questions, accept the recommended answers.

**Gate:** Both commands must exit `0`:

```text
node scripts/check-infra.mjs --offline
git diff --exit-code phase4-red -- scripts/check-infra.mjs
```

The second command proves the agent changed the infrastructure, not the gate.

If the agent shows that a gate check is wrong, for example because it can't read values passed into a module, don't let it edit the gate quietly. If you agree with its explanation, fix the gate as a new red commit:

```
> Fix only the gate checks you showed are wrong, commit that as a new red
  commit, and move the tag with git tag -f phase4-red. Then rerun
  "node scripts/check-infra.mjs --offline" until it passes without other
  changes to the gate.
```

The gate checks the rules a program can check. Now run a read-only review for the rules that need judgment.

📖 **Check against:** [Containerization](./PLAN-phase4-azure.md#containerization), [Azure Resources](./PLAN-phase4-azure.md#azure-resources), [AVM Validation and Raw Fallback](./PLAN-phase4-azure.md#avm-validation-and-raw-fallback), [Bicep Requirements](./PLAN-phase4-azure.md#bicep-requirements), and [Deployment](./PLAN-phase4-azure.md#deployment)

```
> Perform a read-only pre-deployment review of the generated AIMarket
  infrastructure and container configuration. Do not modify files or deploy.
  Check every requirement in the "Azure Deployment" section of PLAN-phase4-azure.md
  (Containerization, Azure Resources, Bicep Requirements, and Deployment) and
  in the container-apps-deployment skill. Apply the AIMarket-specific
  postprovision ACR pattern from PLAN-phase4-azure.md. Inspect the compiled ARM
  resource graph, verify each retained AVM against the complete preview, and
  confirm that the raw-resource fallback is used when AVM composition blocks
  validation. Run existing read-only Bicep and azd validation commands. Return:
  1. PRE-DEPLOYMENT STATUS: READY or NOT READY
  2. A table with each requirement, PASS or FAIL, and file/line evidence
  3. Every blocking issue and the smallest exact fix
  Do not report READY while any required check is unresolved.
```

If the status is `NOT READY`, have Copilot fix only the failed checks, then rerun the same read-only review:

```
> Fix only the checks that failed in that review. Don't change the
  checked-in verifier in .github/scripts. Then rerun the complete
  azd provision --preview --no-prompt.
```

When a deployment detail fails in a new way, record the lesson in the plan or a skill, not in a longer prompt.

#### Step 3: Deploy

Read the subscription ID on the host machine:

```text
az account show --query id --output tsv
```

If `azd env list` shows no environment, create one with `azd env new aimarket --location westus`. Then set the returned value in it:

```text
azd env set AZURE_SUBSCRIPTION_ID <subscription-id>
```

Run the full gate, which adds an Azure preview. It deploys nothing:

```text
node scripts/check-infra.mjs
```

When it passes, start the deployment from the `journeys/aimarket` directory:

```text
azd up
```

Wait until `azd up` and its `postdeploy` hook both succeed. You can skip the `azd` offer to check your development tools.

> ⏳ **While you wait:** Open `infra/hooks/postdeploy.js` and trace how `VITE_API_URL` reaches the storefront build after the API exists. Then ask Copilot why the API and storefront are *separate* Container Apps, and what that means for scaling.

If `azd up` fails, use the "When something fails" prompt in the same session.

#### Step 4: Verify the live deployment

Run the verifier from the `journeys/aimarket` directory on the host machine:

```text
node ../../.github/scripts/verify-aimarket.mjs
```

It must print `PASS: health, 10 products, images, search, chat, storefront, and API integration`.

Open the URL from `azd env get-value WEB_URL` and confirm that the grid shows 10 products.

<details>
<summary>The storefront says <code>Failed to load products</code></summary>

The storefront needs the API URL at build time, so the postdeploy hook rebuilds it after the API exists. Rerun it with `node infra/hooks/postdeploy.js` (the web app isn't an `azd` service, so `azd deploy web` won't work). If it still fails:

```
> The frontend can't reach the API. Run or fix infra/hooks/postdeploy.js.
  It must read API_URL with azd, rebuild the client with API_URL + "/api",
  target linux/amd64, push to ACR, and update the web Container App without
  interpolated shell commands. On Windows, use the static PowerShell JSON-
  payload launcher required by the container-apps-deployment skill.
```

</details>

Leave **AI Search** enabled and enter `something lightweight for travel`. Confirm that the grid includes **UltraBook Pro 15** and shows **AI-powered results**. Disable AI Search and confirm that a name or tag search still filters the grid.

Ask the shopping assistant: `Compare the UltraBook Pro 15 with the Wireless Noise-Canceling Headphones for travel.` Confirm that a visible answer replaces the typing indicator, with no HTTP 500.

In the browser's developer tools (right-click, **Inspect**), open the network tab. Confirm that product requests go to `https://<api-host>/api/products`, not the relative `/api/products` path, and that an AI search sends `POST https://<api-host>/api/products/search`.

#### 🧪 Try it yourself: Add an endpoint

Add one endpoint on your own:

```
> Add a PUT /api/orders/:id/status endpoint that updates an order's status. 
  Only allow valid transitions: pending → confirmed → shipped → delivered, 
  or pending → cancelled. Return 400 if the transition is invalid.
```

Test it, deploy it with `azd up`, and verify it works in production.

---

## Cost Breakdown

| Resource | SKU | Monthly Cost |
|----------|-----|--------------|
| Container Apps (2 apps, scale-to-zero) | Consumption | ~$10-20 |
| Azure AI Search | Basic (semantic ranking) | ~$75 |
| Microsoft Foundry (AIServices) | Pay-per-token (gpt-5-mini) | ~$5-10 |
| Container Registry | Basic | ~$5 |
| Application Insights + Log Analytics | Pay-per-GB | ~$2-5 |
| **Total** | | **~$100-115/month** |

Scale-to-zero keeps Container Apps compute low when idle. **Azure AI Search Basic does not scale to zero** (~$75/mo). Tear down the same day with `azd down --force --purge` unless you intend to keep the lab running.

---

<details>
<summary>Troubleshooting</summary>

## Troubleshooting

### API won't start

**Check:** Your runtime version and dependencies.

```text
node --version    # Node.js (need LTS)
python --version  # Python (need 3.10+)
dotnet --version  # .NET (need 8+)
java --version    # Eclipse Temurin JDK (need 25 LTS or later)
```

### Semantic search returns no results

**Cause:** The search index is empty. **Fix:** Push the products to the index:

```
> Push all products from the data store to the Azure AI Search index.
```

### Chat assistant gives generic answers

**Cause:** The system prompt doesn't include the product catalog, or the product fetch fails. The assistant needs real product data to recommend products.

```
> The shopping assistant isn't mentioning specific products. 
  Check that the chat endpoint includes the product catalog in the system prompt.
```

### Chat assistant shows typing and then returns HTTP 500

**Cause:** GPT-5 can spend the completion budget on hidden reasoning before it produces visible content. With a 500-token limit, comparison prompts can return an empty message that becomes a server error.

**Fix:** The [Shopping Assistant](./PLAN-phase3-ai.md#shopping-assistant) section requires `minimal` reasoning effort, at least 2,000 completion/output tokens, and HTTP 502 with `AI_RESPONSE_ERROR` for an empty response. Redeploy the API after the fix and retry a comparison prompt.

```text
> The shopping assistant returns HTTP 500 after the typing indicator.
  Check the Foundry request against the Shopping Assistant requirements in
  PLAN-phase3-ai.md, including GPT-5 reasoning effort, completion/output token budget,
  and empty-response error handling. Fix it and add a comparison-query
  regression test.
```

### Frontend loads but products don't appear

**Cause:** `VITE_API_URL` lacked the `/api` path segment when the image was built. In the browser's network tab, requests go to `https://ca-api-.../products` instead of `https://ca-api-.../api/products`.

**Fix:** Rebuild the frontend image with `VITE_API_URL` including `/api`:

```text
node infra/hooks/postdeploy.js
```

### Deployment fails with provider errors

**Fix:** Register Azure providers before deploying:

```text
az provider register --namespace Microsoft.App
az provider register --namespace Microsoft.Search
az provider register --namespace Microsoft.CognitiveServices
az provider register --namespace Microsoft.OperationalInsights
```

### `azd up` reports `InvalidTemplate` with "is not valid subscription identifier"

**Cause:** A three-argument `resourceId()` call in the subscription-scope template passes a resource group name where ARM expects a subscription ID. The preview doesn't evaluate it.

**Fix:** Use the "When something fails" prompt. The fix passes `subscription().subscriptionId` as the first argument, or uses the resource's `.id` property.

### The postdeploy hook fails with `UnicodeEncodeError: 'charmap' codec can't encode character`

**Cause:** On Windows, `az acr build` crashes while it prints a character such as ✓ from the build log, even though the build succeeded.

**Fix:** Add `--no-logs` to the `az acr build` command in `infra/hooks/postdeploy.js`. It still waits for the build and reports failure. Then rerun `node infra/hooks/postdeploy.js`.

### The post-provision hook fails on `az containerapp registry set` with `InternalServerError`

**Cause:** Azure can return this error after it saved the setting, usually right after it creates the app's managed identity.

**Fix:** Use the "When something fails" prompt. A good fix checks the setting with `az containerapp registry list` and retries once before it fails. Then rerun `azd up`.

### Cognitive Services reports unusual activity (`715-123420`)

On some subscriptions, an `AIServices` account whose name starts with `ai-` always fails with this error. If your name starts with `ai-`, change the prefix to `cog-` and rerun the preview.

Otherwise, don't assume the subscription is restricted. Run an isolated preview for the AI Services account and model deployment. If it passes, the full deployment graph is the problem: follow [AVM Validation and Raw Fallback](./PLAN-phase4-azure.md#avm-validation-and-raw-fallback). Don't run `azd up` until the complete `azd provision --preview --no-prompt` passes.

### Orders or inventory changes disappear after a while

This is expected. SQLite lives inside the API container (see the data persistence note in [Architecture](#architecture)). If you switched to a cloud database and see connection timeouts, check that the connection string variable is set on the API container, then ask GitHub Copilot to inspect the container logs.

### ACR build fails

- **Build context too large:** `client/.dockerignore` and `api/.dockerignore` must exclude `node_modules/`, `.git/`, and build output.
- **Wrong image platform:** The postdeploy hook must pass `--platform linux/amd64` to `az acr build`. Don't fall back to a local cross-build.
- **`VITE_API_URL` not set:** `ARG VITE_API_URL` must come before `npm run build` in `client/Dockerfile`. Otherwise the build ignores it.

</details>

---

<details>
<summary>Verification Checklist</summary>

## Verification Checklist

Use the acceptance contract in [Phase 4, Step 4](#step-4-verify-the-live-deployment), then run `node ../../.github/scripts/verify-aimarket.mjs` from `journeys/aimarket`.

</details>

---

## What You Built

<p align="center">
  <img src="./images/generate-inspect-test-refine.webp" alt="Agentic AI Development Workflow" width="800" />
</p>

| You did | You now know how to |
| --- | --- |
| Generated the API one layer at a time from `PLAN.md` | Use a spec as the prompt, and review each layer before building on it |
| Reviewed order creation against the business rules | Catch the edge cases generated code misses |
| Added semantic search with a SQLite fallback | Treat AI features as API contracts backed by Azure services |
| Grounded the assistant in the live catalog | Keep a model from inventing products |
| Handed the assistant to the cloud agent (optionally) | Delegate a well-scoped issue and review the pull request |
| Deployed two Container Apps with `azd` and verified them | Solve build-time configuration with a postdeploy hook |

---

<details>
<summary>Lessons from validation runs</summary>

## Lessons from Validation Runs

Each rule exists because a validation run broke without it. The [Infrastructure Gate](./PLAN-phase4-azure.md#infrastructure-gate) checks the first three.

- **`715-123420` ("unusual activity"):** an AI Services account named `ai-<token>` fails on some subscriptions. The agent blamed Azure and suggested support. Hence the `cog-` prefix.
- **`InvalidTemplate` after a passing preview:** a `resourceId()` call passed a resource group name as a subscription ID.
- **`ResourceNotFound` for the search service:** the template read the admin key before the service existed.
- **`InternalServerError` from `az containerapp registry set`:** Azure had saved the setting. Hence the hook confirms and retries once.
- **Windows:** `az acr build` crashed printing a ✓, and the API image had no SQLite folder. Hence `--no-logs` and a plan rule for the database directory.
- **`ERR_MODULE_NOT_FOUND` on the agent's branch:** `api/dist` held files compiled from `main`.
- **The agent wrote run instructions into this README**, even when asked to "tell me". Hence `PLAN.md` says not to edit it.
- **A verifier didn't match the plan:** it asked a simple lookup, not a comparison. Fix the verifier in the source, never in a learner's run.
- **Copilot code review asked twice for a runtime model fallback.** The plan picks the model at deployment time, so the right answer was to decline with a reason.

</details>

---

## Assignment

1. Add a new AI feature: ask GitHub Copilot to *"Add a product recommendations endpoint that suggests similar products based on category and price range using Microsoft Foundry."*
2. Add order confirmation: ask GitHub Copilot to *"When an order is placed, use Microsoft Foundry to generate a personalized thank-you message that mentions the products purchased."*
3. When you're done, continue to Cleanup below.

---

## Cleanup

> [!CAUTION]
> This procedure permanently deletes the AIMarket Azure resources and any data stored inside the API container. Record any data or deployment details that you want to keep before you continue.

Read and save the generated resource group name:

```text
azd env get-value RESOURCE_GROUP_NAME
```

Run the cleanup from `journeys/aimarket`:

```text
azd down --force --purge
```

The command must exit successfully. Verify that the generated resource group is gone:

```text
az group exists --name <resource-group-name>
```

The command must return `false`.

If you created a separate temporary AI resource group, delete only its recorded exact name and verify its deletion:

```text
az group delete --name <temporary-ai-resource-group> --yes
az group exists --name <temporary-ai-resource-group>
```

The final command must return `false`.

---

## What's Next

Explore the other journeys:

- [SmartTodo](../smart-todo/README.md) — Azure Functions Flex Consumption, Azure SQL, SwiftUI, and Foundry task breakdown (Mac for the iOS phase)
- [Grafana](../grafana/README.md) and [n8n](../n8n/README.md) — quick OSS deploys to Container Apps

> 📚 **All journeys:** [Back to root README](../../README.md#agentic-journeys)

---

## Resources

- [AIMarket Plan](./PLAN.md): Vision, shared decisions, phase map, and end-to-end acceptance criteria
- [Phase 1 API Plan](./PLAN-phase1-api.md): API, data, and seed-data requirements
- [Phase 2 Storefront Plan](./PLAN-phase2-storefront.md): React storefront requirements
- [Phase 3 AI Plan](./PLAN-phase3-ai.md): Semantic search and shopping-assistant requirements
- [Phase 4 Azure Plan](./PLAN-phase4-azure.md): Infrastructure and deployment requirements
- [Azure AI Search Documentation](https://learn.microsoft.com/azure/search/)
- [Microsoft Foundry](https://learn.microsoft.com/azure/ai-services/)
- [Azure Cosmos DB](https://learn.microsoft.com/azure/cosmos-db/)
- [Azure Container Apps](https://learn.microsoft.com/azure/container-apps/)
- [Azure Developer CLI](https://learn.microsoft.com/azure/developer/azure-developer-cli/)
