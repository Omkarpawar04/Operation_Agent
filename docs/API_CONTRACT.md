# Lead Management CRM — Verified Backend API Contract

**Base URL:** `http://localhost:5000/api/v1`  
**Authentication:** JWT Bearer Token (`Authorization: Bearer <token>`) unless marked **Public**.  
**Standard Success Envelope:** `{ "success": true, "message"?: string, "data": ... }`  
**Standard Error Envelope:** `{ "success": false, "message": string }` (`400` Validation, `401` Unauthenticated, `403` Forbidden, `404` Not Found, `409` Conflict, `500` Server Error).

---

## 1. Authentication (`auth`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public | None | Body: `{ organizationName, fullName, email, password }` | `201`: `{ user, token }` | Register Screen |
| `POST` | `/api/v1/auth/login` | Public | None | Body: `{ organizationSlug, email, password }` | `200`: `{ user: { id, fullName, email, organizationId, organizationName, role, permissions }, token }` | `LoginView` |
| `GET` | `/api/v1/auth/me` | JWT | None | None | `200`: `{ user }` | Session Restore |

- **Logout / Refresh Token / Forgot Password**: `NOT IMPLEMENTED` (JWT logout is handled client-side by clearing local storage).

---

## 2. Organization (`settings`)

Organization profile endpoints live under `/api/v1/settings`:

| Method | Exact URL | Auth | Permission | Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/settings/organization` | JWT | None (org-scoped) | None | `200`: `{ id, name, slug, email, phone, logoUrl, address, timezone, dateFormat, timeFormat, defaultLanguage, crmSettings, status }` | Settings -> Organization |
| `PATCH` | `/api/v1/settings/organization` | JWT | `settings.manage` | `{ name?, email?, phone?, logoUrl?, address?, timezone?, dateFormat?, timeFormat?, defaultLanguage? }` | `200`: updated organization | Settings -> Organization |

---

## 3. Dashboard (`dashboard`)

| Method | Exact URL | Auth | Permission | Query | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/dashboard` | JWT | `dashboard.view` | None | `200`: `{ scope, overview: { totalLeads, assignedLeads, unassignedLeads, convertedLeads, lostLeads, newLeads }, leadsByStatus, calling: { callsInitiated, callsWithOutcome, leadsContacted }, followUps: { pending, completed, totalScheduled, overdue, dueToday }, recentLeads }` | Dashboard Workspace |

---

## 4. Leads (`leads`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `POST` | `/api/v1/leads` | JWT | `leads.create` | Body: `{ fullName, phone, email?, alternatePhone?, company?, designation?, source?, status?, notes? }` | `201`: Lead record | Create Lead Modal |
| `GET` | `/api/v1/leads` | JWT | `leads.view` | Query: `search, fullName, phone, email, company, status, source, assignedToId, teamId, createdFrom, createdTo, updatedFrom, updatedTo, sort (newest\|oldest\|recently_updated\|name_asc\|name_desc), sortBy, sortOrder, page, limit` | `200`: `{ leads, pagination: { total, page, limit, totalPages } }` | Leads Table & Filters |
| `GET` | `/api/v1/leads/unassigned` | JWT | `leads.view` | None | `200`: Lead[] | Unassigned Leads |
| `GET` | `/api/v1/leads/assigned/:employeeId` | JWT | `leads.view` | Path: `employeeId` | `200`: Lead[] | Employee Leads |
| `GET` | `/api/v1/leads/:id` | JWT | `leads.view` | Path: `id` | `200`: Lead with `assignedTo` | Lead Details |
| `PATCH` | `/api/v1/leads/:id` | JWT | `leads.update` | Path: `id`, Body: partial lead fields | `200`: updated Lead | Edit Lead |
| `DELETE` | `/api/v1/leads/:id` | JWT | `leads.delete` | Path: `id` | `200`: `{ success: true }` | Delete Lead |
| `POST` | `/api/v1/leads/:id/assign` | JWT | `leads.assign` | Path: `id`, Body: `{ employeeId }` | `200`: Lead with `assignedTo` | Assign Lead |
| `GET` | `/api/v1/leads/:leadId/activities` | JWT | `leads.view` | Path: `leadId`, Query: `type (ALL\|CALLS\|WHATSAPP\|FOLLOW_UPS\|LEAD_UPDATES\|ASSIGNMENTS), page, limit, sortOrder` | `200`: `{ leadId, activities, pagination: { page, limit, totalRecords, totalPages } }` | Lead Activity Timeline |

