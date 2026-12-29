import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../../../core/theme/crm_theme.dart';
import '../../../core/widgets/crm_widgets.dart';
import '../../calling/models/call_models.dart';
import '../../calling/services/calling_api_service.dart';

class CrmDashboardTab extends StatefulWidget {
  const CrmDashboardTab({
    super.key,
    required this.session,
    required this.callingApi,
    required this.onOpenLead,
    required this.onNavigateTab,
  });

  final AuthSession session;
  final CallingApiService callingApi;
  final ValueChanged<LeadSummary> onOpenLead;
  final ValueChanged<int> onNavigateTab;

  @override
  State<CrmDashboardTab> createState() => _CrmDashboardTabState();
}

class _CrmDashboardTabState extends State<CrmDashboardTab> {
  Map<String, dynamic>? _stats;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadStats();
  }

  Future<void> _loadStats() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await widget.callingApi.fetchDashboardStats();
      if (!mounted) return;
      setState(() {
        _stats = data;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const CrmSkeletonList(itemCount: 6);
    }
    if (_error != null) {
      return CrmEmptyState(
        icon: Icons.error_outline,
        title: 'Unable to load dashboard',
        subtitle: _error,
        action: FilledButton(onPressed: _loadStats, child: const Text('Retry')),
      );
    }

    final overview =
        _stats?['overview'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final byStatus = _stats?['leadsByStatus'] as Map<String, dynamic>? ??
        <String, dynamic>{};
    final calling =
        _stats?['calling'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final followUps =
        _stats?['followUps'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final recentRaw = _stats?['recentLeads'] as List<dynamic>? ?? const [];
    final recentLeads = recentRaw
        .whereType<Map<String, dynamic>>()
        .map(LeadSummary.fromJson)
        .toList();

    final totalLeads = (overview['totalLeads'] as num?)?.toInt() ?? 0;
    final newLeads = (overview['newLeads'] as num?)?.toInt() ?? 0;
    final convertedLeads = (overview['convertedLeads'] as num?)?.toInt() ?? 0;
    final conversionRate = totalLeads > 0
        ? '${((convertedLeads / totalLeads) * 100).toStringAsFixed(1)}%'
        : '0.0%';

    final pendingFu = (followUps['pending'] as num?)?.toInt() ?? 0;
    final overdueFu = (followUps['overdue'] as num?)?.toInt() ?? 0;
    final completedFu = (followUps['completed'] as num?)?.toInt() ?? 0;
    final callsInitiated = (calling['callsInitiated'] as num?)?.toInt() ?? 0;
    final callsWithOutcome =
        (calling['callsWithOutcome'] as num?)?.toInt() ?? 0;
    final leadsContacted = (calling['leadsContacted'] as num?)?.toInt() ?? 0;

    return RefreshIndicator(
      onRefresh: _loadStats,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final isWide = constraints.maxWidth >= 900;
          final crossAxisCount = constraints.maxWidth >= 1100
              ? 4
              : constraints.maxWidth >= 640
                  ? 2
                  : 2;

          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              // Welcome Header
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Welcome back, ${widget.session.fullName}',
                          style: Theme.of(context).textTheme.headlineSmall,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${widget.session.organizationName} · ${widget.session.role} Workspace',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  OutlinedButton.icon(
                    onPressed: _loadStats,
                    icon: const Icon(Icons.refresh, size: 16),
                    label: const Text('Refresh'),
                  ),
                ],
              ),
              const SizedBox(height: 20),

              // KPI Grid
              GridView.count(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                crossAxisCount: crossAxisCount,
                crossAxisSpacing: 12,
                mainAxisSpacing: 12,
                childAspectRatio: constraints.maxWidth >= 640 ? 1.8 : 1.35,
                children: [
                  CrmKpiCard(
                    label: 'Total Leads',
                    value: '$totalLeads',
                    icon: Icons.people_outline,
                    subtitle: '${overview['assignedLeads'] ?? 0} assigned',
                  ),
                  CrmKpiCard(
                    label: 'New Leads',
                    value: '$newLeads',
                    icon: Icons.fiber_new_outlined,
                    accentColor: CrmColors.accentBlue,
                    subtitle: '${overview['unassignedLeads'] ?? 0} unassigned',
                  ),
                  CrmKpiCard(
                    label: 'Converted Leads',
                    value: '$convertedLeads',
                    icon: Icons.verified_outlined,
                    accentColor: CrmColors.success,
                    subtitle: 'Conversion rate: $conversionRate',
                  ),
                  CrmKpiCard(
                    label: 'Pending Follow-ups',
                    value: '$pendingFu',
                    icon: Icons.event_note_outlined,
                    accentColor:
                        overdueFu > 0 ? CrmColors.error : CrmColors.warning,
                    subtitle: '$overdueFu overdue · $completedFu completed',
                  ),
                ],
              ),
              const SizedBox(height: 16),

              // Secondary Performance Row (Calling & Pipeline Breakdown)
              if (isWide)
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      flex: 3,
                      child: _buildPipelineCard(totalLeads, byStatus),
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      flex: 2,
                      child: _buildActivitySummaryCard(
                        callsInitiated: callsInitiated,
                        callsWithOutcome: callsWithOutcome,
                        leadsContacted: leadsContacted,
                        dueToday: (followUps['dueToday'] as num?)?.toInt() ?? 0,
                        overdueFu: overdueFu,
                      ),
                    ),
                  ],
                )
              else ...[
                _buildPipelineCard(totalLeads, byStatus),
                const SizedBox(height: 16),
                _buildActivitySummaryCard(
                  callsInitiated: callsInitiated,
                  callsWithOutcome: callsWithOutcome,
                  leadsContacted: leadsContacted,
                  dueToday: (followUps['dueToday'] as num?)?.toInt() ?? 0,
                  overdueFu: overdueFu,
                ),
              ],
              const SizedBox(height: 16),

              // Recent Leads
              CrmSectionCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          'Recent Leads',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        TextButton(
                          onPressed: () => widget.onNavigateTab(1),
                          child: const Text('View all leads'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    if (recentLeads.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 16),
                        child: Text(
                          'No leads created yet.',
                          style: TextStyle(color: CrmColors.secondaryText),
                        ),
                      )
                    else
                      ...recentLeads.map((lead) {
                        return Column(
                          children: [
                            ListTile(
                              contentPadding: EdgeInsets.zero,
                              leading: CircleAvatar(
                                backgroundColor: CrmColors.infoSoft,
                                child: Text(
                                  lead.fullName.isNotEmpty
                                      ? lead.fullName[0].toUpperCase()
                                      : '?',
                                  style: const TextStyle(
                                    color: CrmColors.royalBlue,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              title: Text(
                                lead.fullName,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                  fontSize: 14,
                                ),
                              ),
                              subtitle: Text(
                                [
                                  lead.phone,
                                  if (lead.company != null &&
                                      lead.company!.isNotEmpty)
                                    lead.company!,
                                  if (lead.source != null) lead.source!,
                                ].join(' · '),
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: CrmColors.secondaryText,
                                ),
                              ),
                              trailing: CrmStatusBadge(
                                label: lead.status ?? 'NEW',
                              ),
                              onTap: () => widget.onOpenLead(lead),
                            ),
                            if (lead != recentLeads.last) const Divider(),
                          ],
                        );
                      }),
                  ],
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildPipelineCard(int totalLeads, Map<String, dynamic> byStatus) {
    const statuses = [
      ('NEW', CrmColors.accentBlue),
      ('CONTACTED', CrmColors.warning),
      ('INTERESTED', CrmColors.royalBlue),
      ('QUALIFIED', CrmColors.deepBlue),
      ('CONVERTED', CrmColors.success),
      ('LOST', CrmColors.error),
    ];

    return CrmSectionCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Lead Pipeline Breakdown',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 14),
          ...statuses.map((item) {
            final count = (byStatus[item.$1] as num?)?.toInt() ?? 0;
            final ratio = totalLeads > 0 ? count / totalLeads : 0.0;
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Row(
                children: [
                  SizedBox(
                    width: 96,
                    child: Text(
                      item.$1,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: CrmColors.secondaryText,
                      ),
                    ),
                  ),
                  Expanded(
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(999),
                      child: LinearProgressIndicator(
                        value: ratio,
                        minHeight: 8,
                        backgroundColor: CrmColors.secondarySurface,
                        valueColor: AlwaysStoppedAnimation<Color>(item.$2),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  SizedBox(
                    width: 32,
                    child: Text(
                      '$count',
                      textAlign: TextAlign.right,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ),
            );
          }),
        ],
      ),
    );
  }

  Widget _buildActivitySummaryCard({
    required int callsInitiated,
    required int callsWithOutcome,
    required int leadsContacted,
    required int dueToday,
    required int overdueFu,
  }) {
    return CrmSectionCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Calling & Follow-up Summary',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 12),
          _metricRow('Calls Initiated', '$callsInitiated'),
          const Divider(),
          _metricRow('Calls w/ Recorded Outcome', '$callsWithOutcome'),
          const Divider(),
          _metricRow('Unique Leads Contacted', '$leadsContacted'),
          const Divider(),
          _metricRow('Follow-ups Due Today', '$dueToday'),
          const Divider(),
          _metricRow(
            'Overdue Follow-ups',
            '$overdueFu',
            valueColor: overdueFu > 0 ? CrmColors.error : CrmColors.primaryText,
          ),
        ],
      ),
    );
  }

  Widget _metricRow(String label, String value, {Color? valueColor}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: const TextStyle(
              fontSize: 13,
              color: CrmColors.secondaryText,
            ),
          ),
          Text(
            value,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: valueColor ?? CrmColors.primaryText,
            ),
          ),
        ],
      ),
    );
  }
}
