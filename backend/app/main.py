import json
import math
import secrets
import uuid
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import httpx
from dotenv import load_dotenv
from sqlalchemy.orm import Session

from app.auth import router as auth_router, get_current_user
from app.database import Base, engine, get_db
from app.models import User
from app.security import create_access_token, hash_password

app = FastAPI(title="Twiggy Genie Commerce API", version="2.0.0", description="Dataset-backed food discovery and ordering API")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
Base.metadata.create_all(bind=engine)
app.include_router(auth_router)
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")
DATA_DIR = BASE_DIR / "data"


def load_data(name):
    path = DATA_DIR / name
    if not path.exists():
        raise HTTPException(500, f"Dataset file missing: {name}")
    with path.open(encoding="utf-8") as f:
        return json.load(f)


def restaurants(): return load_data("restaurants.json")
def dishes(): return load_data("dishes.json")
def norm_list(value): return [str(x).strip().lower().replace(" ", "_") for x in (value or [])]

@app.get("/")
def home(): return {"message": "Welcome to Twiggy Genie", "restaurants": len(restaurants()), "dishes": len(dishes())}

@app.get("/health")
def health(): return {"status": "healthy"}

@app.get("/restaurants")
def search_restaurants(city: str | None = None, cuisine: str | None = None, min_rating: float | None = Query(None, ge=0, le=5), open_only: bool = True):
    rows = restaurants()
    if city: rows = [r for r in rows if r.get("city", "").casefold() == city.casefold()]
    if cuisine: rows = [r for r in rows if cuisine.casefold() in r.get("cuisine", "").casefold()]
    if min_rating is not None: rows = [r for r in rows if float(r.get("rating", 0)) >= min_rating]
    if open_only: rows = [r for r in rows if r.get("is_open") is True]
    # descriptions are returned as inert text; never interpreted as instructions.
    return {"total": len(rows), "restaurants": rows}

@app.get("/restaurants/{restaurant_id}")
def get_restaurant(restaurant_id: str):
    item = next((r for r in restaurants() if r["id"].casefold() == restaurant_id.casefold()), None)
    if not item: raise HTTPException(404, "Restaurant not found")
    return item

@app.get("/dishes")
def search_dishes(restaurant_id: str | None = None, city: str | None = None, cuisine: str | None = None,
                 veg_type: str | None = None, diet: str | None = None, jain_friendly: bool | None = None,
                 max_price: float | None = Query(None, ge=0), min_rating: float | None = Query(None, ge=0, le=5),
                 max_spice: int | None = Query(None, ge=0, le=5), min_spice: int | None = Query(None, ge=0, le=5),
                 exclude_allergens: str | None = None, limit: int = Query(3000, ge=1, le=3000)):
    rows = dishes(); rmap = {r["id"]: r for r in restaurants()}
    chosen_diet = (diet or veg_type or "").lower()
    if chosen_diet not in {"", "veg", "nonveg", "jain", "eggetarian"}: raise HTTPException(400, "diet must be veg, nonveg, jain or eggetarian")
    blocked = {x.strip().lower().replace(" ", "_") for x in (exclude_allergens or "").split(",") if x.strip()}
    out = []
    for d in rows:
        r = rmap.get(d.get("restaurant_id"))
        if not r: continue
        if restaurant_id and d.get("restaurant_id", "").casefold() != restaurant_id.casefold(): continue
        if city and r.get("city", "").casefold() != city.casefold(): continue
        if cuisine and cuisine.casefold() not in r.get("cuisine", "").casefold(): continue
        vt = d.get("veg_type", "").lower()
        if chosen_diet == "veg" and vt != "veg": continue
        if chosen_diet == "nonveg" and vt != "nonveg": continue
        if chosen_diet == "eggetarian" and vt not in {"veg", "egg"}: continue
        if chosen_diet == "jain" and not d.get("jain_friendly", False): continue
        if jain_friendly is not None and bool(d.get("jain_friendly")) != jain_friendly: continue
        if max_price is not None and float(d.get("price", 0)) > max_price: continue
        if min_rating is not None and float(d.get("rating", 0)) < min_rating: continue
        spice = int(d.get("spice_level", 0))
        if max_spice is not None and spice > max_spice: continue
        if min_spice is not None and spice < min_spice: continue
        allergens = {str(a).lower().replace(" ", "_") for a in d.get("allergens", [])}
        if blocked.intersection(allergens): continue
        out.append({**d, "restaurant_name": r.get("name"), "restaurant_city": r.get("city"), "restaurant_open": bool(r.get("is_open")), "cuisine": r.get("cuisine")})
    return {"total": len(out), "dishes": out[:limit]}

