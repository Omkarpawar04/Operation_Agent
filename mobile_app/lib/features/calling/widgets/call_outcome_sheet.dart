import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../../../core/services/pending_call_store.dart';
import '../models/call_models.dart';
import '../services/calling_api_service.dart';

enum CallOutcomeSheetAction { saved, queuedOffline, dismissed }

class CallOutcomeSheetResult {
  const CallOutcomeSheetResult({
    required this.action,
    this.updatedCall,
  });

  final CallOutcomeSheetAction action;
  final CallRecord? updatedCall;
}

Future<CallOutcomeSheetResult?> showCallOutcomeSheet({
  required BuildContext context,
  required CallingApiService callingApi,
  required PendingCallStore pendingCallStore,
  required CallRecord call,
  DateTime? detectedAnsweredAt,
  DateTime? detectedEndedAt,
  int? detectedDurationSeconds,
  List<String>? allowedOutcomes,
  List<String>? requireNotesForOutcomes,
  bool requireOutcomeAfterCall = false,
}) {
  return showModalBottomSheet<CallOutcomeSheetResult>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    isDismissible: !requireOutcomeAfterCall,
    enableDrag: !requireOutcomeAfterCall,
    builder: (sheetContext) => _CallOutcomeSheet(
      callingApi: callingApi,
      pendingCallStore: pendingCallStore,
      call: call,
      detectedAnsweredAt: detectedAnsweredAt,
      detectedEndedAt: detectedEndedAt,
      detectedDurationSeconds: detectedDurationSeconds,
      allowedOutcomes: allowedOutcomes,
      requireNotesForOutcomes: requireNotesForOutcomes,
      requireOutcomeAfterCall: requireOutcomeAfterCall,
    ),
  );
}

class _CallOutcomeSheet extends StatefulWidget {
  const _CallOutcomeSheet({
    required this.callingApi,
    required this.pendingCallStore,
    required this.call,
    this.detectedAnsweredAt,
    this.detectedEndedAt,
    this.detectedDurationSeconds,
    this.allowedOutcomes,
    this.requireNotesForOutcomes,
    this.requireOutcomeAfterCall = false,
  });

  final CallingApiService callingApi;
  final PendingCallStore pendingCallStore;
  final CallRecord call;
  final DateTime? detectedAnsweredAt;
  final DateTime? detectedEndedAt;
  final int? detectedDurationSeconds;
  final List<String>? allowedOutcomes;
  final List<String>? requireNotesForOutcomes;
  final bool requireOutcomeAfterCall;

  @override
  State<_CallOutcomeSheet> createState() => _CallOutcomeSheetState();
}

class _CallOutcomeSheetState extends State<_CallOutcomeSheet> {
  late CallOutcome _selectedOutcome;
  CallStatus? _selectedStatus;
  late final TextEditingController _notesController;
  late final TextEditingController _durationController;
  late final TextEditingController _followUpTitleController;
  bool _scheduleFollowUp = false;
  bool _enableReminderNote = false;
  bool _confirmLost = false;
  DateTime _followUpDueAt = DateTime.now().add(const Duration(days: 1));
  bool _isSaving = false;
  bool _didSubmit = false;
  String? _errorMessage;

  bool get _hasReliableDuration => widget.detectedDurationSeconds != null;

  List<CallOutcome> get _availableOutcomes {
    final allowed = widget.allowedOutcomes;
    if (allowed == null || allowed.isEmpty) {
      return CallOutcome.values;
    }
    final filtered =
        CallOutcome.values.where((o) => allowed.contains(o.apiValue)).toList();
    return filtered.isEmpty ? CallOutcome.values : filtered;
  }

  bool get _notesRequired =>
      widget.requireNotesForOutcomes?.contains(_selectedOutcome.apiValue) ??
      false;

  @override
  void initState() {
    super.initState();
    final available = _availableOutcomes;
    final existing = widget.call.outcome;
    _selectedOutcome = existing != null && available.contains(existing)
        ? existing
        : available.first;
    _selectedStatus =
        widget.call.status == CallStatus.initiated ? null : widget.call.status;
    _notesController = TextEditingController(text: widget.call.notes ?? '');
    final initialDuration = widget.detectedDurationSeconds ??
        (widget.call.duration > 0 ? widget.call.duration : null);
    _durationController = TextEditingController(
      text: initialDuration != null ? initialDuration.toString() : '',
    );
    _followUpTitleController = TextEditingController(
      text:
          'Follow up with ${widget.call.lead?.fullName ?? widget.call.toNumber}',
    );
  }

