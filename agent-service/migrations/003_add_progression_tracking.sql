ALTER TABLE agent_tasks
ADD COLUMN progression_status VARCHAR(50) NOT NULL DEFAULT 'pending';

ALTER TABLE agent_tasks
ADD COLUMN progression_error TEXT;

CREATE INDEX ix_agent_tasks_progression_status
ON agent_tasks (progression_status);