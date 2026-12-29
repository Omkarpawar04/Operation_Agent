class CallingSummaryStats {
  const CallingSummaryStats({
    required this.totalCallAttempts,
    required this.completedCalls,
    required this.answeredCalls,
    required this.missedOrUnansweredCalls,
    required this.failedCalls,
    required this.cancelledCalls,
    required this.totalConnectedDurationSeconds,
    required this.averageConnectedDurationSeconds,
    required this.callsWithConnectedDuration,
    required this.followUpsRequired,
    required this.followUpsCreated,
    required this.interestedOutcomes,
    required this.convertedLeads,
    required this.uniqueLeadsContacted,
  });

  final int totalCallAttempts;
  final int completedCalls;
  final int answeredCalls;
  final int missedOrUnansweredCalls;
  final int failedCalls;
  final int cancelledCalls;
  final int totalConnectedDurationSeconds;
  final int averageConnectedDurationSeconds;
  final int callsWithConnectedDuration;
  final int followUpsRequired;
  final int followUpsCreated;
  final int interestedOutcomes;
  final int convertedLeads;
  final int uniqueLeadsContacted;

  factory CallingSummaryStats.fromJson(Map<String, dynamic> json) {
    return CallingSummaryStats(
      totalCallAttempts: (json['totalCallAttempts'] as num?)?.toInt() ?? 0,
      completedCalls: (json['completedCalls'] as num?)?.toInt() ?? 0,
      answeredCalls: (json['answeredCalls'] as num?)?.toInt() ?? 0,
      missedOrUnansweredCalls:
          (json['missedOrUnansweredCalls'] as num?)?.toInt() ?? 0,
      failedCalls: (json['failedCalls'] as num?)?.toInt() ?? 0,
      cancelledCalls: (json['cancelledCalls'] as num?)?.toInt() ?? 0,
      totalConnectedDurationSeconds:
          (json['totalConnectedDurationSeconds'] as num?)?.toInt() ?? 0,
      averageConnectedDurationSeconds:
          (json['averageConnectedDurationSeconds'] as num?)?.toInt() ?? 0,
      callsWithConnectedDuration:
          (json['callsWithConnectedDuration'] as num?)?.toInt() ?? 0,
      followUpsRequired: (json['followUpsRequired'] as num?)?.toInt() ?? 0,
      followUpsCreated: (json['followUpsCreated'] as num?)?.toInt() ?? 0,
      interestedOutcomes: (json['interestedOutcomes'] as num?)?.toInt() ?? 0,
      convertedLeads: (json['convertedLeads'] as num?)?.toInt() ?? 0,
      uniqueLeadsContacted:
          (json['uniqueLeadsContacted'] as num?)?.toInt() ?? 0,
    );
  }
}

class TeamOption {
  const TeamOption({required this.id, required this.name});

  final String id;
  final String name;

  factory TeamOption.fromJson(Map<String, dynamic> json) {
    return TeamOption(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? '',
    );
  }
}

class EmployeePerformanceRow {
  const EmployeePerformanceRow({
    required this.employeeId,
    required this.employeeName,
    required this.email,
    required this.teams,
    required this.totalCallAttempts,
    required this.completedCalls,
    required this.connectedCalls,
    required this.totalConnectedDurationSeconds,
    required this.averageConnectedDurationSeconds,
    required this.followUpsCreated,
    required this.interestedOutcomes,
    required this.convertedLeads,
    this.lastCallingActivity,
  });

  final String employeeId;
  final String employeeName;
  final String email;
  final List<TeamOption> teams;
  final int totalCallAttempts;
  final int completedCalls;
  final int connectedCalls;
  final int totalConnectedDurationSeconds;
  final int averageConnectedDurationSeconds;
  final int followUpsCreated;
  final int interestedOutcomes;
  final int convertedLeads;
  final DateTime? lastCallingActivity;

  String get teamNamesLabel =>
      teams.isEmpty ? '—' : teams.map((t) => t.name).join(', ');