---

## 5. Lead Import (`lead-import`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `POST` | `/api/v1/lead-import/upload` | JWT | `leads.create` | Multipart `file` (CSV/XLSX/XLS, max 10MB) | `201`: `{ importId, fileName, totalRows, headers, suggestedMapping, previewRows }` | Lead Import Upload |
| `GET` | `/api/v1/lead-import` | JWT | `leads.view` | Query: `page, limit, search, status, sortBy, sortOrder` | `200`: `{ imports, pagination }` | Import History |
| `GET` | `/api/v1/lead-import/statistics` | JWT | `leads.view` | None | `200`: org import stats | Import Stats |
| `GET` | `/api/v1/lead-import/:importId` | JWT | `leads.view` | Path: `importId` | `200`: import details | Import Detail |
| `GET` | `/api/v1/lead-import/:importId/preview` | JWT | `leads.create` | Path: `importId` | `200`: `{ headers, suggestedMapping, savedMapping, previewRows }` | Column Mapping |
| `PATCH` | `/api/v1/lead-import/:importId/mapping` | JWT | `leads.create` | Path: `importId`, Body: `{ columnMapping }` | `200`: updated import | Save Mapping |
| `POST` | `/api/v1/lead-import/:importId/validate` | JWT | `leads.create` | Path: `importId` | `200`: validation summary | Validate Import |
| `POST` | `/api/v1/lead-import/:importId/execute` | JWT | `leads.create` | Path: `importId` | `200`: execution counters | Execute Import |
| `GET` | `/api/v1/lead-import/:importId/errors` | JWT | `leads.view` | Path: `importId`, Query: `page, limit, search, rowNumber` | `200`: `{ errors, pagination }` | Import Errors |
| `GET` | `/api/v1/lead-import/:importId/errors/download` | JWT | `leads.view` | Path: `importId`, Query: `format (xlsx\|csv)` | File stream | Download Error Report |

---

## 6. Employees / Users (`users`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `POST` | `/api/v1/users` | JWT | `users.manage` | Body: `{ fullName, email, password, roleId, phone? }` | `201`: User (no `passwordHash`) | Add Employee |
| `GET` | `/api/v1/users` | JWT | `users.view` | Query: `page, limit, status, roleId, search` | `200`: `{ employees, pagination: { total, page, limit, totalPages } }` | Employees List |
| `GET` | `/api/v1/users/:id` | JWT | `users.view` | Path: `id` | `200`: User with `role` & `teamMemberships` | Employee Detail |
| `PATCH` | `/api/v1/users/:id` | JWT | `users.manage` | Path: `id`, Body: `{ fullName?, phone?, roleId?, status? }` | `200`: updated User | Edit / Activate / Deactivate |
| `PATCH` | `/api/v1/users/:id/reset-password` | JWT | `users.manage` | Path: `id`, Body: `{ newPassword }` | `200`: `{ id, reset: true }` | Reset Password |

---

## 7. Teams (`teams`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `POST` | `/api/v1/teams` | JWT | `teams.manage` | Body: `{ name, description? }` | `201`: Team | Create Team |
| `GET` | `/api/v1/teams` | JWT | `teams.manage` | None | `200`: Team[] with members | Teams List |
| `GET` | `/api/v1/teams/:id` | JWT | `teams.manage` | Path: `id` | `200`: Team with members | Team Detail |
| `POST` | `/api/v1/teams/:id/members` | JWT | `teams.manage` | Path: `id`, Body: `{ employeeId }` | `200`: TeamMember | Add Member |
| `DELETE` | `/api/v1/teams/:id/members/:employeeId` | JWT | `teams.manage` | Path: `id, employeeId` | `200`: `{ success: true }` | Remove Member |
| `PATCH` | `/api/v1/teams/:id/leader` | JWT | `teams.manage` | Path: `id`, Body: `{ employeeId }` | `200`: updated Team | Assign Leader |

- **Team Update / Delete**: `NOT IMPLEMENTED` (`PATCH /api/v1/teams/:id` and `DELETE /api/v1/teams/:id` do not exist).

