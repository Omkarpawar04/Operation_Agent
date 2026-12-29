import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../core/services/api_client.dart';
import '../../../core/services/call_lifecycle_service.dart';
import '../../../core/services/pending_call_store.dart';
import '../../../core/services/sim_call_service.dart';
import '../../../core/theme/crm_theme.dart';
import '../../../core/widgets/crm_widgets.dart';
import '../../dashboard/widgets/crm_dashboard_tab.dart';
import '../../followups/widgets/crm_followups_tab.dart';
import '../../leads/widgets/crm_leads_tab.dart';
import '../../notifications/screens/notifications_screen.dart';
import '../../search/screens/global_search_screen.dart';
import '../../whatsapp/screens/whatsapp_chat_screen.dart';
import '../../whatsapp/screens/whatsapp_conversations_screen.dart';
import '../../whatsapp/screens/whatsapp_settings_screen.dart';
import '../../whatsapp/services/whatsapp_api_service.dart';
import '../models/call_models.dart';
import '../services/calling_api_service.dart';
import '../widgets/call_outcome_sheet.dart';
import 'call_detail_screen.dart';
import 'calling_analytics_screen.dart';
import 'calling_settings_screen.dart';
import 'lead_detail_screen.dart';

class _NavDestination {
  const _NavDestination({
    required this.index,
    required this.group,
    required this.label,
    required this.icon,
    required this.activeIcon,
  });

  final int index;
  final String group;
  final String label;
  final IconData icon;
  final IconData activeIcon;
}

class CrmHomeScreen extends StatefulWidget {
  final AuthSession session;
  final ApiClient apiClient;
  final CallingApiService callingApi;
  final SimCallService simCallService;
  final VoidCallback onLogout;

  const CrmHomeScreen({
    super.key,
    required this.session,
    required this.apiClient,
    required this.callingApi,
    required this.simCallService,
    required this.onLogout,
  });

  @override
  State<CrmHomeScreen> createState() => _CrmHomeScreenState();
}

