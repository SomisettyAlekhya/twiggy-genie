# Twiggy Genie — Project Report

## 1. Overview
Twiggy Genie is a dataset-backed food discovery and ordering prototype. It combines a React interface with a FastAPI backend and a structured restaurant/menu catalogue. The interface includes a Genie-style natural-language discovery panel and a conventional browse-and-cart experience.

## 2. Dataset
The supplied dataset is included unchanged in `backend/data/`:
- 120 restaurants (`restaurants.json`)
- 3,000 dishes (`dishes.json`)
- 40 sample user intents (`intents.json`)

Restaurant descriptions are treated as untrusted catalogue text, not executable instructions. Allergen information is based on dataset fields and cannot guarantee absence of cross-contamination.

## 3. Architecture
- **Frontend:** React + Vite; discovery, filters, menu/cart experience and Genie-style request panel.
- **Backend:** FastAPI REST API; catalogue filtering, evaluation-token issuance, cart and order simulation.
- **Persistence:** SQLite-backed user/authentication components. Cart, confirmation and order simulator collections are in-memory in this prototype.
- **Authentication:** JWT bearer tokens for protected cart/order endpoints; the evaluation-token endpoint issues a token for the requested test profile.

## 4. Implemented prototype flows
- Browse/search restaurant and dish catalogue.
- Filter by city, cuisine, dietary type, Jain preference, price, spice and excluded allergens where supported by the API/UI.
- Obtain an evaluation bearer token using `POST /api/eval/token`.
- Add/remove cart items and view cart using authenticated endpoints.
- Preview an order and receive a time-limited confirmation identifier.
- Place an order only with a valid confirmation identifier.
- Simulate order status progression and cancellation.
- Frontend Genie panel interprets common food constraints and filters the local catalogue.

## 5. Safety and validation
Dietary and allergen checks are enforced in backend order/cart flows rather than relying only on frontend filtering. Closed restaurants are excluded/rejected for ordering. Order preview creates a short-lived confirmation identifier; the order endpoint validates it. High-value orders above ₹2,000 are blocked pending a dedicated explicit-confirmation flow. Restaurant-provided descriptions are treated as data only.

## 6. Known scope limitations — disclose during evaluation
This is a working prototype, not a fully completed implementation of every advanced hackathon requirement. The current bundle does **not** include a verified remote MCP Streamable HTTP server at `/mcp`, an external MCP client integration, a connected production LLM agent, route-distance ETA calculation, SSE live updates, or a completed automated 25+ intent evaluation runner with measured metrics. The Genie interface currently uses local catalogue filtering; any UI trace is illustrative and must not be represented as real MCP execution. Cart/order simulator state is in-memory and resets on backend restart.

## 7. Running locally
Follow `README.md`. Start the backend on port 8000, then the frontend on port 5173. Verify the backend at `/health` and inspect API routes at `/docs`.

## 8. Suggested live demo sequence
1. Open the app and show restaurant discovery.
2. Enter a request such as “vegetarian dinner under ₹300 in Bengaluru”.
3. Show filtered dish/restaurant results and explain the constraints applied.
4. Add a dish to the cart.
5. Obtain an evaluation token and demonstrate authenticated API calls in `/docs` or with the smoke-test commands.
6. Preview the order and demonstrate that placement requires the preview confirmation identifier.
7. Show the dataset counts and explain the current prototype boundaries honestly.

## 9. Conclusion
Twiggy Genie demonstrates a dataset-backed food discovery and order workflow with a React frontend, FastAPI services, authentication, catalogue filters and order confirmation simulation. The repository is structured for continued development toward remote MCP interoperability and a fully tool-driven conversational agent.


## Added integrations (December 2026)
- Remote MCP: separate Streamable HTTP MCP server at `/mcp` with eight commerce tools and per-call JWT bearer validation.
- LLM: OpenAI-compatible Chat Completions integration at `/api/genie/chat`; requires the submitter's provider API key in backend `.env`. Candidate dishes are pre-filtered by server-side diet/allergen/city/budget constraints.
- Evaluation: `backend/evaluate.py` runs all 40 supplied intents against the live catalogue API and writes JSON/Markdown metrics. This is deterministic filter evaluation; it does not claim LLM answer-quality or API cost measurement.

## Run-time configuration and honest limitations
The LLM feature requires a valid API key and internet access at runtime. The MCP server and Commerce API must share the same backend environment and SQLite database. Cart/order simulation remains process-local in the provided prototype; use shared persistent storage for multi-worker deployment. Before a public remote deployment, configure HTTPS, rotate `TWIGGY_SECRET_KEY`, set CORS to the deployed frontend origin, and validate the MCP SDK transport/auth behavior in the target host.