  factory EmployeePerformanceRow.fromJson(Map<String, dynamic> json) {
    final rawTeams = json['teams'] as List<dynamic>? ?? const [];
    return EmployeePerformanceRow(
      employeeId: json['employeeId'] as String? ?? '',
      employeeName: json['employeeName'] as String? ?? '',
      email: json['email'] as String? ?? '',
      teams: rawTeams
          .whereType<Map<String, dynamic>>()
          .map(TeamOption.fromJson)
          .toList(),
      totalCallAttempts: (json['totalCallAttempts'] as num?)?.toInt() ?? 0,
      completedCalls: (json['completedCalls'] as num?)?.toInt() ?? 0,
      connectedCalls: (json['connectedCalls'] as num?)?.toInt() ?? 0,
      totalConnectedDurationSeconds:
          (json['totalConnectedDurationSeconds'] as num?)?.toInt() ?? 0,
      averageConnectedDurationSeconds:
          (json['averageConnectedDurationSeconds'] as num?)?.toInt() ?? 0,
      followUpsCreated: (json['followUpsCreated'] as num?)?.toInt() ?? 0,
      interestedOutcomes: (json['interestedOutcomes'] as num?)?.toInt() ?? 0,
      convertedLeads: (json['convertedLeads'] as num?)?.toInt() ?? 0,
      lastCallingActivity: json['lastCallingActivity'] != null
          ? DateTime.tryParse(json['lastCallingActivity'] as String)
          : null,
    );
  }
}

class PaginatedEmployeeStats {
  const PaginatedEmployeeStats({
    required this.employees,
    required this.page,
    required this.totalPages,
    required this.totalRecords,
  });

  final List<EmployeePerformanceRow> employees;
  final int page;
  final int totalPages;
  final int totalRecords;
}

class CallingTrendPoint {
  const CallingTrendPoint({
    required this.period,
    required this.totalCallAttempts,
    required this.completedCalls,
    required this.answeredCalls,
    required this.connectedDurationSeconds,
    required this.followUpsCreated,
  });

  final String period;
  final int totalCallAttempts;
  final int completedCalls;
  final int answeredCalls;
  final int connectedDurationSeconds;
  final int followUpsCreated;

  factory CallingTrendPoint.fromJson(Map<String, dynamic> json) {
    return CallingTrendPoint(
      period: json['period'] as String? ?? '',
      totalCallAttempts: (json['totalCallAttempts'] as num?)?.toInt() ?? 0,
      completedCalls: (json['completedCalls'] as num?)?.toInt() ?? 0,
      answeredCalls: (json['answeredCalls'] as num?)?.toInt() ?? 0,
      connectedDurationSeconds:
          (json['connectedDurationSeconds'] as num?)?.toInt() ?? 0,
      followUpsCreated: (json['followUpsCreated'] as num?)?.toInt() ?? 0,
    );
  }
}

class OutcomeBreakdownItem {
  const OutcomeBreakdownItem({
    required this.outcome,
    required this.count,
    required this.percentage,
  });

  final String outcome;
  final int count;
  final double percentage;

  String get label {
    switch (outcome) {
      case 'INTERESTED':
        return 'Interested';
      case 'NOT_INTERESTED':
        return 'Not Interested';
      case 'FOLLOW_UP_REQUIRED':
        return 'Follow-up Required';
      case 'NO_ANSWER':
        return 'No Answer';
      case 'WRONG_NUMBER':
        return 'Wrong Number';
      case 'CONVERTED':
        return 'Converted';
      default:
        return 'Other';
    }
  }

  factory OutcomeBreakdownItem.fromJson(Map<String, dynamic> json) {
    return OutcomeBreakdownItem(
      outcome: json['outcome'] as String? ?? 'OTHER',
      count: (json['count'] as num?)?.toInt() ?? 0,
      percentage: (json['percentage'] as num?)?.toDouble() ?? 0,
    );
  }
}

class OutcomeAnalyticsData {
  const OutcomeAnalyticsData({
    required this.totalWithOutcome,
    required this.callsWithoutOutcome,
    required this.outcomes,
  });

  final int totalWithOutcome;
  final int callsWithoutOutcome;
  final List<OutcomeBreakdownItem> outcomes;

  factory OutcomeAnalyticsData.fromJson(Map<String, dynamic> json) {
    final raw = json['outcomes'] as List<dynamic>? ?? const [];
    return OutcomeAnalyticsData(
      totalWithOutcome: (json['totalWithOutcome'] as num?)?.toInt() ?? 0,
      callsWithoutOutcome: (json['callsWithoutOutcome'] as num?)?.toInt() ?? 0,
      outcomes: raw
          .whereType<Map<String, dynamic>>()
          .map(OutcomeBreakdownItem.fromJson)
          .toList(),
    );
  }
}
