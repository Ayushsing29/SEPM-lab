const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "data.json");

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const initial = { users: [], elections: [] };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2));
  }
}

function readData() {
  ensureDataFile();
  const raw = fs.readFileSync(DATA_FILE, "utf-8");
  return JSON.parse(raw);
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function hashPassword(password) {
  const salt = "static-salt-for-demo";
  return crypto.createHash("sha256").update(password + salt).digest("hex");
}

function generateId(prefix = "id") {
  return prefix + "_" + crypto.randomBytes(6).toString("hex");
}

function generateToken(user) {
  return jwt.sign({ username: user.username, role: user.role }, JWT_SECRET, { expiresIn: "12h" });
}

function authRequired(req, res, next) {
  const auth = req.headers["authorization"];
  if (!auth || !auth.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid Authorization header" });
  }
  const token = auth.slice(7);
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function adminRequired(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
}

// Seed default admin on startup
function seedAdmin() {
  const data = readData();
  const exists = data.users.find(u => u.username === "admin");
  if (!exists) {
    data.users.push({
      username: "admin",
      passwordHash: hashPassword("Admin@123"),
      role: "admin",
      status: "approved",
      createdAt: new Date().toISOString()
    });
    writeData(data);
    console.log("Seeded default admin: admin / Admin@123");
  }
}

ensureDataFile();
seedAdmin();

// Routes
app.get("/", (req, res) => {
  res.setHeader("Content-Type", "text/html");
  res.send(renderHtml());
});

app.post("/api/register", (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: "username and password are required" });
  }
  const data = readData();
  const exists = data.users.find(u => u.username === username);
  if (exists) {
    return res.status(400).json({ error: "Username already exists" });
  }
  data.users.push({ username, passwordHash: hashPassword(password), role: "voter", status: "pending", createdAt: new Date().toISOString() });
  writeData(data);
  return res.json({ message: "Registered successfully. Awaiting admin approval." });
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: "username and password are required" });
  }
  const data = readData();
  const user = data.users.find(u => u.username === username);
  if (!user || user.passwordHash !== hashPassword(password)) {
    return res.status(401).json({ error: "Invalid credentials" });
  }
  // Treat users without explicit status as approved for backward compatibility
  const status = user.status || "approved";
  if (status !== "approved") {
    return res.status(403).json({ error: "Account pending admin approval" });
  }
  const token = generateToken(user);
  return res.json({ token, role: user.role, username: user.username });
});

app.get("/api/me", authRequired, (req, res) => {
  res.json({ username: req.user.username, role: req.user.role });
});

 // Admin: list users (optionally filter by status)
 app.get("/api/users", authRequired, adminRequired, (req, res) => {
   const { status } = req.query;
   const data = readData();
   let users = data.users.map(u => ({
     username: u.username,
     role: u.role,
     status: u.status || "approved",
     createdAt: u.createdAt || null
   }));
   if (status) {
     users = users.filter(u => u.status === status);
   }
   res.json(users);
 });

 // Admin: approve a voter
 app.patch("/api/users/:username/approve", authRequired, adminRequired, (req, res) => {
   const data = readData();
   const user = data.users.find(u => u.username === req.params.username);
   if (!user) return res.status(404).json({ error: "User not found" });
   if (user.role === "admin") return res.status(400).json({ error: "Cannot modify admin account" });
   user.status = "approved";
   writeData(data);
   res.json({ username: user.username, role: user.role, status: user.status });
 });

app.post("/api/elections", authRequired, adminRequired, (req, res) => {
  const { name, options } = req.body;
  if (!name || !Array.isArray(options) || options.length < 2) {
    return res.status(400).json({ error: "name and options[>=2] are required" });
  }
  const cleanOptions = options.map(o => String(o)).filter(o => o.trim().length > 0);
  if (cleanOptions.length < 2) {
    return res.status(400).json({ error: "At least two non-empty options required" });
  }
  const data = readData();
  const election = {
    id: generateId("e"),
    name: String(name),
    options: cleanOptions,
    isOpen: true,
    createdBy: req.user.username,
    createdAt: new Date().toISOString(),
    votes: []
  };
  data.elections.push(election);
  writeData(data);
  res.json(election);
});

app.get("/api/elections", authRequired, (req, res) => {
  const { openOnly } = req.query;
  const data = readData();
  let elections = data.elections;
  if (openOnly === "true") {
    elections = elections.filter(e => e.isOpen);
  }
  res.json(elections.map(stripSensitive));
});

app.get("/api/elections/:id", authRequired, (req, res) => {
  const data = readData();
  const election = data.elections.find(e => e.id === req.params.id);
  if (!election) return res.status(404).json({ error: "Election not found" });
  res.json(stripSensitive(election));
});