---

## 8. Follow-ups (`followups`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `POST` | `/api/v1/followups` | JWT | `followups.manage` | Body: `{ leadId, assignedToId, type, title, description?, dueAt }` | `201`: FollowUp | Schedule Follow-up |
| `GET` | `/api/v1/followups` | JWT | `followups.manage` | Query: `status, type, leadId, assignedToId, page, limit` | `200`: `{ followUps, pagination }` | Follow-ups List |
| `GET` | `/api/v1/followups/overdue` | JWT | `followups.manage` | None | `200`: FollowUp[] | Overdue Follow-ups |
| `GET` | `/api/v1/followups/:id` | JWT | `followups.manage` | Path: `id` | `200`: FollowUp | Follow-up Detail |
| `PATCH` | `/api/v1/followups/:id` | JWT | `followups.manage` | Path: `id`, Body: `{ type?, title?, description?, dueAt? }` | `200`: updated FollowUp | Reschedule / Edit |
| `PATCH` | `/api/v1/followups/:id/complete` | JWT | `followups.manage` | Path: `id`, Body: `{ outcome? }` | `200`: completed FollowUp | Complete Follow-up |
| `PATCH` | `/api/v1/followups/:id/cancel` | JWT | `followups.manage` | Path: `id` | `200`: cancelled FollowUp | Cancel Follow-up |

---

## 9. Calling (`calling`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/calling/providers` | JWT | `calls.view` | None | `200`: provider status list | Calling Settings |
| `POST` | `/api/v1/calling/initiate` | JWT | `calls.manage` | Body: `{ leadId, phoneNumber?, fromNumber?, direction?, followUpId?, notes? }` | `201`: Call (`INITIATED`) | Call Lead Action |
| `GET` | `/api/v1/calling` | JWT | `calls.view` | Query: `page, limit, leadId, employeeId, status, outcome, direction, filter, fromDate, toDate, search` | `200`: `{ calls, pagination }` | Call History |
| `GET` | `/api/v1/calling/:callId` | JWT | `calls.view` | Path: `callId` | `200`: Call record | Call Detail |
| `PATCH` | `/api/v1/calling/:callId/outcome` | JWT | `calls.manage` | Path: `callId`, Body: `{ outcome, status?, duration?, answeredAt?, endedAt?, notes?, confirmLost?, leadStatus?, followUp? }` | `200`: updated Call | Post-Call Outcome |
| `PATCH` | `/api/v1/calling/:callId/notes` | JWT | `calls.manage` | Path: `callId`, Body: `{ notes }` | `200`: updated Call | Call Notes |
| `POST` | `/api/v1/calling/:callId/recording` | JWT | `calls.manage` | Multipart `recording` + metadata | `201`: CallRecording | Upload Recording |
| `GET` | `/api/v1/calling/:callId/recording` | JWT | `calls.view` | Path: `callId`, Query: `stream=true` optional | Metadata or audio stream | Play Recording |
| `DELETE` | `/api/v1/calling/:callId/recording` | JWT | `calls.manage` | Path: `callId` | `200`: `{ deleted: true }` | Delete Recording |
| `GET` | `/api/v1/calling/statistics` | JWT | `calls.view` | Query: `employeeId, teamId, status, outcome, fromDate, toDate` | `200`: summary stats | Calling Analytics |
| `GET` | `/api/v1/calling/statistics/employees` | JWT | `calls.view` | Same + `page, limit` | `200`: `{ employees, pagination }` | Employee Call Stats |
| `GET` | `/api/v1/calling/statistics/trends` | JWT | `calls.view` | Same + `interval (daily\|weekly\|monthly)` | `200`: trend buckets | Call Trends Chart |
| `GET` | `/api/v1/calling/statistics/outcomes` | JWT | `calls.view` | Same filters | `200`: outcome breakdown | Outcome Chart |
| `GET` | `/api/v1/calling/settings` | JWT | `calls.view` | None | `200`: `{ organizationSettings, effectivePermissions }` | Calling Settings |
| `PATCH` | `/api/v1/calling/settings` | JWT | `settings.manage` | Organization calling settings payload | `200`: updated settings | Calling Settings |
| `GET` | `/api/v1/calling/settings/employees` | JWT | `settings.manage` | Query: `page, limit` | `200`: `{ employees, pagination }` | Employee Call Perms |
| `PATCH` | `/api/v1/calling/settings/employees/:employeeId` | JWT | `settings.manage` | Path: `employeeId`, Body: permission flags | `200`: updated employee perms | Employee Call Perms |

