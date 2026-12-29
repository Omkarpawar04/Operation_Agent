import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../models/analytics_models.dart';
import '../models/call_models.dart';
import '../services/calling_api_service.dart';

enum _DatePreset { today, yesterday, last7Days, last30Days, custom }

class CallingAnalyticsScreen extends StatefulWidget {
  const CallingAnalyticsScreen({
    super.key,
    required this.session,
    required this.callingApi,
  });

  final AuthSession session;
  final CallingApiService callingApi;

  @override
  State<CallingAnalyticsScreen> createState() => _CallingAnalyticsScreenState();
}

class _CallingAnalyticsScreenState extends State<CallingAnalyticsScreen> {
  _DatePreset _preset = _DatePreset.last7Days;
  DateTimeRange? _customRange;
  String _trendInterval = 'daily';
  String? _selectedTeamId;
  String? _selectedEmployeeId;

  bool _loading = true;
  String? _error;

  CallingSummaryStats? _summary;
  List<EmployeePerformanceRow> _employees = const [];
  List<EmployeePerformanceRow> _employeeOptions = const [];
  List<CallingTrendPoint> _trends = const [];
  OutcomeAnalyticsData? _outcomes;
  List<TeamOption> _teams = const [];

  bool get _canFilterTeamsOrEmployees =>
      widget.session.role == 'ADMIN' ||
      widget.session.role == 'MANAGER' ||
      widget.session.role == 'TEAM_LEADER';

  @override
  void initState() {
    super.initState();
    _loadInitialData();
  }

  Future<void> _loadInitialData() async {
    if (_canFilterTeamsOrEmployees) {
      final teams = await widget.callingApi.fetchTeams();
      if (mounted) setState(() => _teams = teams);
    }
    await _refreshAnalytics();
  }

  String _formatDate(DateTime dt) {
    final y = dt.year.toString().padLeft(4, '0');
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  (String?, String?) _resolveDateBounds() {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);

    switch (_preset) {
      case _DatePreset.today:
        final d = _formatDate(today);
        return (d, d);
      case _DatePreset.yesterday:
        final y = today.subtract(const Duration(days: 1));
        final d = _formatDate(y);
        return (d, d);
      case _DatePreset.last7Days:
        return (
          _formatDate(today.subtract(const Duration(days: 6))),
          _formatDate(today),
        );
      case _DatePreset.last30Days:
        return (
          _formatDate(today.subtract(const Duration(days: 29))),
          _formatDate(today),
        );
      case _DatePreset.custom:
        if (_customRange == null) return (null, null);
        return (
          _formatDate(_customRange!.start),
          _formatDate(_customRange!.end),
        );
    }
  }

  Future<void> _refreshAnalytics() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    final (fromDate, toDate) = _resolveDateBounds();