app.patch("/api/elections/:id/open", authRequired, adminRequired, (req, res) => {
  const data = readData();
  const election = data.elections.find(e => e.id === req.params.id);
  if (!election) return res.status(404).json({ error: "Election not found" });
  election.isOpen = true;
  writeData(data);
  res.json(stripSensitive(election));
});

app.patch("/api/elections/:id/close", authRequired, adminRequired, (req, res) => {
  const data = readData();
  const election = data.elections.find(e => e.id === req.params.id);
  if (!election) return res.status(404).json({ error: "Election not found" });
  election.isOpen = false;
  writeData(data);
  res.json(stripSensitive(election));
});

app.post("/api/elections/:id/vote", authRequired, (req, res) => {
  const { optionIndex } = req.body;
  const data = readData();
  const election = data.elections.find(e => e.id === req.params.id);
  if (!election) return res.status(404).json({ error: "Election not found" });
  if (!election.isOpen) return res.status(400).json({ error: "Election is closed" });
  const idx = parseInt(optionIndex, 10);
  if (Number.isNaN(idx) || idx < 0 || idx >= election.options.length) {
    return res.status(400).json({ error: "Invalid optionIndex" });
  }
  const already = election.votes.find(v => v.username === req.user.username);
  if (already) {
    return res.status(400).json({ error: "You have already voted in this election" });
  }
  election.votes.push({ username: req.user.username, optionIndex: idx, at: new Date().toISOString() });
  writeData(data);
  res.json({ message: "Vote recorded" });
});

app.get("/api/elections/:id/results", authRequired, (req, res) => {
  const data = readData();
  const election = data.elections.find(e => e.id === req.params.id);
  if (!election) return res.status(404).json({ error: "Election not found" });
  const tally = tallyResults(election);
  res.json({ id: election.id, name: election.name, isOpen: election.isOpen, options: election.options, tally, totalVotes: election.votes.length });
});

function tallyResults(election) {
  const counts = Array(election.options.length).fill(0);
  for (const v of election.votes) {
    if (typeof v.optionIndex === "number" && v.optionIndex >= 0 && v.optionIndex < counts.length) {
      counts[v.optionIndex]++;
    }
  }
  return counts;
}

function stripSensitive(election) {
  const { votes, ...rest } = election;
  return { ...rest, totalVotes: votes.length, tally: tallyResults(election) };
}

