import 'package:flutter/material.dart';

import '../../../core/services/api_client.dart';
import '../../../core/services/device_sim_preferences.dart';
import '../models/call_models.dart';
import '../services/calling_api_service.dart';

class CallingSettingsScreen extends StatefulWidget {
  const CallingSettingsScreen({
    super.key,
    required this.session,
    required this.callingApi,
  });

  final AuthSession session;
  final CallingApiService callingApi;

  @override
  State<CallingSettingsScreen> createState() => _CallingSettingsScreenState();
}

class _CallingSettingsScreenState extends State<CallingSettingsScreen> {
  final DeviceSimPreferencesStore _devicePrefsStore =
      DeviceSimPreferencesStore();

  bool _loading = true;
  bool _savingOrg = false;
  String? _error;

  // Org settings state
  bool _simCallingEnabled = true;
  bool _requireOutcomeAfterCall = false;
  bool _recordingUploadsEnabled = true;
  bool _allowRecordingDeletion = true;
  bool _callHistorySyncEnabled = false;
  Set<String> _allowedOutcomes =
      CallOutcome.values.map((e) => e.apiValue).toSet();
  Set<String> _requireNotesForOutcomes = <String>{};

  // Employee overrides list (ADMIN only)
  List<Map<String, dynamic>> _employees = const [];

  // Device-local SIM preferences
  DeviceSimPreference _deviceMode = DeviceSimPreference.askEveryTime;
  final _preferredSimController = TextEditingController();

  bool get _isAdmin => widget.session.role == 'ADMIN';

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    _preferredSimController.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final deviceState = await _devicePrefsStore.load();
      final settingsData = await widget.callingApi.fetchCallingSettings();
      final org =
          settingsData['organizationSettings'] as Map<String, dynamic>? ??
              const <String, dynamic>{};

      List<Map<String, dynamic>> employees = const [];
      if (_isAdmin) {
        try {
          employees = await widget.callingApi.fetchEmployeeCallingSettings();
        } on ApiException {
          employees = const [];
        }
      }