  @override
  void dispose() {
    _notesController.dispose();
    _durationController.dispose();
    _followUpTitleController.dispose();
    super.dispose();
  }

  Future<void> _pickFollowUpDate() async {
    final pickedDate = await showDatePicker(
      context: context,
      initialDate: _followUpDueAt,
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (pickedDate == null || !mounted) return;

    final pickedTime = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_followUpDueAt),
    );
    if (pickedTime == null || !mounted) return;

    setState(() {
      _followUpDueAt = DateTime(
        pickedDate.year,
        pickedDate.month,
        pickedDate.day,
        pickedTime.hour,
        pickedTime.minute,
      );
    });
  }

  Map<String, dynamic> _buildPayload({
    required bool includeFollowUp,
    required int? durationSeconds,
  }) {
    final payload = <String, dynamic>{
      'outcome': _selectedOutcome.apiValue,
      'notes': _notesController.text.trim(),
    };

    if (_selectedOutcome == CallOutcome.notInterested && _confirmLost) {
      payload['confirmLost'] = true;
    }

    if (_selectedStatus != null) {
      payload['status'] = _selectedStatus!.apiValue;
    }
    if (durationSeconds != null) {
      payload['duration'] = durationSeconds;
    }
    if (widget.detectedAnsweredAt != null) {
      payload['answeredAt'] =
          widget.detectedAnsweredAt!.toUtc().toIso8601String();
    }
    if (widget.detectedEndedAt != null) {
      payload['endedAt'] = widget.detectedEndedAt!.toUtc().toIso8601String();
    }

    if (includeFollowUp && widget.call.leadId != null) {
      final description = _enableReminderNote
          ? 'Reminder requested for ${_followUpDueAt.toLocal().toString().substring(0, 16)}.'
          : null;
      payload['followUp'] = {
        'type': 'CALL',
        'title': _followUpTitleController.text.trim(),
        'dueAt': _followUpDueAt.toUtc().toIso8601String(),
        if (description != null) 'description': description,
      };
    }

    return payload;
  }

  Future<void> _save({required bool withFollowUp}) async {
    // Prevent duplicate form submissions
    if (_isSaving || _didSubmit) return;

    int? durationSeconds;
    final rawDuration = _durationController.text.trim();
    if (rawDuration.isNotEmpty) {
      durationSeconds = int.tryParse(rawDuration);
      if (durationSeconds == null || durationSeconds < 0) {
        setState(() {
          _errorMessage = 'Enter a valid non-negative duration in seconds.';
        });
        return;
      }
    }

    if (_notesRequired && _notesController.text.trim().isEmpty) {
      setState(() {
        _errorMessage =
            'Call notes are required for outcome "${_selectedOutcome.label}".';
      });
      return;
    }

    if (withFollowUp && _followUpTitleController.text.trim().length < 2) {
      setState(() {
        _errorMessage = 'Enter a follow-up title (at least 2 characters).';
      });
      return;
    }

    setState(() {
      _isSaving = true;
      _errorMessage = null;
    });

    final payload = _buildPayload(
      includeFollowUp: withFollowUp,
      durationSeconds: durationSeconds,
    );

    try {
      final updated = await widget.callingApi.submitRawOutcomePayload(
        callId: widget.call.id,
        payload: payload,
      );
      _didSubmit = true;
      if (!mounted) return;
      Navigator.of(context).pop(
        CallOutcomeSheetResult(
          action: CallOutcomeSheetAction.saved,
          updatedCall: updated,
        ),
      );
    } on ApiException catch (error) {
      // Queue locally on network failure (no statusCode) so no outcome is lost
      if (error.statusCode == null) {
        await widget.pendingCallStore.enqueueOutcomeUpdate(
          QueuedOutcomeUpdate(
            callId: widget.call.id,
            organizationId: widget.call.organizationId,
            payload: payload,
            queuedAt: DateTime.now(),
            lastError: error.message,
          ),
        );
        _didSubmit = true;
        if (!mounted) return;
        Navigator.of(context).pop(
          const CallOutcomeSheetResult(
            action: CallOutcomeSheetAction.queuedOffline,
          ),
        );
        return;
      }

      if (!mounted) return;
      setState(() {
        _errorMessage = error.message;
        _isSaving = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;

    return Padding(
      padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + bottomInset),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Post-Call Outcome',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 4),
            Text(
              '${widget.call.lead?.fullName ?? 'Lead'} · ${widget.call.toNumber}',
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
            ),
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Theme.of(context).colorScheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                _hasReliableDuration
                    ? 'Detected call duration: ${widget.detectedDurationSeconds}s'
                    : 'Call state/duration was not reported by Android. Confirm status manually or leave duration blank if unanswered.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
            const SizedBox(height: 14),
            DropdownButtonFormField<CallOutcome>(
              initialValue: _selectedOutcome,
              decoration: const InputDecoration(
                labelText: 'Call Outcome',
                border: OutlineInputBorder(),
              ),
              items: _availableOutcomes
                  .map(
                    (outcome) => DropdownMenuItem(
                      value: outcome,
                      child: Text(outcome.label),
                    ),
                  )
                  .toList(),
              onChanged: (value) {
                if (value != null) {
                  setState(() {
                    _selectedOutcome = value;
                    if (value == CallOutcome.followUpRequired) {
                      _scheduleFollowUp = true;
                    }
                    if (value != CallOutcome.notInterested) {
                      _confirmLost = false;
                    }
                  });
                }
              },
            ),
            if (_selectedOutcome == CallOutcome.notInterested)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                value: _confirmLost,
                onChanged: (val) => setState(() => _confirmLost = val ?? false),
                title: const Text('Confirm marking lead as LOST'),
              ),
            const SizedBox(height: 12),
            DropdownButtonFormField<CallStatus?>(
              initialValue: _selectedStatus,
              decoration: const InputDecoration(
                labelText: 'Call Status (optional)',
                border: OutlineInputBorder(),
              ),
              items: [
                const DropdownMenuItem<CallStatus?>(
                  value: null,
                  child: Text('Keep current status'),
                ),
                ...const [
                  CallStatus.completed,
                  CallStatus.answered,
                  CallStatus.missed,
                  CallStatus.busy,
                  CallStatus.failed,
                  CallStatus.cancelled,
                ].map(
                  (status) => DropdownMenuItem<CallStatus?>(
                    value: status,
                    child: Text(status.label),
                  ),
                ),
              ],
              onChanged: (value) => setState(() => _selectedStatus = value),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _durationController,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Duration in seconds (optional)',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _notesController,
              maxLines: 3,
              decoration: InputDecoration(
                labelText:
                    _notesRequired ? 'Call Notes (required)' : 'Call Notes',
                border: const OutlineInputBorder(),
              ),
            ),
            if (widget.call.leadId != null) ...[
              const SizedBox(height: 8),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Schedule Follow-up'),
                value: _scheduleFollowUp,
                onChanged: (value) => setState(() => _scheduleFollowUp = value),
              ),
              if (_scheduleFollowUp) ...[
                TextField(
                  controller: _followUpTitleController,
                  decoration: const InputDecoration(
                    labelText: 'Follow-up Title',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _pickFollowUpDate,
                  icon: const Icon(Icons.event),
                  label: Text(
                    'Due: ${_followUpDueAt.toLocal().toString().substring(0, 16)}',
                  ),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Include follow-up reminder note'),
                  value: _enableReminderNote,
                  onChanged: (value) =>
                      setState(() => _enableReminderNote = value ?? false),
                ),
              ],
            ],
            if (_errorMessage != null) ...[
              const SizedBox(height: 12),
              Text(
                _errorMessage!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ],
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _isSaving ? null : () => _save(withFollowUp: false),
              child: _isSaving
                  ? const SizedBox(
                      height: 18,
                      width: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text('Save Call Details'),
            ),
            if (widget.call.leadId != null && _scheduleFollowUp) ...[
              const SizedBox(height: 8),
              FilledButton.tonalIcon(
                onPressed: _isSaving ? null : () => _save(withFollowUp: true),
                icon: const Icon(Icons.event_available),
                label: const Text('Save & Schedule Follow-up'),
              ),
            ],
            const SizedBox(height: 8),
            TextButton(
              onPressed: _isSaving
                  ? null
                  : () => Navigator.of(context).pop(
                        const CallOutcomeSheetResult(
                          action: CallOutcomeSheetAction.dismissed,
                        ),
                      ),
              child: const Text('Dismiss and Complete Later'),
            ),
          ],
        ),
      ),
    );
  }
}