function renderHtml() {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1" />',
    '  <title>Online Voting System</title>',
    '  <style>',
    '    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; padding: 0; background: #f6f7f9; }',
    '    header { background: #0d6efd; color: white; padding: 12px 16px; }',
    '    main { padding: 16px; max-width: 900px; margin: 0 auto; }',
    '    section { background: white; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin-bottom: 16px; }',
    '    h2 { margin: 0 0 12px 0; }',
    '    input, select, button, textarea { padding: 8px; margin: 4px 0; }',
    '    .row { display: flex; gap: 8px; flex-wrap: wrap; }',
    '    .danger { color: #b91c1c; }',
    '    .success { color: #065f46; }',
    '    .muted { color: #6b7280; }',
    '    .pill { display:inline-block; padding:2px 8px; border-radius:9999px; background:#eef2ff; color:#3730a3; font-size:12px; margin-left:8px;}',
    '    .option { padding: 6px 8px; border: 1px solid #e5e7eb; border-radius: 6px; margin: 4px 0; display:flex; justify-content: space-between; align-items: center;}',
    '    .election { border-top: 1px dashed #e5e7eb; padding-top: 8px; margin-top:8px; }',
    '    code { background:#f3f4f6; padding:2px 4px; border-radius:4px;}',
    '  </style>',
    '</head>',
    '<body>',
    '  <header>',
    '    <h1>Online Voting System <span id="roleBadge" class="pill"></span></h1>',
    '  </header>',
    '  <main>',
    '    <section id="authSection">',
    '      <h2>Authentication</h2>',
    '      <div class="row">',
    '        <div>',
    '          <h3>Login</h3>',
    '          <input id="loginUsername" placeholder="username" />',
    '          <input id="loginPassword" type="password" placeholder="password" />',
    '          <button onclick="login()">Login</button>',
    '        </div>',
    '        <div>',
    '          <h3>Register (voter)</h3>',
    '          <input id="regUsername" placeholder="username" />',
    '          <input id="regPassword" type="password" placeholder="password" />',
    '          <button onclick="register()">Register</button>',
    '        </div>',
    '      </div>',
    '      <p class="muted">Default admin: <code>admin</code> / <code>Admin@123</code></p>',
    '      <div id="authMsg"></div>',
    '    </section>',
    '',
    '    <section id="meSection" style="display:none;">',
    '      <div class="row" style="justify-content: space-between; align-items:center;">',
    '        <div>Signed in as <strong id="meName"></strong> (<span id="meRole"></span>)</div>',
    '        <div><button onclick="logout()">Logout</button></div>',
    '      </div>',
    '    </section>',
    '',
    '    <section id="adminSection" style="display:none;">',
    '      <h2>Admin Panel</h2>',
    '      <div>',
    '        <h3>Create Election</h3>',
    '        <input id="elName" placeholder="Election name" style="width: 100%;" />',
    '        <textarea id="elOptions" placeholder="Enter one option per line" rows="4" style="width: 100%;"></textarea>',
    '        <button onclick="createElection()">Create</button>',
    '      </div>',
    '      <div class="election">',
    '        <h3>Pending Voter Approvals</h3>',
    '        <div id="pendingUsers"></div>',
    '      </div>',
    '      <div class="election">',
    '        <h3>All Elections</h3>',
    '        <div id="adminElections"></div>',
    '      </div>',
    '    </section>',
    '',
    '    <section id="voterSection" style="display:none;">',
    '      <h2>Open Elections</h2>',
    '      <div id="voterElections"></div>',
    '    </section>',
    '  </main>',
    '',
    '  <script>',
    '    const api = {',
    '      token: localStorage.getItem("token") || "",',
    '      role: localStorage.getItem("role") || "",',
    '      username: localStorage.getItem("username") || "",',
    '      headers() {',
    '        return { "Content-Type": "application/json", "Authorization": "Bearer " + this.token };',
    '      }',
    '    };',
    '',
    '    function setAuthUi() {',
    '      const isAuthed = !!api.token;',
    '      document.getElementById("authSection").style.display = isAuthed ? "none" : "block";',
    '      document.getElementById("meSection").style.display = isAuthed ? "block" : "none";',
    '      document.getElementById("adminSection").style.display = isAuthed && api.role === "admin" ? "block" : "none";',
    '      document.getElementById("voterSection").style.display = isAuthed ? "block" : "none";',
    '      document.getElementById("meName").textContent = api.username || "";',
    '      document.getElementById("meRole").textContent = api.role || "";',
    '      const badge = document.getElementById("roleBadge");',
    '      badge.textContent = api.role ? api.role : "guest";',
    '      loadElections();',
    '      loadAdminElections();',
    '      loadPendingUsers();',
    '    }',
    '',
    '    async function register() {',
    '      const username = document.getElementById("regUsername").value.trim();',
    '      const password = document.getElementById("regPassword").value;',
    '      const res = await fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });',
    '      const data = await res.json();',
    '      document.getElementById("authMsg").textContent = res.ok ? "Registered. Awaiting admin approval." : (data.error || "Error");',
    '    }',
    '',
    '    async function login() {',
    '      const username = document.getElementById("loginUsername").value.trim();',
    '      const password = document.getElementById("loginPassword").value;',
    '      const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });',
    '      const data = await res.json();',
    '      if (res.ok) {',
    '        api.token = data.token; api.role = data.role; api.username = data.username;',
    '        localStorage.setItem("token", api.token);',
    '        localStorage.setItem("role", api.role);',
    '        localStorage.setItem("username", api.username);',
    '        setAuthUi();',
    '      } else {',
    '        document.getElementById("authMsg").textContent = data.error || "Login failed";',
    '      }',
    '    }',
    '',
    '    function logout() {',
    '      localStorage.removeItem("token");',
    '      localStorage.removeItem("role");',
    '      localStorage.removeItem("username");',
    '      api.token = ""; api.role = ""; api.username = "";',
    '      setAuthUi();',
    '    }',
    '',
    '    async function createElection() {',
    '      const name = document.getElementById("elName").value.trim();',
    '      const options = document.getElementById("elOptions").value.split("\\n").map(s => s.trim()).filter(Boolean);',
    '      const res = await fetch("/api/elections", { method: "POST", headers: api.headers(), body: JSON.stringify({ name, options }) });',
    '      const data = await res.json();',
    '      if (!res.ok) { alert(data.error || "Error"); return; }',
    '      document.getElementById("elName").value = "";',
    '      document.getElementById("elOptions").value = "";',
    '      loadAdminElections();',
    '      loadElections();',
    '    }',
    '',
    '    async function loadAdminElections() {',
    '      if (api.role !== "admin") { document.getElementById("adminElections").innerHTML = ""; return; }',
    '      const res = await fetch("/api/elections", { headers: api.headers() });',
    '      const list = await res.json();',
    '      const container = document.getElementById("adminElections");',
    '      container.innerHTML = "";',
    '      for (const e of list) {',
    '        const div = document.createElement("div");',
    '        div.className = "option";',
    '        div.innerHTML = ' +
    '          \'<div><strong>\' + e.name + \'</strong> <span class="pill">\' + (e.isOpen ? "OPEN" : "CLOSED") + \'</span><br/><span class="muted">options: \' + e.options.length + \' · votes: \' + e.totalVotes + \'</span></div>\' +' +
    '          \'<div>\' +' +
    '          \'<button \' + (e.isOpen ? "disabled" : "") + \' onclick="openElection(\'' + "' + e.id + '" + '\')">Open</button>\' +' +
    '          \'<button \' + (!e.isOpen ? "disabled" : "") + \' onclick="closeElection(\'' + "' + e.id + '" + '\')">Close</button>\' +' +
    '          \'<button onclick="viewResults(\'' + "' + e.id + '" + '\')">Results</button>\' +' +
    '          \'</div>\';',
    '        container.appendChild(div);',
    '      }',
    '    }',
    '',
    '    async function openElection(id) {',
    '      const res = await fetch("/api/elections/" + id + "/open", { method: "PATCH", headers: api.headers() });',
    '      if (!res.ok) { const d = await res.json(); alert(d.error || "Error"); }',
    '      loadAdminElections(); loadElections();',
    '    }',
    '    async function closeElection(id) {',
    '      const res = await fetch("/api/elections/" + id + "/close", { method: "PATCH", headers: api.headers() });',
    '      if (!res.ok) { const d = await res.json(); alert(d.error || "Error"); }',
    '      loadAdminElections(); loadElections();',
    '    }',
    '',
    '    async function loadPendingUsers() {',
    '      if (api.role !== "admin") { document.getElementById("pendingUsers").innerHTML = ""; return; }',
    '      const res = await fetch("/api/users?status=pending", { headers: api.headers() });',
    '      const list = await res.json();',
    '      const container = document.getElementById("pendingUsers");',
    '      container.innerHTML = "";',
    '      for (const u of list) {',
    '        const div = document.createElement("div");',
    '        div.className = "option";',
    '        const left = document.createElement("div");',
    '        left.innerHTML = "<strong>" + u.username + "</strong> <span class=\\"pill\\">PENDING</span>";',
    '        const right = document.createElement("div");',
    '        const btn = document.createElement("button");',
    '        btn.textContent = "Approve";',
    '        btn.addEventListener("click", function() { approveUser(u.username); });',
    '        right.appendChild(btn);',
    '        div.appendChild(left);',
    '        div.appendChild(right);',
    '        container.appendChild(div);',
    '      }',
    '    }',
    '',
    '    async function approveUser(username) {',
    '      const res = await fetch("/api/users/" + encodeURIComponent(username) + "/approve", { method: "PATCH", headers: api.headers() });',
    '      if (!res.ok) { const d = await res.json(); alert(d.error || "Error"); return; }',
    '      loadPendingUsers();',
    '      loadElections();',
    '      loadAdminElections();',
    '    }',
    '',
    '    async function loadElections() {',
    '      if (!api.token) { document.getElementById("voterElections").innerHTML = ""; return; }',
    '      const res = await fetch("/api/elections?openOnly=true", { headers: api.headers() });',
    '      const list = await res.json();',
    '      const container = document.getElementById("voterElections");',
    '      container.innerHTML = "";',
    '      for (const e of list) {',
    '        const div = document.createElement("div");',
    '        div.className = "option";',
    '        const opts = e.options.map(function(o, idx) { return \'<button onclick="vote(\'' + "' + e.id + '" + '\', \' + idx + \')">\' + o + "</button>"; }).join(" ");',
    '        div.innerHTML = ' +
    '          \'<div><strong>\' + e.name + \'</strong><br/><span class="muted">\' + e.options.length + " options · " + e.totalVotes + \' votes</span></div>\' +' +
    '          \'<div>\' + opts + \' <button onclick="viewResults(\'' + "' + e.id + '" + '\')">Results</button></div>\';',
    '        container.appendChild(div);',
    '      }',
    '    }',
    '',
    '    async function vote(id, optionIndex) {',
    '      const res = await fetch("/api/elections/" + id + "/vote", { method: "POST", headers: api.headers(), body: JSON.stringify({ optionIndex: optionIndex }) });',
    '      const data = await res.json();',
    '      if (!res.ok) { alert(data.error || "Error"); return; }',
    '      alert("Vote recorded");',
    '      loadElections(); loadAdminElections();',
    '    }',
    '',
    '    async function viewResults(id) {',
    '      const res = await fetch("/api/elections/" + id + "/results", { headers: api.headers() });',
    '      const data = await res.json();',
    '      if (!res.ok) { alert(data.error || "Error"); return; }',
    '      const rows = data.options.map(function(o, i) { return o + ": " + data.tally[i] + " votes"; }).join("\\n");',
    '      alert(data.name + " \\n\\n" + rows + "\\n\\nTotal: " + data.totalVotes);',
    '    }',
    '',
    '    setAuthUi();',
    '  </script>',
    '</body>',
    '</html>'
  ].join('\n');
}

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});