---

## 10. WhatsApp (`whatsapp`)

- **Public Webhooks**: `GET /api/v1/whatsapp/webhook` (Meta verify challenge), `POST /api/v1/whatsapp/webhook` (Meta signed webhook events).
- **Accounts**: `POST /accounts` (`whatsapp.manage`), `GET /accounts` (`whatsapp.view`), `GET /accounts/:accountId` (`whatsapp.view`), `PATCH /accounts/:accountId` (`whatsapp.manage`), `DELETE /accounts/:accountId` (`whatsapp.manage`), `POST /accounts/:accountId/verify` (`whatsapp.manage`).
- **Conversations & Messages**: `POST /conversations` (`whatsapp.send`), `GET /conversations` (`whatsapp.view`, supports `scope`, `teamId`, `status`, `assignedToId`, `unreadOnly`, `search`, `page`, `limit`), `GET /conversations/:conversationId` (`whatsapp.view`), `GET /conversations/:conversationId/messages` (`whatsapp.view`), `POST /conversations/:conversationId/messages` (`whatsapp.send`), `POST /conversations/:conversationId/template` (`whatsapp.send`), `POST /conversations/:conversationId/read` (`whatsapp.view`), `PATCH /conversations/:conversationId/assign` (`whatsapp.conversations.assign`), `GET /conversations/:conversationId/assignments` (`whatsapp.view`), `POST /conversations/:conversationId/link-lead` (`whatsapp.conversations.assign`), `PATCH /conversations/:conversationId/status` (`whatsapp.send`).
- **Templates**: `GET /templates` (`whatsapp.view`).

---

## 11. Notifications (`notifications`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/notifications` | JWT | None (user-scoped) | Query: `page, limit, type, unreadOnly` | `200`: `{ notifications, unreadCount, pagination }` | Notification Center & Bell |
| `GET` | `/api/v1/notifications/unread-count` | JWT | None (user-scoped) | None | `200`: `{ unreadCount }` | Header Bell Badge |
| `PATCH` | `/api/v1/notifications/read-all` | JWT | None (user-scoped) | None | `200`: `{ updatedCount }` | Mark All Read |
| `PATCH` | `/api/v1/notifications/:id/read` | JWT | None (user-scoped) | Path: `id` | `200`: Notification | Mark Read |
| `DELETE` | `/api/v1/notifications/:id` | JWT | None (user-scoped) | Path: `id` | `200`: `{ id, deleted: true }` | Dismiss Notification |
| `GET` | `/api/v1/notifications/preferences` | JWT | None (user-scoped) | None | `200`: NotificationPreference | Notification Prefs |
| `PATCH` | `/api/v1/notifications/preferences` | JWT | None (user-scoped) | `{ leadAssignments?, followUpReminders?, overdueFollowUps?, teamUpdates?, automationAlerts?, reminderLeadMinutes? }` | `200`: updated preferences | Notification Prefs |

---

## 12. Reports (`reports`)

