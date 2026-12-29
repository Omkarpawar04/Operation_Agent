import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../../../core/theme/crm_theme.dart';
import '../../../core/widgets/crm_widgets.dart';
import '../../calling/services/calling_api_service.dart';

class CrmFollowUpsTab extends StatefulWidget {
  const CrmFollowUpsTab({
    super.key,
    required this.callingApi,
  });

  final CallingApiService callingApi;

  @override
  State<CrmFollowUpsTab> createState() => _CrmFollowUpsTabState();
}

class _CrmFollowUpsTabState extends State<CrmFollowUpsTab> {
  String _filter = 'PENDING';
  List<Map<String, dynamic>> _items = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadFollowUps();
  }

  Future<void> _loadFollowUps() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      List<Map<String, dynamic>> rows;
      if (_filter == 'OVERDUE') {
        rows = await widget.callingApi.fetchOverdueFollowUps();
      } else {
        final data = await widget.callingApi.fetchFollowUps(
          status: _filter == 'ALL' ? null : _filter,
          limit: 50,
        );
        final raw = data['followUps'] as List<dynamic>? ?? const [];
        rows = raw.whereType<Map<String, dynamic>>().toList();
      }

      if (!mounted) return;
      setState(() {
        _items = rows;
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

  void _showSnack(String msg, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(msg),
        backgroundColor: isError ? CrmColors.error : CrmColors.primaryText,
      ),
    );
  }

  Future<void> _complete(String id) async {
    try {
      await widget.callingApi.completeFollowUp(id, outcome: 'Completed');
      _showSnack('Follow-up marked completed.');
      await _loadFollowUps();
    } on ApiException catch (e) {
      _showSnack(e.message, isError: true);
    }
  }

  Future<void> _cancel(String id) async {
    try {
      await widget.callingApi.cancelFollowUp(id);
      _showSnack('Follow-up cancelled.');
      await _loadFollowUps();
    } on ApiException catch (e) {
      _showSnack(e.message, isError: true);
    }
  }

  Future<void> _reschedule(Map<String, dynamic> item) async {
    final currentDue =
        DateTime.tryParse(item['dueAt'] as String? ?? '')?.toLocal() ??
            DateTime.now().add(const Duration(days: 1));
    final pickedDate = await showDatePicker(
      context: context,
      initialDate: currentDue,
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (pickedDate == null || !mounted) return;
    final pickedTime = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(currentDue),
    );
    if (pickedTime == null || !mounted) return;

    final nextDue = DateTime(
      pickedDate.year,
      pickedDate.month,
      pickedDate.day,
      pickedTime.hour,
      pickedTime.minute,
    );

    try {
      await widget.callingApi.rescheduleFollowUp(
        item['id'] as String,
        dueAt: nextDue,
      );
      _showSnack('Follow-up rescheduled.');
      await _loadFollowUps();
    } on ApiException catch (e) {
      _showSnack(e.message, isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    const filters = [
      ('PENDING', 'Pending'),
      ('OVERDUE', 'Overdue'),
      ('COMPLETED', 'Completed'),
      ('CANCELLED', 'Cancelled'),
      ('ALL', 'All'),
    ];

    return Column(
      children: [
        Container(
          width: double.infinity,
          color: CrmColors.surface,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: filters.map((f) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(f.$2),
                    selected: _filter == f.$1,
                    onSelected: (_) {
                      setState(() => _filter = f.$1);
                      _loadFollowUps();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
        ),
        const Divider(),
        Expanded(
          child: _loading
              ? const CrmSkeletonList(itemCount: 5)
              : _error != null
                  ? CrmEmptyState(
                      icon: Icons.error_outline,
                      title: 'Unable to load follow-ups',
                      subtitle: _error,
                      action: FilledButton(
                        onPressed: _loadFollowUps,
                        child: const Text('Retry'),
                      ),
                    )
                  : _items.isEmpty
                      ? const CrmEmptyState(
                          icon: Icons.event_available_outlined,
                          title: 'No follow-ups in this view',
                          subtitle:
                              'Scheduled follow-ups from leads or calls will appear here.',
                        )
                      : RefreshIndicator(
                          onRefresh: _loadFollowUps,
                          child: ListView.separated(
                            padding: const EdgeInsets.all(16),
                            itemCount: _items.length,
                            separatorBuilder: (_, __) =>
                                const SizedBox(height: 10),
                            itemBuilder: (context, index) {
                              final f = _items[index];
                              final status =
                                  f['status'] as String? ?? 'PENDING';
                              final lead = f['lead'] as Map<String, dynamic>?;
                              final due =
                                  DateTime.tryParse(f['dueAt'] as String? ?? '')
                                      ?.toLocal();
                              final dueStr = due != null
                                  ? due.toString().substring(0, 16)
                                  : '—';

                              return CrmSectionCard(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Expanded(
                                          child: Text(
                                            f['title'] as String? ??
                                                'Follow-up',
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w600,
                                              fontSize: 14,
                                            ),
                                          ),
                                        ),
                                        CrmStatusBadge(label: status),
                                      ],
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                      [
                                        if (lead != null)
                                          '${lead['fullName']} (${lead['phone']})',
                                        'Type: ${f['type'] ?? 'CALL'}',
                                        'Due: $dueStr',
                                      ].join(' · '),
                                      style: const TextStyle(
                                        fontSize: 12,
                                        color: CrmColors.secondaryText,
                                      ),
                                    ),
                                    if (status == 'PENDING') ...[
                                      const SizedBox(height: 10),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 6,
                                        children: [
                                          FilledButton.icon(
                                            onPressed: () =>
                                                _complete(f['id'] as String),
                                            icon: const Icon(
                                              Icons.check_circle_outline,
                                              size: 15,
                                            ),
                                            label: const Text('Complete'),
                                          ),
                                          OutlinedButton.icon(
                                            onPressed: () => _reschedule(f),
                                            icon: const Icon(
                                              Icons.schedule,
                                              size: 15,
                                            ),
                                            label: const Text('Reschedule'),
                                          ),
                                          OutlinedButton(
                                            onPressed: () =>
                                                _cancel(f['id'] as String),
                                            child: const Text('Cancel'),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                              );
                            },
                          ),
                        ),
        ),
      ],
    );
  }
}
