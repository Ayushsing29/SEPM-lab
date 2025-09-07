# Online Voting System — Local Demo (No Backend)

This project is a browser-only prototype of an online voting system. It runs entirely in your browser using localStorage for persistence, so you can open it directly without installing anything.

Files:
- [index.html](index.html:1) — Single-page app you can open in any modern browser
- [server.js](server.js:1) — Optional Node/Express backend (not required for this local demo)
- [package.json](package.json:1) — Node metadata for the optional backend

Note: Node.js is not required for the local demo. If you later want a real backend, you can use [server.js](server.js:1) after installing Node.

## Quick Start

- Double-click [index.html](index.html:1) to open it in your browser (Chrome/Edge/Firefox).
- Default admin account is pre-seeded:
  - username: admin
  - password: Admin@123

All data is stored in localStorage under keys:
- ovs_data_v1
- ovs_session_v1

## Features (Local Demo)

- Admin and Voter roles
- Admin:
  - Create elections with 2+ options
  - Open/Close elections
  - View results
- Voters:
  - Register and login
  - See open elections
  - Cast one vote per election
  - View results
- Data stored locally (localStorage) and persists across browser reloads

## Usage Walkthrough

1) Login as Admin
- In the left Login form, enter:
  - Username: admin
  - Password: Admin@123
- Click the Login button
- You will see Admin Panel after successful login

2) Create an Election (Admin)
- In Admin Panel:
  - Enter an Election name
  - Enter one option per line (at least two)
  - Click Create
- The election appears in "All Elections" with OPEN/CLOSED status, options count, and vote count
- You can Close or Open an election and click Results to see tallies

3) Register and Login as a Voter
- In the right Register (voter) form:
  - Provide a new username and password
  - Click Register, then use those credentials to Login on the left
- After login, you will see the Open Elections section
- Click a candidate option button to cast your vote
- You can only vote once per election

4) View Results
- Either as Admin (Admin Panel) or as any user via Results, you will see counts per option and total votes

## Resetting or Clearing Data

If you want to reset the demo back to empty state:
- Open your browser’s developer console on the [index.html](index.html:1) tab and run:
  - localStorage.removeItem('ovs_data_v1');
  - localStorage.removeItem('ovs_session_v1');
- Refresh the page to re-seed the default admin

## Data Model (stored in localStorage under ovs_data_v1)

{
  "users": [
    { "username": "admin", "passwordHash": "hash", "role": "admin" },
    { "username": "alice", "passwordHash": "hash", "role": "voter" }
  ],
  "elections": [
    {
      "id": "e_abc123",
      "name": "Election name",
      "options": ["Option A", "Option B"],
      "isOpen": true,
      "createdBy": "admin",
      "createdAt": "ISO timestamp",
      "votes": [
        { "username": "alice", "optionIndex": 0, "at": "ISO timestamp" }
      ]
    }
  ]
}

Notes:
- Passwords are stored as a simple demo hash in the browser and are NOT secure
- Do not use real passwords here

## Limitations (Local Demo)

- No server-side validation, no database, no encryption
- Anyone with browser/devtools access can modify localStorage and tamper with data
- Not suitable for real elections or sensitive data

## Recommended Next Steps (Production-Ready Direction)

If you want a real system:
- Add a backend with authentication and role-based access
- Use a database (e.g., PostgreSQL)
- Protect admin endpoints (create/open/close elections, fetch results)
- Record votes with user and election constraints on the server
- Consider end-to-end verifiability, audit trails, secret ballots, and eligibility checking

A basic Node/Express backend scaffold is provided in [server.js](server.js:1) but requires Node to run. On Windows, once Node is installed:
- npm install
- npm start
- Visit http://localhost:3000

## Troubleshooting

- If UI does not update after actions:
  - Try a hard refresh
  - Clear localStorage keys as shown above
- If the page does not open:
  - Ensure you are opening [index.html](index.html:1) with a modern browser
- If you later switch to the Node backend but npm/node aren’t found:
  - Install Node.js LTS from https://nodejs.org and re-run npm install, npm start