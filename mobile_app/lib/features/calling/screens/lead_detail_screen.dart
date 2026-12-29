import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../core/services/api_client.dart';
import '../../../core/services/pending_call_store.dart';
import '../../../core/services/sim_call_service.dart';
import '../../../core/theme/crm_theme.dart';
import '../../../core/widgets/crm_widgets.dart';
import '../../whatsapp/screens/whatsapp_chat_screen.dart';
import '../../whatsapp/services/whatsapp_api_service.dart';
import '../models/call_models.dart';
import '../services/calling_api_service.dart';
import '../widgets/call_recording_section.dart';
import 'call_detail_screen.dart';

class LeadDetailScreen extends StatefulWidget {
  const LeadDetailScreen({
    super.key,
    required this.lead,
    required this.apiClient,
    required this.callingApi,
    required this.simCallService,
    required this.pendingCallStore,
    required this.onCallInitiated,
  });

  final LeadSummary lead;
  final ApiClient apiClient;
  final CallingApiService callingApi;
  final SimCallService simCallService;
  final PendingCallStore pendingCallStore;
  final Future<void> Function(LeadSummary lead) onCallInitiated;

  @override
  State<LeadDetailScreen> createState() => _LeadDetailScreenState();
}

class _LeadDetailScreenState extends State<LeadDetailScreen> {
  static const _activityFilters = <MapEntry<String, String>>[
    MapEntry('ALL', 'All'),
    MapEntry('CALLS', 'Calls'),
    MapEntry('WHATSAPP', 'WhatsApp'),
    MapEntry('FOLLOW_UPS', 'Follow-ups'),
    MapEntry('LEAD_UPDATES', 'Updates'),
    MapEntry('ASSIGNMENTS', 'Assignments'),
  ];

  List<CallRecord> _calls = const [];
  List<LeadActivityItem> _activities = const [];
  String _activityType = 'ALL';
  int _activityPage = 1;
  int _activityTotalPages = 1;
  int _activityTotalRecords = 0;
  bool _loading = true;
  bool _loadingActivities = true;
  String? _error;
  String? _activitiesError;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  Future<void> _loadAll() async {
    await Future.wait([
      _loadLeadCalls(),
      _loadActivities(page: 1, append: false),
    ]);
  }

