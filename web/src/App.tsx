import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  ShoppingCart,
  Mic,
  MicOff,
  Wrench,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Sparkles,
  LogOut,
  Trash2,
  Volume2,
  VolumeX,
  Users,
} from 'lucide-react';

interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  budget: number;
}

interface ToolTrace {
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
  isError?: boolean;
  durationMs: number;
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls?: ToolTrace[];
}

interface CartItem {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
}

interface CartState {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  totalAmount: number;
  estimatedEtaMinutes: number;
}

interface OrderState {
  id: string;
  restaurantName: string;
  totalAmount: number;
  status: string;
  estimatedEtaMinutes: number;
}

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('twiggy_token'));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am **Genie**, your Twiggy AI assistant. Try: *"order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian"*',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [cart, setCart] = useState<CartState>({
    restaurantId: null,
    restaurantName: null,
    items: [],
    totalAmount: 0,
    estimatedEtaMinutes: 0,
  });
  const [orders, setOrders] = useState<OrderState[]>([]);
  const [listening, setListening] = useState(false);
  const [voiceOut, setVoiceOut] = useState(false);
  const [groupLink, setGroupLink] = useState<string | null>(null);

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'demo'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authAddress, setAuthAddress] = useState('MG Road');
  const [authCity, setAuthCity] = useState('Bengaluru');
  const [authDiet, setAuthDiet] = useState<'veg' | 'jain' | 'eggetarian' | 'nonveg'>('veg');
  const [authAllergens, setAuthAllergens] = useState('peanut');
  const [authBudget, setAuthBudget] = useState(500);
  const [authError, setAuthError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!token) return;
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setUser(d.user))
      .catch(() => {
        localStorage.removeItem('twiggy_token');
        setToken(null);
      });

    fetch('/api/cart', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then(setCart)
      .catch(() => {});

    fetch('/api/orders', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => setOrders(d.orders || []))
      .catch(() => {});

    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = (ev) => {
      const updated = JSON.parse(ev.data) as OrderState;
      setOrders((prev) => {
        const idx = prev.findIndex((o) => o.id === updated.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        }
        return [updated, ...prev];
      });
    };
    return () => es.close();
  }, [token]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    try {
      const allergensList = authAllergens
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      let url = '/api/eval/token';
      let payload: Record<string, unknown> = {
        city: authCity,
        diet: authDiet,
        allergens: allergensList,
        budget: Number(authBudget),
      };

      if (authMode === 'login') {
        url = '/api/auth/login';
        payload = { email: authEmail, password: authPassword };
      } else if (authMode === 'signup') {
        url = '/api/auth/signup';
        payload = {
          name: authName || 'Twiggy User',
          email: authEmail,
          password: authPassword,
          city: authCity,
          address: authAddress,
          diet: authDiet,
          allergens: allergensList,
          budget: Number(authBudget),
        };
      }

      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || 'Authentication failed');
        return;
      }
      localStorage.setItem('twiggy_token', data.token);
      setToken(data.token);
    } catch {
      setAuthError('Network error. Is the backend running?');
    }
  }

  async function sendMessage(text?: string) {
    const msgText = (text ?? input).trim();
    if (!msgText || !token || loading) return;

    setInput('');
    const userMsg: ChatItem = { id: Date.now().toString(), role: 'user', content: msgText };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: msgText }),
      });
      const data = await resp.json();
      const replyText = data.reply || data.error || 'Done.';
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: replyText,
          toolCalls: data.toolCalls,
        },
      ]);
      if (voiceOut && 'speechSynthesis' in window) {
        const clean = replyText.replace(/\*\*/g, '');
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = 'en-IN';
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utter);
      }
      if (data.cart) setCart(data.cart);
      // Refresh orders if place_order was called
      if (data.toolCalls?.some((t: ToolTrace) => t.tool === 'place_order' && !t.isError)) {
        const ordResp = await fetch('/api/orders', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const ordData = await ordResp.json();
        setOrders(ordData.orders || []);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: Date.now().toString(), role: 'assistant', content: 'Network error. Please retry.' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function toggleVoice() {
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Voice recognition is not supported in this browser.');
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recognition = new (SpeechRec as any)();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    setListening(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setListening(false);
      sendMessage(transcript);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  async function createGroupOrder() {
    if (!token) return;
    const resp = await fetch('/api/group-orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ restaurantId: cart.restaurantId }),
    });
    const data = await resp.json();
    const url = `${window.location.origin}/?group=${data.groupId}`;
    setGroupLink(url);
    navigator.clipboard?.writeText(url).catch(() => {});
  }

  async function clearCart() {
    if (!token) return;
    const resp = await fetch('/api/cart/clear', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    setCart(await resp.json());
  }

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
        <form
          onSubmit={handleAuthSubmit}
          className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-orange-500/20 text-orange-400 rounded-xl">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Twiggy Genie</h1>
              <p className="text-xs text-slate-400">AI-Native Food Ordering & MCP Platform</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1 bg-slate-800 p-1 rounded-xl text-xs font-medium">
            {(['login', 'signup', 'demo'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setAuthMode(mode);
                  setAuthError(null);
                }}
                className={`py-1.5 rounded-lg capitalize cursor-pointer transition ${
                  authMode === mode
                    ? 'bg-orange-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {mode === 'demo' ? 'Quick Demo' : mode === 'login' ? 'Log In' : 'Sign Up'}
              </button>
            ))}
          </div>

          {authError && (
            <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
              {authError}
            </div>
          )}

          <div className="space-y-3 text-sm">
            {authMode === 'signup' && (
              <div>
                <label className="block text-slate-400 mb-1">Full Name</label>
                <input
                  required
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
                />
              </div>
            )}

            {authMode !== 'demo' && (
              <>
                <div>
                  <label className="block text-slate-400 mb-1">Email</label>
                  <input
                    required
                    type="email"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Password</label>
                  <input
                    required
                    type="password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
                  />
                </div>
              </>
            )}

            {authMode !== 'login' && (
              <>
                {authMode === 'signup' && (
                  <div>
                    <label className="block text-slate-400 mb-1">Delivery Address</label>
                    <input
                      required
                      value={authAddress}
                      onChange={(e) => setAuthAddress(e.target.value)}
                      placeholder="12th Main, Indiranagar"
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">City</label>
                    <select
                      value={authCity}
                      onChange={(e) => setAuthCity(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
                    >
                      {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Diet</label>
                    <select
                      value={authDiet}
                      onChange={(e) => setAuthDiet(e.target.value as typeof authDiet)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Allergens (comma-separated)</label>
                  <input
                    value={authAllergens}
                    onChange={(e) => setAuthAllergens(e.target.value)}
                    placeholder="peanut, shellfish, dairy"
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Default Budget (₹)</label>
                  <input
                    type="number"
                    value={authBudget}
                    onChange={(e) => setAuthBudget(Number(e.target.value))}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white"
                  />
                </div>
              </>
            )}
          </div>

          <button
            type="submit"
            className="w-full py-2.5 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl transition cursor-pointer"
          >
            {authMode === 'login'
              ? 'Log In'
              : authMode === 'signup'
                ? 'Create Account'
                : 'Start Ordering with Genie'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-slate-950">
      {/* Header */}
      <header className="h-14 border-b border-slate-800 px-6 flex items-center justify-between bg-slate-900/70 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-5 h-5 text-orange-400" />
          <span className="font-bold text-lg text-white">Twiggy Genie</span>
          {user && (
            <span className="ml-3 text-xs px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
              {user.city} • {user.diet.toUpperCase()}
              {user.allergens.length > 0 ? ` • No ${user.allergens.join(', ')}` : ''}
            </span>
          )}
        </div>
        <div className="flex items-center gap-4">
          <button
            onClick={() => setVoiceOut((v) => !v)}
            className={`text-xs flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer ${
              voiceOut
                ? 'bg-orange-500/20 border-orange-500/40 text-orange-300'
                : 'border-slate-700 text-slate-400 hover:text-white'
            }`}
            title="Toggle Voice Output"
          >
            {voiceOut ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            Voice Out
          </button>
          <button
            onClick={() => {
              localStorage.removeItem('twiggy_token');
              setToken(null);
            }}
            className="text-xs flex items-center gap-1.5 text-slate-400 hover:text-white cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Switch Profile
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Chat Column */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-2xl rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-orange-500 text-white'
                      : 'bg-slate-900 border border-slate-800 text-slate-200'
                  }`}
                >
                  {m.content}
                </div>

                {m.toolCalls && m.toolCalls.length > 0 && (
                  <div className="mt-2 max-w-2xl w-full space-y-1.5">
                    {m.toolCalls.map((tc, idx) => (
                      <details
                        key={idx}
                        className="bg-slate-900/60 border border-slate-800 rounded-lg px-3 py-1.5 text-xs"
                      >
                        <summary className="flex items-center gap-2 cursor-pointer text-slate-400 hover:text-slate-200">
                          <Wrench className="w-3.5 h-3.5 text-orange-400" />
                          <span className="font-mono text-orange-300">{tc.tool}</span>
                          <span className="text-slate-500">({tc.durationMs}ms)</span>
                          {tc.isError && (
                            <span className="text-red-400 flex items-center gap-1 ml-auto">
                              <ShieldAlert className="w-3.5 h-3.5" /> Guardrail/Error
                            </span>
                          )}
                        </summary>
                        <pre className="mt-2 text-[11px] text-slate-400 overflow-x-auto">
                          {JSON.stringify({ args: tc.args, result: tc.result }, null, 2)}
                        </pre>
                      </details>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="text-xs text-slate-400 animate-pulse">Genie is thinking...</div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Input Bar */}
          <div className="p-4 border-t border-slate-800 bg-slate-900/50">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="flex gap-2 max-w-4xl mx-auto"
            >
              <button
                type="button"
                onClick={toggleVoice}
                className={`p-3 rounded-xl border transition cursor-pointer ${
                  listening
                    ? 'bg-red-500/20 border-red-500 text-red-400'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                }`}
                title="Voice Ordering"
              >
                {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Genie to order food, swap dishes, or track your order..."
                className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-orange-500"
              />
              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white rounded-xl font-medium text-sm flex items-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" /> Send
              </button>
            </form>
          </div>
        </div>

        {/* Right Sidebar: Live Cart & Order Tracking */}
        <aside className="w-80 border-l border-slate-800 bg-slate-900/40 p-4 flex flex-col gap-6 overflow-y-auto">
          {/* Cart */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-orange-400" /> Live Cart
              </h2>
              {cart.items.length > 0 && (
                <button
                  onClick={clearCart}
                  className="text-xs text-slate-400 hover:text-red-400 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear
                </button>
              )}
            </div>

            {cart.items.length === 0 ? (
              <div className="text-xs text-slate-500 bg-slate-900 border border-slate-800 rounded-xl p-4 text-center">
                Your cart is empty
              </div>
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-3">
                <div className="text-xs font-medium text-orange-400">{cart.restaurantName}</div>
                <div className="space-y-2">
                  {cart.items.map((item) => (
                    <div key={item.dishId} className="flex justify-between text-xs">
                      <span className="text-slate-300">
                        {item.quantity}x {item.name}
                      </span>
                      <span className="text-slate-200 font-medium">
                        ₹{item.price * item.quantity}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="border-t border-slate-800 pt-2 flex justify-between text-sm font-semibold text-white">
                  <span>Total</span>
                  <span>₹{cart.totalAmount}</span>
                </div>
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> ETA: {cart.estimatedEtaMinutes} mins
                </div>
                <button
                  onClick={() => sendMessage('yes')}
                  className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Confirm & Place Order
                </button>
                <button
                  onClick={createGroupOrder}
                  className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5 text-orange-400" /> Share Group Order Link
                </button>
                {groupLink && (
                  <div className="text-[11px] text-emerald-400 break-all bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-2">
                    Copied: {groupLink}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live Orders */}
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Live Orders
            </h2>
            {orders.length === 0 ? (
              <div className="text-xs text-slate-500 bg-slate-900 border border-slate-800 rounded-xl p-4 text-center">
                No active orders
              </div>
            ) : (
              <div className="space-y-2.5">
                {orders.map((o) => (
                  <div
                    key={o.id}
                    className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs space-y-1.5"
                  >
                    <div className="flex justify-between font-medium text-white">
                      <span>{o.id}</span>
                      <span>₹{o.totalAmount}</span>
                    </div>
                    <div className="text-slate-400">{o.restaurantName}</div>
                    <div className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      {o.status}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
