import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../models/whatsapp_chat_models.dart';
import '../services/whatsapp_api_service.dart';
import 'whatsapp_chat_screen.dart';

class WhatsAppConversationsScreen extends StatefulWidget {
  const WhatsAppConversationsScreen({
    super.key,
    required this.whatsappApi,
    this.userRole = 'AGENT',
  });

  final WhatsAppApiService whatsappApi;
  final String userRole;

  @override
  State<WhatsAppConversationsScreen> createState() =>
      _WhatsAppConversationsScreenState();
}

class _WhatsAppConversationsScreenState
    extends State<WhatsAppConversationsScreen> {
  final _searchController = TextEditingController();
  List<WhatsAppConversationModel> _conversations = const [];
  bool _loading = true;
  bool _unreadOnly = false;
  late String _scope;
  String? _statusFilter;
  String? _error;

  bool get _canViewTeamOrUnassigned =>
      widget.userRole == 'ADMIN' ||
      widget.userRole == 'MANAGER' ||
      widget.userRole == 'TEAM_LEADER';

  @override
  void initState() {
    super.initState();
    _scope = (widget.userRole == 'ADMIN' || widget.userRole == 'MANAGER')
        ? 'all'
        : widget.userRole == 'TEAM_LEADER'
            ? 'team'
            : 'mine';
    _loadConversations();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadConversations() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final list = await widget.whatsappApi.fetchConversations(
        scope: _scope,
        search: _searchController.text,
        unreadOnly: _unreadOnly,
        status: _statusFilter,
      );
      if (!mounted) return;
      setState(() {
        _conversations = list;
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

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: Column(
            children: [
              TextField(
                controller: _searchController,
                decoration: InputDecoration(
                  hintText: 'Search name or phone...',
                  prefixIcon: const Icon(Icons.search),
                  suffixIcon: _searchController.text.isNotEmpty
                      ? IconButton(
                          icon: const Icon(Icons.clear),
                          onPressed: () {
                            _searchController.clear();
                            _loadConversations();
                          },
                        )
                      : null,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
                onSubmitted: (_) => _loadConversations(),
              ),
              const SizedBox(height: 6),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    ...[
                      ('mine', 'My'),
                      if (_canViewTeamOrUnassigned)
                        ('unassigned', 'Unassigned'),
                      if (_canViewTeamOrUnassigned) ('team', 'Team'),
                      if (widget.userRole == 'ADMIN' ||
                          widget.userRole == 'MANAGER')
                        ('all', 'All'),
                    ].map(
                      (item) => Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(item.$2),
                          selected: _scope == item.$1,
                          onSelected: (_) {
                            setState(() => _scope = item.$1);
                            _loadConversations();
                          },
                        ),
                      ),
                    ),
                    FilterChip(
                      label: const Text('Unread'),
                      selected: _unreadOnly,
                      onSelected: (v) {
                        setState(() => _unreadOnly = v);
                        _loadConversations();
                      },
                    ),
                    const SizedBox(width: 6),
                    ...const ['OPEN', 'PENDING', 'RESOLVED', 'CLOSED'].map(
                      (status) => Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(status),
                          selected: _statusFilter == status,
                          onSelected: (selected) {
                            setState(
                              () => _statusFilter = selected ? status : null,
                            );
                            _loadConversations();
                          },
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(_error!),
                      ),
                    )
                  : _conversations.isEmpty
                      ? const Center(
                          child: Padding(
                            padding: EdgeInsets.all(24),
                            child: Text('No WhatsApp conversations found.'),
                          ),
                        )
                      : RefreshIndicator(
                          onRefresh: _loadConversations,
                          child: ListView.builder(
                            itemCount: _conversations.length,
                            itemBuilder: (_, index) {
                              final conv = _conversations[index];
                              final timestamp = conv.lastMessageAt
                                  ?.toLocal()
                                  .toString()
                                  .substring(0, 16);

                              return ListTile(
                                leading: const CircleAvatar(
                                  child: Icon(Icons.chat_outlined),
                                ),
                                title: Text(conv.displayTitle),
                                subtitle: Text(
                                  [
                                    conv.displayPhone ?? '',
                                    if (conv.lastMessagePreview != null &&
                                        conv.lastMessagePreview!.isNotEmpty)
                                      conv.lastMessagePreview!,
                                    conv.status,
                                  ].where((s) => s.isNotEmpty).join(' · '),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                trailing: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    if (timestamp != null)
                                      Text(
                                        timestamp,
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall,
                                      ),
                                    if (conv.unreadCount > 0) ...[
                                      const SizedBox(height: 4),
                                      Badge(label: Text('${conv.unreadCount}')),
                                    ],
                                  ],
                                ),
                                onTap: () async {
                                  await Navigator.of(context).push(
                                    MaterialPageRoute<void>(
                                      builder: (_) => WhatsAppChatScreen(
                                        conversation: conv,
                                        whatsappApi: widget.whatsappApi,
                                      ),
                                    ),
                                  );
                                  if (mounted) {
                                    await _loadConversations();
                                  }
                                },
                              );
                            },
                          ),
                        ),
        ),
      ],
    );
  }
}
