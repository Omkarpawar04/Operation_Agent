import 'dart:math';

import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../models/whatsapp_chat_models.dart';
import '../services/whatsapp_api_service.dart';

class WhatsAppChatScreen extends StatefulWidget {
  const WhatsAppChatScreen({
    super.key,
    required this.conversation,
    required this.whatsappApi,
  });

  final WhatsAppConversationModel conversation;
  final WhatsAppApiService whatsappApi;

  @override
  State<WhatsAppChatScreen> createState() => _WhatsAppChatScreenState();
}

class _WhatsAppChatScreenState extends State<WhatsAppChatScreen> {
  final TextEditingController _messageController = TextEditingController();
  final ScrollController _scrollController = ScrollController();

  List<WhatsAppMessageModel> _messages = const [];
  bool _loading = true;
  bool _isSending = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.conversation.unreadCount > 0) {
      widget.whatsappApi
          .markConversationAsRead(widget.conversation.id)
          .catchError((_) => widget.conversation);
    }
    _loadMessages();
  }

  @override
  void dispose() {
    _messageController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  String _generateClientMessageId() {
    final rand = Random.secure().nextInt(1 << 30);
    return 'wa-${DateTime.now().microsecondsSinceEpoch}-$rand';
  }

  Future<void> _loadMessages() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final messages =
          await widget.whatsappApi.fetchMessages(widget.conversation.id);
      if (!mounted) return;
      setState(() {
        _messages = messages;
        _loading = false;
      });
      _scrollToBottom();
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.message;
        _loading = false;
      });
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.jumpTo(_scrollController.position.maxScrollExtent);
      }
    });
  }

  void _showSnack(String message, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? Theme.of(context).colorScheme.error : null,
      ),
    );
  }

  void _showCustomerDetailsSheet() {
    final conv = widget.conversation;
    final lead = conv.lead;
    showModalBottomSheet<void>(
      context: context,
      builder: (sheetCtx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              conv.displayTitle,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 6),
            if (conv.displayPhone != null) Text('Phone: ${conv.displayPhone}'),
            if (lead?.email != null && lead!.email!.isNotEmpty)
              Text('Email: ${lead.email}'),
            if (lead?.company != null && lead!.company!.isNotEmpty)
              Text('Company: ${lead.company}'),
            if (lead?.status != null) Text('Lead Status: ${lead!.status}'),
            Text('Conversation Status: ${conv.status}'),
            if (conv.assignedToName != null)
              Text('Assigned Agent: ${conv.assignedToName}'),
            if (lead == null)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  'Unlinked WhatsApp contact (not yet matched to a CRM Lead).',
                ),
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _sendText({String? retryContent, String? retryClientId}) async {
    if (_isSending) return; // Prevent double-tap duplicate sends
    final text = (retryContent ?? _messageController.text).trim();
    if (text.isEmpty) return;

    final clientId = retryClientId ?? _generateClientMessageId();

    setState(() {
      _isSending = true;
      if (retryContent == null) {
        _messageController.clear();
      }
    });

    try {
      await widget.whatsappApi.sendTextMessage(
        conversationId: widget.conversation.id,
        content: text,
        clientMessageId: clientId,
      );
      await _loadMessages();
    } on ApiException catch (error) {
      _showSnack(error.message, isError: true);
      await _loadMessages();
    } finally {
      if (mounted) setState(() => _isSending = false);
    }
  }

  Future<void> _openTemplatePicker() async {
    List<WhatsAppTemplateModel> templates;
    try {
      templates = await widget.whatsappApi.fetchApprovedTemplates(
        whatsappAccountId: widget.conversation.whatsappAccountId,
      );
    } on ApiException catch (error) {
      _showSnack(error.message, isError: true);
      return;
    }

    if (!mounted) return;

    if (templates.isEmpty) {
      _showSnack('No approved templates available for this WhatsApp account.');
      return;
    }

    final selected = await showModalBottomSheet<WhatsAppTemplateModel>(
      context: context,
      builder: (sheetContext) => ListView.builder(
        itemCount: templates.length,
        itemBuilder: (_, index) {
          final tpl = templates[index];
          return ListTile(
            title: Text('${tpl.templateName} (${tpl.language})'),
            subtitle: Text(
              tpl.bodyText.isNotEmpty ? tpl.bodyText : tpl.category,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
            onTap: () => Navigator.of(sheetContext).pop(tpl),
          );
        },
      ),
    );

    if (selected == null || !mounted) return;

    final paramCount = selected.bodyParameterCount;
    final paramControllers =
        List.generate(paramCount, (_) => TextEditingController());

    var confirmed = true;
    if (paramCount > 0) {
      confirmed = await showDialog<bool>(
            context: context,
            builder: (dialogContext) => AlertDialog(
              title: Text('Template: ${selected.templateName}'),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(selected.bodyText),
                    const SizedBox(height: 12),
                    ...List.generate(
                      paramCount,
                      (idx) => Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: TextField(
                          controller: paramControllers[idx],
                          decoration: InputDecoration(
                            labelText: 'Parameter {{${idx + 1}}}',
                            border: const OutlineInputBorder(),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(dialogContext).pop(false),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  onPressed: () => Navigator.of(dialogContext).pop(true),
                  child: const Text('Send Template'),
                ),
              ],
            ),
          ) ??
          false;
    }

    final params = paramControllers.map((c) => c.text.trim()).toList();
    for (final c in paramControllers) {
      c.dispose();
    }

    if (!confirmed || !mounted) return;

    setState(() => _isSending = true);
    try {
      await widget.whatsappApi.sendTemplateMessage(
        conversationId: widget.conversation.id,
        templateId: selected.id,
        parameters: params,
        clientMessageId: _generateClientMessageId(),
      );
      await _loadMessages();
    } on ApiException catch (error) {
      _showSnack(error.message, isError: true);
      await _loadMessages();
    } finally {
      if (mounted) setState(() => _isSending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final windowOpen = widget.conversation.isCustomerServiceWindowOpen;

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.conversation.displayTitle),
            if (widget.conversation.displayPhone != null)
              Text(
                widget.conversation.displayPhone!,
                style: Theme.of(context).textTheme.bodySmall,
              ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: _isSending ? null : _openTemplatePicker,
            tooltip: 'Send approved template',
            icon: const Icon(Icons.description_outlined),
          ),
          IconButton(
            onPressed: _showCustomerDetailsSheet,
            tooltip: 'Customer details',
            icon: const Icon(Icons.info_outline),
          ),
        ],
      ),
      body: Column(
        children: [
          if (!windowOpen)
            MaterialBanner(
              content: const Text(
                '24-hour customer-service window is closed. Use an approved template to initiate contact.',
              ),
              actions: [
                TextButton(
                  onPressed: _isSending ? null : _openTemplatePicker,
                  child: const Text('Templates'),
                ),
              ],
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
                    : _messages.isEmpty
                        ? const Center(
                            child: Text(
                              'No messages yet. Send an approved template to start.',
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: _loadMessages,
                            child: ListView.builder(
                              controller: _scrollController,
                              padding: const EdgeInsets.all(12),
                              itemCount: _messages.length,
                              itemBuilder: (_, index) =>
                                  _buildMessageBubble(_messages[index]),
                            ),
                          ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _messageController,
                      minLines: 1,
                      maxLines: 4,
                      decoration: const InputDecoration(
                        hintText: 'Type a WhatsApp message...',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(
                    onPressed: _isSending ? null : () => _sendText(),
                    tooltip: 'Send message',
                    icon: _isSending
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.send),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildMessageBubble(WhatsAppMessageModel msg) {
    final isOutbound = msg.isOutbound;
    final theme = Theme.of(context);
    final timeStr =
        (msg.sentAt ?? msg.createdAt)?.toLocal().toString().substring(11, 16);

    return Align(
      alignment: isOutbound ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(12),
        constraints: const BoxConstraints(maxWidth: 310),
        decoration: BoxDecoration(
          color: msg.isFailed
              ? theme.colorScheme.errorContainer
              : isOutbound
                  ? theme.colorScheme.primaryContainer
                  : theme.colorScheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (msg.messageType != 'TEXT')
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text(
                  msg.messageType,
                  style: theme.textTheme.labelSmall,
                ),
              ),
            Text(msg.content ?? '[${msg.messageType}]'),
            const SizedBox(height: 4),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (timeStr != null)
                  Text(timeStr, style: theme.textTheme.labelSmall),
                if (isOutbound) ...[
                  const SizedBox(width: 6),
                  Text(
                    msg.status,
                    style: theme.textTheme.labelSmall,
                  ),
                ],
              ],
            ),
            if (msg.isFailed) ...[
              const SizedBox(height: 4),
              Text(
                msg.errorMessage ?? 'Delivery failed.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.error,
                ),
              ),
              if (msg.messageType == 'TEXT' && msg.content != null)
                TextButton(
                  style: TextButton.styleFrom(padding: EdgeInsets.zero),
                  onPressed: _isSending
                      ? null
                      : () => _sendText(
                            retryContent: msg.content,
                            retryClientId: msg.clientMessageId,
                          ),
                  child: const Text('Retry'),
                ),
            ],
          ],
        ),
      ),
    );
  }
}
