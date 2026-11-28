
CREATE TABLE IF NOT EXISTS agent_ai_recommendations (
    id UUID PRIMARY KEY,
    task_id UUID NOT NULL UNIQUE
        REFERENCES agent_tasks(id) ON DELETE CASCADE,

    status VARCHAR(30) NOT NULL DEFAULT 'pending',

    recommendation_data JSONB,

    model_name VARCHAR(100),

    error_message TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS
    ix_agent_ai_recommendations_status
ON agent_ai_recommendations(status);
