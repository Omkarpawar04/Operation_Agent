
BEGIN;

CREATE TABLE agent_task_dependencies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    task_id UUID NOT NULL
        REFERENCES agent_tasks(id) ON DELETE CASCADE,

    depends_on_task_id UUID NOT NULL
        REFERENCES agent_tasks(id) ON DELETE CASCADE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_task_dependency
        UNIQUE (task_id, depends_on_task_id),

    CONSTRAINT ck_task_not_dependent_on_itself
        CHECK (task_id != depends_on_task_id)
);

CREATE INDEX ix_task_dependency_task_id
    ON agent_task_dependencies(task_id);

CREATE INDEX ix_task_dependency_depends_on
    ON agent_task_dependencies(depends_on_task_id);

COMMIT;
