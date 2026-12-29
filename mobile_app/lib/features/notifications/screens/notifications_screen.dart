import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../../../core/services/pending_call_store.dart';
import '../../../core/services/sim_call_service.dart';
import '../../calling/models/call_models.dart';
import '../../calling/screens/lead_detail_screen.dart';
import '../../calling/services/calling_api_service.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({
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
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  List<Map<String, dynamic>> _items = const [];
  int _unreadCount = 0;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadNotifications();
  }

  Future<void> _loadNotifications() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.apiClient.get(
        '/notifications',
        queryParameters: {'limit': '30'},
      );
      final data = res['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
      final raw = data['notifications'] as List<dynamic>? ?? const [];
      if (!mounted) return;
      setState(() {
        _items = raw.whereType<Map<String, dynamic>>().toList();
        _unreadCount = data['unreadCount'] as int? ?? 0;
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

  Future<void> _markRead(String id) async {
    try {
      await widget.apiClient.patch('/notifications/$id/read');
      await _loadNotifications();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  Future<void> _markAllRead() async {
    try {
      await widget.apiClient.patch('/notifications/read-all');
      await _loadNotifications();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  Future<void> _dismiss(String id) async {
    try {
      await widget.apiClient.delete('/notifications/$id');
      await _loadNotifications();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  void _openLeadIfLinked(Map<String, dynamic> item) {
    final leadJson = item['lead'] as Map<String, dynamic>?;
    if (leadJson == null) return;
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
    return Scaffold(
      appBar: AppBar(
        title: Text(
          _unreadCount > 0 ? 'Notifications ($_unreadCount)' : 'Notifications',
        ),
        actions: [
          if (_unreadCount > 0)
            IconButton(
              onPressed: _markAllRead,
              tooltip: 'Mark all as read',
              icon: const Icon(Icons.done_all),
            ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadNotifications,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? Center(child: Text(_error!))
                : _items.isEmpty
                    ? ListView(
                        children: const [
                          Padding(
                            padding: EdgeInsets.all(32),
                            child: Center(
                              child: Text('No notifications yet.'),
                            ),
                          ),
                        ],
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.all(12),
                        itemCount: _items.length,
                        itemBuilder: (context, index) {
                          final item = _items[index];
                          final isRead = item['isRead'] as bool? ?? false;
                          final id = item['id'] as String? ?? '';
                          final type = item['type'] as String? ?? '';
                          final title = item['title'] as String? ?? '';
                          final message = item['message'] as String? ?? '';
                          final createdAt = (item['createdAt'] as String? ?? '')
                              .replaceFirst('T', ' ')
                              .split('.')
                              .first;

                          return Card(
                            color: isRead
                                ? null
                                : Theme.of(context)
                                    .colorScheme
                                    .primaryContainer
                                    .withValues(alpha: 0.35),
                            child: ListTile(
                              leading: Icon(
                                isRead
                                    ? Icons.notifications_none
                                    : Icons.notifications_active,
                                color: Theme.of(context).colorScheme.primary,
                              ),
                              title: Text(
                                title,
                                style: TextStyle(
                                  fontWeight: isRead
                                      ? FontWeight.w500
                                      : FontWeight.w700,
                                ),
                              ),
                              subtitle: Text(
                                '$type · $message\n$createdAt',
                              ),
                              isThreeLine: true,
                              onTap: () {
                                if (!isRead && id.isNotEmpty) {
                                  _markRead(id);
                                }
                                _openLeadIfLinked(item);
                              },
                              trailing: IconButton(
                                icon: const Icon(Icons.close, size: 18),
                                tooltip: 'Dismiss',
                                onPressed:
                                    id.isEmpty ? null : () => _dismiss(id),
                              ),
                            ),
                          );
                        },
                      ),
      ),
    );
  }
}
