"""Basic API smoke test. Start the API first: uvicorn app.main:app --reload"""
import json
import urllib.request

BASE = "http://127.0.0.1:8000"

def request(path, method="GET", payload=None, token=None):
    data = None if payload is None else json.dumps(payload).encode()
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=10) as response:
        body = response.read().decode()
        return json.loads(body) if body else {}

if __name__ == "__main__":
    print("health:", request("/health"))
    restaurants = request("/restaurants")
    print("restaurants response:", type(restaurants).__name__)
    token_data = request("/api/eval/token", "POST", {
        "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500
    })
    token = token_data["token"]
    print("cart:", request("/cart", token=token))
    print("Smoke test completed. Use /docs for the full endpoint schema.")
