import 'dart:async';

import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../../../core/theme/crm_theme.dart';
import '../../../core/widgets/crm_widgets.dart';
import '../../calling/models/call_models.dart';
import '../../calling/services/calling_api_service.dart';

class CrmLeadsTab extends StatefulWidget {
  const CrmLeadsTab({
    super.key,
    required this.callingApi,
    required this.supportsDialer,
    required this.onCallLead,
    required this.onOpenLeadDetails,
    required this.onOpenWhatsApp,
  });

  final CallingApiService callingApi;
  final bool supportsDialer;
  final Future<void> Function(LeadSummary lead) onCallLead;
  final Future<void> Function(LeadSummary lead) onOpenLeadDetails;
  final Future<void> Function(LeadSummary lead) onOpenWhatsApp;

  @override
  State<CrmLeadsTab> createState() => _CrmLeadsTabState();
}

class _CrmLeadsTabState extends State<CrmLeadsTab> {
  static const _statusOptions = [
    ('ALL', 'All'),
    ('NEW', 'New'),
    ('CONTACTED', 'Contacted'),
    ('INTERESTED', 'Interested'),
    ('QUALIFIED', 'Qualified'),
    ('CONVERTED', 'Converted'),
    ('LOST', 'Lost'),
  ];

  static const _sourceOptions = [
    'WEBSITE',
    'FACEBOOK',
    'INSTAGRAM',
    'GOOGLE',
    'WHATSAPP',
    'PHONE_CALL',
    'REFERRAL',
    'WALK_IN',
    'OTHER',
  ];

  final _searchController = TextEditingController();
  Timer? _debounce;

  List<LeadSummary> _leads = const [];
  List<Map<String, dynamic>> _employees = const [];
  final Set<String> _selectedIds = <String>{};

  String _statusFilter = 'ALL';
  int _page = 1;
  int _total = 0;
  int _totalPages = 1;
  bool _loading = true;
  bool _bulkProcessing = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadEmployees();
    _loadLeads(page: 1);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadEmployees() async {
    try {
      final list = await widget.callingApi.fetchEmployees();
      if (mounted) setState(() => _employees = list);
    } catch (_) {
      // Allowed if user does not have users.view permission
    }
  }

  Future<void> _loadLeads({int? page}) async {
    final targetPage = page ?? _page;
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final result = await widget.callingApi.fetchLeadsPage(
        search: _searchController.text,
        status: _statusFilter == 'ALL' ? null : _statusFilter,
        page: targetPage,
        limit: 15,
      );
      if (!mounted) return;
      setState(() {
        _leads = result.leads;
        _page = result.page;
        _total = result.total;
        _totalPages = result.totalPages < 1 ? 1 : result.totalPages;
        _selectedIds.clear();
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

  void _onSearchChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      _loadLeads(page: 1);
    });
  }