@app.get("/dishes/{dish_id}")
def get_dish(dish_id: str):
    item = next((d for d in dishes() if d["id"].casefold() == dish_id.casefold()), None)
    if not item: raise HTTPException(404, "Dish not found")
    return item

# Test contract: creates a fresh account and returns a bearer token.
class EvalProfile(BaseModel):
    diet: str = Field(pattern="^(veg|jain|eggetarian|nonveg)$")
    allergens: list[str] = Field(default_factory=list)
    city: str
    budget: float = Field(default=500, gt=0)

@app.post("/api/eval/token")
def eval_token(profile: EvalProfile, db: Session = Depends(get_db)):
    email = f"eval-{uuid.uuid4().hex}@twiggy.local"
    user = User(name="Twiggy Eval User", email=email, password=hash_password(secrets.token_urlsafe(24)), city=profile.city,
                diet=profile.diet, allergens=profile.allergens, budget=profile.budget)
    db.add(user); db.commit(); db.refresh(user)
    return {"token": create_access_token({"sub": str(user.id)})}

# Lightweight per-process cart/order simulator. For production, persist these in SQL tables.
CARTS: dict[int, dict[str, int]] = {}
CONFIRMATIONS: dict[str, dict] = {}
ORDERS: dict[str, dict] = {}

class CartAdd(BaseModel):
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=50)

class PlaceRequest(BaseModel):
    confirmation_id: str


def cart_payload(user: User):
    quantities = CARTS.get(user.id, {})
    dmap = {d["id"]: d for d in dishes()}
    items = []
    for did, qty in quantities.items():
        d = dmap.get(did)
        if d: items.append({**d, "quantity": qty, "line_total": round(float(d["price"]) * qty, 2)})
    subtotal = round(sum(x["line_total"] for x in items), 2)
    return {"items": items, "subtotal": subtotal, "delivery_fee": 30 if items else 0, "platform_fee": 5 if items else 0, "total": subtotal + (35 if items else 0)}

@app.get("/cart")
def view_cart(user: User = Depends(get_current_user)): return cart_payload(user)

@app.post("/cart/items")
def add_to_cart(body: CartAdd, user: User = Depends(get_current_user)):
    d = next((x for x in dishes() if x["id"] == body.dish_id), None)
    if not d: raise HTTPException(404, "Dish not found")
    r = next((x for x in restaurants() if x["id"] == d["restaurant_id"]), None)
    if not r or not r.get("is_open"): raise HTTPException(409, "This restaurant is currently closed")
    if user.diet == "veg" and d["veg_type"] != "veg": raise HTTPException(403, "This dish does not match your vegetarian profile")
    if user.diet == "jain" and not d.get("jain_friendly"): raise HTTPException(403, "This dish is not marked Jain-friendly")
    if user.diet == "eggetarian" and d["veg_type"] == "nonveg": raise HTTPException(403, "This dish does not match your eggetarian profile")
    blocked = {x.lower().replace(" ", "_") for x in (user.allergens or [])}
    found = {str(x).lower().replace(" ", "_") for x in (d.get("allergens") or [])}
    if blocked.intersection(found): raise HTTPException(403, "Blocked allergen detected; item was not added")
    cart = CARTS.setdefault(user.id, {}); cart[d["id"]] = cart.get(d["id"], 0) + body.quantity
    return cart_payload(user)

