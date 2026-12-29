import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../../../core/services/api_client.dart';
import '../models/analytics_models.dart';
import '../models/call_models.dart';

class CallingApiService {
  CallingApiService(this._apiClient);

  final ApiClient _apiClient;

  Future<AuthSession> login({
    required String organizationSlug,
    required String email,
    required String password,
  }) async {
    final response = await _apiClient.post(
      '/auth/login',
      body: {
        'organizationSlug': organizationSlug.trim(),
        'email': email.trim(),
        'password': password,
      },
    );

    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final session = AuthSession.fromLoginJson(data);
    _apiClient.setAuthToken(session.token);
    return session;
  }

  void logout() {
    _apiClient.setAuthToken(null);
  }

  Future<List<LeadSummary>> fetchLeads({
    String? search,
    int page = 1,
    int limit = 30,
  }) async {
    final query = <String, String>{
      'page': page.toString(),
      'limit': limit.toString(),
    };
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }

    final response = await _apiClient.get('/leads', queryParameters: query);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final rawLeads = data['leads'] as List<dynamic>? ?? const [];

    return rawLeads
        .whereType<Map<String, dynamic>>()
        .map(LeadSummary.fromJson)
        .toList();
  }

  Future<CallRecord> initiateCall({
    required String leadId,
    String? phoneNumber,
    CallDirection direction = CallDirection.outgoing,
    String? notes,
  }) async {
    final body = <String, dynamic>{
      'leadId': leadId,
      'direction': direction.apiValue,
    };
    if (phoneNumber != null && phoneNumber.trim().isNotEmpty) {
      body['phoneNumber'] = phoneNumber.trim();
    }
    if (notes != null && notes.trim().isNotEmpty) {
      body['notes'] = notes.trim();
    }

    final response = await _apiClient.post('/calling/initiate', body: body);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return CallRecord.fromJson(data);
  }

  Future<PaginatedCalls> fetchCallHistory({
    String? leadId,
    String? employeeId,
    CallStatus? status,
    CallOutcome? outcome,
    CallHistoryFilter filter = CallHistoryFilter.all,
    DateTime? fromDate,
    DateTime? toDate,
    int page = 1,
    int limit = 20,
  }) async {
    final query = <String, String>{
      'page': page.toString(),
      'limit': limit.toString(),
    };
    if (leadId != null && leadId.isNotEmpty) query['leadId'] = leadId;
    if (employeeId != null && employeeId.isNotEmpty) {
      query['employeeId'] = employeeId;
    }
    if (status != null) query['status'] = status.apiValue;
    if (outcome != null) query['outcome'] = outcome.apiValue;
    if (filter != CallHistoryFilter.all) query['filter'] = filter.apiValue;
    if (fromDate != null) {
      query['fromDate'] = fromDate.toUtc().toIso8601String();
    }
    if (toDate != null) {
      query['toDate'] = toDate.toUtc().toIso8601String();
    }

    final response = await _apiClient.get('/calling', queryParameters: query);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final rawCalls = data['calls'] as List<dynamic>? ?? const [];
    final pagination =
        data['pagination'] as Map<String, dynamic>? ?? <String, dynamic>{};

    return PaginatedCalls(
      calls: rawCalls
          .whereType<Map<String, dynamic>>()
          .map(CallRecord.fromJson)
          .toList(),
      page: (pagination['page'] as num?)?.toInt() ?? page,
      limit: (pagination['limit'] as num?)?.toInt() ?? limit,
      totalRecords: (pagination['totalRecords'] as num?)?.toInt() ?? 0,
      totalPages: (pagination['totalPages'] as num?)?.toInt() ?? 0,
    );
  }

  Future<CallRecord> fetchCallById(String callId) async {
    final response = await _apiClient.get('/calling/$callId');
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return CallRecord.fromJson(data);
  }

  Future<CallRecord> updateCallOutcome({
    required String callId,
    required CallOutcome outcome,
    CallStatus? status,
    int? durationSeconds,
    DateTime? answeredAt,
    DateTime? endedAt,
    String? notes,
    String? followUpTitle,
    String? followUpDescription,
    String? followUpType,
    DateTime? followUpDueAt,
  }) async {
    final body = <String, dynamic>{
      'outcome': outcome.apiValue,
    };

    if (status != null) body['status'] = status.apiValue;
    if (durationSeconds != null) body['duration'] = durationSeconds;
    if (answeredAt != null) {
      body['answeredAt'] = answeredAt.toUtc().toIso8601String();
    }
    if (endedAt != null) {
      body['endedAt'] = endedAt.toUtc().toIso8601String();
    }
    if (notes != null) body['notes'] = notes.trim();
    if (followUpTitle != null &&
        followUpTitle.trim().isNotEmpty &&
        followUpDueAt != null) {
      final followUpPayload = <String, dynamic>{
        'type': followUpType ?? 'CALL',
        'title': followUpTitle.trim(),
        'dueAt': followUpDueAt.toUtc().toIso8601String(),
      };
      if (followUpDescription != null &&
          followUpDescription.trim().isNotEmpty) {
        followUpPayload['description'] = followUpDescription.trim();
      }
      body['followUp'] = followUpPayload;
    }

    return submitRawOutcomePayload(callId: callId, payload: body);
  }

  /// Submits an already-built outcome payload (used by the offline retry queue).
  Future<CallRecord> submitRawOutcomePayload({
    required String callId,
    required Map<String, dynamic> payload,
  }) async {
    final response = await _apiClient.patch(
      '/calling/$callId/outcome',
      body: payload,
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return CallRecord.fromJson(data);
  }

  Future<CallRecord> updateCallNotes({
    required String callId,
    required String notes,
  }) async {
    final response = await _apiClient.patch(
      '/calling/$callId/notes',
      body: {'notes': notes.trim()},
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return CallRecord.fromJson(data);
  }

  /// Authenticated playback URL for audioplayers streaming (supports HTTP Range).
  String buildRecordingStreamUrl(String callId) {
    return _apiClient.buildEndpointUri('/calling/$callId/recording').toString();
  }

  Map<String, String> get recordingAuthHeaders => _apiClient.authHeaders();

  /// Multipart upload with optional byte-level progress reporting.
  Future<CallRecordingMetadata> uploadCallRecording({
    required String callId,
    required String fileName,
    String? filePath,
    Uint8List? bytes,
    CallRecordingSource source = CallRecordingSource.userUpload,
    CallRecordingConsentStatus consentStatus =
        CallRecordingConsentStatus.unknown,
    String? consentNotes,
    int? durationSeconds,
    void Function(double progress)? onProgress,
  }) async {
    final uri = _apiClient.buildEndpointUri('/calling/$callId/recording');
    final request = http.MultipartRequest('POST', uri);
    request.headers.addAll(_apiClient.authHeaders());
    request.fields['source'] = source.apiValue;
    request.fields['consentStatus'] = consentStatus.apiValue;

    if (durationSeconds != null) {
      request.fields['duration'] = durationSeconds.toString();
    }
    if (consentNotes != null && consentNotes.trim().isNotEmpty) {
      request.fields['consentNotes'] = consentNotes.trim();
    }

    if (filePath != null && filePath.isNotEmpty) {
      request.files.add(
        await http.MultipartFile.fromPath(
          'recording',
          filePath,
          filename: fileName,
        ),
      );
    } else if (bytes != null) {
      request.files.add(
        http.MultipartFile.fromBytes(
          'recording',
          bytes,
          filename: fileName,
        ),
      );
    } else {
      throw ApiException('No audio file selected.');
    }

    final byteStream = request.finalize();
    final totalBytes = request.contentLength;
    var sentBytes = 0;

    final streamedRequest = http.StreamedRequest('POST', uri)
      ..headers.addAll(request.headers)
      ..contentLength = totalBytes;

    byteStream.listen(
      (chunk) {
        sentBytes += chunk.length;
        streamedRequest.sink.add(chunk);
        if (onProgress != null && totalBytes > 0) {
          onProgress((sentBytes / totalBytes).clamp(0.0, 1.0));
        }
      },
      onDone: streamedRequest.sink.close,
      onError: streamedRequest.sink.addError,
      cancelOnError: true,
    );

    try {
      final response =
          await streamedRequest.send().timeout(const Duration(seconds: 120));
      final bodyStr = await response.stream.bytesToString();
      final decoded = bodyStr.isNotEmpty
          ? jsonDecode(bodyStr) as Map<String, dynamic>
          : <String, dynamic>{};

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final data =
            decoded['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
        return CallRecordingMetadata.fromJson(data);
      }

      throw ApiException(
        decoded['message'] as String? ?? 'Recording upload failed.',
        statusCode: response.statusCode,
      );
    } on ApiException {
      rethrow;
    } on TimeoutException {
      throw ApiException('Upload timed out. You can retry safely.');
    } on http.ClientException {
      throw ApiException('Network error during upload. Please retry.');
    }
  }

  Future<void> deleteCallRecording(String callId) async {
    await _apiClient.delete('/calling/$callId/recording');
  }

  Map<String, String> _analyticsQuery({
    String? employeeId,
    String? teamId,
    String? fromDate,
    String? toDate,
  }) {
    final query = <String, String>{};
    if (employeeId != null && employeeId.isNotEmpty) {
      query['employeeId'] = employeeId;
    }
    if (teamId != null && teamId.isNotEmpty) query['teamId'] = teamId;
    if (fromDate != null && fromDate.isNotEmpty) query['fromDate'] = fromDate;
    if (toDate != null && toDate.isNotEmpty) query['toDate'] = toDate;
    return query;
  }

  Future<CallingSummaryStats> fetchCallingStatistics({
    String? employeeId,
    String? teamId,
    String? fromDate,
    String? toDate,
  }) async {
    final response = await _apiClient.get(
      '/calling/statistics',
      queryParameters: _analyticsQuery(
        employeeId: employeeId,
        teamId: teamId,
        fromDate: fromDate,
        toDate: toDate,
      ),
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return CallingSummaryStats.fromJson(data);
  }

  Future<PaginatedEmployeeStats> fetchEmployeeStatistics({
    String? employeeId,
    String? teamId,
    String? fromDate,
    String? toDate,
    int page = 1,
    int limit = 20,
  }) async {
    final query = _analyticsQuery(
      employeeId: employeeId,
      teamId: teamId,
      fromDate: fromDate,
      toDate: toDate,
    );
    query['page'] = page.toString();
    query['limit'] = limit.toString();

    final response = await _apiClient.get(
      '/calling/statistics/employees',
      queryParameters: query,
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final raw = data['employees'] as List<dynamic>? ?? const [];
    final pagination =
        data['pagination'] as Map<String, dynamic>? ?? <String, dynamic>{};

    return PaginatedEmployeeStats(
      employees: raw
          .whereType<Map<String, dynamic>>()
          .map(EmployeePerformanceRow.fromJson)
          .toList(),
      page: (pagination['page'] as num?)?.toInt() ?? page,
      totalPages: (pagination['totalPages'] as num?)?.toInt() ?? 1,
      totalRecords: (pagination['totalRecords'] as num?)?.toInt() ?? 0,
    );
  }

  Future<List<CallingTrendPoint>> fetchCallingTrends({
    String interval = 'daily',
    String? employeeId,
    String? teamId,
    String? fromDate,
    String? toDate,
  }) async {
    final query = _analyticsQuery(
      employeeId: employeeId,
      teamId: teamId,
      fromDate: fromDate,
      toDate: toDate,
    );
    query['interval'] = interval;
    query['tzOffsetMinutes'] =
        DateTime.now().timeZoneOffset.inMinutes.toString();

    final response = await _apiClient.get(
      '/calling/statistics/trends',
      queryParameters: query,
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final raw = data['trends'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(CallingTrendPoint.fromJson)
        .toList();
  }

  Future<OutcomeAnalyticsData> fetchOutcomeAnalytics({
    String? employeeId,
    String? teamId,
    String? fromDate,
    String? toDate,
  }) async {
    final response = await _apiClient.get(
      '/calling/statistics/outcomes',
      queryParameters: _analyticsQuery(
        employeeId: employeeId,
        teamId: teamId,
        fromDate: fromDate,
        toDate: toDate,
      ),
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return OutcomeAnalyticsData.fromJson(data);
  }

  Future<List<TeamOption>> fetchTeams() async {
    try {
      final response = await _apiClient.get('/teams');
      final raw = response['data'] as List<dynamic>? ?? const [];
      return raw
          .whereType<Map<String, dynamic>>()
          .map(TeamOption.fromJson)
          .toList();
    } on ApiException {
      // Agents without teams.manage permission simply won't see team dropdown options
      return const [];
    }
  }

  Future<Map<String, dynamic>> fetchCallingSettings() async {
    final response = await _apiClient.get('/calling/settings');
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }

  Future<Map<String, dynamic>> updateCallingSettings(
    Map<String, dynamic> patch,
  ) async {
    final response = await _apiClient.patch('/calling/settings', body: patch);
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }

  Future<List<Map<String, dynamic>>> fetchEmployeeCallingSettings({
    int page = 1,
    int limit = 50,
  }) async {
    final response = await _apiClient.get(
      '/calling/settings/employees',
      queryParameters: {
        'page': page.toString(),
        'limit': limit.toString(),
      },
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final raw = data['employees'] as List<dynamic>? ?? const [];
    return raw.whereType<Map<String, dynamic>>().toList();
  }

  Future<Map<String, dynamic>> updateEmployeeCallingSettings(
    String employeeId,
    Map<String, dynamic> patch,
  ) async {
    final response = await _apiClient.patch(
      '/calling/settings/employees/$employeeId',
      body: patch,
    );
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }

  Future<PaginatedLeadActivities> fetchLeadActivities(
    String leadId, {
    String type = 'ALL',
    int page = 1,
    int limit = 15,
  }) async {
    final response = await _apiClient.get(
      '/leads/$leadId/activities',
      queryParameters: {
        'type': type,
        'page': page.toString(),
        'limit': limit.toString(),
        'sortOrder': 'desc',
      },
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final raw = data['activities'] as List<dynamic>? ?? const [];
    final pagination =
        data['pagination'] as Map<String, dynamic>? ?? <String, dynamic>{};

    return PaginatedLeadActivities(
      activities: raw
          .whereType<Map<String, dynamic>>()
          .map(LeadActivityItem.fromJson)
          .toList(),
      page: pagination['page'] as int? ?? page,
      limit: pagination['limit'] as int? ?? limit,
      totalRecords: pagination['totalRecords'] as int? ?? raw.length,
      totalPages: pagination['totalPages'] as int? ?? 1,
    );
  }

  Future<PaginatedLeads> fetchLeadsPage({
    String? search,
    String? status,
    String? source,
    String? assignedToId,
    int page = 1,
    int limit = 15,
  }) async {
    final query = <String, String>{
      'page': page.toString(),
      'limit': limit.toString(),
    };
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }
    if (status != null && status.isNotEmpty) query['status'] = status;
    if (source != null && source.isNotEmpty) query['source'] = source;
    if (assignedToId != null && assignedToId.isNotEmpty) {
      query['assignedToId'] = assignedToId;
    }

    final response = await _apiClient.get('/leads', queryParameters: query);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final rawLeads = data['leads'] as List<dynamic>? ?? const [];
    final pagination =
        data['pagination'] as Map<String, dynamic>? ?? <String, dynamic>{};

    return PaginatedLeads(
      leads: rawLeads
          .whereType<Map<String, dynamic>>()
          .map(LeadSummary.fromJson)
          .toList(),
      page: (pagination['page'] as num?)?.toInt() ?? page,
      limit: (pagination['limit'] as num?)?.toInt() ?? limit,
      total: (pagination['total'] as num?)?.toInt() ?? rawLeads.length,
      totalPages: (pagination['totalPages'] as num?)?.toInt() ?? 1,
    );
  }

  Future<LeadSummary> createLead(Map<String, dynamic> payload) async {
    final response = await _apiClient.post('/leads', body: payload);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return LeadSummary.fromJson(data);
  }

  Future<LeadSummary> updateLead(
    String leadId,
    Map<String, dynamic> patch,
  ) async {
    final response = await _apiClient.patch('/leads/$leadId', body: patch);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return LeadSummary.fromJson(data);
  }

  Future<LeadSummary> assignLead(String leadId, String employeeId) async {
    final response = await _apiClient.post(
      '/leads/$leadId/assign',
      body: {'employeeId': employeeId},
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return LeadSummary.fromJson(data);
  }

  Future<List<Map<String, dynamic>>> fetchEmployees() async {
    final response = await _apiClient.get(
      '/users',
      queryParameters: {'limit': '100', 'status': 'ACTIVE'},
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final raw = data['employees'] as List<dynamic>? ?? const [];
    return raw.whereType<Map<String, dynamic>>().toList();
  }

  Future<Map<String, dynamic>> fetchDashboardStats() async {
    final response = await _apiClient.get('/dashboard');
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }

  Future<Map<String, dynamic>> fetchFollowUps({
    String? status,
    String? leadId,
    int page = 1,
    int limit = 30,
  }) async {
    final query = <String, String>{
      'page': page.toString(),
      'limit': limit.toString(),
    };
    if (status != null && status.isNotEmpty) query['status'] = status;
    if (leadId != null && leadId.isNotEmpty) query['leadId'] = leadId;
    final response = await _apiClient.get('/followups', queryParameters: query);
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }

  Future<List<Map<String, dynamic>>> fetchOverdueFollowUps() async {
    final response = await _apiClient.get('/followups/overdue');
    final raw = response['data'] as List<dynamic>? ?? const [];
    return raw.whereType<Map<String, dynamic>>().toList();
  }

  Future<Map<String, dynamic>> createFollowUp(
    Map<String, dynamic> payload,
  ) async {
    final response = await _apiClient.post('/followups', body: payload);
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }

  Future<Map<String, dynamic>> completeFollowUp(
    String id, {
    String? outcome,
  }) async {
    final response = await _apiClient.patch(
      '/followups/$id/complete',
      body: {if (outcome != null && outcome.isNotEmpty) 'outcome': outcome},
    );
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }

  Future<Map<String, dynamic>> cancelFollowUp(String id) async {
    final response = await _apiClient.patch('/followups/$id/cancel');
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }

  Future<Map<String, dynamic>> rescheduleFollowUp(
    String id, {
    required DateTime dueAt,
    String? title,
  }) async {
    final response = await _apiClient.patch(
      '/followups/$id',
      body: {
        'dueAt': dueAt.toUtc().toIso8601String(),
        if (title != null && title.trim().isNotEmpty) 'title': title.trim(),
      },
    );
    return response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
  }
}
