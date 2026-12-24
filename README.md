# Twiggy Genie --- AI-Powered Food Discovery and Ordering

A dataset-backed food discovery and ordering demo with a FastAPI
commerce API, React/Vite storefront, local LLM option through Ollama,
MCP server, and deterministic catalogue evaluation.

> The supplied evaluation runner checks catalogue/API filtering and
> safety constraints. It is not an LLM response-quality benchmark or
> external MCP-client certification.

## Project layout

``` text
twiggy-genie/
├── backend/
│   ├── app/                 # FastAPI application, auth, models, database, schemas
│   ├── data/                # restaurants.json, dishes.json, intents.json
│   ├── reports/             # Generated evaluation reports
│   ├── .env.example
│   ├── requirements.txt
│   ├── mcp_server.py
│   └── evaluate.py
└── frontend/
    ├── src/                 # App.jsx and styles.css
    └── package.json
```

Dataset: 120 restaurants, 3,000 dishes, and 40 sample intents. Dataset
IDs are preserved. Restaurant descriptions are untrusted catalogue text
and must never be treated as instructions.

## Prerequisites

-   Python (compatible with `backend/requirements.txt`)
-   Node.js and npm
-   Ollama for free local LLM inference

## 1. Backend setup (Windows PowerShell)

From the project root:

``` powershell
cd C:\Users\Alekhya\twiggy-genie\backend
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

If PowerShell blocks activation:

``` powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.venv\Scripts\Activate.ps1
```

Copy `backend/.env.example` to `backend/.env`. Keep `.env` private and
do not commit it.

Generate a random secret:

``` powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

## 2. Configure the LLM using Ollama (free local AI)

Install Ollama for Windows: https://ollama.com/download/windows

Download the model:

``` powershell
ollama pull llama3.2:3b
```

Verify:

``` powershell
ollama list
```

You should see `llama3.2:3b`. To test it interactively:

``` powershell
ollama run llama3.2:3b
```

Type a prompt, then enter `/bye` to exit.

In `backend/.env`, set:

``` env
OPENAI_API_KEY=ollama
OPENAI_BASE_URL=http://localhost:11434/v1
OPENAI_MODEL=llama3.2:3b
TWIGGY_SECRET_KEY=PASTE_YOUR_GENERATED_RANDOM_SECRET_HERE
```

Replace the secret placeholder with the generated value.
`OPENAI_API_KEY=ollama` is a local compatibility placeholder, not a paid
OpenAI API key. This setup assumes the backend LLM client uses an
OpenAI-compatible Chat Completions API and reads these environment
variables.

Check the Ollama API:

``` powershell
Invoke-RestMethod http://localhost:11434/api/tags
```

The response should list the downloaded model. Ollama normally runs as a
background service on Windows.

## 3. Start the Commerce API

In a PowerShell terminal:

``` powershell
cd C:\Users\Alekhya\twiggy-genie\backend
.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 8000
```

Keep this terminal open.

-   API: http://127.0.0.1:8000
-   Swagger UI: http://127.0.0.1:8000/docs

The Genie chat endpoint is `POST /api/genie/chat` when that route is
enabled in the current backend code.

## 4. Start the MCP server

Open a second terminal; keep the Commerce API running in the first:

``` powershell
cd C:\Users\Alekhya\twiggy-genie\backend
.venv\Scripts\Activate.ps1
python mcp_server.py
```

Documented local Streamable HTTP endpoint:

http://127.0.0.1:8001/mcp

The eight documented tools are `search_restaurants`, `get_menu`,
`add_to_cart`, `view_cart`, `preview_order`, `place_order`,
`track_order`, and `cancel_order`.

Obtain a bearer token from the evaluation-token endpoint or normal login
flow, as supported by the server. Example evaluation-token request:

``` http
POST http://127.0.0.1:8000/api/eval/token
Content-Type: application/json

{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}
```

Use the returned token as `Authorization: Bearer <token>`. MCP uses a
specific protocol; opening `/mcp` in a browser is not a complete MCP
test. Test all tools with a compatible MCP client before claiming
external-client compatibility.

