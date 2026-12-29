
-- =====================================================
-- LEAD MANAGEMENT CRM
-- Migration: 001_initial_schema
-- Database: PostgreSQL
-- =====================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS crm;

-- =====================================================
-- 1. ORGANIZATIONS
-- =====================================================

CREATE TABLE crm.organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    email VARCHAR(255),
    phone VARCHAR(30),
    website VARCHAR(255),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (id)
);

-- =====================================================
-- 2. ROLES
-- =====================================================

CREATE TABLE crm.roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(100) NOT NULL,
    description TEXT,
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (organization_id, id),
    UNIQUE (organization_id, slug),

    FOREIGN KEY (organization_id)
        REFERENCES crm.organizations(id)
        ON DELETE CASCADE
);

-- =====================================================
-- 3. PERMISSIONS
-- =====================================================

CREATE TABLE crm.permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    permission_key VARCHAR(150) NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =====================================================
-- 4. ROLE PERMISSIONS
-- =====================================================

CREATE TABLE crm.role_permissions (
    organization_id UUID NOT NULL,
    role_id UUID NOT NULL,
    permission_id UUID NOT NULL,

    PRIMARY KEY (organization_id, role_id, permission_id),

    FOREIGN KEY (organization_id, role_id)
        REFERENCES crm.roles(organization_id, id)
        ON DELETE CASCADE,

    FOREIGN KEY (permission_id)
        REFERENCES crm.permissions(id)
        ON DELETE CASCADE
);

-- =====================================================
-- 5. TEAMS
-- =====================================================

CREATE TABLE crm.teams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (organization_id, id),
    UNIQUE (organization_id, name),

    FOREIGN KEY (organization_id)
        REFERENCES crm.organizations(id)
        ON DELETE CASCADE
);

-- =====================================================
-- 6. USERS
-- =====================================================

CREATE TABLE crm.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    role_id UUID NOT NULL,
    team_id UUID,
    full_name VARCHAR(200) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    mobile_number VARCHAR(30),
    profile_image TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (organization_id, id),

    FOREIGN KEY (organization_id)
        REFERENCES crm.organizations(id)
        ON DELETE CASCADE,

    FOREIGN KEY (organization_id, role_id)
        REFERENCES crm.roles(organization_id, id),

    FOREIGN KEY (organization_id, team_id)
        REFERENCES crm.teams(organization_id, id)
);

CREATE UNIQUE INDEX users_org_email_unique
ON crm.users (organization_id, LOWER(email));

CREATE INDEX users_org_role_idx
ON crm.users (organization_id, role_id);

CREATE INDEX users_org_team_idx
ON crm.users (organization_id, team_id);

-- =====================================================
-- 7. TEAM MEMBERS
-- =====================================================

CREATE TABLE crm.team_members (
    organization_id UUID NOT NULL,
    team_id UUID NOT NULL,
    user_id UUID NOT NULL,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (organization_id, team_id, user_id),

    FOREIGN KEY (organization_id, team_id)
        REFERENCES crm.teams(organization_id, id)
        ON DELETE CASCADE,

    FOREIGN KEY (organization_id, user_id)
        REFERENCES crm.users(organization_id, id)
        ON DELETE CASCADE
);

-- =====================================================
-- 8. LEAD SOURCES
-- =====================================================

CREATE TABLE crm.lead_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (organization_id, id),
    UNIQUE (organization_id, name),

    FOREIGN KEY (organization_id)
        REFERENCES crm.organizations(id)
        ON DELETE CASCADE
);

-- =====================================================
-- 9. LEAD STATUSES
-- =====================================================

CREATE TABLE crm.lead_statuses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    name VARCHAR(100) NOT NULL,
    color VARCHAR(20) DEFAULT '#64748B',
    display_order INTEGER NOT NULL DEFAULT 0,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_final BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    UNIQUE (organization_id, id),
    UNIQUE (organization_id, name),

    FOREIGN KEY (organization_id)
        REFERENCES crm.organizations(id)
        ON DELETE CASCADE
);

-- =====================================================
-- 10. PIPELINES
-- =====================================================

CREATE TABLE crm.pipelines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (organization_id, id),
    UNIQUE (organization_id, name),

    FOREIGN KEY (organization_id)
        REFERENCES crm.organizations(id)
        ON DELETE CASCADE
);

-- =====================================================
-- 11. PIPELINE STAGES
-- =====================================================

CREATE TABLE crm.pipeline_stages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    pipeline_id UUID NOT NULL,
    name VARCHAR(100) NOT NULL,
    display_order INTEGER NOT NULL DEFAULT 0,
    probability INTEGER NOT NULL DEFAULT 0
        CHECK (probability BETWEEN 0 AND 100),
    color VARCHAR(20) DEFAULT '#64748B',
    is_won BOOLEAN NOT NULL DEFAULT FALSE,
    is_lost BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (organization_id, pipeline_id, id),
    UNIQUE (organization_id, pipeline_id, name),

    FOREIGN KEY (organization_id, pipeline_id)
        REFERENCES crm.pipelines(organization_id, id)
        ON DELETE CASCADE
);

-- =====================================================
-- 12. LEADS
-- =====================================================

CREATE TABLE crm.leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,

    full_name VARCHAR(200) NOT NULL,
    company_name VARCHAR(200),
    email VARCHAR(255),
    phone VARCHAR(30) NOT NULL,
    alternate_phone VARCHAR(30),

    source_id UUID,
    status_id UUID NOT NULL,
    pipeline_id UUID,
    stage_id UUID,

    assigned_to UUID,
    created_by UUID NOT NULL,

    priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM'
        CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),

    expected_value NUMERIC(14,2) DEFAULT 0
        CHECK (expected_value >= 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',

    address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    country VARCHAR(100),

    description TEXT,
    next_followup_at TIMESTAMPTZ,

    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    FOREIGN KEY (organization_id)
        REFERENCES crm.organizations(id)
        ON DELETE CASCADE,

    FOREIGN KEY (organization_id, source_id)
        REFERENCES crm.lead_sources(organization_id, id),

    FOREIGN KEY (organization_id, status_id)
        REFERENCES crm.lead_statuses(organization_id, id),

    FOREIGN KEY (organization_id, pipeline_id, stage_id)
        REFERENCES crm.pipeline_stages(organization_id, pipeline_id, id),

    FOREIGN KEY (organization_id, assigned_to)
        REFERENCES crm.users(organization_id, id),

    FOREIGN KEY (organization_id, created_by)
        REFERENCES crm.users(organization_id, id),

    CHECK (
        (pipeline_id IS NULL AND stage_id IS NULL)
        OR
        (pipeline_id IS NOT NULL AND stage_id IS NOT NULL)
    )
);

-- =====================================================
-- 13. LEAD INDEXES
-- =====================================================

CREATE INDEX leads_org_created_idx
ON crm.leads (organization_id, created_at DESC);

CREATE INDEX leads_org_assigned_idx
ON crm.leads (organization_id, assigned_to);

CREATE INDEX leads_org_status_idx
ON crm.leads (organization_id, status_id);

CREATE INDEX leads_org_source_idx
ON crm.leads (organization_id, source_id);

CREATE INDEX leads_org_phone_idx
ON crm.leads (organization_id, phone);

CREATE INDEX leads_org_followup_idx
ON crm.leads (organization_id, next_followup_at);

CREATE INDEX leads_org_active_idx
ON crm.leads (organization_id, is_archived, created_at DESC)
WHERE deleted_at IS NULL;

-- =====================================================
-- MIGRATION COMPLETE
-- =====================================================

SELECT 'CRM initial schema created successfully' AS result;