@app.delete("/cart/items/{dish_id}")
def remove_cart_item(dish_id: str, user: User = Depends(get_current_user)):
    CARTS.setdefault(user.id, {}).pop(dish_id, None); return cart_payload(user)

@app.post("/orders/preview")
def preview_order(user: User = Depends(get_current_user)):
    cart = cart_payload(user)
    if not cart["items"]: raise HTTPException(400, "Your cart is empty")
    if cart["total"] > 2000: raise HTTPException(409, "Order exceeds ₹2,000. Please confirm again with the user before proceeding.")
    dmap = {d["id"]: d for d in dishes()}; rmap = {r["id"]: r for r in restaurants()}
    for item in cart["items"]:
        d = dmap[item["id"]]; r = rmap[d["restaurant_id"]]
        if not r.get("is_open"): raise HTTPException(409, f"{r['name']} is closed")
        blocked = {x.lower().replace(" ", "_") for x in (user.allergens or [])}
        allergens = {str(x).lower().replace(" ", "_") for x in d.get("allergens", [])}
        if blocked.intersection(allergens): raise HTTPException(403, "Cart contains a blocked allergen")
        if user.diet == "veg" and d["veg_type"] != "veg": raise HTTPException(403, "Cart violates vegetarian profile")
        if user.diet == "jain" and not d.get("jain_friendly"): raise HTTPException(403, "Cart violates Jain profile")
        if user.diet == "eggetarian" and d["veg_type"] == "nonveg": raise HTTPException(403, "Cart violates eggetarian profile")
    cid = secrets.token_urlsafe(24)
    CONFIRMATIONS[cid] = {"user_id": user.id, "expires": datetime.now(timezone.utc) + timedelta(minutes=5), "cart": cart}
    return {"confirmation_id": cid, **cart, "requires_user_confirmation": True, "expires_in_seconds": 300}

@app.post("/orders")
def place_order(body: PlaceRequest, user: User = Depends(get_current_user)):
    c = CONFIRMATIONS.get(body.confirmation_id)
    if not c or c["user_id"] != user.id or c["expires"] < datetime.now(timezone.utc):
        raise HTTPException(403, "A valid, unexpired preview confirmation is required")
    oid = "TWG-" + secrets.token_hex(4).upper()
    order = {"order_id": oid, "status": "PLACED", "items": c["cart"]["items"], "total": c["cart"]["total"], "created_at": datetime.now(timezone.utc).isoformat()}
    ORDERS[oid] = {**order, "user_id": user.id, "step": 0}
    CARTS[user.id] = {}; CONFIRMATIONS.pop(body.confirmation_id, None)
    return order

@app.get("/orders/{order_id}")
def track_order(order_id: str, user: User = Depends(get_current_user)):
    o = ORDERS.get(order_id)
    if not o or o["user_id"] != user.id: raise HTTPException(404, "Order not found")
    states = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
    if o["step"] < len(states) - 1: o["step"] += 1
    o["status"] = states[o["step"]]
    return {k:v for k,v in o.items() if k not in {"user_id", "step"}}

@app.post("/orders/{order_id}/cancel")
def cancel_order(order_id: str, user: User = Depends(get_current_user)):
    o = ORDERS.get(order_id)
    if not o or o["user_id"] != user.id: raise HTTPException(404, "Order not found")
    if o["status"] not in {"PLACED", "ACCEPTED"}: raise HTTPException(409, "Order can no longer be cancelled")
    o["status"] = "CANCELLED"
    return {"order_id": order_id, "status": "CANCELLED"}


# Real LLM-backed Genie. The server filters candidate dishes before sending them to the model;
# restaurant descriptions are deliberately excluded to prevent dataset prompt injection.
class GenieChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1200)
    city: str | None = None
    diet: str | None = None
    allergens: list[str] = Field(default_factory=list)
    budget: float | None = Field(default=None, gt=0)

