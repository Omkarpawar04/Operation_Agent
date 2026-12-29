import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../../calling/models/call_models.dart';
import '../models/whatsapp_account_models.dart';
import '../services/whatsapp_api_service.dart';

class WhatsAppSettingsScreen extends StatefulWidget {
  const WhatsAppSettingsScreen({
    super.key,
    required this.session,
    required this.whatsappApi,
  });

  final AuthSession session;
  final WhatsAppApiService whatsappApi;

  @override
  State<WhatsAppSettingsScreen> createState() => _WhatsAppSettingsScreenState();
}

class _WhatsAppSettingsScreenState extends State<WhatsAppSettingsScreen> {
  List<WhatsAppAccountModel> _accounts = const [];
  bool _loading = true;
  String? _error;
  String? _verifyingAccountId;

  bool get _canManage =>
      widget.session.role == 'ADMIN' || widget.session.role == 'MANAGER';

  @override
  void initState() {
    super.initState();
    _loadAccounts();
  }

  Future<void> _loadAccounts() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final accounts = await widget.whatsappApi.fetchAccounts();
      if (!mounted) return;
      setState(() {
        _accounts = accounts;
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

  void _showSnack(String message, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? Theme.of(context).colorScheme.error : null,
      ),
    );
  }

  Future<void> _openAccountDialog({WhatsAppAccountModel? existing}) async {
    final phoneController =
        TextEditingController(text: existing?.phoneNumber ?? '');
    final phoneIdController =
        TextEditingController(text: existing?.phoneNumberId ?? '');
    final wabaIdController =
        TextEditingController(text: existing?.businessAccountId ?? '');
    final displayNameController =
        TextEditingController(text: existing?.displayName ?? '');
    // Masked credential inputs — never pre-fill saved secrets
    final accessTokenController = TextEditingController();
    final verifyTokenController = TextEditingController();

    final saved = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(
          existing == null
              ? 'Connect WhatsApp Business Account'
              : 'Edit WhatsApp Business Account',
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: phoneController,
                decoration: const InputDecoration(
                  labelText: 'Business Phone Number (e.g. +919876543210)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: phoneIdController,
                enabled: existing == null,
                decoration: const InputDecoration(
                  labelText: 'Meta Phone Number ID',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: wabaIdController,
                enabled: existing == null,
                decoration: const InputDecoration(
                  labelText: 'WhatsApp Business Account ID (WABA)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: displayNameController,
                decoration: const InputDecoration(
                  labelText: 'Display Name (optional)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: accessTokenController,
                obscureText: true,
                decoration: InputDecoration(
                  labelText: existing == null
                      ? 'Meta Cloud API Access Token'
                      : 'Replace Access Token (leave blank to keep)',
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: verifyTokenController,
                obscureText: true,
                decoration: InputDecoration(
                  labelText: existing == null
                      ? 'Webhook Verify Token'
                      : 'Replace Webhook Verify Token (leave blank to keep)',
                  border: const OutlineInputBorder(),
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
            onPressed: () async {
              try {
                if (existing == null) {
                  await widget.whatsappApi.createAccount(
                    phoneNumber: phoneController.text,
                    phoneNumberId: phoneIdController.text,
                    businessAccountId: wabaIdController.text,
                    displayName: displayNameController.text,
                    accessToken: accessTokenController.text,
                    webhookVerifyToken: verifyTokenController.text,
                  );
                } else {
                  await widget.whatsappApi.updateAccount(
                    existing.id,
                    phoneNumber: phoneController.text,
                    displayName: displayNameController.text,
                    accessToken: accessTokenController.text,
                    webhookVerifyToken: verifyTokenController.text,
                  );
                }
                if (dialogContext.mounted) {
                  Navigator.of(dialogContext).pop(true);
                }
              } on ApiException catch (error) {
                _showSnack(error.message, isError: true);
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );

    phoneController.dispose();
    phoneIdController.dispose();
    wabaIdController.dispose();
    displayNameController.dispose();
    accessTokenController.dispose();
    verifyTokenController.dispose();

    if (saved == true) {
      await _loadAccounts();
    }
  }

  Future<void> _verifyConnection(WhatsAppAccountModel account) async {
    setState(() => _verifyingAccountId = account.id);
    try {
      await widget.whatsappApi.verifyAccount(account.id);
      if (!mounted) return;
      _showSnack('WhatsApp account verified and connected.');
      await _loadAccounts();
    } on ApiException catch (error) {
      if (!mounted) return;
      _showSnack(error.message, isError: true);
      await _loadAccounts();
    } finally {
      if (mounted) setState(() => _verifyingAccountId = null);
    }
  }

  Future<void> _disconnectAccount(WhatsAppAccountModel account) async {
    try {
      await widget.whatsappApi.updateAccount(
        account.id,
        status: 'DISCONNECTED',
      );
      if (!mounted) return;
      _showSnack('WhatsApp account disconnected.');
      await _loadAccounts();
    } on ApiException catch (error) {
      _showSnack(error.message, isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('WhatsApp Business Accounts'),
        actions: [
          if (_canManage)
            IconButton(
              onPressed: () => _openAccountDialog(),
              tooltip: 'Add WhatsApp account',
              icon: const Icon(Icons.add),
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(_error!),
                  ),
                )
              : _accounts.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Text(
                              'No WhatsApp Business accounts configured.',
                            ),
                            if (_canManage) ...[
                              const SizedBox(height: 12),
                              FilledButton.icon(
                                onPressed: () => _openAccountDialog(),
                                icon: const Icon(Icons.add),
                                label: const Text('Connect Account'),
                              ),
                            ],
                          ],
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _loadAccounts,
                      child: ListView.builder(
                        padding: const EdgeInsets.all(12),
                        itemCount: _accounts.length,
                        itemBuilder: (context, index) =>
                            _buildAccountCard(_accounts[index]),
                      ),
                    ),
    );
  }

  Widget _buildAccountCard(WhatsAppAccountModel account) {
    final isVerifying = _verifyingAccountId == account.id;

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    account.displayName?.isNotEmpty == true
                        ? account.displayName!
                        : account.phoneNumber,
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
                Chip(label: Text(account.statusLabel)),
              ],
            ),
            const SizedBox(height: 8),
            Text('Phone: ${account.phoneNumber}'),
            Text('Phone Number ID: ${account.phoneNumberId}'),
            Text('WABA ID: ${account.businessAccountId}'),
            Text(
              'Credentials: ${account.hasAccessToken ? "Access token saved" : "No access token"} · '
              '${account.hasWebhookVerifyToken ? "Verify token saved" : "No verify token"}',
            ),
            Text(
              'Last Verified: ${account.lastVerifiedAt != null ? account.lastVerifiedAt!.toLocal().toString().substring(0, 16) : "Never"}',
            ),
            Text(
              'Last Webhook: ${account.lastWebhookAt != null ? account.lastWebhookAt!.toLocal().toString().substring(0, 16) : "None received"}',
            ),
            if (account.verificationError != null &&
                account.verificationError!.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                'Last error: ${account.verificationError}',
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ],
            if (_canManage) ...[
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  FilledButton.icon(
                    onPressed:
                        isVerifying ? null : () => _verifyConnection(account),
                    icon: isVerifying
                        ? const SizedBox(
                            width: 14,
                            height: 14,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.verified_outlined),
                    label: Text(isVerifying ? 'Verifying...' : 'Verify'),
                  ),
                  OutlinedButton(
                    onPressed: () => _openAccountDialog(existing: account),
                    child: const Text('Edit'),
                  ),
                  if (account.status == 'ACTIVE')
                    TextButton(
                      onPressed: () => _disconnectAccount(account),
                      child: const Text('Disconnect'),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
