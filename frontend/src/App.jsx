
import { useEffect, useMemo, useState } from 'react';
import {
  Search, MapPin, Star, ShoppingBag, UserRound, LogOut,
  Leaf, Flame, Sparkles, ArrowLeft, Clock, Utensils,
  CreditCard, Smartphone, CheckCircle, Package, Trash2
} from 'lucide-react';

import './styles.css';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

const cities = [
  'Bengaluru', 'Hyderabad', 'Kurnool', 'Chennai', 'Mumbai',
  'Delhi', 'Pune', 'Vijayawada', 'Visakhapatnam', 'Tirupati'
];

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.detail || `Request failed (${response.status})`);
  }

  return data;
}

function money(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

export default function App() {
  const [restaurants, setRestaurants] = useState([]);
  const [dishes, setDishes] = useState([]);

  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [diet, setDiet] = useState('');
  const [maxPrice, setMaxPrice] = useState('');

  const [tab, setTab] = useState('discover');
  const [selectedRestaurant, setSelectedRestaurant] = useState(null);

  const [cart, setCart] = useState([]);

  const [token, setToken] = useState(
    localStorage.getItem('twiggy_token') || ''
  );

  const [profile, setProfile] = useState(null);
  const [authMode, setAuthMode] = useState('login');

  const [auth, setAuth] = useState({
    name: '',
    email: '',
    password: '',
    city: 'Bengaluru',
    diet: 'veg',
    allergens: '',
    budget: 500
  });

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [geniePrompt, setGeniePrompt] = useState('');
  const [genieResults, setGenieResults] = useState([]);
  const [genieMessage, setGenieMessage] = useState('Tell Genie what you feel like eating. I will check your filters before suggesting dishes.');
  const [genieTrace, setGenieTrace] = useState([]);

  // Checkout states
  const [checkoutStep, setCheckoutStep] = useState(1);
  const [order, setOrder] = useState(null);

  const [payment, setPayment] = useState({
    phone: '',
    method: 'upi',
    upiId: '',
    cardHolder: '',
    cardNumber: '',
    expiry: '',
    cvv: ''
  });

  // Pricing
  const total = cart.reduce(
    (sum, item) =>
      sum + Number(item.price || 0) * item.quantity,
    0
  );

  const deliveryFee = cart.length > 0 ? 30 : 0;
  const platformFee = cart.length > 0 ? 5 : 0;
  const grandTotal = total + deliveryFee + platformFee;

  const cartCount = cart.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  // Load restaurants and dishes
  async function loadCatalog() {
    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams();

      if (city.trim()) params.set('city', city.trim());

      const restaurantResult = await request(
        `/restaurants?${params.toString()}`
      );

      setRestaurants(restaurantResult.restaurants || []);

      const dishParams = new URLSearchParams();

      if (diet) dishParams.set('veg_type', diet);
      if (maxPrice) dishParams.set('max_price', maxPrice);

      const dishResult = await request(
        `/dishes?${dishParams.toString()}`
      );

      setDishes(dishResult.dishes || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCatalog();
  }, []);

  // Open a particular restaurant menu
  async function openRestaurant(restaurant) {
    setSelectedRestaurant(restaurant);
    setLoading(true);
    setError('');
    setNotice('');
    setQuery('');

    try {
      const params = new URLSearchParams();

      params.set('restaurant_id', restaurant.id);

      if (diet) params.set('veg_type', diet);
      if (maxPrice) params.set('max_price', maxPrice);

      const result = await request(
        `/dishes?${params.toString()}`
      );

      setDishes(result.dishes || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function backToRestaurants() {
    setSelectedRestaurant(null);
    setQuery('');
    await loadCatalog();
  }

  // Profile
  async function loadProfile(currentToken = token) {
    if (!currentToken) return;

    try {
      const result = await request('/auth/me', {
        headers: {
          Authorization: `Bearer ${currentToken}`
        }
      });

      setProfile(result);
    } catch {
      setToken('');
      localStorage.removeItem('twiggy_token');
      setProfile(null);
    }
  }

  useEffect(() => {
    if (token) loadProfile(token);
  }, [token]);

  // Cart
  function addDish(dish) {
    setCart(old => {
      const found = old.find(item => item.id === dish.id);

      if (found) {
        return old.map(item =>
          item.id === dish.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }

      return [...old, { ...dish, quantity: 1 }];
    });

    setNotice(`${dish.name} added to your cart.`);
    setError('');
  }

  function changeQuantity(id, delta) {
    setCart(old =>
      old
        .map(item =>
          item.id === id
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter(item => item.quantity > 0)
    );
  }

  function removeItem(id) {
    setCart(old => old.filter(item => item.id !== id));
    setNotice('Item removed from your cart.');
  }

  // LLM-backed Genie. Server-side catalogue filters remain the source of truth.
  async function askGenie() {
    const prompt = geniePrompt.trim();
    if (!prompt) { setGenieMessage('Tell me what you would like to eat, your budget, or any dietary preference.'); setGenieResults([]); setGenieTrace([]); return; }
    setGenieMessage('Genie is checking the menu and thinking…');
    setGenieTrace(['Applying dietary and allergen filters', 'Finding open restaurants', 'Consulting the configured LLM']);
    try {
      const result = await request('/api/genie/chat', { method: 'POST', body: JSON.stringify({ message: prompt, city: profile?.city || city || null, diet: profile?.diet || diet || null, allergens: profile?.allergens || [] }) });
      setGenieMessage(result.message || 'Here are some matching options.');
      setGenieResults(result.dishes || []);
      setGenieTrace([`Verified catalogue matches: ${(result.dishes || []).length}`, `LLM: ${result.model || 'configured provider'}`, 'No order placed; explicit checkout confirmation is required']);
    } catch (err) {
      setGenieMessage(err.message || 'Genie could not reach the AI service.');
      setGenieResults([]);
      setGenieTrace(['Check backend connection and OPENAI_API_KEY configuration']);
    }
  }

  async function submitAuth(e) {
    e.preventDefault();
    setError('');
    setNotice('');

    try {
      const payload = authMode === 'signup'
        ? {
            name: auth.name,
            email: auth.email,
            password: auth.password,
            city: auth.city,
            diet: auth.diet || 'veg',
            allergens: auth.allergens
              .split(',')
              .map(x => x.trim())
              .filter(Boolean),
            budget: Number(auth.budget)
          }
        : {
            email: auth.email,
            password: auth.password
          };

      if (authMode === 'signup') {
        await request('/auth/signup', {
          method: 'POST',
          body: JSON.stringify(payload)
        });

        setNotice('Account created. Please log in.');
        setAuthMode('login');
      } else {
        const result = await request('/auth/login', {
          method: 'POST',
          body: JSON.stringify(payload)
        });

        localStorage.setItem('twiggy_token', result.access_token);
        setToken(result.access_token);
        setNotice('Welcome back!');
        setTab('profile');
      }
    } catch (e) {
      setError(e.message);
    }
  }

  function logout() {
    localStorage.removeItem('twiggy_token');
    setToken('');
    setProfile(null);
    setNotice('You have logged out.');
  }

  // Checkout
  function updatePayment(field, value) {
    setPayment(old => ({
      ...old,
      [field]: value
    }));
  }

  function continueToCheckout() {
    if (cart.length === 0) {
      setError('Your cart is empty.');
      return;
    }

    setCheckoutStep(1);
    setTab('checkout');
    setError('');
    setNotice('');
  }

  function validateContact() {
    if (!/^[6-9]\d{9}$/.test(payment.phone)) {
      setError('Please enter a valid 10-digit mobile number.');
      return false;
    }

    setError('');
    setCheckoutStep(2);
    return true;
  }

  function placeDemoOrder(e) {
    e.preventDefault();
    setError('');

    if (!/^[6-9]\d{9}$/.test(payment.phone)) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    if (
      payment.method === 'upi' &&
      !/^[\w.-]+@[\w.-]+$/.test(payment.upiId.trim())
    ) {
      setError('Please enter a valid demo UPI ID.');
      return;
    }

    if (payment.method === 'card') {
      const number = payment.cardNumber.replace(/\s/g, '');

      if (
        !payment.cardHolder.trim() ||
        !/^\d{16}$/.test(number) ||
        !/^(0[1-9]|1[0-2])\/\d{2}$/.test(payment.expiry) ||
        !/^\d{3,4}$/.test(payment.cvv)
      ) {
        setError('Please enter valid demo card details.');
        return;
      }
    }

    const newOrder = {
      id: `TG${Date.now()}`,
      items: [...cart],
      subtotal: total,
      deliveryFee,
      platformFee,
      total: grandTotal,
      method: payment.method,
      phone: payment.phone,
      status: payment.method === 'cod'
        ? 'Confirmed — payment due on delivery'
        : 'Demo payment successful'
    };

    setOrder(newOrder);
    setCart([]);
    setCheckoutStep(3);
  }

  function finishOrder() {
    setTab('discover');
    setCheckoutStep(1);
    setOrder(null);
    setSelectedRestaurant(null);
    setPayment({
      phone: '',
      method: 'upi',
      upiId: '',
      cardHolder: '',
      cardNumber: '',
      expiry: '',
      cvv: ''
    });
    loadCatalog();
    setNotice('Thank you for ordering with Twiggy Genie!');
  }

  // Filtered data
  const restaurantById = useMemo(
    () => Object.fromEntries(
      restaurants.map(r => [String(r.id), r])
    ),
    [restaurants]
  );

  const visibleRestaurants = useMemo(() => {
    return restaurants.filter(r =>
      `${r.name || ''} ${r.cuisine || ''} ${r.description || ''}`
        .toLowerCase()
        .includes(query.toLowerCase())
    );
  }, [restaurants, query]);

  const visibleDishes = useMemo(() => {
    return dishes.filter(d =>
      `${d.name || ''} ${d.veg_type || ''}`
        .toLowerCase()
        .includes(query.toLowerCase())
    );
  }, [dishes, query]);

  // Reusable dish card
  function DishCard({ dish, index, showRestaurant = false }) {
    return (
      <article className="dish-card">
        <div className={`dish-art dish-${index % 4}`}>
          {['🥙', '🍲', '🍱', '🥘'][index % 4]}

          <span className={
            dish.veg_type === 'veg'
              ? 'veg-dot'
              : 'nonveg-dot'
          } />
        </div>

        <div className="dish-info">
          <div className="dish-title">
            <h3>{dish.name}</h3>
            <strong>{money(dish.price)}</strong>
          </div>

          <p>
            {showRestaurant
              ? restaurantById[dish.restaurant_id]?.name || 'Twiggy kitchen'
              : dish.veg_type === 'veg'
                ? 'Vegetarian'
                : 'Non-vegetarian'}
          </p>

          <div className="dish-meta">
            <span>
              <Star size={13} fill="currentColor" />
              {dish.rating ?? '—'}
            </span>

            <span>
              <Flame size={13} />
              Spice {dish.spice_level ?? '—'}
            </span>

            {dish.jain_friendly && <span>Jain friendly</span>}
          </div>

          <button
            className="add-btn"
            onClick={() => addDish(dish)}
          >
            + Add to cart
          </button>
        </div>
      </article>
    );
  }

  return (
    <div className="app-shell">

      {/* HEADER */}

      <header className="topbar">
        <a
          className="brand"
          href="#"
          onClick={e => {
            e.preventDefault();
            setTab('discover');
            setSelectedRestaurant(null);
            setQuery('');
            loadCatalog();
          }}
        >
          <span className="brand-mark">
            <Sparkles size={21} />
          </span>

          <span>
            Twiggy<span className="brand-accent">Genie</span>
            <small>GOOD FOOD, MADE SIMPLE</small>
          </span>
        </a>

        <nav>
          <button
            className={tab === 'discover' ? 'nav active' : 'nav'}
            onClick={() => {
              setTab('discover');
              setSelectedRestaurant(null);
              setQuery('');
              loadCatalog();
            }}
          >
            Discover
          </button>

          <button
            className={tab === 'cart' ? 'nav active' : 'nav'}
            onClick={() => setTab('cart')}
          >
            <ShoppingBag size={15} />
            My cart
            <b className="cart-count">{cartCount}</b>
          </button>

          <button
            className={tab === 'profile' ? 'nav active' : 'nav'}
            onClick={() => setTab('profile')}
          >
            <UserRound size={15} />
            {profile ? 'My profile' : 'Sign in'}
          </button>
        </nav>
      </header>

      <main>

        {/* NOTIFICATIONS */}

        {notice && (
          <div className="notice">
            {notice}
            <button onClick={() => setNotice('')}>×</button>
          </div>
        )}

        {error && (
          <div className="error">
            {error}
            <button onClick={() => setError('')}>×</button>
          </div>
        )}

        {/* DISCOVER */}

        {tab === 'discover' && (
          <>
            {!selectedRestaurant && (
              <section className="hero">
                <div className="hero-copy">
                  <span className="eyebrow">
                    <Sparkles size={14} />
                    YOUR PERSONAL FOOD COMPANION
                  </span>

                  <h1>
                    Cravings meet<br />
                    <em>their match.</em>
                  </h1>

                  <p>
                    Discover dishes you'll love. Explore nearby
                    kitchens and build your perfect meal.
                  </p>

                  <div className="hero-search">
                    <Search size={19} />
                    <input
                      value={query}
                      onChange={e => setQuery(e.target.value)}
                      placeholder="Search restaurants or dishes"
                    />
                  </div>
                </div>

                <div className="hero-art">
                  <div className="art-circle">
                    <span>🍜</span>
                  </div>
                  <div className="floating-note">
                    Fresh picks<br />
                    <strong>for your mood</strong>
                  </div>
                  <div className="art-spark">✦</div>
                </div>
              </section>
            )}

            {!selectedRestaurant && (
              <section className="genie-workspace">
                <div className="genie-intro">
                  <div className="genie-orb"><Sparkles size={24}/></div>
                  <div>
                    <span className="genie-kicker">MEET YOUR FOOD AGENT</span>
                    <h2>What are we craving today?</h2>
                    <p>Tell Genie your mood, budget and food preferences. Your cart stays in your control.</p>
                  </div>
                </div>
                <div className="genie-input-row">
                  <input value={geniePrompt} onChange={e => setGeniePrompt(e.target.value)} onKeyDown={e => e.key === 'Enter' && askGenie()} placeholder="e.g. Spicy vegetarian dinner under ₹300, no peanuts…" aria-label="Ask Genie for food" />
                  <button className="genie-send" onClick={askGenie}><Sparkles size={16}/> Ask Genie</button>
                </div>
                <div className="genie-chips">
                  {['Spicy veg under ₹300','Jain-friendly lunch','Dessert under ₹150','High-rated South Indian'].map(x => <button key={x} onClick={() => setGeniePrompt(x)}>{x}</button>)}
                </div>
                <div className="genie-response">
                  <div className="genie-response-head"><span><span className="live-dot"/> GENIE RESPONSE</span><small>Catalogue-aware suggestions</small></div>
                  <p>{genieMessage}</p>
                  {genieTrace.length > 0 && <div className="genie-trace">{genieTrace.map((x,i) => <span key={i}><i>✓</i>{x}</span>)}</div>}
                  {genieResults.length > 0 && <div className="genie-picks">{genieResults.map(d => <article className="genie-pick" key={d.id}><div className="pick-emoji">{d.veg_type === 'veg' ? '🥗' : '🍛'}</div><div className="pick-info"><b>{d.name}</b><small>{restaurantByIdForUI(restaurants, d.restaurant_id)} · Spice {d.spice_level}/5</small><strong>₹{d.price} · ★ {d.rating}</strong></div><button onClick={() => addDish(d)}>+ Add</button></article>)}</div>}
                </div>
                <div className="genie-safety"><span>✳</span> Safety first: suggestions are filtered against available dataset fields. Always verify allergen information with the restaurant before eating.</div>
              </section>
            )}

            {/* FILTERS */}

            <section className="filters">
              <div>
                <label><MapPin size={15} /> CITY</label>
                <select
                  value={city}
                  onChange={e => setCity(e.target.value)}
                >
                  <option value="">All cities</option>
                  {cities.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label><Leaf size={15} /> FOOD TYPE</label>
                <select
                  value={diet}
                  onChange={e => setDiet(e.target.value)}
                >
                  <option value="">All dishes</option>
                  <option value="veg">Vegetarian</option>
                  <option value="nonveg">Non-vegetarian</option>
                </select>
              </div>

              <div>
                <label>₹ MAX PRICE</label>
                <input
                  type="number"
                  min="0"
                  value={maxPrice}
                  onChange={e => setMaxPrice(e.target.value)}
                  placeholder="Any budget"
                />
              </div>

              <button
                className="primary filter-btn"
                onClick={
                  selectedRestaurant
                    ? () => openRestaurant(selectedRestaurant)
                    : loadCatalog
                }
              >
                Apply filters
              </button>
            </section>

            {/* RESTAURANTS */}

            {!selectedRestaurant && (
              <>
                <section className="section-heading">
                  <div>
                    <span className="eyebrow">
                      EXPLORE YOUR NEIGHBOURHOOD
                    </span>
                    <h2>Restaurants to love</h2>
                  </div>

                  <span className="result-count">
                    {visibleRestaurants.length} places
                  </span>
                </section>

                {loading ? (
                  <p className="empty">Loading restaurants...</p>
                ) : (
                  <div className="restaurant-grid">
                    {visibleRestaurants.map((r, i) => (
                      <article
                        className="restaurant-card"
                        key={r.id}
                        onClick={() => openRestaurant(r)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openRestaurant(r);
                          }
                        }}
                      >
                        <div className={`restaurant-cover cover-${i % 4}`}>
                          <span className="cover-emoji">
                            {['🍛', '🥗', '🍜', '🥘'][i % 4]}
                          </span>

                          <span className="open-pill">
                            {r.is_open ? '● Open now' : 'Closed'}
                          </span>
                        </div>

                        <div className="card-body">
                          <div className="card-title">
                            <h3>{r.name}</h3>
                            <span className="rating">
                              <Star size={14} fill="currentColor" />
                              {r.rating ?? '—'}
                            </span>
                          </div>

                          <p>
                            {r.cuisine || 'Local favourites'} · {r.city}
                          </p>

                          <small>
                            {r.description ||
                              'Explore the menu and find something delicious.'}
                          </small>

                          <p className="menu-link">View menu →</p>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* RESTAURANT MENU */}

            {selectedRestaurant && (
              <section className="restaurant-menu-page">
                <button
                  className="secondary"
                  onClick={backToRestaurants}
                >
                  <ArrowLeft size={16} />
                  Back to restaurants
                </button>

                <div className="menu-header">
                  <span className="eyebrow">
                    <Utensils size={14} /> RESTAURANT MENU
                  </span>

                  <h2>{selectedRestaurant.name}</h2>

                  <p>
                    {selectedRestaurant.cuisine} · {selectedRestaurant.city}
                  </p>

                  <div className="dish-meta">
                    <span>
                      <Star size={14} fill="currentColor" />
                      {selectedRestaurant.rating ?? '—'}
                    </span>

                    <span>
                      <Clock size={14} />
                      {selectedRestaurant.open_hours || 'Hours not listed'}
                    </span>

                    <span>
                      {selectedRestaurant.is_open ? 'Open now' : 'Closed'}
                    </span>
                  </div>
                </div>

                <section className="section-heading">
                  <div>
                    <span className="eyebrow">FRESHLY PREPARED</span>
                    <h2>Available dishes</h2>
                  </div>

                  <span className="result-count">
                    {visibleDishes.length} dishes
                  </span>
                </section>

                {loading ? (
                  <p className="empty">Loading menu...</p>
                ) : visibleDishes.length === 0 ? (
                  <p className="empty">
                    No dishes found for this restaurant with the selected filters.
                  </p>
                ) : (
                  <div className="dish-grid">
                    {visibleDishes.map((dish, i) => (
                      <DishCard key={dish.id} dish={dish} index={i} />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* POPULAR DISHES */}

            {!selectedRestaurant && (
              <>
                <section className="section-heading dish-heading">
                  <div>
                    <span className="eyebrow">
                      PICK SOMETHING DELICIOUS
                    </span>
                    <h2>Popular dishes</h2>
                  </div>

                  <span className="result-count">
                    {visibleDishes.length} dishes
                  </span>
                </section>

                <div className="dish-grid">
                  {visibleDishes.map((dish, i) => (
                    <DishCard
                      key={dish.id}
                      dish={dish}
                      index={i}
                      showRestaurant
                    />
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {/* CART PAGE */}

        {tab === 'cart' && (
          <section className="panel-page">
            <span className="eyebrow">YOUR PICKS</span>
            <h2>Your cart</h2>

            <p className="muted">
              Review all the delicious dishes you've selected.
            </p>

            {cart.length === 0 ? (
              <div className="empty-card">
                <ShoppingBag size={38} />
                <h3>Your cart is waiting</h3>
                <p>Explore the menu and add a dish to get started.</p>

                <button
                  className="primary"
                  onClick={() => setTab('discover')}
                >
                  Explore dishes
                </button>
              </div>
            ) : (
              <div className="cart-layout">
                <div className="cart-list">
                  <h3>Your items ({cartCount})</h3>

                  {cart.map(item => (
                    <div className="cart-row" key={item.id}>
                      <div className="cart-emoji">🍽️</div>

                      <div className="cart-name">
                        <b>{item.name}</b>
                        <small>{money(item.price)} each</small>
                      </div>

                      <div className="quantity">
                        <button onClick={() => changeQuantity(item.id, -1)}>
                          −
                        </button>

                        <b>{item.quantity}</b>

                        <button onClick={() => changeQuantity(item.id, 1)}>
                          +
                        </button>
                      </div>

                      <strong>
                        {money(Number(item.price) * item.quantity)}
                      </strong>

                      <button
                        className="remove-item"
                        title="Remove item"
                        onClick={() => removeItem(item.id)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>

                <aside className="summary">
                  <h3>Order summary</h3>

                  <p>
                    <span>Items subtotal</span>
                    <b>{money(total)}</b>
                  </p>

                  <p>
                    <span>Delivery fee</span>
                    <b>{money(deliveryFee)}</b>
                  </p>

                  <p>
                    <span>Platform fee</span>
                    <b>{money(platformFee)}</b>
                  </p>

                  <hr />

                  <p className="grand">
                    <span>Grand total</span>
                    <b>{money(grandTotal)}</b>
                  </p>

                  <button
                    className="primary full"
                    onClick={continueToCheckout}
                  >
                    Continue to checkout →
                  </button>

                  <div className="demo-warning">
                    Demo checkout. Prices and fees are illustrative.
                  </div>
                </aside>
              </div>
            )}
          </section>
        )}

        {/* CHECKOUT PAGE */}

        {tab === 'checkout' && (
          <section className="panel-page checkout-page">

            {checkoutStep !== 3 && (
              <>
                <button
                  className="secondary"
                  onClick={() => setTab('cart')}
                >
                  <ArrowLeft size={16} /> Back to cart
                </button>

                <span className="eyebrow checkout-eyebrow">
                  <Sparkles size={15} /> ALMOST THERE!
                </span>

                <h2>Complete your order</h2>

                <p className="muted">
                  Delicious food is just a few steps away.
                </p>

                <div className="checkout-progress">
                  <div className="progress-active">1. Contact</div>
                  <div className={checkoutStep >= 2 ? 'progress-active' : ''}>
                    2. Payment
                  </div>
                  <div>3. Confirmation</div>
                </div>
              </>
            )}

            {/* CONTACT STEP */}

            {checkoutStep === 1 && (
              <div className="checkout-layout">
                <div className="checkout-card">
                  <div className="checkout-icon">
                    <Smartphone size={24} />
                  </div>

                  <h3>Delivery contact</h3>

                  <p className="muted">
                    Enter your mobile number for order updates.
                  </p>

                  <label className="checkout-label">
                    Mobile number
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength="10"
                      placeholder="Enter 10-digit mobile number"
                      value={payment.phone}
                      onChange={e =>
                        updatePayment(
                          'phone',
                          e.target.value.replace(/\D/g, '').slice(0, 10)
                        )
                      }
                    />
                  </label>

                  <button
                    className="primary full"
                    onClick={validateContact}
                  >
                    Continue to payment →
                  </button>
                </div>

                <CheckoutSummary
                  cart={cart}
                  total={total}
                  deliveryFee={deliveryFee}
                  platformFee={platformFee}
                  grandTotal={grandTotal}
                />
              </div>
            )}

            {/* PAYMENT STEP */}

            {checkoutStep === 2 && (
              <div className="checkout-layout">
                <form
                  className="checkout-card"
                  onSubmit={placeDemoOrder}
                >
                  <div className="checkout-icon">
                    <CreditCard size={24} />
                  </div>

                  <h3>Choose payment method</h3>

                  <p className="muted">
                    Select your preferred demo payment option.
                  </p>

                  <div className="payment-options">
                    <label className={
                      payment.method === 'upi'
                        ? 'payment-option selected'
                        : 'payment-option'
                    }>
                      <input
                        type="radio"
                        name="payment"
                        checked={payment.method === 'upi'}
                        onChange={() => updatePayment('method', 'upi')}
                      />
                      <span>📲 UPI</span>
                      <small>Google Pay, PhonePe, BHIM</small>
                    </label>

                    <label className={
                      payment.method === 'card'
                        ? 'payment-option selected'
                        : 'payment-option'
                    }>
                      <input
                        type="radio"
                        name="payment"
                        checked={payment.method === 'card'}
                        onChange={() => updatePayment('method', 'card')}
                      />
                      <span>💳 Credit / Debit card</span>
                      <small>Card payment demonstration</small>
                    </label>

                    <label className={
                      payment.method === 'cod'
                        ? 'payment-option selected'
                        : 'payment-option'
                    }>
                      <input
                        type="radio"
                        name="payment"
                        checked={payment.method === 'cod'}
                        onChange={() => updatePayment('method', 'cod')}
                      />
                      <span>💵 Cash on delivery</span>
                      <small>Pay when your order arrives</small>
                    </label>
                  </div>

                  {payment.method === 'upi' && (
                    <label className="checkout-label">
                      Demo UPI ID
                      <input
                        placeholder="example@upi"
                        value={payment.upiId}
                        onChange={e =>
                          updatePayment('upiId', e.target.value)
                        }
                      />
                    </label>
                  )}

                  {payment.method === 'card' && (
                    <>
                      <label className="checkout-label">
                        Cardholder name
                        <input
                          placeholder="Demo cardholder name"
                          value={payment.cardHolder}
                          onChange={e =>
                            updatePayment('cardHolder', e.target.value)
                          }
                        />
                      </label>

                      <label className="checkout-label">
                        Demo card number
                        <input
                          inputMode="numeric"
                          maxLength="16"
                          placeholder="Enter 16 demo digits"
                          value={payment.cardNumber}
                          onChange={e =>
                            updatePayment(
                              'cardNumber',
                              e.target.value.replace(/\D/g, '').slice(0, 16)
                            )
                          }
                        />
                      </label>

                      <div className="card-fields">
                        <label className="checkout-label">
                          Expiry
                          <input
                            placeholder="MM/YY"
                            maxLength="5"
                            value={payment.expiry}
                            onChange={e =>
                              updatePayment('expiry', e.target.value)
                            }
                          />
                        </label>

                        <label className="checkout-label">
                          Demo CVV
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength="4"
                            placeholder="Demo CVV"
                            value={payment.cvv}
                            onChange={e =>
                              updatePayment(
                                'cvv',
                                e.target.value.replace(/\D/g, '')
                              )
                            }
                          />
                        </label>
                      </div>
                    </>
                  )}

                  <div className="demo-warning">
                    This is a simulated payment interface. Do not enter
                    real card details, CVV, UPI PIN or OTP. No real
                    transaction will occur.
                  </div>

                  <button className="primary full" type="submit">
                    {payment.method === 'cod'
                      ? 'Confirm demo order'
                      : `Pay ${money(grandTotal)} (demo)`}
                  </button>

                  <button
                    type="button"
                    className="secondary full back-payment"
                    onClick={() => setCheckoutStep(1)}
                  >
                    Back to contact
                  </button>
                </form>

                <CheckoutSummary
                  cart={cart}
                  total={total}
                  deliveryFee={deliveryFee}
                  platformFee={platformFee}
                  grandTotal={grandTotal}
                />
              </div>
            )}

            {/* ORDER CONFIRMATION */}

            {checkoutStep === 3 && order && (
              <div className="success-card">
                <div className="success-icon">
                  <CheckCircle size={42} />
                </div>

                <span className="eyebrow">TWIGGY GENIE</span>

                <h2>Your order is confirmed!</h2>

                <p>
                  Thank you for choosing Twiggy Genie.
                  We hope you enjoy every bite!
                </p>

                <div className="order-reference">
                  <small>DEMO ORDER REFERENCE</small>
                  <h3>{order.id}</h3>
                </div>

                <div className="order-reference">
                  <small>PAYMENT STATUS</small>
                  <h3>{order.status}</h3>
                </div>

                <div className="confirmed-items">
                  <h3>Order details</h3>

                  {order.items.map(item => (
                    <div key={item.id}>
                      <span>
                        {item.name} × {item.quantity}
                      </span>
                      <b>
                        {money(Number(item.price) * item.quantity)}
                      </b>
                    </div>
                  ))}

                  <hr />

                  <div>
                    <strong>Total paid / due</strong>
                    <strong>{money(order.total)}</strong>
                  </div>
                </div>

                <div className="demo-warning">
                  This is a local demo confirmation. No actual payment
                  was processed and no restaurant received this order.
                </div>

                <button className="primary full" onClick={finishOrder}>
                  Explore more food
                </button>
              </div>
            )}
          </section>
        )}

        {/* PROFILE */}

        {tab === 'profile' && (
          <section className="panel-page auth-page">
            <div className="auth-intro">
              <span className="eyebrow">
                <UserRound size={14} /> YOUR TWIGGY ACCOUNT
              </span>

              <h2>
                {profile ? `Hello, ${profile.name}` : 'A little more you.'}
              </h2>

              <p className="muted">
                {profile
                  ? 'Your saved food preferences and account details.'
                  : 'Sign in or create an account to save your food preferences.'}
              </p>
            </div>

            {profile ? (
              <div className="profile-card">
                <div className="avatar">
                  {profile.name?.[0]?.toUpperCase() || 'T'}
                </div>

                <h3>{profile.name}</h3>
                <p>{profile.email}</p>

                <div className="profile-details">
                  <span>City <b>{profile.city}</b></span>
                  <span>Diet <b>{profile.diet}</b></span>
                  <span>Budget <b>₹{profile.budget}</b></span>
                  <span>
                    Allergens
                    <b>{profile.allergens?.join(', ') || 'None listed'}</b>
                  </span>
                </div>

                <button className="secondary" onClick={logout}>
                  <LogOut size={16} /> Log out
                </button>
              </div>
            ) : (
              <form className="auth-card" onSubmit={submitAuth}>
                <div className="auth-tabs">
                  <button
                    type="button"
                    className={authMode === 'login' ? 'selected' : ''}
                    onClick={() => setAuthMode('login')}
                  >
                    Log in
                  </button>

                  <button
                    type="button"
                    className={authMode === 'signup' ? 'selected' : ''}
                    onClick={() => setAuthMode('signup')}
                  >
                    Create account
                  </button>
                </div>

                {authMode === 'signup' && (
                  <label>
                    Full name
                    <input
                      required
                      value={auth.name}
                      onChange={e =>
                        setAuth({ ...auth, name: e.target.value })
                      }
                    />
                  </label>
                )}

                <label>
                  Email
                  <input
                    type="email"
                    required
                    value={auth.email}
                    onChange={e =>
                      setAuth({ ...auth, email: e.target.value })
                    }
                  />
                </label>

                <label>
                  Password
                  <input
                    type="password"
                    minLength="8"
                    required
                    value={auth.password}
                    onChange={e =>
                      setAuth({ ...auth, password: e.target.value })
                    }
                  />
                </label>

                {authMode === 'signup' && (
                  <>
                    <label>
                      City
                      <select
                        value={auth.city}
                        onChange={e =>
                          setAuth({ ...auth, city: e.target.value })
                        }
                      >
                        {cities.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Diet preference
                      <select
                        value={auth.diet}
                        onChange={e =>
                          setAuth({ ...auth, diet: e.target.value })
                        }
                      >
                        <option value="veg">Vegetarian</option>
                        <option value="nonveg">Non-vegetarian</option>
                        <option value="jain">Jain</option>
                        <option value="eggetarian">Eggetarian</option>
                      </select>
                    </label>

                    <label>
                      Allergens
                      <input
                        value={auth.allergens}
                        onChange={e =>
                          setAuth({ ...auth, allergens: e.target.value })
                        }
                        placeholder="peanut, gluten"
                      />
                    </label>

                    <label>
                      Default budget (₹)
                      <input
                        type="number"
                        min="0"
                        value={auth.budget}
                        onChange={e =>
                          setAuth({ ...auth, budget: e.target.value })
                        }
                      />
                    </label>
                  </>
                )}

                <button className="primary full" type="submit">
                  {authMode === 'login' ? 'Log in' : 'Create account'}
                </button>
              </form>
            )}
          </section>
        )}
      </main>

      {/* FOOTER */}

      <footer>
        <div className="footer-brand">
          Twiggy<span>Genie</span>
        </div>

        <p>Find your next favourite bite. Built with FastAPI + React.</p>

        <small>
          Local development demo · Restaurant and dish data from the project dataset
        </small>
      </footer>
    </div>
  );
}

function restaurantByIdForUI(restaurants, id) {
  return restaurants.find(r => r.id === id)?.name || 'Restaurant';
}

// CHECKOUT SUMMARY COMPONENT

function CheckoutSummary({
  cart,
  total,
  deliveryFee,
  platformFee,
  grandTotal
}) {
  return (
    <aside className="summary checkout-summary">
      <h3>🛍️ Your order</h3>

      {cart.map(item => (
        <div className="checkout-item" key={item.id}>
          <div>
            <b>{item.name}</b>
            <small>Quantity: {item.quantity}</small>
          </div>

          <strong>
            {money(Number(item.price) * item.quantity)}
          </strong>
        </div>
      ))}

      <hr />

      <p>
        <span>Items subtotal</span>
        <b>{money(total)}</b>
      </p>

      <p>
        <span>Delivery fee</span>
        <b>{money(deliveryFee)}</b>
      </p>

      <p>
        <span>Platform fee</span>
        <b>{money(platformFee)}</b>
      </p>

      <hr />

      <p className="grand">
        <span>Grand total</span>
        <b>{money(grandTotal)}</b>
      </p>

      <div className="demo-warning">
        Illustrative demo pricing. No actual payment is collected.
      </div>
    </aside>
  );
}