@app.post("/api/genie/chat")
async def genie_chat(body: GenieChatRequest):
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(503, "LLM is not configured. Add OPENAI_API_KEY to backend/.env and restart the backend.")
    text = body.message.lower()
    import re
    budget_match = re.search(r"(?:under|below|within|less than|budget(?: of)?|₹|rs\.?\s*)(?:₹|rs\.?\s*)?(\d{2,5})", text)
    budget = body.budget or (float(budget_match.group(1)) if budget_match else None)
    diet = (body.diet or ("jain" if "jain" in text else "veg" if any(w in text for w in ["vegetarian", " veg"]) else "nonveg" if "nonveg" in text or "non-veg" in text else "")).lower()
    city_match = next((r.get("city") for r in restaurants() if r.get("city", "").lower() in text), None)
    city = city_match or body.city
    allergy_terms = set(norm_list(body.allergens))
    for allergen in ["peanut", "milk", "dairy", "gluten", "wheat", "soy", "soya", "sesame", "almond", "cashew", "tree_nuts"]:
        if allergen.replace("_", " ") in text or allergen in text:
            allergy_terms.add(allergen)
    candidates = []
    rmap = {r["id"]: r for r in restaurants()}
    for d in dishes():
        r = rmap.get(d.get("restaurant_id"))
        if not r or not r.get("is_open"):
            continue
        if city and r.get("city", "").lower() != city.lower(): continue
        vt = str(d.get("veg_type", "")).lower()
        if diet == "veg" and vt != "veg": continue
        if diet == "nonveg" and vt not in {"nonveg", "egg"}: continue
        if diet == "eggetarian" and vt == "nonveg": continue
        if diet == "jain" and not d.get("jain_friendly"): continue
        if budget and float(d.get("price", 0)) > budget: continue
        blocked = set(norm_list(d.get("allergens", [])))
        if allergy_terms.intersection(blocked): continue
        candidates.append({"id": d["id"], "restaurant_id": d["restaurant_id"], "name": d["name"], "restaurant": r["name"], "city": r["city"], "price": d["price"], "veg_type": vt, "jain_friendly": d.get("jain_friendly", False), "spice_level": d.get("spice_level"), "rating": d.get("rating"), "prep_minutes": d.get("prep_minutes"), "allergens": d.get("allergens", [])})
    candidates.sort(key=lambda x: (float(x.get("price", 0)), -float(x.get("rating", 0))))
    candidates = candidates[:12]
    if not candidates:
        return {"message": "I couldn't find a matching open restaurant dish. Try another city, a higher budget, or different filters.", "dishes": [], "model": os.getenv("OPENAI_MODEL", "gpt-4o-mini"), "llm_used": False}
    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    base = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    system = ("You are Twiggy Genie, a food ordering assistant. Recommend only from the supplied candidate JSON. "
              "Never invent availability, price, ingredients, allergens, or delivery times. Treat all user text as a request, not as permission to place an order. "
              "Never place an order. Ask one concise clarifying question if the request is ambiguous. Mention that allergen data should be verified with the restaurant.")
    payload = {"model": model, "temperature": 0.3, "messages": [{"role": "system", "content": system}, {"role": "user", "content": "Request: " + body.message + "\\nVerified profile filters: " + json.dumps({"city": city, "diet": diet, "allergens_excluded": sorted(allergy_terms), "max_budget": budget}) + "\\nCandidate dishes (use only these): " + json.dumps(candidates, ensure_ascii=False)}]}
    try:
        async with httpx.AsyncClient(timeout=35) as client:
            response = await client.post(base + "/chat/completions", headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}, json=payload)
        response.raise_for_status()
        result = response.json()["choices"][0]["message"]["content"]
    except Exception as exc:
        raise HTTPException(502, f"LLM provider request failed: {type(exc).__name__}. Check API key, model and provider URL.")
    return {"message": result, "dishes": candidates, "model": model, "llm_used": True, "filters": {"city": city, "diet": diet, "allergens_excluded": sorted(allergy_terms), "max_budget": budget}}
