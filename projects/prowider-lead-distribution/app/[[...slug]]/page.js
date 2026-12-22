"use client";

import { useEffect, useState } from "react";

const SERVICE_OPTIONS = [
  { id: "service-1", name: "Service 1" },
  { id: "service-2", name: "Service 2" },
  { id: "service-3", name: "Service 3" }
];

function Header() {
  return (
    <header className="topbar">
      <a className="brand" href="/">
        <span className="brand-mark">P</span>
        <span>Prowider<span className="brand-dot">.</span><small>LEAD DISTRIBUTION</small></span>
      </a>
      <nav>
        <a href="/request-service">Request a service</a>
        <a href="/dashboard">Provider dashboard</a>
        <a href="/test-tools" className="nav-strong">Testing panel</a>
      </nav>
    </header>
  );
}

function Home() {
  return (
    <>
      <section className="hero">
        <div className="eyebrow"><span className="pulse" /> LEAD GENERATION & AUTOMATIC DISTRIBUTION</div>
        <h1>One enquiry.<br /><span>Three right providers.</span></h1>
        <p className="hero-copy">A working demonstration of Prowider's lead routing platform. Customers submit a service request, and eligible providers receive it through quota-aware, fair allocation.</p>
        <div className="hero-actions">
          <a className="button button-primary" href="/request-service">Submit an enquiry <span>↗</span></a>
          <a className="button button-secondary" href="/dashboard">View provider dashboard</a>
        </div>
        <div className="hero-meta"><span>01 / CUSTOMER REQUEST</span><span>02 / AUTOMATIC ALLOCATION</span><span>03 / LIVE DASHBOARD</span></div>
      </section>
      <section className="overview-grid">
        <div className="overview-card"><span className="card-number">01</span><h3>Customer enquiries</h3><p>Validated form with duplicate protection for each mobile number and service.</p><a href="/request-service">Open request form →</a></div>
        <div className="overview-card"><span className="card-number">02</span><h3>Fair lead allocation</h3><p>Three eligible providers per lead, mandatory provider rules and persistent rotation.</p><a href="/dashboard">View allocations →</a></div>
        <div className="overview-card"><span className="card-number">03</span><h3>Provider operations</h3><p>Monthly quota tracking, searchable lead lists and automatic dashboard refresh.</p><a href="/dashboard">Open dashboard →</a></div>
      </section>
      <section className="bottom-note"><div><span className="eyebrow">ASSIGNMENT DEMO</span><h2>Built around reliable backend behaviour.</h2></div><p>PostgreSQL · Next.js · Prisma · Serializable transactions · Signed payment webhooks</p></section>
    </>
  );
}

