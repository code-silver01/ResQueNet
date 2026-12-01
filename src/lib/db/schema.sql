CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  incident_type TEXT,
  people_count INTEGER,
  location_text TEXT,
  lat REAL,
  lng REAL,
  needs TEXT,
  mobility_assistance_count INTEGER DEFAULT 0,
  injuries_text TEXT,
  hazards TEXT,
  priority_score INTEGER DEFAULT 0,
  priority_breakdown TEXT,
  status TEXT DEFAULT 'Reported',
  medical_consent INTEGER DEFAULT 0,
  raw_text TEXT
);

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT DEFAULT 'Awaiting approval',
  portal_ref TEXT,
  source_url TEXT,
  resource_id TEXT,
  resource_name TEXT,
  resource_type TEXT,
  filled_form_screenshot TEXT,
  confirmation_text TEXT,
  expires_at TEXT,
  accepted_by_ngo_id TEXT,
  accepted_at TEXT,
  escalated_at TEXT,
  incident_type TEXT,
  emergency_type TEXT,
  headcount INTEGER DEFAULT 1,
  injuries TEXT,
  mobility_needs TEXT,
  location_text TEXT,
  medical_consent INTEGER DEFAULT 0,
  citizen_user_id TEXT,
  acknowledged_at TEXT,
  acknowledged_by TEXT,
  FOREIGN KEY(incident_id) REFERENCES incidents(id)
);

CREATE TABLE IF NOT EXISTS resources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  lat REAL,
  lng REAL,
  capabilities TEXT,
  accessibility TEXT,
  capacity_text TEXT,
  source_type TEXT DEFAULT 'SIMULATED',
  confirmed INTEGER DEFAULT 0,
  last_checked TEXT,
  portal_url TEXT,
  phone TEXT,
  address TEXT
);

CREATE TABLE IF NOT EXISTS agent_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT,
  incident_id TEXT,
  tool TEXT,
  url TEXT,
  summary TEXT,
  screenshot_path TEXT,
  ts TEXT,
  badge TEXT DEFAULT 'SIMULATED'
);

CREATE TABLE IF NOT EXISTS missing_reports (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  name TEXT,
  approx_age INTEGER,
  last_seen_location TEXT,
  description TEXT,
  status TEXT DEFAULT 'Searching',
  matches TEXT
);

CREATE TABLE IF NOT EXISTS medical_profiles (
  id TEXT PRIMARY KEY,
  name TEXT,
  dob TEXT,
  blood_type TEXT,
  allergies TEXT,
  conditions TEXT,
  medications TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS handovers (
  id TEXT PRIMARY KEY,
  incident_id TEXT,
  profile_id TEXT,
  created_at TEXT,
  content_html TEXT,
  FOREIGN KEY(incident_id) REFERENCES incidents(id)
);

-- Multi-role auth, NGO broadcast, hardware devices & automation jobs
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  ngo_id TEXT,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ngos (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  worker_name TEXT NOT NULL,
  region TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS request_recipients (
  request_id TEXT NOT NULL,
  ngo_id TEXT NOT NULL,
  view_status TEXT NOT NULL DEFAULT 'NEW',
  updated_at TEXT,
  PRIMARY KEY (request_id, ngo_id),
  FOREIGN KEY(request_id) REFERENCES requests(id),
  FOREIGN KEY(ngo_id) REFERENCES ngos(id)
);

CREATE TABLE IF NOT EXISTS request_events (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL,
  type TEXT NOT NULL,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  ngo_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  last_seen_at TEXT,
  FOREIGN KEY(ngo_id) REFERENCES ngos(id)
);

CREATE TABLE IF NOT EXISTS automation_jobs (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  ngo_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  approved_at TEXT,
  portal_ref TEXT,
  log TEXT NOT NULL DEFAULT '[]',
  screenshot_url TEXT,
  ts TEXT NOT NULL,
  FOREIGN KEY(request_id) REFERENCES requests(id),
  FOREIGN KEY(ngo_id) REFERENCES ngos(id)
);