    try {
      final results = await Future.wait([
        widget.callingApi.fetchCallingStatistics(
          employeeId: _selectedEmployeeId,
          teamId: _selectedTeamId,
          fromDate: fromDate,
          toDate: toDate,
        ),
        widget.callingApi.fetchEmployeeStatistics(
          employeeId: _selectedEmployeeId,
          teamId: _selectedTeamId,
          fromDate: fromDate,
          toDate: toDate,
          limit: 50,
        ),
        widget.callingApi.fetchCallingTrends(
          interval: _trendInterval,
          employeeId: _selectedEmployeeId,
          teamId: _selectedTeamId,
          fromDate: fromDate,
          toDate: toDate,
        ),
        widget.callingApi.fetchOutcomeAnalytics(
          employeeId: _selectedEmployeeId,
          teamId: _selectedTeamId,
          fromDate: fromDate,
          toDate: toDate,
        ),
      ]);

      if (!mounted) return;
      final empResult = results[1] as PaginatedEmployeeStats;
      setState(() {
        _summary = results[0] as CallingSummaryStats;
        _employees = empResult.employees;
        if (_selectedEmployeeId == null) {
          _employeeOptions = empResult.employees;
        }
        _trends = results[2] as List<CallingTrendPoint>;
        _outcomes = results[3] as OutcomeAnalyticsData;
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

  Future<void> _pickCustomRange() async {
    final picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(2024),
      lastDate: DateTime.now().add(const Duration(days: 1)),
      initialDateRange: _customRange,
    );
    if (picked == null || !mounted) return;
    setState(() {
      _preset = _DatePreset.custom;
      _customRange = picked;
    });
    await _refreshAnalytics();
  }

  String _formatDuration(int seconds) {
    if (seconds <= 0) return '—';
    if (seconds < 60) return '${seconds}s';
    final minutes = seconds ~/ 60;
    final rem = seconds % 60;
    return '${minutes}m ${rem}s';
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _refreshAnalytics,
      child: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          _buildFilters(),
          const SizedBox(height: 12),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(40),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_error != null)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  _error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            )
          else ...[
            _buildSummaryGrid(),
            const SizedBox(height: 12),
            _buildTrendsCard(),
            const SizedBox(height: 12),
            _buildOutcomeCard(),
            const SizedBox(height: 12),
            _buildEmployeeComparisonCard(),
            const SizedBox(height: 12),
            _buildEmployeeTableCard(),
          ],
        ],
      ),
    );
  }

  Widget _buildFilters() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              _presetChip('Today', _DatePreset.today),
              _presetChip('Yesterday', _DatePreset.yesterday),
              _presetChip('Last 7 Days', _DatePreset.last7Days),
              _presetChip('Last 30 Days', _DatePreset.last30Days),
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ActionChip(
                  avatar: const Icon(Icons.date_range, size: 16),
                  label: Text(
                    _preset == _DatePreset.custom && _customRange != null
                        ? '${_formatDate(_customRange!.start)} – ${_formatDate(_customRange!.end)}'
                        : 'Custom',
                  ),
                  onPressed: _pickCustomRange,
                ),
              ),
            ],
          ),
        ),
        if (_canFilterTeamsOrEmployees) ...[
          const SizedBox(height: 8),
          Row(
            children: [
              if (_teams.isNotEmpty)
                Expanded(
                  child: DropdownButtonFormField<String?>(
                    initialValue: _selectedTeamId,
                    decoration: const InputDecoration(
                      labelText: 'Team',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                    items: [
                      const DropdownMenuItem<String?>(
                        value: null,
                        child: Text('All Teams'),
                      ),
                      ..._teams.map(
                        (t) => DropdownMenuItem<String?>(
                          value: t.id,
                          child: Text(t.name),
                        ),
                      ),
                    ],
                    onChanged: (value) {
                      setState(() {
                        _selectedTeamId = value;
                        _selectedEmployeeId = null;
                      });
                      _refreshAnalytics();
                    },
                  ),
                ),
              if (_teams.isNotEmpty && _employeeOptions.isNotEmpty)
                const SizedBox(width: 8),
              if (_employeeOptions.isNotEmpty)
                Expanded(
                  child: DropdownButtonFormField<String?>(
                    initialValue: _selectedEmployeeId,
                    decoration: const InputDecoration(
                      labelText: 'Employee',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                    items: [
                      const DropdownMenuItem<String?>(
                        value: null,
                        child: Text('All Employees'),
                      ),
                      ..._employeeOptions.map(
                        (e) => DropdownMenuItem<String?>(
                          value: e.employeeId,
                          child: Text(e.employeeName),
                        ),
                      ),
                    ],
                    onChanged: (value) {
                      setState(() => _selectedEmployeeId = value);
                      _refreshAnalytics();
                    },
                  ),
                ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _presetChip(String label, _DatePreset preset) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: _preset == preset,
        onSelected: (_) {
          setState(() => _preset = preset);
          _refreshAnalytics();
        },
      ),
    );
  }

  Widget _buildSummaryGrid() {
    final s = _summary;
    if (s == null) return const SizedBox.shrink();

    final cards = [
      ('Total Calls', s.totalCallAttempts.toString(), Icons.call),
      ('Completed', s.completedCalls.toString(), Icons.check_circle_outline),
      (
        'Avg Duration',
        _formatDuration(s.averageConnectedDurationSeconds),
        Icons.timer_outlined,
      ),
      (
        'Follow-ups Req.',
        s.followUpsRequired.toString(),
        Icons.event_note_outlined,
      ),
    ];

    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 8,
      crossAxisSpacing: 8,
      childAspectRatio: 1.9,
      children: cards
          .map(
            (item) => Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Row(
                      children: [
                        Icon(item.$3, size: 16),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            item.$1,
                            style: Theme.of(context).textTheme.bodySmall,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      item.$2,
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ],
                ),
              ),
            ),
          )
          .toList(),
    );
  }

  Widget _buildTrendsCard() {
    final maxCalls = _trends.fold<int>(
      0,
      (max, p) => p.totalCallAttempts > max ? p.totalCallAttempts : max,
    );

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Calling Trends',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'daily', label: Text('D')),
                    ButtonSegment(value: 'weekly', label: Text('W')),
                    ButtonSegment(value: 'monthly', label: Text('M')),
                  ],
                  selected: {_trendInterval},
                  onSelectionChanged: (sel) {
                    setState(() => _trendInterval = sel.first);
                    _refreshAnalytics();
                  },
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (_trends.isEmpty)
              const Text('No calling activity in the selected period.')
            else
              SizedBox(
                height: 150,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: _trends.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 10),
                  itemBuilder: (context, index) {
                    final point = _trends[index];
                    final factor =
                        maxCalls > 0 ? point.totalCallAttempts / maxCalls : 0.0;
                    return SizedBox(
                      width: 48,
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          Text(
                            point.totalCallAttempts.toString(),
                            style: Theme.of(context).textTheme.labelSmall,
                          ),
                          const SizedBox(height: 4),
                          Container(
                            width: 24,
                            height: (factor * 90).clamp(4, 90),
                            decoration: BoxDecoration(
                              color: Theme.of(context).colorScheme.primary,
                              borderRadius: BorderRadius.circular(4),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            point.period.length > 5
                                ? point.period.substring(5)
                                : point.period,
                            style: Theme.of(context).textTheme.labelSmall,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                      ),
                    );
                  },
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildOutcomeCard() {
    final data = _outcomes;
    if (data == null) return const SizedBox.shrink();

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Call Outcome Distribution',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 4),
            Text(
              'Based on ${data.totalWithOutcome} call(s) with recorded outcome '
              '(${data.callsWithoutOutcome} without outcome excluded).',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            ...data.outcomes.map(
              (item) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(item.label),
                        Text('${item.count} (${item.percentage}%)'),
                      ],
                    ),
                    const SizedBox(height: 4),
                    LinearProgressIndicator(
                      value: (item.percentage / 100).clamp(0.0, 1.0),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildEmployeeComparisonCard() {
    final maxCalls = _employees.fold<int>(
      0,
      (max, e) => e.totalCallAttempts > max ? e.totalCallAttempts : max,
    );

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Employee Call Comparison',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 12),
            if (_employees.isEmpty)
              const Text('No employee data available.')
            else
              ..._employees.take(8).map(
                    (emp) => Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  emp.employeeName,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              Text('${emp.totalCallAttempts} calls'),
                            ],
                          ),
                          const SizedBox(height: 4),
                          LinearProgressIndicator(
                            value: maxCalls > 0
                                ? emp.totalCallAttempts / maxCalls
                                : 0,
                          ),
                        ],
                      ),
                    ),
                  ),
          ],
        ),
      ),
    );
  }

  Widget _buildEmployeeTableCard() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Employee Performance',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            if (_employees.isEmpty)
              const Text('No employees in scope.')
            else
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  columns: const [
                    DataColumn(label: Text('Employee')),
                    DataColumn(label: Text('Team')),
                    DataColumn(label: Text('Total'), numeric: true),
                    DataColumn(label: Text('Completed'), numeric: true),
                    DataColumn(label: Text('Avg Dur.')),
                    DataColumn(label: Text('Follow-ups'), numeric: true),
                    DataColumn(label: Text('Converted'), numeric: true),
                  ],
                  rows: _employees
                      .map(
                        (e) => DataRow(
                          cells: [
                            DataCell(Text(e.employeeName)),
                            DataCell(Text(e.teamNamesLabel)),
                            DataCell(Text(e.totalCallAttempts.toString())),
                            DataCell(Text(e.completedCalls.toString())),
                            DataCell(
                              Text(_formatDuration(
                                  e.averageConnectedDurationSeconds)),
                            ),
                            DataCell(Text(e.followUpsCreated.toString())),
                            DataCell(Text(e.convertedLeads.toString())),
                          ],
                        ),
                      )
                      .toList(),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