| Method | Exact URL | Auth | Permission | Query | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/reports/overview` | JWT | `reports.view` | `startDate, endDate, employeeId, teamId, leadSource, leadStatus` | `200`: `{ scope, filters, leadAnalytics, callingAnalytics, followUpAnalytics, employeePerformance, definitions }` | Reports & Charts |
| `GET` | `/api/v1/reports/export` | JWT | `reports.view` | `type (leads\|calling\|followups\|employees)` + overview filters | `text/csv` attachment | CSV Export |

---

## 13. Automation (`automation`)

| Method | Exact URL | Auth | Permission | Params / Query / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/automation/distribution` | JWT | `settings.manage` | None | `200`: LeadDistributionSettings | Automation -> Distribution |
| `PATCH` | `/api/v1/automation/distribution` | JWT | `settings.manage` | `{ autoAssignEnabled?, strategy?, destinationTeamId?, eligibleEmployeeIds?, fallbackEmployeeId?, noEmployeeBehavior? }` | `200`: updated settings | Automation -> Distribution |
| `GET` | `/api/v1/automation/rules` | JWT | `settings.manage` | None | `200`: AutomationRule[] | Automation Rules List |
| `POST` | `/api/v1/automation/rules` | JWT | `settings.manage` | `{ name, description?, trigger, conditions?, actions, isActive? }` | `201`: AutomationRule | Create Rule |
| `PATCH` | `/api/v1/automation/rules/:ruleId` | JWT | `settings.manage` | Path: `ruleId`, partial rule | `200`: updated rule | Edit Rule |
| `PATCH` | `/api/v1/automation/rules/:ruleId/toggle` | JWT | `settings.manage` | Path: `ruleId`, Body: `{ isActive }` | `200`: updated rule | Toggle Rule |
| `DELETE` | `/api/v1/automation/rules/:ruleId` | JWT | `settings.manage` | Path: `ruleId` | `200`: `{ id, deleted: true }` | Delete Rule |
| `GET` | `/api/v1/automation/executions` | JWT | `leads.assign` | Query: `page, limit, ruleId, status` | `200`: `{ executions, pagination }` | Execution History |
| `POST` | `/api/v1/automation/followups/process` | JWT | `followups.manage` | None | `200`: `{ processedCount, notificationsCreated }` | Manual Reminder Sweep |
| `GET` | `/api/v1/automation/notifications` | JWT | None | Legacy alias to `/notifications` | `200`: `{ notifications, unreadCount }` | Legacy Alias |
| `PATCH` | `/api/v1/automation/notifications/:id/read` | JWT | None | Legacy alias to `/notifications/:id/read` | `200`: Notification | Legacy Alias |

---

## 14. Settings (`settings`)

| Method | Exact URL | Auth | Permission | Params / Body | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/settings/organization` | JWT | None (org-scoped) | None | `200`: Organization + `crmSettings` | Settings -> General/Org |
| `PATCH` | `/api/v1/settings/organization` | JWT | `settings.manage` | Organization profile fields | `200`: updated Organization | Settings -> Organization |
| `PATCH` | `/api/v1/settings/operational` | JWT | `settings.manage` | `{ leadManagement?, followUps?, notifications?, automation? }` | `200`: merged `crmSettings` | Settings -> Operational |
| `GET` | `/api/v1/settings/roles` | JWT | `settings.manage` | None | `200`: `{ roles, permissions, groupedPermissions }` | Settings -> Roles |
| `POST` | `/api/v1/settings/roles` | JWT | `settings.manage` | `{ name, description?, permissionKeys }` | `201`: Role | Create Custom Role |
| `PATCH` | `/api/v1/settings/roles/:roleId/permissions` | JWT | `settings.manage` | Path: `roleId`, Body: `{ permissionKeys }` | `200`: updated Role | Update Role Permissions |
| `GET` | `/api/v1/settings/audit-logs` | JWT | `settings.manage` | Query: `limit` | `200`: OrganizationSettingsAuditLog[] | Settings -> General |

---

## 15. Audit Logs (`audit-logs`)

| Method | Exact URL | Auth | Permission | Params / Query | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/audit-logs` | JWT | `settings.manage` (`ADMIN`/`MANAGER`) | `page, limit, startDate, endDate, actorUserId, module, action, entityType, sortOrder` | `200`: `{ logs, pagination }` | Audit Logs Viewer |
| `GET` | `/api/v1/audit-logs/:id` | JWT | `settings.manage` (`ADMIN`/`MANAGER`) | Path: `id` | `200`: AuditLog | Audit Detail |

---

## 16. Global Search (`search`)

| Method | Exact URL | Auth | Permission | Query | Success Response | Consumer |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/search` | JWT | Per-module permissions | `q` (required), `page` (default 1), `limit` (default 10, max 50) | `200`: `{ query, results: { leads, employees, companies, followups, calls, teams }, counts, pagination }` | Global Search (`Ctrl+K`) |

---

## 17. Health Checks

- `GET /api/v1/health` (Public) — returns `{ success: true, message, timestamp }`.
- `GET /api/v1/health/database` (Public) — returns PostgreSQL `database` and `databaseTime`.
