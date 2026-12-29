enum CallDirection {
  incoming('INCOMING', 'Incoming'),
  outgoing('OUTGOING', 'Outgoing');

  const CallDirection(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static CallDirection fromApi(String? value) {
    return CallDirection.values.firstWhere(
      (e) => e.apiValue == value,
      orElse: () => CallDirection.outgoing,
    );
  }
}

enum CallStatus {
  initiated('INITIATED', 'Initiated'),
  ringing('RINGING', 'Ringing'),
  answered('ANSWERED', 'Answered'),
  completed('COMPLETED', 'Completed'),
  missed('MISSED', 'Missed'),
  busy('BUSY', 'Busy'),
  failed('FAILED', 'Failed'),
  cancelled('CANCELLED', 'Cancelled');

  const CallStatus(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static CallStatus fromApi(String? value) {
    return CallStatus.values.firstWhere(
      (e) => e.apiValue == value,
      orElse: () => CallStatus.initiated,
    );
  }
}

enum CallOutcome {
  interested('INTERESTED', 'Interested'),
  notInterested('NOT_INTERESTED', 'Not Interested'),
  followUpRequired('FOLLOW_UP_REQUIRED', 'Follow-up Required'),
  noAnswer('NO_ANSWER', 'No Answer'),
  busy('BUSY', 'Busy'),
  wrongNumber('WRONG_NUMBER', 'Wrong Number'),
  converted('CONVERTED', 'Converted'),
  other('OTHER', 'Other');

  const CallOutcome(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static CallOutcome? fromApi(String? value) {
    if (value == null) return null;
    for (final item in CallOutcome.values) {
      if (item.apiValue == value) return item;
    }
    return null;
  }
}

enum CallHistoryFilter {
  all('ALL', 'All'),
  answeredCompleted('ANSWERED_COMPLETED', 'Answered / Completed'),
  missedUnanswered('MISSED_UNANSWERED', 'Missed / Unanswered'),
  followUpRequired('FOLLOW_UP_REQUIRED', 'Follow-up Required');

  const CallHistoryFilter(this.apiValue, this.label);
  final String apiValue;
  final String label;
}

class AuthSession {
  const AuthSession({
    required this.token,
    required this.userId,
    required this.fullName,
    required this.email,
    required this.organizationId,
    required this.organizationName,
    required this.role,
  });

  final String token;
  final String userId;
  final String fullName;
  final String email;
  final String organizationId;
  final String organizationName;
  final String role;

  factory AuthSession.fromLoginJson(Map<String, dynamic> data) {
    final user = data['user'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return AuthSession(
      token: data['token'] as String? ?? '',
      userId: user['id'] as String? ?? '',
      fullName: user['fullName'] as String? ?? '',
      email: user['email'] as String? ?? '',
      organizationId: user['organizationId'] as String? ?? '',
      organizationName: user['organizationName'] as String? ?? '',
      role: user['role'] as String? ?? '',
    );
  }
}

class LeadSummary {
  const LeadSummary({
    required this.id,
    required this.fullName,
    required this.phone,
    this.email,
    this.company,
    this.designation,
    this.status,
    this.source,
    this.notes,
    this.assignedToId,
    this.assignedToName,
    this.createdAt,
  });

  final String id;
  final String fullName;
  final String phone;
  final String? email;
  final String? company;
  final String? designation;
  final String? status;
  final String? source;
  final String? notes;
  final String? assignedToId;
  final String? assignedToName;
  final DateTime? createdAt;

  factory LeadSummary.fromJson(Map<String, dynamic> json) {
    final assignedJson = json['assignedTo'] as Map<String, dynamic>?;
    final rawCreated = json['createdAt'] as String?;
    return LeadSummary(
      id: json['id'] as String? ?? '',
      fullName: json['fullName'] as String? ?? '',
      phone: json['phone'] as String? ?? '',
      email: json['email'] as String?,
      company: json['company'] as String?,
      designation: json['designation'] as String?,
      status: json['status'] as String?,
      source: json['source'] as String?,
      notes: json['notes'] as String?,
      assignedToId:
          (json['assignedToId'] as String?) ?? (assignedJson?['id'] as String?),
      assignedToName: assignedJson?['fullName'] as String?,
      createdAt: rawCreated != null ? DateTime.tryParse(rawCreated) : null,
    );
  }
}

class PaginatedLeads {
  const PaginatedLeads({
    required this.leads,
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
  });

  final List<LeadSummary> leads;
  final int page;
  final int limit;
  final int total;
  final int totalPages;
}

class FollowUpSummary {
  const FollowUpSummary({
    required this.id,
    required this.title,
    required this.type,
    required this.status,
    required this.dueAt,
  });

  final String id;
  final String title;
  final String type;
  final String status;
  final DateTime? dueAt;

  factory FollowUpSummary.fromJson(Map<String, dynamic> json) {
    return FollowUpSummary(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? '',
      type: json['type'] as String? ?? 'CALL',
      status: json['status'] as String? ?? 'PENDING',
      dueAt: json['dueAt'] != null
          ? DateTime.tryParse(json['dueAt'] as String)
          : null,
    );
  }
}

enum CallRecordingSource {
  userUpload('USER_UPLOAD', 'Manual Upload'),
  deviceNative('DEVICE_NATIVE', 'Device Native'),
  consentBasedRecorder('CONSENT_BASED_RECORDER', 'Consent-Based Recorder');

  const CallRecordingSource(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static CallRecordingSource fromApi(String? value) {
    return CallRecordingSource.values.firstWhere(
      (e) => e.apiValue == value,
      orElse: () => CallRecordingSource.userUpload,
    );
  }
}

enum CallRecordingConsentStatus {
  unknown('UNKNOWN', 'Unknown / Not Recorded'),
  granted('GRANTED', 'Consent Granted'),
  denied('DENIED', 'Consent Denied'),
  notApplicable('NOT_APPLICABLE', 'Not Applicable');

  const CallRecordingConsentStatus(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static CallRecordingConsentStatus fromApi(String? value) {
    return CallRecordingConsentStatus.values.firstWhere(
      (e) => e.apiValue == value,
      orElse: () => CallRecordingConsentStatus.unknown,
    );
  }
}

class CallRecordingMetadata {
  const CallRecordingMetadata({
    required this.id,
    required this.fileName,
    required this.mimeType,
    required this.fileSize,
    this.duration,
    required this.source,
    required this.uploadStatus,
    required this.consentStatus,
    this.consentAt,
    this.consentNotes,
    this.createdAt,
  });

  final String id;
  final String fileName;
  final String mimeType;
  final int fileSize;
  final int? duration;
  final CallRecordingSource source;
  final String uploadStatus;
  final CallRecordingConsentStatus consentStatus;
  final DateTime? consentAt;
  final String? consentNotes;
  final DateTime? createdAt;

  String get formattedSize {
    if (fileSize >= 1024 * 1024) {
      return '${(fileSize / (1024 * 1024)).toStringAsFixed(1)} MB';
    }
    if (fileSize >= 1024) {
      return '${(fileSize / 1024).toStringAsFixed(1)} KB';
    }
    return '$fileSize B';
  }

  factory CallRecordingMetadata.fromJson(Map<String, dynamic> json) {
    return CallRecordingMetadata(
      id: json['id'] as String? ?? '',
      fileName: json['fileName'] as String? ?? 'recording',
      mimeType: json['mimeType'] as String? ?? 'audio/mpeg',
      fileSize: (json['fileSize'] as num?)?.toInt() ?? 0,
      duration: (json['duration'] as num?)?.toInt(),
      source: CallRecordingSource.fromApi(json['source'] as String?),
      uploadStatus: json['uploadStatus'] as String? ?? 'UPLOADED',
      consentStatus:
          CallRecordingConsentStatus.fromApi(json['consentStatus'] as String?),
      consentAt: json['consentAt'] != null
          ? DateTime.tryParse(json['consentAt'] as String)
          : null,
      consentNotes: json['consentNotes'] as String?,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'] as String)
          : null,
    );
  }
}

class CallRecord {
  const CallRecord({
    required this.id,
    required this.organizationId,
    this.leadId,
    required this.employeeId,
    required this.direction,
    required this.fromNumber,
    required this.toNumber,
    required this.status,
    this.outcome,
    this.duration = 0,
    this.startedAt,
    this.answeredAt,
    this.endedAt,
    this.notes,
    this.recordingUrl,
    this.createdAt,
    this.lead,
    this.employeeName,
    this.followUp,
    this.recording,
  });

  final String id;
  final String organizationId;
  final String? leadId;
  final String employeeId;
  final CallDirection direction;
  final String fromNumber;
  final String toNumber;
  final CallStatus status;
  final CallOutcome? outcome;
  final int duration;
  final DateTime? startedAt;
  final DateTime? answeredAt;
  final DateTime? endedAt;
  final String? notes;
  final String? recordingUrl;
  final DateTime? createdAt;
  final LeadSummary? lead;
  final String? employeeName;
  final FollowUpSummary? followUp;
  final CallRecordingMetadata? recording;

  factory CallRecord.fromJson(Map<String, dynamic> json) {
    final leadJson = json['lead'] as Map<String, dynamic>?;
    final employeeJson = json['employee'] as Map<String, dynamic>?;
    final followUpJson = json['followUp'] as Map<String, dynamic>?;
    final recordingJson = json['recording'] as Map<String, dynamic>?;

    return CallRecord(
      id: json['id'] as String? ?? '',
      organizationId: json['organizationId'] as String? ?? '',
      leadId: json['leadId'] as String?,
      employeeId: json['employeeId'] as String? ?? '',
      direction: CallDirection.fromApi(json['direction'] as String?),
      fromNumber: json['fromNumber'] as String? ?? '',
      toNumber: json['toNumber'] as String? ?? '',
      status: CallStatus.fromApi(json['status'] as String?),
      outcome: CallOutcome.fromApi(json['outcome'] as String?),
      duration: (json['duration'] as num?)?.toInt() ?? 0,
      startedAt: json['startedAt'] != null
          ? DateTime.tryParse(json['startedAt'] as String)
          : null,
      answeredAt: json['answeredAt'] != null
          ? DateTime.tryParse(json['answeredAt'] as String)
          : null,
      endedAt: json['endedAt'] != null
          ? DateTime.tryParse(json['endedAt'] as String)
          : null,
      notes: json['notes'] as String?,
      recordingUrl: json['recordingUrl'] as String?,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'] as String)
          : null,
      lead: leadJson != null ? LeadSummary.fromJson(leadJson) : null,
      employeeName: employeeJson?['fullName'] as String?,
      followUp:
          followUpJson != null ? FollowUpSummary.fromJson(followUpJson) : null,
      recording: recordingJson != null
          ? CallRecordingMetadata.fromJson(recordingJson)
          : null,
    );
  }
}

class PaginatedCalls {
  const PaginatedCalls({
    required this.calls,
    required this.page,
    required this.limit,
    required this.totalRecords,
    required this.totalPages,
  });

  final List<CallRecord> calls;
  final int page;
  final int limit;
  final int totalRecords;
  final int totalPages;
}

class LeadActivityItem {
  const LeadActivityItem({
    required this.id,
    required this.category,
    required this.activityType,
    required this.title,
    required this.description,
    required this.timestamp,
    this.employeeName,
    this.details = const {},
  });

  final String id;
  final String category;
  final String activityType;
  final String title;
  final String description;
  final DateTime? timestamp;
  final String? employeeName;
  final Map<String, dynamic> details;

  factory LeadActivityItem.fromJson(Map<String, dynamic> json) {
    final emp = json['employee'] as Map<String, dynamic>?;
    final rawTs = json['timestamp'] as String?;
    return LeadActivityItem(
      id: json['id'] as String? ?? '',
      category: json['category'] as String? ?? 'LEAD_UPDATES',
      activityType: json['activityType'] as String? ?? '',
      title: json['title'] as String? ?? 'Activity',
      description: json['description'] as String? ?? '',
      timestamp: rawTs != null ? DateTime.tryParse(rawTs) : null,
      employeeName: emp?['fullName'] as String?,
      details: json['details'] as Map<String, dynamic>? ?? const {},
    );
  }
}

class PaginatedLeadActivities {
  const PaginatedLeadActivities({
    required this.activities,
    required this.page,
    required this.limit,
    required this.totalRecords,
    required this.totalPages,
  });

  final List<LeadActivityItem> activities;
  final int page;
  final int limit;
  final int totalRecords;
  final int totalPages;
}