      if (!mounted) return;
      setState(() {
        _deviceMode = deviceState.mode;
        _preferredSimController.text = deviceState.preferredSimLabel ?? '';

        _simCallingEnabled = org['simCallingEnabled'] as bool? ?? true;
        _requireOutcomeAfterCall =
            org['requireOutcomeAfterCall'] as bool? ?? false;
        _recordingUploadsEnabled =
            org['recordingUploadsEnabled'] as bool? ?? true;
        _allowRecordingDeletion =
            org['allowRecordingDeletion'] as bool? ?? true;
        _callHistorySyncEnabled =
            org['callHistorySyncEnabled'] as bool? ?? false;

        final rawAllowed = org['allowedOutcomes'] as List<dynamic>?;
        if (rawAllowed != null && rawAllowed.isNotEmpty) {
          _allowedOutcomes = rawAllowed.map((e) => e.toString()).toSet();
        }
        final rawReqNotes = org['requireNotesForOutcomes'] as List<dynamic>?;
        _requireNotesForOutcomes =
            rawReqNotes?.map((e) => e.toString()).toSet() ?? <String>{};

        _employees = employees;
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

  Future<void> _saveOrgSettings() async {
    if (!_isAdmin || _savingOrg) return;

    if (_allowedOutcomes.isEmpty) {
      _showSnack('At least one call outcome must remain enabled.',
          isError: true);
      return;
    }

    setState(() => _savingOrg = true);

    try {
      await widget.callingApi.updateCallingSettings({
        'simCallingEnabled': _simCallingEnabled,
        'requireOutcomeAfterCall': _requireOutcomeAfterCall,
        'recordingUploadsEnabled': _recordingUploadsEnabled,
        'allowRecordingDeletion': _allowRecordingDeletion,
        'callHistorySyncEnabled': _callHistorySyncEnabled,
        'allowedOutcomes': _allowedOutcomes.toList(),
        'requireNotesForOutcomes': _requireNotesForOutcomes.toList(),
      });
      if (!mounted) return;
      _showSnack('Organization calling settings saved.');
    } on ApiException catch (error) {
      if (!mounted) return;
      _showSnack(error.message, isError: true);
    } finally {
      if (mounted) setState(() => _savingOrg = false);
    }
  }

  Future<void> _updateEmployeeOverride(
    String employeeId,
    Map<String, dynamic> patch,
  ) async {
    try {
      await widget.callingApi.updateEmployeeCallingSettings(employeeId, patch);
      if (!mounted) return;
      _showSnack('Employee calling permission updated.');
      await _loadAll();
    } on ApiException catch (error) {
      if (!mounted) return;
      _showSnack(error.message, isError: true);
    }
  }

  Future<void> _saveDevicePrefs() async {
    await _devicePrefsStore.save(
      DeviceSimPreferenceState(
        mode: _deviceMode,
        preferredSimLabel: _preferredSimController.text,
      ),
    );
    if (!mounted) return;
    _showSnack('Device SIM preference saved locally.');
  }

  void _showSnack(String message, {bool isError = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? Theme.of(context).colorScheme.error : null,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Calling Settings')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(_error!),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.all(12),
                  children: [
                    _buildOrganizationCard(),
                    const SizedBox(height: 12),
                    if (_isAdmin) ...[
                      _buildEmployeePermissionsCard(),
                      const SizedBox(height: 12),
                    ],
                    _buildDeviceSimCard(),
                  ],
                ),
    );
  }

  Widget _buildOrganizationCard() {
    final readOnly = !_isAdmin;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Organization Calling Settings',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (readOnly)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  'Managed by your organization administrator (read-only).',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Enable SIM-based calling'),
              value: _simCallingEnabled,
              onChanged: readOnly
                  ? null
                  : (v) => setState(() => _simCallingEnabled = v),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Require call outcome after attempt'),
              value: _requireOutcomeAfterCall,
              onChanged: readOnly
                  ? null
                  : (v) => setState(() => _requireOutcomeAfterCall = v),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Allow call recording uploads'),
              value: _recordingUploadsEnabled,
              onChanged: readOnly
                  ? null
                  : (v) => setState(() => _recordingUploadsEnabled = v),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Allow call recording deletion'),
              value: _allowRecordingDeletion,
              onChanged: readOnly
                  ? null
                  : (v) => setState(() => _allowRecordingDeletion = v),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Enable optional call-history sync'),
              subtitle: const Text(
                'Requires explicit Android permission & user consent.',
              ),
              value: _callHistorySyncEnabled,
              onChanged: readOnly
                  ? null
                  : (v) => setState(() => _callHistorySyncEnabled = v),
            ),
            const SizedBox(height: 8),
            Text(
              'Permitted Call Outcomes',
              style: Theme.of(context).textTheme.bodyMedium,
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: CallOutcome.values.map((outcome) {
                final selected = _allowedOutcomes.contains(outcome.apiValue);
                return FilterChip(
                  label: Text(outcome.label),
                  selected: selected,
                  onSelected: readOnly
                      ? null
                      : (v) {
                          setState(() {
                            if (v) {
                              _allowedOutcomes.add(outcome.apiValue);
                            } else {
                              _allowedOutcomes.remove(outcome.apiValue);
                              _requireNotesForOutcomes.remove(outcome.apiValue);
                            }
                          });
                        },
                );
              }).toList(),
            ),
            const SizedBox(height: 12),
            Text(
              'Require Notes For Outcomes',
              style: Theme.of(context).textTheme.bodyMedium,
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: CallOutcome.values
                  .where((o) => _allowedOutcomes.contains(o.apiValue))
                  .map((outcome) {
                final selected =
                    _requireNotesForOutcomes.contains(outcome.apiValue);
                return FilterChip(
                  label: Text(outcome.label),
                  selected: selected,
                  onSelected: readOnly
                      ? null
                      : (v) {
                          setState(() {
                            if (v) {
                              _requireNotesForOutcomes.add(outcome.apiValue);
                            } else {
                              _requireNotesForOutcomes.remove(outcome.apiValue);
                            }
                          });
                        },
                );
              }).toList(),
            ),
            if (_isAdmin) ...[
              const SizedBox(height: 14),
              FilledButton(
                onPressed: _savingOrg ? null : _saveOrgSettings,
                child: Text(
                  _savingOrg ? 'Saving...' : 'Save Organization Settings',
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildEmployeePermissionsCard() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Employee Calling Permissions',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            if (_employees.isEmpty)
              const Text('No employees found.')
            else
              ..._employees.map((emp) {
                final id = emp['employeeId'] as String;
                final name = emp['fullName'] as String? ?? '';
                final teams = (emp['teams'] as List<dynamic>? ?? const [])
                    .whereType<Map<String, dynamic>>()
                    .map((t) => t['name'] as String? ?? '')
                    .join(', ');
                final effective =
                    emp['effective'] as Map<String, dynamic>? ?? const {};

                return ExpansionTile(
                  tilePadding: EdgeInsets.zero,
                  title: Text(name),
                  subtitle: Text(teams.isEmpty ? emp['role'] as String : teams),
                  children: [
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Can initiate calls'),
                      value: effective['canInitiateCalls'] as bool? ?? true,
                      onChanged: (v) => _updateEmployeeOverride(
                        id,
                        {'canInitiateCalls': v},
                      ),
                    ),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Can upload recordings'),
                      value: effective['canUploadRecordings'] as bool? ?? true,
                      onChanged: (v) => _updateEmployeeOverride(
                        id,
                        {'canUploadRecordings': v},
                      ),
                    ),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Can delete recordings'),
                      value: effective['canDeleteRecordings'] as bool? ?? true,
                      onChanged: (v) => _updateEmployeeOverride(
                        id,
                        {'canDeleteRecordings': v},
                      ),
                    ),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Can view own call history'),
                      value:
                          effective['canViewOwnCallHistory'] as bool? ?? true,
                      onChanged: (v) => _updateEmployeeOverride(
                        id,
                        {'canViewOwnCallHistory': v},
                      ),
                    ),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Can view team call history'),
                      value:
                          effective['canViewTeamCallHistory'] as bool? ?? false,
                      onChanged: (v) => _updateEmployeeOverride(
                        id,
                        {'canViewTeamCallHistory': v},
                      ),
                    ),
                  ],
                );
              }),
          ],
        ),
      ),
    );
  }

  Widget _buildDeviceSimCard() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Device SIM Preferences',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 4),
            Text(
              'Stored on this device only. Android dialers control final SIM selection; '
              'the CRM never silently changes your OS default SIM.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 8),
            RadioGroup<DeviceSimPreference>(
              groupValue: _deviceMode,
              onChanged: (value) {
                if (value != null) setState(() => _deviceMode = value);
              },
              child: Column(
                children: DeviceSimPreference.values
                    .map(
                      (pref) => RadioListTile<DeviceSimPreference>(
                        contentPadding: EdgeInsets.zero,
                        title: Text(pref.label),
                        value: pref,
                      ),
                    )
                    .toList(),
              ),
            ),
            if (_deviceMode == DeviceSimPreference.preferredSim) ...[
              TextField(
                controller: _preferredSimController,
                decoration: const InputDecoration(
                  labelText: 'Preferred SIM Label (e.g. Work SIM / SIM 2)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 8),
            ],
            OutlinedButton(
              onPressed: _saveDevicePrefs,
              child: const Text('Save Device Preference'),
            ),
          ],
        ),
      ),
    );
  }
}
