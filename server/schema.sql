CREATE TABLE workspaces (id uuid PRIMARY KEY, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE users (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), email text NOT NULL UNIQUE,
 name text NOT NULL, password_hash text NOT NULL, failed_attempts int NOT NULL DEFAULT 0,
 locked_until timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 csrf_token text NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE clients (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), name text NOT NULL,
 email text, phone text, notes text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id, workspace_id)
);
CREATE TABLE providers (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), name text NOT NULL,
 website text, notes text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,name), UNIQUE(id,workspace_id)
);
CREATE TABLE domains (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), name text NOT NULL,
 client_id uuid, provider_id uuid, registered_on date, expires_on date,
 renewal_cost_cents bigint CHECK(renewal_cost_cents >= 0), charge_cents bigint CHECK(charge_cents >= 0),
 charge_cycle text CHECK(charge_cycle IN ('monthly','annual')), auto_renew boolean,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive','transferred')),
 observed_panels jsonb NOT NULL DEFAULT '[]', needs_review boolean NOT NULL DEFAULT false,
 notes text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,name), UNIQUE(id,workspace_id),
 FOREIGN KEY(client_id,workspace_id) REFERENCES clients(id,workspace_id),
 FOREIGN KEY(provider_id,workspace_id) REFERENCES providers(id,workspace_id),
 CHECK((charge_cents IS NULL AND charge_cycle IS NULL) OR (charge_cents IS NOT NULL AND charge_cycle IS NOT NULL))
);
CREATE INDEX domains_workspace_expiry ON domains(workspace_id,expires_on);
CREATE TABLE payments (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), domain_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('income','expense')), amount_cents bigint NOT NULL CHECK(amount_cents > 0),
 due_on date NOT NULL, paid_on date, description text NOT NULL, notes text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(domain_id,workspace_id) REFERENCES domains(id,workspace_id)
);
CREATE INDEX payments_workspace_due ON payments(workspace_id,due_on);
CREATE TABLE renewals (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), domain_id uuid NOT NULL,
 previous_expires_on date, new_expires_on date NOT NULL, renewed_on date NOT NULL,
 cost_cents bigint CHECK(cost_cents >= 0), notes text, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(domain_id,workspace_id) REFERENCES domains(id,workspace_id)
);
CREATE TABLE audit_events (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), actor_id uuid REFERENCES users(id),
 entity_type text NOT NULL, entity_id uuid NOT NULL, action text NOT NULL,
 before_data jsonb, after_data jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_workspace_date ON audit_events(workspace_id,created_at DESC);
CREATE TABLE imports (
 workspace_id uuid NOT NULL REFERENCES workspaces(id), import_key text NOT NULL,
 checksum text NOT NULL, imported_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,import_key)
);
