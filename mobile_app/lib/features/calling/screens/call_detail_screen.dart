import 'package:flutter/material.dart';

import '../../../core/services/pending_call_store.dart';
import '../../../core/theme/crm_theme.dart';
import '../../../core/widgets/crm_widgets.dart';
import '../models/call_models.dart';
import '../services/calling_api_service.dart';
import '../widgets/call_outcome_sheet.dart';
import '../widgets/call_recording_section.dart';

class CallDetailScreen extends StatefulWidget {
  const CallDetailScreen({
    super.key,
    required this.call,
    required this.callingApi,
    required this.pendingCallStore,
  });

  final CallRecord call;
  final CallingApiService callingApi;
  final PendingCallStore pendingCallStore;

  @override
  State<CallDetailScreen> createState() => _CallDetailScreenState();
}

class _CallDetailScreenState extends State<CallDetailScreen> {
  late CallRecord _call;

  @override
  void initState() {
    super.initState();
    _call = widget.call;
  }

  Future<void> _editOutcome() async {
    final result = await showCallOutcomeSheet(
      context: context,
      callingApi: widget.callingApi,
      pendingCallStore: widget.pendingCallStore,
      call: _call,
    );

    if (result?.updatedCall != null && mounted) {
      setState(() => _call = result!.updatedCall!);
    }
  }

  void _onRecordingChanged(CallRecordingMetadata? recording) {
    setState(() {
      _call = CallRecord(
        id: _call.id,
        organizationId: _call.organizationId,
        leadId: _call.leadId,
        employeeId: _call.employeeId,
        direction: _call.direction,
        fromNumber: _call.fromNumber,
        toNumber: _call.toNumber,
        status: _call.status,
        outcome: _call.outcome,
        duration: _call.duration,
        startedAt: _call.startedAt,
        answeredAt: _call.answeredAt,
        endedAt: _call.endedAt,
        notes: _call.notes,
        recordingUrl: _call.recordingUrl,
        createdAt: _call.createdAt,
        lead: _call.lead,
        employeeName: _call.employeeName,
        followUp: _call.followUp,
        recording: recording,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final timestamp = (_call.startedAt ?? _call.createdAt)
        ?.toLocal()
        .toString()
        .substring(0, 16);

    return Scaffold(
      appBar: AppBar(
        title: Text(_call.lead?.fullName ?? _call.toNumber),
        actions: [
          IconButton(
            onPressed: _editOutcome,
            tooltip: 'Edit outcome & notes',
            icon: const Icon(Icons.edit_outlined),
          ),
        ],
      ),
      body: ListView(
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
                        'Call Summary',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                    ),
                    CrmStatusBadge(label: _call.status.label),
                    if (_call.outcome != null) ...[
                      const SizedBox(width: 6),
                      CrmStatusBadge(label: _call.outcome!.label),
                    ],
                  ],
                ),
                const SizedBox(height: 12),
                Text('Phone: ${_call.toNumber}'),
                if (_call.employeeName != null &&
                    _call.employeeName!.isNotEmpty)
                  Text('Agent: ${_call.employeeName}'),
                Text('Direction: ${_call.direction.label}'),
                Text(
                  'Duration: ${_call.duration > 0 ? '${_call.duration}s' : '—'}',
                  style: const TextStyle(color: CrmColors.secondaryText),
                ),
                if (timestamp != null)
                  Text(
                    'Date: $timestamp',
                    style: const TextStyle(color: CrmColors.secondaryText),
                  ),
                if (_call.notes != null && _call.notes!.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text('Notes: ${_call.notes}'),
                ],
                if (_call.followUp != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    'Follow-up: ${_call.followUp!.title} (${_call.followUp!.status})',
                    style: const TextStyle(
                      color: CrmColors.royalBlue,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 12),
          CallRecordingSection(
            call: _call,
            callingApi: widget.callingApi,
            onRecordingChanged: _onRecordingChanged,
          ),
        ],
      ),
    );
  }
}
