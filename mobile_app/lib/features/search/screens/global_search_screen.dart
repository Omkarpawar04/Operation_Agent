import 'dart:async';

import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../../../core/services/pending_call_store.dart';
import '../../../core/services/sim_call_service.dart';
import '../../calling/models/call_models.dart';
import '../../calling/screens/lead_detail_screen.dart';
import '../../calling/services/calling_api_service.dart';

class GlobalSearchScreen extends StatefulWidget {
  const GlobalSearchScreen({
    super.key,
    required this.apiClient,
    required this.callingApi,
    required this.simCallService,
    required this.pendingCallStore,
    required this.onCallInitiated,
  });

  final ApiClient apiClient;
  final CallingApiService callingApi;
  final SimCallService simCallService;
  final PendingCallStore pendingCallStore;
  final Future<void> Function(LeadSummary lead) onCallInitiated;

  @override
  State<GlobalSearchScreen> createState() => _GlobalSearchScreenState();
}

class _GlobalSearchScreenState extends State<GlobalSearchScreen> {
  final TextEditingController _controller = TextEditingController();
  Timer? _debounce;
  int _requestSeq = 0;
  bool _loading = false;
  String? _error;
  Map<String, dynamic>? _results;

  @override
  void dispose() {
    _debounce?.cancel();
    _controller.dispose();
    super.dispose();
  }

  void _onQueryChanged(String value) {
    _debounce?.cancel();
    final trimmed = value.trim();
    if (trimmed.isEmpty) {
      setState(() {
        _results = null;
        _loading = false;
        _error = null;
      });
      return;
    }

    _debounce = Timer(const Duration(milliseconds: 300), () {
      _executeSearch(trimmed);
    });
  }

  Future<void> _executeSearch(String query) async {
    final seq = ++_requestSeq;
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final res = await widget.apiClient.get(
        '/search',
        queryParameters: {'q': query, 'page': '1', 'limit': '10'},
      );
      if (!mounted || seq != _requestSeq) return;
      final data = res['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
      setState(() {
        _results =
            data['results'] as Map<String, dynamic>? ?? <String, dynamic>{};
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted || seq != _requestSeq) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  void _openLead(Map<String, dynamic> leadJson) {
    final lead = LeadSummary.fromJson(leadJson);
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => LeadDetailScreen(
          lead: lead,
          apiClient: widget.apiClient,
          callingApi: widget.callingApi,
          simCallService: widget.simCallService,
          pendingCallStore: widget.pendingCallStore,
          onCallInitiated: widget.onCallInitiated,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    const categories = [
      MapEntry('leads', 'Leads'),
      MapEntry('employees', 'Employees'),
      MapEntry('companies', 'Companies'),
      MapEntry('followups', 'Follow-ups'),
      MapEntry('calls', 'Calls'),
      MapEntry('teams', 'Teams'),
    ];

    final hasResults = _results != null &&
        categories.any(
          (c) => ((_results![c.key] as List<dynamic>?) ?? const []).isNotEmpty,
        );

    return Scaffold(
      appBar: AppBar(
        title: TextField(
          controller: _controller,
          autofocus: true,
          decoration: const InputDecoration(
            hintText: 'Search leads, phones, emails, calls...',
            border: InputBorder.none,
          ),
          onChanged: _onQueryChanged,
        ),
        actions: [
          if (_controller.text.isNotEmpty)
            IconButton(
              icon: const Icon(Icons.clear),
              onPressed: () {
                _controller.clear();
                _onQueryChanged('');
              },
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!))
              : _results == null
                  ? const Center(
                      child: Text(
                        'Search across leads, employees, companies, follow-ups, calls, and teams.',
                        textAlign: TextAlign.center,
                      ),
                    )
                  : !hasResults
                      ? const Center(
                          child: Text('No matching CRM records found.'))
                      : ListView(
                          padding: const EdgeInsets.all(12),
                          children: categories.expand((cat) {
                            final raw =
                                (_results![cat.key] as List<dynamic>?) ??
                                    const [];
                            if (raw.isEmpty) return const <Widget>[];
                            return [
                              Padding(
                                padding:
                                    const EdgeInsets.symmetric(vertical: 6),
                                child: Text(
                                  '${cat.value} (${raw.length})',
                                  style: Theme.of(context)
                                      .textTheme
                                      .titleSmall
                                      ?.copyWith(
                                        color: Theme.of(context)
                                            .colorScheme
                                            .primary,
                                        fontWeight: FontWeight.w700,
                                      ),
                                ),
                              ),
                              ...raw
                                  .whereType<Map<String, dynamic>>()
                                  .map((item) {
                                final title = item['displayName'] as String? ??
                                    item['name'] as String? ??
                                    'Record';
                                final subtitle = item['subtitle'] as String? ??
                                    (item['leadCount'] != null
                                        ? '${item['leadCount']} lead(s)'
                                        : '');
                                return Card(
                                  child: ListTile(
                                    title: Text(title),
                                    subtitle: subtitle.isNotEmpty
                                        ? Text(subtitle)
                                        : null,
                                    onTap: () {
                                      if (cat.key == 'leads') {
                                        _openLead(item);
                                      } else if (item['lead']
                                          is Map<String, dynamic>) {
                                        _openLead(
                                          item['lead'] as Map<String, dynamic>,
                                        );
                                      }
                                    },
                                  ),
                                );
                              }),
                            ];
                          }).toList(),
                        ),
    );
  }
}