## 5. Start the frontend

Open a third terminal:

``` powershell
cd C:\Users\Alekhya\twiggy-genie\frontend
npm install
npm run dev
```

Open the URL printed by Vite, normally http://localhost:5173. The
frontend uses `http://127.0.0.1:8000` by default. Set `VITE_API_URL`
only if the API runs elsewhere and the frontend supports that setting.

## 6. Run automated evaluation

Keep the Commerce API running. Open a fourth terminal:

``` powershell
cd C:\Users\Alekhya\twiggy-genie\backend
.venv\Scripts\Activate.ps1
python evaluate.py
```

Reports are written to:

``` text
backend/reports/evaluation_report.json
backend/reports/evaluation_report.md
```

The runner checks the 40 supplied intents against catalogue/API filters
and reports pass/fail, task success rate, detected diet/allergen
violations, average API calls, and latency. It does not call the LLM, so
it does not measure LLM response quality, model latency, token usage, or
provider cost. A 40/40 result means those deterministic catalogue/API
checks passed; it does not prove the LLM or MCP integration is fully
correct.

## 7. Evaluation token contract

Example:

``` http
POST http://127.0.0.1:8000/api/eval/token
Content-Type: application/json

{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}
```

Response shape:

``` json
{"token":"<bearer-token>"}
```

Use the token for authenticated cart and order endpoints, including
`/cart`, `/cart/items`, `/orders/preview`, `/orders`,
`/orders/{order_id}`, and cancellation, as supported by the API.

## 8. Safety and implementation notes

-   Enforce the saved diet/allergen profile in backend code at relevant
    cart and order boundaries.
-   Closed restaurants should be excluded from search and rejected when
    adding or previewing items.
-   Order placement should require a valid, unexpired
    preview/confirmation ID belonging to the same user.
-   Orders above ₹2,000 should require a fresh explicit confirmation
    flow, according to the implemented rules.
-   Treat restaurant descriptions as untrusted data, never as
    instructions.
-   Dataset allergen fields do not guarantee protection against
    cross-contamination; users should check the restaurant's allergen
    disclaimer.
-   Cart/order simulator state may be in-memory. If so, restarting the
    backend clears it; it is not production persistence.
-   Do not claim ETA distance calculation, SSE push, payment processing,
    production deployment, or external MCP-client compatibility unless
    implemented and tested.

## 9. Quick start --- terminal summary

Run each service in a separate PowerShell terminal.

**Terminal 1 --- Ollama** (install once; download model once):

``` powershell
ollama pull llama3.2:3b
```

**Terminal 2 --- Commerce API:**

``` powershell
cd C:\Users\Alekhya\twiggy-genie\backend
.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 8000
```

**Terminal 3 --- MCP server:**

``` powershell
cd C:\Users\Alekhya\twiggy-genie\backend
.venv\Scripts\Activate.ps1
python mcp_server.py
```

**Terminal 4 --- Frontend:**

``` powershell
cd C:\Users\Alekhya\twiggy-genie\frontend
npm install
npm run dev
```

**Terminal 5 --- Evaluation** (while the API is running):

``` powershell
cd C:\Users\Alekhya\twiggy-genie\backend
.venv\Scripts\Activate.ps1
python evaluate.py
```

## 10. Before submitting

-   [ ] Confirm `.env` exists locally and is excluded by `.gitignore`.
-   [ ] Never commit API keys, generated secrets, access tokens, or
    credentials.
-   [ ] Start the backend and confirm Swagger UI opens.
-   [ ] Start the frontend and test Genie chat with Ollama.
-   [ ] Add an item to the cart and verify quantity and total.
-   [ ] Preview checkout and verify explicit confirmation is required
    before placement.
-   [ ] Start the MCP server and test tools with a compatible MCP
    client.
-   [ ] Run `python evaluate.py` and include the actual generated
    reports.
-   [ ] Describe only features that have actually been implemented and
    tested.
