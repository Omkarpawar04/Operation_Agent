import 'package:flutter/material.dart';

import 'core/services/api_client.dart';
import 'core/services/sim_call_service.dart';
import 'core/theme/crm_theme.dart';
import 'features/calling/models/call_models.dart';
import 'features/calling/screens/crm_home_screen.dart';
import 'features/calling/screens/login_screen.dart';
import 'features/calling/services/calling_api_service.dart';

void main() {
  runApp(const LeadManagementCrmApp());
}

class LeadManagementCrmApp extends StatefulWidget {
  const LeadManagementCrmApp({super.key});

  @override
  State<LeadManagementCrmApp> createState() => _LeadManagementCrmAppState();
}

class _LeadManagementCrmAppState extends State<LeadManagementCrmApp> {
  late final ApiClient _apiClient;
  late final CallingApiService _callingApi;
  late final SimCallService _simCallService;
  AuthSession? _session;

  @override
  void initState() {
    super.initState();
    _apiClient = ApiClient();
    _callingApi = CallingApiService(_apiClient);
    _simCallService = SimCallService();
  }

  void _handleLogin(AuthSession session) {
    setState(() => _session = session);
  }

  void _handleLogout() {
    _callingApi.logout();
    setState(() => _session = null);
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Lead Management CRM',
      debugShowCheckedModeBanner: false,
      theme: CrmTheme.lightTheme,
      home: _session == null
          ? LoginScreen(
              callingApi: _callingApi,
              onLoggedIn: _handleLogin,
            )
          : CrmHomeScreen(
              session: _session!,
              apiClient: _apiClient,
              callingApi: _callingApi,
              simCallService: _simCallService,
              onLogout: _handleLogout,
            ),
    );
  }
}