class _CrmHomeScreenState extends State<CrmHomeScreen>
    with WidgetsBindingObserver {
  static const _destinations = [
    _NavDestination(
      index: 0,
      group: 'WORKSPACE',
      label: 'Dashboard',
      icon: Icons.dashboard_outlined,
      activeIcon: Icons.dashboard,
    ),
    _NavDestination(
      index: 1,
      group: 'WORKSPACE',
      label: 'Leads',
      icon: Icons.people_outline,
      activeIcon: Icons.people,
    ),
    _NavDestination(
      index: 2,
      group: 'WORKSPACE',
      label: 'Follow-ups',
      icon: Icons.event_available_outlined,
      activeIcon: Icons.event_available,
    ),
    _NavDestination(
      index: 3,
      group: 'WORKSPACE',
      label: 'Calls',
      icon: Icons.call_outlined,
      activeIcon: Icons.call,
    ),
    _NavDestination(
      index: 4,
      group: 'WORKSPACE',
      label: 'WhatsApp',
      icon: Icons.chat_outlined,
      activeIcon: Icons.chat,
    ),
    _NavDestination(
      index: 5,
      group: 'INSIGHTS',
      label: 'Analytics',
      icon: Icons.analytics_outlined,
      activeIcon: Icons.analytics,
    ),
  ];

  final CallLifecycleService _lifecycleService = CallLifecycleService();
  final PendingCallStore _pendingCallStore = PendingCallStore();

  int _selectedTab = 0;
  bool _sidebarCollapsed = false;
  int? _hoveredNavIndex;

  List<CallRecord> _calls = const [];
  bool _loadingCalls = true;
  bool _loadingMoreCalls = false;
  String? _callsError;

  // Call history pagination & filters
  int _callsPage = 1;
  int _callsTotalPages = 1;
  CallHistoryFilter _selectedFilter = CallHistoryFilter.all;
  DateTimeRange? _selectedDateRange;

  // Persisted pending call & offline retry queue
  PendingCallRecord? _pendingCall;
  int _queuedOutcomeCount = 0;
  bool _didLeaveAppForDialer = false;
  bool _isSyncingQueue = false;
  bool _isPromptOpen = false;
  CallLifecycleSnapshot? _latestSnapshot;

  // Loaded calling settings & effective permissions
  List<String>? _allowedOutcomes;
  List<String>? _requireNotesForOutcomes;
  bool _requireOutcomeAfterCall = false;
  bool _canInitiateCalls = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _restorePersistedState();
    _loadCallingSettings();
    _loadCalls(reset: true);
  }

  Future<void> _loadCallingSettings() async {
    try {
      final data = await widget.callingApi.fetchCallingSettings();
      final org = data['organizationSettings'] as Map<String, dynamic>? ??
          const <String, dynamic>{};
      final effective = data['effectivePermissions'] as Map<String, dynamic>? ??
          const <String, dynamic>{};
      if (!mounted) return;
      setState(() {
        _allowedOutcomes = (org['allowedOutcomes'] as List<dynamic>?)
            ?.map((e) => e.toString())
            .toList();
        _requireNotesForOutcomes =
            (org['requireNotesForOutcomes'] as List<dynamic>?)
                ?.map((e) => e.toString())
                .toList();
        _requireOutcomeAfterCall =
            org['requireOutcomeAfterCall'] as bool? ?? false;
        _canInitiateCalls = effective['canInitiateCalls'] as bool? ?? true;
      });
    } on ApiException {
      // Keep safe UI defaults; backend always enforces settings authoritatively
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _lifecycleService.stopMonitoring();
    super.dispose();
  }

  Future<void> _restorePersistedState() async {
    final pending =
        await _pendingCallStore.loadPendingCall(widget.session.organizationId);
    final queued = await _pendingCallStore
        .loadQueuedOutcomes(widget.session.organizationId);
    if (!mounted) return;
    setState(() {
      _pendingCall = pending;
      _queuedOutcomeCount = queued.length;
    });

    if (queued.isNotEmpty) {
      await _syncOfflineQueue();
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive) {
      if (_pendingCall != null && !_pendingCall!.dismissedForLater) {
        _didLeaveAppForDialer = true;
      }
    } else if (state == AppLifecycleState.resumed) {
      _syncOfflineQueue();
      if (_pendingCall != null &&
          !_pendingCall!.dismissedForLater &&
          _didLeaveAppForDialer) {
        _didLeaveAppForDialer = false;
        _resumePendingCallPrompt();
      }
    }
  }

  Future<void> _resumePendingCallPrompt() async {
    if (_pendingCall == null || _isPromptOpen || !mounted) return;

    final snapshot = await _lifecycleService.stopMonitoring();
    final effectiveSnapshot =
        snapshot.usedReliableDetection ? snapshot : _latestSnapshot;

    final updatedPending = _pendingCall!.copyWith(
      answeredAt: effectiveSnapshot?.answeredAt,
      endedAt: effectiveSnapshot?.endedAt,
      reliableDurationSeconds: effectiveSnapshot?.reliableDurationSeconds,
    );
    await _pendingCallStore.savePendingCall(updatedPending);

    if (!mounted) return;
    setState(() => _pendingCall = updatedPending);

    CallRecord? callRecord;
    try {
      callRecord = await widget.callingApi.fetchCallById(updatedPending.callId);
    } on ApiException {
      callRecord = CallRecord(
        id: updatedPending.callId,
        organizationId: updatedPending.organizationId,
        leadId: updatedPending.leadId,
        employeeId: widget.session.userId,
        direction: CallDirection.outgoing,
        fromNumber: 'DEVICE_SIM',
        toNumber: updatedPending.toNumber,
        status: CallStatus.initiated,
        startedAt: updatedPending.initiatedAt,
        lead: LeadSummary(
          id: updatedPending.leadId ?? '',
          fullName: updatedPending.leadName,
          phone: updatedPending.toNumber,
        ),
      );
    }

    if (!mounted) return;
    await _openOutcomeSheetForCall(
      callRecord,
      detectedAnsweredAt: updatedPending.answeredAt,
      detectedEndedAt: updatedPending.endedAt,
      detectedDurationSeconds: updatedPending.reliableDurationSeconds,
      clearPendingOnComplete: true,
    );
  }

  Future<void> _openOutcomeSheetForCall(
    CallRecord call, {
    DateTime? detectedAnsweredAt,
    DateTime? detectedEndedAt,
    int? detectedDurationSeconds,
    bool clearPendingOnComplete = false,
  }) async {
    if (_isPromptOpen || !mounted) return;
    _isPromptOpen = true;

    try {
      final result = await showCallOutcomeSheet(
        context: context,
        callingApi: widget.callingApi,
        pendingCallStore: _pendingCallStore,
        call: call,
        detectedAnsweredAt: detectedAnsweredAt,
        detectedEndedAt: detectedEndedAt,
        detectedDurationSeconds: detectedDurationSeconds,
        allowedOutcomes: _allowedOutcomes,
        requireNotesForOutcomes: _requireNotesForOutcomes,
        requireOutcomeAfterCall: _requireOutcomeAfterCall,
      );

      if (!mounted || result == null) return;

      if (result.action == CallOutcomeSheetAction.saved) {
        if (clearPendingOnComplete) {
          await _pendingCallStore.clearPendingCall();
          setState(() => _pendingCall = null);
        }
        await _loadCalls(reset: true);
        _showSnack('Call details saved.');
      } else if (result.action == CallOutcomeSheetAction.queuedOffline) {
        if (clearPendingOnComplete) {
          await _pendingCallStore.clearPendingCall();
          setState(() => _pendingCall = null);
        }
        final queued = await _pendingCallStore
            .loadQueuedOutcomes(widget.session.organizationId);
        setState(() => _queuedOutcomeCount = queued.length);
        _showSnack('Offline: outcome saved locally and queued for sync.');
      } else if (result.action == CallOutcomeSheetAction.dismissed &&
          clearPendingOnComplete &&
          _pendingCall != null) {
        final dismissed = _pendingCall!.copyWith(dismissedForLater: true);
        await _pendingCallStore.savePendingCall(dismissed);
        setState(() => _pendingCall = dismissed);
      }
    } finally {
      _isPromptOpen = false;
    }
  }

  Future<void> _syncOfflineQueue() async {
    if (_isSyncingQueue) return;
    _isSyncingQueue = true;

    try {
      final queued = await _pendingCallStore
          .loadQueuedOutcomes(widget.session.organizationId);
      if (queued.isEmpty) return;

      final remaining = <QueuedOutcomeUpdate>[];
      var syncedCount = 0;

      for (final item in queued) {
        try {
          await widget.callingApi.submitRawOutcomePayload(
            callId: item.callId,
            payload: item.payload,
          );
          syncedCount += 1;
        } on ApiException catch (error) {
          if (error.statusCode == 404) {
            continue;
          }
          remaining.add(
            item.copyWith(
              attempts: item.attempts + 1,
              lastError: error.message,
            ),
          );
        }
      }

      await _pendingCallStore.replaceQueuedOutcomes(remaining);
      if (!mounted) return;
      setState(() => _queuedOutcomeCount = remaining.length);

      if (syncedCount > 0) {
        await _loadCalls(reset: true);
        _showSnack('Synced $syncedCount offline call update(s).');
      }
    } finally {
      _isSyncingQueue = false;
    }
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

  Future<void> _loadCalls({required bool reset}) async {
    if (reset) {
      setState(() {
        _loadingCalls = true;
        _callsError = null;
        _callsPage = 1;
      });
    } else {
      if (_loadingMoreCalls || _callsPage >= _callsTotalPages) return;
      setState(() => _loadingMoreCalls = true);
    }

    final targetPage = reset ? 1 : _callsPage + 1;

    try {
      final result = await widget.callingApi.fetchCallHistory(
        filter: _selectedFilter,
        fromDate: _selectedDateRange?.start,
        toDate: _selectedDateRange?.end,
        page: targetPage,
        limit: 20,
      );
      if (!mounted) return;
      setState(() {
        _calls = reset ? result.calls : [..._calls, ...result.calls];
        _callsPage = result.page;
        _callsTotalPages = result.totalPages == 0 ? 1 : result.totalPages;
        _loadingCalls = false;
        _loadingMoreCalls = false;
      });
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _callsError = error.message;
        _loadingCalls = false;
        _loadingMoreCalls = false;
      });
    }
  }

  Future<void> _pickDateRange() async {
    final picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(2024),
      lastDate: DateTime.now().add(const Duration(days: 1)),
      initialDateRange: _selectedDateRange,
    );
    if (picked == null || !mounted) return;
    setState(() => _selectedDateRange = picked);
    await _loadCalls(reset: true);
  }

  Future<void> _startSimCall(LeadSummary lead) async {
    final validation = SimCallService.validateAndNormalizePhone(lead.phone);
    if (!validation.isValid) {
      _showSnack(
        validation.errorMessage ?? 'Invalid phone number.',
        isError: true,
      );
      return;
    }

    if (!widget.simCallService.supportsNativeDialer) {
      await Clipboard.setData(
        ClipboardData(text: validation.normalizedNumber!),
      );
      _showSnack(
        'SIM calling is unavailable on this platform. Phone number copied.',
      );
      return;
    }

    if (!_canInitiateCalls) {
      _showSnack(
        'Calling is currently disabled for your account or organization.',
        isError: true,
      );
      return;
    }

    CallRecord initiatedCall;
    try {
      initiatedCall = await widget.callingApi.initiateCall(
        leadId: lead.id,
        phoneNumber: validation.normalizedNumber,
        direction: CallDirection.outgoing,
      );
    } on ApiException catch (error) {
      _showSnack(
        'Could not log call before dialing: ${error.message}',
        isError: true,
      );
      return;
    }

    final pendingRecord = PendingCallRecord(
      callId: initiatedCall.id,
      organizationId: initiatedCall.organizationId,
      leadId: lead.id,
      leadName: lead.fullName,
      toNumber: validation.normalizedNumber!,
      initiatedAt: initiatedCall.startedAt ?? DateTime.now(),
    );

    await _pendingCallStore.savePendingCall(pendingRecord);
    if (mounted) {
      setState(() => _pendingCall = pendingRecord);
    }
    _didLeaveAppForDialer = false;
    _latestSnapshot = null;

    await _lifecycleService.startMonitoring(
      onUpdate: (snapshot) => _latestSnapshot = snapshot,
    );

    final launchResult = await widget.simCallService
        .openNativeDialer(validation.normalizedNumber!);

    if (!launchResult.didLaunch) {
      await _lifecycleService.stopMonitoring();
      await _pendingCallStore.clearPendingCall();
      if (mounted) {
        setState(() => _pendingCall = null);
      }
      _showSnack(launchResult.message, isError: true);
    }

    await _loadCalls(reset: true);
  }

  Future<void> _openLeadDetails(LeadSummary lead) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => LeadDetailScreen(
          lead: lead,
          apiClient: widget.apiClient,
          callingApi: widget.callingApi,
          simCallService: widget.simCallService,
          pendingCallStore: _pendingCallStore,
          onCallInitiated: _startSimCall,
        ),
      ),
    );
    if (mounted) {
      await _loadCalls(reset: true);
    }
  }

  Future<void> _openWhatsAppForLead(LeadSummary lead) async {
    final waApi = WhatsAppApiService(widget.apiClient);
    try {
      final conv = await waApi.createOrGetConversation(leadId: lead.id);
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => WhatsAppChatScreen(
            conversation: conv,
            whatsappApi: waApi,
          ),
        ),
      );
    } on ApiException catch (e) {
      _showSnack(e.message, isError: true);
    }
  }

  void _openGlobalSearch() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => GlobalSearchScreen(
          apiClient: widget.apiClient,
          callingApi: widget.callingApi,
          simCallService: widget.simCallService,
          pendingCallStore: _pendingCallStore,
          onCallInitiated: _startSimCall,
        ),
      ),
    );
  }

  void _openNotifications() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => NotificationsScreen(
          apiClient: widget.apiClient,
          callingApi: widget.callingApi,
          simCallService: widget.simCallService,
          pendingCallStore: _pendingCallStore,
          onCallInitiated: _startSimCall,
        ),
      ),
    );
  }

  void _openWhatsAppSettings() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => WhatsAppSettingsScreen(
          session: widget.session,
          whatsappApi: WhatsAppApiService(widget.apiClient),
        ),
      ),
    );
  }

  Future<void> _openCallingSettings() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CallingSettingsScreen(
          session: widget.session,
          callingApi: widget.callingApi,
        ),
      ),
    );
    if (mounted) {
      await _loadCallingSettings();
    }
  }

  @override
  Widget build(BuildContext context) {
    final supportsDialer = widget.simCallService.supportsNativeDialer;
    final currentDest = _destinations.firstWhere(
      (d) => d.index == _selectedTab,
      orElse: () => _destinations.first,
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        final isDesktop = constraints.maxWidth >= 900;

        return Scaffold(
          backgroundColor: CrmColors.background,
          drawer: isDesktop ? null : Drawer(child: _buildSidebarContent(false)),
          appBar: isDesktop
              ? null
              : AppBar(
                  title: Text(currentDest.label),
                  actions: _buildHeaderActions(),
                ),
          body: Row(
            children: [
              if (isDesktop)
                AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  width: _sidebarCollapsed ? 72 : 240,
                  child: _buildSidebarContent(_sidebarCollapsed),
                ),
              Expanded(
                child: Column(
                  children: [
                    if (isDesktop) _buildDesktopHeader(currentDest.label),
                    if (_queuedOutcomeCount > 0)
                      MaterialBanner(
                        backgroundColor: CrmColors.warningSoft,
                        content: Text(
                          '$_queuedOutcomeCount call update(s) saved offline and waiting to sync.',
                          style: const TextStyle(fontSize: 13),
                        ),
                        actions: [
                          TextButton(
                            onPressed: _syncOfflineQueue,
                            child: const Text('Retry Sync'),
                          ),
                        ],
                      ),
                    if (_pendingCall != null && _pendingCall!.dismissedForLater)
                      MaterialBanner(
                        backgroundColor: CrmColors.infoSoft,
                        content: Text(
                          'Pending outcome for ${_pendingCall!.leadName} (${_pendingCall!.toNumber}).',
                          style: const TextStyle(fontSize: 13),
                        ),
                        actions: [
                          TextButton(
                            onPressed: _resumePendingCallPrompt,
                            child: const Text('Complete Outcome'),
                          ),
                        ],
                      ),
                    Expanded(child: _buildActiveWorkspace(supportsDialer)),
                  ],
                ),
              ),
            ],
          ),
          bottomNavigationBar: isDesktop
              ? null
              : NavigationBar(
                  selectedIndex: _selectedTab > 4 ? 0 : _selectedTab,
                  onDestinationSelected: (idx) =>
                      setState(() => _selectedTab = idx),
                  destinations: _destinations
                      .take(5)
                      .map(
                        (d) => NavigationDestination(
                          icon: Icon(d.icon),
                          selectedIcon: Icon(d.activeIcon),
                          label: d.label,
                        ),
                      )
                      .toList(),
                ),
        );
      },
    );
  }

  List<Widget> _buildHeaderActions() {
    return [
      IconButton(
        onPressed: _openGlobalSearch,
        tooltip: 'Global search',
        icon: const Icon(Icons.search),
      ),
      IconButton(
        onPressed: _openNotifications,
        tooltip: 'Notifications',
        icon: const Icon(Icons.notifications_outlined),
      ),
      IconButton(
        onPressed: _openWhatsAppSettings,
        tooltip: 'WhatsApp Business settings',
        icon: const Icon(Icons.chat_outlined),
      ),
      IconButton(
        onPressed: _openCallingSettings,
        tooltip: 'Calling settings',
        icon: const Icon(Icons.settings_outlined),
      ),
      IconButton(
        onPressed: widget.onLogout,
        tooltip: 'Sign out',
        icon: const Icon(Icons.logout),
      ),
    ];
  }

  Widget _buildDesktopHeader(String title) {
    return Container(
      height: 58,
      padding: const EdgeInsets.symmetric(horizontal: 20),
      decoration: const BoxDecoration(
        color: CrmColors.surface,
        border: Border(bottom: BorderSide(color: CrmColors.border)),
      ),
      child: Row(
        children: [
          Text(
            title,
            style: const TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w600,
              color: CrmColors.primaryText,
            ),
          ),
          const Spacer(),
          OutlinedButton.icon(
            onPressed: _openGlobalSearch,
            icon: const Icon(Icons.search, size: 16),
            label: const Text('Search CRM...'),
          ),
          const SizedBox(width: 8),
          IconButton(
            onPressed: _openNotifications,
            tooltip: 'Notifications',
            icon: const Icon(Icons.notifications_outlined),
          ),
          IconButton(
            onPressed: _openWhatsAppSettings,
            tooltip: 'WhatsApp Business settings',
            icon: const Icon(Icons.chat_outlined),
          ),
          IconButton(
            onPressed: _openCallingSettings,
            tooltip: 'Calling settings',
            icon: const Icon(Icons.settings_outlined),
          ),
        ],
      ),
    );
  }

  Widget _buildSidebarContent(bool collapsed) {
    final initials = widget.session.fullName.trim().isNotEmpty
        ? widget.session.fullName
            .trim()
            .split(RegExp(r'\s+'))
            .take(2)
            .map((p) => p[0].toUpperCase())
            .join()
        : 'U';

    return Container(
      decoration: const BoxDecoration(
        color: CrmColors.deepBlue,
      ),
      child: Column(
        children: [
          // Brand Header
          Container(
            height: 58,
            padding: EdgeInsets.symmetric(horizontal: collapsed ? 10 : 16),
            decoration: const BoxDecoration(
              border: Border(bottom: BorderSide(color: Color(0x22FFFFFF))),
            ),
            child: Row(
              mainAxisAlignment: collapsed
                  ? MainAxisAlignment.center
                  : MainAxisAlignment.spaceBetween,
              children: [
                if (!collapsed)
                  Expanded(
                    child: Row(
                      children: [
                        Container(
                          width: 28,
                          height: 28,
                          decoration: BoxDecoration(
                            color: CrmColors.royalBlue,
                            borderRadius: BorderRadius.circular(7),
                          ),
                          child: const Icon(
                            Icons.hub_outlined,
                            color: Colors.white,
                            size: 16,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            widget.session.organizationName,
                            style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                              fontSize: 14,
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ),
                IconButton(
                  tooltip: collapsed ? 'Expand sidebar' : 'Collapse sidebar',
                  icon: Icon(
                    collapsed ? Icons.chevron_right : Icons.chevron_left,
                    color: Colors.white70,
                    size: 18,
                  ),
                  onPressed: () =>
                      setState(() => _sidebarCollapsed = !_sidebarCollapsed),
                ),
              ],
            ),
          ),

          // Navigation Groups
          Expanded(
            child: ListView(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 14),
              children: [
                for (final group in ['WORKSPACE', 'INSIGHTS']) ...[
                  if (!collapsed)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(10, 8, 10, 6),
                      child: Text(
                        group,
                        style: const TextStyle(
                          color: Color(0x99FFFFFF),
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.7,
                        ),
                      ),
                    ),
                  ..._destinations
                      .where((d) => d.group == group)
                      .map((d) => _buildSidebarItem(d, collapsed)),
                ],
                if (!collapsed)
                  const Padding(
                    padding: EdgeInsets.fromLTRB(10, 14, 10, 6),
                    child: Text(
                      'ADMINISTRATION',
                      style: TextStyle(
                        color: Color(0x99FFFFFF),
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.7,
                      ),
                    ),
                  ),
                _buildSidebarActionItem(
                  icon: Icons.notifications_outlined,
                  label: 'Notifications',
                  collapsed: collapsed,
                  onTap: _openNotifications,
                ),
                _buildSidebarActionItem(
                  icon: Icons.settings_outlined,
                  label: 'Calling Settings',
                  collapsed: collapsed,
                  onTap: _openCallingSettings,
                ),
                _buildSidebarActionItem(
                  icon: Icons.chat_bubble_outline,
                  label: 'WhatsApp Settings',
                  collapsed: collapsed,
                  onTap: _openWhatsAppSettings,
                ),
              ],
            ),
          ),

          // User Profile & Logout Footer
          Container(
            padding: const EdgeInsets.all(12),
            decoration: const BoxDecoration(
              border: Border(top: BorderSide(color: Color(0x22FFFFFF))),
            ),
            child: collapsed
                ? IconButton(
                    tooltip: 'Sign out',
                    onPressed: widget.onLogout,
                    icon: const Icon(Icons.logout,
                        color: Colors.white70, size: 18),
                  )
                : Row(
                    children: [
                      CircleAvatar(
                        radius: 16,
                        backgroundColor: CrmColors.royalBlue,
                        child: Text(
                          initials,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              widget.session.fullName,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                            Text(
                              widget.session.role,
                              style: const TextStyle(
                                color: Color(0xB3FFFFFF),
                                fontSize: 11,
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        tooltip: 'Sign out',
                        onPressed: widget.onLogout,
                        icon: const Icon(
                          Icons.logout,
                          color: Colors.white70,
                          size: 18,
                        ),
                      ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildSidebarItem(_NavDestination dest, bool collapsed) {
    final active = _selectedTab == dest.index;
    final hovered = _hoveredNavIndex == dest.index;

    return Padding(
      padding: const EdgeInsets.only(bottom: 3),
      child: MouseRegion(
        onEnter: (_) => setState(() => _hoveredNavIndex = dest.index),
        onExit: (_) => setState(() => _hoveredNavIndex = null),
        child: Tooltip(
          message: collapsed ? dest.label : '',
          child: InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: () {
              setState(() => _selectedTab = dest.index);
              if (Scaffold.maybeOf(context)?.isDrawerOpen ?? false) {
                Navigator.of(context).pop();
              }
            },
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 140),
              padding: EdgeInsets.symmetric(
                horizontal: collapsed ? 0 : 12,
                vertical: 9,
              ),
              decoration: BoxDecoration(
                color: active
                    ? CrmColors.royalBlue
                    : hovered
                        ? const Color(0x1FFFFFFF)
                        : Colors.transparent,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Row(
                mainAxisAlignment: collapsed
                    ? MainAxisAlignment.center
                    : MainAxisAlignment.start,
                children: [
                  Icon(
                    active ? dest.activeIcon : dest.icon,
                    color: active ? Colors.white : const Color(0xCCFFFFFF),
                    size: 18,
                  ),
                  if (!collapsed) ...[
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        dest.label,
                        style: TextStyle(
                          color:
                              active ? Colors.white : const Color(0xD9FFFFFF),
                          fontSize: 13,
                          fontWeight:
                              active ? FontWeight.w600 : FontWeight.w500,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildSidebarActionItem({
    required IconData icon,
    required String label,
    required bool collapsed,
    required VoidCallback onTap,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 3),
      child: Tooltip(
        message: collapsed ? label : '',
        child: InkWell(
          borderRadius: BorderRadius.circular(8),
          onTap: () {
            if (Scaffold.maybeOf(context)?.isDrawerOpen ?? false) {
              Navigator.of(context).pop();
            }
            onTap();
          },
          child: Container(
            padding: EdgeInsets.symmetric(
              horizontal: collapsed ? 0 : 12,
              vertical: 9,
            ),
            child: Row(
              mainAxisAlignment: collapsed
                  ? MainAxisAlignment.center
                  : MainAxisAlignment.start,
              children: [
                Icon(icon, color: const Color(0xCCFFFFFF), size: 18),
                if (!collapsed) ...[
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      label,
                      style: const TextStyle(
                        color: Color(0xD9FFFFFF),
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildActiveWorkspace(bool supportsDialer) {
    switch (_selectedTab) {
      case 0:
        return CrmDashboardTab(
          session: widget.session,
          callingApi: widget.callingApi,
          onOpenLead: _openLeadDetails,
          onNavigateTab: (tab) => setState(() => _selectedTab = tab),
        );
      case 1:
        return CrmLeadsTab(
          callingApi: widget.callingApi,
          supportsDialer: supportsDialer,
          onCallLead: _startSimCall,
          onOpenLeadDetails: _openLeadDetails,
          onOpenWhatsApp: _openWhatsAppForLead,
        );
      case 2:
        return CrmFollowUpsTab(callingApi: widget.callingApi);
      case 3:
        return _buildCallsTab();
      case 4:
        return WhatsAppConversationsScreen(
          whatsappApi: WhatsAppApiService(widget.apiClient),
          userRole: widget.session.role,
        );
      case 5:
        return CallingAnalyticsScreen(
          session: widget.session,
          callingApi: widget.callingApi,
        );
      default:
        return CrmDashboardTab(
          session: widget.session,
          callingApi: widget.callingApi,
          onOpenLead: _openLeadDetails,
          onNavigateTab: (tab) => setState(() => _selectedTab = tab),
        );
    }
  }

  Widget _buildCallsTab() {
    return Column(
      children: [
        Container(
          width: double.infinity,
          color: CrmColors.surface,
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                ...CallHistoryFilter.values.map(
                  (filter) => Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(filter.label),
                      selected: _selectedFilter == filter,
                      onSelected: (_) {
                        setState(() => _selectedFilter = filter);
                        _loadCalls(reset: true);
                      },
                    ),
                  ),
                ),
                ActionChip(
                  avatar: const Icon(Icons.date_range, size: 16),
                  label: Text(
                    _selectedDateRange == null
                        ? 'Date Range'
                        : '${_selectedDateRange!.start.toString().substring(0, 10)} – ${_selectedDateRange!.end.toString().substring(0, 10)}',
                  ),
                  onPressed: _pickDateRange,
                ),
                if (_selectedDateRange != null)
                  IconButton(
                    tooltip: 'Clear date range',
                    icon: const Icon(Icons.close, size: 18),
                    onPressed: () {
                      setState(() => _selectedDateRange = null);
                      _loadCalls(reset: true);
                    },
                  ),
              ],
            ),
          ),
        ),
        const Divider(),
        Expanded(
          child: _loadingCalls
              ? const CrmSkeletonList(itemCount: 5)
              : _callsError != null
                  ? CrmEmptyState(
                      icon: Icons.error_outline,
                      title: 'Unable to load call history',
                      subtitle: _callsError,
                      action: FilledButton(
                        onPressed: () => _loadCalls(reset: true),
                        child: const Text('Retry'),
                      ),
                    )
                  : _calls.isEmpty
                      ? const CrmEmptyState(
                          icon: Icons.call_outlined,
                          title: 'No matching calls found',
                          subtitle:
                              'Initiate a call from Leads to log call tracking records.',
                        )
                      : RefreshIndicator(
                          onRefresh: () => _loadCalls(reset: true),
                          child: ListView.separated(
                            padding: const EdgeInsets.all(16),
                            itemCount: _calls.length +
                                (_callsPage < _callsTotalPages ? 1 : 0),
                            separatorBuilder: (_, __) =>
                                const SizedBox(height: 10),
                            itemBuilder: (context, index) {
                              if (index == _calls.length) {
                                return Center(
                                  child: OutlinedButton(
                                    onPressed: _loadingMoreCalls
                                        ? null
                                        : () => _loadCalls(reset: false),
                                    child: _loadingMoreCalls
                                        ? const SizedBox(
                                            height: 16,
                                            width: 16,
                                            child: CircularProgressIndicator(
                                              strokeWidth: 2,
                                            ),
                                          )
                                        : const Text('Load More'),
                                  ),
                                );
                              }
                              return _buildCallTile(_calls[index]);
                            },
                          ),
                        ),
        ),
      ],
    );
  }

  Widget _buildCallTile(CallRecord call) {
    final timestamp = (call.startedAt ?? call.createdAt)
        ?.toLocal()
        .toString()
        .substring(0, 16);

    return CrmSectionCard(
      onTap: () async {
        await Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => CallDetailScreen(
              call: call,
              callingApi: widget.callingApi,
              pendingCallStore: _pendingCallStore,
            ),
          ),
        );
        if (mounted) {
          await _loadCalls(reset: true);
        }
      },
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(9),
            decoration: BoxDecoration(
              color: CrmColors.infoSoft,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Icon(
              call.direction == CallDirection.incoming
                  ? Icons.call_received
                  : Icons.call_made,
              color: CrmColors.royalBlue,
              size: 18,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        call.lead?.fullName ?? call.toNumber,
                        style: const TextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 14,
                        ),
                      ),
                    ),
                    CrmStatusBadge(label: call.status.label),
                    if (call.outcome != null) ...[
                      const SizedBox(width: 6),
                      CrmStatusBadge(label: call.outcome!.label),
                    ],
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  [
                    call.toNumber,
                    if (call.employeeName != null &&
                        call.employeeName!.isNotEmpty)
                      call.employeeName!,
                    call.duration > 0 ? '${call.duration}s' : 'Duration: —',
                    if (timestamp != null) timestamp,
                  ].join(' · '),
                  style: const TextStyle(
                    fontSize: 12,
                    color: CrmColors.secondaryText,
                  ),
                ),
                if (call.notes != null && call.notes!.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    call.notes!,
                    style: const TextStyle(
                      fontSize: 12,
                      color: CrmColors.primaryText,
                    ),
                  ),
                ],
                if (call.followUp != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    'Follow-up: ${call.followUp!.title} (${call.followUp!.status})',
                    style: const TextStyle(
                      fontSize: 12,
                      color: CrmColors.royalBlue,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const Icon(Icons.chevron_right, color: CrmColors.mutedText),
        ],
      ),
    );
  }
}