  Future<void> _loadActivities({int page = 1, bool append = false}) async {
    setState(() {
      _loadingActivities = true;
      _activitiesError = null;
    });

    try {
      final result = await widget.callingApi.fetchLeadActivities(
        widget.lead.id,
        type: _activityType,
        page: page,
        limit: 15,
      );
      if (!mounted) return;
      setState(() {
        _activities =
            append ? [..._activities, ...result.activities] : result.activities;
        _activityPage = result.page;
        _activityTotalPages = result.totalPages;
        _activityTotalRecords = result.totalRecords;
        _loadingActivities = false;
      });
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _activitiesError = error.message;
        _loadingActivities = false;
      });
    }
  }

  IconData _activityIcon(LeadActivityItem item) {
    switch (item.activityType) {
      case 'CALL_INCOMING':
        return Icons.phone_callback_outlined;
      case 'CALL_OUTGOING':
        return Icons.phone_forwarded_outlined;
      case 'WHATSAPP_SENT':
      case 'WHATSAPP_RECEIVED':
        return Icons.chat_outlined;
      case 'FOLLOW_UP_CREATED':
      case 'FOLLOW_UP_COMPLETED':
      case 'FOLLOW_UP_CANCELLED':
        return Icons.event_available_outlined;
      case 'LEAD_ASSIGNED':
      case 'LEAD_REASSIGNED':
      case 'CONVERSATION_ASSIGNED':
        return Icons.person_outline;
      default:
        return Icons.edit_note_outlined;
    }
  }

  Future<void> _loadLeadCalls() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final result = await widget.callingApi.fetchCallHistory(
        leadId: widget.lead.id,
        limit: 50,
      );
      if (!mounted) return;
      setState(() {
        _calls = result.calls;
        _loading = false;
      });
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.message;
        _loading = false;
      });
    }
  }

  Future<void> _copyPhone() async {
    await Clipboard.setData(ClipboardData(text: widget.lead.phone));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Phone number copied.')),
    );
  }

  Future<void> _openWhatsAppChat() async {
    final whatsappApi = WhatsAppApiService(widget.apiClient);
    try {
      final conv = await whatsappApi.createOrGetConversation(
        leadId: widget.lead.id,
      );
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => WhatsAppChatScreen(
            conversation: conv,
            whatsappApi: whatsappApi,
          ),
        ),
      );
    } on ApiException catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(error.message),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
    }
  }

  Future<void> _openCallDetails(CallRecord call) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CallDetailScreen(
          call: call,
          callingApi: widget.callingApi,
          pendingCallStore: widget.pendingCallStore,
        ),
      ),
    );
    if (mounted) {
      await _loadLeadCalls();
    }
  }

  @override
  Widget build(BuildContext context) {
    final lead = widget.lead;
    final canDial = widget.simCallService.supportsNativeDialer;

    return Scaffold(
      appBar: AppBar(title: Text(lead.fullName)),
      body: RefreshIndicator(
        onRefresh: _loadAll,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            CrmSectionCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          lead.fullName,
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                      ),
                      if (lead.status != null)
                        CrmStatusBadge(label: lead.status!),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text('Phone: ${lead.phone}'),
                  if (lead.email != null && lead.email!.isNotEmpty)
                    Text('Email: ${lead.email}',
                        style: const TextStyle(color: CrmColors.secondaryText)),
                  if (lead.company != null && lead.company!.isNotEmpty)
                    Text('Company: ${lead.company}',
                        style: const TextStyle(color: CrmColors.secondaryText)),
                  if (lead.designation != null && lead.designation!.isNotEmpty)
                    Text('Designation: ${lead.designation}',
                        style: const TextStyle(color: CrmColors.secondaryText)),
                  if (lead.assignedToName != null &&
                      lead.assignedToName!.isNotEmpty)
                    Text('Assigned to: ${lead.assignedToName}',
                        style: const TextStyle(color: CrmColors.secondaryText)),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      if (canDial)
                        Expanded(
                          child: FilledButton.icon(
                            onPressed: () => widget.onCallInitiated(lead),
                            icon: const Icon(Icons.call, size: 16),
                            label: const Text('Call via SIM'),
                          ),
                        )
                      else
                        Expanded(
                          child: FilledButton.icon(
                            onPressed: _copyPhone,
                            icon: const Icon(Icons.copy, size: 16),
                            label: const Text('Copy Phone Number'),
                          ),
                        ),
                      if (canDial) ...[
                        const SizedBox(width: 8),
                        OutlinedButton(
                          onPressed: _copyPhone,
                          child: const Icon(Icons.copy, size: 16),
                        ),
                      ],
                      const SizedBox(width: 8),
                      OutlinedButton.icon(
                        onPressed: _openWhatsAppChat,
                        icon: const Icon(Icons.chat_outlined, size: 16),
                        label: const Text('WhatsApp'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Activity Timeline',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                Text(
                  '$_activityTotalRecords events',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: _activityFilters.map((entry) {
                  final selected = _activityType == entry.key;
                  return Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text(entry.value),
                      selected: selected,
                      onSelected: (_) {
                        if (_activityType == entry.key) return;
                        setState(() => _activityType = entry.key);
                        _loadActivities(page: 1, append: false);
                      },
                    ),
                  );
                }).toList(),
              ),
            ),
            const SizedBox(height: 8),
            if (_activitiesError != null)
              Text(
                _activitiesError!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              )
            else if (_activities.isEmpty && !_loadingActivities)
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text('No activities recorded for this filter.'),
                ),
              )
            else
              ..._activities.map((item) {
                final ts =
                    item.timestamp?.toLocal().toString().substring(0, 16);
                final meta = [
                  if (ts != null) ts,
                  if (item.employeeName != null &&
                      item.employeeName!.isNotEmpty)
                    'By ${item.employeeName}',
                ].join(' · ');

                return Card(
                  child: ExpansionTile(
                    leading: Icon(
                      _activityIcon(item),
                      color: Theme.of(context).colorScheme.primary,
                    ),
                    title: Text(
                      item.title,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    subtitle: Text(
                      [item.description, if (meta.isNotEmpty) meta].join('\n'),
                    ),
                    children: item.details.entries
                        .where((e) =>
                            e.value != null && e.value.toString().isNotEmpty)
                        .map(
                          (e) => ListTile(
                            dense: true,
                            title: Text('${e.key}: ${e.value}'),
                          ),
                        )
                        .toList(),
                  ),
                );
              }),
            if (_loadingActivities)
              const Center(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: CircularProgressIndicator(),
                ),
              )
            else if (_activityPage < _activityTotalPages)
              TextButton(
                onPressed: () =>
                    _loadActivities(page: _activityPage + 1, append: true),
                child: Text(
                  'Load more (${_activityTotalRecords - _activities.length} remaining)',
                ),
              ),
            const SizedBox(height: 16),
            Text(
              'Call History',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            if (_loading)
              const Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: CircularProgressIndicator(),
                ),
              )
            else if (_error != null)
              Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              )
            else if (_calls.isEmpty)
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text('No calls recorded for this lead yet.'),
                ),
              )
            else
              ..._calls.map((call) {
                final timestamp = (call.startedAt ?? call.createdAt)
                    ?.toLocal()
                    .toString()
                    .substring(0, 16);
                final recording = call.recording;

                return Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          leading: const Icon(Icons.phone_in_talk_outlined),
                          title: Text(
                            '${call.status.label}${call.outcome != null ? ' · ${call.outcome!.label}' : ''}',
                          ),
                          subtitle: Text(
                            [
                              if (timestamp != null) timestamp,
                              if (call.employeeName != null &&
                                  call.employeeName!.isNotEmpty)
                                call.employeeName!,
                              call.duration > 0
                                  ? '${call.duration}s'
                                  : 'Duration: —',
                              if (recording != null)
                                'Recording available (${recording.formattedSize})',
                            ].join(' · '),
                          ),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => _openCallDetails(call),
                        ),
                        // Display inline player ONLY when an associated recording exists
                        if (recording != null) ...[
                          const Divider(height: 12),
                          CallRecordingPlayer(
                            key: ValueKey(
                              '${recording.id}_${recording.fileName}_${recording.fileSize}',
                            ),
                            streamUrl: widget.callingApi
                                .buildRecordingStreamUrl(call.id),
                            authHeaders: widget.callingApi.recordingAuthHeaders,
                            fileName: recording.fileName,
                            mimeType: recording.mimeType,
                            initialDurationSeconds: recording.duration,
                          ),
                        ],
                      ],
                    ),
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }
}