  void _showSnack(String message, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? CrmColors.error : CrmColors.primaryText,
      ),
    );
  }

  Future<void> _openCreateOrEditLead({LeadSummary? existing}) async {
    final nameCtrl = TextEditingController(text: existing?.fullName ?? '');
    final phoneCtrl = TextEditingController(text: existing?.phone ?? '');
    final emailCtrl = TextEditingController(text: existing?.email ?? '');
    final companyCtrl = TextEditingController(text: existing?.company ?? '');
    String status = existing?.status ?? 'NEW';
    String source = existing?.source ?? 'OTHER';
    final formKey = GlobalKey<FormState>();

    final saved = await showCrmAnimatedDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(existing == null ? 'New Lead' : 'Edit Lead'),
          content: SizedBox(
            width: 420,
            child: Form(
              key: formKey,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextFormField(
                      controller: nameCtrl,
                      decoration:
                          const InputDecoration(labelText: 'Full Name *'),
                      validator: (v) => (v == null || v.trim().length < 2)
                          ? 'Enter full name'
                          : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: phoneCtrl,
                      decoration: const InputDecoration(labelText: 'Phone *'),
                      validator: (v) => (v == null || v.trim().length < 7)
                          ? 'Enter valid phone'
                          : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: emailCtrl,
                      decoration: const InputDecoration(labelText: 'Email'),
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: companyCtrl,
                      decoration: const InputDecoration(labelText: 'Company'),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      initialValue: status,
                      decoration: const InputDecoration(labelText: 'Status'),
                      items: _statusOptions
                          .where((s) => s.$1 != 'ALL')
                          .map((s) =>
                              DropdownMenuItem(value: s.$1, child: Text(s.$2)))
                          .toList(),
                      onChanged: (val) =>
                          setDialogState(() => status = val ?? 'NEW'),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      initialValue:
                          _sourceOptions.contains(source) ? source : 'OTHER',
                      decoration: const InputDecoration(labelText: 'Source'),
                      items: _sourceOptions
                          .map(
                              (s) => DropdownMenuItem(value: s, child: Text(s)))
                          .toList(),
                      onChanged: (val) =>
                          setDialogState(() => source = val ?? 'OTHER'),
                    ),
                  ],
                ),
              ),
            ),
          ),
          actions: [
            OutlinedButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () async {
                if (!(formKey.currentState?.validate() ?? false)) return;
                try {
                  final payload = {
                    'fullName': nameCtrl.text.trim(),
                    'phone': phoneCtrl.text.trim(),
                    if (emailCtrl.text.trim().isNotEmpty)
                      'email': emailCtrl.text.trim(),
                    if (companyCtrl.text.trim().isNotEmpty)
                      'company': companyCtrl.text.trim(),
                    'status': status,
                    'source': source,
                  };
                  if (existing == null) {
                    await widget.callingApi.createLead(payload);
                  } else {
                    await widget.callingApi.updateLead(existing.id, payload);
                  }
                  if (ctx.mounted) Navigator.of(ctx).pop(true);
                } on ApiException catch (e) {
                  _showSnack(e.message, isError: true);
                }
              },
              child: Text(existing == null ? 'Create Lead' : 'Save Changes'),
            ),
          ],
        ),
      ),
    );

    if (saved == true) {
      _showSnack(existing == null ? 'Lead created.' : 'Lead updated.');
      await _loadLeads(page: existing == null ? 1 : _page);
    }
  }

  Future<void> _openAssignDialog(List<String> leadIds) async {
    if (_employees.isEmpty) {
      _showSnack('No active employees available to assign.', isError: true);
      return;
    }

    String? selectedEmp = _employees.first['id'] as String?;
    final confirmed = await showCrmAnimatedDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Assign ${leadIds.length} Lead(s)'),
          content: SizedBox(
            width: 360,
            child: DropdownButtonFormField<String>(
              initialValue: selectedEmp,
              decoration: const InputDecoration(labelText: 'Select Employee'),
              items: _employees
                  .map(
                    (e) => DropdownMenuItem<String>(
                      value: e['id'] as String,
                      child: Text(e['fullName'] as String? ?? 'Employee'),
                    ),
                  )
                  .toList(),
              onChanged: (v) => setDialogState(() => selectedEmp = v),
            ),
          ),
          actions: [
            OutlinedButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Assign'),
            ),
          ],
        ),
      ),
    );

    if (confirmed == true && selectedEmp != null) {
      setState(() => _bulkProcessing = true);
      try {
        for (final id in leadIds) {
          await widget.callingApi.assignLead(id, selectedEmp!);
        }
        _showSnack('Assigned ${leadIds.length} lead(s).');
        await _loadLeads(page: _page);
      } on ApiException catch (e) {
        _showSnack(e.message, isError: true);
      } finally {
        if (mounted) setState(() => _bulkProcessing = false);
      }
    }
  }

  Future<void> _bulkUpdateStatus(String nextStatus) async {
    final ids = _selectedIds.toList();
    if (ids.isEmpty) return;
    setState(() => _bulkProcessing = true);
    try {
      for (final id in ids) {
        await widget.callingApi.updateLead(id, {'status': nextStatus});
      }
      _showSnack('Updated ${ids.length} lead(s) to $nextStatus.');
      await _loadLeads(page: _page);
    } on ApiException catch (e) {
      _showSnack(e.message, isError: true);
    } finally {
      if (mounted) setState(() => _bulkProcessing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        // Top Toolbar: Search + New Lead
        Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          color: CrmColors.surface,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _searchController,
                      onChanged: _onSearchChanged,
                      decoration: const InputDecoration(
                        hintText:
                            'Search leads by name, phone, email, or company...',
                        prefixIcon: Icon(Icons.search, size: 18),
                        isDense: true,
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  FilledButton.icon(
                    onPressed: () => _openCreateOrEditLead(),
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('New Lead'),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: _statusOptions.map((opt) {
                    final selected = _statusFilter == opt.$1;
                    return Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(opt.$2),
                        selected: selected,
                        onSelected: (_) {
                          setState(() => _statusFilter = opt.$1);
                          _loadLeads(page: 1);
                        },
                      ),
                    );
                  }).toList(),
                ),
              ),
              if (_selectedIds.isNotEmpty) ...[
                const SizedBox(height: 10),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: CrmColors.infoSoft,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: CrmColors.accentBlue.withValues(alpha: 0.4),
                    ),
                  ),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        '${_selectedIds.length} selected',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: CrmColors.deepBlue,
                        ),
                      ),
                      if (_employees.isNotEmpty)
                        OutlinedButton(
                          onPressed: _bulkProcessing
                              ? null
                              : () => _openAssignDialog(_selectedIds.toList()),
                          child: const Text('Assign Selected'),
                        ),
                      PopupMenuButton<String>(
                        enabled: !_bulkProcessing,
                        onSelected: _bulkUpdateStatus,
                        itemBuilder: (_) => _statusOptions
                            .where((s) => s.$1 != 'ALL')
                            .map(
                              (s) => PopupMenuItem<String>(
                                value: s.$1,
                                child: Text('Mark as ${s.$2}'),
                              ),
                            )
                            .toList(),
                        child: const Chip(
                          avatar: Icon(Icons.edit_outlined, size: 14),
                          label: Text('Update Status'),
                        ),
                      ),
                      TextButton(
                        onPressed: () => setState(() => _selectedIds.clear()),
                        child: const Text('Clear'),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
        const Divider(),

        // Body
        Expanded(
          child: _loading
              ? const CrmSkeletonList(itemCount: 6)
              : _error != null
                  ? CrmEmptyState(
                      icon: Icons.error_outline,
                      title: 'Failed to load leads',
                      subtitle: _error,
                      action: FilledButton(
                        onPressed: () => _loadLeads(page: _page),
                        child: const Text('Retry'),
                      ),
                    )
                  : _leads.isEmpty
                      ? CrmEmptyState(
                          icon: Icons.people_outline,
                          title: 'No matching leads',
                          subtitle:
                              'Adjust your filters or add a new lead to get started.',
                          action: FilledButton.icon(
                            onPressed: () => _openCreateOrEditLead(),
                            icon: const Icon(Icons.add, size: 16),
                            label: const Text('Create Lead'),
                          ),
                        )
                      : LayoutBuilder(
                          builder: (context, constraints) {
                            final isWide = constraints.maxWidth >= 820;
                            return RefreshIndicator(
                              onRefresh: () => _loadLeads(page: _page),
                              child: isWide
                                  ? _buildDesktopTable()
                                  : _buildMobileCards(),
                            );
                          },
                        ),
        ),

        // Pagination Bar
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          decoration: const BoxDecoration(
            color: CrmColors.surface,
            border: Border(top: BorderSide(color: CrmColors.border)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                '$_total lead(s) · Page $_page of $_totalPages',
                style: const TextStyle(
                  fontSize: 12,
                  color: CrmColors.secondaryText,
                ),
              ),
              Row(
                children: [
                  OutlinedButton(
                    onPressed: _page > 1 && !_loading
                        ? () => _loadLeads(page: _page - 1)
                        : null,
                    child: const Text('Previous'),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton(
                    onPressed: _page < _totalPages && !_loading
                        ? () => _loadLeads(page: _page + 1)
                        : null,
                    child: const Text('Next'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildDesktopTable() {
    final allChecked =
        _leads.isNotEmpty && _leads.every((l) => _selectedIds.contains(l.id));

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        CrmSectionCard(
          padding: EdgeInsets.zero,
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minWidth: 780),
              child: Table(
                columnWidths: const {
                  0: FixedColumnWidth(44),
                  1: FlexColumnWidth(2.2),
                  2: FlexColumnWidth(1.5),
                  3: FlexColumnWidth(1.5),
                  4: FlexColumnWidth(1.3),
                  5: FlexColumnWidth(1.4),
                  6: FixedColumnWidth(128),
                },
                defaultVerticalAlignment: TableCellVerticalAlignment.middle,
                border: const TableBorder(
                  horizontalInside: BorderSide(color: CrmColors.border),
                ),
                children: [
                  TableRow(
                    decoration: const BoxDecoration(
                      color: CrmColors.secondarySurface,
                      borderRadius:
                          BorderRadius.vertical(top: Radius.circular(10)),
                    ),
                    children: [
                      Checkbox(
                        value: allChecked,
                        onChanged: (checked) {
                          setState(() {
                            if (checked == true) {
                              _selectedIds.addAll(_leads.map((l) => l.id));
                            } else {
                              _selectedIds.clear();
                            }
                          });
                        },
                      ),
                      const _TableHeaderCell('LEAD'),
                      const _TableHeaderCell('PHONE'),
                      const _TableHeaderCell('COMPANY'),
                      const _TableHeaderCell('STATUS'),
                      const _TableHeaderCell('ASSIGNED TO'),
                      const _TableHeaderCell('ACTIONS'),
                    ],
                  ),
                  ..._leads.map((lead) {
                    final checked = _selectedIds.contains(lead.id);
                    return TableRow(
                      children: [
                        Checkbox(
                          value: checked,
                          onChanged: (val) {
                            setState(() {
                              if (val == true) {
                                _selectedIds.add(lead.id);
                              } else {
                                _selectedIds.remove(lead.id);
                              }
                            });
                          },
                        ),
                        InkWell(
                          onTap: () => widget.onOpenLeadDetails(lead),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              vertical: 12,
                              horizontal: 8,
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  lead.fullName,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                    fontSize: 13,
                                    color: CrmColors.primaryText,
                                  ),
                                ),
                                if (lead.email != null &&
                                    lead.email!.isNotEmpty)
                                  Text(
                                    lead.email!,
                                    style: const TextStyle(
                                      fontSize: 11,
                                      color: CrmColors.mutedText,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ),
                        _TableCellText(lead.phone),
                        _TableCellText(lead.company ?? '—'),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          child: CrmStatusBadge(label: lead.status ?? 'NEW'),
                        ),
                        _TableCellText(lead.assignedToName ?? 'Unassigned'),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              IconButton(
                                icon: Icon(
                                  widget.supportsDialer
                                      ? Icons.call
                                      : Icons.copy,
                                  size: 18,
                                  color: CrmColors.royalBlue,
                                ),
                                tooltip: widget.supportsDialer
                                    ? 'Call via SIM'
                                    : 'Copy phone number',
                                onPressed: () => widget.onCallLead(lead),
                              ),
                              _buildActionMenu(lead),
                            ],
                          ),
                        ),
                      ],
                    );
                  }),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildMobileCards() {
    return ListView.separated(
      padding: const EdgeInsets.all(14),
      itemCount: _leads.length,
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (context, index) {
        final lead = _leads[index];
        final checked = _selectedIds.contains(lead.id);
        return CrmSectionCard(
          onTap: () => widget.onOpenLeadDetails(lead),
          padding: const EdgeInsets.all(12),
          child: Row(
            children: [
              Checkbox(
                value: checked,
                onChanged: (val) {
                  setState(() {
                    if (val == true) {
                      _selectedIds.add(lead.id);
                    } else {
                      _selectedIds.remove(lead.id);
                    }
                  });
                },
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            lead.fullName,
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                              fontSize: 14,
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 6),
                        CrmStatusBadge(label: lead.status ?? 'NEW'),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      [
                        lead.phone,
                        if (lead.company != null && lead.company!.isNotEmpty)
                          lead.company!,
                        lead.assignedToName ?? 'Unassigned',
                      ].join(' · '),
                      style: const TextStyle(
                        fontSize: 12,
                        color: CrmColors.secondaryText,
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                icon: Icon(
                  widget.supportsDialer ? Icons.call : Icons.copy,
                  color: CrmColors.royalBlue,
                ),
                tooltip: widget.supportsDialer
                    ? 'Call via SIM'
                    : 'Copy phone number',
                onPressed: () => widget.onCallLead(lead),
              ),
              _buildActionMenu(lead),
            ],
          ),
        );
      },
    );
  }

  Widget _buildActionMenu(LeadSummary lead) {
    return PopupMenuButton<String>(
      tooltip: 'Lead actions',
      onSelected: (action) {
        if (action == 'details') widget.onOpenLeadDetails(lead);
        if (action == 'edit') _openCreateOrEditLead(existing: lead);
        if (action == 'assign') _openAssignDialog([lead.id]);
        if (action == 'whatsapp') widget.onOpenWhatsApp(lead);
      },
      itemBuilder: (_) => [
        const PopupMenuItem(value: 'details', child: Text('View Details')),
        const PopupMenuItem(value: 'edit', child: Text('Edit Lead')),
        if (_employees.isNotEmpty)
          const PopupMenuItem(value: 'assign', child: Text('Assign Employee')),
        const PopupMenuItem(value: 'whatsapp', child: Text('Open WhatsApp')),
      ],
    );
  }
}

class _TableHeaderCell extends StatelessWidget {
  const _TableHeaderCell(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
      child: Text(
        text,
        style: const TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.4,
          color: CrmColors.secondaryText,
        ),
      ),
    );
  }
}

class _TableCellText extends StatelessWidget {
  const _TableCellText(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 8),
      child: Text(
        text,
        style: const TextStyle(fontSize: 13, color: CrmColors.primaryText),
        overflow: TextOverflow.ellipsis,
      ),
    );
  }
}
