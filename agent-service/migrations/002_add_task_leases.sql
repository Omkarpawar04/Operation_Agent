
BEGIN;

ALTER TABLE agent_tasks
    ADD COLUMN claimed_at TIMESTAMPTZ NULL,
    ADD COLUMN heartbeat_at TIMESTAMPTZ NULL,
    ADD COLUMN lease_expires_at TIMESTAMPTZ NULL;

CREATE INDEX ix_agent_tasks_lease_expires_at
    ON agent_tasks (lease_expires_at);

COMMIT;