function RequestService() {
  const [form, setForm] = useState({ customerName: "", mobile: "", city: "", serviceId: "", description: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  function change(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/request-service", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not submit the enquiry.");
      setMessage({
        type: data.status === "DISTRIBUTED" ? "success" : "pending",
        text: data.status === "DISTRIBUTED"
          ? "Enquiry saved and distributed to three providers."
          : "Enquiry saved. Allocation is pending: " + (data.reason || "Please retry from the testing panel.")
      });
      setForm({ customerName: "", mobile: "", city: "", serviceId: "", description: "" });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-wrap narrow">
      <div className="page-heading"><span className="eyebrow">CUSTOMER PORTAL / 01</span><h1>Request a service</h1><p>Tell us what you need. Choose a service type for automatic distribution, or submit without one and the enquiry will be saved as pending allocation.</p></div>
      <form className="form-card" onSubmit={submit}>
        <div className="form-grid">
          <label>Customer name<input name="customerName" value={form.customerName} onChange={change} placeholder="Enter your full name" maxLength="100" required /></label>
          <label>Mobile number<input name="mobile" value={form.mobile} onChange={change} placeholder="10-digit mobile number" inputMode="numeric" pattern="[0-9]{10}" maxLength="10" required /></label>
          <label>City<input name="city" value={form.city} onChange={change} placeholder="Your city" maxLength="80" required /></label>
          <label>Service Type (optional)<select name="serviceId" value={form.serviceId} onChange={change}><option value="">Do not select a service</option>{SERVICE_OPTIONS.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label>
          <label className="full-width">Describe your requirement<textarea name="description" value={form.description} onChange={change} placeholder="Share a few details about the service you need..." rows="5" maxLength="2000" required /></label>
        </div>
        {message && <div className={"notice " + message.type}>{message.text}</div>}
        <div className="form-footer"><span>The same mobile number may enquire for different services. Without a service selection, allocation stays pending.</span><button className="button button-primary" disabled={busy}>{busy ? "Submitting..." : "Submit enquiry →"}</button></div>
      </form>
    </section>
  );
}

function Dashboard() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState("");
  const [service, setService] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  async function load() {
    try {
      const query = new URLSearchParams({ search, service, page: String(page) });
      const response = await fetch("/api/dashboard?" + query.toString(), { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to load dashboard.");
      setData(result);
      setLastUpdated(new Date());
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { load(); }, [search, service, page]);
  useEffect(() => {
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [search, service, page]);

  return (
    <section className="page-wrap wide">
      <div className="page-heading dashboard-heading"><div><span className="eyebrow">OPERATIONS / 02</span><h1>Provider dashboard</h1><p>All eight providers · Live lead counts · Monthly quota monitoring</p></div><div className="live-indicator"><span className="pulse" /> AUTO-REFRESH · 5 SEC</div></div>
      <div className="toolbar">
        <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search customer, mobile, city or requirement..." />
        <select value={service} onChange={(e) => { setService(e.target.value); setPage(1); }}><option value="">All services</option>{SERVICE_OPTIONS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <button className="button button-secondary compact" onClick={load}>Refresh ↻</button>
      </div>
      {error && <div className="notice error">{error}</div>}
      {!data && !error && <div className="loading">Loading provider data...</div>}
      {data && <div className="provider-grid">
        {data.providers.map((provider) => (
          <article className="provider-card" key={provider.id}>
            <div className="provider-top"><div><span className="provider-id">{provider.id.toUpperCase()}</span><h2>{provider.name}</h2></div><span className={"status-pill " + (provider.active ? "active" : "inactive")}>{provider.active ? "Active" : "Inactive"}</span></div>
            <div className="service-tags">{provider.services.map((item) => <span key={item}>{item}</span>)}</div>
            <div className="stats-row">
              <div><strong>{provider.totalLeadsReceived}</strong><small>Total received</small></div>
              <div><strong>{provider.monthlyUsed}<span> / {provider.monthlyQuota}</span></strong><small>This month</small></div>
              <div><strong>{provider.remainingQuota}</strong><small>Quota left</small></div>
            </div>
            <div className="quota-track"><span style={{ width: Math.min(100, provider.monthlyUsed / Math.max(1, provider.monthlyQuota) * 100) + "%" }} /></div>
            <div className="lead-list-heading"><span>RECENT LEADS</span><span>{provider.filteredCount} MATCHES</span></div>
            {provider.leads.length === 0 ? <div className="empty-leads">No leads match these filters.</div> : provider.leads.map((lead) => (
              <div className="lead-item" key={lead.id}>
                <div className="lead-title"><strong>{lead.customerName}</strong><span>{lead.service}</span></div>
                <div className="lead-meta">{lead.mobile} · {lead.city}</div>
                <p>{lead.description}</p>
                <small>Received {new Date(lead.dateReceived).toLocaleString("en-IN")}</small>
              </div>
            ))}
            {provider.filteredCount > provider.pageSize && <div className="provider-pagination"><span>Page {page} of {Math.max(1, Math.ceil(provider.filteredCount / provider.pageSize))}</span><button disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>←</button><button disabled={page >= Math.ceil(provider.filteredCount / provider.pageSize)} onClick={() => setPage((n) => n + 1)}>→</button></div>}
          </article>
        ))}
      </div>}
      <div className="update-foot">Data is read from PostgreSQL and refreshes automatically{lastUpdated ? " · Updated " + lastUpdated.toLocaleTimeString("en-IN") : ""}.</div>
    </section>
  );
}

function TestTools() {
  const [secret, setSecret] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  async function call(action) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/test-tools", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-tools-secret": secret },
        body: JSON.stringify({ action })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Testing action failed.");
      setResult({ action, payload });
      if (action !== "status") await loadStatus();
      else setStatus(payload);
    } catch (err) {
      setError(err.message);
      if (err.message.toLowerCase().includes("denied")) setUnlocked(false);
    } finally {
      setBusy(false);
    }
  }

  async function loadStatus() {
    const response = await fetch("/api/test-tools", { headers: { "x-test-tools-secret": secret }, cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Unable to load test status.");
    setStatus(payload);
  }

  async function unlock(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await loadStatus();
      setUnlocked(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const actions = [
    ["generate-one", "Generate 1 test lead", "lead"],
    ["generate-10", "Generate 10 simultaneously", "lead"],
    ["generate-20", "Generate 20 simultaneously", "lead"],
    ["simulate-success", "Simulate successful payment", "payment"],
    ["simulate-failure", "Simulate failed payment", "payment"],
    ["duplicate-webhook", "Trigger duplicate webhook", "payment"],
    ["invalid-signature", "Test invalid signature", "payment"],
    ["retry-allocations", "Retry pending allocations", "retry"],
    ["retry-notifications", "Retry failed notifications", "retry"],
    ["status", "Refresh quota and pending status", "retry"]
  ];

  return (
    <section className="page-wrap wide">
      <div className="page-heading"><span className="eyebrow">QUALITY & RELIABILITY / 03</span><h1>Testing panel</h1><p>Run the assignment's lead, concurrency, quota, payment-webhook and recovery tests.</p></div>
      {!unlocked ? <form className="unlock-card" onSubmit={unlock}>
        <div className="lock-icon">⌑</div><h2>Restricted testing tools</h2><p>This panel is protected. Enter the server-side <code>TEST_TOOLS_SECRET</code> configured by the project owner.</p>
        <label>Testing access key<input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Enter testing access key" required /></label>
        {error && <div className="notice error">{error}</div>}
        <button className="button button-primary" disabled={busy}>{busy ? "Checking..." : "Unlock testing panel →"}</button>
      </form> : <>
        <div className="test-layout">
          <div className="test-actions-card"><div className="section-title"><div><span className="eyebrow">TEST OPERATIONS</span><h2>Run a test</h2></div><span className="status-pill active">Protected</span></div>
            <div className="test-actions">{actions.map(([action, label, group]) => <button key={action} disabled={busy} onClick={() => call(action)} className="test-action"><span className="action-dot">{group === "payment" ? "₹" : group === "retry" ? "↻" : "+"}</span><span>{label}</span><b>→</b></button>)}</div>
            {error && <div className="notice error">{error}</div>}
          </div>
          <div className="test-result-card"><span className="eyebrow">LATEST RESULT</span><h2>{result ? result.action.replaceAll("-", " ") : "Waiting for a test"}</h2>{busy && <div className="loading">Running test...</div>}{result && <pre>{JSON.stringify(result.payload, null, 2)}</pre>}</div>
        </div>
        {status && <div className="test-status-grid">
          <div className="status-card"><span className="eyebrow">PROVIDER QUOTAS</span><h2>Monthly usage</h2>{status.providers.map((provider) => <div className="quota-line" key={provider.id}><span>{provider.name}</span><strong>{provider.used}/{provider.quota}</strong><small>{provider.remaining} left · {provider.subscriptionStatus}</small></div>)}</div>
          <div className="status-card"><span className="eyebrow">PENDING ALLOCATIONS</span><h2>{status.pending.length} waiting</h2>{status.pending.length === 0 ? <p className="muted">No pending allocations.</p> : status.pending.map((lead) => <div className="pending-line" key={lead.id}><strong>{lead.customerName} · {lead.service}</strong><small>{lead.reason}</small></div>)}</div>
          <div className="status-card"><span className="eyebrow">NOTIFICATION RETRIES</span><h2>{status.notifications.length} waiting</h2>{status.notifications.length === 0 ? <p className="muted">No pending notifications.</p> : status.notifications.map((item) => <div className="pending-line" key={item.id}><strong>{item.provider} · {item.customer}</strong><small>{item.status} · {item.error || "Ready to retry"}</small></div>)}</div>
        </div>}
        <button className="text-button" onClick={() => { setUnlocked(false); setSecret(""); setStatus(null); setResult(null); }}>Lock testing panel</button>
      </>}
    </section>
  );
}

export default function ProwiderApp() {
  const [path, setPath] = useState("/");
  useEffect(() => { setPath(window.location.pathname); }, []);
  return (
    <main>
      <Header />
      {path === "/request-service" ? <RequestService /> : path === "/dashboard" ? <Dashboard /> : path === "/test-tools" ? <TestTools /> : <Home />}
      <footer className="footer"><span>PROWIDER / PRACTICAL CODING ASSIGNMENT</span><span>Reliable lead routing · Built with Next.js & PostgreSQL</span></footer>
    </main>
  );
}