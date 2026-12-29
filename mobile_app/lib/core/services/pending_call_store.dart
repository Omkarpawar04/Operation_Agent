import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

/// Persists an in-flight SIM call attempt so it survives app termination
/// during a call without creating duplicate Call records.
class PendingCallRecord {
  const PendingCallRecord({
    required this.callId,
    required this.organizationId,
    required this.leadName,
    required this.toNumber,
    required this.initiatedAt,
    this.leadId,
    this.answeredAt,
    this.endedAt,
    this.reliableDurationSeconds,
    this.dismissedForLater = false,
  });

  final String callId;
  final String organizationId;
  final String? leadId;
  final String leadName;
  final String toNumber;
  final DateTime initiatedAt;
  final DateTime? answeredAt;
  final DateTime? endedAt;
  final int? reliableDurationSeconds;
  final bool dismissedForLater;

  PendingCallRecord copyWith({
    DateTime? answeredAt,
    DateTime? endedAt,
    int? reliableDurationSeconds,
    bool? dismissedForLater,
  }) {
    return PendingCallRecord(
      callId: callId,
      organizationId: organizationId,
      leadId: leadId,
      leadName: leadName,
      toNumber: toNumber,
      initiatedAt: initiatedAt,
      answeredAt: answeredAt ?? this.answeredAt,
      endedAt: endedAt ?? this.endedAt,
      reliableDurationSeconds:
          reliableDurationSeconds ?? this.reliableDurationSeconds,
      dismissedForLater: dismissedForLater ?? this.dismissedForLater,
    );
  }

  Map<String, dynamic> toJson() => {
        'callId': callId,
        'organizationId': organizationId,
        'leadId': leadId,
        'leadName': leadName,
        'toNumber': toNumber,
        'initiatedAt': initiatedAt.toUtc().toIso8601String(),
        'answeredAt': answeredAt?.toUtc().toIso8601String(),
        'endedAt': endedAt?.toUtc().toIso8601String(),
        'reliableDurationSeconds': reliableDurationSeconds,
        'dismissedForLater': dismissedForLater,
      };

  factory PendingCallRecord.fromJson(Map<String, dynamic> json) {
    return PendingCallRecord(
      callId: json['callId'] as String? ?? '',
      organizationId: json['organizationId'] as String? ?? '',
      leadId: json['leadId'] as String?,
      leadName: json['leadName'] as String? ?? '',
      toNumber: json['toNumber'] as String? ?? '',
      initiatedAt: DateTime.tryParse(json['initiatedAt'] as String? ?? '') ??
          DateTime.now(),
      answeredAt: json['answeredAt'] != null
          ? DateTime.tryParse(json['answeredAt'] as String)
          : null,
      endedAt: json['endedAt'] != null
          ? DateTime.tryParse(json['endedAt'] as String)
          : null,
      reliableDurationSeconds:
          (json['reliableDurationSeconds'] as num?)?.toInt(),
      dismissedForLater: json['dismissedForLater'] as bool? ?? false,
    );
  }
}

/// Queued post-call outcome update saved locally when the network is unavailable.
class QueuedOutcomeUpdate {
  const QueuedOutcomeUpdate({
    required this.callId,
    required this.organizationId,
    required this.payload,
    required this.queuedAt,
    this.attempts = 0,
    this.lastError,
  });

  final String callId;
  final String organizationId;
  final Map<String, dynamic> payload;
  final DateTime queuedAt;
  final int attempts;
  final String? lastError;

  QueuedOutcomeUpdate copyWith({
    int? attempts,
    String? lastError,
  }) {
    return QueuedOutcomeUpdate(
      callId: callId,
      organizationId: organizationId,
      payload: payload,
      queuedAt: queuedAt,
      attempts: attempts ?? this.attempts,
      lastError: lastError ?? this.lastError,
    );
  }

  Map<String, dynamic> toJson() => {
        'callId': callId,
        'organizationId': organizationId,
        'payload': payload,
        'queuedAt': queuedAt.toUtc().toIso8601String(),
        'attempts': attempts,
        'lastError': lastError,
      };

  factory QueuedOutcomeUpdate.fromJson(Map<String, dynamic> json) {
    return QueuedOutcomeUpdate(
      callId: json['callId'] as String? ?? '',
      organizationId: json['organizationId'] as String? ?? '',
      payload: Map<String, dynamic>.from(
        json['payload'] as Map? ?? const <String, dynamic>{},
      ),
      queuedAt: DateTime.tryParse(json['queuedAt'] as String? ?? '') ??
          DateTime.now(),
      attempts: (json['attempts'] as num?)?.toInt() ?? 0,
      lastError: json['lastError'] as String?,
    );
  }
}

class PendingCallStore {
  PendingCallStore();

  static const String _pendingCallKey = 'crm_pending_call_v1';
  static const String _outcomeQueueKey = 'crm_outcome_retry_queue_v1';

  Future<void> savePendingCall(PendingCallRecord record) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_pendingCallKey, jsonEncode(record.toJson()));
  }

  Future<PendingCallRecord?> loadPendingCall(String organizationId) async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_pendingCallKey);
    if (raw == null || raw.isEmpty) return null;

    try {
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      final record = PendingCallRecord.fromJson(decoded);
      // Never leak a pending call across organizations
      if (record.organizationId != organizationId || record.callId.isEmpty) {
        return null;
      }
      return record;
    } catch (_) {
      await prefs.remove(_pendingCallKey);
      return null;
    }
  }

  Future<void> clearPendingCall() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_pendingCallKey);
  }

  /// Upserts by [callId] so repeated offline saves never create duplicate entries.
  Future<void> enqueueOutcomeUpdate(QueuedOutcomeUpdate update) async {
    final prefs = await SharedPreferences.getInstance();
    final current = await _loadAllQueued(prefs);
    current.removeWhere((item) => item.callId == update.callId);
    current.add(update);
    await prefs.setString(
      _outcomeQueueKey,
      jsonEncode(current.map((e) => e.toJson()).toList()),
    );
  }

  Future<List<QueuedOutcomeUpdate>> loadQueuedOutcomes(
    String organizationId,
  ) async {
    final prefs = await SharedPreferences.getInstance();
    final all = await _loadAllQueued(prefs);
    return all.where((e) => e.organizationId == organizationId).toList();
  }

  Future<void> replaceQueuedOutcomes(List<QueuedOutcomeUpdate> updates) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _outcomeQueueKey,
      jsonEncode(updates.map((e) => e.toJson()).toList()),
    );
  }

  Future<List<QueuedOutcomeUpdate>> _loadAllQueued(
    SharedPreferences prefs,
  ) async {
    final raw = prefs.getString(_outcomeQueueKey);
    if (raw == null || raw.isEmpty) return [];

    try {
      final decoded = jsonDecode(raw) as List<dynamic>;
      return decoded
          .whereType<Map<String, dynamic>>()
          .map(QueuedOutcomeUpdate.fromJson)
          .where((e) => e.callId.isNotEmpty)
          .toList();
    } catch (_) {
      await prefs.remove(_outcomeQueueKey);
      return [];
    }
  }
}
